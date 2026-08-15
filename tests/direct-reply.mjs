// Direct reply using the context_token of the latest inbound message.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { Context } from '@deepseek-ai/cordis'
import SystemPrompt from '@deepseek-ai/dsh-system-prompt'
import ToolRegistry from '@deepseek-ai/dsh-tools'
import { name, inject, apply } from '../lib/index.js'

const home = process.env.DSH_HOME ?? join(process.env.USERPROFILE ?? '', '.dsh')
const state = JSON.parse(readFileSync(join(home, 'plugins', 'wx-msg-tool', 'state.json'), 'utf-8'))
const ctxToken = readFileSync(join(home, 'plugins', 'wx-msg-tool', 'last-context.txt'), 'utf-8').trim()
console.log('to:', state.userId)

const ctx = new Context()
await ctx.plugin(SystemPrompt)
await ctx.plugin(ToolRegistry)
await ctx.plugin({ name, inject, apply })

const ac = new AbortController()
const reply = '✅ 收到你的「你好」—— 这是 DSH → 微信 的测试消息，发送成功！由 DeepSeek Harness 经微信 ClawBot（iLink）官方协议发出，回复已关联到当前会话。'
const r = await ctx.tools.execute({
  callId: 'direct-reply-1',
  name: 'wx_send',
  arguments: { to: state.userId, text: reply, context_token: ctxToken },
  signal: ac.signal,
})
const text = (r.content ?? []).map((b) => b.text ?? '').join('')
console.log('isError:', !!r.isError)
console.log('result:', text)
console.log(r.isError ? 'REPLY FAILED' : 'REPLY SENT')