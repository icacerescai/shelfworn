// node tools/reader/sounds.mjs: cuts the sounds of the volumes out of real recordings, all CC0 (docs/licences.md has who made each).
// Three sets go to dist/sounds/, each take as a file and `all.mp3` with a whole reading, to choose by ear; WIRED goes to public/paper/pages.mp3,
// one file with every take, and src/reader/takes.js says where each one is in it.
// The recordings come from the previews Freesound lets anyone hear, and are kept in dist/sounds/recordings. It needs ffmpeg.
import { execFile, spawn } from 'node:child_process'
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const TO = join(ROOT, 'dist/sounds')
const RATE = 44100
const WIRED = 'soft' // no two kinds of take in it are as long: that is how the checks tell them apart

/** A cut: the recording, where it begins, how long it is, and over what height it is made softer, in Hz. @typedef {[id: number, from: number, long: number, soft?: number]} Cut */
/** @typedef {{ turns: Cut[], quick: Cut[], flicks: { from: Cut, many: number }, rustle: Cut, open: Cut[], close: Cut[], out: Cut[], back: Cut[] }} Set */

/** Whose account each one is in: it is part of the preview's address. @type {Record<number, number>} */
const OF = { 734547: 13973196, 403569: 3012788, 755251: 9616576, 856497: 13504080, 699337: 5872390, 638380: 12385710, 862315: 71257, 822563: 71257, 164806: 1460963, 561017: 9160390 }

/** @type {Record<string, Set>} */
const SETS = {
  // One book, close to one microphone, in a room without a sound: thick pages with a body.
  soft: {
    turns: [[734547, 16.86, 0.66, 5200], [734547, 39.06, 0.84, 5200], [734547, 25.48, 0.62, 4600], [734547, 41.4, 0.5, 4600]],
    quick: [[734547, 40.62, 0.32, 5200], [734547, 17.95, 0.36, 4600], [734547, 25.66, 0.34, 4600], [734547, 16.98, 0.36, 5200]],
    flicks: { from: [734547, 29.3, 3.8, 5200], many: 8 },
    rustle: [755251, 0.4, 1.05, 2800],
    open: [[734547, 0.02, 0.95, 4600], [734547, 8.41, 0.83]],
    close: [[734547, 43.36, 0.48], [734547, 13.8, 0.46]],
    out: [[403569, 0.56, 1.1, 2600], [403569, 13.25, 0.97, 2400]],
    back: [[403569, 10.5, 0.93, 2400], [403569, 26.0, 1.0, 2400]]
  },
  // Heavier paper, slower through the air.
  heavy: {
    turns: [[755251, 0.4, 1.15, 3200], [755251, 4.3, 0.95, 3200], [755251, 5.95, 1.1, 3200], [755251, 2.5, 0.95, 3200]],
    quick: [[755251, 4.36, 0.42, 3200], [699337, 0, 0.34], [755251, 6.0, 0.42, 3200], [856497, 0.28, 0.45]],
    flicks: { from: [856497, 1.92, 1, 4000], many: 8 },
    rustle: [755251, 0.5, 0.95, 3200],
    open: [[638380, 0, 0.8]],
    close: [[862315, 0, 0.3]],
    out: [[561017, 4.3, 1.0, 3000]],
    back: [[403569, 10.5, 0.95, 2400]]
  },
  // A hardback with thinner pages: brighter, and the nearest to what is not wanted.
  crisp: {
    turns: [[164806, 2.22, 0.66, 6000], [164806, 3.95, 0.58, 6000], [164806, 0.7, 0.64, 6000], [164806, 7.4, 0.6, 6000]],
    quick: [[164806, 12.5, 0.4, 6000], [164806, 4.05, 0.38, 6000], [164806, 2.4, 0.4, 6000], [164806, 19.7, 0.42, 6000]],
    flicks: { from: [164806, 15.9, 2.5, 6000], many: 8 },
    rustle: [164806, 18.66, 0.68, 5000],
    open: [[164806, 25.42, 0.4]],
    close: [[164806, 21.44, 0.5]],
    out: [[822563, 0, 0.6, 4000]],
    back: [[403569, 26.0, 1.0, 2400]]
  }
}

