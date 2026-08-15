import { defineTool } from '@deepseek-ai/dsh-tools';
import { settingsNamespace } from '@deepseek-ai/dsh-settings';
import z from '@deepseek-ai/schemastery';
import { DEFAULT_BASE_URL, messageText } from "./ilink.js";
import { WxRuntime } from "./runtime.js";
export const name = '@deepseek-ai/dsh-wx-msg-tool';
export const inject = ['tools'];
export const SETTINGS_NS = settingsNamespace('wx-msg');
const MAX_TEXT_LENGTH = 4000;
export function settingsSchema() {
    return z.object({
        baseUrl: z.string().default(DEFAULT_BASE_URL).description('iLink API base URL'),
        autoPoll: z.boolean().default(false).description('后台自动长轮询，收到的消息暂存到收件箱'),
        autoReply: z.boolean().default(false).description('收到微信消息自动触发 DSH 会话并由助手回复（微信→DSH→微信闭环）'),
        apiToken: z.string().role('secret').description('扫码登录后自动保存的 api-token（写入口径，未登录时无值）'),
        botId: z.string().default('').description('bot 账号 ID（xxx@im.bot）'),
        userId: z.string().default('').description('扫码登录的用户 ID（xxx@im.wechat）'),
        login: z.object({
            command: z.string().default('idle'),
            status: z.string().default('idle'),
            message: z.string().default(''),
            qrImage: z.string().default(''),
        }).default({ command: 'idle', status: 'idle', message: '', qrImage: '' }),
    });
}
function renderJson(_args, value) {
    return [{ type: 'text', text: JSON.stringify(value, null, 2) }];
}
function jsonSchema() {
    return { type: 'json' };
}
/** Lossless-JSON narrow for tool return values (no undefined anywhere). */
function jv(value) {
    return value;
}
/** Wire-safe projection: every value is lossless JSON (no undefined). */
function summarizeMessages(messages) {
    return messages.map((m) => {
        const msg = {
            id: m.id,
            from: m.from,
            to: m.to,
            type: m.type === 1 ? 'user' : 'bot',
            state: m.state,
            items: m.items.map((i) => {
                const item = { kind: i.kind };
                if (i.text !== undefined)
                    item.text = i.text;
                if (i.fileName !== undefined)
                    item.fileName = i.fileName;
                if (i.fileSize !== undefined)
                    item.fileSize = i.fileSize;
                if (i.playtimeMs !== undefined)
                    item.playtimeMs = i.playtimeMs;
                if (i.url !== undefined)
                    item.url = i.url;
                return item;
            }),
        };
        if (m.groupId)
            msg.groupId = m.groupId;
        if (m.timeMs !== null)
            msg.timeMs = m.timeMs;
        if (m.contextToken)
            msg.contextToken = m.contextToken;
        const text = messageText(m);
        if (text)
            msg.text = text;
        return msg;
    });
}
export function apply(ctx) {
    const runtime = new WxRuntime(ctx);
    // Optional-backend idiom: the settings namespace attaches whenever the
    // settings service is present (web profile), in whatever activation order,
    // and never stalls headless profiles that lack the service.
    ctx.inject(['settings'], (settingsCtx) => {
        const settings = settingsCtx.settings;
        const scope = settings.register(SETTINGS_NS, settingsSchema(), { applies: 'live' });
        runtime.attachSettings(scope);
        settingsCtx.effect(() => () => runtime.detachSettings());
    });
    runtime.boot();
    ctx.effect(() => () => runtime.dispose());
    registerTools(ctx, runtime);
    registerWebRoutes(ctx, runtime);
}
/**
 * Plugin-owned HTTP channel for the settings page. The settings wire
 * intentionally serves only core namespaces (WEB_SETTINGS_NAMESPACES), so
 * third-party settings UIs reach their host state through their own routes —
 * the same pattern dsh-better-sidebar uses. The api-token never rides these
 * responses: only login/account/channel state is exposed.
 */
