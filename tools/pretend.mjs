// A collection of any size that is nobody's: made-up names and painted covers, to see how far the app goes.
import { crc32, deflateSync } from 'node:zlib'
import { seeded } from '../src/art.js'

const SIZE = 1000
/** @param {string} type @param {Buffer} data */
function chunk(type, data) {
  const body = Buffer.concat([Buffer.from(type, 'latin1'), data])
  const out = Buffer.alloc(body.length + 8)
  out.writeUInt32BE(data.length, 0)
  body.copy(out, 4)
  out.writeUInt32BE(crc32(body), body.length + 4)
  return out
}

/** Rings and stripes with some grain: as hard to unpack as a photograph. @param {number} i */
export function cover(i) {
  const random = seeded(`cover ${i}`)
  const [a, b] = [0, 1].map(() => [random() * 255, random() * 255, random() * 255])
  const [cx, cy, wide, slant] = [random() * SIZE, random() * SIZE, 30 + random() * 120, random() * 2 - 1]
  const rows = Buffer.alloc(SIZE * (SIZE * 3 + 1))
  for (let y = 0, at = 0; y < SIZE; y++) {
    at++
    for (let x = 0; x < SIZE; x++) {
      const k = 0.5 + 0.5 * Math.sin((Math.hypot(x - cx, y - cy) + slant * x) / wide)
      const grain = ((x * 7919 + y * 104729) % 23) - 11
      for (let c = 0; c < 3; c++) rows[at++] = Math.max(0, Math.min(255, a[c] * k + b[c] * (1 - k) + grain))
    }
  }
  const head = Buffer.alloc(13)
  head.writeUInt32BE(SIZE, 0)
  head.writeUInt32BE(SIZE, 4)
  head.set([8, 2, 0, 0, 0], 8)
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', deflateSync(rows, { level: 1 })), chunk('IEND', Buffer.alloc(0))])
}

/**
 * The picture of a disc, as the Cover Art Archive has them: a scan with paper round it and the disc, with rings of its own colours, on it.
 * @param {number} i
 */
export function discArt(i) {
  const side = 600
  const random = seeded(`disc ${i}`)
  const [a, b] = [0, 1].map(() => [random() * 255, random() * 255, random() * 255])
  const rows = Buffer.alloc(side * (side * 3 + 1))
  for (let y = 0, at = 0; y < side; y++) {
    at++
    for (let x = 0; x < side; x++) {
      const r = Math.hypot(x - side / 2, y - side / 2)
      const k = 0.5 + 0.5 * Math.sin(r / 9)
      const on = r < side * 0.46 && r > side * 0.1
      for (let c = 0; c < 3; c++) rows[at++] = on ? a[c] * k + b[c] * (1 - k) : r <= side * 0.1 ? 250 : 238
    }
  }
  const head = Buffer.alloc(13)
  head.writeUInt32BE(side, 0)
  head.writeUInt32BE(side, 4)
  head.set([8, 2, 0, 0, 0], 8)
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', deflateSync(rows, { level: 1 })), chunk('IEND', Buffer.alloc(0))])
}

/**
 * @param {number} n @param {{ doubleEvery?: number, art?: boolean }} [more] `doubleEvery`: one album of each so many is a case of two discs, of ten tracks each; `art`: every second album has its disc's picture
 * @returns {Parameters<typeof import('../server/app.mjs').createApp>[0]}
 */
export function pretendCollection(n, { doubleEvery = 0, art = false } = {}) {
  const covers = Array.from({ length: 12 }, (_, i) => cover(i))
  const discs = art ? Array.from({ length: 4 }, (_, i) => discArt(i)) : []
  const two = (/** @type {number} */ i) => doubleEvery > 0 && i % doubleEvery === 2
  const albums = Array.from({ length: n }, (_, i) => {
    const artist = Math.floor(i / 3)
    return { id: `l${String(i).padStart(12, '0')}`, title: `Record number ${i + 1}`, artist: `Somebody ${String(artist + 1).padStart(3, '0')}`, year: 1960 + ((artist * 7 + i) % 64), tracks: two(i) ? 20 : 10, ...(two(i) ? { discs: 2, discTracks: [10, 10] } : { discs: 1 }), hasCover: true }
  })
  return {
    albums,
    cover: async (/** @type {string} */ id) => ({ bytes: covers[Number(id.slice(1)) % covers.length], type: 'image/png' }),
    ...(art ? { discArt: async (/** @type {string} */ id, /** @type {number} */ disc = 1) => (Number(id.slice(1)) % 2 ? null : { bytes: discs[(Number(id.slice(1)) + disc) % discs.length], type: 'image/png' }) } : {}),
    tracks: (/** @type {string} */ id) => Array.from({ length: two(Number(id.slice(1))) ? 20 : 10 }, (_, i) => ({ id: `t${id.slice(1)}-${i}`, title: `Song ${(i % 10) + 1}`, seconds: 200, disc: i < 10 ? 1 : 2, number: (i % 10) + 1 })),
    audio: async () => ({ path: '', size: 0, missing: 'file_gone' })
  }
}
