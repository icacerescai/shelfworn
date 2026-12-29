// What there is to see while the shelf is on its way and nothing else is there: the covers of what comes, and a word that says
// that it does. Under the signature neither is wanted: only once it is over, or where it does not play.
import { readGlimpse } from './kept.js'
import { createWaits } from './waits.js'
import { createWall } from './wall.js'

const read = (/** @type {string} */ url) => fetch(url).then((r) => (r.ok ? r.blob() : null))
/**
 * A disc's cover as it is kept small from another day, where it is: to open the whole one takes a telephone from the shelf
 * that is waited for. @param {string} url
 */
async function readSmall(url) {
  const id = url.startsWith('/api/cover/') ? url.slice('/api/cover/'.length) : null
  const kept = id ? await readGlimpse(id).catch(() => undefined) : undefined
  return kept ? new Blob([kept.front], { type: 'image/webp' }) : read(url)
}
/** A wall, behind all else that is in there. @param {HTMLElement} room @param {typeof read} [how] */
function wallIn(room, how = read) {
  const e = document.createElement('div')
  e.className = 'wall'
  e.setAttribute('aria-hidden', 'true')
  room.prepend(e)
  return { e, ...createWall(e, how) }
}

/** @type {ReturnType<typeof wallIn> | null} */
let first = null
/** The wall behind the panels, while the folders are read for the first time. @returns {import('./wall.js').Wall} */
export const firstWall = () => (first ??= wallIn(document.body))

/** @typedef {{ id: string, url: string }} Cover */
export function createMeanwhile() {
  /** @type {ReturnType<typeof createWaits> | null} */
  let waits = null
  /** @type {ReturnType<typeof wallIn> | null} */
  let wall = null
  let [word, on] = ['', false]
  /** @type {Cover[]} */
  let covers = []
  function show() {
    if (!on) return
    for (const { id, url } of covers) wall?.cover(id, url)
    if (word) (waits ??= createWaits(() => word)).wait(true)
  }
  return {
    /** What it says, in the language there is by then. @param {string} says */
    says(says) {
      word = says
      show()
    },
    /** What is on its way. @param {Cover[]} all */
    brings(all) {
      covers = all
      show()
    },
    /** Nothing else is seen from here on. @param {HTMLElement} room */
    begin(room) {
      if (on) return
      on = true
      wall = wallIn(room, readSmall)
      show()
    },
    /** The shelf is there. */
    end() {
      if (!on) return
      on = false
      covers = []
      waits?.wait(false)
      wall?.enough()
      wall?.e.classList.add('gone')
      setTimeout(() => wall?.e.remove(), 400)
    }
  }
}
