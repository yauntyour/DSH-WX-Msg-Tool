// Verify the LIVE QR URL the browser will render: encode with the built
// encoder and decode with jsQR (same decode family WeChat scanners use).
// @ts-expect-error cjs
import jsQR from './vendor/jsqr.cjs'
import { qrMatrix } from '../lib/qr.js'
const url = process.argv[2]
if (!url) { console.error('usage: node tests/verify-live-qr.mjs <url>'); process.exit(2) }
const m = qrMatrix(url)
const quiet = 4, scale = 4
const total = m.size + quiet * 2
const w = total * scale
const data = new Uint8ClampedArray(w * w * 4)
for (let i = 0; i < data.length; i += 4) { data[i] = 255; data[i + 1] = 255; data[i + 2] = 255; data[i + 3] = 255 }
for (let r = 0; r < m.size; r++) for (let c = 0; c < m.size; c++) {
  if (!m.cells[r * m.size + c]) continue
  for (let dr = 0; dr < scale; dr++) for (let dc = 0; dc < scale; dc++) {
    const px = ((r + quiet) * scale + dr) * w + (c + quiet) * scale + dc
    data[px * 4] = 0; data[px * 4 + 1] = 0; data[px * 4 + 2] = 0
  }
}
const code = jsQR(data, w, w)
if (code && code.data === url) { console.log('LIVE QR VERIFIED: decodes to the exact login URL (version ' + ((m.size - 17) / 4) + ')'); process.exit(0) }
console.error('DECODE FAILED'); process.exit(1)