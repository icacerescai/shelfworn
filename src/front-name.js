// The name of the one in front, between the shelf and the views. It comes and goes with the controls (style.css), and in between
// it is moved by the shelf and by no clock: it goes along with the one it names, and gives way half way to the next. Going fast
// nobody could read it, and it is not there. Pure: node --test checks it.

/** @typedef {{ title: string, by: string }} Said */
/**
 * What it is called, and whose it is. A comic is called after its series, which is not said twice.
 * @param {{ title: string, artist: string, volume?: { author?: string } }} thing @returns {Said}
 */
export function saidOf({ title, artist, volume }) {
  const same = volume && title.toLocaleLowerCase().startsWith(artist.toLocaleLowerCase())
  return { title, by: same ? volume.author ?? '' : artist }
}

/** @param {number} a @param {number} b @param {number} rate @param {number} dt */
const toward = (a, b, rate, dt) => (Math.abs(b - a) < 0.002 ? b : b + (a - b) * Math.exp(-rate * dt))
/** Smooth at both ends, from 0 to 1. @param {number} from @param {number} to @param {number} v */
const eased = (from, to, v) => {
  const t = Math.min(1, Math.max(0, (v - from) / (to - from)))
  return t * t * (3 - 2 * t)
}
/** Things a second, from where a name begins to go until it is gone: at the first each is there for a third of a second. */
const FAST = [3, 7]

export function createFrontName() {
  /** How much the pace lets it be read, from 0 to 1. */
  let calm = 1
  return {
    /**
     * @param {{ scroll: number, goal: number, moved: number, dt: number }} shelf where it is, where it goes to, and how much it moved in `dt` seconds
     * @returns {{ slot: number, much: number, aside: number, moving: boolean }} whose name, how much of it is there, and how far it is to the side, in things
     */
    step({ scroll, goal, moved, dt }) {
      const slot = Math.round(scroll)
      const off = slot - scroll
      const pace = dt > 0 ? Math.abs(moved) / dt : 0
      const left = Math.abs(goal - scroll)
      const to = Math.min(1 - eased(FAST[0], FAST[1], pace), 1 - eased(1.2, 2.2, left))
      // It goes sooner than it comes back, as all that is over the shelf does.
      calm = toward(calm, to, to < calm ? 18 : 9, dt)
      return { slot, much: calm * (1 - eased(0.12, 0.46, Math.abs(off))), aside: off, moving: calm !== to }
    }
  }
}
