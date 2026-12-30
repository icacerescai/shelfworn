// The covers of what is being read, small, hung on a wall as they come: something to see until there is a shelf. It is behind
// what says how the reading goes, in the app as in the page of the web where somebody opens a folder of their own (web/mine/).

import { SIDE } from './kept.js'

const TILES = 40
const HANDS = 3 // covers made at once

/** @typedef {{ cover: (id: string, url: string) => void, enough: () => void, kept: () => Promise<Blob[]> }} Wall */
/**
 * @param {HTMLElement} wall
 * @param {(url: string) => Promise<Blob | null>} read gives a cover, or null when there is none
 * @param {() => void} [first] once the first one is there
 * @returns {Wall} `cover`: hangs one, once; `enough`: no more of those that wait; `kept`: those there are, as pictures to keep
 */
export function createWall(wall, read, first = () => {}) {
  /** @type {Set<string>} */
  const hung = new Set()
  /** @type {string[]} */
  let waiting = []
  let hands = 0
  let any = false
  /** @param {string} url */
  async function hang(url) {
    const blob = await read(url)
    if (!blob) return
    const image = await createImageBitmap(blob, { resizeWidth: SIDE, resizeQuality: 'medium' })
    const tile = document.createElement('canvas')
    ;[tile.width, tile.height] = [SIDE, Math.min(image.height, SIDE * 1.5)]
    // By the processor: the graphics card is making the shelf meanwhile, which came 5 % later with these on it.
    tile.getContext('2d', { willReadFrequently: true })?.drawImage(image, 0, 0)
    image.close()
    wall.append(tile)
    if (!any) first()
    any = true
  }
  async function hangNext() {
    if (hands >= HANDS) return
    hands++
    for (let next; (next = waiting.shift());) await hang(next).catch(() => {})
    hands--
  }
  return {
    cover(id, url) {
      if (hung.has(id) || hung.size >= TILES) return
      hung.add(id)
      waiting.push(url)
      void hangNext()
    },
    enough() {
      waiting = []
    },
    async kept() {
      const tiles = [...wall.querySelectorAll('canvas')].slice(0, TILES)
      return Promise.all(tiles.map((c) => new Promise((/** @type {(b: Blob) => void} */ done) => c.toBlob((b) => b && done(b), 'image/webp', 0.8))))
    }
  }
}
