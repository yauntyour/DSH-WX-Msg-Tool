/**
 * Tool-pipeline driver: runs the real cordis + ToolRegistry stack against the
 * built plugin (lib/index.js) and exercises every tool without network access.
 * Usage: node tests/driver.mjs   (run after `npm run build`)
 */
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Context } from '@deepseek-ai/cordis'
import SystemPrompt from '@deepseek-ai/dsh-system-prompt'
import ToolRegistry from '@deepseek-ai/dsh-tools'
import { name, inject, apply } from '../lib/index.js'

process.env.DSH_HOME = mkdtempSync(join(tmpdir(), 'dsh-wx-msg-driver-'))

const ctx = new Context()
await ctx.plugin(SystemPrompt)
await ctx.plugin(ToolRegistry)
await ctx.plugin({ name, inject, apply })

function textOf(result) {
  return (result.content ?? []).map((b) => b.text ?? '').join('')
}

async function call(name, args) {
  const ac = new AbortController()
  const r = await ctx.tools.execute({ callId: 'driver-' + name, name, arguments: args, signal: ac.signal })
  console.log('=== ' + name + ' ' + JSON.stringify(args) + ' ===')
  console.log('isError:', !!r.isError)
  console.log(textOf(r))
  return r
}

await call('wx_status', {})
await call('wx_login', { action: 'status' })
await call('wx_login', { action: 'logout' })
await call('wx_send', { to: 'u@im.wechat', text: 'hi' })
await call('wx_poll', { timeout_ms: 2000 })
await call('wx_login', { action: 'nope' })

console.log('driver done')
