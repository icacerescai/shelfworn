// How long the signature stays goes by when the shelf is ready: before its pile has landed, in the middle, or late, when it
// plays whole. And the same with a tap, with less movement, drawn by the page itself, and with no sound. Its sound goes down
// with it, and does not cut. The page is made up and has nothing but the signature, so that the shelf is ready when this says.
// The sound is what the page sent out; nothing of it is heard here.
//
//   node tools/signature-short.mjs [--to folder]     and leaves the sound of the three there, one after another, as a WAV
import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import { openPage } from './browser.mjs'
import { pretendCollection } from './pretend.mjs'

const { values } = parseArgs({ options: { to: { type: 'string' } } })
const [LANDED, ENDS, WHOLE] = [2.02, 0.8, 6] // seconds: the pile is there, how long an early end takes, and all of it
const SLOW = 0.45 // how much later a busy PC may be
const RATE = 48000

/** Runs in the page: keeps the sound that goes out, and says when the signature starts to leave. */
function world() {
  const it = /** @type {any} */ (window)
  it.contexts = 0
  /** @type {{ at: number, data: Float32Array }[]} */
  it.sound = []
  const Real = AudioContext
  it.AudioContext = class extends Real {
    constructor() {
      super({ sampleRate: 48000 })
      it.contexts++
      const ear = this.createScriptProcessor(1024, 1, 1)
      ear.onaudioprocess = ({ inputBuffer, playbackTime }) => void it.sound.push({ at: playbackTime, data: inputBuffer.getChannelData(0).slice() })
      it.ear = ear
      ear.connect(this.destination) // it sends nothing on
    }
  }
  const { connect } = AudioNode.prototype
  AudioNode.prototype.connect = function (/** @type {any[]} */ ...args) {
    if (args[0] instanceof AudioDestinationNode && this !== it.ear) connect.call(this, it.ear)
    return /** @type {any} */ (connect).apply(this, args)
  }
  const { start } = AudioBufferSourceNode.prototype
  AudioBufferSourceNode.prototype.start = function (when = 0, /** @type {any[]} */ ...rest) {
    it.soundAt = when
    return start.call(this, when, ...rest)
  }
  new MutationObserver(() => {
    if (document.getElementById('signature')?.style.pointerEvents === 'none') it.left ??= performance.now()
  }).observe(document, { subtree: true, childList: true, attributeFilter: ['style'] })
}

/**
 * Opens it, and has the shelf ready `ready` seconds after it began.
 * @param {string} name @param {{ ready: number, tap?: number, calm?: boolean, itself?: boolean, volume?: number }} how `itself`: no worker draws it
 */
async function plays(name, { ready, tap, calm = false, itself = false, volume = 0.8 }) {
  await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: calm ? 'reduce' : 'no-preference' }])
  await page.evaluate((volume) => (sessionStorage.clear(), localStorage.setItem('volume', String(volume))), volume)
  await page.goto(`${home}alone${itself ? '?itself' : ''}`)
  await page.evaluate(async (ready, tap) => {
    const it = /** @type {any} */ (window)
    const { signature } = await import(/** @type {string} */ ('/src/signature.js'))
    const mark = /** @type {PerformanceMark | undefined} */ (performance.getEntriesByName('signature begins')[0])
    it.began = mark?.detail ?? performance.now()
    const at = (/** @type {number} */ s, /** @type {() => void} */ then) => setTimeout(then, it.began + s * 1000 - performance.now())
    at(ready, () => {
      it.readied = performance.now()
      signature.ready()
    })
    if (tap !== undefined) at(tap, () => {
      it.tapped = performance.now()
      document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true }))
    })
    await signature.over
  }, ready, tap)
  await wait(800) // the last of the sound, and the passage
  const got = await page.evaluate(() => {
    const it = /** @type {any} */ (window)
    const went = /** @type {PerformanceMark | undefined} */ (performance.getEntriesByName('signature')[0])?.detail
    const s = (/** @type {number | undefined} */ t) => (t === undefined ? null : (t - it.began) / 1000)
    const length = Math.max(0, ...it.sound.map((/** @type {any} */ p) => p.at + p.data.length / 48000))
    const all = new Float32Array(Math.ceil(length * 48000) + 1)
    for (const { at, data } of it.sound) all.set(data, Math.round(at * 48000))
    let sound = ''
    const bytes = new Uint8Array(all.slice(Math.round((it.soundAt ?? 0) * 48000)).buffer)
    for (let i = 0; i < bytes.length; i += 8192) sound += String.fromCharCode(...bytes.subarray(i, i + 8192))
    return { left: Number(s(it.left)), readied: s(it.readied), tapped: s(it.tapped), contexts: it.contexts, went, gone: !document.getElementById('signature'), sound: btoa(sound) }
  })
  const raw = Buffer.from(got.sound, 'base64')
  const sound = new Float32Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.length))
  assert.ok(got.gone, `${name}: it is still there`)
  console.log(`${name}: ready at ${got.readied?.toFixed(2)} s, ${got.tapped === null ? '' : `tapped at ${got.tapped.toFixed(2)} s, `}it leaves at ${got.left.toFixed(2)} s${got.went ? `, ${got.went.pictures} pictures, the longest wait ${got.went.worst} ms` : ''}`)
  return { ...got, sound, name }
}
/** @param {{ left: number, name: string }} it @param {number} at */
const leavesAt = ({ left, name }, at) => assert.ok(left > at - 0.05 && left < at + SLOW, `${name}: it left at ${left.toFixed(2)} s and not at ${at.toFixed(2)}`)

