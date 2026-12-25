// The sound of paper, made here out of noise: no recordings. `makePaper` works out the pieces, and is pure: node --test
// listens to them. `createPaper` plays them, as fast and as loud as the hand goes, and lets the sound sleep when it is over.

/** @typedef {{ turns: Float32Array<ArrayBuffer>[], flicks: Float32Array<ArrayBuffer>[], rustle: Float32Array<ArrayBuffer>, open: Float32Array<ArrayBuffer>, close: Float32Array<ArrayBuffer> }} Pieces */

const { PI, abs, exp, max, min, pow, sin, tan } = Math

/** The same noise every time. @param {number} seed */
function noise(seed) {
  let s = seed >>> 0 || 1
  return () => {
    s ^= s << 13
    s >>>= 0
    s ^= s >>> 17
    s ^= s << 5
    s >>>= 0
    return s / 2147483648 - 1
  }
}
/** A filter that lets one band by, whose place can move. @param {number} rate */
function band(rate) {
  let [one, two] = [0, 0]
  return (/** @type {number} */ value, /** @type {number} */ at, /** @type {number} */ q) => {
    const g = tan((PI * min(at, rate * 0.45)) / rate)
    const a = 1 / (1 + g * (g + 1 / q))
    const v = value - two
    const middle = a * (one + g * v)
    const low = two + g * middle
    one = 2 * middle - one
    two = 2 * low - two
    return middle / q
  }
}
/** Paper does not hiss: it crackles, in many small folds. @param {number} seed @param {number} rate @param {number} many a second */
function folds(seed, rate, many) {
  const dice = noise(seed)
  let level = 0
  const falls = exp(-1 / (rate * 0.0035))
  return () => {
    level *= falls
    if ((dice() + 1) / 2 < many / rate) level += 0.35 + 0.65 * abs(dice())
    return min(1.6, level)
  }
}
/** As loud as asked, over its loudest stretch. @param {Float32Array<ArrayBuffer>} data @param {number} rate @param {number} loud @param {boolean} [loop] it has no ends */
function even(data, rate, loud, loop = false) {
  const long = Math.round(rate * 0.02)
  let most = 1e-9
  for (let from = 0; from + long <= data.length; from += long) {
    let sum = 0
    for (let i = from; i < from + long; i++) sum += data[i] ** 2
    most = max(most, sum / long)
  }
  const times = loud / Math.sqrt(most)
  const ends = rate * 0.0012
  return data.map((v, i) => max(-0.9, min(0.9, v * times)) * (loop ? 1 : min(1, i / ends, (data.length - 1 - i) / ends)))
}
/** @param {number} seconds @param {number} rate @param {(t: number, i: number) => number} each */
const piece = (seconds, rate, each) => Float32Array.from({ length: Math.round(seconds * rate) }, (_, i) => each(i / rate, i))

