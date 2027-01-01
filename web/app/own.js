// A person's own folder, from the front page: it is picked here, with the tap that asked for it, and left where the
// page of one's own shelf (web/mine/mine.js) keeps its folders, which opens it.
import { tell } from './measure.js'

/** @returns {Promise<IDBDatabase>} */
const base = () => new Promise((done, failed) => {
  const asked = indexedDB.open('mine', 1)
  asked.onupgradeneeded = () => asked.result.createObjectStore('shelf')
  asked.onsuccess = () => done(asked.result)
  asked.onerror = () => failed(asked.error)
})
/** @template T @param {IDBTransactionMode} mode @param {(s: IDBObjectStore) => IDBRequest<T>} what @returns {Promise<T>} */
async function inBase(mode, what) {
  const db = await base()
  try {
    const asked = what(db.transaction('shelf', mode).objectStore('shelf'))
    return await new Promise((done, failed) => {
      asked.onsuccess = () => done(asked.result)
      asked.onerror = () => failed(asked.error)
    })
  } finally {
    db.close()
  }
}

/** Whether there is a shelf of one's own that opens by itself. */
export const savedShelf = () => inBase('readonly', (s) => s.get('shelf')).then((shelf) => Boolean(shelf?.roots?.length && shelf.roots.every((/** @type {{ handle?: unknown }} */ r) => r.handle)), () => false)

/** "Use my folder": the browser's picker opens at once. Where there is none, the link goes on to the page that offers what there is. @param {MouseEvent} e */
export async function ownFolder(e) {
  const picker = /** @type {any} */ (window).showDirectoryPicker
  if (!picker || e.button || e.ctrlKey || e.metaKey || e.shiftKey) return
  e.preventDefault()
  tell('folder', { did: 'tapped' })
  const to = /** @type {HTMLAnchorElement} */ (e.currentTarget).href
  try {
    const handle = await picker.call(window, { id: 'shelf', mode: 'read', startIn: 'music' })
    await inBase('readwrite', (s) => s.put(handle, 'chosen'))
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') return void tell('folder', { did: 'cancelled' })
    tell('folder', { did: 'failed' })
  }
  location.assign(to)
}
