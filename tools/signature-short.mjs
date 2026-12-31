// How long the signature stays goes by when the shelf is ready: before its pile has landed, in the middle, or late, when it
// plays whole. And the same with a tap, with less movement, drawn by the page itself, with a worker that goes quiet, with no sound, and with the effects off. Its sound goes down
// with it, and does not cut. The page is made up and has nothing but the signature, so that the shelf is ready when this says.
// Its sound is made anew from what the page asked of Chrome, and nothing of it is heard here.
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
const QUICKEST = 7 // how much of its loudness it may lose in a second, at the pace it goes down
const PASS = 0.28 // seconds from the signature to the shelf
const SPARE = 1.5 // how much longer than it lasts a worker that says nothing is waited for
const HEARD = 0.003 // fifty decibels under the loudest there is

/** Runs in the page: writes down what is asked of its sound, and when the signature starts to leave. */
function world() {
  const it = /** @type {any} */ (window)
  it.contexts = 0
  const Real = AudioContext
  it.AudioContext = class extends Real {
    constructor() {
      super()
      it.contexts++
    }
  }
  /** What was asked of how loud it is, in the order it was. @type {{ of: AudioParam, name: string, value: number, at: number, dies?: number }[]} */
  const told = []
  for (const name of /** @type {const} */ (['setValueAtTime', 'linearRampToValueAtTime', 'setTargetAtTime'])) {
    const own = /** @type {any} */ (AudioParam.prototype)[name]
    AudioParam.prototype[name] = /** @this {AudioParam} @param {number} value @param {number} at @param {number} [dies] */ function (value, at, dies) {
      told.push({ of: this, name, value, at, dies })
      // The clock of the sound can start after the page's: when it goes down, by the page's.
      const { source } = it.asked ?? {}
      if (dies !== undefined && source) it.falls ??= { at, page: performance.now() + Math.max(0, at - source.context.currentTime) * 1000 }
      return dies === undefined ? own.call(this, value, at) : own.call(this, value, at, dies)
    }
  }
  /** Where each goes, and how loud that was. @type {Map<AudioNode, { gain: AudioParam, level: number }>} */
  const goes = new Map()
  const { connect } = AudioNode.prototype
  AudioNode.prototype.connect = function (/** @type {any[]} */ ...args) {
    if (args[0] instanceof GainNode) goes.set(this, { gain: args[0].gain, level: args[0].gain.value })
    return /** @type {any} */ (connect).apply(this, args)
  }
  const { start, stop } = AudioBufferSourceNode.prototype
  AudioBufferSourceNode.prototype.start = function (when = 0, offset = 0) {
    const { currentTime } = this.context
    // `zero`: when its first instant is or would have been, by the clock of the sound; `began`: the same by the page's.
    it.asked = { source: this, zero: when - offset, offset, began: performance.now() + (when - offset - currentTime) * 1000, stop: null }
    return start.call(this, when, offset)
  }
  AudioBufferSourceNode.prototype.stop = function (when = 0) {
    if (it.asked?.source === this) it.asked.stop = Math.max(when, this.context.currentTime)
    return stop.call(this, when)
  }
  /** How loud it was asked to be, or 0 for none at all. */
  it.level = () => (it.asked ? goes.get(it.asked.source)?.level ?? 0 : 0)
  /** The sound as it was asked for, made anew and unheard: no other work of this PC can spoil it. @returns {Promise<string | null>} its samples, from its first instant on */
  it.heard = async () => {
    if (!it.asked) return null
    const { source, zero, offset, stop } = it.asked
    const { gain, level } = /** @type {{ gain: AudioParam, level: number }} */ (goes.get(source))
    const away = new OfflineAudioContext(1, 8 * 48000, 48000)
    const [again, loud] = [away.createBufferSource(), away.createGain()]
    again.buffer = source.buffer
    loud.gain.value = level
    for (const { of, name, value, at, dies } of [...told]) {
      if (of !== gain) continue
      const t = Math.max(0, at - zero)
      if (name === 'setTargetAtTime') loud.gain.setTargetAtTime(value, t, Number(dies))
      else /** @type {any} */ (loud.gain)[name](value, t)
    }
    again.connect(loud).connect(away.destination)
    again.start(offset, offset)
    if (stop !== null) again.stop(stop - zero)
    const bytes = new Uint8Array((await away.startRendering()).getChannelData(0).buffer)
    let text = ''
    for (let i = 0; i < bytes.length; i += 8192) text += String.fromCharCode(...bytes.subarray(i, i + 8192))
    return btoa(text)
  }
  new MutationObserver(() => {
    if (document.getElementById('signature')?.style.pointerEvents === 'none') it.left ??= performance.now()
  }).observe(document, { subtree: true, childList: true, attributeFilter: ['style'] })
}

