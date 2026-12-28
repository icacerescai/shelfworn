// Covers of card, that bend as they are moved, and those of boards, that do not; and paper that is white or cream. Which volumes
// have which, how far each bends and how it springs back. No WebGL here, so node --test can check it.
import { BufferGeometry, Float32BufferAttribute } from 'three'

/** @typedef {import('./metrics.js').VolumeMetrics} VolumeMetrics */
/** @typedef {import('./motion.js').OpenState} OpenState */
/** `rests`: how much of its tone is seen once a page lies flat: with 0 it is as it was drawn. @typedef {{ tone: [number, number, number], rests: number }} Stock */
/** How far the edge of the cover, and that of the whole volume, are from straight, in radians, and how fast that changes. @typedef {{ cover: number, coverSpeed: number, body: number, bodySpeed: number }} Bend */

/** A comic of so many pages is a whole run in one volume, and those are bound in boards. Below it the number says little: of the editions that Open Library has, a fourth to a half are, and most are not (docs/comics.md). */
export const THICK_PAGES = 600
/** What the person can say of the covers of a series. @typedef {'soft' | 'hard' | 'auto'} Cover */
/** @param {unknown} said @returns {Cover} */
export const coverFrom = (said) => (said === 'soft' || said === 'hard' ? said : 'auto')
/**
 * Whether its cover is of boards and not of card. What the person said goes first; manga and novels are paperbacks however thick they are.
 * @param {{ kind?: string, mode?: string, book?: boolean, pages?: number | null }} volume `kind`: manga or not, as it is made; `book`: it is read as a book, and not as a comic @param {Cover} [said]
 */
export const isHard = ({ kind, mode, book, pages }, said = 'auto') => (said === 'auto' ? kind !== 'manga' && mode !== 'text' && !book && (pages ?? 0) >= THICK_PAGES : said === 'hard')

/** Paper as it was drawn. @type {Stock} */
export const WHITE = { tone: [1, 1, 1], rests: 0 }
/** Comics are printed on white coated paper, always; manga and novels on paper that can be cream. @param {{ kind?: string, mode?: string, book?: boolean }} volume @param {boolean} cream @returns {Stock} */
export const stockOf = ({ kind, mode, book }, cream) => (cream && (kind === 'manga' || mode === 'text' || book) ? { tone: [1, 0.982, 0.935], rests: 1 } : WHITE)

const { PI, abs, cos, max, min, sin, sqrt } = Math
const within = (/** @type {number} */ v, /** @type {number} */ low, /** @type {number} */ high) => min(high, max(low, v))
const smooth = (/** @type {number} */ low, /** @type {number} */ high, /** @type {number} */ v) => {
  const t = within((v - low) / (high - low), 0, 1)
  return t * t * (3 - 2 * t)
}

// Card held by one edge turns most beside that edge and is nearly straight at the other: rubber would curl all along.
// Its slope is b(3s - 3s² + s³); how high it goes is that added up, and how much shorter it is seen, half of its square.
const SLOPE = [0, 3, -3, 1]
const RISE = [0, 0, 1.5, -1, 0.25]
const SHORT = [0, 0, 0, 1.5, -2.25, 1.5, -0.5, 1 / 14]
const sum = (/** @type {number[]} */ of, /** @type {number} */ s) => of.reduceRight((all, k) => all * s + k, 0)
const written = (/** @type {number[]} */ of) => of.reduceRight((all, k) => `(${all} * s + ${k.toFixed(8)})`, '0.0')
/** Where a point of the card is, `s` of its width from the spine, bent by `b`: across, up, and which way it faces. @param {number} s @param {number} b */
export const cardAt = (s, b) => ({ x: s - b * b * sum(SHORT, s), z: b * sum(RISE, s), angle: b * sum(SLOPE, s) })
/** The same, for the graphics card. `uBow`: how much, where the spine is, how deep under this piece the middle of the volume is, and its width. */
export const BOW = /* glsl */ `
uniform vec4 uBow;
void bow(inout vec3 pos, inout vec3 nor, float away) {
  float s = clamp((pos.x * away + uBow.y) / uBow.w, 0.0, 1.0);
  float b = uBow.x * (1.0 + 0.2 * pos.y / uBow.w); // the corner it is held by goes first, and the other one follows
  float a = b * ${written(SLOPE)}, deep = pos.z + uBow.z, c = cos(a), n = sin(a);
  pos.x -= away * (b * b * ${written(SHORT)} * uBow.w + deep * n);
  pos.z = b * ${written(RISE)} * uBow.w + deep * c - uBow.z;
  nor = vec3(nor.x * c - away * nor.z * n, nor.y, nor.z * c + away * nor.x * n);
}`

/** How far its cover bends at the speed it opens with, and all of it at the speed it is taken with: a thin leaflet gives, and a thick block hardly does. @param {VolumeMetrics} m */
export const giveOf = (m) => ({ cover: m.binding === 'stapled' ? 0.6 : 0.4, body: 0.36 * min(1, sqrt(0.14 / m.thickness)) })

/** @returns {Bend} */
export const straight = () => ({ cover: 0, coverSpeed: 0, body: 0, bodySpeed: 0 })
/** How stiff card is, in radians a second, and how soon it stops: it goes past once, and is still. */
const [STIFF, CALM] = [17, 0.5]
/** Radians a second that a cover opens with, where it goes fastest; and how fast a volume is pulled out and turned. */
const [SWINGS, TAKEN, TURNED] = [9.7, 3.3, 5]
/** Seconds: in steps this short the spring is as stiff on a slow screen. */
const STEP = 1 / 240

