/**
 * WeChat iLink (ClawBot) protocol client — pure HTTP/JSON against Tencent's
 * official bot API (ilinkai.weixin.qq.com). No SDK: plain fetch + node:crypto.
 *
 * Endpoints (reference: @tencent-weixin/openclaw-weixin@1.0.2,
 * photon-hq/wechat-ilink-client):
 *   GET  /ilink/bot/get_bot_qrcode?bot_type=3      — start QR login
 *   GET  /ilink/bot/get_qrcode_status?qrcode=...   — long-poll scan status
 *   POST /ilink/bot/getupdates                     — long-poll inbound messages
 *   POST /ilink/bot/sendmessage                    — send a message
 * Every authenticated request carries:
 *   AuthorizationType: ilink_bot_token
 *   X-WECHAT-UIN: base64(decimal(random uint32)) — fresh per request
 *   Authorization: Bearer <bot_token>           — after QR login
 */
import { randomBytes } from 'node:crypto';
export const DEFAULT_BASE_URL = 'https://ilinkai.weixin.qq.com';
export const DEFAULT_BOT_TYPE = '3';
export const CHANNEL_VERSION = 'dsh-wx-msg-tool-1.0.0';
export const SESSION_EXPIRED_ERRCODE = -14;
// ---------------------------------------------------------------------------
// Header helpers (pure, exported for tests)
// ---------------------------------------------------------------------------
/** X-WECHAT-UIN: random uint32 -> decimal string -> base64. */
export function randomWechatUin() {
    const uint32 = randomBytes(4).readUInt32BE(0);
    return Buffer.from(String(uint32), 'utf-8').toString('base64');
}
export function buildHeaders(body, token) {
    const headers = {
        'Content-Type': 'application/json',
        AuthorizationType: 'ilink_bot_token',
        'Content-Length': String(Buffer.byteLength(body, 'utf-8')),
        'X-WECHAT-UIN': randomWechatUin(),
    };
    const trimmed = (token ?? '').trim();
    if (trimmed)
        headers.Authorization = `Bearer ${trimmed}`;
    return headers;
}
function trimSlash(base) {
    return base.replace(/\/+$/, '');
}
async function fetchText(url, init, timeoutMs) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
        const res = await fetch(url, { ...init, signal: controller.signal });
        const text = await res.text();
        if (!res.ok)
            throw new Error(`HTTP ${res.status} ${res.statusText}: ${text.slice(0, 300)}`);
        return text;
    }
    finally {
        clearTimeout(timer);
    }
}
// ---------------------------------------------------------------------------
// API calls
// ---------------------------------------------------------------------------
/** Fetch a fresh bot QR code. */
export async function getQrCode(baseUrl) {
    const url = `${trimSlash(baseUrl)}/ilink/bot/get_bot_qrcode?bot_type=${encodeURIComponent(DEFAULT_BOT_TYPE)}`;
    const text = await fetchText(url, { method: 'GET' }, 15_000);
    const data = JSON.parse(text);
    if (typeof data.qrcode !== 'string')
        throw new Error('get_bot_qrcode: response lacks qrcode');
    return data;
}
/**
 * Long-poll the QR scan status. A client-side timeout is a normal long-poll
 * outcome and returns 'wait'.
 */
export async function pollQrStatus(baseUrl, qrcode, timeoutMs = 30_000) {
    const url = `${trimSlash(baseUrl)}/ilink/bot/get_qrcode_status?qrcode=${encodeURIComponent(qrcode)}`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
        const res = await fetch(url, {
            method: 'GET',
            headers: { 'iLink-App-ClientVersion': '1' },
            signal: controller.signal,
        });
        const text = await res.text();
        if (!res.ok)
            throw new Error(`HTTP ${res.status}: ${text.slice(0, 300)}`);
        return JSON.parse(text);
    }
    catch (err) {
        if (err instanceof Error && err.name === 'AbortError')
            return { status: 'wait' };
        throw err;
    }
    finally {
        clearTimeout(timer);
    }
}
/**
 * Long-poll inbound messages. A client-side timeout returns an empty response
 * with the incoming cursor preserved (normal long-poll behavior).
 */
