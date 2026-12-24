import assert from 'node:assert/strict'
import { test } from 'node:test'
import sharp from 'sharp'
import { safeImage } from '../android/web/image-limits.js'

test('Android checks all supported image headers before they reach the WebView decoder', async () => {
  for (const format of /** @type {const} */ (['png', 'jpeg', 'webp'])) {
    const bytes = await sharp({ create: { width: 4, height: 3, channels: 3, background: '#c45329' } }).toFormat(format).toBuffer()
    assert.equal(safeImage(bytes), true, format)
    assert.equal(safeImage(bytes.subarray(0, 12)), false, `${format}: truncated`)
  }
  const png = await sharp({ create: { width: 4, height: 3, channels: 3, background: '#c45329' } }).png().toBuffer()
  for (const [width, height] of [[20000, 20000], [40000, 100], [10000, 10000], [0, 10]]) {
    const large = Buffer.from(png)
    large.writeUInt32BE(width, 16)
    large.writeUInt32BE(height, 20)
    assert.equal(safeImage(large), false, `${width} x ${height}`)
  }
  // A small extended WebP canvas must not conceal an enormous nested frame.
  const webp = Buffer.alloc(44)
  webp.write('RIFF', 0); webp.writeUInt32LE(36, 4); webp.write('WEBP', 8)
  webp.write('VP8X', 12); webp.writeUInt32LE(10, 16)
  webp.write('VP8L', 30); webp.writeUInt32LE(5, 34)
  webp.set([47, 255, 255, 255, 63], 38)
  assert.equal(safeImage(webp), false)

  // Animation is allowed when both the canvas and each encoded frame are bounded.
  const still = await sharp({ create: { width: 4, height: 3, channels: 3, background: '#c45329' } }).webp({ lossless: true }).toBuffer()
  const encoded = still.subarray(12)
  const extended = Buffer.alloc(18)
  extended.write('VP8X', 0); extended.writeUInt32LE(10, 4); extended[12] = 3; extended[15] = 2
  const frame = Buffer.alloc(24)
  frame.write('ANMF', 0); frame.writeUInt32LE(16 + encoded.length, 4); frame[14] = 3; frame[17] = 2
  const riff = Buffer.alloc(12)
  riff.write('RIFF', 0); riff.writeUInt32LE(4 + extended.length + frame.length + encoded.length, 4); riff.write('WEBP', 8)
  const animated = Buffer.concat([riff, extended, frame, encoded])
  assert.equal(safeImage(animated), true)
  animated[12 + extended.length + 14] = 255
  animated[12 + extended.length + 15] = 255
  assert.equal(safeImage(animated), false)
})