const run = promisify(execFile)
/** @type {Map<number, Promise<Float32Array>>} */
const heard = new Map()
/** A recording, as numbers. @param {number} id */
function recording(id) {
  let one = heard.get(id)
  if (!one) heard.set(id, one = (async () => {
    const at = join(TO, 'recordings', `${id}.mp3`)
    if (!(await readFile(at).catch(() => null))) {
      const answer = await fetch(`https://cdn.freesound.org/previews/${Math.floor(id / 1000)}/${id}_${OF[id]}-hq.mp3`)
      if (!answer.ok) throw new Error(`${id}: ${answer.status}`)
      await writeFile(at, Buffer.from(await answer.arrayBuffer()))
    }
    const { stdout } = await run('ffmpeg', ['-v', 'error', '-i', at, '-ac', '1', '-ar', String(RATE), '-f', 'f32le', '-'], { encoding: 'buffer', maxBuffer: 1 << 28 })
    return new Float32Array(stdout.buffer.slice(stdout.byteOffset, stdout.byteOffset + (stdout.length & ~3)))
  })())
  return one
}
/** One pass of a filter of two poles. @param {Float32Array} data @param {'lowpass' | 'highpass'} kind @param {number} at Hz @param {number} [q] */
function filter(data, kind, at, q = 0.6) {
  const w = (2 * Math.PI * at) / RATE
  const [c, a] = [Math.cos(w), Math.sin(w) / (2 * q)]
  const low = kind === 'lowpass'
  const [b0, b1] = low ? [(1 - c) / 2, 1 - c] : [(1 + c) / 2, -(1 + c)]
  let [x1, x2, y1, y2] = [0, 0, 0, 0]
  return data.map((x) => {
    const y = (b0 * (x + x2) + b1 * x1 + 2 * c * y1 - (1 - a) * y2) / (1 + a)
    ;[x2, x1, y2, y1] = [x1, x, y1, y]
    return y
  })
}
const LONG = Math.round(RATE * 0.02)
/** How loud each fiftieth of a second is. @param {Float32Array} data */
const levels = (data) => Array.from({ length: Math.max(1, Math.floor(data.length / LONG)) }, (_, i) => Math.sqrt(data.subarray(i * LONG, (i + 1) * LONG).reduce((sum, v) => sum + v * v, 0) / LONG))
/** As loud as `loud` over its loudest stretch, with no peak that would break. @param {Float32Array} data @param {number} loud */
function even(data, loud) {
  const times = Math.min(loud / Math.max(1e-6, ...levels(data)), 0.85 / data.reduce((most, v) => Math.max(most, Math.abs(v)), 1e-6))
  return data.map((v) => v * times)
}
/** It comes and goes without a click. @param {Float32Array} data @param {number} comes seconds @param {number} goes */
const ends = (data, comes, goes) => data.map((v, i) => v * Math.min(1, i / (comes * RATE)) * Math.min(1, (data.length - 1 - i) / (goes * RATE)) ** 1.5)
/** @param {Cut} cut @param {number} [low] what is under this is the table, and not the paper */
async function cut([id, from, long, soft], low = 70) {
  const whole = await recording(id)
  // From a little before, for the filters to be under way.
  const lead = Math.min(from, 0.05)
  let data = filter(whole.slice(Math.round((from - lead) * RATE), Math.round((from + long) * RATE)), 'highpass', low)
  if (soft) data = filter(data, 'lowpass', soft)
  return data.slice(Math.round(lead * RATE))
}
/** Single pages of a book that is leafed through: the loudest moments, well apart. @param {Set['flicks']} of */
async function flicksOf({ from, many }) {
  const data = await cut(from, 200)
  const step = Math.round(RATE * 0.004)
  const loud = Array.from({ length: Math.floor(data.length / step) }, (_, i) => data.subarray(i * step, (i + 1) * step).reduce((sum, v) => sum + v * v, 0))
  const order = loud.map((v, i) => ({ v, at: i * step })).sort((a, b) => b.v - a.v)
  /** @type {number[]} */
  const at = []
  for (const one of order) {
    if (at.length === many) break
    if (one.at > RATE * 0.02 && one.at < data.length - RATE * 0.08 && at.every((a) => Math.abs(a - one.at) > RATE * 0.045)) at.push(one.at)
  }
  return at.sort((a, b) => a - b).map((a) => even(ends(data.slice(a - Math.round(RATE * 0.008), a + Math.round(RATE * 0.062)), 0.003, 0.05), 0.2))
}
/** Paper that slides with no beginning and no end: as loud all along, and its end is mixed into its start. @param {Cut} of */
async function loopOf(of) {
  const data = await cut(of, 250)
  const loud = levels(data)
  const usual = [...loud].sort((a, b) => a - b)[loud.length >> 1]
  const around = loud.map((_, i) => { const some = loud.slice(Math.max(0, i - 2), i + 3); return some.reduce((a, b) => a + b) / some.length })
  const flat = data.map((v, i) => {
    const at = Math.min(around.length - 1, Math.max(0, i / LONG - 0.5))
    const [a, b] = [around[Math.floor(at)], around[Math.min(around.length - 1, Math.floor(at) + 1)]]
    return v * Math.min(4, usual / Math.max(1e-5, a + (b - a) * (at % 1)))
  })
  const over = Math.round(RATE * 0.2)
  const long = flat.length - over
  return even(flat.slice(0, long).map((v, i) => (i < over ? v * Math.sqrt(i / over) + flat[long + i] * Math.sqrt(1 - i / over) : v)), 0.2)
}
/** @param {Set} set @returns {Promise<Record<string, Float32Array[]>>} */
async function takesOf(set) {
  const all = (/** @type {Cut[]} */ cuts, /** @type {number} */ comes, /** @type {number} */ goes, low = 70) => Promise.all(cuts.map(async (one) => even(ends(await cut(one, low), comes, goes), 0.2)))
  const [turns, quick, flicks, rustle, open, close, out, back] = await Promise.all([
    all(set.turns, 0.03, 0.16, 110), all(set.quick, 0.02, 0.14, 110), flicksOf(set.flicks), loopOf(set.rustle),
    all(set.open, 0.012, 0.2), all(set.close, 0.004, 0.16, 50), all(set.out, 0.03, 0.2), all(set.back, 0.03, 0.2)
  ])
  return { turns, quick, flicks, rustle: [rustle], open, close, out, back }
}

