// How long a song lasts, for a file whose first bytes do not say it: counted from its own sound, as the page counts it when
// it plays, and never estimated. A bare MP3 or AAC is read whole for it, so nobody waits for this. Nothing is decoded.
import { open } from 'node:fs/promises'
import { openSound } from '../../src/sounds/open.js'
import { samplesTo } from '../../src/sounds/flac.js'
import { view, whole } from '../../src/sounds/bytes.js'

/** @typedef {import('../../src/sounds/bytes.js').Bytes} Bytes */

const PIECE = 256 * 1024 // read at once
const TAILS = [1 << 17, 1 << 20, 1 << 23] // where the last frame of a FLAC is looked for: the largest there can be takes about two million bytes
const PARTS = 1 << 18 // boxes gone through: a file can be made of empty ones
const LARGEST = 1 << 24 // and of one that says what is in a fragment

/** The boxes in some bytes, one after another. @param {Uint8Array<ArrayBuffer>} b @returns {{ type: string, data: Uint8Array<ArrayBuffer> }[]} */
function boxes(b) {
  const out = []
  for (let p = 0; p + 8 <= b.length; ) {
    const size = view(b).getUint32(p) || b.length - p
    if (size < 8 || p + size > b.length) break
    out.push({ type: String.fromCharCode(...b.subarray(p + 4, p + 8)), data: b.subarray(p + 8, p + size) })
    p += size
  }
  return out
}
/** @param {Uint8Array<ArrayBuffer> | undefined} b @param {string} path @returns {Uint8Array<ArrayBuffer> | undefined} */
const inside = (b, path) => path.split('/').reduce((/** @type {Uint8Array<ArrayBuffer> | undefined} */ at, type) => at && boxes(at).find((x) => x.type === type)?.data, b)
const flagsOf = (/** @type {Uint8Array<ArrayBuffer>} */ b) => view(b).getUint32(0) & 0xffffff

/** Seconds of an MP4 made of fragments, which only say how long each one is. @param {Bytes} file */
async function fragments(file) {
  /** Of the track with the sound: which it is, its units in a second, and how many a sample lasts when nobody says otherwise. */
  let [id, scale, usual, skipped, all] = [0, 0, 0, 0, 0]
  for (let at = 0, n = 0; at + 8 <= file.total && n < PARTS; n++) {
    const head = await whole(file, at, 16)
    if (head.length < 8) break
    let size = view(head).getUint32(0)
    if (size === 1 && head.length === 16) size = Number(view(head).getBigUint64(8))
    else if (size === 0) size = file.total - at
    if (size < 8 || at + size > file.total) return null // cut short: how much is missing nobody knows
    const type = String.fromCharCode(...head.subarray(4, 8))
    if (type === 'moov' || type === 'moof') {
      if (size > LARGEST) return null
      const [box] = boxes(await whole(file, at, size))
      if (!box) return null
      if (type === 'moov') {
        const trak = boxes(box.data).find((x) => x.type === 'trak' && String.fromCharCode(...(inside(x.data, 'mdia/hdlr')?.subarray(8, 12) ?? [])) === 'soun')?.data
        const [tkhd, mdhd] = [inside(trak, 'tkhd'), inside(trak, 'mdia/mdhd')]
        if (!tkhd || !mdhd) return null
        id = view(tkhd).getUint32(tkhd[0] === 1 ? 20 : 12)
        scale = view(mdhd).getUint32(mdhd[0] === 1 ? 20 : 12)
        const mvex = inside(box.data, 'mvex')
        const trex = mvex && boxes(mvex).find((x) => x.type === 'trex' && view(x.data).getUint32(4) === id)?.data
        usual = trex ? view(trex).getUint32(12) : 0
        const elst = inside(trak, 'edts/elst') // what the encoder put before the sound
        if (elst && view(elst).getUint32(4) === 1) skipped = Math.max(0, elst[0] === 1 ? Number(view(elst).getBigInt64(16)) : view(elst).getInt32(12))
      } else for (const { data } of boxes(box.data).filter((x) => x.type === 'traf')) {
        const tfhd = inside(data, 'tfhd')
        if (!tfhd || view(tfhd).getUint32(4) !== id) continue
        const said = flagsOf(tfhd)
        const each = said & 8 ? view(tfhd).getUint32(8 + (said & 1 ? 8 : 0) + (said & 2 ? 4 : 0)) : usual
        for (const { data: trun } of boxes(data).filter((x) => x.type === 'trun')) {
          const has = flagsOf(trun)
          const count = view(trun).getUint32(4)
          if (!(has & 0x100)) all += count * each
          else {
            const step = [0x100, 0x200, 0x400, 0x800].filter((flag) => has & flag).length * 4
            for (let i = 0, p = 8 + (has & 1 ? 4 : 0) + (has & 4 ? 4 : 0); i < count; i++, p += step) all += view(trun).getUint32(p)
          }
        }
      }
    }
    at += size
  }
  return scale && all > skipped ? (all - skipped) / scale : null
}

/** Seconds of a FLAC that was written without knowing where it would end: its last frame says which it is. @param {Bytes} file @param {number} rate @param {Uint8Array} said its description */
async function toTheLastFrame(file, rate, said) {
  for (const size of TAILS) {
    const from = Math.max(0, file.total - size)
    const samples = samplesTo(await whole(file, from, size), (said[8] << 8) | said[9])
    if (samples) return samples / rate
    if (!from) break
  }
  return null
}

/** Milliseconds, or null when the file is damaged and nobody can tell. @param {string} path @returns {Promise<number | null>} */
export async function lengthOf(path) {
  const file = await open(path, 'r')
  try {
    const { size: total } = await file.stat()
    /** @type {Bytes} */
    const bytes = {
      total,
      async read(from, size = PIECE) {
        const b = new Uint8Array(Math.max(0, Math.min(size, total - from)))
        return b.length ? b.subarray(0, (await file.read(b, 0, b.length, from)).bytesRead) : b
      }
    }
    const sound = await openSound(bytes).catch(() => null)
    const seconds = sound && Number.isFinite(sound.samples) ? sound.samples / sound.rate
      : sound?.config?.codec === 'flac' ? await toTheLastFrame(bytes, sound.rate, /** @type {Uint8Array} */ (sound.config.description))
        : sound ? null : await fragments(bytes).catch(() => null)
    return seconds && seconds > 0 && Number.isFinite(seconds) ? Math.round(seconds * 1000) : null
  } finally {
    await file.close()
  }
}
