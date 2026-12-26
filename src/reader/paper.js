// The sound of a volume: real paper and real covers, cut out of recordings by tools/reader/sounds.mjs (docs/licences.md has whose they are).
// There is a set of takes for big volumes and one for small ones, each in one file, and takes.js says where each take is. `createPaper`
// plays those of the volume in hand, as fast and as loud as the hand goes, never the same one twice in a row, and lets the sound sleep
// when it is over.
import { soundOf } from './book.js'
import { TAKES } from './takes.js'

/** @typedef {keyof typeof TAKES} Sound */
/** @typedef {keyof typeof TAKES.soft} Take */
/** `loudest`: when the page itself is heard, in seconds from where the take begins. @typedef {{ data: Float32Array<ArrayBuffer>, loudest: number }} Piece */

const { PI, abs, floor, max, min, pow, sin } = Math

/** Every take on its own, from the file with all of a set. @param {Float32Array} all @param {number} rate @param {Sound} sound @returns {Record<Take, Piece[]>} */
export function piecesOf(all, rate, sound) {
  const step = Math.round(rate * 0.01)
  const piece = (/** @type {[number, number]} */ [from, long]) => {
    const data = all.slice(Math.round(from * rate), Math.round((from + long) * rate))
    let [most, at] = [0, 0]
    for (let i = 0; i + step <= data.length; i += step) {
      let sum = 0
      for (let j = i; j < i + step; j++) sum += data[j] ** 2
      if (sum > most) [most, at] = [sum, i]
    }
    return { data, loudest: at / rate }
  }
  return /** @type {Record<Take, Piece[]>} */ (Object.fromEntries(Object.entries(TAKES[sound]).map(([name, marks]) => [name, marks.map(piece)])))
}
/** A file, as numbers. It needs no touch of the hand: it plays nothing. @param {string} from @returns {Promise<{ data: Float32Array, rate: number }>} */
export async function recordings(from) {
  const answer = await fetch(from)
  if (!answer.ok) throw new Error(`the sound of paper: ${answer.status}`)
  const heard = await new OfflineAudioContext(1, 1, 44100).decodeAudioData(await answer.arrayBuffer())
  return { data: heard.getChannelData(0), rate: heard.sampleRate }
}

/** How loud paper is at its most, before its own volume: under music, and not over it. */
export const LOUD = 0.9
const SLEEPS = 1500 // milliseconds of silence after which the sound is let go of
const LATE = 350 // milliseconds after which a sound that was not ready is not worth making
const COMING = 1000 // the same for taking a volume out, which lasts that long: the first of a size waits for its set
const CLOSEST = 0.011 // seconds between one page and the next one that is heard
const QUICK = 5 // widths a second from which a page goes by quickly
const AHEAD = 0.1 // seconds from when a page is let go of until it is heard to lie down
const LANDS = 0.25 // of the way: with less than this left, it only lies down

/**
 * @param {{ context: () => BaseAudioContext, volume: () => number, takes?: (sound: Sound) => Promise<{ data: Float32Array, rate: number }>, later?: typeof setTimeout }} how `takes`: the file with all of a set, as numbers; `context`: may be suspended until a touch; `volume`: from 0 to 1
 */
