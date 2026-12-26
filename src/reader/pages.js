// The pages in memory: the few that are near, as sharp as the screen, and all of them very small.
import { SMALL } from './paint.js'

/** @typedef {import('./paint.js').Print} Print */
/** @typedef {{ blob: Blob, width: number, height: number }} Picture */
/** Where the small ones are kept from one day to the next. @typedef {{ all: () => Promise<Map<number, { file: Blob, width: number, height: number }>>, keep: (n: number, small: { file: Blob, width: number, height: number }) => void }} Smalls */
/** @typedef {{ width?: number, height?: number, tex?: WebGLTexture, wide?: number, layer?: number, failed?: number }} Page `wide`: how many pixels wide `tex` is */

const LAYERS = 256
const HANDS = 2 // pictures being opened at once
export const roomFor = (/** @type {number} */ pages) => Math.min(LAYERS, pages)

/**
 * @param {{ pages: number, picture: (n: number) => Promise<Picture>, painter: Pick<ReturnType<typeof import('./paint.js').createPainter>, 'page' | 'small' | 'drop' | 'most'>,
 *   worker: () => Worker, smalls?: Smalls | null, changed: (n: number, found: boolean) => void, idle: () => boolean }} how
 *   `changed`: a page can be seen better; `found`, and its size is known now; `idle`: nobody is moving anything, so the small ones can be made
 */
