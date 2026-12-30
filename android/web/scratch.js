// The disc under a hand: what src/players/direct.js gives the page on the PC, with the sound made by the app.
// docs/scratch.md says what each means to the page, and docs/android.md what the app does with it.
import { listen, tell } from './native.js'

const FRESH = 100 // ms that what the app said of the disc is worth

/** @param {() => boolean} playing @param {() => number} at where the music is, in seconds of the track */
export function createScratch(playing, at) {
  let held = false
  /** What the app said last of the disc, from the grab until the music is as before. @type {{ at: number, rate: number, since: number, tape: number } | null} */
  let disc = null
  /** Another each time the disc is taken from the hand by something else. */
  let session = 0
  let last = 0
  /** The grab Android has not answered yet. It says things in their order: that the disc is back, before that answer, is of the hand before. */
  let asking = 0
  const over = () => {
    if (held) session++
    held = false
    disc = null
  }
  listen((told) => {
    if (told.event !== 'scratch' || !disc) return
    if (told.on) disc = { at: told.at, rate: told.rate, since: performance.now(), tape: told.tape ?? NaN }
    else if (!asking) over()
  })
  return {
    /** The case is open and the disc in it plays, or no longer: a grab after it is heard at once. @param {boolean} on */
    ready: (on) => void tell('ready', { on }).catch(() => {}),
    grab() {
      if (held || !playing()) return false
      held = true
      disc ??= { at: at(), rate: 0, since: performance.now(), tape: NaN }
      const mine = asking = ++last
      const answered = () => {
        if (asking !== mine) return false
        asking = 0
        return true
      }
      tell('grab').then(answered, () => { if (answered()) over() })
      return true
    },
    /** @param {number} deltaSeconds @param {number} atMilliseconds */
    turn(deltaSeconds, atMilliseconds) {
      if (held && Number.isFinite(deltaSeconds) && Number.isFinite(atMilliseconds)) tell('turn', { by: deltaSeconds, at: atMilliseconds }).catch(() => {})
    },
    /** @param {boolean} [still] it is not thrown @param {number} [rate] how fast the hand went, in turns of a record, signed */
    release(still = false, rate) {
      if (held) tell('release', { still, rate }).catch(over)
      held = false
    },
    /** Where the disc is, as it is heard, while it is not simply playing. */
    place() {
      if (!disc) return { session }
      const since = (disc.rate * Math.min(FRESH, performance.now() - disc.since)) / 1000
      return { at: Math.max(0, disc.at + since), tapeAt: disc.tape + since, rate: disc.rate, scratching: true, session }
    }
  }
}