/** How loud, from one second to another. @param {Float32Array} sound @param {number} from @param {number} to */
const loud = (sound, from, to) => {
  const part = sound.subarray(Math.round(from * RATE), Math.round(to * RATE))
  return part.length ? Math.sqrt(part.reduce((n, v) => n + v * v, 0) / part.length) : 0
}
/**
 * From where it began to leave, its sound is that of the whole one going down: never a step, and nothing left at the end.
 * @param {{ sound: Float32Array, name: string }} it @param {Float32Array} whole @param {number} from
 */
function goesDown({ sound, name }, whole, from) {
  // They begin at the same sample, or the next: the best fit says.
  let [shift, best] = [0, Infinity]
  for (let s = -1200; s <= 1200; s++) {
    let off = 0
    for (let i = Math.round(0.6 * RATE); i < Math.round(1.6 * RATE); i += 7) off += Math.abs(sound[i] - (whole[i + s] ?? 0))
    if (off < best) [shift, best] = [s, off]
  }
  let [strays, cut] = [0, 0]
  /** @type {number | null} */
  let last = null
  for (let i = Math.round((from - 0.1) * RATE); i < Math.min(sound.length, Math.round((from + 1.1) * RATE)); i++) {
    const it = whole[i + shift] ?? 0
    if (Math.abs(it) < 0.02) continue
    const left = sound[i] / it
    if (i < (from - 0.05) * RATE) strays = Math.max(strays, Math.abs(left - 1))
    else if (last !== null) cut = Math.max(cut, Math.abs(left - last))
    last = left
  }
  console.log(`  its sound: ${[0, 0.1, 0.2, 0.3, 0.4].map((s) => (loud(sound, from + s, from + s + 0.1) / (loud(whole, from + s + shift / RATE, from + s + 0.1 + shift / RATE) || 1)).toFixed(2)).join(' ')} of the whole one, each tenth of a second from ${from.toFixed(2)} s`)
  assert.ok(strays < 0.03, `${name}: its sound is another before it leaves (${strays.toFixed(3)})`)
  assert.ok(cut < 0.05, `${name}: its sound is cut (${cut.toFixed(3)})`)
  assert.ok(loud(sound, from + 0.8, from + 1) < 0.001, `${name}: its sound stays after it`)
}

