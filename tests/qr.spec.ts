import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { qrMatrix, type QrMatrix } from '../src/qr.ts'
// jsQR (UMD) decoder — downloaded once into tests/vendor as the verification oracle.
// @ts-expect-error cjs import under type stripping
import jsQR from './vendor/jsqr.cjs'

const REAL_LOGIN_URL =
  'https://liteapp.weixin.qq.com/q/7GiQu1?qrcode=062738066e9938e0da5066e790e6dcb3&bot_type=3'

function toImageData(m: QrMatrix, scale = 4, quiet = 4) {
  const total = m.size + quiet * 2
  const width = total * scale
  const data = new Uint8ClampedArray(width * width * 4)
  for (let i = 0; i < data.length; i += 4) {
    data[i] = 255
    data[i + 1] = 255
    data[i + 2] = 255
    data[i + 3] = 255
  }
  for (let r = 0; r < m.size; r++) {
    for (let c = 0; c < m.size; c++) {
      if (!m.cells[r * m.size + c]) continue
      for (let dr = 0; dr < scale; dr++) {
        for (let dc = 0; dc < scale; dc++) {
          const px = ((r + quiet) * scale + dr) * width + (c + quiet) * scale + dc
          data[px * 4] = 0
          data[px * 4 + 1] = 0
          data[px * 4 + 2] = 0
        }
      }
    }
  }
  return { data, width, height: width }
}

function decode(text: string): string | null {
  const m = qrMatrix(text)
  const img = toImageData(m)
  const code = jsQR(img.data, img.width, img.height)
  return code ? code.data : null
}

describe('qr encoder: jsQR decode roundtrip', () => {
  it('decodes a v1 payload', () => {
    assert.equal(decode('HELLO WORLD'), 'HELLO WORLD')
  })

  it('decodes the real iLink login URL', () => {
    assert.equal(decode(REAL_LOGIN_URL), REAL_LOGIN_URL)
  })

  it('decodes UTF-8 multi-byte text', () => {
    assert.equal(decode('你好，微信扫码登录'), '你好，微信扫码登录')
  })

  it('decodes a ~200-byte payload (v10, 16-bit length + version info)', () => {
    const text = 'https://example.com/path?' + 'x'.repeat(180)
    const m = qrMatrix(text)
    assert.equal(m.size, 57) // version 10
    assert.equal(decode(text), text)
  })

  it('rejects empty and oversized payloads', () => {
    assert.throws(() => qrMatrix(''), /empty payload/)
    assert.throws(() => qrMatrix('x'.repeat(400)), /payload too long/)
  })

  it('produces stable output (deterministic)', () => {
    const a = qrMatrix('STABILITY CHECK')
    const b = qrMatrix('STABILITY CHECK')
    assert.deepEqual(Array.from(a.cells), Array.from(b.cells))
  })
})