/**
 * Opens it, and has the shelf ready `ready` seconds after it began.
 * @param {string} name @param {{ ready: number, busy?: number, tap?: number, calm?: boolean, itself?: boolean, quiet?: boolean, volume?: number, effects?: 'on' | 'off', opening?: 'on' | 'off', effectsAt?: number }} how `busy`: until when the shelf that is ready has something to finish; `itself`: no worker draws it; `quiet`: the worker ends without a word, a second after it began
 */
async function plays(name, { ready, busy, tap, calm = false, itself = false, quiet = false, volume = 1, effects = 'on', opening = 'on', effectsAt = 1 }) {
  await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: calm ? 'reduce' : 'no-preference' }])
  await page.evaluate((kept) => {
    sessionStorage.clear()
    for (const [key, value] of Object.entries(kept)) localStorage.setItem(key, String(value))
  }, { volume, touches: effects, 'opening-sound': opening, 'touch-volume': effectsAt })
  await page.goto(`${home}alone${itself ? '?itself' : quiet ? '?quiet' : ''}`)
  await page.evaluate(async (ready, busy, tap) => {
    const it = /** @type {any} */ (window)
    const { signature } = await import(/** @type {string} */ ('/src/signature.js'))
    const mark = /** @type {PerformanceMark | undefined} */ (performance.getEntriesByName('signature begins')[0])
    it.began = mark?.detail ?? performance.now()
    const at = (/** @type {number} */ s, /** @type {() => void} */ then) => setTimeout(then, it.began + s * 1000 - performance.now())
    at(ready, () => {
      it.readied = performance.now()
      signature.ready(busy === undefined ? undefined : new Promise((resolve) => at(busy, () => resolve(null))))
    })
    if (tap !== undefined) at(tap, () => {
      it.tapped = performance.now()
      document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true }))
    })
    await Promise.race([signature.over, new Promise((resolve) => setTimeout(resolve, 12000))])
  }, ready, busy, tap)
  await wait(800) // the last of the sound, and the passage
  const got = await page.evaluate(async () => {
    const it = /** @type {any} */ (window)
    const went = /** @type {PerformanceMark | undefined} */ (performance.getEntriesByName('signature')[0])?.detail
    const s = (/** @type {number | undefined} */ t) => (t === undefined ? null : (t - it.began) / 1000)
    return { left: Number(s(it.left)), readied: s(it.readied), tapped: s(it.tapped), contexts: it.contexts, level: Number(it.level()), went, gone: !document.getElementById('signature'), falls: it.falls ? { sound: it.falls.at - it.asked.zero, picture: Number(s(it.falls.page)) } : null, sound: await it.heard() }
  })
  const raw = Buffer.from(got.sound ?? '', 'base64')
  const sound = new Float32Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.length))
  assert.ok(got.gone, `${name}: it is still there`)
  console.log(`${name}: ready at ${got.readied?.toFixed(2)} s, ${got.tapped === null ? '' : `tapped at ${got.tapped.toFixed(2)} s, `}it leaves at ${got.left.toFixed(2)} s${got.went?.pictures ? `, ${got.went.pictures} pictures, the longest wait ${got.went.worst} ms` : ''}`)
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
 * From where it began to leave, its sound is that of the whole one going down: never a step, and nothing to be heard once the picture has gone.
 * @param {{ sound: Float32Array, falls: { sound: number, picture: number } | null, left: number, name: string }} it @param {Float32Array} whole @param {number} leaves
 */