const wait = (/** @type {number} */ ms) => new Promise((resolve) => setTimeout(resolve, ms))
const { page, port, close } = await openPage({ width: 393, height: 851, gpu: false, mobile: true, query: 'light', collection: pretendCollection(3), first: true })
const home = `http://127.0.0.1:${port}/`
try {
  await page.setRequestInterception(true)
  page.on('request', (r) => void (new URL(r.url()).pathname === '/alone'
    ? r.respond({ contentType: 'text/html', body: '<!doctype html><title>.</title><style>:root{--page:#151018;--bright:#f5ebdd}body{margin:0;background:#445}</style><body>' })
    : r.continue()))
  await page.evaluateOnNewDocument(world)
  await page.evaluateOnNewDocument(() => {
    sessionStorage.removeItem('signed')
    if (location.search === '?itself') /** @type {any} */ (window).Worker = class { constructor() { throw new Error('made up: no worker here') } }
  })

  const late = await plays('ready late', { ready: 4.9 })
  leavesAt(late, WHOLE)
  assert.equal(late.went.early, null)
  const early = await plays('ready before the pile has landed', { ready: 0.3 })
  leavesAt(early, LANDED + ENDS)
  goesDown(early, late.sound, early.went.early)
  const middle = await plays('ready in the middle', { ready: 3.3 })
  leavesAt(middle, middle.went.early + ENDS)
  assert.ok(middle.went.early >= 3.29 && middle.went.early < 3.3 + SLOW)
  goesDown(middle, late.sound, middle.went.early)
  assert.ok(loud(late.sound, 0, WHOLE) > 0.01, 'the whole one had no sound')
  console.log('ok: it leaves when the shelf is ready, never before the pile has landed, and late it plays whole; its sound goes down with it')

  const tapped = await plays('tapped as it plays, the shelf ready', { ready: 0.3, tap: 1.2 })
  leavesAt(tapped, Number(tapped.tapped))
  const leaving = await plays('tapped as it leaves', { ready: 0.3, tap: 2.3 })
  leavesAt(leaving, Number(leaving.tapped))
  const waiting = await plays('tapped before the shelf is ready', { ready: 2.6, tap: 1.2 })
  leavesAt(waiting, Number(waiting.readied))
  for (const it of [tapped, leaving, waiting]) assert.ok(loud(it.sound, Number(it.tapped) + 0.25, 9) < 0.001, `${it.name}: its sound goes on`)
  console.log('ok: a tap ends it at once, also while it is leaving')

  const calm = await plays('with less movement', { ready: 0.3, calm: true })
  leavesAt(calm, 0.3)
  assert.deepEqual([calm.contexts, calm.went], [0, undefined], 'it moved, or sounded')
  const mute = await plays('with no sound', { ready: 0.3, volume: 0 })
  leavesAt(mute, LANDED + ENDS)
  assert.equal(mute.contexts, 0, 'it made a sound')
  console.log('ok: with less movement it stays only until the shelf is ready, and with no sound it is as long')

  const itself = await plays('drawn by the page, ready at once', { ready: 0.3, itself: true })
  leavesAt(itself, LANDED + ENDS)
  goesDown(itself, late.sound, LANDED + 0.05)
  leavesAt(await plays('drawn by the page, ready late', { ready: 4.9, itself: true }), WHOLE)
  console.log('ok: and all of it the same when the page draws it itself')

  if (values.to) {
    const gap = new Float32Array(RATE * 1.2)
    const all = [early.sound, gap, middle.sound, gap, late.sound]
    const data = Buffer.concat(all.map((part) => Buffer.from(Int16Array.from(part, (v) => Math.max(-1, Math.min(1, v)) * 32767).buffer)))
    const head = Buffer.alloc(44)
    head.write('RIFF', 0)
    head.writeUInt32LE(36 + data.length, 4)
    head.write('WAVEfmt ', 8)
    head.writeUInt32LE(16, 16)
    head.writeUInt16LE(1, 20)
    head.writeUInt16LE(1, 22)
    head.writeUInt32LE(RATE, 24)
    head.writeUInt32LE(RATE * 2, 28)
    head.writeUInt16LE(2, 32)
    head.writeUInt16LE(16, 34)
    head.write('data', 36)
    head.writeUInt32LE(data.length, 40)
    await mkdir(values.to, { recursive: true })
    await writeFile(join(values.to, 'signature-three.wav'), Buffer.concat([head, data]))
    console.log(join(values.to, 'signature-three.wav'))
  }
} finally {
  await close()
}
process.exit()
