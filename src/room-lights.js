// The lights of the room behind the shelf, one by one. tools/backdrops/make.mjs draws what each of them alone lights, in white, and
// src/backdrop.js gives each its brightness and its colour and adds them: light adds up, so together they are the room.

/** How many times brighter than what is well lit a lamp can be, as the pictures are written. */
export const RANGE = 5
/** A colour and how much of it there is. @typedef {[number, number, number]} Shine */
/**
 * `drawn`: its colour in the room as it was made up; `unit`: how bright its picture is written, against what is well lit in the whole room,
 * so that eight bits are enough for each. `rest`: what it gives when nothing is chosen. When something is: `up`, how bright it is with the
 * colour of the cover; `keeps`, how much of what it gives at rest stays; `after`, when its turn comes, in seconds, the nearest first.
 * `breathes`: the seconds of its breath, while music sounds.
 * @typedef {{ name: string, drawn: Shine, unit: number, rest: Shine, up: number, keeps?: number, after: number, breathes?: number }} Light
 */
const WARM = /** @type {Shine} */ ([1, 0.462077, 0.174647]) // #ffb574
const WHITE = /** @type {Shine} */ ([1, 1, 1])
/** @param {Shine} of @param {number} much @returns {Shine} */
const times = ([r, g, b], much) => [r * much, g * much, b * much]
/** Paler than they were made up, and lower: the light of an orange cover would be lost among them. */
const LOW = times([1, 0.6, 0.33], 0.62)
/** By night, in the order of the picture, from its top. @type {readonly Light[]} */
export const LIGHTS = [
  { name: 'cover', drawn: WHITE, unit: 1, rest: [0, 0, 0], up: 1.05, after: 0 }, // where the one in front is: what it throws on the books
  { name: 'low', drawn: WARM, unit: 0.5, rest: LOW, up: 3, after: 0.15, breathes: 9.5 }, // three small ones among the books
  { name: 'high', drawn: WARM, unit: 0.5, rest: LOW, up: 3, after: 0.45, breathes: 7.5 },
  { name: 'far', drawn: WARM, unit: 0.5, rest: LOW, up: 3, after: 0.9, breathes: 11 },
  { name: 'lamp', drawn: WARM, unit: 1, rest: LOW, up: 0.9, after: 0.75 }, // the one that stands by the armchair
  { name: 'rest', drawn: WARM, unit: 0.3, rest: LOW, up: 0.6, after: 0.5 }, // one that is not seen, high at the left: without it the books would be in the dark
  { name: 'window', drawn: [0.25, 0.416667, 1], unit: 0.2, rest: [0.25, 0.416667, 1], up: 0.1, keeps: 1, after: 1.05 }, // the moon
  { name: 'town', drawn: [1, 0.539479, 0.194618], unit: 0.3, rest: [1, 0.539479, 0.194618], up: 0.3, keeps: 0.7, after: 1.2 } // #ffc27a, seen through the window
]
/** By day: what comes in by the window, and the light of the cover. @type {readonly Light[]} */
export const DAYLIGHTS = [
  { name: 'day', drawn: WHITE, unit: 1, rest: WHITE, up: 0, keeps: 1, after: 0 },
  { name: 'cover', drawn: WHITE, unit: 1, rest: [0, 0, 0], up: 0.5, after: 0 }
]