export function createPaper({ context: ask, volume, takes = (sound) => recordings(`/paper/${sound}.mp3`), later = setTimeout }) {
  /** @typedef {{ buffer: AudioBuffer, loudest: number }} Ready */
  /** `set`: the takes of the volume in hand, once they are there, and the loop of its rustle. @type {{ context: BaseAudioContext, out: GainNode, rustle: { gain: GainNode, tone: BiquadFilterNode }, set: { takes: Record<Take, Ready[]>, loop: AudioBufferSourceNode } | null } | null} */
  let made = null
  /** Which set that is: until a volume says, the one of a volume of unknown size. */
  let sound = soundOf({})
  /** @type {any} */
  let sleeping = null
  let last = 0
  /** Which take of each was heard last. @type {Partial<Record<Take, number>>} */
  const turned = {}

  /** @type {Promise<{ data: Float32Array, rate: number }> | null} */
  let coming = null
  /** @type {Promise<void> | null} */
  let making = null
  /** What was asked for before the takes were there, and until when it is worth hearing. @type {{ act: () => void, until: number } | null} */
  let late = null
  /** Prepared buffers do not play until a touch. @type {Map<Sound, Record<Take, Ready[]>>} */
  const prepared = new Map()
  /** @type {Map<Sound, Promise<{ data: Float32Array, rate: number }>>} */
  const preparing = new Map()
  /** If it does not come, it is asked for again the next time. */
  function bring() {
    if (coming) return coming
    const own = coming = (preparing.get(sound) ?? takes(sound)).catch((error) => {
      if (coming === own) coming = null
      throw error
    })
    return own
  }
  /** What every set is heard through. @param {BaseAudioContext} context */
  function wire(context) {
    const out = new GainNode(context, { gain: 0 })
    out.connect(context.destination)
    const gain = new GainNode(context, { gain: 0 })
    const tone = new BiquadFilterNode(context, { type: 'lowpass', frequency: 900, Q: 0.4 })
    tone.connect(gain).connect(out)
    return { context, out, rustle: { gain, tone }, set: null }
  }
  /** @param {BaseAudioContext} context @param {Float32Array} data @param {number} rate @param {Sound} which */
  function buffers(context, data, rate, which) {
    const ready = (/** @type {Piece} */ { data: own, loudest }) => {
      const buffer = context.createBuffer(1, own.length, rate)
      buffer.copyToChannel(own, 0)
      return { buffer, loudest }
    }
    return /** @type {Record<Take, Ready[]>} */ (Object.fromEntries(Object.entries(piecesOf(data, rate, which)).map(([name, some]) => [name, some.map(ready)])))
  }
  /** @param {NonNullable<typeof made>} on @param {Record<Take, Ready[]>} all */
  function install(on, all) {
    const loop = new AudioBufferSourceNode(on.context, { buffer: all.rustle[0].buffer, loop: true })
    loop.connect(on.rustle.tone)
    loop.start()
    on.set = { takes: all, loop }
  }
  async function make() {
    const on = made ??= wire(ask())
    const { context } = on
    const asked = bring()
    const { data, rate } = await asked
    if (asked !== coming) return // a volume of the other size was taken meanwhile
    install(on, buffers(context, data, rate, sound))
    if (late && performance.now() < late.until) late.act()
    late = null
  }
  /** Ready to sound, or nothing if it is off or its takes are not there yet. */
  function awake() {
    const loud = volume()
    if (loud <= 0) return null
    const ready = prepared.get(sound)
    if (made && !made.set && ready && !making) install(made, ready)
    if (!made?.set && !making) {
      const own = making = make().catch(() => { if (making === own) making = null })
    }
    const on = made
    if (!on) return null
    if (sleeping) clearTimeout(sleeping)
    sleeping = null
    const context = /** @type {AudioContext} */ (on.context)
    if (context.state === 'suspended') void context.resume?.()
    on.out.gain.setTargetAtTime(LOUD * loud * loud, context.currentTime, 0.01)
    rest()
    return on.set && { context: on.context, out: on.out, takes: on.set.takes }
  }
  function rest() {
    sleeping ??= later(() => {
      sleeping = null
      void /** @type {AudioContext} */ (made?.context)?.suspend?.()
    }, SLEEPS)
  }
  /** @param {Take} name @param {number} loud @param {{ rate?: number, at?: number, ahead?: number, wait?: number }} [how] `ahead`: it is joined this many seconds before its loudest, and not where it begins; `wait`: for so many milliseconds it is still worth hearing if it is not ready */
  function play(name, loud, { rate = 1, at = 0, ahead, wait = LATE } = {}) {
    if (loud <= 0) return
    const on = awake()
    if (!on) {
      late = { act: () => play(name, loud, { rate, ahead }), until: performance.now() + wait }
      return
    }
    const all = on.takes[name]
    const n = turned[name] = ((turned[name] ?? -1) + 1) % all.length
    const { buffer, loudest } = all[n]
    const source = new AudioBufferSourceNode(on.context, { buffer, playbackRate: rate })
    const gain = new GainNode(on.context, { gain: loud })
    source.connect(gain).connect(on.out)
    const from = ahead === undefined ? 0 : max(0, loudest - ahead * rate)
    if (from) {
      // Joined on its way, it comes in without a click.
      const now = on.context.currentTime
      gain.gain.setValueAtTime(0, now)
      gain.gain.linearRampToValueAtTime(loud, now + 0.02)
    }
    source.start(at, from)
  }

  return {
    /** The volume in hand from now on: its set is brought, and the other is let go of. @param {Parameters<typeof soundOf>[0]} of */
    holds(of) {
      const next = soundOf(of)
      if (next === sound) return
      sound = next
      made?.set?.loop.stop()
      made?.set?.loop.disconnect()
      if (made) made.set = null
      coming = making = late = null
      if (volume() > 0 && !prepared.has(sound)) void bring().catch(() => {})
    },
    /** Both sizes are decoded and made ready without playing anything. */
    prepare() {
      if (volume() <= 0) return
      const on = made ??= wire(ask())
      for (const which of /** @type {Sound[]} */ (['crisp', 'soft'])) {
        if (prepared.has(which) || preparing.has(which)) continue
        const pending = takes(which)
        preparing.set(which, pending)
        void pending.then(({ data, rate }) => prepared.set(which, buffers(on.context, data, rate, which))).catch(() => {}).finally(() => preparing.delete(which))
      }
    },
    /** With the finger on the glass, before it moves: waking the sound up takes some milliseconds. */
    ready: () => void awake(),
    /** A page turned at once, or let go of on its way. @param {number} [speed] widths a second @param {number} [left] how much of the way it has left, from 0 to 1 */
    turn(speed = 10, left = 1) {
      if (left < LANDS) return this.lies()
      const how = min(1, speed / 14)
      const loud = (0.34 + 0.24 * how) * (0.6 + 0.4 * left)
      if (speed >= QUICK) play('quick', loud, { rate: 0.94 + 0.16 * how, ...(left < 1 && { ahead: AHEAD }) })
      else play('turns', loud, { rate: 0.96 + 0.06 * how, ahead: AHEAD })
    },
    /** The page in the hand, at so many widths a second: 0 is silence. @param {number} speed */
    follow(speed) {
      if (!made?.set || volume() <= 0 || (speed <= 0.02 && !made.rustle.gain.gain.value)) return
      const { context, rustle, set: { loop } } = made
      if (speed > 0.02) awake()
      const how = min(1, speed / 7)
      rustle.gain.gain.setTargetAtTime(speed > 0.02 ? 0.06 + 0.42 * pow(how, 0.8) : 0, context.currentTime, speed > 0.02 ? 0.03 : 0.05)
      rustle.tone.frequency.setTargetAtTime(800 + 2600 * how, context.currentTime, 0.03)
      // It never comes round the same: the loop itself goes a little faster and slower.
      loop.playbackRate.setTargetAtTime(0.86 + 0.22 * how + 0.05 * sin(context.currentTime * 2 * PI * 0.31), context.currentTime, 0.05)
    },
    /** A page lies down after a hand let it go. */
    lies: () => play('flicks', 0.2, { rate: 0.7 }),
    /** So many pages left the thumb, at so many a second. @param {number} many @param {number} speed @param {number} within the seconds they took */
    fan(many, speed, within) {
      const on = awake()
      if (!on) return
      const now = on.context.currentTime
      const heard = min(many, max(1, floor(within / CLOSEST)))
      const fast = min(1, abs(speed) / 60)
      for (let i = 0; i < heard; i++) {
        const at = max(now, last + CLOSEST * 0.7, now + (within * i) / heard)
        if (at > now + 0.05) break
        last = at
        // No two pages are the same: it is what keeps them from being a buzz.
        const own = ((floor(at * 1000) * 7919) % 97) / 97
        play('flicks', (0.34 - 0.14 * fast) * (0.7 + 0.5 * own), { rate: 0.85 + 0.25 * own + 0.2 * fast, at })
      }
    },
    /** Out of the row, open, shut, and back in the row. @param {number} [loud] from 0 to 1, over its own */
    out: (loud = 1) => play('out', 0.4 * loud, { ahead: 0.2, wait: COMING }),
    open: (loud = 1) => play('open', 0.5 * loud),
    close: (loud = 1) => play('close', 0.6 * loud, { ahead: 0.05 }),
    back: (loud = 1) => play('back', 0.45 * loud, { ahead: 0.15 }),
    /** The volume was moved: it is heard. */
    tried: () => play('quick', 0.5),
    quiet() {
      made?.rustle.gain.gain.setTargetAtTime(0, made.context.currentTime, 0.04)
    },
    state: () => (made ? /** @type {AudioContext} */ (made.context).state : 'none')
  }
}
