// Just enough FLAC to hand its frames, one by one, to the browser's decoder: where the sound
// starts, and where each frame ends. Pure: node --test checks it.

import { whole } from './bytes.js'

const CRC8 = Uint8Array.from({ length: 256 }, (_, i) => {
  let c = i
  for (let k = 0; k < 8; k++) c = c & 0x80 ? (c << 1) ^ 0x07 : c << 1
  return c
})
const CRC16 = Uint16Array.from({ length: 256 }, (_, i) => {
  let c = i << 8
  for (let k = 0; k < 8; k++) c = c & 0x8000 ? (c << 1) ^ 0x8005 : c << 1
  return c
})

// A file can say any size of itself. These are far more than any music has.
const BLOCKS = 1024 // of names, covers and the like before the sound
const FRAME = 4 << 20 // bytes: the largest there can be, of 65,535 samples in eight channels, takes about two million

/**
 * The file's description, or null when there is not even that.
 * @param {Uint8Array} bytes its first ones
 * @returns {{ rate: number, channels: number, samples: number, block: number, description: Uint8Array<ArrayBuffer> } | null}
 */
export function streamInfo(bytes) {
  if (bytes.length < 42) return null
  if (String.fromCharCode(...bytes.subarray(0, 4)) !== 'fLaC' || (bytes[4] & 0x7f) !== 0) throw new Error('not FLAC')
  const description = bytes.slice(0, 42)
  description[4] = 0x80 // the only block the decoder is told about
  return {
    rate: (bytes[18] << 12) | (bytes[19] << 4) | (bytes[20] >> 4),
    channels: ((bytes[20] >> 1) & 7) + 1,
    samples: (bytes[21] & 15) * 2 ** 32 + (((bytes[22] << 24) | (bytes[23] << 16) | (bytes[24] << 8) | bytes[25]) >>> 0),
    block: (bytes[8] << 8) | bytes[9],
    description: /** @type {Uint8Array<ArrayBuffer>} */ (description)
  }
}

/** Where the sound starts. Covers sit before it, megabytes of them: they are stepped over, not read. @param {import('./bytes.js').Bytes} file */
export async function soundStart(file) {
  let start = 4
  let here = { from: 0, bytes: await file.read(0) }
  for (let n = 0; n < BLOCKS; n++) {
    if (start + 4 > here.from + here.bytes.length) here = { from: start, bytes: await whole(file, start, 4096) }
    const b = here.bytes.subarray(start - here.from)
    if (b.length < 4) break
    start += 4 + ((b[1] << 16) | (b[2] << 8) | b[3])
    if (b[0] & 0x80) return start
  }
  throw new Error('unreadable')
}

/** Bytes a frame's header can take. */
const HEADER = 16

/** The frame header at `i`, or null when there is none there. @param {Uint8Array} b @param {number} i */
function header(b, i) {
  if (b[i] !== 0xff || (b[i + 1] & 0xfe) !== 0xf8 || b[i + 3] & 1) return null
  const size = b[i + 2] >> 4
  const rate = b[i + 2] & 15
  if (size === 0 || rate === 15) return null
  let at = i + 4
  const first = b[at++]
  let number = first
  if (first & 0x80) {
    const more = Math.clz32(~(first << 24)) - 1
    if (more < 1 || more > 6) return null
    number = first & (0x3f >> more)
    for (let k = 0; k < more; k++) number = number * 64 + (b[at++] & 0x3f)
  }
  let count = size === 1 ? 192 : size < 6 ? 576 << (size - 2) : 256 << (size - 8)
  if (size === 6) count = b[at++] + 1
  else if (size === 7) count = ((b[at++] << 8) | b[at++]) + 1
  at += rate === 12 ? 1 : rate > 12 ? 2 : 0
  let crc = 0
  for (let k = i; k < at; k++) crc = CRC8[crc ^ b[k]]
  return crc === b[at] ? { number, count, bySample: (b[i + 1] & 1) === 1 } : null
}

/**
 * The first frame that starts in a piece taken from anywhere in the sound, or null. Its header must
 * be followed, further on, by the header of the next one: a look-alike is not.
 * @param {Uint8Array} bytes @param {number} block samples in a frame, as the file says
 * @returns {{ at: number, sample: number } | null}
 */
export function findFrame(bytes, block) {
  for (let i = 0; i < bytes.length - HEADER; i++) {
    const h = bytes[i] === 0xff ? header(bytes, i) : null
    if (!h) continue
    const next = h.bySample ? h.number + h.count : h.number + 1
    for (let j = i + 8; j < bytes.length - HEADER; j++) {
      if (bytes[j] === 0xff && header(bytes, j)?.number === next) return { at: i, sample: h.bySample ? h.number : h.number * block }
    }
  }
  return null
}