/** @param {number} rate @returns {Pieces} */
export function makePaper(rate) {
  /** One page: it is lifted, it swings through the air, and it lies down. @param {number} seed @param {number} bright */
  const turn = (seed, bright) => {
    const [air, dry, wide, narrow, crackle] = [noise(seed), noise(seed + 9), band(rate), band(rate), folds(seed + 5, rate, 420)]
    return even(piece(0.34, rate, (t) => {
      const swing = sin(PI * min(1, t / 0.24)) ** 2
      const lies = t > 0.2 ? (1 - exp(-(t - 0.2) * 900)) * exp(-(t - 0.2) * 42) : 0
      const at = (900 + 2600 * swing) * bright
      return wide(air(), at, 0.8) * swing * 0.7 + narrow(dry(), 3400 * bright, 0.7) * crackle() * (0.25 + swing) * exp(-t * 5) + wide(dry(), 700, 0.7) * lies * 1.1
    }), rate, 0.2)
  }
  /** One of many, as it leaves the thumb: a snap, and it is gone. @param {number} seed */
  const flick = (seed) => {
    const [dry, body, crackle] = [noise(seed), band(rate), band(rate)]
    const at = 1500 + 260 * (seed % 7)
    return even(piece(0.05, rate, (t) => {
      const snap = (1 - exp(-t * 3500)) * exp(-t * 190)
      return body(dry(), at, 1.1) * snap + crackle(dry(), at * 2.3, 0.9) * exp(-t * 420) * 0.6
    }), rate, 0.2)
  }
  /** Paper that slides and bends, with no beginning and no end. */
  const long = 1.7
  const over = 0.2
  const raw = (() => {
    const [air, dry, wide, narrow, crackle] = [noise(71), noise(72), band(rate), band(rate), folds(73, rate, 260)]
    return piece(long + over, rate, () => wide(air(), 1700, 0.6) * 0.35 + narrow(dry(), 3000, 0.8) * crackle())
  })()
  const n = Math.round(long * rate)
  const rustle = even(piece(long, rate, (t, i) => (t < over ? raw[i] * Math.sqrt(t / over) + raw[n + i] * Math.sqrt(1 - t / over) : raw[i])), rate, 0.2, true)
  /** The cover: a soft low knock, and the pages that settle with it. @param {number} seed @param {number} low @param {number} knock when */
  const cover = (seed, low, knock) => {
    const [air, dry, wide, deep, crackle] = [noise(seed), noise(seed + 3), band(rate), band(rate), folds(seed + 4, rate, 300)]
    return even(piece(0.5, rate, (t) => {
      const u = t - knock
      const hit = u > 0 ? (1 - exp(-u * 700)) * exp(-u * 34) : 0
      const moves = sin(PI * min(1, t / 0.4)) ** 2
      return deep(air(), low, 1.4) * hit * 2.2 + sin(2 * PI * low * 0.8 * u) * hit * 0.35 + wide(dry(), 1300 + 900 * moves, 0.7) * moves * (0.22 + 0.4 * crackle())
    }), rate, 0.2)
  }
  return {
    turns: [turn(11, 1), turn(23, 0.92), turn(37, 1.08), turn(51, 0.97)],
    flicks: Array.from({ length: 8 }, (_, i) => flick(101 + i * 13)),
    rustle, open: cover(201, 170, 0.06), close: cover(301, 120, 0.17)
  }
}

/** How loud paper is at its most, before its own volume: under music, and not over it. */
export const LOUD = 0.9
const SLEEPS = 1500 // milliseconds of silence after which the sound is let go of
const LATE = 350 // milliseconds after which a sound that was not ready is not worth making
const CLOSEST = 0.011 // seconds between one page and the next one that is heard

/**
 * @param {{ context: () => BaseAudioContext, volume: () => number, pieces?: (rate: number) => Promise<Pieces>, later?: typeof setTimeout }} how `pieces`: works them out somewhere else, as it takes the page's time; `context`: asked for with the first touch, as a browser lets no sound before; `volume`: from 0 to 1
 */
