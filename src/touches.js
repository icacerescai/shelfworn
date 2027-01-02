// The small sounds of what the hand does in the app, each with its touch on a telephone that can. What each thing is
// heard as, and when coming to a disc counts, is in feedback.js, which the page of Shelfworn uses too.
import { createFeedback, createSteps, soundIn } from './feedback.js'
import { browseAction } from './browse-sounds.js'

/** Decibels a disc of usual loudness has above 2 kHz, where these sounds are heard: the middle one of 24 measured, at the usual volume. */
const USUAL = { music: -30.4, level: 0.8 }
/** Decibels they follow the music down and up: in a quiet passage they go no lower, and in a loud one they do not compete. */
const [DOWN, UP] = [-12, 6]
/** One gesture, one sound: milliseconds after one in which another belongs to the same gesture. Coming to a disc is what most often goes with something else. */
const ONE = 60
const ONE_NEXT = 150
/** Milliseconds a sound may wait for the audio to wake. After that it would be heard as another thing. */
const LATE = 120

/**
 * How loud one is. In silence, as on the page of Shelfworn; with a disc sounding, by how loud the disc is now.
 * @param {import('./feedback.js').Action} action @param {{ level: number, muted: boolean }} sound @param {boolean} playing
 * @param {number | null} [music] decibels of the music above 2 kHz as it comes out; null: not known
 */
export function loudnessOf({ loud, over }, { level, muted }, playing, music = null) {
  if (muted || !level) return 0
  if (!playing) return loud * level ** 2
  const beside = (music ?? USUAL.music + 60 * Math.log10(level / USUAL.level)) - USUAL.music
  return over * 10 ** (Math.min(UP, Math.max(DOWN, beside)) / 20)
}

/**
 * @param {{
 *   sound: { level: number, muted: boolean }, now: { playing: boolean }, on: () => boolean,
 *   open: () => Promise<{ context: AudioContext, files: Parameters<typeof soundIn>[1] }>, music?: () => number | null,
 *   vibrate?: ((ms: number) => unknown) | null, still?: () => boolean, rest?: number, clock?: () => number, level?: () => number,
 *   feel?: (ms: number) => void,
 *   doc?: { hidden?: boolean, addEventListener?: EventTarget['addEventListener'], removeEventListener?: EventTarget['removeEventListener'] } | null
 * }} app `vibrate`: with each sound that is heard; `feel`: instead of it, whether there is a sound or not; `open`: the audio and the recordings; `music`: how loud the disc is now, as `loudnessOf` wants it;
 *   `rest`: milliseconds without one after which the audio sleeps
 */
export function createTouches({ sound, now, on, open, music = () => null, vibrate, feel: felt, still, rest = 15000, clock = () => performance.now(), level = () => 1, doc = typeof document === 'undefined' ? null : document }) {
  /** @type {{ context: AudioContext, feel: ReturnType<typeof createFeedback> } | null} */
  let ears = null
  /** @type {Promise<void> | null} */
  let opening = null
  let sleep = /** @type {ReturnType<typeof setTimeout> | undefined} */ (undefined)
  const steps = createSteps(clock)
  let last = -Infinity // when the last one was asked for
  let take = 0
  /** @type {{ id: string | null, opened: boolean }} */
  const was = { id: null, opened: false }

  function sleepNow() {
    clearTimeout(sleep)
    sleep = undefined
    if (ears && ears.context.state !== 'suspended') void ears.context.suspend()
  }
  doc?.addEventListener?.('visibilitychange', () => { if (doc.hidden) sleepNow() })

  /** Brings the audio and leaves it asleep. It stops the page for some 40 ms, so it is for when nothing moves. */
  function prepare() {
    if (!on()) return
    opening ??= open().then(({ context, files }) => {
      const play = soundIn(context, files, (action) => Math.min(1 / (files[action.sound]?.gain || 1), loudnessOf(action, sound, now.playing, now.playing ? music() : null) * Math.max(0, Math.min(1, level()))))
      ears = { context, feel: createFeedback({ play, vibrate, still }) }
      void context.suspend()
    }).catch((error) => console.warn('No sounds for what the hand does:', error))
  }
  /** Ready for what the hand is about to do: no browser gives audio before it touches something. */
  function wake() {
    if (!on() || !ears || doc?.hidden) return
    if (ears.context.state !== 'running') void ears.context.resume()
    clearTimeout(sleep)
    sleep = setTimeout(sleepNow, rest)
  }

  /** @param {import('./feedback.js').Name} name @param {{ volume?: { pages?: number | null, text?: boolean } } | null} [thing] */
  function did(name, thing = null) {
    if ((!on() && !felt) || doc?.hidden || clock() - last < (name === 'next' ? ONE_NEXT : ONE)) return
    last = clock()
    const action = browseAction(thing, name, take++)
    felt?.(action.feel)
    if (!on()) return
    wake()
    if (!ears) {
      const asked = clock()
      prepare()
      void opening?.then(() => {
        if (on() && !doc?.hidden && clock() - asked < LATE && ears) {
          wake()
          const ready = ears
          void ready.context.resume().then(() => clock() - asked < LATE && ready.feel(name, action))
        }
      })
      return
    }
    const { context, feel } = ears
    if (context.state === 'running') return feel(name, action)
    const asked = clock()
    void context.resume().then(() => !doc?.hidden && clock() - asked < LATE && feel(name, action))
  }

  return {
    prepare, wake, did,
    /** Called before each picture: says what changed in it. @param {{ id: string | null, opened: boolean, goal: number, busy: boolean, thing?: { volume?: { pages?: number | null, text?: boolean } } | null }} is */
    look({ id, opened, goal, busy, thing }) {
      if (id !== was.id) {
        if (id && !busy) did('take')
      } else if (opened !== was.opened) did(opened ? 'open' : 'close')
      if (steps(goal, busy) && !id) did('next', thing)
      Object.assign(was, { id, opened })
    }
  }
}
