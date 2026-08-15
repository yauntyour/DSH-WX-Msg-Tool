/**
 * Browser half of @deepseek-ai/dsh-wx-msg-tool.
 *
 * Loaded by the DSH client-module system: registers one settings section
 * (slot 'settings.section', id 'wx-msg') hosting the QR-code scan login,
 * account state, and channel options. Plain JavaScript by design — React
 * arrives through the module table's seed word "react". Host communication
 * rides the plugin-owned HTTP channel /wx-msg/* (the settings wire serves
 * only core namespaces); the api-token itself never reaches this bundle.
 *
 * The QR code is drawn locally on a <canvas>: Tencent's qrcode_img_content
 * is an interactive liteapp PAGE URL (not an image, and X-Frame-Options
 * blocks embedding), whose QR encodes exactly that URL — so the inlined
 * encoder (lib/qr.js, injected by scripts/copy-client.mjs) reproduces what
 * the official page renders.
 */
window.__ModuleLoader__.load({
	id: "@deepseek-ai/dsh-wx-msg-tool",
	factory: (require) => {
		var module = { exports: {} };
		var exports = module.exports;
		Object.defineProperty(exports, Symbol.toStringTag, { value: "Module" });

		var React = require("react");
		var h = React.createElement;
		var useState = React.useState;
		var useEffect = React.useEffect;
		var useRef = React.useRef;

		// ---- inlined QR encoder (qrMatrix) ----
		/**
 * Minimal QR encoder (byte mode, EC level M, versions 1-10, mask 0-7 with
 * penalty selection). Pure functions — runs in the browser client bundle
 * (inlined by scripts/copy-client.mjs) and in node tests. Verified in tests
 * by decoding the produced matrix with jsQR.
 *
 * The iLink login QR encodes the URL of Tencent's liteapp QR page
 * (qrcode_img_content) — that page renders its own QR from location.href,
 * so a canvas drawn from this URL is exactly what WeChat scans.
 */
const ALIGN_POS = [
    [],
    [],
    [6, 18],
    [6, 22],
    [6, 26],
    [6, 30],
    [6, 34],
    [6, 22, 38],
    [6, 24, 42],
    [6, 26, 46],
    [6, 28, 50],
];
// EC level M: [version] = [ecPerBlock, blocks1, data1, blocks2, data2]
const EC_TABLE = [
    [],
    [10, 1, 16, 0, 0],
    [16, 1, 28, 0, 0],
    [26, 1, 44, 0, 0],
    [18, 2, 32, 0, 0],
    [24, 2, 43, 0, 0],
    [16, 4, 27, 0, 0],
    [18, 4, 31, 0, 0],
    [22, 2, 38, 2, 39],
    [22, 3, 36, 2, 37],
    [26, 4, 43, 1, 44],
];
// ---- GF(256) ----
const EXP = new Uint8Array(256);
const LOG = new Uint8Array(256);
(() => {
    let x = 1;
    for (let i = 0; i < 255; i++) {
        EXP[i] = x;
        LOG[x] = i;
        x <<= 1;
        if (x & 0x100)
            x ^= 0x11d;
    }
})();
function gmul(a, b) {
    if (a === 0 || b === 0)
        return 0;
    return EXP[(LOG[a] + LOG[b]) % 255];
}
function rsGenerator(degree) {
    // highest-degree coefficient first: g(x) = prod_i (x + alpha^i)
    let gen = [1];
    for (let i = 0; i < degree; i++) {
        const b = [1, EXP[i]];
        const next = new Array(gen.length + 1).fill(0);
        for (let j = 0; j < gen.length; j++) {
            next[j] ^= gmul(gen[j], b[0]);
            next[j + 1] ^= gmul(gen[j], b[1]);
        }
        gen = next;
    }
    return gen;
}
function rsEc(data, gen) {
    const res = new Array(gen.length - 1).fill(0);
    for (const d of data) {
        const factor = d ^ res[0];
        res.shift();
        res.push(0);
        for (let i = 0; i < res.length; i++)
            res[i] ^= gmul(gen[i + 1], factor);
    }
    return res;
}
function bitLength(n) {
    let len = 0;
    while (n !== 0) {
        len++;
        n >>>= 1;
    }
    return len;
}
function bchTypeInfo(data) {
    let d = data << 10;
    while (bitLength(d) - bitLength(0x537) >= 0)
        d ^= 0x537 << (bitLength(d) - bitLength(0x537));
    return ((data << 10) | d) ^ 0x5412;
}
function bchVersion(version) {
    let d = version << 12;
    while (bitLength(d) - bitLength(0x1f25) >= 0)
        d ^= 0x1f25 << (bitLength(d) - bitLength(0x1f25));
    return (version << 12) | d;
}
function utf8Bytes(text) {
    const out = [];
    for (let i = 0; i < text.length; i++) {
        let cp = text.codePointAt(i);
        if (cp > 0xffff)
            i++;
        if (cp < 0x80) {
            out.push(cp);
        }
        else if (cp < 0x800) {
            out.push(0xc0 | (cp >> 6), 0x80 | (cp & 0x3f));
        }
        else if (cp < 0x10000) {
            out.push(0xe0 | (cp >> 12), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
        }
        else {
            out.push(0xf0 | (cp >> 18), 0x80 | ((cp >> 12) & 0x3f), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
        }
    }
    return out;
}
function pickVersion(dataLen) {
    for (let v = 1; v <= 10; v++) {
        const row = EC_TABLE[v];
        const capacity = row[1] * row[2] + row[3] * row[4];
        const lenBits = v <= 9 ? 8 : 16;
        if (dataLen * 8 + 4 + lenBits <= capacity * 8)
            return v;
    }
    throw new Error('qr: payload too long (max ' + 214 + ' bytes at version 10)');
}
function buildCodewords(text, version) {
    const data = utf8Bytes(text);
    const row = EC_TABLE[version];
    const capacity = row[1] * row[2] + row[3] * row[4];
    const bits = [];
    const push = (n, value) => {
        for (let i = n - 1; i >= 0; i--)
            bits.push((value >> i) & 1);
    };
    push(4, 0b0100); // byte mode
    push(version <= 9 ? 8 : 16, data.length);
    for (const b of data)
        push(8, b);
    // terminator (up to 4 bits), then pad to codeword boundary
    const pad0 = Math.min(4, (8 - (bits.length % 8)) % 8);
    for (let i = 0; i < pad0; i++)
        bits.push(0);
    const padBytes = [0xec, 0x11];
    let pi = 0;
    while (bits.length / 8 < capacity) {
        push(8, padBytes[pi % 2]);
        pi++;
    }
    const codewords = [];
    for (let i = 0; i < bits.length; i += 8) {
        let b = 0;
        for (let j = 0; j < 8; j++)
            b = (b << 1) | bits[i + j];
        codewords.push(b);
    }
    return codewords;
}
function interleave(data, version) {
    const row = EC_TABLE[version];
    const ecPer = row[0];
    const b1 = row[1], d1 = row[2], b2 = row[3], d2 = row[4];
    const gen = rsGenerator(ecPer);
    const blocks = [];
    let off = 0;
    for (let i = 0; i < b1; i++) {
        const blk = data.slice(off, off + d1);
        off += d1;
        blocks.push({ data: blk, ec: rsEc(blk, gen) });
    }
    for (let i = 0; i < b2; i++) {
        const blk = data.slice(off, off + d2);
        off += d2;
        blocks.push({ data: blk, ec: rsEc(blk, gen) });
    }
    const out = [];
    const maxData = Math.max(d1, d2);
    for (let i = 0; i < maxData; i++)
        for (const b of blocks)
            if (i < b.data.length)
                out.push(b.data[i]);
    for (let i = 0; i < ecPer; i++)
        for (const b of blocks)
            out.push(b.ec[i]);
    return out;
}
function isMasked(mask, r, c) {
    switch (mask) {
        case 0: return (r + c) % 2 === 0;
        case 1: return r % 2 === 0;
        case 2: return c % 3 === 0;
        case 3: return (r + c) % 3 === 0;
        case 4: return (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0;
        case 5: return ((r * c) % 2) + ((r * c) % 3) === 0;
        case 6: return (((r * c) % 2) + ((r * c) % 3)) % 2 === 0;
        case 7: return (((r + c) % 2) + ((r * c) % 3)) % 2 === 0;
        default: return false;
    }
}
class Board {
    size;
    cells;
    reserved;
    constructor(size) {
        this.size = size;
        this.cells = new Uint8Array(size * size);
        this.reserved = new Uint8Array(size * size);
    }
    set(r, c, dark) {
        this.cells[r * this.size + c] = dark ? 1 : 0;
    }
    reserve(r, c) {
        this.reserved[r * this.size + c] = 1;
    }
    isReserved(r, c) {
        return this.reserved[r * this.size + c] === 1;
    }
    get(r, c) {
        return this.cells[r * this.size + c];
    }
    drawFinder(r0, c0) {
        for (let dr = 0; dr < 7; dr++) {
            for (let dc = 0; dc < 7; dc++) {
                const r = r0 + dr, c = c0 + dc;
                if (r < 0 || c < 0 || r >= this.size || c >= this.size)
                    continue;
                const dark = dr === 0 || dr === 6 || dc === 0 || dc === 6 || (dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4);
                this.set(r, c, dark);
                this.reserve(r, c);
            }
        }
        // separators
        for (let d = -1; d <= 7; d++) {
            for (const [r, c] of [[r0 + d, c0 - 1], [r0 + d, c0 + 7], [r0 - 1, c0 + d], [r0 + 7, c0 + d]]) {
                if (r >= 0 && c >= 0 && r < this.size && c < this.size) {
                    this.set(r, c, false);
                    this.reserve(r, c);
                }
            }
        }
    }
    drawTiming() {
        for (let i = 8; i < this.size - 8; i++) {
            const dark = i % 2 === 0;
            this.set(6, i, dark);
            this.set(i, 6, dark);
            this.reserve(6, i);
            this.reserve(i, 6);
        }
    }
    drawAlignment(r0, c0) {
        for (let dr = -2; dr <= 2; dr++) {
            for (let dc = -2; dc <= 2; dc++) {
                const r = r0 + dr, c = c0 + dc;
                const dark = Math.max(Math.abs(dr), Math.abs(dc)) !== 1;
                this.set(r, c, dark);
                this.reserve(r, c);
            }
        }
    }
    overlapsFinder(r, c) {
        const s = this.size;
        return (r <= 8 && c <= 8) || (r <= 8 && c >= s - 9) || (r >= s - 9 && c <= 8);
    }
    drawAlignments(version) {
        const pos = ALIGN_POS[version];
        for (const r of pos) {
            for (const c of pos) {
                if (!this.overlapsFinder(r, c))
                    this.drawAlignment(r, c);
            }
        }
    }
    drawFormatAreas(version, mask) {
        const s = this.size;
        const bits = bchTypeInfo(mask); // EC level M bits = 0b00
        // vertical copy (column 8)
        for (let i = 0; i < 15; i++) {
            const dark = ((bits >> i) & 1) === 1;
            if (i < 6)
                this.set(i, 8, dark);
            else if (i < 8)
                this.set(i + 1, 8, dark);
            else
                this.set(s - 15 + i, 8, dark);
        }
        // horizontal copy (row 8)
        for (let i = 0; i < 15; i++) {
            const dark = ((bits >> i) & 1) === 1;
            if (i < 8)
                this.set(8, s - i - 1, dark);
            else if (i < 9)
                this.set(8, 15 - i - 1 + 1, dark);
            else
                this.set(8, 15 - i - 1, dark);
        }
        // dark module
        this.set(s - 8, 8, true);
    }
    drawVersion(version) {
        const s = this.size;
        const bits = bchVersion(version);
        for (let i = 0; i < 18; i++) {
            const dark = ((bits >> i) & 1) === 1;
            const r = Math.floor(i / 3);
            const c = (i % 3) + s - 11;
            this.set(r, c, dark);
            this.set(c, r, dark);
        }
    }
}
function placeData(board, codewords, mask) {
    const size = board.size;
    let inc = -1;
    let row = size - 1;
    let bitIndex = 7;
    let byteIndex = 0;
    outer: for (let col = size - 1; col > 0; col -= 2) {
        let c = col;
        if (c === 6)
            c = 5;
        while (true) {
            for (let cc = 0; cc < 2; cc++) {
                const colNow = c - cc;
                if (board.isReserved(row, colNow))
                    continue;
                let dark = false;
                if (byteIndex < codewords.length)
                    dark = ((codewords[byteIndex] >>> bitIndex) & 1) === 1;
                if (isMasked(mask, row, colNow))
                    dark = !dark;
                board.set(row, colNow, dark);
                bitIndex--;
                if (bitIndex === -1) {
                    byteIndex++;
                    bitIndex = 7;
                    if (byteIndex >= codewords.length)
                        break outer;
                }
            }
            row += inc;
            if (row < 0 || row >= size) {
                row -= inc;
                inc = -inc;
                break;
            }
        }
    }
}
function penalty(board) {
    const size = board.size;
    let score = 0;
    // N1: runs
    for (let r = 0; r < size; r++) {
        let run = 1;
        for (let c = 1; c < size; c++) {
            if (board.get(r, c) === board.get(r, c - 1))
                run++;
            else {
                if (run >= 5)
                    score += 3 + (run - 5);
                run = 1;
            }
        }
        if (run >= 5)
            score += 3 + (run - 5);
    }
    for (let c = 0; c < size; c++) {
        let run = 1;
        for (let r = 1; r < size; r++) {
            if (board.get(r, c) === board.get(r - 1, c))
                run++;
            else {
                if (run >= 5)
                    score += 3 + (run - 5);
                run = 1;
            }
        }
        if (run >= 5)
            score += 3 + (run - 5);
    }
    // N2: 2x2 blocks
    for (let r = 0; r < size - 1; r++) {
        for (let c = 0; c < size - 1; c++) {
            const v = board.get(r, c);
            if (v === board.get(r, c + 1) && v === board.get(r + 1, c) && v === board.get(r + 1, c + 1))
                score += 3;
        }
    }
    // N3: finder-like pattern
    const pat1 = [1, 0, 1, 1, 1, 0, 1, 0, 0, 0, 0];
    const pat2 = [0, 0, 0, 0, 1, 0, 1, 1, 1, 0, 1];
    const match = (arr) => {
        for (let i = 0; i + 11 <= arr.length; i++) {
            let ok1 = true, ok2 = true;
            for (let j = 0; j < 11; j++) {
                if (arr[i + j] !== pat1[j])
                    ok1 = false;
                if (arr[i + j] !== pat2[j])
                    ok2 = false;
            }
            if (ok1 || ok2)
                score += 40;
        }
    };
    for (let r = 0; r < size; r++)
        match(Array.from(board.cells.slice(r * size, (r + 1) * size)));
    for (let c = 0; c < size; c++) {
        const col = [];
        for (let r = 0; r < size; r++)
            col.push(board.get(r, c));
        match(col);
    }
    // N4: dark ratio
    let dark = 0;
    for (let i = 0; i < size * size; i++)
        dark += board.cells[i];
    const ratio = Math.floor((dark * 100) / (size * size));
    score += Math.floor(Math.abs(ratio - 50) / 5) * 10;
    return score;
}
function buildBoard(version, codewords, mask) {
    const size = 17 + 4 * version;
    const board = new Board(size);
    board.drawFinder(0, 0);
    board.drawFinder(size - 7, 0);
    board.drawFinder(0, size - 7);
    board.drawTiming();
    board.drawAlignments(version);
    // reserve format areas
    for (let i = 0; i < 9; i++) {
        if (!board.isReserved(i, 8))
            board.reserve(i, 8);
        if (!board.isReserved(8, i))
            board.reserve(8, i);
    }
    for (let i = size - 8; i < size; i++) {
        if (!board.isReserved(i, 8))
            board.reserve(i, 8);
        if (!board.isReserved(8, i))
            board.reserve(8, i);
    }
    board.reserve(size - 8, 8);
    // reserve version areas (v7+)
    if (version >= 7) {
        for (let i = 0; i < 6; i++) {
            for (let j = size - 11; j < size - 8; j++)
                board.reserve(i, j);
            for (let j = size - 11; j < size - 8; j++)
                board.reserve(j, i);
        }
    }
    placeData(board, codewords, mask);
    return board;
}
function qrMatrix(text, maskOverride) {
    if (text.length === 0)
        throw new Error('qr: empty payload');
    const data = utf8Bytes(text);
    const version = pickVersion(data.length);
    const codewords = interleave(buildCodewords(text, version), version);
    const size = 17 + 4 * version;
    let bestMask = maskOverride ?? 0;
    let bestScore = Infinity;
    if (maskOverride === undefined) {
        for (let mask = 0; mask < 8; mask++) {
            const score = penalty(buildBoard(version, codewords, mask));
            if (score < bestScore) {
                bestScore = score;
                bestMask = mask;
            }
        }
    }
    const board = buildBoard(version, codewords, bestMask);
    board.drawFormatAreas(version, bestMask);
    if (version >= 7)
        board.drawVersion(version);
    return { size, cells: board.cells };
}
		// ---- end inlined QR encoder ----

		// ------------------------------------------------------------------
		// Locale dictionaries
		// ------------------------------------------------------------------
		var DICTS = {
			zh: {
				nav: "微信消息",
				"card.status": "连接状态",
				"card.login": "扫码登录",
				"card.config": "通道设置",
				"card.hint": "使用说明",
				"state.connected": "已连接",
				"state.disconnected": "未登录",
				"state.connecting": "连接中…",
				"row.botId": "Bot ID",
				"row.userId": "用户 ID",
				"row.server": "服务器",
				"btn.login": "扫码登录",
				"btn.relogin": "重新扫码登录",
				"btn.cancel": "取消登录",
				"btn.save": "保存",
				"btn.logout": "退出登录并清除 api-token",
				"label.baseUrl": "iLink API 地址",
				"label.autoPoll": "后台自动长轮询（收到的消息暂存收件箱）",
				"label.autoReply": "收到消息自动触发 DSH 会话回复（微信→DSH→微信 闭环）",
				"label.autoReplyNote": "开启后每条微信消息会驱动一轮 DSH 会话（消耗模型调用），助手回复自动发回微信。",
				"status.waiting": "等待扫码，请用微信扫描下方二维码…",
				"status.scaned": "已扫码，请在手机上确认登录",
				"status.confirmed": "登录成功，api-token 已保存",
				"status.expired": "二维码已过期",
				"status.stopped": "已取消登录",
				"status.error": "登录失败",
				"hint.line1": "工具：wx_login（扫码/状态/退出）、wx_send（发文本）、wx_poll（收消息）、wx_status（通道状态）。",
				"hint.line2": "api-token 登录后自动保存（设置文档 secret 字段 + <DSH_HOME>/plugins/wx-msg-tool/state.json），仅存在于本机。",
				"hint.line3": "使用微信 iLink(ClawBot) 官方协议，请遵守《微信ClawBot功能使用条款》。",
				"err.noQr": "二维码尚未生成，请稍候…",
				"err.qrGen": "二维码生成失败（内容过长）",
				"err.host": "无法连接宿主通道（/wx-msg），请确认插件已挂载到当前 profile 并刷新页面。"
			},
			en: {
				nav: "WeChat Messages",
				"card.status": "Connection",
				"card.login": "Scan to sign in",
				"card.config": "Channel options",
				"card.hint": "Notes",
				"state.connected": "Connected",
				"state.disconnected": "Not signed in",
				"state.connecting": "Connecting…",
				"row.botId": "Bot ID",
				"row.userId": "User ID",
				"row.server": "Server",
				"btn.login": "Scan QR to sign in",
				"btn.relogin": "Sign in again",
				"btn.cancel": "Cancel",
				"btn.save": "Save",
				"btn.logout": "Sign out & clear api-token",
				"label.baseUrl": "iLink API base URL",
				"label.autoPoll": "Background long-poll (collect inbound messages into the inbox)",
				"label.autoReply": "Auto-run a DSH conversation for each inbound message (WeChat → DSH → WeChat loop)",
				"label.autoReplyNote": "Each WeChat message drives one DSH turn (uses model calls); the assistant's reply is sent back automatically.",
				"status.waiting": "Waiting for scan — scan the QR code below with WeChat…",
				"status.scaned": "Scanned — confirm on your phone",
				"status.confirmed": "Signed in, api-token saved",
				"status.expired": "QR code expired",
				"status.stopped": "Login cancelled",
				"status.error": "Login failed",
				"hint.line1": "Tools: wx_login (QR / status / logout), wx_send (send text), wx_poll (receive), wx_status (channel state).",
				"hint.line2": "The api-token is saved automatically after login (settings document secret field + <DSH_HOME>/plugins/wx-msg-tool/state.json) and never leaves this machine.",
				"hint.line3": "Uses the official WeChat iLink (ClawBot) protocol — comply with the WeChat ClawBot Terms of Service.",
				"err.noQr": "QR code not ready yet…",
				"err.qrGen": "QR generation failed (payload too long)",
				"err.host": "Host channel (/wx-msg) unreachable — confirm the plugin is mounted in this profile and refresh."
			}
		};

		// ------------------------------------------------------------------
		// Tiny style kit (inline styles — the bundle cannot ship CSS modules)
		// ------------------------------------------------------------------
		var C = {
			card: { border: "1px solid rgba(127,127,127,0.28)", borderRadius: 8, padding: "14px 16px", marginBottom: 12, background: "rgba(127,127,127,0.06)" },
			title: { fontSize: 13, fontWeight: 600, margin: "0 0 10px", opacity: 0.9 },
			row: { display: "flex", gap: 8, alignItems: "center", marginBottom: 6, fontSize: 12.5 },
			label: { opacity: 0.55, minWidth: 64 },
			mono: { fontFamily: "ui-monospace, SFMono-Regular, Consolas, monospace", fontSize: 12, wordBreak: "break-all" },
			dot: function (on) { return { width: 8, height: 8, borderRadius: "50%", display: "inline-block", marginRight: 6, background: on ? "#22c55e" : "#9ca3af" }; },
			btn: { display: "inline-flex", alignItems: "center", gap: 6, padding: "6px 14px", borderRadius: 6, border: "1px solid rgba(127,127,127,0.35)", background: "rgba(127,127,127,0.12)", color: "inherit", fontSize: 12.5, cursor: "pointer", marginRight: 8 },
			btnPrimary: { display: "inline-flex", alignItems: "center", gap: 6, padding: "7px 16px", borderRadius: 6, border: "1px solid rgba(59,130,246,0.6)", background: "rgba(59,130,246,0.85)", color: "#ffffff", fontSize: 12.5, cursor: "pointer", marginRight: 8 },
			btnDanger: { display: "inline-flex", alignItems: "center", gap: 6, padding: "6px 14px", borderRadius: 6, border: "1px solid rgba(239,68,68,0.5)", background: "transparent", color: "inherit", fontSize: 12.5, cursor: "pointer" },
			qrBox: { width: 216, height: 216, background: "#ffffff", borderRadius: 8, padding: 4, margin: "8px 0", display: "block", border: "1px solid rgba(0,0,0,0.12)" },
			input: { width: "100%", maxWidth: 420, padding: "6px 10px", borderRadius: 6, border: "1px solid rgba(127,127,127,0.35)", background: "rgba(0,0,0,0.15)", color: "inherit", fontSize: 12.5, fontFamily: "ui-monospace, SFMono-Regular, Consolas, monospace", margin: "4px 0 8px" },
			status: { fontSize: 12.5, margin: "6px 0" },
			ok: { color: "#22c55e" },
			err: { color: "#ef4444" },
			hint: { fontSize: 12, opacity: 0.6, marginBottom: 6, lineHeight: 1.5 },
			muted: { opacity: 0.55 },
			flex: { display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" },
			checkLabel: { display: "flex", alignItems: "center", gap: 8, fontSize: 12.5, margin: "8px 0" }
		};

		// el(tag, styleObject, props, ...children) — keeps style wiring consistent
		function el(tag, styleObj, props, children) {
			var merged = Object.assign({}, props || {}, { style: styleObj });
			var rest = Array.prototype.slice.call(arguments, 4);
			if (children !== undefined) rest.unshift(children);
			return h.apply(null, [tag, merged].concat(rest));
		}

		function drawQr(canvas, text) {
			var m = qrMatrix(text);
			var quiet = 4;
			var total = m.size + quiet * 2;
			var scale = Math.max(2, Math.floor(200 / total));
			var px = total * scale;
			canvas.width = px;
			canvas.height = px;
			var g = canvas.getContext("2d");
			g.fillStyle = "#ffffff";
			g.fillRect(0, 0, px, px);
			g.fillStyle = "#000000";
			for (var r = 0; r < m.size; r++) {
				for (var c = 0; c < m.size; c++) {
					if (!m.cells[r * m.size + c]) continue;
					g.fillRect((c + quiet) * scale, (r + quiet) * scale, scale, scale);
				}
			}
		}

		function loginStatusText(t, login) {
			switch (login && login.status) {
				case "waiting": return login.message || t("status.waiting");
				case "scaned": return login.message || t("status.scaned");
				case "confirmed": return t("status.confirmed");
				case "expired": return t("status.expired");
				case "stopped": return t("status.stopped");
				case "error": return (t("status.error") + ": " + (login.message || "")).trim();
				default: return login && login.message ? login.message : "";
			}
		}

		function postJson(path, payload) {
			return fetch(path, {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify(payload || {})
			}).then(function (r) {
				if (!r.ok) throw new Error("HTTP " + r.status);
				return r.json();
			});
		}
// ------------------------------------------------------------------
		// Section component (state via /wx-msg/* host channel, 2s polling)
		// ------------------------------------------------------------------
		function WxSection(props) {
			var t = props.t;
			var stateBox = useState(null);
			var state = stateBox[0];
			var setState = stateBox[1];
			var hostError = useState(false);
			var hostErrorOn = hostError[0];
			var setHostError = hostError[1];
			var busy = useState(false);
			var busyOn = busy[0];
			var setBusy = busy[1];
			var draft = useState(null);
			var draftValue = draft[0];
			var setDraft = draft[1];
			var qrError = useState(false);
			var qrErrorOn = qrError[0];
			var setQrError = qrError[1];
			var canvasRef = useRef(null);

			useEffect(function () {
				var alive = true;
				var timer = null;
				function tick() {
					fetch("/wx-msg/state")
						.then(function (r) {
							if (!r.ok) throw new Error("HTTP " + r.status);
							return r.json();
						})
						.then(function (data) {
							if (!alive) return;
							setHostError(false);
							if (data && data.ok && data.state) setState(data.state);
						})
						.catch(function () {
							if (alive) setHostError(true);
						});
					timer = setTimeout(tick, 2000);
				}
				tick();
				return function () {
					alive = false;
					if (timer) clearTimeout(timer);
				};
			}, []);

			var login = (state && state.login) || {};
			var loggedIn = state ? state.loggedIn === true : false;
			var showingQr = login.status === "waiting" || login.status === "scaned";
			var qrText = typeof login.qrImage === "string" ? login.qrImage : "";
			var baseUrlValue = draftValue !== null ? draftValue : (state ? state.baseUrl : "");
			var autoPoll = state ? state.autoPoll === true : false;
			var autoReply = state ? state.autoReply === true : false;

			// draw the QR onto the canvas whenever the payload arrives
			useEffect(function () {
				var canvas = canvasRef.current;
				if (!canvas || !showingQr || !qrText) {
					setQrError(false);
					return;
				}
				try {
					drawQr(canvas, qrText);
					setQrError(false);
				} catch (e) {
					setQrError(true);
				}
			}, [qrText, showingQr]);

			function doAction(path, payload) {
				setBusy(true);
				return postJson(path, payload)
					.then(function (data) {
						if (data && data.state) setState(data.state);
						setHostError(false);
					})
					.catch(function () {
						setHostError(true);
					})
					.finally(function () {
						setBusy(false);
					});
			}

			// ---- card: connection state
			var stateRow = el("div", C.card, null, null,
				el("div", C.title, null, t("card.status")),
				el("div", C.row, null, null,
					h("span", { style: C.dot(loggedIn) }),
					h("span", null, hostErrorOn ? t("err.host") : (state === null ? t("state.connecting") : (loggedIn ? t("state.connected") : t("state.disconnected"))))),
				loggedIn ? h("div", null,
					el("div", C.row, null, null, h("span", { style: C.label }, t("row.botId")), h("span", { style: C.mono }, state.botId)),
					el("div", C.row, null, null, h("span", { style: C.label }, t("row.userId")), h("span", { style: C.mono }, state.userId)),
					el("div", C.row, null, null, h("span", { style: C.label }, t("row.server")), h("span", { style: C.mono }, state.baseUrl || ""))) : null);

			// ---- card: QR login
			var loginStatusEl = null;
			if (showingQr) {
				loginStatusEl = h("div", null,
					el("div", C.status, null, loginStatusText(t, login)),
					qrErrorOn ? el("div", C.status, null, h("span", { style: C.err }, t("err.qrGen"))) : null,
					!qrErrorOn ? h("canvas", { ref: canvasRef, style: C.qrBox }) : null,
					el("div", C.flex, null, null,
						h("button", { type: "button", style: C.btn, disabled: busyOn, onClick: function () { void doAction("/wx-msg/login", { action: "stop" }); } }, t("btn.cancel"))));
			} else if (login.status === "confirmed") {
				loginStatusEl = el("div", C.status, null, h("span", { style: C.ok }, loginStatusText(t, login)));
			} else if (login.status === "expired" || login.status === "error" || login.status === "stopped") {
				loginStatusEl = h("div", null,
					el("div", C.status, null, h("span", { style: C.err }, loginStatusText(t, login))),
					h("button", { type: "button", style: C.btnPrimary, disabled: busyOn, onClick: function () { void doAction("/wx-msg/login", { action: "start" }); } }, loggedIn ? t("btn.relogin") : t("btn.login")));
			}

			var loginBtn = (!showingQr && login.status !== "confirmed" && login.status !== "expired" && login.status !== "error") ?
				h("button", { type: "button", style: C.btnPrimary, disabled: busyOn, onClick: function () { void doAction("/wx-msg/login", { action: "start" }); } }, loggedIn ? t("btn.relogin") : t("btn.login")) : null;

			var loginCard = el("div", C.card, null, null, el("div", C.title, null, t("card.login")), loginBtn, loginStatusEl);

			// ---- card: config
			var configCard = el("div", C.card, null, null,
				el("div", C.title, null, t("card.config")),
				h("div", { style: C.label }, t("label.baseUrl")),
				h("input", {
					type: "text",
					value: baseUrlValue,
					style: C.input,
					spellCheck: false,
					onChange: function (e) { setDraft(e.target.value); },
					onBlur: function (e) {
						var v = e.target.value.trim().replace(/\/+$/, "");
						if (v && v !== (state ? state.baseUrl : "")) {
							setDraft(null);
							void doAction("/wx-msg/config", { baseUrl: v });
						}
					}
				}),
				h("button", { type: "button", style: C.btn, disabled: busyOn, onClick: function () {
					var v = baseUrlValue.trim().replace(/\/+$/, "");
					if (!v) return;
					setDraft(null);
					void doAction("/wx-msg/config", { baseUrl: v });
				} }, t("btn.save")),
				el("label", C.checkLabel, null, null,
					h("input", { type: "checkbox", checked: autoPoll, disabled: busyOn, onChange: function (e) { void doAction("/wx-msg/config", { autoPoll: e.target.checked }); } }),
					h("span", null, t("label.autoPoll"))),
				el("label", C.checkLabel, null, null,
					h("input", { type: "checkbox", checked: autoReply, disabled: busyOn, onChange: function (e) { void doAction("/wx-msg/config", { autoReply: e.target.checked }); } }),
					h("span", null, t("label.autoReply"))),
				el("div", C.hint, null, t("label.autoReplyNote")),
				loggedIn ? el("div", C.flex, null, null,
					h("button", { type: "button", style: C.btnDanger, disabled: busyOn, onClick: function () { void doAction("/wx-msg/login", { action: "logout" }); } }, t("btn.logout"))) : null);

			// ---- card: hints
			var hintCard = el("div", C.card, null, null,
				el("div", C.title, null, t("card.hint")),
				el("div", C.hint, null, t("hint.line1")),
				el("div", C.hint, null, t("hint.line2")),
				el("div", C.hint, null, t("hint.line3")));

			return h("div", null, stateRow, loginCard, configCard, hintCard);
		}

		// ------------------------------------------------------------------
		// Plugin contract
		// ------------------------------------------------------------------
		var inject = ["slots", "locale"];

		function apply(ctx) {
			ctx.locale.register("wxmsg", DICTS);
			var t = ctx.locale.bind("wxmsg");
			ctx.slots.inject("settings.section", function () {
				return ctx.slots.register({
					name: "settings.section",
					id: "wx-msg",
					order: 90,
					label: function () { return t("nav"); },
					locale: "wxmsg"
				}, function (owner) {
					return h(WxSection, { t: t, close: owner.close });
				});
			});
		}

		exports.inject = inject;
		exports.apply = apply;
		return module.exports;
	}
});
