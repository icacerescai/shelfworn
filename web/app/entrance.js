// From the signature to the collection without a cut: the word goes back behind the pile, the pile's five
// pieces become the first five cases, and the cases go to their places as they do between any two views.
import { isLight } from '../../src/theme.js'
import { PILE } from './engine/views.js'

const clamp = (/** @type {number} */ x) => Math.min(1, Math.max(0, x))
const smooth = (/** @type {number} */ x) => x * x * x * (x * (x * 6 - 15) + 10)
const between = (/** @type {number} */ a, /** @type {number} */ b, /** @type {number} */ k) => a + (b - a) * k
/** A lying box of the page: its middle, its sides and its lean. @typedef {{ x: number, y: number, long: number, high: number, lean: number, round: number }} Box */

/** Where the spines of the pile are on the page, from the top down. @param {any} cds @returns {Box[]} */
export function pileOf(cds) {
  cds.render() // as it is now, with every cover that came meanwhile
  const [w, h] = [innerWidth, innerHeight]
  return PILE.map(({ o }) => {
    const slot = Math.round(cds.state.goal) + o
    const piece = cds.placed()[cds.slots().indexOf(slot)]
    const at = (/** @type {number} */ y, /** @type {number} */ z) => {
      const p = cds.stage.inPicture(piece, [-7.1, y, z])
      return { x: ((p.x + 1) / 2) * w, y: ((1 - p.y) / 2) * h }
    }
    const [a, b, c, d] = [at(-6.25, 0), at(6.25, 0), at(0, -0.63), at(0, 0.63)]
    const [left, right] = a.x < b.x ? [a, b] : [b, a]
    return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, long: Math.hypot(a.x - b.x, a.y - b.y), high: Math.hypot(c.x - d.x, c.y - d.y), lean: Math.atan2(right.y - left.y, right.x - left.x), round: 1.5 }
  })
}

/** Where the signature's own pieces are now, from the top down. @param {Element} svg @returns {(Box & { fill: string })[]} */
function drawn(svg) {
  const all = [...svg.querySelectorAll('rect')].filter((r) => r.parentElement?.matches('svg > g:last-of-type')).slice(-5)
  return all.map((r) => {
    const m = /** @type {DOMMatrix} */ (r.getScreenCTM())
    const [x, y, w, h, rx] = ['x', 'y', 'width', 'height', 'rx'].map((k) => Number(r.getAttribute(k)))
    const scale = Math.hypot(m.a, m.b)
    const [cx, cy] = [x + w / 2, y + h / 2]
    return { x: m.a * cx + m.c * cy + m.e, y: m.b * cx + m.d * cy + m.f, long: w * scale, high: h * scale, lean: Math.atan2(m.b, m.a), round: rx * scale, fill: r.getAttribute('fill') ?? '#F5EBDD' }
  })
}

/** Calls `draw` with each frame's time, from 0 to 1, until `ms` have gone by. @param {number} ms @param {(k: number) => void} draw */
const during = (ms, draw) => new Promise((resolve) => {
  /** @type {number | null} */
  let from = null
  const tick = (/** @type {number} */ t) => {
    from ??= t
    const k = clamp((t - from) / ms)
    draw(k)
    if (k < 1) requestAnimationFrame(tick)
    else resolve(null)
  }
  requestAnimationFrame(tick)
})
const wait = (/** @type {number} */ ms) => new Promise((resolve) => setTimeout(resolve, ms))

/** When the word leaves from behind the pile, in seconds. */
const ALONE = 4.15

/**
 * Draws the signature once where nobody sees it: the first time the card draws the word's shapes it stops for a
 * fifth of a second, and that would be in the middle of the entrance.
 * @param {HTMLElement} room @param {typeof import('../../public/brand/shelfworn-intro.js').createIntro} create
 */
export async function rehearse(room, create) {
  const host = document.createElement('div')
  host.style.opacity = '0.002' // with none at all it would not be drawn
  room.append(host)
  const intro = create(host, { version: 'stack', theme: isLight() ? 'light' : 'dark', sound: false })
  for (const t of [ALONE - 0.1, ALONE + 0.12, ALONE + 0.3, intro.duration]) {
    intro.seek(t)
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
  }
  intro.destroy()
  host.remove()
}

/**
 * @param {{ intro: ReturnType<typeof import('../../public/brand/shelfworn-intro.js').createIntro>, host: HTMLElement, cds: any, still: boolean, pieces: SVGSVGElement, piles: () => Box[], first: string }} _
 */
export async function enterBy({ intro, host, cds, still, pieces, piles, first }) {
  const arrive = () => {
    document.body.classList.remove('outside')
    document.body.classList.add('arriving')
  }
  const go = () => {
    cds.freeze(false)
    cds.show(first)
    setTimeout(() => document.body.classList.remove('arriving'), 900)
  }
  if (still) {
    arrive()
    cds.still({ view: first, since: 60 })
    host.remove()
    intro.destroy()
    document.body.classList.remove('arriving')
    return cds.freeze(false)
  }

  // A telephone held upright sees the pile from nearer, and steps back for the word.
  const near = Math.max(1, Math.min(2.6, (innerWidth * 0.52) / ((256 / 1400) * host.clientWidth)))
  const stand = (/** @type {number} */ t) => {
    const back = smooth(clamp((t - ALONE - 0.25) / 1))
    host.style.transform = `scale(${between(near, 1, back)})`
  }
  stand(0)
  let over = false
  const skip = () => { if (intro.time < intro.duration) intro.skip() }
  addEventListener('pointerdown', skip, true)
  addEventListener('keydown', skip, true)
  const follow = () => {
    if (over) return
    stand(intro.time)
    if (intro.time < intro.duration) requestAnimationFrame(follow)
  }
  follow()
  try {
    await intro.play()
  } finally {
    over = true
    removeEventListener('pointerdown', skip, true)
    removeEventListener('keydown', skip, true)
  }
  stand(intro.duration)
  await wait(650)

  // Back the way it came: the word behind the pile, and the pile to the middle.
  await during(620, (k) => {
    const t = between(intro.duration, ALONE, smooth(k))
    intro.seek(t)
    host.style.transform = `scale(${between(1, near, smooth(k))})`
  })

  const from = drawn(intro.element)
  const to = piles()
  pieces.replaceChildren(...from.map((b) => {
    const r = document.createElementNS('http://www.w3.org/2000/svg', 'rect')
    r.setAttribute('fill', b.fill)
    return r
  }))
  const put = (/** @type {Element} */ r, /** @type {Box} */ b) => {
    const at = { x: b.x - b.long / 2, y: b.y - b.high / 2, width: b.long, height: b.high, rx: b.round, transform: `rotate(${(b.lean * 180) / Math.PI} ${b.x} ${b.y})` }
    for (const [k, v] of Object.entries(at)) r.setAttribute(k, String(v))
  }
  const rects = [...pieces.children]
  rects.forEach((r, i) => put(r, from[i]))
  intro.destroy()
  await during(760, (k) => {
    rects.forEach((r, i) => {
      const own = smooth(clamp((k - (4 - i) * 0.05) / 0.8))
      const [a, b] = [from[i], to[i]]
      put(r, { x: between(a.x, b.x, own), y: between(a.y, b.y, own), long: between(a.long, b.long, own), high: between(a.high, b.high, own), lean: between(a.lean, b.lean, own), round: between(a.round, b.round, own) })
    })
  })
  arrive()
  cds.render()
  await during(420, (k) => rects.forEach((r, i) => r.setAttribute('opacity', String(1 - smooth(clamp(k * 1.4 - (4 - i) * 0.1))))))
  await wait(160)
  go()
}
