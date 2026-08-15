// Waits for inbound WeChat messages (from the monitor's inbox), then replies
// to each new one with a test message — proves the full receive+send loop.
// Usage: node tests/reply-waiter.mjs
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
if (!state.token) { console.error('NOT LOGGED IN'); process.exit(2) }

const ctx = new Context()
await ctx.plugin(SystemPrompt)
await ctx.plugin(ToolRegistry)
await ctx.plugin({ name, inject, apply })

function textOf(result) { return (result.content ?? []).map((b) => b.text ?? '').join('') }

function userText(m) {
  let t = ''
  for (const it of m.item_list ?? []) if (it && it.type === 1 && it.text_item) t += it.text_item.text ?? ''
  return t.trim()
}

const replied = new Set()
const deadline = Date.now() + 12 * 60 * 1000
console.log('waiter started; waiting for inbound messages from ' + state.userId + ' ...')

while (Date.now() < deadline) {
  if (existsSync(inboxPath)) {
    for (const line of readFileSync(inboxPath, 'utf-8').split('\n')) {
      if (!line.trim()) continue
      let m
      try { m = JSON.parse(line) } catch { continue }
      if (!m || m.message_type !== 1 || m.from_user_id !== state.userId) continue
      const id = String(m.message_id ?? m.seq ?? m.client_id ?? m.context_token ?? '')
      if (!m.context_token || replied.has(id)) continue
      const got = userText(m)
      console.log('inbound from user:', JSON.stringify(got))
      replied.add(id)
      const reply = '✅ 收到你的消息「' + (got ? got.slice(0, 50) : '…') + '」—— 这是 DSH → 微信 的测试消息，发送成功！由 DeepSeek Harness 经微信 ClawBot（iLink）协议发出。'
      const ac = new AbortController()
      const r = await ctx.tools.execute({
        callId: 'waiter-reply-' + id.slice(0, 12),
        name: 'wx_send',
        arguments: { to: m.from_user_id, text: reply, context_token: m.context_token },
        signal: ac.signal,
      })
      console.log('reply isError:', !!r.isError)
      console.log('reply result :', textOf(r))
    }
  }
  await new Promise((r2) => setTimeout(r2, 3000))
}
console.log('waiter timeout reached')