// The sheets of the open book, and how they move: under a finger, let go, turned at once, or many of them past a thumb.
// Pure but for the numbers it is given: node --test checks it.
//
// A sheet's `edge` is where its free edge is, in widths of a page from the spine: 1 not turned yet, -1 turned. The hand's
// place is measured the same way, so that reading from right to left is the same thing in a mirror.

/** @typedef {{ edge: number, speed: number, goal: number, along: number, tilt: number, hold: number }} Moving `hold`: how far down it was taken, from 0 to 1 */
/** @typedef {{ index: number, edge: number, along: number, tilt: number, hold: number }} Sheet */

const { abs, exp, max, min, round, sign, floor, ceil, cos, PI } = Math
const within = (/** @type {number} */ v, /** @type {number} */ low, /** @type {number} */ high) => min(high, max(low, v))

const RATE = 24 // how hard a sheet let go is pulled to its side, per second
const KICK = 11 // widths a second a sheet turned at once begins with
const GRIP = 0.045 // seconds for the edge to come to the finger that took the page farther in
const THROWN = 0.8 // widths a second that send it on, wherever it is
const ROLL = 0.42 // of a page's width: how tight the paper bends under a slow hand
const SWING = 1.05 // and when it goes over by itself
const LEAN = 0.38 // the most it leans when it is taken to a corner
export const MOST = 110 // openings a second that go by at most: more is not seen, and it still stops with the finger
const FOLLOW = 0.026 // seconds the pages lag behind a thumb
const REST = 0.07 // seconds without moving, for a page that is half way to lie down
const AIR = 0.11 // seconds a page is in the air as they go by
const FANNED = 7 // the most in the air at once

/** @param {number} elapsed seconds since the previous picture @param {boolean} fanning */
export function stackFrameTime(elapsed, fanning) {
  return fanning ? Math.max(0.001, elapsed) : Math.min(0.05, Math.max(0.001, elapsed))
}

/** @param {number} value @param {number} speed @param {number} goal @param {number} dt @returns {[number, number]} */
function spring(value, speed, goal, dt) {
  const d = value - goal
  const b = speed + RATE * d
  const decay = exp(-RATE * dt)
  return [goal + (d + b * dt) * decay, (speed - RATE * b * dt) * decay]
}

/**
 * @param {{ still?: () => boolean, halfway?: () => number, landed?: (speed: number) => void, passed?: (many: number, speed: number) => void }} [how]
 *   `still`: no bending was asked for; `halfway`: where a sheet let go falls to one side or the other; `landed`: a sheet
 *   lay down; `passed`: so many went by under the thumb, at so many a second
 */
