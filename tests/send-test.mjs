// Send a test message through the live WeChat channel (reads the real login
// state from DSH_HOME; replies to the latest inbound message when present).
// Usage: node tests/send-test.mjs [text]
import { readFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { Context } from '@deepseek-ai/cordis'
import SystemPrompt from '@deepseek-ai/dsh-system-prompt'
import ToolRegistry from '@deepseek-ai/dsh-tools'
import { name, inject, apply } from '../lib/index.js'

const home = process.env.DSH_HOME ?? join(process.env.USERPROFILE ?? '', '.dsh')
const statePath = join(home, 'plugins', 'wx-msg-tool', 'state.json')
const inboxPath = join(home, 'plugins', 'wx-msg-tool', 'inbox.jsonl')

const state = JSON.parse(readFileSync(statePath, 'utf-8'))
if (!state.token) { console.error('NOT LOGGED IN: no api-token in state.json'); process.exit(2) }
console.log('botId :', state.botId)
console.log('userId:', state.userId)

const ctx = new Context()
await ctx.plugin(SystemPrompt)
await ctx.plugin(ToolRegistry)
await ctx.plugin({ name, inject, apply })

function textOf(result) { return (result.content ?? []).map((b) => b.text ?? '').join('') }
function parse(result) { const t = textOf(result); try { return JSON.parse(t) } catch { return { raw: t } } }

// 1. collect a context_token from the inbox (messages the monitor collected)
let contextToken = ''
const inboxMsgs = []
if (existsSync(inboxPath)) {
  for (const line of readFileSync(inboxPath, 'utf-8').split('\n')) {
    if (!line.trim()) continue
    try { inboxMsgs.push(JSON.parse(line)) } catch {}
  }
}
for (const m of inboxMsgs) {
  if (m && m.message_type === 1 && m.from_user_id && m.context_token) contextToken = m.context_token
}
console.log('inbox messages:', inboxMsgs.length, 'context token:', contextToken ? 'found' : 'none')

// 2. brief direct poll for anything new
const ac = new AbortController()
const poll = await ctx.tools.execute({ callId: 'send-test-poll', name: 'wx_poll', arguments: { timeout_ms: 4000 }, signal: ac.signal })
const pollOut = parse(poll)
const msgs = pollOut.messages ?? []
console.log('poll:', pollOut.mode, 'count:', pollOut.count ?? 0)
for (const m of msgs) if (m.from === state.userId && m.contextToken) contextToken = m.contextToken

// 3. send (build args conditionally — tool arguments must be lossless JSON)
const text = process.argv[2] ?? '✅ DSH 微信消息测试：发送成功！这条消息来自 DeepSeek Harness，经微信 ClawBot（iLink）官方协议发出。'
const args = contextToken ? { to: state.userId, text, context_token: contextToken } : { to: state.userId, text }
const send = await ctx.tools.execute({
  callId: 'send-test-send',
  name: 'wx_send',
  arguments: args,
  signal: ac.signal,
})
const out = parse(send)
console.log('send isError:', !!send.isError)
console.log('send result :', JSON.stringify(out, null, 2))
console.log(send.isError ? 'SEND FAILED' : 'SENT OK')