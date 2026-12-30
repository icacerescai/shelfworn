// What there is to see while the shelf is on its way and nothing else is there: the covers of what comes, and a word that says
// that it does. Under the signature neither is wanted: only once it is over, or where it does not play.
import { glimpsesKept, keepSmall, readGlimpse, readSmall, SIDE, smallOf } from './kept.js'
import { shelfOf } from './media.js'
import { shuffled } from './shuffle.js'
import { createWaits } from './waits.js'
import { createWall } from './wall.js'

const read = (/** @type {string} */ url) => fetch(url).then((r) => (r.ok ? r.blob() : null))
/** @typedef {import('../server/library/comics/shelf.mjs').Shelved} Shelved */
/** The volumes that were found, by the address of their cover. @type {Map<string, Shelved>} */
const volumes = new Map()
/** The cover the shelf will have: many books have none in their file, and that of a PDF is drawn here. @param {Shelved} volume */
const coverOf = async (volume) => new Blob([(await (await import('./book-open.js')).bookPictureOf(volume, 0, { maxSide: SIDE * 2 })).data])
/** A cover while the folders are read for the first time: nothing else opens then, and it stays small for when the shelf does. @param {string} url */
async function readFirst(url) {
  const volume = volumes.get(url)
  const whole = await (volume ? coverOf(volume) : read(url))
  if (!whole) return null
  const image = await createImageBitmap(whole, { resizeWidth: SIDE, resizeQuality: 'medium' })
  return keepSmall(url, image).finally(() => image.close())
}
/** A cover as it is kept small on this device, or none: a whole one takes a telephone from the shelf that is waited for. @param {Cover} cover @returns {Promise<Blob | null>} */
async function keptOf({ id, url, small }) {
  if (small) return small().then((kept) => kept ?? readSmall(url)).then((kept) => kept ?? null)
  const glimpse = await readGlimpse(id).catch(() => undefined)
  return glimpse ? new Blob([glimpse.front], { type: 'image/webp' }) : await readSmall(url) ?? null
}
/** A wall, behind all else that is in there. @param {HTMLElement} room @param {typeof read} how */
function wallIn(room, how) {
  const e = document.createElement('div')
  e.className = 'wall'
  e.setAttribute('aria-hidden', 'true')
  room.prepend(e)
  return { e, ...createWall(e, how) }
}

/** @type {ReturnType<typeof wallIn> | null} */
let first = null
/** The wall behind the panels, while the folders are read for the first time. @returns {import('./wall.js').Wall} */
export const firstWall = () => (first ??= wallIn(document.body, readFirst))
/** A comic or a book goes on it too. @param {Shelved} volume */
export function hangVolume(volume) {
  const url = `/api/comic/${volume.id}/0`
  volumes.set(url, volume)
  firstWall().cover(volume.id, url, shelfOf(volume))
}

/** `kind`: what it is, a disc when nothing says so; `small`: how its small copy is read, when it is not kept here; `carried`: it comes from another device, and the address is that of a small one. @typedef {{ id: string, url: string, kind?: import('./wall.js').Kind, small?: () => Promise<Blob | null>, carried?: boolean, was?: string }} Cover */
export function createMeanwhile() {
  /** @type {ReturnType<typeof createWaits> | null} */
  let waits = null
  /** @type {ReturnType<typeof wallIn> | null} */
  let wall = null
  let [word, on] = ['', false]
  /** By their address. @type {Map<string, Cover>} */
  let covers = new Map()
  const bring = async (/** @type {string} */ url) => {
    const cover = covers.get(url)
    return !cover ? null : cover.carried ? read(url) : keptOf(cover)
  }
  function show() {
    if (!on) return
    for (const { id, url, kind } of covers.values()) wall?.cover(id, url, kind)
    if (word) (waits ??= createWaits(() => word)).wait(true)
  }
  return {
    /** What it says, in the language there is by then. @param {string} says */
    says(says) {
      word = says
      show()
    },
    /** What is on its way: only those that are here small are hung, wherever in the list they are, and others in another order at each opening. @param {Cover[]} all */
    async brings(all) {
      if (!all.length) return
      // Two discs of one folder had one name between them: whose the cover was is not known.
      /** @type {Map<string, string>} */
      const renamed = new Map()
      const [once, twice] = [new Set(), new Set()]
      for (const { was, url } of all) if (was) {
        if (once.has(was)) twice.add(was)
        once.add(was)
        renamed.set(was, url)
      }
      for (const was of twice) renamed.delete(was)
      const here = all.every((cover) => cover.carried) ? null : new Set((await Promise.all([smallOf(all.map((cover) => cover.url), renamed), glimpsesKept()].map((some) => some.catch(() => [])))).flat())
      covers = new Map(shuffled(all.filter(({ id, url, small }) => !here || small || here.has(url) || here.has(id))).map((cover) => [cover.url, cover]))
      show()
    },
    /** Nothing else is seen from here on. @param {HTMLElement} room */
    begin(room) {
      if (on) return
      on = true
      wall = wallIn(room, bring)
      show()
    },
    /** The shelf is there. */
    end() {
      if (!on) return
      on = false
      covers = new Map()
      waits?.wait(false)
      wall?.enough()
      wall?.e.classList.add('gone')
      setTimeout(() => wall?.e.remove(), 400)
    }
  }
}
