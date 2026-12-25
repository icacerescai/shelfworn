// What a page is, and its size, from its own bytes: before anything decodes it.
import { imageDimensions, imageType } from '../../images.mjs'
import { ComicError } from './pages.mjs'

/** The boxes of an ISO file such as AVIF, between two places. @param {Buffer} b @param {number} at @param {number} to */
function* boxes(b, at, to) {
  while (at + 8 <= to) {
    const size = b.readUInt32BE(at)
    // 0, "to the end", and 1, "a longer number follows", are for boxes larger than a page can be.
    if (size < 8 || at + size > to) return
    yield { type: b.toString('latin1', at + 4, at + 8), from: at + 8, to: at + size }
    at += size
  }
}

/** The largest of the sizes an AVIF declares: its thumbnail and the tiles of a grid are smaller than the picture. */
function avifSize(/** @type {Buffer} */ b) {
  let width = 0, height = 0
  /** @param {number} from @param {number} to @param {string[]} path */
  const walk = (from, to, [want, ...rest]) => {
    for (const box of boxes(b, from, to)) {
      if (box.type !== want) continue
      // `meta` has four bytes of version before what is inside it.
      if (rest.length) walk(box.from + (want === 'meta' ? 4 : 0), box.to, rest)
      else if (box.from + 12 <= box.to) {
        const w = b.readUInt32BE(box.from + 4), h = b.readUInt32BE(box.from + 8)
        if (w * h > width * height) [width, height] = [w, h]
      }
    }
  }
  walk(0, b.length, ['meta', 'iprp', 'ipco', 'ispe'])
  return { width, height }
}

/** JPEG, PNG, WebP, GIF or AVIF of at most 16384 a side and 50 million pixels, whatever its name says. @param {Buffer} bytes */
export function pictureInfo(bytes) {
  let type = imageType(bytes), size = imageDimensions(bytes)
  if (!type) {
    const head = bytes.toString('latin1', 0, 64)
    if (/^GIF8[79]a/.test(head) && bytes.length >= 10) [type, size] = ['image/gif', { width: bytes.readUInt16LE(6), height: bytes.readUInt16LE(8) }]
    else if (/^[^]{4}ftyp(?:[^]{4}){0,13}?avi[fs]/.test(head)) [type, size] = ['image/avif', avifSize(bytes)]
  }
  if (!type || !size || !size.width || !size.height || size.width > 16384 || size.height > 16384 || size.width * size.height > 50e6) throw new ComicError('invalid_image')
  return { type, width: size.width, height: size.height }
}