/**
 * How many samples there are up to the end of the last frame in the last bytes of a file, or 0 when none is found. It must
 * follow another, as `findFrame` has it, or be the only one there is.
 * @param {Uint8Array} bytes @param {number} block samples in a frame, as the file says
 */
export function samplesTo(bytes, block) {
  const awaited = new Set([0])
  let samples = 0
  for (let i = 0; i < bytes.length - HEADER; i++) {
    const h = bytes[i] === 0xff ? header(bytes, i) : null
    if (!h) continue
    if (awaited.has(h.number)) samples = (h.bySample ? h.number : h.number * block) + h.count
    awaited.add(h.bySample ? h.number + h.count : h.number + 1)
  }
  return samples
}

/**
 * Cuts a FLAC's sound into frames. A frame ends where its checksum closes and the header of the
 * very next frame begins; a look-alike inside the sound passes neither test. One that grows past any
 * frame there can be is the last: what follows is damaged, or is no sound, and it gives null from then on.
 */
export function frameCutter() {
  let held = new Uint8Array(0)
  let seen = 0 // bytes of the current frame already added to its checksum
  let crc = 0
  let closed = 0 // the last place where the checksum closed
  let over = false
  /** @type {ReturnType<typeof header>} */
  let current = null

  /** @param {Uint8Array} bytes @param {boolean} [last] @returns {Uint8Array<ArrayBuffer>[] | null} */
  return function cut(bytes, last = false) {
    if (over) return null
    const all = new Uint8Array(held.length + bytes.length)
    all.set(held)
    all.set(bytes, held.length)
    /** @type {Uint8Array<ArrayBuffer>[]} */
    const frames = []
    let from = 0
    if (!current && all.length >= HEADER) {
      current = header(all, 0)
      if (!current) throw new Error('damaged FLAC')
    }
    let i = seen
    const end = last ? all.length : all.length - HEADER
    for (; i < end; i++) {
      if (crc === 0 && i > from) {
        closed = i
        const next = all[i] === 0xff ? header(all, i) : null
        if (next && current && next.number === (current.bySample ? current.number + current.count : current.number + 1)) {
          frames.push(all.slice(from, i))
          from = i
          current = next
        }
      }
      crc = ((crc << 8) & 0xffff) ^ CRC16[(crc >> 8) ^ all[i]]
    }
    over = last || all.length - from > FRAME
    if (over) {
      // What follows the last frame, if anything, is a tag.
      const stop = last && crc === 0 ? all.length : closed
      if (!last && stop <= from) throw new Error('damaged FLAC')
      if (stop > from) frames.push(all.slice(from, stop))
      held = new Uint8Array(0)
      return frames
    }
    held = all.slice(from)
    seen = Math.max(0, i - from)
    closed = Math.max(0, closed - from)
    return frames
  }
}

const LOOK = 1 << 17 // bytes read to find a frame: several fit

/** @param {import('./bytes.js').Bytes} file @returns {Promise<import('./bytes.js').Sound>} */
export async function openFlac(file) {
  const info = streamInfo(await whole(file, 0, 42))
  if (!info) throw new Error('empty_file')
  const { rate, channels, samples, block, description } = info
  const start = await soundStart(file)

  /**
   * Where to start reading to hear a sample: the place of a frame a little before it, and that
   * frame's first sample. A guess by proportion, corrected by what is found there.
   * @param {number} sample
   */
  async function locate(sample) {
    let low = { byte: start, sample: 0 }
    let high = { byte: file.total, sample: samples }
    for (let tries = 0; tries < 8 && sample - low.sample > rate; tries++) {
      const guess = low.byte + ((high.byte - low.byte) * (sample - low.sample)) / (high.sample - low.sample) - LOOK / 2
      const from = Math.floor(Math.max(low.byte + 1, guess))
      if (from >= high.byte) break
      const found = findFrame(await whole(file, from, LOOK), block)
      if (!found || found.sample > sample) high = { byte: from, sample: Math.min(high.sample, found?.sample ?? high.sample) }
      else low = { byte: from + found.at, sample: found.sample }
    }
    return low
  }
  async function* frames(/** @type {number} */ from) {
    const cut = frameCutter()
    while (from < file.total) {
      const bytes = await file.read(from)
      from += bytes.length
      const some = cut(bytes, !bytes.length || from >= file.total) // without more, it is shorter than it was
      if (!some) return
      yield some
    }
  }
  return {
    rate, channels, samples: samples || Infinity,
    config: { codec: 'flac', sampleRate: rate, numberOfChannels: channels, description },
    async from(sample) {
      const place = sample ? await locate(sample) : { byte: start, sample: 0 }
      return { early: sample - place.sample, pieces: frames(place.byte) }
    }
  }
}
