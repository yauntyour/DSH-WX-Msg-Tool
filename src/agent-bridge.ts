/**
 * AgentBridge — turns inbound WeChat messages into real DSH agent turns and
 * sends the assistant's reply back over the channel.
 *
 * One DSH session per WeChat user (stable session id, persisted in chats.json,
 * resumed across restarts). Per-user message queues serialize turns; the agent
 * handle stays live between messages so conversation history accumulates
 * naturally. Drives the agent exactly like dsh-headless does: create/resume via
 * ctx.agents, installModelSelection in setup, agent.followup → whenIdle →
 * summarize the turn's assistant text.
 */
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Context } from '@deepseek-ai/cordis'
import { installModelSelection } from '@deepseek-ai/dsh-agent'
import type { AgentHandle, AgentSetup } from '@deepseek-ai/dsh-agent'
import { createUserMessage } from '@deepseek-ai/dsh-llm'
import { SessionId } from '@deepseek-ai/dsh-session'
import { messageText, projectMessage, type InboundMessageWire } from './ilink.ts'

export interface ChatRecord {
  userId: string
  sessionId: string
  createdAt: string
}

export interface AgentBridgeOptions {
  /** Plugin state dir (chats.json lives here; also the agent session cwd). */
  dir: string
  /** Send a WeChat text reply. */
  onSend: (to: string, text: string, contextToken: string) => Promise<void>
  /** Fallback: store the raw wire message when the agent cannot handle it. */
  onFallbackInbox: (msg: InboundMessageWire) => void
  log: (level: 'info' | 'warn' | 'error', message: string) => void
}

const SCOPED_GUIDANCE =
  'You are answering messages that arrive over WeChat (微信). Reply concisely ' +
  'in the language of the incoming message (usually Chinese). You may use any ' +
  'available tool; the final reply is sent to the user as a WeChat message. ' +
  'Do not mention this notice or the transport.'

/** Loose structural view of one persisted session event. */
export type SessionEventLike = {
  seq: number
  type: string
  data?: unknown
}

/** Aggregate the last assistant text of the newest turn (dsh-headless pattern). */
export function summarizeTurn(events: readonly SessionEventLike[], firstSeq: number): {
  text: string
  reason?: { kind?: string }
} {
  let started = false
  let text = ''
  let reason: { kind?: string } | undefined
  for (const event of events) {
    if (event.seq < firstSeq) continue
    if (event.type === 'turn/start') {
      started = true
      continue
    }
    if (!started) continue
    if (event.type === 'assistant/message') {
      const data = event.data as
        | { message?: { content?: { type: string; text?: string }[] } }
        | undefined
      const joined = (data?.message?.content ?? [])
        .filter((block) => block.type === 'text')
        .map((block) => block.text ?? '')
        .join('')
      if (joined !== '') text = joined
    }
    if (event.type === 'turn/end') {
      reason = (event.data as { reason?: { kind?: string } } | undefined)?.reason
    }
  }
  return { text, reason }
}

export class AgentBridge {
  private readonly ctx: Context
  private readonly opts: AgentBridgeOptions
  private readonly chats: Map<string, ChatRecord>
  private readonly handles: Map<string, AgentHandle>
  private readonly queues: Map<string, Promise<unknown>>
  private disposed = false

  constructor(ctx: Context, opts: AgentBridgeOptions) {
    this.ctx = ctx
    this.opts = opts
    this.chats = this.loadChats()
    this.handles = new Map()
    this.queues = new Map()
  }

  private chatsPath(): string {
    return join(this.opts.dir, 'chats.json')
  }

  private loadChats(): Map<string, ChatRecord> {
    const out = new Map<string, ChatRecord>()
    try {
      const raw = JSON.parse(readFileSync(this.chatsPath(), 'utf-8')) as Record<string, ChatRecord>
      for (const [userId, rec] of Object.entries(raw)) {
        if (rec && typeof rec.sessionId === 'string') out.set(userId, rec)
      }
    } catch {
      // absent or corrupt — start empty
    }
    return out
  }

  private persistChats(): void {
    try {
      mkdirSync(this.opts.dir, { recursive: true })
      writeFileSync(this.chatsPath(), JSON.stringify(Object.fromEntries(this.chats), null, 2), 'utf-8')
    } catch (err) {
      this.opts.log('warn', 'chats.json persist failed: ' + String(err))
    }
  }

