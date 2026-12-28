// The rooms behind the shelf, in metres: made of boxes, balls and tubes, with everything in them made up. `tall` is a telephone held
// upright: it sees a narrow piece of the room, so what matters in it stands nearer the middle.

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
const SLEEVES = ['#d9c7a4', '#b5472f', '#1f3d4a', '#e0a040', '#6b2f4d', '#2c5b52', '#e7dcc8', '#c4577f', '#30304f', '#8f9f73', '#d2683f', '#171317']
const PRINTED = ['#e23b2e', '#f4c430', '#1f6fb2', '#f3ead8', '#1a1a22', '#27a08a', '#e56a9a', '#f08a2c', '#5a3b8c', '#7cc4d8']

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
function shade(b, at, { below = 0.2, above = 0.14, high = 0.24, glow = 3, css = '#ffab5c', cord = 0, foot = 0 } = {}) {
  b.tube(at, below, above, high, '#000000', { seen: true, glow: times(light(css), glow) })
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
 * A room of one's own at night: a wall of books, a lamp by the armchair, the town far away in the window. `by`: its own lamps, or with all
 * of them out, a white light before the books, where the cover is: the page gives it the cover's colour and adds it to the others.
 * And the same one by `day`: its walls light, and all that lights it comes in by the window.
 * @param {boolean} tall @param {'lamps' | 'cover' | 'day'} [by] @returns {Room}
 */
export function night(tall, by = 'lamps') {
  const b = builder(11)
  const byDay = by === 'day'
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
  b.box([wx, 1.72, Z - 0.33], [ww, 1.4, 0.04], '#06080f', { glow: byDay ? [2.6, 2.6, 2.4] : [0.012, 0.02, 0.05] })
  for (const [dx, w] of [[-ww / 2, 0.07], [0, 0.04], [ww / 2, 0.07]]) b.box([wx + dx, 1.72, Z - 0.27], [w, 1.5, 0.08], '#7a5a42')
  for (const y of [1.0, 1.85, 2.44]) b.box([wx, y, Z - 0.27], [ww + 0.07, 0.05, 0.08], '#7a5a42')
  for (let i = 0; i < (byDay ? 0 : 16); i++) b.ball([wx + b.between(-0.48, 0.48) * ww, 1.06 + 0.75 * b.random() ** 1.8, Z - 0.3], 0.02, '#000000', { seen: true, glow: times(light(b.one(['#ffc27a', '#ffd9a8', '#ff9a5a', '#cfd8ff'])), b.between(0.5, 1.8)) })
  // Where one sits.
  const [cx, cz] = tall ? [0.62, -2.9] : [2.35, -2.75]
  b.box([cx, 0.28, cz], [0.85, 0.36, 0.8], '#7d4334', { turn: -28 })
  b.box([cx + 0.14, 0.72, cz - 0.3], [0.85, 0.75, 0.2], '#7d4334', { turn: -28, lean: -10 })
  for (const s of [-1, 1]) b.box([cx + s * 0.4, 0.5, cz + s * 0.2], [0.15, 0.32, 0.8], '#6f3b2e', { turn: -28 })
  shade(b, lamp, { below: 0.23, above: 0.15, high: 0.27, glow: byDay ? 2.4 : 1.5, css: byDay ? '#f3dfba' : '#ffab5c', foot: lamp[1] - 0.14 })
  plant(b, tall ? [-0.75, 0, -2.6] : [-3.1, 0, -2.6], 1.0)
  // Three small lights among the books.
  if (!byDay) for (const [x, y] of tall ? [[-0.55, 1.35], [-0.2, 2.06]] : [[-2.55, 1.35], [-0.95, 2.06], [0.2, 0.6]]) b.ball([x, y, Z + 0.04], 0.028, '#000000', { seen: true, glow: times(WARM, 9) })
  const cover = [-1, 1].map((side) => ({ at: /** @type {V3} */ ([side * (tall ? 0.1 : 0.24), 1.4, Z + 0.62]), radius: 0.2, power: /** @type {V3} */ ([0.5, 0.5, 0.5]) }))
  return {
    things: by !== 'cover' ? b.things : b.things.map((thing) => ({ ...thing, paint: { albedo: thing.paint.albedo } })),
    eye: [0, 1.35, 0.3], down: 2, fov: tall ? 47 : 40, focus: 0.75, lens: 0.026, air: [0, 0, 0],
    lamps: by === 'cover' ? cover : byDay ? [
      { at: [wx - 0.2, 1.8, Z + 0.5], radius: 0.5, power: [5, 4.7, 4.1] },
      { at: [-1.2, 2.5, -1.4], radius: 0.7, power: [9, 8.7, 8] }
    ] : [
      { at: [lamp[0], lamp[1], lamp[2]], radius: 0.1, power: times(WARM, 1.9) },
      { at: [wx - 0.1, 1.8, Z + 0.1], radius: 0.4, power: [0.03, 0.05, 0.12] },
      ...(tall ? [[-0.55, 1.35], [-0.2, 2.06]] : [[-2.55, 1.35], [-0.95, 2.06], [0.2, 0.6]]).map(([x, y]) => ({ at: /** @type {V3} */ ([x, y, Z + 0.08]), radius: 0.03, power: times(WARM, 0.05) })),
      { at: [-1.9, 2.3, -1.9], radius: 0.4, power: times(WARM, 0.95) }
    ]
  }
}

/** The walls, floor and hanging lamps of a shop. @param {Builder} b @param {{ wall: string, floor: string, lamps: V3[], power: number, css?: string }} how */
function shop(b, { wall, floor, lamps, power, css = '#ffae66' }) {
  b.box([0, -0.05, -3], [14, 0.1, 12], floor)
  b.box([0, 3.35, -3], [14, 0.1, 12], '#241a1c')
  b.box([0, 1.6, -4.6], [14, 3.6, 0.1], wall)
  b.box([-4.6, 1.6, -3], [0.1, 3.6, 12], wall)
  b.box([4.6, 1.6, -3], [0.1, 3.6, 12], wall)
  b.box([0, 1.6, 2.6], [14, 3.6, 0.1], '#241a1c')
  for (const at of lamps) shade(b, at, { below: 0.17, above: 0.05, high: 0.15, glow: 1.6, css, cord: 3.3 - at[1] })
  return [
    ...lamps.map(([x, y, z]) => ({ at: /** @type {V3} */ ([x, y - 0.12, z]), radius: 0.09, power: times(light(css), power) })),
    { at: /** @type {V3} */ ([0, 2.9, -0.9]), radius: 0.5, power: times(light(css), power * 1.5) }
  ]
}

/** A record shop: sleeves facing you on the wall, and crates of them to look through. @param {boolean} tall @returns {Room} */
export function records(tall) {
  const b = builder(23)
  const lamps = shop(b, { wall: '#3d2a2c', floor: '#5b4130', power: tall ? 0.85 : 0.8, lamps: tall ? [[-0.62, 2.32, -3.2], [0.62, 2.32, -3.2]] : [[-2.4, 2.18, -3.2], [-0.8, 2.18, -3.2], [0.8, 2.18, -3.2], [2.4, 2.18, -3.2]] })
  // The wall: each sleeve with a drawing of a few shapes.
  for (const y of [1.17, 1.6, 2.03, 2.46]) {
    b.box([0, y - 0.17, -4.44], [8.4, 0.03, 0.1], '#7a5233')
    for (let x = -4.02; x < 4.1; x += 0.402) {
      if (b.random() < 0.05) continue
      const [one, two, three] = [b.one(SLEEVES), b.one(SLEEVES), b.one(SLEEVES)]
      b.box([x, y, -4.47], [0.33, 0.33, 0.02], one, { lean: -6 })
      const look = b.random()
      if (look < 0.4) b.tube([x, y, -4.455], 0.1, 0.1, 0.012, two, { lean: 84 })
      else if (look < 0.7) b.box([x, y - 0.08, -4.452], [0.33, 0.14, 0.012], two, { lean: -6 })
      else b.box([x + b.between(-0.06, 0.06), y, -4.452], [0.09, 0.33, 0.012], three, { lean: -6 })
    }
  }
  // The crates: two rows, each seen from a little above.
  for (const [z, y] of [[-3.55, 0.62], [-2.5, 0.5]]) {
    b.box([0, y / 2, z], [7.6, y, 0.72], '#5f3f28')
    for (let x = -3.6; x < 3.7; x += 0.4) {
      b.box([x - 0.19, y + 0.12, z], [0.022, 0.25, 0.7], '#84592f')
      const lean = b.between(8, 22)
      for (let k = 0; k < 15; k++) b.box([x + 0.01, y + 0.15 + b.between(-0.01, 0.015), z - 0.3 + k * 0.042], [0.315, 0.3, 0.007], b.one(SLEEVES), { lean: -lean })
    }
    b.box([0, y + 0.1, z + 0.36], [7.6, 0.24, 0.025], '#84592f')
  }
  return { things: b.things, eye: [0, 1.5, 0.3], down: 3, fov: tall ? 46 : 40, focus: 0.75, lens: 0.023, air: [0, 0, 0], lamps }
}

/** A comic shop: the week's covers in rows on the wall, a rack that turns, and the long boxes under them. @param {boolean} tall @returns {Room} */
export function comics(tall) {
  const b = builder(37)
  const lamps = shop(b, { wall: '#28384a', floor: '#6b5a4c', power: tall ? 1.0 : 0.95, css: '#ffb870', lamps: tall ? [[-0.55, 2.5, -3.1], [0.65, 2.5, -3.1]] : [[-2.3, 2.3, -3.1], [0, 2.3, -3.1], [2.3, 2.3, -3.1]] })
  /** A cover: its ground, the band of its name and who is on it. @param {V3} at @param {number} [k] @param {Partial<Thing>} [way] */
  const issue = ([x, y, z], k = 1, way = { lean: -12 }) => {
    const [ground, name, who, more] = [b.one(PRINTED), b.one(PRINTED), b.one(PRINTED), b.one(PRINTED)]
    b.box([x, y, z], [0.17 * k, 0.262 * k, 0.006], ground, way)
    b.box([x, y + 0.092 * k, z + 0.012], [0.15 * k, 0.05 * k, 0.006], name, way)
    b.box([x + b.between(-0.03, 0.03) * k, y - 0.045 * k, z + 0.014], [0.075 * k, 0.15 * k, 0.006], who, way)
    if (b.random() < 0.5) b.ball([x + b.between(-0.04, 0.04) * k, y + 0.03 * k, z + 0.01], 0.03 * k, more)
  }
  for (const y of [1.08, 1.6, 2.12, 2.64]) {
    b.box([0, y - 0.235, -4.36], [8.6, 0.05, 0.16], '#d8c6a6')
    for (let x = -4.1; x < 4.2; x += 0.345) if (b.random() > 0.06) issue([x, y, -4.42], 1.62)
  }
  // The long boxes, white card with their covers standing in them.
  for (let x = -3.6; x < 3.7; x += 0.31) {
    b.box([x, 0.52, -3.45], [0.28, 0.3, 0.75], b.one(['#e6dcc9', '#efe7d6', '#d8cdb8']))
    for (let k = 0; k < 12; k++) b.box([x, 0.7, -3.75 + k * 0.05], [0.2, 0.16, 0.012], b.one(PRINTED), { lean: -10 })
  }
  b.box([0, 0.18, -3.45], [7.6, 0.36, 0.7], '#33414f')
  // The rack that turns.
  const [rx, rz] = tall ? [-0.62, -2.4] : [-1.95, -2.5]
  b.tube([rx, 0.95, rz], 0.02, 0.02, 1.9, '#b9b2a6')
  for (let k = 0; k < 5; k++) for (let i = 0; i < 6; i++) {
    const a = ((i * 60 + 15) * Math.PI) / 180
    issue([rx + Math.sin(a) * 0.2, 0.5 + k * 0.3, rz + Math.cos(a) * 0.2], 1, { turn: i * 60 + 15 })
  }
  return { things: b.things, eye: [0, 1.5, 0.3], down: 2, fov: tall ? 46 : 40, focus: 0.75, lens: 0.021, air: [0, 0, 0], lamps }
}

/** An old library: an aisle between tall shelves, a window at its end, and two reading lamps. @param {boolean} tall @returns {Room} */
export function library(tall) {
  const b = builder(53)
  const HALF = tall ? 1.02 : 1.95
  const END = -7.6
  const LEATHER = ['#5a2a1e', '#7a4526', '#3b2a20', '#8f6a3c', '#2f3b30', '#4c1f26', '#a58452', '#22303a', '#6b3a22', '#c2a878']
  b.box([0, -0.05, -3], [14, 0.1, 14], '#4e3320')
  b.box([0, 4.1, -3], [14, 0.1, 14], '#2a1d16')
  b.box([0, 2, END - 0.1], [14, 4.3, 0.1], '#4a3425')
  b.box([0, 2, 2.8], [14, 4.3, 0.1], '#20160f')
  b.box([0, 0.01, -3.6], [HALF * 0.85, 0.02, 9], '#6e2a2a')
  // Each side: shelves that go away from the eye.
  for (const side of [-1, 1]) {
    const x = side * HALF
    b.box([x + side * 0.36, 2, -3], [0.06, 4, 10], '#4a2d1a')
    for (let y = 0.1; y < 3.9; y += 0.42) {
      b.box([x + side * 0.17, y, -3], [0.36, 0.035, 10], '#6b4023')
      for (let z = END + 0.05; z < 0.4;) {
        const w = b.between(0.025, 0.07)
        const h = b.between(0.24, 0.36)
        if (b.random() > 0.05) b.box([x + side * (0.14 + b.between(0, 0.03)), y + 0.02 + h / 2, z + w / 2], [0.24, h, w * 0.93], b.one(LEATHER))
        z += w
      }
    }
    for (let z = END + 0.1; z < 0.6; z += 1.22) b.box([x + side * 0.15, 2, z], [0.4, 4, 0.07], '#7a4a28')
  }
  // The ladder.
  const lx = -HALF + 0.12
  for (const z of [-4.35, -3.95]) b.box([lx, 1.7, z], [0.045, 3.5, 0.05], '#a8703e')
  for (let y = 0.3; y < 3.3; y += 0.3) b.box([lx, y, -4.15], [0.035, 0.035, 0.42], '#a8703e')
  // The window, with the last of the evening.
  const wide = tall ? 0.6 : 0.95
  for (let i = 0; i < 6; i++) {
    const k = i / 5
    b.box([0, 1.375 + i * 0.35, END], [wide * 2, 0.35, 0.03], '#000000', { seen: true, glow: [0.16 * (1 - k) ** 2 + 0.016, 0.085 * (1 - k) + 0.02, 0.07 + 0.03 * k] })
  }
  for (let i = -2; i <= 2; i++) b.box([(i * wide) / 2, 2.25, END + 0.04], [0.045, 2.1, 0.05], '#2c1d13')
  for (let i = 0; i < 6; i++) b.box([0, 1.2 + i * 0.42, END + 0.04], [wide * 2, 0.045, 0.05], '#2c1d13')
  // A table with its lamps, and the ones on the shelves' posts.
  b.box([0, 0.74, -5], [HALF * 1.05, 0.05, 1.5], '#6b3f22')
  for (const [x, z] of [[-HALF * 0.38, -4.9], [HALF * 0.38, -5.3]]) shade(b, [x, 1.1, z], { below: 0.17, above: 0.09, high: 0.12, glow: 1.1, css: '#ffc987', foot: 0.24 })
  const posts = /** @type {V3[]} */ ([[-HALF + 0.05, 2.35, -2.7], [HALF - 0.05, 2.35, -2.7], [-HALF + 0.05, 2.35, -5.2], [HALF - 0.05, 2.35, -5.2]])
  for (const at of posts) shade(b, at, { below: 0.05, above: 0.09, high: 0.16, glow: 1.5 })
  return {
    things: b.things, eye: [0, 1.55, 0.6], down: -2, fov: tall ? 46 : 42, focus: 0.75, lens: 0.02, air: [0, 0, 0],
    lamps: [
      ...posts.map(([x, y, z]) => ({ at: /** @type {V3} */ ([x * 0.93, y, z]), radius: 0.06, power: times(WARM, 0.5) })),
      ...[[-HALF * 0.38, -4.9], [HALF * 0.38, -5.3]].map(([x, z]) => ({ at: /** @type {V3} */ ([x, 1.03, z]), radius: 0.05, power: times(light('#ffc987'), 0.3) })),
      { at: [0, 2.3, END + 0.5], radius: 0.5, power: [0.1, 0.15, 0.26] }
    ]
  }
}

/**
 * The room that is lit by what stands before it: a wall of square shelves in the dark, seen by one light at a time. `by`: a white
 * light where the cover is, which the page gives the cover's colours; or the small lamps that stand in two of the squares.
 * @param {boolean} tall @param {'cover' | 'lamps'} by @returns {Room}
 */
export function wall(tall, by) {
  const b = builder(71)
  const Z = -2.75
  const WOOD = '#a87a52'
  const THINGS = ['#e9dcc3', '#c8a27a', '#8fa7a0', '#b86a52', '#d9b45f', '#5d6f82', '#efe7da', '#9a5a6e', '#6f8a62', '#cfc6bb', '#42505c', '#d98a6a']
  const [SIDE, THICK] = [0.46, 0.035]
  b.box([0, -0.05, -2], [12, 0.1, 8], '#6f5642')
  b.box([0, 3.4, -2], [12, 0.1, 8], '#3a2d2a')
  b.box([0, 1.6, Z - 0.42], [12, 3.6, 0.04], '#7d5b42')
  const [cols, rows] = [14, 7]
  const left = (-cols * SIDE) / 2
  for (let i = 0; i <= cols; i++) b.box([left + i * SIDE, (rows * SIDE) / 2 - 0.13, Z - 0.2], [THICK, rows * SIDE, 0.4], WOOD)
  for (let j = 0; j <= rows; j++) b.box([0, -0.13 + j * SIDE, Z - 0.2], [cols * SIDE, THICK, 0.4], WOOD)
  /** The squares with a lamp, by column and row. */
  const lit = tall ? [[6, 5], [7, 1]] : [[3, 4], [11, 4], [10, 1]]
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
    const [x0, y0] = [left + i * SIDE + 0.025, -0.11 + j * SIDE]
    const x1 = x0 + SIDE - 0.05
    if (lit.some(([c, r]) => c === i && r === j)) {
      if (by === 'lamps') shade(b, [(x0 + x1) / 2, y0 + 0.25, Z - 0.13], { below: 0.1, above: 0.065, high: 0.13, glow: 1.5 })
      b.tube([(x0 + x1) / 2, y0 + 0.09, Z - 0.13], 0.05, 0.02, 0.18, '#b9693f')
      row(b, { from: x0, to: x0 + 0.09, floor: y0, front: Z - 0.05, high: [0.2, 0.28], thick: [0.02, 0.04], deep: 0.2, colours: THINGS, gaps: 0 })
      continue
    }
    const kind = b.random()
    if (kind < 0.5) row(b, { from: x0, to: b.random() < 0.3 ? x1 - 0.12 : x1, floor: y0, front: Z - 0.03, high: [0.315, 0.325], thick: [0.008, 0.03], deep: 0.31, colours: THINGS, gaps: 0.02 })
    else if (kind < 0.78) row(b, { from: x0, to: b.random() < 0.5 ? x1 - b.between(0.05, 0.2) : x1, floor: y0, front: Z - 0.05, high: [0.2, 0.33], thick: [0.018, 0.05], deep: 0.2, colours: THINGS })
    else if (kind < 0.88) b.ball([(x0 + x1) / 2, y0 + 0.12, Z - 0.16], 0.12, b.one(THINGS))
    else for (let k = 0; k < 5; k++) b.box([(x0 + x1) / 2, y0 + 0.02 + k * 0.035, Z - 0.17], [0.3 - k * 0.02, 0.03, 0.22], b.one(THINGS), { turn: b.between(-8, 8) })
  }
  const from = tall ? 0.22 : 0.5
  return {
    things: b.things, eye: [0, 1.48, 0.35], down: 0, fov: tall ? 47 : 42, focus: 0.75, lens: 0.024, air: [0, 0, 0],
    lamps: by === 'lamps'
      ? lit.map(([i, j]) => ({ at: /** @type {V3} */ ([left + (i + 0.5) * SIDE, -0.11 + j * SIDE + 0.25, Z - 0.1]), radius: 0.05, power: times(WARM, 0.12) }))
      : [-1, 1].map((side) => ({ at: /** @type {V3} */ ([side * from, 1.5, Z + 0.5]), radius: 0.22, power: /** @type {V3} */ ([0.5, 0.5, 0.5]) }))
  }
}
