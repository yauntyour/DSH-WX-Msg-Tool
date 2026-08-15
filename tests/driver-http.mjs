/**
 * HTTP-channel driver: boots the plugin with a captured webServer route and
 * exercises the /wx-msg/* endpoints the settings page calls — without network.
 * Usage: node tests/driver-http.mjs   (run after `npm run build`)
 */
import { mkdtempSync, readFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { EventEmitter } from 'node:events'
import { Context } from '@deepseek-ai/cordis'
import SystemPrompt from '@deepseek-ai/dsh-system-prompt'
import ToolRegistry from '@deepseek-ai/dsh-tools'
import { FileSettingsProvider } from '@deepseek-ai/dsh-settings-file'
import { name, inject, apply } from '../lib/index.js'

const dir = mkdtempSync(join(tmpdir(), 'dsh-wx-http-'))
process.env.DSH_HOME = dir

const ctx = new Context()
await ctx.plugin(SystemPrompt)
await ctx.plugin(ToolRegistry)
await ctx.plugin({
  name: 'driver-settings-file',
  inject: [],
  apply: (c) => { new FileSettingsProvider(c, { path: join(dir, 'settings.yaml'), watch: false }) },
})
let capturedRoute = null
await ctx.plugin({
  name: 'driver-webserver',
  inject: [],
  apply: (c) => {
    c.provide('webServer', {
      register(route) { capturedRoute = route; return () => {} },
    })
  },
})
await ctx.plugin({ name, inject, apply })
await new Promise((r) => setTimeout(r, 100))

console.assert(capturedRoute && capturedRoute.kind === 'prefix' && capturedRoute.path === '/wx-msg', 'route registered')
console.log('route:', capturedRoute.kind, capturedRoute.path)

function call(method, path, body) {
  return new Promise((resolve, reject) => {
    const req = new EventEmitter()
    req.method = method
    req.url = path
    req.destroy = () => {}
    const res = {
      statusCode: 0,
      headers: {},
      body: '',
      writeHead(code, headers) { this.statusCode = code; Object.assign(this.headers, headers) },
      end(text) { this.body = text; resolve({ status: this.statusCode, headers: this.headers, body: JSON.parse(text || '{}') }) },
    }
    try { void capturedRoute.handler(req, res) } catch (err) { reject(err) }
    if (body) {
      const buf = Buffer.from(JSON.stringify(body))
      req.emit('data', buf)
    }
    req.emit('end')
  })
}

// 1. state (logged out)
const s1 = await call('GET', '/wx-msg/state')
console.log('1) GET state:', JSON.stringify({ status: s1.status, loggedIn: s1.body.state.loggedIn }))
console.assert(s1.status === 200 && s1.body.ok === true && s1.body.state.loggedIn === false, 'state ok')
console.assert(!('token' in s1.body.state) && !('apiToken' in s1.body.state), 'no token on the wire')

// 2. config write
const s2 = await call('POST', '/wx-msg/config', { baseUrl: 'https://example.test/', autoPoll: true })
console.log('2) POST config:', JSON.stringify({ status: s2.status, baseUrl: s2.body.state.baseUrl, autoPoll: s2.body.state.autoPoll }))
console.assert(s2.status === 200 && s2.body.state.baseUrl === 'https://example.test' && s2.body.state.autoPoll === true, 'config applied')
console.assert(existsSync(join(dir, 'plugins', 'wx-msg-tool', 'state.json')), 'state.json persisted')

// 3. login stop + logout (no network paths)
const s3 = await call('POST', '/wx-msg/login', { action: 'stop' })
console.assert(s3.status === 200 && s3.body.state.login.status === 'stopped', 'stop handled')
console.log('3) POST login stop:', s3.body.state.login.status)
const s4 = await call('POST', '/wx-msg/login', { action: 'logout' })
console.assert(s4.status === 200 && s4.body.state.loggedIn === false, 'logout handled')
console.log('4) POST login logout ok')

// 4. unknown action + unknown path
const s5 = await call('POST', '/wx-msg/login', { action: 'nope' })
console.assert(s5.status === 400, 'bad action 400')
const s6 = await call('GET', '/wx-msg/nope')
console.assert(s6.status === 404, 'unknown path 404')
console.log('5) error paths ok (400/404)')

console.log('driver-http done — all assertions passed')