function goesDown({ sound, falls, left, name }, whole, leaves) {
  assert.ok(falls, `${name}: it had no sound to go down`)
  assert.ok(Math.abs(falls.picture - leaves) < 0.15, `${name}: the picture leaves at ${leaves.toFixed(2)} s and its sound goes down at ${falls.picture.toFixed(2)}`)
  const from = falls.sound
  let [strays, cut] = [0, 0]
  /** @type {{ share: number, i: number } | null} */
  let last = null
  for (let i = Math.round(0.1 * RATE); i < Math.round((from + 1.2) * RATE); i++) {
    if (Math.abs(whole[i]) < 0.005) continue
    const share = sound[i] / whole[i]
    if (i < (from - 0.05) * RATE) strays = Math.max(strays, Math.abs(share - 1))
    // Where the whole one is silent nothing can be compared, and it goes on going down.
    else if (last) cut = Math.max(cut, Math.abs(share - last.share) - ((i - last.i) / RATE) * QUICKEST)
    last = { share, i }
  }
  const behind = falls.picture - from // the sound, after the picture
  const gone = left + PASS // the picture, all of it
  /** Until when it can be heard. */
  let ends = 0
  for (let s = 0; s < 7.9; s += 0.01) if (loud(sound, s, s + 0.01) > HEARD) ends = s + 0.01 + behind
  console.log(`  its sound: ${[0, 0.2, 0.4, 0.6, 0.8].map((s) => `${Math.round((100 * loud(sound, from + s, from + s + 0.05)) / (loud(whole, from + s, from + s + 0.05) || 1))}%`).join(' ')} of the whole one, each fifth of a second from ${falls.picture.toFixed(2)} s; it is ${Math.round(behind * 1000)} ms behind the picture, heard until ${ends.toFixed(2)} s, and the picture is there until ${gone.toFixed(2)}`)
  assert.ok(strays < 0.02, `${name}: its sound is another before it leaves (${strays.toFixed(3)})`)
  assert.ok(cut < 0.02, `${name}: its sound is cut (${cut.toFixed(3)})`)
  assert.ok(ends <= gone, `${name}: its sound stays after it`)
}