/** @param {number} at @param {number} speed @param {number} goal @param {number} dt @returns {[number, number]} */
function spring(at, speed, goal, dt) {
  const next = speed + ((goal - at) * STIFF * STIFF - 2 * CALM * STIFF * speed) * dt
  return [at + next * dt, next]
}

/**
 * Lets the card follow what moves it. Its edge stays behind, by how fast it goes, and by its weight when it is held level.
 * @param {Bend} bend @param {OpenState} state @param {VolumeMetrics} m @param {number} dt seconds @returns {boolean} whether it still moves
 */
export function stepBend(bend, state, m, dt) {
  const give = giveOf(m)
  const opens = state.cover * PI
  // Between its neighbours there is no room to bend, and where it is read it lies flat.
  const free = smooth(0.35, 0.75, state.pull) * (1 - smooth(0, 0.5, state.near))
  const cover = -give.cover * within((state.coverSpeed * PI) / SWINGS, -1, 1)
  const body = give.body * free * within(sin(state.pitch) * cos(state.yaw) * state.turn - (state.pullSpeed + state.turnSpeed) / (2 * TAKEN) - (m.openSign * state.yawSpeed) / TURNED, -1, 1)
  for (let left = min(0.1, max(0, dt)); left > 1e-6; left -= STEP) {
    const by = min(STEP, left)
    ;[bend.cover, bend.coverSpeed] = spring(bend.cover, bend.coverSpeed, cover, by)
    ;[bend.body, bend.bodySpeed] = spring(bend.body, bend.bodySpeed, body, by)
  }
  // It goes neither through the pages, as it leaves them, nor past flat on the other side.
  const [low, high] = [-max(0, min(opens, PI - opens)), state.cover > 0.5 ? max(0, PI - opens) : give.cover]
  const held = within(bend.cover, low, high)
  if (held !== bend.cover) Object.assign(bend, { cover: held, coverSpeed: 0 })
  if (abs(held - within(cover, low, high)) + abs(bend.body - body) > 0.0008 || abs(bend.coverSpeed) + abs(bend.bodySpeed) > 0.004) return true
  Object.assign(bend, { cover: within(cover, low, high), body, coverSpeed: 0, bodySpeed: 0 })
  return false
}

/**
 * Cuts a shape along lines beside the spine, for it to bend there: what has a corner at each of them bends as one with the rest.
 * @param {BufferGeometry} geo @param {number[]} lines where, in x, in order @returns {BufferGeometry} another one
 */
export function sliced(geo, lines) {
  const parts = Object.entries(geo.attributes)
  const index = geo.getIndex()
  /** All that a corner has, in a row, its place first. @param {number} i @returns {number[]} */
  const corner = (i) => parts.flatMap(([, a]) => Array.from({ length: a.itemSize }, (_, c) => a.getComponent(index ? index.getX(i) : i, c)))
  /** What there is of a polygon at one side of a line. @param {number[][]} of @param {number} x @param {number} side */
  const beside = (of, x, side) => of.flatMap((a, i) => {
    const b = of[(i + 1) % of.length]
    const [da, db] = [(a[0] - x) * side, (b[0] - x) * side]
    const crosses = (da > 1e-6 && db < -1e-6) || (da < -1e-6 && db > 1e-6)
    return [...(da >= -1e-6 ? [a] : []), ...(crosses ? [a.map((v, k) => (k ? v + ((b[k] - v) * da) / (da - db) : x))] : [])]
  })
  /** @type {number[][]} */
  const out = []
  const add = (/** @type {number[][]} */ of) => { for (let k = 2; k < of.length; k++) out.push(of[0], of[k - 1], of[k]) }
  const count = index ? index.count : geo.getAttribute('position').count
  for (let i = 0; i < count; i += 3) {
    let left = [corner(i), corner(i + 1), corner(i + 2)]
    for (const x of lines) {
      const xs = left.map((c) => c[0])
      if (max(...xs) < x + 1e-6) break
      if (min(...xs) > x - 1e-6) continue
      add(beside(left, x, -1))
      left = beside(left, x, 1)
    }
    add(left)
  }
  const made = new BufferGeometry()
  let from = 0
  for (const [name, { itemSize }] of parts) {
    const at = from
    made.setAttribute(name, new Float32BufferAttribute(out.flatMap((c) => c.slice(at, at + itemSize)), itemSize))
    from += itemSize
  }
  return made
}

/** The lines all its pieces are cut along: every corner that one of them has, and eleven more. @param {{ geo: BufferGeometry, spine: number }[]} pieces `spine`: where theirs is, in x @param {number} width @param {number} away which way a cover goes from it, 1 or -1 @returns {number[]} parts of its width */
export function linesOf(pieces, width, away) {
  const all = Array.from({ length: 11 }, (_, i) => (i + 1) / 12)
  for (const { geo, spine } of pieces) {
    const at = geo.getAttribute('position')
    for (let i = 0; i < at.count; i++) all.push(((at.getX(i) - spine) * away) / width)
  }
  return all.filter((s) => s > 0.001 && s < 0.999).sort((a, b) => a - b).filter((s, i, of) => !i || s - of[i - 1] > 1e-4)
}
