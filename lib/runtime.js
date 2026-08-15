import { DEFAULT_BASE_URL, getQrCode, getUpdates, isSessionExpired, pollQrStatus, projectMessage, sendTextMessage, } from "./ilink.js";
import { appendInbox, countInbox, drainInbox, loadState, resolvePluginDir, saveState, } from "./state.js";
import { AgentBridge } from "./agent-bridge.js";
export const IDLE_LOGIN = {
    command: 'idle',
    status: 'idle',
    message: '',
    qrImage: '',
};
const MAX_QR_REFRESHES = 3;
const QR_POLL_TIMEOUT_MS = 30_000;
const DEFAULT_POLL_TIMEOUT_MS = 30_000;
function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
}
function errText(err) {
    return err instanceof Error ? err.message : String(err);
}
export class WxRuntime {
    ctx;
    dir;
    settings;
    disposed = false;
    mem = {
        baseUrl: DEFAULT_BASE_URL,
        token: '',
        botId: '',
        userId: '',
        autoPoll: false,
        autoReply: false,
        cursor: '',
    };
    bridge = null;
    loginView = { ...IDLE_LOGIN };
    lastCommand = 'idle';
    loginGen = 0;
    loginAbort = null;
    inFlight = null;
    monitorRunning = false;
    monitorState = 'idle';
    lastError = '';
    constructor(ctx, opts = {}) {
        this.ctx = ctx;
        // ctx.get is the declared lookup verb — direct property reads are inject-gated.
        const homeFn = ctx.get('dshHomePath');
        this.dir =
            opts.dir ??
                (typeof homeFn === 'function' ? homeFn('plugins', 'wx-msg-tool') : resolvePluginDir());
    }
    // -------------------------------------------------------------------------
    // Lifecycle
    // -------------------------------------------------------------------------
    attachSettings(scope) {
        this.settings = scope;
        this.applySettingsValue(scope.get(), false);
        scope.watch((next, prev) => this.onSettings(next, prev));
    }
    /** Drop the settings handle (service unloaded); tools keep the state-file path. */
    detachSettings() {
        this.settings = undefined;
    }
    /** Fill gaps from env vars and the state file, then start what should run. */
    boot() {
        const envToken = process.env.WX_MSG_API_TOKEN?.trim();
        const envBase = process.env.WX_MSG_BASE_URL?.trim();
        const envPoll = process.env.WX_MSG_AUTO_POLL?.trim();
        const envReply = process.env.WX_MSG_AUTO_REPLY?.trim();
        if (envToken)
            this.mem.token = envToken;
        if (envBase)
            this.mem.baseUrl = envBase.replace(/\/+$/, '');
        if (envPoll === '1' || envPoll?.toLowerCase() === 'true')
            this.mem.autoPoll = true;
        if (envReply === '1' || envReply?.toLowerCase() === 'true')
            this.mem.autoReply = true;
        this.bridge = new AgentBridge(this.ctx, {
            dir: this.dir,
            onSend: (to, text, contextToken) => this.sendText(to, text, contextToken),
            onFallbackInbox: (msg) => appendInbox(this.dir, [msg]),
            log: (level, message) => this.logBridge(level, message),
        });
        const state = loadState(this.dir);
        if (!this.mem.baseUrl)
            this.mem.baseUrl = state.baseUrl || DEFAULT_BASE_URL;
        if (!this.mem.token)
            this.mem.token = state.token;
        if (!this.mem.botId)
            this.mem.botId = state.botId;
        if (!this.mem.userId)
            this.mem.userId = state.userId;
        if (!this.mem.cursor)
            this.mem.cursor = state.cursor;
        void this.startMonitorIfNeeded();
    }
    dispose() {
        this.disposed = true;
        this.loginGen++;
        this.loginAbort?.abort();
        this.loginAbort = null;
        this.monitorRunning = false;
        this.bridge?.dispose();
        this.bridge = null;
    }
    logBridge(level, message) {
        const fn = this.ctx.logger?.[level];
        if (typeof fn === 'function')
            fn('[wx-msg-bridge] ' + message);
        else
            console[level]('[wx-msg-bridge] ' + message);
    }
    // -------------------------------------------------------------------------
    // Settings sync
    // -------------------------------------------------------------------------
    onSettings(next, prev) {
        if (this.disposed)
            return;
        this.applySettingsValue(next, true);
        const cmd = (next?.login?.command ?? 'idle');
        if (cmd !== this.lastCommand) {
            this.lastCommand = cmd;
            void this.handleCommand(cmd);
        }
    }
    applySettingsValue(next, persist) {
        if (!next)
            return;
        const baseUrl = (next.baseUrl ?? '').replace(/\/+$/, '') || DEFAULT_BASE_URL;
        const token = next.apiToken ?? '';
        const tokenChanged = token !== this.mem.token && this.mem.token !== '';
        this.mem.baseUrl = baseUrl;
        this.mem.token = token;
        this.mem.botId = next.botId ?? this.mem.botId;
        this.mem.userId = next.userId ?? this.mem.userId;
        const autoPoll = next.autoPoll === true;
        const autoReply = next.autoReply === true;
        const pollChanged = autoPoll !== this.mem.autoPoll || autoReply !== this.mem.autoReply;
        this.mem.autoPoll = autoPoll;
        this.mem.autoReply = autoReply;
        if (next.login && typeof next.login === 'object') {
            this.loginView = {
                command: (next.login.command ?? 'idle'),
                status: (next.login.status ?? 'idle'),
                message: typeof next.login.message === 'string' ? next.login.message : '',
                qrImage: typeof next.login.qrImage === 'string' ? next.login.qrImage : '',
            };
        }
        if (tokenChanged)
            this.mem.cursor = ''; // new bot session — cursor starts over
        if (persist)
            this.persistState();
        if (tokenChanged || pollChanged) {
            this.monitorRunning = false;
            void this.startMonitorIfNeeded();
        }
    }
    persistState() {
        try {
            saveState(this.dir, this.stateData());
        }
        catch (err) {
            this.ctx.logger?.warn?.('[wx-msg] state persist failed: ' + errText(err));
        }
    }
    stateData() {
        return {
            token: this.mem.token,
            botId: this.mem.botId,
            userId: this.mem.userId,
            baseUrl: this.mem.baseUrl,
            cursor: this.mem.cursor,
            updatedAt: new Date().toISOString(),
        };
    }
    async writeCred(patch) {
        if (this.settings) {
            await this.settings.update(patch);
        }
        else {
            if (patch.apiToken !== undefined)
                this.mem.token = patch.apiToken;
            if (patch.botId !== undefined)
                this.mem.botId = patch.botId;
            if (patch.userId !== undefined)
                this.mem.userId = patch.userId;
            if (patch.baseUrl !== undefined)
                this.mem.baseUrl = patch.baseUrl;
            if (patch.autoPoll !== undefined || patch.autoReply !== undefined) {
                if (patch.autoPoll !== undefined)
                    this.mem.autoPoll = patch.autoPoll;
                if (patch.autoReply !== undefined)
                    this.mem.autoReply = patch.autoReply;
                void this.startMonitorIfNeeded();
            }
            this.persistState();
        }
    }
    async writeLogin(patch) {
        const next = { ...this.loginView, ...patch };
        this.loginView = next;
        if (this.settings)
            await this.settings.update({ login: next });
    }
    // -------------------------------------------------------------------------
    // Login engine
    // -------------------------------------------------------------------------
    /** Public logout path shared by the wx_login tool and the settings UI. */
    async logoutForTool() {
        await this.handleCommand('logout');
    }
    /** Public cancel path for the settings UI. */
    async stopLogin() {
        await this.handleCommand('stop');
    }
    /** Public config write path (settings UI HTTP endpoint). */
    async updateConfig(patch) {
        await this.writeCred(patch);
    }
    async handleCommand(cmd) {
        switch (cmd) {
            case 'start':
                void this.runLogin();
                break;
            case 'stop':
                this.loginGen++;
                this.loginAbort?.abort();
                this.loginAbort = null;
                await this.writeLogin({ command: 'idle', status: 'stopped', message: '已取消登录', qrImage: '' });
                break;
            case 'logout':
                this.loginGen++;
                this.loginAbort?.abort();
                this.loginAbort = null;
                this.monitorRunning = false;
                this.mem.cursor = '';
                await this.writeCred({ apiToken: '', botId: '', userId: '' });
                await this.writeLogin({ command: 'idle', status: 'idle', message: '已退出登录', qrImage: '' });
                break;
            default:
                break;
        }
    }
    /**
     * Full QR login flow: fetch QR -> poll scan status -> persist api-token.
     * Runs in the background; progress lands in the settings namespace (web UI)
     * or the in-memory view (headless).
     */
    async runLogin() {
        const gen = ++this.loginGen;
        this.loginAbort?.abort();
        const ac = new AbortController();
        this.loginAbort = ac;
        const alive = () => gen === this.loginGen && !ac.signal.aborted && !this.disposed;
        try {
            for (let refresh = 0; refresh < MAX_QR_REFRESHES; refresh++) {
                if (!alive())
                    break;
                const qr = await getQrCode(this.mem.baseUrl);
                if (!alive())
                    break;
                await this.writeLogin({
                    command: 'start',
                    status: 'waiting',
                    message: '请使用微信扫描二维码',
                    qrImage: qr.qrcode_img_content ?? '',
                });
                while (alive()) {
                    let st;
                    try {
                        st = await pollQrStatus(this.mem.baseUrl, qr.qrcode, QR_POLL_TIMEOUT_MS);
                    }
                    catch (err) {
                        if (!alive())
                            break;
                        throw err;
                    }
                    if (!alive())
                        break;
                    if (st.status === 'confirmed') {
                        const token = st.bot_token ?? '';
                        if (!token) {
                            await this.writeLogin({
                                command: 'idle',
                                status: 'error',
                                message: '登录确认成功但服务器未返回 bot_token',
                                qrImage: '',
                            });
                            return this.loginView;
                        }
                        await this.writeCred({
                            apiToken: token,
                            botId: st.ilink_bot_id ?? '',
                            userId: st.ilink_user_id ?? '',
                            baseUrl: st.baseurl || this.mem.baseUrl,
                        });
                        await this.writeLogin({
                            command: 'idle',
                            status: 'confirmed',
                            message: '登录成功',
                            qrImage: '',
                        });
                        void this.startMonitorIfNeeded();
                        return this.loginView;
                    }
                    if (st.status === 'expired') {
                        await this.writeLogin({
                            command: 'start',
                            status: 'waiting',
                            message: '二维码已过期，正在刷新…',
                            qrImage: '',
                        });
                        break; // refresh loop fetches a new QR
                    }
                    if (st.status === 'scaned') {
                        await this.writeLogin({
                            command: 'start',
                            status: 'scaned',
                            message: '已扫码，请在手机上确认登录',
                            qrImage: qr.qrcode_img_content ?? '',
                        });
                    }
                    else {
                        await this.writeLogin({
                            command: 'start',
                            status: 'waiting',
                            message: '等待扫码…',
                            qrImage: qr.qrcode_img_content ?? '',
                        });
                    }
                }
            }
            if (alive()) {
                await this.writeLogin({
                    command: 'idle',
                    status: 'expired',
                    message: '二维码多次过期，请重新发起扫码登录',
                    qrImage: '',
                });
            }
        }
        catch (err) {
            if (alive()) {
                await this.writeLogin({
                    command: 'idle',
                    status: 'error',
                    message: '登录失败: ' + errText(err),
                    qrImage: '',
                });
            }
        }
        finally {
            if (gen === this.loginGen)
                this.loginAbort = null;
        }
        return this.loginView;
    }
    // -------------------------------------------------------------------------
    // Poller (single-flight long-poll)
    // -------------------------------------------------------------------------
    async pollOnce(timeoutMs = DEFAULT_POLL_TIMEOUT_MS) {
        if (this.inFlight)
            return this.inFlight;
        if (!this.mem.token)
            throw new Error('未登录：请先在设置页扫码登录或调用 wx_login');
        const p = this.doPoll(timeoutMs).finally(() => {
            this.inFlight = null;
        });
        this.inFlight = p;
        return p;
    }
    async doPoll(timeoutMs) {
        const resp = await getUpdates(this.mem.baseUrl, this.mem.token, this.mem.cursor, timeoutMs);
        const buf = resp.get_updates_buf;
        if (typeof buf === 'string' && buf !== '' && buf !== this.mem.cursor) {
            this.mem.cursor = buf;
            this.persistState();
        }
        return resp;
    }
    /** Inbox-or-direct message fetch used by the wx_poll tool. */
    async pollMessages(timeoutMs) {
        if (this.mem.autoPoll) {
            const drained = drainInbox(this.dir);
            return { mode: 'inbox', messages: drained.map(projectMessage), polled: false };
        }
        const resp = await this.pollOnce(timeoutMs);
        if (isSessionExpired(resp)) {
            void this.writeLogin({
                command: 'idle',
                status: 'error',
                message: '登录会话已过期，请重新扫码登录',
                qrImage: '',
            });
            throw new Error('登录会话已过期（errcode -14），请重新扫码登录');
        }
        if (resp.ret !== undefined && resp.ret !== 0) {
            throw new Error(`getupdates ret=${resp.ret} errcode=${resp.errcode} ${resp.errmsg ?? ''}`);
        }
        return { mode: 'direct', messages: (resp.msgs ?? []).map(projectMessage), polled: true };
    }
    /**
     * Route one inbound batch: with autoReply enabled, user messages go to the
     * agent bridge (DSH session turns); everything else lands in the inbox.
     */
    routeInbound(msgs) {
        const toInbox = [];
        for (const m of msgs) {
            if (this.mem.autoReply && this.bridge && m.message_type === 1 && m.from_user_id) {
                this.bridge.enqueue(m);
            }
            else {
                toInbox.push(m);
            }
        }
        if (toInbox.length)
            appendInbox(this.dir, toInbox);
    }
    // -------------------------------------------------------------------------
    // Monitor (auto-poll -> inbox / agent bridge)
    // -------------------------------------------------------------------------
    async startMonitorIfNeeded() {
        if (this.disposed || this.monitorRunning)
            return;
        if (!(this.mem.autoPoll || this.mem.autoReply) || !this.mem.token)
            return;
        this.monitorRunning = true;
        this.monitorState = 'running';
        this.lastError = '';
        let failures = 0;
        let timeoutMs = DEFAULT_POLL_TIMEOUT_MS;
        try {
            while (this.monitorRunning && !this.disposed && this.mem.token) {
                try {
                    const resp = await this.pollOnce(timeoutMs);
                    if (isSessionExpired(resp)) {
                        this.monitorState = 'idle';
                        this.lastError = '登录会话已过期（errcode -14）';
                        await this.writeLogin({
                            command: 'idle',
                            status: 'error',
                            message: '登录会话已过期，请重新扫码登录',
                            qrImage: '',
                        });
                        return;
                    }
                    if (resp.ret !== undefined && resp.ret !== 0) {
                        throw new Error(`getupdates ret=${resp.ret} errcode=${resp.errcode} ${resp.errmsg ?? ''}`);
                    }
                    const suggested = resp.longpolling_timeout_ms;
                    if (typeof suggested === 'number' && suggested > 0)
                        timeoutMs = suggested;
                    const msgs = resp.msgs ?? [];
                    if (msgs.length)
                        this.routeInbound(msgs);
                    failures = 0;
                    this.monitorState = 'running';
                }
                catch (err) {
                    failures++;
                    this.lastError = errText(err);
                    this.monitorState = 'error';
                    await sleep(failures >= 3 ? 30_000 : 2_000);
                }
            }
        }
        finally {
            this.monitorRunning = false;
            if (this.monitorState === 'running')
                this.monitorState = 'idle';
        }
    }
    // -------------------------------------------------------------------------
    // Send / status
    // -------------------------------------------------------------------------
    async sendText(to, text, contextToken) {
        if (!this.mem.token)
            throw new Error('未登录：请先在设置页扫码登录或调用 wx_login');
        await sendTextMessage(this.mem.baseUrl, this.mem.token, to, text, contextToken);
    }
    status() {
        return {
            loggedIn: this.mem.token !== '',
            baseUrl: this.mem.baseUrl,
            botId: this.mem.botId,
            userId: this.mem.userId,
            autoPoll: this.mem.autoPoll,
            autoReply: this.mem.autoReply,
            monitor: this.monitorRunning ? 'running' : this.lastError ? 'error' : 'idle',
            lastError: this.lastError,
            inboxCount: countInbox(this.dir),
            login: { ...this.loginView },
        };
    }
}
