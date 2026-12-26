// What a page is, and its size, from its own bytes: before anything decodes it.
import { imageDimensions, imageType } from '../../images.mjs'
import { avifSize } from './avif.mjs'
import { ComicError } from './pages.mjs'

/** A GIF as large as its screen or its frames reach: a browser makes room for whichever is more. Null where there is no frame. */
function gifSize(/** @type {Buffer} */ b) {
  let width = b.readUInt16LE(6), height = b.readUInt16LE(8), frames = 0
  const palette = (/** @type {number} */ flags) => flags & 0x80 ? 6 << (flags & 7) : 0
  let at = 13 + palette(b[10])
  const data = () => {
    while (b[at]) at += b[at] + 1
    at++
  }
  while (at < b.length) {
    if (b[at] === 0x21) {
      at += 2
      data()
    } else if (b[at] === 0x2c && at + 10 <= b.length) {
      width = Math.max(width, b.readUInt16LE(at + 1) + b.readUInt16LE(at + 5))
      height = Math.max(height, b.readUInt16LE(at + 3) + b.readUInt16LE(at + 7))
      at += 11 + palette(b[at + 9])
      data()
      frames++
    } else break
  }
  return frames ? { width, height } : null
}

/** JPEG, PNG, WebP, GIF or AVIF of at most 16384 a side and 50 million pixels, whatever its name says. @param {Buffer} bytes */
export function pictureInfo(bytes) {
  let type = imageType(bytes), size = imageDimensions(bytes)
  if (!type) {
    const head = bytes.toString('latin1', 0, 64)
    if (/^GIF8[79]a/.test(head) && bytes.length >= 10) [type, size] = ['image/gif', gifSize(bytes)]
    else if (/^[^]{4}ftyp(?:[^]{4}){0,13}?avi[fs]/.test(head)) [type, size] = ['image/avif', avifSize(bytes)]
  }
  if (!type || !size || !size.width || !size.height || size.width > 16384 || size.height > 16384 || size.width * size.height > 50e6) throw new ComicError('invalid_image')
  return { type, width: size.width, height: size.height }
}