function registerWebRoutes(ctx, runtime) {
    ctx.inject(['webServer'], (webCtx) => {
        const server = webCtx.webServer;
        webCtx.effect(() => server.register({
            kind: 'prefix',
            path: '/wx-msg',
            handler: (req, res) => handleWxHttp(runtime, req, res),
        }));
    });
}
const MAX_HTTP_BODY = 64 * 1024;
function readJsonBody(req) {
    return new Promise((resolve, reject) => {
        const chunks = [];
        let size = 0;
        req.on('data', (chunk) => {
            size += chunk.length;
            if (size > MAX_HTTP_BODY) {
                reject(new Error('request body too large'));
                req.destroy();
                return;
            }
            chunks.push(chunk);
        });
        req.on('end', () => {
            try {
                const text = Buffer.concat(chunks).toString('utf-8');
                resolve(text.trim() ? JSON.parse(text) : {});
            }
            catch {
                reject(new Error('invalid JSON body'));
            }
        });
        req.on('error', reject);
    });
}
function sendJson(res, value, status = 200) {
    const text = JSON.stringify(value);
    res.writeHead(status, {
        'content-type': 'application/json; charset=utf-8',
        'cache-control': 'no-store',
    });
    res.end(text);
}
async function handleWxHttp(runtime, req, res) {
    try {
        const url = new URL(req.url ?? '/', 'http://127.0.0.1');
        const path = url.pathname;
        if (req.method === 'GET' && path === '/wx-msg/state') {
            sendJson(res, { ok: true, state: runtime.status() });
            return;
        }
        if (req.method === 'POST' && path === '/wx-msg/login') {
            const body = await readJsonBody(req);
            const action = typeof body.action === 'string' ? body.action : '';
            if (action === 'start') {
                void runtime.runLogin();
            }
            else if (action === 'stop') {
                await runtime.stopLogin();
            }
            else if (action === 'logout') {
                await runtime.logoutForTool();
            }
            else {
                sendJson(res, { ok: false, error: 'unknown action: ' + action }, 400);
                return;
            }
            sendJson(res, { ok: true, state: runtime.status() });
            return;
        }
        if (req.method === 'POST' && path === '/wx-msg/config') {
            const body = await readJsonBody(req);
            const patch = {};
            if (typeof body.baseUrl === 'string' && body.baseUrl.trim()) {
                patch.baseUrl = body.baseUrl.trim().replace(/\/+$/, '');
            }
            if (typeof body.autoPoll === 'boolean')
                patch.autoPoll = body.autoPoll;
            if (typeof body.autoReply === 'boolean')
                patch.autoReply = body.autoReply;
            if (Object.keys(patch).length > 0)
                await runtime.updateConfig(patch);
            sendJson(res, { ok: true, state: runtime.status() });
            return;
        }
        sendJson(res, { ok: false, error: 'not found' }, 404);
    }
    catch (err) {
        sendJson(res, { ok: false, error: err instanceof Error ? err.message : String(err) }, 500);
    }
}
function registerTools(ctx, runtime) {
    // ---- wx_login ---------------------------------------------------------
    ctx.tools.register(defineTool({
        name: 'wx_login',
        description: 'Manage the WeChat iLink bot login: start a QR-code scan login (the QR image renders in the DSH settings page "微信消息"), read the current login state, or log out. The api-token is saved automatically after the QR code is confirmed on the phone and never leaves the host process.',
        parameters: {
            action: {
                type: 'string',
                required: true,
                enum: ['qrcode', 'status', 'logout'],
                description: 'qrcode = start a QR login flow; status = current login state; logout = clear the saved api-token.',
            },
        },
        output: {
            schema: jsonSchema(),
            render: renderJson,
        },
        timeoutMs: 20_000,
        async execute(args) {
            switch (args.action) {
                case 'qrcode': {
                    void runtime.runLogin();
                    const st = runtime.status();
                    return jv({
                        started: true,
                        status: st.login.status,
                        message: st.login.message,
                        qrImage: st.login.qrImage,
                        loggedIn: st.loggedIn,
                        botId: st.botId,
                        userId: st.userId,
                    });
                }
                case 'status': {
                    const st = runtime.status();
                    return jv({
                        loggedIn: st.loggedIn,
                        botId: st.botId,
                        userId: st.userId,
                        baseUrl: st.baseUrl,
                        autoPoll: st.autoPoll,
                        monitor: st.monitor,
                        lastError: st.lastError,
                        login: st.login,
                    });
                }
                case 'logout': {
                    await runtime.logoutForTool();
                    return jv({ loggedIn: runtime.status().loggedIn, message: '已退出登录并清除 api-token' });
                }
                default:
                    throw new Error('wx_login: unknown action ' + String(args.action));
            }
        },
    }));
    // ---- wx_send -----------------------------------------------------------
    ctx.tools.register(defineTool({
        name: 'wx_send',
        description: 'Send a WeChat text message through the iLink bot channel. The recipient is a user id like "xxxx@im.wechat"; take both the recipient and the context_token from the inbound message you are replying to (wx_poll returns from + contextToken per message) — the context_token is required for the reply to land in the correct conversation. Sending is subject to the WeChat ClawBot Terms of Service; do not send anything unlawful.',
        parameters: {
            to: {
                type: 'string',
                required: true,
                description: 'Recipient user id, e.g. "o9cq800kum_xxx@im.wechat" (the from field of an inbound message).',
            },
            text: {
                type: 'string',
                required: true,
                description: 'Text to send (1..4000 characters).',
            },
            context_token: {
                type: 'string',
                description: 'The context_token of the inbound message being replied to (omit only if you have no inbound token).',
            },
        },
        output: {
            schema: jsonSchema(),
            render: renderJson,
        },
        timeoutMs: 20_000,
        async execute(args) {
            const text = args.text ?? '';
            if (!text.trim())
                throw new Error('wx_send: text 不能为空');
            if (text.length > MAX_TEXT_LENGTH)
                throw new Error(`wx_send: text 超过 ${MAX_TEXT_LENGTH} 字符上限`);
            const to = (args.to ?? '').trim();
            if (!to)
                throw new Error('wx_send: to 不能为空');
            const token = args.context_token?.trim() || undefined;
            try {
                await runtime.sendText(to, text, token);
            }
            catch (err) {
                throw new Error('wx_send: ' + (err instanceof Error ? err.message : String(err)));
            }
            return jv({ ok: true, sentTo: to, contextToken: token ?? '', length: text.length });
        },
    }));
    // ---- wx_poll ------------------------------------------------------------
    ctx.tools.register(defineTool({
        name: 'wx_poll',
        description: 'Fetch inbound WeChat messages from the iLink bot channel. With auto-poll disabled this performs a long-poll against the server; with auto-poll enabled it returns the messages the background monitor already collected. Use the returned contextToken + from when replying with wx_send. The long-poll cursor is managed for you.',
        parameters: {
            timeout_ms: {
                type: 'integer',
                default: 10_000,
                description: 'Long-poll wait in ms when auto-poll is off (2000..35000).',
            },
        },
        output: {
            schema: jsonSchema(),
            render: renderJson,
        },
        timeoutMs: 45_000,
        async execute(args) {
            const wanted = typeof args.timeout_ms === 'number' ? args.timeout_ms : 10_000;
            const timeoutMs = Math.min(35_000, Math.max(2_000, Math.floor(wanted)));
            try {
                const result = await runtime.pollMessages(timeoutMs);
                return jv({
                    mode: result.mode,
                    polled: result.polled,
                    count: result.messages.length,
                    messages: summarizeMessages(result.messages),
                    replyHint: '回复时使用对应消息的 contextToken 作为 wx_send 的 context_token，from 作为 to。',
                });
            }
            catch (err) {
                throw new Error('wx_poll: ' + (err instanceof Error ? err.message : String(err)));
            }
        },
    }));
    // ---- wx_status -----------------------------------------------------------
    ctx.tools.register(defineTool({
        name: 'wx_status',
        description: 'Read the WeChat iLink bot channel status: login state, saved api-token presence, auto-poll monitor state, and pending inbox count.',
        parameters: {
        // no parameters
        },
        output: {
            schema: jsonSchema(),
            render: renderJson,
        },
        timeoutMs: 10_000,
        async execute() {
            const st = runtime.status();
            return jv({
                loggedIn: st.loggedIn,
                botId: st.botId,
                userId: st.userId,
                baseUrl: st.baseUrl,
                autoPoll: st.autoPoll,
                autoReply: st.autoReply,
                monitor: st.monitor,
                lastError: st.lastError,
                inboxCount: st.inboxCount,
                login: st.login,
                hint: '未登录时：打开 DSH 设置页 → 微信消息 → 扫码登录，或调用 wx_login qrcode 后让用户扫码。',
            });
        },
    }));
}