export function createPages({ pages, picture, painter, worker, smalls, changed, idle }) {
  /** @type {Page[]} */
  const all = Array.from({ length: pages }, () => ({}))
  const hands = Array.from({ length: HANDS }, worker)
  /** @type {Map<number, { hand: number, done: (d: import('./decode.js').Done) => void }>} */
  const jobs = new Map()
  let [next, ended] = [0, false]
  /** @type {{ order: number[], one: [number, number], double: [number, number] }} */
  let want = { order: [], one: [1, 1], double: [1, 1] }
  /** Which page is in each place among the small ones. @type {(number | null)[]} */
  const layers = Array.from({ length: roomFor(pages) }, () => null)
  /** @type {Set<number>} */
  const busy = new Set()
  /** @type {Map<number, { file: Blob, width: number, height: number }>} */
  let kept = new Map()
  let ready = !smalls

  hands.forEach((hand) => (hand.onmessage = ({ data }) => {
    const job = jobs.get(data.job)
    jobs.delete(data.job)
    job?.done(data)
  }))
  /** @param {number} hand @param {Omit<import('./decode.js').Job, 'job'>} what @returns {Promise<import('./decode.js').Done>} */
  const open = (hand, what) => new Promise((done) => {
    jobs.set(++next, { hand, done })
    hands[hand].postMessage({ job: next, ...what })
  })

  /** The place for a small page: a free one, or that of the page that is farthest from here. @param {number} n */
  function layerFor(n) {
    const free = layers.indexOf(null)
    if (free >= 0) return free
    const from = want.order[0] ?? 0
    const far = layers.reduce((/** @type {number} */ best, page, i) => (Math.abs(Number(page) - from) > Math.abs(Number(layers[best]) - from) ? i : best), 0)
    if (Math.abs(Number(layers[far]) - from) <= Math.abs(n - from)) return -1
    all[Number(layers[far])].layer = undefined
    return far
  }
  const roomOf = (/** @type {Page} */ p) => (Number(p.width) > Number(p.height) ? want.double : want.one)
  /** How wide a page would be opened now. @param {Page} p */
  function widthFor(p) {
    if (!p.width || !p.height) return Infinity
    const [w, h] = roomOf(p)
    return Math.round(p.width * Math.min(1, w / p.width, h / p.height))
  }
  const lacks = (/** @type {number} */ n) => !busy.has(n) && Number(all[n].failed ?? 0) < 3 && (!all[n].tex || Math.abs(Number(all[n].wide) - widthFor(all[n])) > 2)

  /** @param {number} hand */
  async function work(hand) {
    if (ended) return
    const sharp = want.order.find(lacks)
    /** @type {number | undefined} */
    let n = sharp
    if (n === undefined && ready && idle()) {
      // From the page that is open outwards, and first where the reader is going.
      const from = want.order[0] ?? 0
      for (let far = 1; far < (pages <= LAYERS ? pages : LAYERS / 2) && n === undefined; far++) n = [from + far, from - far].find((i) => all[i] && all[i].layer === undefined && !busy.has(i) && !all[i].failed)
    }
    if (n === undefined) return void resting.add(hand)
    const page = all[n]
    busy.add(n)
    try {
      const saved = sharp === undefined ? kept.get(n) : undefined
      const small = page.layer === undefined ? /** @type {[number, number]} */ ([SMALL.width, SMALL.height]) : null
      const blob = saved?.file ?? (await picture(n)).blob
      const done = await open(hand, { blob, one: sharp === undefined ? null : want.one, double: sharp === undefined ? null : want.double, small, keep: Boolean(smalls) && !kept.has(n) })
      if (ended || done.error) throw new Error(done.error)
      const found = !page.width
      if (!saved) Object.assign(page, { width: done.width, height: done.height })
      else Object.assign(page, { width: saved.width, height: saved.height })
      if (done.small) {
        const layer = layerFor(n)
        if (layer >= 0) {
          painter.small(done.small, layer)
          layers[layer] = n
          page.layer = layer
        }
        done.small.close()
      }
      if (done.file) {
        const one = { file: done.file, width: done.width, height: done.height }
        kept.set(n, one)
        smalls?.keep(n, one)
      }
      if (done.sharp) {
        // It may have been left behind while it was being opened.
        if (want.order.includes(n)) {
          const tex = painter.page(done.sharp)
          if (tex) {
            if (page.tex) painter.drop(page.tex)
            Object.assign(page, { tex, wide: done.sharp.width })
          }
        }
        done.sharp.close()
      }
      changed(n, found)
    } catch {
      page.failed = Number(page.failed ?? 0) + 1
      if (!ended) changed(n, false)
    }
    busy.delete(n)
    await work(hand)
  }
  /** Those with nothing to do. @type {Set<number>} */
  const resting = new Set(hands.keys())
  function wake() {
    for (const hand of [...resting]) {
      resting.delete(hand)
      void work(hand)
    }
  }
  void smalls?.all().then((found) => {
    kept = found
    for (const [n, { width, height }] of found) if (all[n]) Object.assign(all[n], { width, height })
  }).catch(() => {}).then(() => {
    ready = true
    changed(-1, true)
    wake()
  })

  return {
    page: (/** @type {number} */ n) => all[n],
    /** What can be shown of a page now. @param {number | null} n @returns {Print | null} */
    print: (n) => (n === null || (!all[n].tex && all[n].layer === undefined) ? null : { tex: all[n].tex, layer: all[n].layer }),
    /** Something of a page near this one. @param {number} n @returns {Print | null} */
    near(n) {
      for (let far = 1; far < 40; far++) for (const i of [n - far, n + far]) if (all[i]?.layer !== undefined) return { layer: all[i].layer }
      return null
    },
    /** The wide ones that are known. */
    wide: () => new Set(all.flatMap((p, n) => (Number(p.width) > Number(p.height) ? [n] : []))),
    failed: (/** @type {number} */ n) => Number(all[n].failed ?? 0) >= 3,
    /** Which ones are wanted, the first ones first, and how much room each has in pixels. @param {number[]} order @param {[number, number]} one @param {[number, number]} double */
    want(order, one, double) {
      want = { order, one, double }
      all.forEach((p, n) => {
        if (!p.tex || order.includes(n)) return
        painter.drop(p.tex)
        p.tex = p.wide = undefined
      })
      wake()
    },
    wake,
    /** What is in memory. */
    count: () => ({ sharp: all.filter((p) => p.tex).length, small: layers.filter((n) => n !== null).length, pixels: all.reduce((sum, p) => sum + (p.tex && p.width && p.height && p.wide ? p.wide * Math.round(p.wide * p.height / p.width) : 0), 0) }),
    /** The card forgot everything. */
    forget() {
      layers.fill(null)
      for (const p of all) p.tex = p.wide = p.layer = undefined
      wake()
    },
    end() {
      ended = true
      for (const p of all) if (p.tex) painter.drop(p.tex)
      hands.forEach((hand) => hand.terminate())
    }
  }
}