/** @param {string} to @param {Float32Array} data @param {string} [bits] */
const save = (to, data, bits = '96k') => new Promise((done, fail) => {
  const coder = spawn('ffmpeg', ['-v', 'error', '-y', '-f', 'f32le', '-ar', String(RATE), '-ac', '1', '-i', '-', '-map_metadata', '-1', '-b:a', bits, to], { stdio: ['pipe', 'inherit', 'inherit'] })
  coder.on('close', (code) => (code ? fail(new Error(`${to}: ${code}`)) : done(undefined))).on('error', fail)
  coder.stdin.end(Buffer.from(data.buffer, data.byteOffset, data.byteLength))
})
/** Sounds one after another, or one over another. @param {{ at: number, data: Float32Array, loud?: number }[]} all */
function mixed(all) {
  const whole = new Float32Array(Math.ceil(Math.max(...all.map(({ at, data }) => at * RATE + data.length)) + RATE * 0.2))
  for (const { at, data, loud = 1 } of all) data.forEach((v, i) => { whole[Math.round(at * RATE) + i] += v * loud })
  return whole
}
/** A whole reading: out, open, four slow pages, four quick ones, many at once, closed and back. @param {Record<string, Float32Array[]>} s */
const reading = (s) => mixed([
  { at: 0.2, data: s.out[0] }, { at: 2, data: s.open[0] }, ...s.turns.map((data, i) => ({ at: 3.6 + i * 1.5, data })), ...s.quick.map((data, i) => ({ at: 9.8 + i * 0.6, data })),
  ...Array.from({ length: 24 }, (_, i) => ({ at: 12.8 + i * 0.045 + (i % 3) * 0.006, data: s.flicks[(i * 5) % s.flicks.length], loud: 0.6 })), { at: 14.6, data: s.close[0] }, { at: 15.8, data: s.back[0] }
])

await mkdir(join(TO, 'recordings'), { recursive: true })
const sets = await Promise.all(Object.entries(SETS).map(async ([name, set]) => /** @type {const} */ ([name, await takesOf(set)])))
for (const [name, takes] of sets) {
  const folder = join(TO, name)
  await rm(folder, { recursive: true, force: true })
  await mkdir(folder, { recursive: true })
  await Promise.all([save(join(folder, 'all.mp3'), reading(takes), '128k'), ...Object.entries(takes).flatMap(([what, some]) => some.map((data, i) => save(join(folder, `${what}-${i + 1}.mp3`), data, '128k')))])
}
const wired = Object.entries(sets.find(([name]) => name === WIRED)?.[1] ?? {})
const GAP = 0.12 // seconds of silence between takes: what codes them spreads each one a little
let at = GAP
/** @type {{ at: number, data: Float32Array }[]} */
const placed = []
const marks = wired.map(([what, some]) => `  ${what}: [${some.map((data) => {
  const mark = `[${at.toFixed(4)}, ${(data.length / RATE).toFixed(4)}]`
  placed.push({ at, data })
  at += data.length / RATE + GAP
  return mark
}).join(', ')}]`)
await mkdir(join(ROOT, 'public/paper'), { recursive: true })
await save(join(ROOT, 'public/paper/pages.mp3'), mixed(placed), '80k')
await writeFile(join(ROOT, 'src/reader/takes.js'), `// Written by tools/reader/sounds.mjs: where each take begins in public/paper/pages.mp3, and how long it is, in seconds.
/** @type {Record<'turns' | 'quick' | 'flicks' | 'rustle' | 'open' | 'close' | 'out' | 'back', [from: number, long: number][]>} */
export const TAKES = {
${marks.join(',\n')}
}
`)
console.log(`${TO}\n${WIRED}: ${at.toFixed(1)} s, ${Math.round((await readFile(join(ROOT, 'public/paper/pages.mp3'))).length / 1024)} KB`)
