// How finely to draw, decided by how the frames come out. The graphics card is shared with other
// programs, so what was easy a minute ago can be too much now. Pure: node --test can check it.

/** @typedef {{ sharp: number, samples: number, clear?: boolean, fullSize?: boolean, moving?: number }} Level */
/**
 * From the finest down. `sharp`: pixels drawn for each of the screen's, each way, up to as many as a 1080p
 * screen has; `samples`: of each of those, for the bevels: many of
 * them are thinner than a pixel, and with fewer than eight their lines come out as rows of dots.
 */
export const LEVELS = [
  { sharp: 1.25, samples: 8 },
  { sharp: 1, samples: 8 },
  { sharp: 1, samples: 4 },
  { sharp: 0.8, samples: 2 },
  { sharp: 0.62, samples: 2 }
]
/**
 * For a telephone, or a computer without a card of its own. `clear`: without the
 * lines of the rings in the corners, which have half of all the triangles. The last is for a card that cannot keep up
 * with the one before it: no samples at all costs a fourth less, and the bevels turn to dots rather than the page to a slide show.
 * `moving`, for a telephone: how many of those pixels, each way, while the shelf moves, when nobody can count them; and the
 * rings in the corners have fewer triangles.
 * @type {Level[]}
 */
export const LIGHT = [...[1, 0.8, 0.62, 0.5].map((sharp) => ({ sharp, samples: 2, clear: true })), { sharp: 0.5, samples: 0, clear: true, moving: 0.7 }]

/**
 * For a telephone's own screen, which has up to three pixels for each of the page's, and shows a coarse picture as rows of steps.
 * @type {Level[]}
 */
export const PHONE = [...[1, 0.8, 0.66, 0.53, 0.45].map((sharp) => ({ sharp, samples: 2, clear: true })), { sharp: 0.42, samples: 0, clear: true }]

/**
 * Whether what draws is the processor's own graphics, or the processor itself, and not a card: they
 * need the light drawing. @param {string} name as the browser tells it
 */
export const isModest = (name) =>
  (/Intel/i.test(name) && !/Arc.*\b[AB]\d{3}/i.test(name)) ||
  /Radeon.*Graphics|Radeon(\(TM\))? \d{3}M\b/i.test(name) ||
  /Adreno|Mali|Immortalis|PowerVR|Xclipse|Apple GPU|Basic Render|SwiftShader|llvmpipe/i.test(name)

/** Whether the processor draws, for want of a card. @param {string} name */
export const isSoftware = (name) => /Basic Render|SwiftShader|llvmpipe/i.test(name)

/**
 * Whether a card may mix clear plastic wrongly in the light format, R11F_G11F_B10F. A Moto E7 Power (PowerVR GE8320) draws the cases
 * red in it, and well in RGBA16F. The cause is likely and not proven: nobody here has one. @param {string} name as the browser tells it
 */
export const mixesBadly = (name) => /PowerVR/i.test(name)

/** Megabytes of the card left for the others, and for the covers still to come. */
const SPARE = 500

/** Millions of pixels in the automatic 1080p budget. Explicit supersampling scales this budget; page text remains at screen resolution. */
const FULL = 2.0736
/** How many pixels are drawn for each of the screen's, each way. Explicit supersampling raises the automatic pixel budget in proportion to the chosen scale. @param {number} own @param {number} sharp @param {boolean} [fullSize] */
export const fineness = (own, sharp, fullSize = false) => Math.min(sharp, (fullSize ? sharp : Math.min(1, sharp)) * Math.sqrt(FULL / own))
/** And how many the canvas has: the screen's, up to a 4K one's. @param {number} own */
export const shownOf = (own) => Math.min(1, 2 * Math.sqrt(FULL / own))

/** About how many megabytes of the card each level takes in a window, measured. @param {number} width @param {number} height its own pixels @param {number} ratio the screen's for each of them @param {Level[]} [levels] */
export const needs = (width, height, ratio, levels = LEVELS) => levels.map((level) => {
  const own = (width * height * ratio * ratio) / 1e6
  return own * (fineness(own, level.sharp, level.fullSize) ** 2 * (level.samples * 12 + 20 + 24) + shownOf(own) ** 2 * 26)
})

/**
 * The finest level there is memory for. What grows has to fit beside what there is, which goes only later.
 * @param {number[]} need each level's @param {number} has what is taken now @param {number | null} free on the card; null when nobody can tell: the most it ever takes is little
 */
export function finest(need, has, free) {
  const first = need.findIndex((mb) => free === null || (mb > has ? mb : mb - has) <= free - SPARE)
  // From a 1080p window up two levels come out the same: they are one.
  return first < 0 ? need.length - 1 : need.lastIndexOf(need[first])
}

/** What the picture of a shelf that stands still is drawn with, whatever the level: a pixel for each of the screen's, up to the budget. @type {Level} */
export const STILL = { sharp: 1, samples: 4 }
/** Whether the card has room for that picture beside the others. @param {number} need its megabytes @param {number | null} free on the card; null when nobody can tell */
export const canRest = (need, free) => free === null || need <= free - SPARE

/**
 * How many volumes stay made on the card besides those in reach, so that going back over them is at once. Each takes some 5 MB on a
 * PC and half as much on a telephone, whose card has no memory but the telephone's. The ones ahead are brought before they are seen, so these are few.
 * @param {{ handheld: boolean, modest: boolean, free: number | null, memory?: number }} on `free`: megabytes of the card, null when nobody can tell; `memory`: gigabytes of the device, as the browser tells them
 */
export function volumesKept({ handheld, modest, free, memory = 0 }) {
  if (handheld) return memory > 4 ? 6 : 3
  if (modest || free === null) return 12
  return Math.max(6, Math.min(24, Math.floor((free - SPARE) / 100)))
}

