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
    const canvasWidth = v.getUint32(16)
    const canvasHeight = v.getUint32(20)
    if (!safe(canvasWidth, canvasHeight)) return false
    let count = 0
    for (let p = 8; p + 12 <= b.length;) {
      if (++count > 8192) return false
      const length = v.getUint32(p)
      if (p + 12 + length > b.length) return false
      if (ascii(p + 4, 'fcTL')) {
        if (length < 26) return false
        const width = v.getUint32(p + 12)
        const height = v.getUint32(p + 16)
        if (!safe(width, height) || v.getUint32(p + 20) + width > canvasWidth || v.getUint32(p + 24) + height > canvasHeight) return false
      }
      if (ascii(p + 4, 'IEND')) return true
      p += 12 + length
    }
    return false
  }
  if (b.length >= 30 && ascii(0, 'RIFF') && ascii(8, 'WEBP')) {
    const v = new DataView(b.buffer, b.byteOffset, b.byteLength)
    const u24 = (/** @type {number} */ p) => b[p] + b[p + 1] * 256 + b[p + 2] * 65536
    let canvasWidth = 0
    let canvasHeight = 0
    let count = 0
    /** @param {number} begin @param {number} end @param {boolean} nested @returns {boolean} */
    const chunks = (begin, end, nested) => {
      let frame = false
      for (let p = begin; p + 8 <= end;) {
        if (++count > 8192) return false
        const length = v.getUint32(p + 4, true)
        const data = p + 8
        if (data + length > end) return false
        if (ascii(p, 'VP8X')) {
          if (nested || length < 10) return false
          canvasWidth = 1 + u24(data + 4)
          canvasHeight = 1 + u24(data + 7)
          if (!safe(canvasWidth, canvasHeight)) return false
        }
        if (ascii(p, 'ANMF')) {
          if (nested || length < 16) return false
          const width = 1 + u24(data + 6)
          const height = 1 + u24(data + 9)
          if (!safe(width, height) || 2 * u24(data) + width > canvasWidth || 2 * u24(data + 3) + height > canvasHeight || !chunks(data + 16, data + length, true)) return false
          frame = true
        }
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
    return chunks(12, b.length, false)
  }
  if (b.length >= 4 && b[0] === 0xff && b[1] === 0xd8) {
    let frame = false
    let count = 0
    for (let p = 2; p + 3 < b.length;) {
      if (++count > 8192) return false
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
