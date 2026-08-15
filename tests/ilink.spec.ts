import { describe, it, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import {
  buildHeaders,
  getQrCode,
  getUpdates,
  isSessionExpired,
  messageText,
  pollQrStatus,
  projectMessage,
  randomWechatUin,
  sendTextMessage,
} from '../src/ilink.ts'

const BASE = 'https://ilinkai.weixin.qq.com/'
const realFetch = globalThis.fetch

afterEach(() => {
  globalThis.fetch = realFetch
})

function stubFetch(impl: (url: string, init?: RequestInit) => Promise<unknown>) {
  globalThis.fetch = impl as typeof fetch
}

function jsonResponse(body: unknown, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    statusText: String(status),
    text: async () => JSON.stringify(body),
  } as Response
}

describe('ilink: request header helpers', () => {
  it('X-WECHAT-UIN is base64 of a uint32 decimal string', () => {
    const uin = randomWechatUin()
    assert.match(uin, /^[A-Za-z0-9+/]+={0,2}$/)
    const decoded = Buffer.from(uin, 'base64').toString('utf-8')
    const n = Number(decoded)
    assert.ok(Number.isInteger(n))
    assert.ok(n >= 0 && n <= 0xffffffff)
  })

  it('buildHeaders carries ilink_bot_token and conditional bearer auth', () => {
    const anon = buildHeaders('{}')
    assert.equal(anon['Content-Type'], 'application/json')
    assert.equal(anon.AuthorizationType, 'ilink_bot_token')
    assert.ok(anon['X-WECHAT-UIN'])
    assert.equal(anon.Authorization, undefined)

    const authed = buildHeaders('{}', 'tok-123')
    assert.equal(authed.Authorization, 'Bearer tok-123')
    assert.equal(authed['Content-Length'], '2')
  })
})

describe('ilink: message projection', () => {
  it('projects text / voice / file items and message fields', () => {
    const p = projectMessage({
      message_id: 7,
      from_user_id: 'a@im.wechat',
      to_user_id: 'b@im.bot',
      group_id: 'g1',
      session_id: 's1',
      message_type: 1,
      message_state: 2,
      context_token: 'CT',
      create_time_ms: 123,
      item_list: [
        { type: 1, text_item: { text: '你好' } },
        { type: 3, voice_item: { text: '语音转写', playtime: 900 } },
        { type: 4, file_item: { file_name: 'a.pdf', len: '42' } },
        { type: 99 },
      ],
    })
    assert.equal(p.id, 7)
    assert.equal(p.from, 'a@im.wechat')
    assert.equal(p.type, 1)
    assert.equal(p.contextToken, 'CT')
    assert.deepEqual(p.items[0], { type: 1, kind: 'text', text: '你好' })
    assert.deepEqual(p.items[1], { type: 3, kind: 'voice', text: '语音转写', playtimeMs: 900 })
    assert.deepEqual(p.items[2], { type: 4, kind: 'file', fileName: 'a.pdf', fileSize: '42' })
    assert.equal(p.items[3].kind, 'other')
  })

  it('handles empty item_list and missing ids', () => {
    const p = projectMessage({})
    assert.equal(p.id, null)
    assert.deepEqual(p.items, [])
    assert.equal(p.contextToken, '')
    assert.equal(messageText(p), '')
  })

  it('messageText joins text-like items only', () => {
    const p = projectMessage({
      item_list: [
        { type: 1, text_item: { text: 'a' } },
        { type: 1, text_item: { text: 'b' } },
        { type: 2, image_item: {} },
      ],
    })
    assert.equal(messageText(p), 'a b')
  })

  it('isSessionExpired detects errcode -14', () => {
    assert.equal(isSessionExpired({ errcode: -14 }), true)
    assert.equal(isSessionExpired({ ret: -14 }), true)
    assert.equal(isSessionExpired({ ret: 0 }), false)
  })
})

describe('ilink: HTTP calls (stubbed fetch)', () => {
  it('getQrCode GETs bot_type=3 and returns qrcode fields', async () => {
    let seenUrl = ''
    stubFetch(async (url) => {
      seenUrl = String(url)
      return jsonResponse({ qrcode: 'QR1', qrcode_img_content: 'https://cdn/qr.png' })
    })
    const qr = await getQrCode(BASE)
    assert.ok(seenUrl.includes('get_bot_qrcode'))
    assert.ok(seenUrl.includes('bot_type=3'))
    assert.deepEqual(qr, { qrcode: 'QR1', qrcode_img_content: 'https://cdn/qr.png' })
  })

  it('pollQrStatus maps timeout to wait and passes the client-version header', async () => {
    let seenInit: RequestInit | undefined
    stubFetch(async (_url, init) => {
      seenInit = init
      throw new DOMException('aborted', 'AbortError')
    })
    const st = await pollQrStatus(BASE, 'QR1', 50)
    assert.deepEqual(st, { status: 'wait' })
    assert.deepEqual(seenInit?.headers, { 'iLink-App-ClientVersion': '1' })

    stubFetch(async () => jsonResponse({ status: 'confirmed', bot_token: 'T' }))
    const st2 = await pollQrStatus(BASE, 'QR1')
    assert.deepEqual(st2, { status: 'confirmed', bot_token: 'T' })
  })

  it('getUpdates posts cursor + base_info and returns parsed body', async () => {
    let seenUrl = ''
    let seenInit: RequestInit | undefined
    stubFetch(async (url, init) => {
      seenUrl = String(url)
      seenInit = init
      return jsonResponse({ ret: 0, msgs: [{ message_id: 1 }], get_updates_buf: 'NEXT' })
    })
    const resp = await getUpdates(BASE, 'tok', 'CUR')
    assert.ok(seenUrl.includes('getupdates'))
    const headers = (seenInit?.headers ?? {}) as Record<string, string>
    assert.equal(headers.Authorization, 'Bearer tok')
    assert.equal(headers.AuthorizationType, 'ilink_bot_token')
    const body = JSON.parse(String(seenInit?.body))
    assert.equal(body.get_updates_buf, 'CUR')
    assert.ok(body.base_info.channel_version)
    assert.equal(resp.get_updates_buf, 'NEXT')
    assert.equal(resp.msgs?.length, 1)
  })

  it('getUpdates maps abort to an empty response preserving the cursor', async () => {
    stubFetch(async () => {
      throw new DOMException('aborted', 'AbortError')
    })
    const resp = await getUpdates(BASE, 'tok', 'KEEP', 50)
    assert.deepEqual(resp, { ret: 0, msgs: [], get_updates_buf: 'KEEP' })
  })

  it('sendTextMessage builds the bot message and rejects on ret != 0', async () => {
    let seenInit: RequestInit | undefined
    stubFetch(async (_url, init) => {
      seenInit = init
      return jsonResponse({ ret: 0 })
    })
    await sendTextMessage(BASE, 'tok', 'u@im.wechat', '你好', 'CTX')
    const body = JSON.parse(String(seenInit?.body))
    assert.equal(body.msg.to_user_id, 'u@im.wechat')
    assert.equal(body.msg.message_type, 2)
    assert.equal(body.msg.message_state, 2)
    assert.equal(body.msg.context_token, 'CTX')
    assert.deepEqual(body.msg.item_list[0], { type: 1, text_item: { text: '你好' } })
    assert.ok(body.base_info.channel_version)

    stubFetch(async () => jsonResponse({ ret: 1, errmsg: 'bad' }))
    await assert.rejects(
      () => sendTextMessage(BASE, 'tok', 'u', 'x', 'c'),
      /sendmessage ret=1: bad/,
    )
  })
})