  /** Queue one inbound message for its user (serialized per user). */
  enqueue(msg: InboundMessageWire): void {
    if (this.disposed || !msg.from_user_id) return
    const from = msg.from_user_id
    const prev = this.queues.get(from) ?? Promise.resolve()
    const next = prev
      .then(() => this.process(from, msg))
      .catch((err) => {
        this.opts.log('error', 'agent turn failed for ' + from + ': ' + (err instanceof Error ? err.message : String(err)))
        try {
          this.opts.onFallbackInbox(msg)
        } catch {
          // inbox fallback must never throw
        }
      })
    this.queues.set(from, next)
  }

  private async process(from: string, msg: InboundMessageWire): Promise<void> {
    const text = messageText(projectMessage(msg)).trim()
    if (!text) {
      this.opts.onFallbackInbox(msg)
      return
    }
    const agents = this.ctx.get('agents') as
      | { create: (o: unknown) => Promise<AgentHandle>; resume: (o: unknown) => Promise<AgentHandle> }
      | undefined
    const defaultModel = this.ctx.get('agentDefaultModel') as
      | { currentSelection: () => { provider: string; model: string } }
      | undefined
    const sessions = this.ctx.get('sessions') as { flush: (s: unknown) => Promise<void> } | undefined
    if (!agents || !defaultModel || !sessions) {
      this.opts.log('warn', 'agent services unavailable (agents/agentDefaultModel/sessions) — falling back to inbox')
      this.opts.onFallbackInbox(msg)
      return
    }
    const selection = defaultModel.currentSelection()
    const agentOptions = { provider: selection.provider, model: selection.model }
    const setup: AgentSetup = (agentCtx) => {
      installModelSelection(agentCtx, { current: selection, assembled: undefined })
      const sys = agentCtx.get('systemPrompt') as
        | { section: (s: { name: string; order: number; text: string }) => unknown }
        | undefined
      if (sys) {
        try {
          sys.section({ name: 'wx-msg-channel', order: 400, text: SCOPED_GUIDANCE })
        } catch {
          // section registration is best-effort
        }
      }
    }

    let handle = this.handles.get(from)
    if (!handle) {
      const rec = this.chats.get(from)
      if (rec) {
        try {
          handle = await agents.resume({
            resumeSessionId: SessionId(rec.sessionId),
            agentOptions,
            setup,
          })
        } catch (err) {
          this.opts.log('warn', 'resume failed for ' + from + ' (' + String(err) + '), creating a fresh session')
          this.chats.delete(from)
        }
      }
      if (!handle) {
        const sessionId = SessionId('wx-' + createHash('sha1').update(from).digest('hex').slice(0, 24))
        handle = await agents.create({
          sessionId,
          meta: { cwd: this.opts.dir },
          agentOptions,
          setup,
        })
        this.chats.set(from, { userId: from, sessionId, createdAt: new Date().toISOString() })
        this.persistChats()
      }
      this.handles.set(from, handle)
    }

    const agent = handle.agent
    const firstSeq = agent.session.seq
    agent.followup(
      createUserMessage({
        content: [{ type: 'text', text }],
        source: { kind: 'user' },
      }),
    )
    await agent.whenIdle()
    await sessions.flush(agent.session)
    const outcome = summarizeTurn(agent.session.events, firstSeq)
    if (outcome.reason?.kind === 'error') {
      this.opts.log('error', 'turn ended with error: ' + JSON.stringify(outcome.reason))
    }
    if (outcome.text) {
      await this.opts.onSend(from, outcome.text, msg.context_token ?? '')
    } else {
      this.opts.log('warn', 'turn produced no assistant text; nothing sent')
      this.opts.onFallbackInbox(msg)
    }
  }

  /** Session id for a user, for diagnostics. */
  sessionIdOf(userId: string): string | undefined {
    return this.chats.get(userId)?.sessionId
  }

  /** Wait for a user's queued work to settle (tests and diagnostics). */
  settled(userId: string): Promise<unknown> {
    return this.queues.get(userId) ?? Promise.resolve()
  }

  dispose(): void {
    this.disposed = true
    void Promise.all([...this.handles.values()].map((h) => h.dispose().catch(() => {}))).finally(() => {
      this.handles.clear()
    })
  }
}
