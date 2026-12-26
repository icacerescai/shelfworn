const TYPES = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp' }

/** The picture's type from its first bytes: a tag can lie about it, and so can a file name. */
export function imageType(/** @type {Buffer} */ b) {
  const says = b.toString('latin1', 0, 12)
  if (says.startsWith('\xff\xd8\xff')) return TYPES.jpg
  if (says.startsWith('\x89PNG\r\n\x1a\n')) return TYPES.png
  if (/^RIFF[^]{4}WEBP/.test(says)) return TYPES.webp
  return null
}

/** Dimensions from the encoded header, bounded before any image decoder is invoked. */
export function imageDimensions(/** @type {Buffer} */ b) {
  let width = 0, height = 0
  const type = imageType(b)
  if (type === TYPES.png && b.length >= 24 && b.toString('ascii', 12, 16) === 'IHDR') {
    width = b.readUInt32BE(16); height = b.readUInt32BE(20)
  } else if (type === TYPES.jpg) {
    let at = 2
    while (at + 4 <= b.length) {
      // Stray bytes between segments are passed over, as browsers pass over them.
      if (b[at] !== 0xff) {
        at = b.indexOf(0xff, at)
        if (at < 0) break
        continue
      }
      const marker = b[at + 1]
      if (marker === 0xff) { at++; continue }
      if (marker === 0) { at += 2; continue }
      if (marker === 0xda || marker === 0xd9) break
      if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) { at += 2; continue }
      const length = b.readUInt16BE(at + 2)
      if (length < 2 || at + 2 + length > b.length) break
      if ([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf].includes(marker) && length >= 7) {
        height = b.readUInt16BE(at + 5); width = b.readUInt16BE(at + 7); break
      }
      at += 2 + length
    }
  } else if (type === TYPES.webp && b.length >= 25) {
    const kind = b.toString('ascii', 12, 16)
    if (kind === 'VP8X' && b.length >= 30) { width = 1 + b.readUIntLE(24, 3); height = 1 + b.readUIntLE(27, 3) }
    else if (kind === 'VP8 ' && b.length >= 30 && b.subarray(23, 26).equals(Buffer.from([0x9d, 0x01, 0x2a]))) { width = b.readUInt16LE(26) & 0x3fff; height = b.readUInt16LE(28) & 0x3fff }
    else if (kind === 'VP8L' && b[20] === 0x2f) { const n = b.readUInt32LE(21); width = 1 + (n & 0x3fff); height = 1 + ((n >>> 14) & 0x3fff) }
  }
  return width > 0 && height > 0 && width <= 16384 && height <= 16384 && width * height <= 50e6 ? { width, height } : null
}