export function createStack({ still = () => false, halfway = () => 0, landed = () => {}, passed = () => {} } = {}) {
  let count = 1
  /** How many sheets are turned, or on their way: the opening that is being read. */
  let place = 0
  /** @type {Map<number, Moving>} */
  const moving = new Map()
  /** @type {{ index: number, way: number, at: number, down: number, gap: number, ratio: number, ends: boolean } | null} */
  let held = null
  /** `hand`: where the thumb is among the pages; `at`: where they are. @type {{ at: number, hand: number, goal: number, speed: number, spread: number, quiet: number, held: boolean, glide: number } | null} */
  let fan = null

  const rest = (/** @type {number} */ index) => (index < place ? -1 : 1)
  /** @param {number} index @param {number} along @returns {Moving} */
  function lift(index, along) {
    const sheet = moving.get(index) ?? { edge: rest(index), speed: 0, goal: rest(index), along, tilt: 0, hold: 0.5 }
    moving.set(index, sheet)
    return sheet
  }
  function endFan() {
    if (!fan) return
    place = within(round(fan.goal), 0, count - 1)
    fan = null
  }

  return {
    place: () => place,
    count: () => count,
    /** Whether a hand has a page or the edge. */
    held: () => Boolean(held || fan?.held),
    fanning: () => Boolean(fan),
    /** How many sheets are turned, with the parts of those on their way. */
    turned() {
      if (fan) return fan.at
      let sum = place
      for (const [index, { edge }] of moving) sum += (rest(index) - edge) / 2
      return sum
    },
    /** Another book, or the same one laid out in another way. @param {number} many @param {number} at */
    set(many, at) {
      count = max(1, many)
      place = within(at, 0, count - 1)
      moving.clear()
      held = null
      fan = null
    },
    /** One page at once. @param {number} way @returns {boolean} whether there was one */
    turn(way) {
      endFan()
      if (held) this.release(0)
      if (place + way < 0 || place + way > count - 1) return false
      const index = way > 0 ? place : place - 1
      if (still()) {
        place += way
        return true
      }
      const sheet = lift(index, SWING)
      place += way
      sheet.goal = -way
      sheet.speed = -way * max(KICK, abs(sheet.speed))
      return true
    },

    /** A hand takes a page. @param {number} way where it is going @param {number} at the hand, in widths from the spine @param {number} hold how far down, from 0 to 1 @param {number} [ratio] a page's height by its width */
    take(way, at, hold, ratio = 1.5) {
      endFan()
      const index = way > 0 ? place : place - 1
      const ends = way > 0 ? place >= count - 1 : place <= 0
      if (index < 0) return false
      const sheet = lift(index, ROLL)
      Object.assign(sheet, { hold, speed: 0 })
      held = { index, way, at, down: 0, gap: sheet.edge - at, ratio, ends }
      return true
    },
    /** It moved. @param {number} at @param {number} down how far down since it took it, in widths of a page */
    pull(at, down) {
      if (held) Object.assign(held, { at, down })
    },
    /** It let go, at so many widths a second. @param {number} speed @returns {number} where the place went: 1, -1 or 0 */
    release(speed) {
      if (!held) return 0
      const { index, ends, at, way } = held
      const sheet = /** @type {Moving} */ (moving.get(index))
      held = null
      const goal = ends ? rest(index) : abs(speed) > THROWN ? sign(speed) : (still() ? at : sheet.edge) > halfway() ? 1 : -1
      const was = place
      place = goal < 0 ? max(place, index + 1) : min(place, index)
      if (still()) moving.delete(index)
      else Object.assign(sheet, { goal, speed: abs(speed) > 0.2 && sign(speed) === goal ? within(speed, -14, 14) : goal * 2 })
      return was === place ? 0 : way
    },

    /** A thumb on the fore-edge. */
    touchEdge() {
      if (held) this.release(0)
      if (fan) return void Object.assign(fan, { held: true, glide: 0 })
      moving.clear()
      fan = { at: place, hand: place, goal: place, speed: 0, spread: 1, quiet: 0, held: true, glide: 0 }
    },
    /** So many pages went under it, both ways. @param {number} many */
    slide(many) {
      if (!fan) return
      if (!many) return
      fan.goal = fan.hand = within(fan.hand + many, 0, count - 1)
      fan.quiet = 0
    },
    /** It let go: what is in the air falls, and a fast one lets a few more by. */
    leaveEdge() {
      if (!fan) return
      fan.held = false
      fan.glide = abs(fan.speed) > 12 && fan.quiet < 0.03 ? within(fan.speed * 0.05, -4, 4) : 0
    },

    /** Lets time go by. @param {number} dt seconds @returns {boolean} whether anything still moves */
    step(dt) {
      if (fan) {
        const was = fan.at
        fan.quiet += dt
        if (fan.glide) {
          fan.hand = within(fan.hand + fan.glide, 0, count - 1)
          fan.glide = 0
        }
        const resting = fan.quiet > REST || !fan.held
        if (resting) fan.goal = round(fan.hand)
        fan.at += (fan.goal - fan.at) * (1 - exp(-dt / (resting ? FOLLOW * 1.6 : FOLLOW)))
        if (abs(fan.goal - fan.at) < 0.004) fan.at = fan.goal
        const speed = dt > 0 ? (fan.at - was) / dt : 0
        // Once the thumb is still, the air from a burst of delayed movements settles quickly too.
        fan.speed += (speed - fan.speed) * (1 - exp(-dt / (resting ? 0.03 : 0.04)))
        fan.spread += (1 + min(FANNED - 1, abs(fan.speed) * AIR) - fan.spread) * (1 - exp(-dt / (resting ? 0.035 : 0.05)))
        const many = abs(floor(fan.at + 0.5) - floor(was + 0.5))
        if (many) passed(many, fan.speed)
        place = within(round(fan.at), 0, count - 1)
        const lying = fan.at === fan.goal && fan.at === round(fan.at) && fan.spread < 1.04
        if (lying) fan.spread = 1
        if (lying && !fan.held) endFan()
        return !lying
      }
      for (const [index, sheet] of moving) {
        if (held?.index === index) {
          held.gap *= exp(-dt / GRIP)
          if (abs(held.gap) < 0.002) held.gap = 0
          const wants = held.at + held.gap
          // At either end of the book the page gives a little, and no more.
          const to = held.ends ? rest(index) * (1 - 0.3 * (1 - exp(-abs(rest(index) - wants)))) : within(wants, -0.999, 0.999)
          const speed = dt > 0 ? (to - sheet.edge) / dt : 0
          sheet.speed += (speed - sheet.speed) * 0.4
          sheet.edge = to
          const lift = 1 - abs(sheet.edge)
          const lean = lift > 0.02 ? within(held.down / max(0.35, 1 - sheet.edge), -LEAN, LEAN) : 0
          sheet.tilt += (lean - sheet.tilt) * (1 - exp(-dt / 0.03))
          sheet.along += (ROLL + 0.35 * min(1, abs(sheet.speed) / 6) - sheet.along) * (1 - exp(-dt / 0.08))
          continue
        }
        ;[sheet.edge, sheet.speed] = spring(sheet.edge, sheet.speed, sheet.goal, dt)
        sheet.edge = within(sheet.edge, -1, 1)
        sheet.tilt *= exp(-dt / 0.06)
        sheet.along += (SWING - sheet.along) * (1 - exp(-dt / 0.09))
        if (abs(sheet.edge - sheet.goal) < 0.012) {
          moving.delete(index)
          landed(abs(sheet.speed))
        }
      }
      return [...moving.keys()].some((index) => index !== held?.index) || Boolean(held && (held.gap || abs((moving.get(held.index)?.speed ?? 0)) > 0.02))
    },
    /** How fast the page in the hand goes, in widths a second. */
    speed() {
      let most = 0
      for (const { speed } of moving.values()) most = max(most, abs(speed))
      return most
    },

    /** Every sheet that is seen, from the first of the book to the last. @returns {Sheet[]} */
    sheets() {
      /** @type {Sheet[]} */
      const seen = []
      const flat = (/** @type {number} */ index, /** @type {number} */ edge) => ({ index, edge, along: SWING, tilt: 0, hold: 0.5 })
      if (still()) return [flat(place - 1, -1), flat(place, 1)]
      if (fan) {
        const { at, spread } = fan
        const [low, high] = [max(-1, floor(at - (spread + 1) / 2) - 1), min(count - 1, ceil(at + (spread - 1) / 2))]
        for (let index = low; index <= high; index++) {
          const t = index < 0 ? 1 : index >= count - 1 ? 0 : within((at - index - 0.5) / spread + 0.5, 0, 1)
          seen.push(flat(index, cos(PI * t)))
        }
      } else {
        const inAir = [...moving.keys()]
        const [low, high] = [min(place - 1, ...inAir.map((i) => i - 1)), max(place, ...inAir.map((i) => i + 1))]
        for (let index = max(-1, low); index <= min(count - 1, high); index++) seen.push({ index, ...(moving.get(index) ?? flat(index, rest(index))) })
      }
      // Of those that lie on each side only the one on top is seen.
      const left = seen.findLastIndex((s) => s.edge <= -1)
      const right = seen.findIndex((s) => s.edge >= 1)
      return seen.filter((s, i) => (s.edge > -1 && s.edge < 1) || i === left || i === right)
    }
  }
}
