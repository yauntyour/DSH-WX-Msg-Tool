import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { AgentBridge, summarizeTurn } from '../src/agent-bridge.ts'
import type { InboundMessageWire } from '../src/ilink.ts'

interface FakeAgentFactory {
  dir: string
  creates: unknown[]
  resumes: unknown[]
  makeCtx: () => any
  settle: () => Promise<void>
}

function wireMsg(text: string, over: Partial<InboundMessageWire> = {}): InboundMessageWire {
  return {
    message_id: 1,
    from_user_id: 'u1@im.wechat',
    message_type: 1,
    context_token: 'CTX-1',
    item_list: [{ type: 1, text_item: { text } }],
    ...over,
  }
}

function makeFactory(): FakeAgentFactory {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-wx-bridge-'))
  const creates: unknown[] = []
  const resumes: unknown[] = []
  const sends: { to: string; text: string; contextToken: string }[] = []
  const inbox: InboundMessageWire[] = []
  const logs: string[] = []
  let pending: (() => void)[] = []
  let serial = 0
  const settle = async () => {
    while (pending.length) { const fn = pending.shift()!; fn() }
    await new Promise((r) => setTimeout(r, 5))
  }
  const makeCtx = () => {
    const handles = new Map<string, any>()
    const followups: unknown[] = []
    const ctx: any = {
      get: (k: string) => {
        if (k === 'agents') {
          return {
            create: async (o: any) => {
              creates.push(o)
              const agent = makeAgent()
              const handle = { agent, dispose: async () => {} }
              handles.set(o.sessionId, handle)
              return handle
            },
            resume: async (o: any) => {
              resumes.push(o)
              if (o.resumeSessionId === 'wx-deadbeef') throw new Error('session gone')
              const agent = makeAgent()
              const handle = { agent, dispose: async () => {} }
              handles.set(o.resumeSessionId, handle)
              return handle
            },
          }
        }
        if (k === 'agentDefaultModel') return { currentSelection: () => ({ provider: 'p1', model: 'm1' }) }
        if (k === 'sessions') return { flush: async () => {} }
        return undefined
      },
    }
    function makeAgent() {
      const events: any[] = [
        { seq: 0, type: 'turn/start', data: { turn: 1 } },
        { seq: 1, type: 'assistant/message', data: { message: { content: [{ type: 'text', text: '回复-' + ++serial }] } } },
        { seq: 2, type: 'turn/end', data: { reason: { kind: 'completed' } } },
      ]
      const agent = {
        session: { seq: 0, events },
        followup: (m: unknown) => { followups.push(m); pending.push(() => {}) },
        whenIdle: async () => {},
      }
      return agent
    }
    return ctx
  }
  return { dir, creates, resumes, makeCtx, settle } as any
}

describe('summarizeTurn', () => {
  it('collects the last assistant text of the newest turn and the reason', () => {
    const events = [
      { seq: 0, type: 'turn/start', data: { turn: 1 } },
      { seq: 1, type: 'assistant/message', data: { message: { content: [{ type: 'text', text: 'first' }] } } },
      { seq: 2, type: 'assistant/message', data: { message: { content: [{ type: 'text', text: 'final' }, { type: 'tool_use' }] } } },
      { seq: 3, type: 'turn/end', data: { reason: { kind: 'completed' } } },
    ]
    const out = summarizeTurn(events, 0)
    assert.equal(out.text, 'final')
    assert.deepEqual(out.reason, { kind: 'completed' })
  })

  it('ignores events before firstSeq', () => {
    const events = [{ seq: 5, type: 'turn/start', data: {} }, { seq: 6, type: 'assistant/message', data: { message: { content: [{ type: 'text', text: 'new' }] } } }]
    assert.equal(summarizeTurn(events, 5).text, 'new')
    assert.equal(summarizeTurn(events, 6).text, '')
  })
})

describe('AgentBridge', () => {
  it('creates an agent, feeds the message, sends the reply, persists the chat', async () => {
    const f = makeFactory()
    const sends: any[] = []
    const inbox: any[] = []
    const bridge = new AgentBridge(f.makeCtx(), {
      dir: f.dir,
      onSend: async (to, text, contextToken) => { sends.push({ to, text, contextToken }) },
      onFallbackInbox: (m) => inbox.push(m),
      log: () => {},
    })
    bridge.enqueue(wireMsg('你好'))
    await bridge.settled('u1@im.wechat')
    await f.settle()
    assert.equal(f.creates.length, 1)
    const create = f.creates[0] as any
    assert.match(create.sessionId, /^wx-/)
    assert.equal(create.meta.cwd, f.dir)
    assert.deepEqual(create.agentOptions, { provider: 'p1', model: 'm1' })
    assert.equal(sends.length, 1)
    assert.equal(sends[0].to, 'u1@im.wechat')
    assert.equal(sends[0].contextToken, 'CTX-1')
    assert.match(sends[0].text, /回复-/)
    assert.equal(inbox.length, 0)
    const chats = JSON.parse(readFileSync(join(f.dir, 'chats.json'), 'utf-8'))
    assert.equal(chats['u1@im.wechat'].sessionId, create.sessionId)
  })

  it('reuses the live agent for the same user and resumes across instances', async () => {
    const f = makeFactory()
    const bridge = new AgentBridge(f.makeCtx(), {
      dir: f.dir,
      onSend: async () => {},
      onFallbackInbox: () => {},
      log: () => {},
    })
    bridge.enqueue(wireMsg('one'))
    bridge.enqueue(wireMsg('two'))
    await bridge.settled('u1@im.wechat')
    await f.settle()
    assert.equal(f.creates.length, 1, 'second message reuses the agent')
    bridge.dispose()
    const bridge2 = new AgentBridge(f.makeCtx(), {
      dir: f.dir,
      onSend: async () => {},
      onFallbackInbox: () => {},
      log: () => {},
    })
    bridge2.enqueue(wireMsg('three'))
    await bridge2.settled('u1@im.wechat')
    await f.settle()
    assert.equal(f.resumes.length, 1, 'restart resumes the persisted session')
    assert.equal(f.creates.length, 1)
  })

  it('falls back to the inbox for non-text messages and missing services', async () => {
    const f = makeFactory()
    const inbox: any[] = []
    const bridge = new AgentBridge(f.makeCtx(), {
      dir: f.dir,
      onSend: async () => {},
      onFallbackInbox: (m) => inbox.push(m),
      log: () => {},
    })
    bridge.enqueue(wireMsg('', { item_list: [{ type: 2, image_item: {} }] }))
    await bridge.settled('u1@im.wechat')
    await f.settle()
    assert.equal(f.creates.length, 0)
    assert.equal(inbox.length, 1)
    // missing services
    const bareCtx: any = { get: () => undefined }
    const bridge2 = new AgentBridge(bareCtx, {
      dir: f.dir,
      onSend: async () => {},
      onFallbackInbox: (m) => inbox.push(m),
      log: () => {},
    })
    bridge2.enqueue(wireMsg('你好'))
    await bridge2.settled('u1@im.wechat')
    await f.settle()
    assert.equal(inbox.length, 2)
  })
})