const LOOK = 20 // frames looked at before deciding
const MISSES = 6 // pictures too late for the screen, of the last sixty: more are felt
const PATIENCE = 8000 // milliseconds of good frames before trying a finer level
const MOST_PATIENCE = 240000
/** And before the first finer one, from a level low enough to be seen: if the card cannot, it comes back and the next waits as long as any. */
const FIRST = 2500
/** Milliseconds a picture can take and still move evenly: to be finer, a screen of 144 a second does not have to be filled. */
const EVEN = 1000 / 60

const middle = (/** @type {number[]} */ list) => [...list].sort((a, b) => a - b)[list.length >> 1]

/**
 * A telephone that could not keep up has its card written down, by its name, and starts at the last level the next time. That
 * is good for the one start: a slow day is not the card's measure, and one that cannot do better writes it down again.
 * @param {{ read: () => string | null, write: (card: string) => void }} kept @param {string} card
 * @returns {boolean} whether to start at the last level
 */
export function startsLast(kept, card) {
  const known = kept.read() === card
  if (known) kept.write('')
  return known
}

/**
 * @param {number} [levels] @param {number} [first] the one to start at
 * @param {boolean} [wary] the first pictures, with few covers yet, are easier than what comes: the first finer level waits a little, and the next as long as any
 * @param {boolean} [stays] the last level is another way of drawing, for a card that cannot do the one before: that it keeps up there says nothing of the others, and each try is a movement that stumbles
 */
export function createQuality(levels = LEVELS.length, first = 0, wary = false, stays = false) {
  let level = first
  /** @type {number[]} */
  let recent = []
  let pace = 1000 / 60 // what the screen itself takes
  let refresh = pace
  const least = () => stays && level === levels - 1
  let patience = least() ? MOST_PATIENCE : PATIENCE
  let changed = -Infinity
  let rose = -Infinity
  let skip = 0
  /** The finest there is memory for, and the level it would be at with no such limit. */
  let most = 0
  let wished = first
  /** The finest tried once it is the screen that seems slow: perhaps it is not. */
  let highest = 0
  /** The levels come down from since the last good frames, and how much longer than the screen's each one's frames were. @type {{ level: number, over: number }[]} */
  let down = []
  /** Until when a few lost pictures are let be: coarser ones did not help. */
  let borne = -Infinity

  const move = (/** @type {number} */ to, /** @type {number} */ now) => {
    const next = Math.max(0, Math.min(levels - 1, to))
    if (next === level) return false
    if (next < level) rose = now
    // A finer level that did not last is not tried again so soon.
    else if (now - rose < 12000) patience = Math.min(MOST_PATIENCE, patience * 2)
    level = wished = next
    if (least()) patience = MOST_PATIENCE
    changed = now
    recent = []
    skip = 3 // making the new buffers is not the new level's pace
    return true
  }

  return {
    level: () => level,
    /** Tells how long a whole picture took. @param {number} ms @param {number} now @returns {boolean} whether the level changed */
    frame(ms, now) {
      if (wary && changed === -Infinity) changed = now
      if (skip > 0) {
        skip--
        return false
      }
      recent.push(ms)
      // So slow that waiting for a verdict is itself a stall.
      const last = recent.slice(-3)
      if (last.length === 3 && last.every((v) => v > 120)) return move(level + 2, now)
      if (recent.length < LOOK) return false
      const usual = middle(recent)
      const slow = Math.max(22, pace * 1.4)
      // One or two turns of the screen late is the card's doing; a longer stop is something else's.
      const missed = now < borne ? 0 : recent.filter((v) => v > slow && v < Math.max(60, pace * 3.5)).length
      if (usual > slow || missed >= MISSES) {
        const over = recent.reduce((sum, v) => sum + v, 0) / recent.length - pace
        // Twice coarser and no faster: it is the screen that is slow, or another program, not the card.
        if (down.length > 1 && over > down[0].over * 0.85) {
          const { level: first } = down[0]
          if (usual > slow) {
            pace = usual
            highest = first
          } else borne = now + 60000
          down = []
          return move(first, now)
        }
        down.push({ level, over })
        return move(level + 1, now)
      }
      if (recent.length > LOOK * 3) {
        recent.shift()
        down = [] // it keeps up here
      }
      if (rose === changed && now - changed > 60000) patience = PATIENCE // the finer level held
      return recent.length > LOOK * 2 && now - changed > (wary && rose === -Infinity && !least() ? FIRST : patience) && level > Math.max(most, highest) && missed === 0 && usual < Math.max(pace, EVEN) * 1.15 && move(level - 1, now)
    },
    /** The card could not do it: too little memory, or it was taken away. @param {number} now */
    worse: (now) => move(level + 1, now),
    /** The memory there is now. @param {number} to the finest level that fits @returns {boolean} whether the level changed */
    limit(to) {
      most = to
      const was = level
      level = Math.max(to, wished)
      if (level === was) return false
      recent = []
      down = []
      skip = 3
      return true
    },
    /** What was seen while things were still arriving says nothing of the card: it is judged from the start again. @returns {boolean} whether the level changed */
    afresh() {
      const was = level
      level = wished = Math.max(first, most)
      patience = least() ? MOST_PATIENCE : PATIENCE
      changed = rose = borne = -Infinity
      pace = refresh
      highest = 0
      recent = []
      down = []
      skip = 3
      return level !== was
    },
    /** Another screen. @param {number} ms what one of its frames takes */
    screen(ms) {
      pace = refresh = Math.max(4, Math.min(50, ms))
      highest = 0
      recent = []
    }
  }
}
