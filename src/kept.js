// The prints of the discs that are seen as the app opens, kept from one day to the next: they are on their cases at once,
// while the covers are read again. Only a painter comes here. Where nothing can be kept, all is as on the first day.

/** @typedef {import('./painter.js').Pixels} Pixels */
/** @typedef {{ print: Pixels, print2: Pixels | null, front: Pixels | null, spine: Pixels | null, native: number }} Prints */
/** `skin`, `size`: what it was made for; `sum`: what its pixels add up to, to know them by. @typedef {Prints & { skin: import('./skin.js').Skin, size: number, sum: number }} Kept */

const NAME = 'prints'
/** @template T @param {IDBRequest<T>} asked @returns {Promise<T>} */
const answer = (asked) => new Promise((resolve, reject) => {
  asked.onsuccess = () => resolve(asked.result)
  asked.onerror = () => reject(asked.error)
})
/** @type {Promise<IDBDatabase> | null} */
let opened = null
function open() {
  const asked = indexedDB.open(NAME, 1)
  asked.onupgradeneeded = () => asked.result.createObjectStore(NAME)
  return answer(asked)
}
/** @param {IDBTransactionMode} mode */
const shelf = async (mode) => (await (opened ??= open())).transaction(NAME, mode).objectStore(NAME)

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
  const db = await (opened ??= open())
  return (id, kept) => void db.transaction(NAME, 'readwrite').objectStore(NAME).put(kept, id)
}
/** Lets go of all but these. @param {string[]} ids */
export async function keepOnly(ids) {
  const from = await shelf('readwrite')
  for (const id of /** @type {string[]} */ (await answer(from.getAllKeys()))) if (!ids.includes(id)) from.delete(id)
}
/** With no discs there is nothing to keep. */
export const keepNone = () => void indexedDB.deleteDatabase(NAME)
