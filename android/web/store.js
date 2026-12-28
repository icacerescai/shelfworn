import { keptOnce } from './once.js'

// The app's own files: the folders chosen, the index, what was found. The WebView keeps them in its database.

/** @param {string} name @returns {import('./node/fs-promises.js').Store} */
export function store(name) {
  // With no space left on the telephone it does not open, and once there is some it does.
  const opening = keptOnce(() => new Promise((/** @type {(db: IDBDatabase) => void} */ done, failed) => {
    const asked = indexedDB.open(name, 1)
    asked.onupgradeneeded = () => asked.result.createObjectStore('files')
    asked.onsuccess = () => done(asked.result)
    asked.onerror = () => failed(asked.error)
  }))
  /** Written whole and not yet given its name: only what has it is kept. @type {Map<string, Uint8Array | string>} */
  const loose = new Map()
  /** @template T @param {IDBTransactionMode} mode @param {(files: IDBObjectStore) => IDBRequest<T>} what @returns {Promise<T>} */
  const run = async (mode, what) => {
    const change = (await opening()).transaction('files', mode)
    const asked = what(change.objectStore('files'))
    return new Promise((done, failed) => {
      change.oncomplete = () => done(asked.result)
      change.onerror = change.onabort = () => failed(change.error)
    })
  }
  const put = (/** @type {string} */ path, /** @type {Uint8Array | string} */ what) => run('readwrite', (files) => files.put(what, path)).then(() => {})
  return {
    get: async (path) => loose.get(path) ?? run('readonly', (files) => files.get(path)),
    async put(path, what) {
      if (path.endsWith('.new')) loose.set(path, what)
      else await put(path, what)
    },
    async move(from, to) {
      const what = loose.get(from)
      if (what === undefined) throw new Error(`nothing at ${from}`)
      await put(to, what)
      loose.delete(from)
    },
    async remove(path) {
      if (!loose.delete(path)) await run('readwrite', (files) => files.delete(path))
    }
  }
}
