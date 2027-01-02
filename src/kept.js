// The prints of the discs that are seen as the app opens, kept from one day to the next: they are on their cases at once,
// while the covers are read again. And the glimpses of src/glimpses.js, of every album, small and packed.
// Only a painter writes here. Where nothing can be kept, all is as on the first day.

/** @typedef {import('./painter.js').Pixels} Pixels */
/** @typedef {{ print: Pixels, print2: Pixels | null, front: Pixels | null, spine: Pixels | null, native: number }} Prints */
/** `skin`, `size`: what it was made for; `sum`: what its pixels add up to, to know them by. @typedef {Prints & { skin: import('./skin.js').Skin, size: number, sum: number }} Kept */

/** `of`: what it was made of; the cover, as each look shows it, and the spine, as WebP. @typedef {{ of: string, disc: ArrayBuffer, front: ArrayBuffer, spine: ArrayBuffer }} Packed */

const NAME = 'prints'
const SMALL = 'glimpses'
const WALL = 'wall'
/** Milliseconds that whoever asks first waits for one to open. Chrome can take many times as long, and no print would come meanwhile: the others go on at once, until it does. */
const OPENS = 3000
/** @template T @param {IDBRequest<T>} asked @returns {Promise<T>} */
const answer = (asked) => new Promise((resolve, reject) => {
  asked.onsuccess = () => resolve(asked.result)
  asked.onerror = () => reject(asked.error)
})
/** `opened`: whenever that is; `late`: fails once it was waited for. @type {Record<string, { opened: Promise<IDBDatabase>, late: Promise<never> }>} */
const bases = {}
function base(name = NAME) {
  if (!bases[name]) {
    const asked = indexedDB.open(name, 1)
    asked.onupgradeneeded = () => asked.result.createObjectStore(name)
    bases[name] = { opened: answer(asked), late: new Promise((_, reject) => setTimeout(reject, OPENS, new Error(`${name} does not open`))) }
  }
  return Promise.race([bases[name].opened, bases[name].late])
}
/** @param {IDBTransactionMode} mode */
const shelf = async (mode, name = NAME) => (await base(name)).transaction(name, mode).objectStore(name)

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
  const db = await base()
  return (id, kept) => void db.transaction(NAME, 'readwrite').objectStore(NAME).put(kept, id)
}
/** Lets go of all but these. @param {string[]} ids */
export async function keepOnly(ids) {
  const from = await shelf('readwrite')
  for (const id of /** @type {string[]} */ (await answer(from.getAllKeys()))) if (!ids.includes(id)) from.delete(id)
}
/** Which of these are kept in there, once any other is gone. @param {string} name @param {string[]} keys @returns {Promise<string[]>} */
async function among(name, keys) {
  const here = new Set(keys)
  const from = await shelf('readwrite', name)
  const all = /** @type {string[]} */ (await answer(from.getAllKeys()))
  for (const key of all) if (!here.has(key)) from.delete(key)
  return all.filter((key) => here.has(key))
}
/** Whose glimpses are kept. @param {string[]} ids */
export const glimpsesOf = (ids) => among(SMALL, ids)
/** All that there are: only a painter lets go of any. */
export const glimpsesKept = async () => /** @type {string[]} */ (await answer((await shelf('readonly', SMALL)).getAllKeys()))
/** @param {string} id @returns {Promise<Packed | undefined>} */
export const readGlimpse = async (id) => answer((await shelf('readonly', SMALL)).get(id))
/** @param {string} id @param {Packed} packed */
export const keepGlimpse = async (id, packed) => answer((await shelf('readwrite', SMALL)).put(packed, id))
/** Pixels across a cover that is hung while the shelf comes: src/wall.js. */
export const SIDE = 180
/**
 * A cover small, by its address, for the wall of another day: to open whole ones then would cost more than the shelf does.
 * @param {string} url @param {ImageBitmap | OffscreenCanvas} cover @returns {Promise<Blob>}
 */
export async function keepSmall(url, cover) {
  const c = new OffscreenCanvas(SIDE, Math.max(1, Math.round((cover.height / cover.width) * SIDE)))
  c.getContext('2d')?.drawImage(cover, 0, 0, c.width, c.height)
  const small = await c.convertToBlob({ type: 'image/webp', quality: 0.8 })
  c.width = c.height = 0
  const keep = (/** @type {IDBDatabase} */ db) => answer(db.transaction(WALL, 'readwrite').objectStore(WALL).put(small, url))
  // They are small enough to wait for a base that is late, and those of a start are made only once.
  await base(WALL).then(keep, () => void bases[WALL].opened.then(keep).catch(() => {})).catch(() => {})
  return small
}
/** A whole cover made small, and kept so. @param {string} url @param {Blob} whole */
export async function makeSmall(url, whole) {
  const image = await createImageBitmap(whole, { resizeWidth: SIDE, resizeQuality: 'medium' })
  return keepSmall(url, image).finally(() => image.close())
}
/** @param {string} url @returns {Promise<Blob | undefined>} */
export const readSmall = async (url) => answer((await shelf('readonly', WALL)).get(url))
/**
 * Which covers are kept small. One that was kept by the name its disc had before its songs were read goes by the new one from now on.
 * @param {string[]} urls @param {Map<string, string>} [renamed] the address of now, by that of before
 */
export async function smallOf(urls, renamed = new Map()) {
  const into = await shelf('readwrite', WALL)
  const all = new Set(/** @type {string[]} */ (await answer(into.getAllKeys())))
  for (const [was, url] of renamed) if (all.has(was) && !all.has(url)) await answer(into.put(await answer(into.get(was)), url))
  return among(WALL, urls)
}
/**
 * Whether no music is left in the collection, so that nothing kept of its discs is wanted. What cannot be reached for now is
 * still in it: each folder of music still chosen was looked through and had none, or none is chosen. Damaged settings are
 * not a choice of none.
 * @param {{ phase: string, discs: number, recovering?: boolean, folders: { trouble: string | null }[] }} status what the library says of the music
 */
export const noMusic = ({ phase, discs, recovering, folders }) => !discs && !recovering && (phase === 'ready' || phase === 'new') && folders.every(({ trouble }) => trouble === 'empty')
/** With no discs there is nothing to keep. */
export const keepNone = () => void [NAME, SMALL, WALL].forEach((name) => indexedDB.deleteDatabase(name))
