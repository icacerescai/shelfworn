// How much to draw while the card wakes. A still picture costs nothing, so the card goes to sleep, at a
// tenth of its pace; and the first whole pictures of the next movement take it two or three turns of the
// screen each. So they are drawn light, which it can do asleep and which wakes it, until it answers soon.
// Pure: node --test can check it.

/** Milliseconds without a whole picture after which the card may be asleep. */
const REST = 700
/** A picture done within these many milliseconds of being asked for leaves room for more. */
export const SOON = 7
/** Pictures done soon before the next step. */
const SURE = 2
/** How much faster than what the eye can look at a movement that had slowed down has to go to be drawn light again. */
const AGAIN = 4
/** The most pictures at each step: a slow card is never soon, and one half awake does a whole picture just in time. */
const MOST = [Infinity, 60, 15, 60]

/** Pictures in a row that hardly move before the eye looks at them again, and how far one goes for it to follow them. */
const RESTS = 3
const FOLLOWS = 2
/** Whether things move so that nobody can count their pixels, on a card that cannot keep up. A hand that slows down for a moment changes nothing. */
export function createHaste() {
  let slow = RESTS
  return {
    /** @param {number} far as for `next` below */
    next(far) {
      if (far < 1) slow++
      else if (far >= FOLLOWS) slow = 0
      return slow < RESTS
    }
  }
}

/**
 * 3: light; 2: light, with some work for nothing, as a card with time to spare does not wake further by itself;
 * 1: whole, but stretched simply; 0: whole. @typedef {0 | 1 | 2 | 3} Step
 */
export function createWaking() {
  /** @type {Step} */
  let step = 3
  let last = -Infinity
  let [soon, drawn] = [0, 0]
  /** Whether this movement got so slow that it was drawn whole. */
  let slowed = false
  return {
    /**
     * The step a picture is drawn at. What comes to rest goes a little over and under any speed, and each change
     * would be seen: it stays whole. @param {number} now @param {number} [far] how far things went since the last picture: under 1 the eye looks at them and does not follow them @returns {Step}
     */
    next(now, far = AGAIN) {
      if (far < 1) {
        slowed = true
        return 0
      }
      if (now - last > REST) [step, soon, drawn, slowed] = [3, 0, 0, false]
      last = now
      if (far >= AGAIN) slowed = false
      if (slowed) return 0
      if (++drawn > MOST[step]) [step, soon, drawn] = [step === 2 ? 1 : 0, 0, 1]
      return step
    },
    /** Whether a picture drawn at a step was done soon. @param {Step} at @param {boolean} inTime */
    done(at, inTime) {
      if (!step || at !== step) return
      soon = inTime ? soon + 1 : 0
      if (soon >= SURE) [step, soon, drawn] = [/** @type {Step} */ (step - 1), 0, 0]
    }
  }
}
