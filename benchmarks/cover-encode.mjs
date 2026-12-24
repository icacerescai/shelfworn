/* global console */
// One resize/encode at a time; the alternating order reduces warm-up bias.
import { Buffer } from 'node:buffer'
import { performance } from 'node:perf_hooks'
import sharp from 'sharp'

const side = 2030
const pixels = Buffer.allocUnsafe(side * side * 3)
let seed = 0x12345678
for (let i = 0; i < pixels.length; i++) { seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5; pixels[i] = seed & 255 }
const original = await sharp(pixels, { raw: { width: side, height: side, channels: 3 } }).jpeg({ quality: 85 }).toBuffer()
for (let repeat = 1; repeat <= 5; repeat++) {
  for (const format of repeat % 2 ? ['webp', 'jpeg'] : ['jpeg', 'webp']) {
    const start = performance.now()
    const resized = sharp(original).resize(512, 512)
    const bytes = await (format === 'webp' ? resized.webp({ quality: 85 }) : resized.jpeg({ quality: 90 })).toBuffer()
    console.log(JSON.stringify({ repeat, format, inputBytes: original.length, outputBytes: bytes.length, ms: performance.now() - start }))
  }
}
