// An AVIF says its size in an `ispe` box, and its AV1 data says it again. The decoder makes the whole of what the data says
// and only then scales it to the box, so the data is read here too. Anything that cannot be told this way gives null.

/** @typedef {{ reduced: number, delayed: number, presentation: number, ids: number, screen: number, integer: number, width: number, height: number }} Sequence */

/** The boxes of an ISO file, between two places. @param {Buffer} b @param {number} at @param {number} to */
function* boxes(b, at, to) {
  while (at + 8 <= to) {
    let size = b.readUInt32BE(at), head = 8
    if (size === 1 && at + 16 <= to) [size, head] = [b.readUInt32BE(at + 8) * 2 ** 32 + b.readUInt32BE(at + 12), 16]
    else if (size === 0) size = to - at
    if (size < head || at + size > to) return
    yield { type: b.toString('latin1', at + 4, at + 8), from: at + head, to: at + size }
    at += size
  }
}

/** The next `n` bits each time, most significant first. @param {Buffer} d */
function reader(d) {
  let at = 0
  return (/** @type {number} */ n) => {
    let value = 0
    for (; n > 0; n--, at++) {
      if (at >= d.length * 8) throw new RangeError('short')
      value = value * 2 + ((d[at >> 3] >> (7 - (at & 7))) & 1)
    }
    return value
  }
}

/** An AV1 sequence header, as far as the size of its frames and what a frame header needs. @returns {Sequence} */
function sequence(/** @type {Buffer} */ d) {
  const f = reader(d)
  f(4) // profile, still_picture
  const reduced = f(1)
  let delayed = 0, presentation = 0
  if (reduced) f(5)
  else {
    if (f(1)) { // timing
      f(32), f(32)
      if (f(1)) {
        let zeros = 0
        while (zeros < 32 && !f(1)) zeros++
        if (zeros < 32) f(zeros)
      }
      if (f(1)) { // decoder model
        delayed = f(5) + 1
        f(32), f(5)
        presentation = f(5) + 1
      }
    }
    const display = f(1)
    for (let points = f(5) + 1; points > 0; points--) {
      f(12)
      if (f(5) > 7) f(1)
      if (delayed && f(1)) f(delayed), f(delayed), f(1)
      if (display && f(1)) f(4)
    }
  }
  const wide = f(4) + 1, tall = f(4) + 1
  const width = f(wide) + 1, height = f(tall) + 1
  let ids = 0, screen = 2, integer = 2
  if (!reduced) {
    if (f(1)) ids = f(4) + 2 + f(3) + 1
    f(3)
    f(4)
    const ordered = f(1)
    if (ordered) f(2)
    screen = f(1) ? 2 : f(1)
    if (screen) integer = f(1) ? 2 : f(1)
    if (ordered) f(3)
  }
  // Where the presentation time is not sent, its length is of no use.
  return { reduced, delayed, presentation, ids, screen, integer, width, height }
}

/** Whether a frame says a size of its own, other than the sequence's. A still picture never needs to. */
function sizesItself(/** @type {Buffer} */ d, /** @type {Sequence} */ s) {
  if (s.reduced) return false
  const f = reader(d)
  if (f(1)) return false // shows a frame already made
  const type = f(2), shown = f(1)
  if (shown && s.presentation) f(s.presentation)
  if (!shown) f(1)
  if (type !== 3 && !(type === 0 && shown)) f(1)
  f(1)
  const tools = s.screen === 2 ? f(1) : s.screen
  if (tools && s.integer === 2) f(1)
  if (s.ids) f(s.ids)
  return type === 3 || f(1) === 1
}

/** A number of `n` bytes. @param {Buffer} b @param {number} at @param {number} n */
function uint(b, at, n) {
  let value = 0
  for (let i = 0; i < n; i++) value = value * 256 + b.readUInt8(at + i)
  return value
}

/** Where each item's bytes are, from an `iloc` box. @param {Buffer} b @param {{ from: number, to: number }} box */
function locations(b, box) {
  let at = box.from + 4
  const version = b[box.from], sizes = b.readUInt16BE(at), wide = version < 2 ? 2 : 4
  const offset = sizes >> 12, length = (sizes >> 8) & 15, start = (sizes >> 4) & 15, index = version ? sizes & 15 : 0
  const take = (/** @type {number} */ n) => (at += n, uint(b, at - n, n))
  at += 2
  const items = []
  for (let count = take(wide); count > 0; count--) {
    const id = take(wide), method = version ? take(2) & 15 : 0
    take(2)
    const base = take(start)
    const extents = []
    for (let n = take(2); n > 0; n--) {
      take(index)
      extents.push({ from: base + take(offset), length: take(length) })
    }
    if (at > box.to || items.length >= 4096) throw new RangeError('iloc')
    items.push({ id, method, extents })
  }
  return items
}

