// The covers of what is being read, small, hung on a wall as they come: something to see until there is a shelf. It is behind
// what says how the reading goes, in the app as in the page of the web where somebody opens a folder of their own (web/mine/).

import { SIDE } from './kept.js'

const TILES = 40
const HANDS = 3 // covers made at once
/** How far along what there is the next one changes places: a step that never falls twice near the same. */
const STEP = 0.618

/** @typedef {'music' | 'comics' | 'books'} Kind */
/** @typedef {{ cover: (id: string, url: string, kind?: Kind) => void, enough: () => void, kept: () => Promise<Blob[]> }} Wall */

/**
 * How many places each kind gets: as many as any other, and what one does not fill is for the rest. A few comics among many
 * discs are all there.
 * @param {number[]} there how many there are of each @param {number} places @returns {number[]}
 */
export function shareOut(there, places) {
  const shares = there.map(() => 0)
  const order = there.map((_, i) => i).sort((a, b) => there[a] - there[b])
  for (const [k, i] of order.entries()) {
    shares[i] = Math.min(there[i], Math.ceil(places / (order.length - k)))
    places -= shares[i]
  }
  return shares
}

/**
 * @param {HTMLElement} wall
 * @param {(url: string) => Promise<Blob | null>} read gives a cover, or null when there is none
 * @param {() => void} [first] once the first one is there
 * @param {() => number} [random] each wall has its kinds in an order of its own
 * @returns {Wall} `cover`: hangs one, once, among those of the other kinds; `enough`: no more of those that wait; `kept`: those there are, as pictures to keep
 */
export function createWall(wall, read, first = () => {}, random = Math.random) {
  /** @type {Set<string>} */
  const asked = new Set()
  /** `known`: how many there can be; `coming`: on their way. @typedef {{ known: number, coming: number, waiting: string[], tiles: HTMLCanvasElement[] }} Some */
  /** @type {Map<Kind, Some>} */
  const kinds = new Map()
  let hands = 0
  let any = false
  let turn = 0
  /** Each kind, with the places it has. */
  function shared() {
    const all = [...kinds.values()]
    const shares = shareOut(all.map((some) => some.known), TILES)
    return all.map((some, i) => ({ some, share: shares[i] }))
  }
  /** The kind that is furthest from having its places filled, so that those of which there are few are spread among the others. */
  function next() {
    const far = shared().filter(({ some, share }) => some.waiting.length && some.tiles.length + some.coming < share)
    return far.map(({ some, share }) => ({ some, ahead: (some.tiles.length + some.coming + random()) / share })).sort((a, b) => a.ahead - b.ahead)[0]?.some
  }
  /** With every place taken, one of the kind that has more than its own is given up. @param {HTMLCanvasElement} tile */
  function place(tile) {
    const all = shared()
    if (all.reduce((n, { some }) => n + some.tiles.length, 0) < TILES) return wall.append(tile)
    const { tiles } = all.sort((a, b) => b.some.tiles.length - b.share - (a.some.tiles.length - a.share))[0].some
    const [old] = tiles.splice(Math.floor(((++turn * STEP) % 1) * tiles.length), 1)
    old.replaceWith(tile)
  }
  /** @param {string} url @param {Some} some */
  async function hang(url, some) {
    const blob = await read(url)
    if (!blob) return false
    const image = await createImageBitmap(blob, { resizeWidth: SIDE, resizeQuality: 'medium' })
    const tile = document.createElement('canvas')
    ;[tile.width, tile.height] = [SIDE, Math.min(image.height, SIDE * 1.5)]
    // By the processor: the graphics card is making the shelf meanwhile, which came 5 % later with these on it.
    tile.getContext('2d', { willReadFrequently: true })?.drawImage(image, 0, 0)
    image.close()
    place(tile)
    some.tiles.push(tile)
    if (!any) first()
    any = true
    return true
  }
  async function hangNext() {
    if (hands >= HANDS) return
    hands++
    for (let some; (some = next());) {
      some.coming++
      // The place of one that cannot be seen is for another.
      if (!await hang(/** @type {string} */ (some.waiting.shift()), some).catch(() => false)) some.known--
      some.coming--
    }
    hands--
  }
  return {
    cover(id, url, kind = 'music') {
      if (asked.has(id)) return
      const some = kinds.get(kind) ?? { known: 0, coming: 0, waiting: [], tiles: [] }
      if (some.known >= TILES) return
      kinds.set(kind, some)
      asked.add(id)
      some.known++
      some.waiting.push(url)
      void hangNext()
    },
    enough() {
      for (const some of kinds.values()) some.waiting = []
    },
    async kept() {
      const tiles = [...wall.querySelectorAll('canvas')].slice(0, TILES)
      return Promise.all(tiles.map((c) => new Promise((/** @type {(b: Blob) => void} */ done) => c.toBlob((b) => b && done(b), 'image/webp', 0.8))))
    }
  }
}
