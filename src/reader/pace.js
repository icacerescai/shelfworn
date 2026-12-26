// How much the book may ask of the graphics card. It begins with everything; where the pictures of a page that moves come
// late, it does with less: first without what is only seen by looking for it, and then with fewer pixels while it moves.
// What stands still always has all its pixels. Pure: node --test checks it.

/** `extras`: the fibre of the paper, what shows through it and the light on the table; `part`: of the pixels each way, while it moves. @typedef {{ extras: boolean, part: number }} Level */
/** @type {Level[]} */
export const LEVELS = [{ extras: true, part: 1 }, { extras: false, part: 1 }, { extras: false, part: 0.66 }]
/** Milliseconds a picture may take: at 60 a second there are 16.7. */
const LATE = 21
/** How many of them are looked at: one that comes late by itself says nothing. */
const LOOKED = 14

export function createPace() {
  let level = 0
  /** @type {number[]} */
  let times = []
  return {
    now: () => LEVELS[level],
    level: () => level,
    /** The time from one picture to the next, while something moves. @param {number} ms */
    took(ms) {
      times.push(ms)
      if (times.length < LOOKED) return
      const half = times.sort((a, b) => a - b)[LOOKED >> 1]
      times = []
      // It does not go back up: it would only find out again, with a page in the hand.
      if (half > LATE && level < LEVELS.length - 1) level++
    }
  }
}
