import { describe, it, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { apply, inject, name, SETTINGS_NS } from '../src/index.ts'

interface FakeSettings {
  register: (ns: string, schema: unknown, opts?: unknown) => unknown
}

interface FakeCtx {
  get: (key: string) => unknown
  effect: (runner: () => unknown) => void
  inject: (deps: string[], callback: (child: unknown) => void) => unknown
  tools: { register: (def: unknown) => () => void }
  logger: Record<string, () => void>
}

function makeCtx(withSettings: boolean) {
  const tools: any[] = []
  const registered: Array<{ ns: string; schema: unknown; opts: unknown }> = []
  const disposeHandlers: Array<() => void> = []
  const settings: FakeSettings = {
    register(ns: string, schema: unknown, opts?: unknown) {
      registered.push({ ns, schema, opts })
      return {
        get: () => undefined,
        watch: () => () => {},
        update: async () => {},
        replace: async () => {},
      }
    },
  }
  const ctx: FakeCtx = {
    get: (key: string) => (key === 'dshHomePath' ? undefined : undefined),
    effect: (runner: () => unknown) => {
      const disposer = runner()
      disposeHandlers.push(() => {
        if (typeof disposer === 'function') disposer()
      })
    },
    // optional-backend idiom: fire each callback only when its service exists
    inject: (deps: string[], callback: (child: unknown) => void) => {
      if (!withSettings) return {}
      const child: any = {
        effect: (runner: () => unknown) => {
          const disposer = runner()
          disposeHandlers.push(() => {
            if (typeof disposer === 'function') disposer()
          })
        },
      }
      if (deps.includes('settings')) child.settings = settings
      if (deps.includes('webServer')) {
        child.webServer = { register: () => () => {} }
      }
      callback(child)
      return {}
    },
    tools: {
      register(def: unknown) {
        tools.push(def)
        return () => {}
      },
    },
    logger: { warn: () => {}, error: () => {}, info: () => {} },
  }
  return { ctx, tools, registered, disposeHandlers }
}

describe('dsh-wx-msg-tool: plugin registration contract', () => {
  beforeEach(() => {
    process.env.DSH_HOME = mkdtempSync(join(tmpdir(), 'dsh-wx-msg-test-'))
  })

  it('exports the cordis plugin contract', () => {
    assert.equal(name, '@deepseek-ai/dsh-wx-msg-tool')
    assert.ok(inject.includes('tools'))
    assert.equal(typeof apply, 'function')
  })

  it('registers the four wx tools with schema + render (settings present)', () => {
    const { ctx, tools, registered, disposeHandlers } = makeCtx(true)
    apply(ctx as never)
    const names = tools.map((d: any) => d.name).sort()
    assert.deepEqual(names, ['wx_login', 'wx_poll', 'wx_send', 'wx_status'])
    for (const def of tools as any[]) {
      assert.equal(typeof def.output.render, 'function')
      assert.equal(typeof def.execute, 'function')
      assert.ok(def.timeoutMs > 0)
      assert.equal(typeof def.parameters, 'object')
    }
    assert.equal(registered.length, 1)
    assert.equal(registered[0].ns, SETTINGS_NS)
    assert.deepEqual(registered[0].opts, { applies: 'live' })
    assert.ok(disposeHandlers.length > 0)
    for (const fn of disposeHandlers) assert.doesNotThrow(fn)
  })

  it('works without the settings service (headless fallback)', () => {
    const { ctx, tools, registered } = makeCtx(false)
    apply(ctx as never)
    assert.equal(registered.length, 0)
    assert.deepEqual(tools.map((d: any) => d.name).sort(), ['wx_login', 'wx_poll', 'wx_send', 'wx_status'])
  })

  it('wx_send rejects with a login hint before any network call', async () => {
    const { ctx, tools } = makeCtx(true)
    apply(ctx as never)
    const send = tools.find((d: any) => d.name === 'wx_send') as any
    await assert.rejects(
      () => send.execute({ to: 'o9cq800kum_xxx@im.wechat', text: '你好' }),
      /wx_send: 未登录/,
    )
    await assert.rejects(() => send.execute({ to: '', text: '' }), /wx_send/)
  })

  it('wx_status reports a JSON-safe logged-out state', async () => {
    const { ctx, tools } = makeCtx(true)
    apply(ctx as never)
    const status = tools.find((d: any) => d.name === 'wx_status') as any
    const out = await status.execute({})
    assert.equal(out.loggedIn, false)
    assert.equal(out.autoPoll, false)
    assert.doesNotThrow(() => JSON.stringify(out))
  })

  it('wx_login status/logout actions work without a token', async () => {
    const { ctx, tools } = makeCtx(true)
    apply(ctx as never)
    const login = tools.find((d: any) => d.name === 'wx_login') as any
    const st = await login.execute({ action: 'status' })
    assert.equal(st.loggedIn, false)
    const out = await login.execute({ action: 'logout' })
    assert.equal(out.loggedIn, false)
    // unknown action is rejected by the compiled args schema before execute
    await assert.rejects(
      () => login.execute({ action: 'nope' }),
      /ToolArgsError: invalid arguments: "action" must be one of/,
    )
  })

  it('wx_poll rejects with a login hint when not logged in', async () => {
    const { ctx, tools } = makeCtx(true)
    apply(ctx as never)
    const poll = tools.find((d: any) => d.name === 'wx_poll') as any
    await assert.rejects(() => poll.execute({}), /wx_poll: 未登录/)
  })
})