/** The most that an AVIF's `ispe` boxes, AV1 headers or grid say it is. @param {Buffer} b @returns {{ width: number, height: number } | null} */
export function avifSize(b) {
  let width = 0, height = 0, declared = false, coded = false, units = 0, copied = 0
  const reach = (/** @type {number} */ w, /** @type {number} */ h) => { width = Math.max(width, w); height = Math.max(height, h) }

  /** The headers in one item's AV1 data. */
  function walk(/** @type {Buffer} */ d) {
    let header = null, at = 0
    while (at < d.length) {
      if (++units > 65536) throw new RangeError('units')
      const head = d[at++], type = (head >> 3) & 15
      if (head & 4) at++
      let size = d.length - at
      if (head & 2) {
        size = 0
        for (let i = 0; i < 8; i++) {
          const byte = d[at++]
          size += (byte & 127) * 128 ** i
          if (!(byte & 128)) break
        }
      }
      if (!(size >= 0 && at + size <= d.length)) throw new RangeError('unit')
      const body = d.subarray(at, at + size)
      if (type === 1) {
        header = sequence(body)
        reach(header.width, header.height)
      } else if ((type === 3 || type === 6 || type === 7) && (!header || sizesItself(body, header))) throw new RangeError('frame')
      at += size
    }
    if (!header) throw new RangeError('no header')
    coded = true
  }

  /** @param {{ from: number, to: number }} meta */
  function items(meta) {
    /** @type {Map<number, string>} */
    const types = new Map()
    /** @type {ReturnType<typeof locations>} */
    let places = []
    /** @type {Buffer} */
    let inside = Buffer.alloc(0)
    const seen = new Set()
    for (const box of boxes(b, meta.from + 4, meta.to)) {
      // The decoder refuses a second one of these, so which of two it would believe is not guessed at.
      if (['iinf', 'iloc', 'idat', 'iprp'].includes(box.type)) {
        if (seen.has(box.type)) throw new RangeError('twice')
        seen.add(box.type)
      }
      if (box.type === 'iinf') {
        for (const entry of boxes(b, box.from + (b[box.from] ? 8 : 6), box.to)) {
          const version = b[entry.from], wide = version === 3 ? 4 : 2
          if (entry.type !== 'infe' || version < 2) continue
          const id = uint(b, entry.from + 4, wide), at = entry.from + 6 + wide
          if (types.has(id)) throw new RangeError('twice')
          types.set(id, b.toString('latin1', at, at + 4))
        }
      } else if (box.type === 'iloc') places = locations(b, box)
      else if (box.type === 'idat') inside = b.subarray(box.from, box.to)
      else if (box.type === 'iprp') {
        for (const container of boxes(b, box.from, box.to)) {
          if (container.type !== 'ipco') continue
          for (const property of boxes(b, container.from, container.to)) {
            if (property.type !== 'ispe' || property.from + 12 > property.to) continue
            declared = true
            reach(b.readUInt32BE(property.from + 4), b.readUInt32BE(property.from + 8))
          }
        }
      }
    }
    for (const { id, method, extents } of places) {
      const type = types.get(id)
      if (type !== 'av01' && type !== 'grid') continue
      const source = method === 0 ? b : method === 1 ? inside : null
      if (!source) throw new RangeError('method')
      const parts = extents.map(({ from, length }) => {
        const to = length ? from + length : source.length
        if (from > to || to > source.length) throw new RangeError('extent')
        return source.subarray(from, to)
      })
      // Parts to be joined are copied, so all of them together are held to the size of the file.
      if (parts.length > 1 && (copied += parts.reduce((sum, part) => sum + part.length, 0)) > b.length) throw new RangeError('parts')
      const data = parts.length === 1 ? parts[0] : Buffer.concat(parts)
      if (type === 'av01') walk(data)
      else if (data[1] & 1) reach(data.readUInt32BE(4), data.readUInt32BE(8))
      else reach(data.readUInt16BE(4), data.readUInt16BE(6))
    }
  }

  try {
    for (const box of boxes(b, 0, b.length)) {
      // Moving pictures are described track by track, and a page is a still one.
      if (box.type === 'moov') return null
      if (box.type === 'meta') items(box)
    }
  } catch {
    return null
  }
  return declared && coded ? { width, height } : null
}
