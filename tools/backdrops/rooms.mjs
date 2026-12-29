// The room behind the shelf, in metres: made of boxes, balls and tubes, with everything in it made up. `tall` is a telephone held
// upright: it sees a narrow piece of the room, so what matters in it stands nearer the middle.

import { DAYLIGHTS, LIGHTS } from '../../src/room-lights.js'

/** @typedef {import('./trace.mjs').V3} V3 */
/** @typedef {import('./trace.mjs').Thing} Thing */
/** @typedef {import('./trace.mjs').Room} Room */

/** Always the same numbers from the same seed. @param {number} seed */
function dice(seed) {
  let s = seed >>> 0
  return () => {
    s = (s + 0x6d2b79f5) >>> 0
    let t = Math.imul(s ^ (s >>> 15), 1 | s)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
/** A colour as it is written on the page, as light. @param {string} css @returns {V3} */
export const light = (css) => /** @type {V3} */ ([1, 3, 5].map((i) => parseInt(css.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)))
const times = (/** @type {V3} */ c, /** @type {number} */ k) => /** @type {V3} */ (c.map((v) => v * k))

/** Things put together, from corner to corner. */
function builder(/** @type {number} */ seed) {
  /** @type {Thing[]} */
  const things = []
  const random = dice(seed)
  const between = (/** @type {number} */ a, /** @type {number} */ b) => a + (b - a) * random()
  const one = (/** @type {readonly string[]} */ of) => of[Math.floor(random() * of.length)]
  return {
    things, random, between, one,
    /** @param {V3} at its middle @param {V3} size @param {string} css @param {Partial<Thing> & { glow?: V3 }} [more] */
    box(at, size, css, { glow, ...more } = {}) {
      things.push({ kind: 'box', at, half: times(size, 0.5), paint: { albedo: light(css), glow }, ...more })
    },
    /** @param {V3} at @param {number} radius @param {string} css @param {Partial<Thing> & { glow?: V3 }} [more] */
    ball(at, radius, css, { glow, ...more } = {}) {
      things.push({ kind: 'ball', at, half: [radius, radius, radius], paint: { albedo: light(css), glow }, ...more })
    },
    /** @param {V3} at @param {number} below its radius at the foot @param {number} above and at the head @param {number} high @param {string} css @param {Partial<Thing> & { glow?: V3 }} [more] */
    tube(at, below, above, high, css, { glow, ...more } = {}) {
      things.push({ kind: 'tube', at, half: [below, high / 2, above], paint: { albedo: light(css), glow }, ...more })
    }
  }
}
/** @typedef {ReturnType<typeof builder>} Builder */

const WARM = light('#ffb574')
const CLOTH = ['#8a3b2c', '#b8752f', '#d8b680', '#3c4f4a', '#5b2f3f', '#caa58a', '#28323f', '#a3472f', '#6d5a3a', '#e3cfa8', '#7b2f45', '#446058']

/** Books or records on a board, standing, from one side to the other. @param {Builder} b @param {{ from: number, to: number, floor: number, front: number, high: [number, number], thick: [number, number], deep: number, colours: readonly string[], gaps?: number, turn?: boolean }} how `turn`: along a wall that goes away from the eye, on the side `front` says */
function row(b, { from, to, floor, front, high, thick, deep, colours, gaps = 0.06 }) {
  for (let x = from; x < to;) {
    if (b.random() < gaps) {
      x += b.between(0.05, 0.2)
      continue
    }
    const w = Math.min(b.between(...thick), to - x)
    const h = b.between(...high)
    b.box([x + w / 2, floor + h / 2, front - deep / 2 - b.between(0, 0.03)], [w * 0.94, h, deep], b.one(colours))
    x += w
  }
}
/** A lamp with its shade: what is seen of it, and what it gives. @param {Builder} b @param {V3} at the shade's middle @param {{ below?: number, above?: number, high?: number, glow?: number, css?: string, cord?: number, foot?: number }} [how] */
function shade(b, at, { below = 0.2, above = 0.14, high = 0.24, glow = 3, css = '#ffab5c', cord = 0, foot = 0 } = {}, of = (/** @type {V3} */ c) => ({ glow: c })) {
  b.tube(at, below, above, high, '#000000', { seen: true, ...of(times(light(css), glow)) })
  if (cord) b.box([at[0], at[1] + high / 2 + cord / 2, at[2]], [0.012, cord, 0.012], '#1a1410')
  if (foot) {
    b.tube([at[0], at[1] - high / 2 - foot / 2, at[2]], 0.012, 0.012, foot, '#3a2a1c')
    b.tube([at[0], at[1] - high / 2 - foot + 0.012, at[2]], 0.13, 0.12, 0.024, '#2b1f16')
  }
}
/** A plant, as far as it can be told out of focus. @param {Builder} b @param {V3} at the pot's foot @param {number} size */
function plant(b, [x, y, z], size) {
  b.tube([x, y + size * 0.16, z], size * 0.12, size * 0.16, size * 0.32, '#b9693f')
  for (let i = 0; i < 26; i++) {
    const a = b.random() * 7
    const r = size * 0.42 * Math.sqrt(b.random())
    b.box([x + Math.cos(a) * r, y + size * (0.45 + 0.6 * b.random()), z + Math.sin(a) * r], [size * 0.07, size * b.between(0.2, 0.34), size * 0.02], b.one(['#2f4a31', '#3d5c38', '#24402f']), { turn: b.random() * 180, lean: b.between(-50, 50) })
  }
}

/** What the sun has been on for years. @param {string} css */
const pale = (css) => `#${[1, 3, 5].map((i, c) => Math.round(parseInt(css.slice(i, i + 2), 16) * 0.5 + [241, 230, 204][c] * 0.5).toString(16).padStart(2, '0')).join('')}`
/** What is painted dark in the room of the night, by day. @type {Record<string, string>} */
const DAY = {'#5a3c26': '#d2b083', '#3a2a25': '#f6efdf', '#4a2f33': '#efe4c8', '#2a1d1d': '#efe4c8', '#7a4a40': '#dba890', '#6d4427': '#d3a873', '#7d4334': '#cf8468', '#6f3b2e': '#c2755a', '#7a5a42': '#f7f0e0'}

/**
 * A room of one's own at night: a wall of books, a lamp by the armchair, the town far away in the window. And by day: its walls light, and
 * all that lights it comes in by the window. Each light of it alone and in white, one picture after another, with that of the cover in front
 * (src/room-lights.js): the page gives each its colour and adds them.
 * @param {boolean} tall @param {boolean} [byDay] @returns {Room}
 */
export function night(tall, byDay = false) {
  const b = builder(11)
  const all = byDay ? DAYLIGHTS : LIGHTS
  /** Whose light it is. @template {{ power: V3 } | { glow: V3 }} T @param {string} name @param {T} what @returns {T & { of: number }} */
  const from = (name, what) => {
    const of = Math.max(0, all.findIndex((l) => l.name === name)) // by day all but the cover is one
    const white = (/** @type {V3} */ c) => /** @type {V3} */ (c.map((v, i) => v / all[of].drawn[i]))
    return { ...what, ...('power' in what ? { power: white(what.power) } : { glow: white(what.glow) }), of }
  }
  if (byDay) {
    const { box } = b
    b.box = (at, size, css, more) => box(at, size, DAY[css] ?? pale(css), more)
  }
  const Z = -4.1
  b.box([0, -0.05, -3], [12, 0.1, 10], '#5a3c26')
  b.box([0, 3.05, -3], [12, 0.1, 10], '#3a2a25')
  b.box([0, 1.5, Z - 0.4], [12, 3.2, 0.1], '#4a2f33')
  b.box([-4.4, 1.5, -3], [0.1, 3.2, 10], '#4a2f33')
  b.box([4.4, 1.5, -3], [0.1, 3.2, 10], '#4a2f33')
  b.box([0, 1.5, 2], [12, 3.2, 0.1], '#2a1d1d')
  b.box([tall ? 0 : 0.4, 0.01, -2.7], [3, 0.03, 1.9], '#7a4a40')
  const [left, right] = tall ? [-2.4, 0.35] : [-3.4, 0.75]
  const lamp = /** @type {V3} */ (tall ? [0.5, 1.72, -3.2] : [1.38, 1.5, -3.05])
  // The bookcase.
  const shelves = [0.12, 0.52, 0.9, 1.27, 1.63, 1.98, 2.32]
  for (const y of [...shelves, 2.66]) b.box([(left + right) / 2, y, Z - 0.16], [right - left, 0.035, 0.34], '#6d4427')
  const cols = Math.round((right - left) / 0.83)
  for (let i = 0; i <= cols; i++) b.box([left + ((right - left) * i) / cols, 1.35, Z - 0.16], [0.04, 2.66, 0.34], '#6d4427')
  shelves.forEach((y, k) => {
    for (let i = 0; i < cols; i++) {
      const [x0, x1] = [left + ((right - left) * i) / cols + 0.03, left + ((right - left) * (i + 1)) / cols - 0.03]
      const kind = b.random()
      if (kind < 0.16 && k > 1) {
        b.ball([b.between(x0 + 0.2, x1 - 0.2), y + 0.12, Z - 0.1], 0.1, b.one(['#caa36a', '#6e8a84', '#c47a58']))
        row(b, { from: x0, to: x0 + 0.24, floor: y + 0.02, front: Z, high: [0.2, 0.28], thick: [0.02, 0.05], deep: 0.2, colours: CLOTH })
      } else row(b, { from: x0, to: kind < 0.4 ? x1 - b.between(0.1, 0.35) : x1, floor: y + 0.02, front: Z, high: [0.19, 0.3], thick: [0.018, 0.055], deep: 0.2, colours: CLOTH })
    }
  })
  // The window, and the town.
  const [wx, ww] = tall ? [1.35, 1.0] : [2.75, 1.25]
  b.box([wx, 1.72, Z - 0.33], [ww, 1.4, 0.04], '#06080f', from('window', { glow: byDay ? [2.6, 2.6, 2.4] : [0.012, 0.02, 0.05] }))
  for (const [dx, w] of [[-ww / 2, 0.07], [0, 0.04], [ww / 2, 0.07]]) b.box([wx + dx, 1.72, Z - 0.27], [w, 1.5, 0.08], '#7a5a42')
  for (const y of [1.0, 1.85, 2.44]) b.box([wx, y, Z - 0.27], [ww + 0.07, 0.05, 0.08], '#7a5a42')
  for (let i = 0; i < (byDay ? 0 : 16); i++) b.ball([wx + b.between(-0.48, 0.48) * ww, 1.06 + 0.75 * b.random() ** 1.8, Z - 0.3], 0.02, '#000000', { seen: true, ...from('town', { glow: times(light(b.one(['#ffc27a', '#ffd9a8', '#ff9a5a', '#cfd8ff'])), b.between(0.5, 1.8)) }) })
  // Where one sits.
  const [cx, cz] = tall ? [0.62, -2.9] : [2.35, -2.75]
  b.box([cx, 0.28, cz], [0.85, 0.36, 0.8], '#7d4334', { turn: -28 })
  b.box([cx + 0.14, 0.72, cz - 0.3], [0.85, 0.75, 0.2], '#7d4334', { turn: -28, lean: -10 })
  for (const s of [-1, 1]) b.box([cx + s * 0.4, 0.5, cz + s * 0.2], [0.15, 0.32, 0.8], '#6f3b2e', { turn: -28 })
  shade(b, lamp, { below: 0.23, above: 0.15, high: 0.27, glow: byDay ? 2.4 : 1.5, css: byDay ? '#f3dfba' : '#ffab5c', foot: lamp[1] - 0.14 }, (glow) => from('lamp', { glow }))
  plant(b, tall ? [-0.75, 0, -2.6] : [-3.1, 0, -2.6], 1.0)
  // Three small lights among the books.
  const small = /** @type {[string, number, number][]} */ (tall ? [['low', -0.55, 1.35], ['high', -0.2, 2.06]] : [['far', -2.55, 1.35], ['high', -0.95, 2.06], ['low', 0.2, 0.6]])
  if (!byDay) for (const [name, x, y] of small) b.ball([x, y, Z + 0.04], 0.028, '#000000', { seen: true, ...from(name, { glow: times(WARM, 9) }) })
  const cover = [-1, 1].map((side) => from('cover', { at: /** @type {V3} */ ([side * (tall ? 0.1 : 0.24), 1.4, Z + 0.62]), radius: 0.2, power: /** @type {V3} */ ([0.5, 0.5, 0.5]) }))
  return {
    things: b.things,
    eye: [0, 1.35, 0.3], down: 2, fov: tall ? 47 : 40, focus: 0.75, lens: 0.026, air: [0, 0, 0], apart: all.length,
    lamps: byDay ? [
      { at: [wx - 0.2, 1.8, Z + 0.5], radius: 0.5, power: [5, 4.7, 4.1] },
      { at: [-1.2, 2.5, -1.4], radius: 0.7, power: [9, 8.7, 8] }, ...cover
    ] : [
      from('lamp', { at: /** @type {V3} */ ([...lamp]), radius: 0.1, power: times(WARM, 1.9) }),
      from('window', { at: /** @type {V3} */ ([wx - 0.1, 1.8, Z + 0.1]), radius: 0.4, power: /** @type {V3} */ ([0.03, 0.05, 0.12]) }),
      ...small.map(([name, x, y]) => from(name, { at: /** @type {V3} */ ([x, y, Z + 0.08]), radius: 0.03, power: times(WARM, 0.05) })),
      from('rest', { at: /** @type {V3} */ ([-1.9, 2.3, -1.9]), radius: 0.4, power: times(WARM, 0.95) }),
      ...cover
    ]
  }
}
