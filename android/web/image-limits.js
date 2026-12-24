// Reject oversized image headers before handing bytes to a browser image decoder.
/** @param {Uint8Array} bytes @returns {boolean} */
export function safeImage(bytes) {
  const b = bytes
  const word = (/** @type {number} */ p) => (b[p] << 8) | b[p + 1]
  const ascii = (/** @type {number} */ p, /** @type {string} */ s) => [...s].every((c, i) => b[p + i] === c.charCodeAt(0))
  /** @param {number} w @param {number} h */
  const safe = (w, h) => w > 0 && h > 0 && w <= 16384 && h <= 16384 && w * h <= 50_000_000
  if (b.length >= 24 && b[0] === 137 && ascii(1, 'PNG\r\n\x1a\n') && ascii(12, 'IHDR')) {
    const v = new DataView(b.buffer, b.byteOffset, b.byteLength)
    return safe(v.getUint32(16), v.getUint32(20))
  }
  if (b.length >= 30 && ascii(0, 'RIFF') && ascii(8, 'WEBP')) {
    const v = new DataView(b.buffer, b.byteOffset, b.byteLength)
    let frame = false
    for (let p = 12; p + 8 <= b.length;) {
      const length = v.getUint32(p + 4, true)
      const data = p + 8
      if (data + length > b.length) return false
      if (ascii(p, 'ANIM') || ascii(p, 'ANMF')) return false
      if (ascii(p, 'VP8X') && (length < 10 || !safe(1 + b[data + 4] + b[data + 5] * 256 + b[data + 6] * 65536, 1 + b[data + 7] + b[data + 8] * 256 + b[data + 9] * 65536))) return false
      if (ascii(p, 'VP8L')) {
        if (length < 5 || b[data] !== 47 || !safe(1 + (((b[data + 2] << 8) | b[data + 1]) & 0x3fff), 1 + (((b[data + 2] >> 6) | (b[data + 3] << 2) | (b[data + 4] << 10)) & 0x3fff))) return false
        frame = true
      }
      if (ascii(p, 'VP8 ')) {
        if (length < 10 || b[data + 3] !== 0x9d || b[data + 4] !== 1 || b[data + 5] !== 0x2a || !safe(((b[data + 7] << 8) | b[data + 6]) & 0x3fff, ((b[data + 9] << 8) | b[data + 8]) & 0x3fff)) return false
        frame = true
      }
      p = data + length + (length & 1)
    }
    return frame
  }
  if (b.length >= 4 && b[0] === 0xff && b[1] === 0xd8) {
    let frame = false
    for (let p = 2; p + 3 < b.length;) {
      if (b[p++] !== 0xff) return false
      while (p < b.length && b[p] === 0xff) p++
      const marker = b[p++]
      if (marker === 0xd8 || marker === 1 || (marker >= 0xd0 && marker <= 0xd7)) continue
      if (marker === 0xda || marker === 0xd9) return frame
      if (p + 1 >= b.length) return false
      const length = word(p)
      if (length < 2 || p + length > b.length) return false
      if ([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf].includes(marker)) {
        if (length < 8 || !safe(word(p + 5), word(p + 3))) return false
        frame = true
      }
      p += length
    }
  }
  return false
}
