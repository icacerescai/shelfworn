// The prints of the discs that are seen as the app opens, kept from one day to the next: they are on their cases at once,
// while the covers are read again. And the glimpses of src/glimpses.js, of every album, small and packed.
// Only a painter writes here. Where nothing can be kept, all is as on the first day.

/** @typedef {import('./painter.js').Pixels} Pixels */
/** @typedef {{ print: Pixels, print2: Pixels | null, front: Pixels | null, spine: Pixels | null, native: number }} Prints */
/** `skin`, `size`: what it was made for; `sum`: what its pixels add up to, to know them by. @typedef {Prints & { skin: import('./skin.js').Skin, size: number, sum: number }} Kept */

/** `of`: what it was made of; the cover, as each look shows it, and the spine, as WebP. @typedef {{ of: string, disc: ArrayBuffer, front: ArrayBuffer, spine: ArrayBuffer }} Packed */

const NAME = 'prints'
const SMALL = 'glimpses'
/** Milliseconds until it is taken for one that will not open. Chrome can take many times as long to say that it did, and no print would come meanwhile. */
const OPENS = 3000
/** @template T @param {IDBRequest<T>} asked @returns {Promise<T>} */
const answer = (asked) => new Promise((resolve, reject) => {
  asked.onsuccess = () => resolve(asked.result)
  asked.onerror = () => reject(asked.error)
})
/** @type {Record<string, Promise<IDBDatabase>>} */
const opened = {}
function open(name = NAME) {
  const asked = indexedDB.open(name, 1)
  asked.onupgradeneeded = () => asked.result.createObjectStore(name)
  return Promise.race([answer(asked), new Promise((_, reject) => setTimeout(reject, OPENS, new Error(`${name} does not open`)))])
}
/** @param {IDBTransactionMode} mode */
const shelf = async (mode, name = NAME) => (await (opened[name] ??= open(name))).transaction(name, mode).objectStore(name)

/** The same pixels always add up to the same. @param {Prints} prints */
export function sumOf({ print, print2, front, spine, native }) {
  let h = native
  for (const pixels of [print, print2, front, spine]) {
    h = Math.imul(h ^ (pixels?.width ?? 0), 0x01000193)
    if (pixels) for (const four of new Uint32Array(pixels.data.buffer)) h = Math.imul(h ^ four, 0x01000193)
  }
  return h >>> 0
}
/** Gives each one kept, as it is read. @param {(id: string, kept: Kept) => void} give */
export async function readKept(give) {
  const ids = /** @type {string[]} */ (await answer((await shelf('readonly')).getAllKeys()))
  const from = await shelf('readonly')
  await Promise.all(ids.map(async (id) => give(id, await answer(from.get(id)))))
}
/** A way to keep one that copies it at once, so that it can be given away right after. @returns {Promise<(id: string, kept: Kept) => void>} */
export async function keeper() {
  const db = await (opened[NAME] ??= open())
  return (id, kept) => void db.transaction(NAME, 'readwrite').objectStore(NAME).put(kept, id)
}
/** Lets go of all but these. @param {string[]} ids */
export async function keepOnly(ids) {
  const from = await shelf('readwrite')
  for (const id of /** @type {string[]} */ (await answer(from.getAllKeys()))) if (!ids.includes(id)) from.delete(id)
}
/** Whose glimpses are kept, once those of any other disc are gone. @param {string[]} ids @returns {Promise<string[]>} */
export async function glimpsesOf(ids) {
  const here = new Set(ids)
  const from = await shelf('readwrite', SMALL)
  const all = /** @type {string[]} */ (await answer(from.getAllKeys()))
  for (const id of all) if (!here.has(id)) from.delete(id)
  return all.filter((id) => here.has(id))
}
/** @param {string} id @returns {Promise<Packed | undefined>} */
export const readGlimpse = async (id) => answer((await shelf('readonly', SMALL)).get(id))
/** @param {string} id @param {Packed} packed */
export const keepGlimpse = async (id, packed) => answer((await shelf('readwrite', SMALL)).put(packed, id))
/** With no discs there is nothing to keep. */
export const keepNone = () => void [NAME, SMALL].forEach((name) => indexedDB.deleteDatabase(name))
