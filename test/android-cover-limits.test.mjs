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
})
