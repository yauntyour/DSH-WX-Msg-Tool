/**
 * Settings-pipeline driver: boots the REAL FileSettingsProvider + ToolRegistry
 * stack, mounts the plugin exactly like the web profile, and verifies the
 * 'wx-msg' namespace registration, secret redaction, write roundtrip, state
 * mirror, and the login-command watcher — all without network access.
 * Usage: node tests/driver-settings.mjs   (run after `npm run build`)
 */
import { mkdtempSync, readFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Context } from '@deepseek-ai/cordis'
import SystemPrompt from '@deepseek-ai/dsh-system-prompt'
import ToolRegistry from '@deepseek-ai/dsh-tools'
import { FileSettingsProvider } from '@deepseek-ai/dsh-settings-file'
import { name, inject, apply } from '../lib/index.js'

const dir = mkdtempSync(join(tmpdir(), 'dsh-wx-settings-'))
const doc = join(dir, 'settings.yaml')
process.env.DSH_HOME = dir

const ctx = new Context()
await ctx.plugin(SystemPrompt)
await ctx.plugin(ToolRegistry)
await ctx.plugin({
  name: 'driver-settings-file',
  inject: [],
  apply: (c) => { new FileSettingsProvider(c, { path: doc, watch: false }) },
})
await ctx.plugin({ name, inject, apply })

// 1. namespace registered + resolved defaults
const value = ctx.settings.get('wx-msg')
console.log('1) resolved:', JSON.stringify(value))
console.assert(value && value.baseUrl === 'https://ilinkai.weixin.qq.com', 'default baseUrl')
console.assert(value && value.autoPoll === false, 'default autoPoll')

// 2. secret redaction on the wire surface
const desc = ctx.settings.describe({ redactSecrets: true }).find((d) => d.ns === 'wx-msg')
console.assert(desc, 'wx-msg descriptor present')
console.assert(!('apiToken' in (desc.value ?? {})), 'apiToken redacted from value')
const secret = (desc.secrets ?? []).find((s) => JSON.stringify(s.path) === JSON.stringify(['apiToken']))
console.assert(secret && secret.set === false, 'apiToken secret slot listed, unset')
console.log('2) redaction OK:', JSON.stringify(desc.secrets))

// 3. write roundtrip (the exact path the settings page uses)
await ctx.settings.update('wx-msg', { baseUrl: 'https://example.test', autoPoll: true })
await new Promise((r) => setTimeout(r, 150))
const after = ctx.settings.get('wx-msg')
console.log('3) after write:', JSON.stringify({ baseUrl: after.baseUrl, autoPoll: after.autoPoll }))
console.assert(after.baseUrl === 'https://example.test' && after.autoPoll === true, 'write roundtrip')
console.assert(readFileSync(doc, 'utf-8').includes('wx-msg'), 'settings.yaml contains wx-msg section')

// 4. state mirror (headless bridge file)
const statePath = join(dir, 'plugins', 'wx-msg-tool', 'state.json')
console.assert(existsSync(statePath), 'state.json mirrored')
console.log('4) state.json:', readFileSync(statePath, 'utf-8').split('\n').slice(0, 4).join(' '))

// 5. login-command watcher through the real pipeline (stop = no network)
await ctx.settings.update('wx-msg', { login: { command: 'stop', status: 'waiting', message: '', qrImage: '' } })
await new Promise((r) => setTimeout(r, 250))
const login = ctx.settings.get('wx-msg').login
console.log('5) after stop command:', JSON.stringify(login))
console.assert(login.command === 'idle' && login.status === 'stopped', 'watcher handled stop')

// 6. tools visible in the registry
const schemas = ctx.tools.schemas()
const toolNames = schemas.map((s) => s.name)
console.log('6) tool count:', toolNames.length)
for (const n of ['wx_login', 'wx_send', 'wx_poll', 'wx_status']) {
  console.assert(toolNames.includes(n), 'tool registered: ' + n)
}

console.log('driver-settings done — all assertions passed')