const wait = (/** @type {number} */ ms) => new Promise((resolve) => setTimeout(resolve, ms))
const { page, port, close } = await openPage({ width: 393, height: 851, gpu: false, mobile: true, query: 'light', collection: pretendCollection(3), first: true })
const home = `http://127.0.0.1:${port}/`
try {
  await page.setRequestInterception(true)
  page.on('request', (r) => void (new URL(r.url()).pathname === '/alone'
    ? r.respond({ contentType: 'text/html', body: '<!doctype html><title>.</title><link rel=icon href=data:,><style>:root{--page:#151018;--bright:#f5ebdd}body{margin:0;background:#445}</style><body>' })
    : r.continue()))
  await page.evaluateOnNewDocument(world)
  await page.evaluateOnNewDocument(() => {
    sessionStorage.removeItem('signed')
    if (location.search === '?itself') /** @type {any} */ (window).Worker = class { constructor() { throw new Error('made up: no worker here') } }
    if (location.search === '?quiet') /** @type {any} */ (window).Worker = class extends Worker {
      /** @param {any} what @param {any} [how] */
      postMessage(what, how) {
        super.postMessage(what, how)
        if (what.at !== undefined) setTimeout(() => this.terminate(), 1100)
      }
    }
  })

  const late = await plays('ready late', { ready: 4.9 })
  leavesAt(late, WHOLE)
  assert.equal(late.went.early, null)
  assert.ok(loud(late.sound, 0, WHOLE) > 0.01, 'the whole one had no sound')
  const never = await plays('ready after its end', { ready: 7 })
  leavesAt(never, 7)
  const early = await plays('ready before the pile has landed', { ready: 0.3 })
  leavesAt(early, LANDED + ENDS)
  goesDown(early, late.sound, early.went.early)
  const middle = await plays('ready in the middle', { ready: 3.3 })
  leavesAt(middle, middle.went.early + ENDS)
  assert.ok(middle.went.early >= 3.29 && middle.went.early < 3.3 + SLOW)
  goesDown(middle, late.sound, middle.went.early)
  leavesAt(await plays('ready, and busy until the middle', { ready: 0.3, busy: 3 }), 3 + ENDS)
  leavesAt(await plays('ready, and busy for ever', { ready: 0.3, busy: 60 }), WHOLE)
  console.log('ok: it leaves when the shelf is ready, never before the pile has landed; late it plays whole, and waits there for the shelf; its sound goes down with it')

  const tapped = await plays('tapped as it plays, the shelf ready', { ready: 0.3, tap: 1.2 })
  leavesAt(tapped, Number(tapped.tapped))
  const leaving = await plays('tapped as it leaves', { ready: 0.3, tap: 2.3 })
  leavesAt(leaving, Number(leaving.tapped))
  const waiting = await plays('tapped before the shelf is ready', { ready: 2.6, tap: 1.2 })
  leavesAt(waiting, Number(waiting.readied))
  for (const it of [tapped, leaving, waiting]) assert.ok(it.sound.length && loud(it.sound, Number(it.tapped) + 0.25, 8) < 0.001, `${it.name}: its sound goes on`)
  console.log('ok: a tap ends it at once, also while it is leaving')

  const calm = await plays('with less movement', { ready: 0.3, calm: true })
  leavesAt(calm, 0.3)
  assert.deepEqual([calm.contexts, calm.went], [0, undefined], 'it moved, or sounded')
  const mute = await plays('with no sound', { ready: 0.3, volume: 0 })
  leavesAt(mute, LANDED + ENDS)
  assert.equal(mute.contexts, 0, 'it made a sound')
  assert.ok(Math.abs(early.level - 0.95) < 0.001, `at full volume it is asked at ${early.level.toFixed(3)}`)
  const half = await plays('with the volume at half', { ready: 0.3, volume: 0.5 })
  assert.ok(Math.abs(half.level / early.level - 0.5 ** 3) < 0.001, `the volume is at half and the opening at ${(half.level / early.level).toFixed(3)}, where the music is at ${0.5 ** 3}`)
  console.log('ok: it goes down with the volume as the music does')
  const off = await plays('with the effects turned off', { ready: 0.3, effects: 'off' })
  leavesAt(off, LANDED + ENDS)
  assert.equal(off.contexts, 0, 'the effects are turned off and the opening sounds')
  assert.ok(Math.abs(off.went.pictures - early.went.pictures) < 0.1 * early.went.pictures, 'with the effects turned off it is another picture')
  const alone = await plays('with only its own sound turned off', { ready: 0.3, opening: 'off' })
  assert.equal(alone.contexts, 0, 'the sound of the opening is turned off and it sounds')
  assert.ok(Math.abs(alone.went.pictures - early.went.pictures) < 0.1 * early.went.pictures, 'with its sound turned off it is another picture')
  assert.equal((await plays('with the effects at 0', { ready: 0.3, effectsAt: 0 })).contexts, 0, 'the effects are at 0 and the opening sounds')
  const quarter = await plays('with the effects at a quarter', { ready: 0.3, effectsAt: 0.25 })
  assert.ok(early.level > 0 && Math.abs(quarter.level / early.level - 0.25) < 0.001, `the effects are at a quarter and the opening at ${(quarter.level / early.level).toFixed(2)}`)
  const again = await plays('and with the effects turned on again', { ready: 0.3 })
  assert.equal(again.level, early.level, 'turned on again it is not as it was')
  console.log('ok: the effects turned off, or down, are so from the first instant of the opening, and the picture is the same')
  console.log('ok: with less movement it stays only until the shelf is ready, and with no sound it is as long')

  const itself = await plays('drawn by the page, ready at once', { ready: 0.3, itself: true })
  leavesAt(itself, LANDED + ENDS)
  goesDown(itself, late.sound, LANDED)
  assert.ok(itself.went?.pictures === null && Math.abs(itself.went.early - LANDED) < 0.1, `drawn by the page it was noted as ${JSON.stringify(itself.went)}`)
  leavesAt(await plays('drawn by the page, ready late', { ready: 4.9, itself: true }), WHOLE)
  console.log('ok: and all of it the same when the page draws it itself')

  const quiet = await plays('its worker goes quiet, ready at once', { ready: 0.3, quiet: true })
  leavesAt(quiet, LANDED + ENDS + SPARE)
  assert.ok(quiet.went, 'its worker went quiet and nothing notes that it is over')
  assert.ok(loud(quiet.sound, quiet.left + PASS, 8) < 0.001, 'its worker went quiet and its sound goes on')
  leavesAt(await plays('its worker goes quiet, ready late', { ready: 4.9, quiet: true }), WHOLE + SPARE)
  console.log('ok: with a worker that goes quiet it leaves by itself, with no tap')

  if (values.to) {
    const gap = new Float32Array(RATE * 1.2)
    const all = [early.sound.subarray(0, 4 * RATE), gap, middle.sound.subarray(0, 5.5 * RATE), gap, late.sound.subarray(0, 6.6 * RATE)]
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
