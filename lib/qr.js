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
export function qrMatrix(text, maskOverride) {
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
