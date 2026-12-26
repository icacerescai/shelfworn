// What a thing done is heard as, and felt as on a telephone that can: always both together. It knows nothing of the
// page: it is given the recordings, who is silent and who asked for less movement, so the app can use it as it is.

/**
 * `loud`: how much of the recording's own loudness; `over`: the same while a disc of usual loudness sounds, so that it
 * stands out a little and stays under it; `rate`: how many times faster, which makes it smaller; `from`: seconds of it
 * that are left out; `first`: seconds of it, when only its beginning is wanted; `feel`: milliseconds of vibration.
 * @typedef {{ sound: string, loud: number, over: number, rate?: number, from?: number, first?: number, feel: number }} Action
 */
export const ACTIONS = /** @satisfies {Record<string, Action>} */ ({
  take: { sound: 'book-out', loud: 0.3, over: 0.06, feel: 12 },
  back: { sound: 'book', loud: 0.34, over: 0.2, rate: 1.35, first: 0.3, feel: 12 },
  next: { sound: 'cassette', loud: 0.22, over: 0.12, rate: 1.5, first: 0.12, feel: 8 },
  open: { sound: 'game', loud: 1, over: 0.3, feel: 15 },
  close: { sound: 'film', loud: 1, over: 0.27, feel: 15 },
  view: { sound: 'word-slide', loud: 0.4, over: 0.27, rate: 1.15, from: 0.12, first: 0.34, feel: 10 },
  order: { sound: 'cassette-shake', loud: 0.32, over: 0.15, rate: 1.1, from: 0.2, first: 0.3, feel: 10 },
  play: { sound: 'vinyl', loud: 0.7, over: 0.44, first: 0.2, feel: 10 },
  pause: { sound: 'film', loud: 0.32, over: 0.2, rate: 1.4, first: 0.1, feel: 10 },
  skip: { sound: 'cassette', loud: 0.28, over: 0.12, rate: 1.15, first: 0.12, feel: 8 },
  button: { sound: 'game', loud: 0.16, over: 0.18, rate: 1.9, first: 0.07, feel: 6 },
  shut: { sound: 'film', loud: 0.17, over: 0.14, rate: 1.8, first: 0.07, feel: 6 }
})
/** @typedef {keyof typeof ACTIONS} Name */

/** Milliseconds between one vibration and the next: closer, they are a buzz. */
const APART = 90

/**
 * @param {{ play: (action: Action) => boolean, vibrate?: ((ms: number) => unknown) | null, still?: () => boolean, now?: () => number }} how
 *   `play`: sounds it, and says whether it did: what is not heard is not felt; `still`: less movement was asked for
 * @returns {(name: Name, action?: Action) => void}
 */
export function createFeedback({ play, vibrate, still = () => false, now = () => performance.now() }) {
  let last = -Infinity
  return (name, action = ACTIONS[name]) => {
    if (!play(action) || !vibrate || still() || now() - last < APART) return
    last = now()
    vibrate(action.feel)
  }
}

/** Milliseconds without passing a disc, after which the next one counts again. */
const PAUSE = 250
/**
 * Tells when the row has come to another disc: once it is there and nobody holds it. Not for each one that goes by
 * under a finger, with a key held down or with a wheel that does not stop.
 * @param {() => number} [now] @returns {(goal: number, busy: boolean) => boolean}
 */
export function createSteps(now = () => performance.now()) {
  /** @type {number | null} */
  let at = null
  let passed = -Infinity
  return (goal, busy) => {
    if (busy || !Number.isInteger(goal)) return false
    const was = at
    at = goal
    if (was === null || was === goal) return false
    const close = now() - passed < PAUSE
    passed = now()
    return !close
  }
}

const SOFTLY = 0.012 // seconds to come in when the recording is begun in its middle, so that it does not click

/**
 * Sounds one recording in `context`, as loud as `loudness` says. It says whether it did.
 * @param {AudioContext} context @param {Record<string, { data: Float32Array<ArrayBuffer>, gain: number }>} files
 * @param {(action: Action) => number} loudness 0 for none @returns {(action: Action) => boolean}
 */
export function soundIn(context, files, loudness) {
  /** @type {Map<string, AudioBuffer>} */
  const buffers = new Map()
  return (action) => {
    const { sound, rate = 1, from = 0, first } = action
    const file = files[sound]
    const loud = loudness(action)
    if (!file || !loud || context.state !== 'running') return false
    const buffer = buffers.get(sound) ?? context.createBuffer(1, file.data.length, context.sampleRate)
    if (!buffers.has(sound)) buffer.copyToChannel(file.data, 0)
    buffers.set(sound, buffer)
    const source = new AudioBufferSourceNode(context, { buffer, playbackRate: rate })
    const gain = new GainNode(context, { gain: loud * file.gain })
    source.connect(gain).connect(context.destination)
    const now = context.currentTime
    if (from) {
      gain.gain.setValueAtTime(0, now)
      gain.gain.linearRampToValueAtTime(loud * file.gain, now + SOFTLY)
    }
    source.start(0, from)
    if (first) {
      gain.gain.setTargetAtTime(0, now + first * 0.6, first * 0.15)
      source.stop(now + first * 1.6)
    }
    return true
  }
}
/**
 * The same, never over the music, nor when the page is silent.
 * @param {AudioContext} context @param {Parameters<typeof soundIn>[1]} files
 * @param {{ playing: boolean }} music @param {{ muted: boolean, level: number }} volume
 */
export const playIn = (context, files, music, volume) => soundIn(context, files, ({ loud }) => (music.playing || volume.muted ? 0 : loud * volume.level ** 2))