export async function getUpdates(baseUrl, token, getUpdatesBuf, timeoutMs = 30_000) {
    const body = JSON.stringify({
        get_updates_buf: getUpdatesBuf,
        base_info: { channel_version: CHANNEL_VERSION },
    });
    const url = `${trimSlash(baseUrl)}/ilink/bot/getupdates`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
        const res = await fetch(url, {
            method: 'POST',
            headers: buildHeaders(body, token),
            body,
            signal: controller.signal,
        });
        const text = await res.text();
        if (!res.ok)
            throw new Error(`HTTP ${res.status}: ${text.slice(0, 300)}`);
        return JSON.parse(text);
    }
    catch (err) {
        if (err instanceof Error && err.name === 'AbortError') {
            return { ret: 0, msgs: [], get_updates_buf: getUpdatesBuf };
        }
        throw err;
    }
    finally {
        clearTimeout(timer);
    }
}
/**
 * Send a text message. context_token comes from the inbound message being
 * replied to and is required for the reply to land in the right conversation.
 */
export async function sendTextMessage(baseUrl, token, to, text, contextToken) {
    const body = JSON.stringify({
        msg: {
            from_user_id: '',
            to_user_id: to,
            client_id: `dsh-${Date.now().toString(36)}-${randomBytes(4).toString('hex')}`,
            message_type: 2, // BOT
            message_state: 2, // FINISH
            context_token: contextToken ?? '',
            item_list: [{ type: 1, text_item: { text } }],
        },
        base_info: { channel_version: CHANNEL_VERSION },
    });
    const url = `${trimSlash(baseUrl)}/ilink/bot/sendmessage`;
    const textOut = await fetchText(url, { method: 'POST', headers: buildHeaders(body, token), body }, 15_000);
    const data = JSON.parse(textOut);
    if (data.ret !== undefined && data.ret !== 0) {
        throw new Error(`sendmessage ret=${data.ret}: ${data.errmsg ?? 'unknown error'}`);
    }
    return data;
}
const ITEM_KIND = {
    1: 'text',
    2: 'image',
    3: 'voice',
    4: 'file',
    5: 'video',
};
export function projectMessage(m) {
    const items = (m.item_list ?? []).map((item) => {
        const type = typeof item.type === 'number' ? item.type : 0;
        const base = { type, kind: ITEM_KIND[type] ?? 'other' };
        switch (type) {
            case 1:
                base.text = item.text_item?.text ?? '';
                break;
            case 2:
                base.url = item.image_item?.url ?? '';
                break;
            case 3:
                base.text = item.voice_item?.text ?? '';
                base.playtimeMs = item.voice_item?.playtime;
                break;
            case 4:
                base.fileName = item.file_item?.file_name ?? '';
                base.fileSize = item.file_item?.len;
                break;
            case 5:
                base.playtimeMs = item.video_item?.play_length;
                break;
            default:
                break;
        }
        return base;
    });
    return {
        id: m.message_id ?? m.seq ?? m.client_id ?? null,
        from: m.from_user_id ?? '',
        to: m.to_user_id ?? '',
        groupId: m.group_id ?? '',
        sessionId: m.session_id ?? '',
        type: m.message_type === 2 ? 2 : 1,
        state: typeof m.message_state === 'number' ? m.message_state : 2,
        timeMs: m.create_time_ms ?? null,
        contextToken: m.context_token ?? '',
        items,
    };
}
/** Extract plain text from a message (text + voice transcription items). */
export function messageText(m) {
    return m.items
        .filter((i) => i.kind === 'text' && i.text)
        .map((i) => i.text)
        .join(' ');
}
export function isSessionExpired(resp) {
    return resp.errcode === SESSION_EXPIRED_ERRCODE || resp.ret === SESSION_EXPIRED_ERRCODE;
}