export function createPaper({ context: ask, volume, pieces: work = async (rate) => makePaper(rate), later = setTimeout }) {
  /** @type {{ context: BaseAudioContext, out: GainNode, buffers: Record<string, AudioBuffer[]>, rustle: { gain: GainNode, tone: BiquadFilterNode } } | null} */
  let made = null
  /** @type {any} */
  let sleeping = null
  let [turned, last] = [0, 0]

  /** @type {Promise<void> | null} */
  let making = null
  /** What was asked for before the pieces were there, and until when it is worth hearing. @type {{ act: () => void, until: number } | null} */
  let late = null
  async function make() {
    const context = ask()
    const pieces = await work(context.sampleRate)
    const buffer = (/** @type {Float32Array<ArrayBuffer>} */ data) => {
      const one = context.createBuffer(1, data.length, context.sampleRate)
      one.copyToChannel(data, 0)
      return one
    }
    const out = new GainNode(context, { gain: 0 })
    out.connect(context.destination)
    const gain = new GainNode(context, { gain: 0 })
    const tone = new BiquadFilterNode(context, { type: 'lowpass', frequency: 1200, Q: 0.4 })
    const loop = new AudioBufferSourceNode(context, { buffer: buffer(pieces.rustle), loop: true })
    loop.connect(tone).connect(gain).connect(out)
    loop.start()
    made = { context, out, rustle: { gain, tone }, buffers: { turns: pieces.turns.map(buffer), flicks: pieces.flicks.map(buffer), open: [buffer(pieces.open)], close: [buffer(pieces.close)] } }
    if (late && performance.now() < late.until) late.act()
    late = null
  }
  /** Ready to sound, or nothing if it is off. */
  function awake() {
    const loud = volume()
    if (loud <= 0) return null
    const on = made
    if (!on) {
      making ??= make().catch(() => {})
      return null
    }
    if (sleeping) clearTimeout(sleeping)
    sleeping = null
    const context = /** @type {AudioContext} */ (on.context)
    if (context.state === 'suspended') void context.resume?.()
    on.out.gain.setTargetAtTime(LOUD * loud * loud, context.currentTime, 0.01)
    rest()
    return on
  }
  function rest() {
    sleeping ??= later(() => {
      sleeping = null
      void /** @type {AudioContext} */ (made?.context)?.suspend?.()
    }, SLEEPS)
  }
  /** @param {string} name @param {number} loud @param {number} [rate] @param {number} [at] */
  function play(name, loud, rate = 1, at = 0) {
    const on = awake()
    if (!on) {
      late = { act: () => play(name, loud, rate), until: performance.now() + LATE }
      return
    }
    const all = on.buffers[name]
    const source = new AudioBufferSourceNode(on.context, { buffer: all[turned++ % all.length], playbackRate: rate })
    const gain = new GainNode(on.context, { gain: loud })
    source.connect(gain).connect(on.out)
    source.start(at)
  }

  return {
    /** With the finger on the glass, before it moves: waking the sound up takes some milliseconds. */
    ready: () => void awake(),
    /** A page turned at once. @param {number} [speed] widths a second */
    turn: (speed = 10) => play('turns', 0.34 + 0.24 * min(1, speed / 14), 0.88 + 0.3 * min(1, speed / 14)),
    /** The page in the hand, at so many widths a second: 0 is silence. @param {number} speed */
    follow(speed) {
      if (!made || volume() <= 0 || (speed <= 0.02 && !made.rustle.gain.gain.value)) return
      const { context, rustle } = made
      if (speed > 0.02) awake()
      const how = min(1, speed / 7)
      rustle.gain.gain.setTargetAtTime(speed > 0.02 ? 0.08 + 0.55 * pow(how, 0.7) : 0, context.currentTime, speed > 0.02 ? 0.018 : 0.03)
      rustle.tone.frequency.setTargetAtTime(900 + 5200 * how, context.currentTime, 0.02)
    },
    /** A page lies down after a hand let it go. */
    lies: () => play('flicks', 0.16, 0.55),
    /** So many pages left the thumb, at so many a second. @param {number} many @param {number} speed @param {number} within the seconds they took */
    fan(many, speed, within) {
      const on = awake()
      if (!on) return
      const now = on.context.currentTime
      const heard = min(many, max(1, Math.floor(within / CLOSEST)))
      const fast = min(1, abs(speed) / 60)
      for (let i = 0; i < heard; i++) {
        const at = max(now, last + CLOSEST * 0.7, now + (within * i) / heard)
        if (at > now + 0.05) break
        last = at
        // No two pages are the same: it is what keeps them from being a buzz.
        const own = ((turned * 7919) % 97) / 97
        play('flicks', (0.3 - 0.12 * fast) * (0.7 + 0.5 * own), 0.82 + 0.25 * own + 0.25 * fast, at)
      }
    },
    open: () => play('open', 0.6),
    close: () => play('close', 0.6),
    /** The volume was moved: it is heard. */
    tried: () => play('turns', 0.5),
    quiet() {
      made?.rustle.gain.gain.setTargetAtTime(0, made.context.currentTime, 0.03)
    },
    state: () => (made ? /** @type {AudioContext} */ (made.context).state : 'none')
  }
}
