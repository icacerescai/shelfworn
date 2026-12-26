// Where each volume was left, which way its series is read, and the small pages, on this device. In IndexedDB and not in localStorage: Chrome holds on to
// what it is told there for some seconds before it writes it, and an app that is killed meanwhile forgets it.

/**
 * Whether what the server says is all of the comics: every folder looked through, and none only out of reach.
 * @param {Pick<import('../comics-folders.js').Told, 'phase' | 'folders'>} told
 */
export const wholeShelf = ({ phase, folders }) => (phase === 'ready' || phase === 'new') && !folders.some((f) => f.trouble === 'away' || f.trouble === 'closed')

/** @param {string} [name] */
export function createKeep(name = 'shelfworn-reader') {
  /** @type {Promise<IDBDatabase> | null} */
  let opened = null
  const base = () => (opened ??= new Promise((done, failed) => {
    const asked = indexedDB.open(name, 1)
    asked.onupgradeneeded = () => {
      asked.result.createObjectStore('kept')
      asked.result.createObjectStore('smalls')
    }
    asked.onsuccess = () => done(asked.result)
    asked.onerror = () => failed(asked.error)
  }))
  /** @template T @param {IDBRequest<T>} asked @returns {Promise<T>} */
  const answer = (asked) => new Promise((done, failed) => {
    asked.onsuccess = () => done(asked.result)
    asked.onerror = () => failed(asked.error)
  })
  /** Done once it is written. @param {string} store @param {(into: IDBObjectStore) => void} how */
  async function write(store, how) {
    const change = (await base()).transaction(store, 'readwrite', { durability: 'relaxed' })
    how(change.objectStore(store))
    change.commit()
    await new Promise((done, failed) => {
      change.oncomplete = done
      change.onerror = change.onabort = () => failed(change.error)
    })
  }
  /** @param {string} store @param {IDBValidKey} key @param {unknown} value */
  const put = (store, key, value) => write(store, (into) => into.put(value, key))
  return {
    /** What was kept under a name, such as `place:` and a volume or `rtl:` and a series. @param {string} key @returns {Promise<any>} */
    get: async (key) => answer((await base()).transaction('kept').objectStore('kept').get(key)),
    /** It is written once this is done, whatever happens to the app then. @param {string} key @param {unknown} value */
    put: (key, value) => put('kept', key, value),
    /** All that was kept under names that begin so, by the rest of the name. @param {string} start @returns {Promise<Map<string, any>>} */
    async all(start) {
      const store = (await base()).transaction('kept').objectStore('kept')
      const range = IDBKeyRange.bound(start, `${start}\uffff`)
      const [keys, values] = await Promise.all([answer(store.getAllKeys(range)), answer(store.getAll(range))])
      return new Map(keys.map((key, i) => [String(key).slice(start.length), values[i]]))
    },
    /** The cover as the shelf shows it, for the next start; `mark` is its file's, and another one is another cover. @param {string} id @param {string} mark @returns {Promise<Blob | null>} */
    async cover(id, mark) {
      const kept = await answer((await base()).transaction('smalls').objectStore('smalls').get(['cover', id]))
      return kept?.mark === mark ? kept.file : null
    },
    /** @param {string} id @param {string} mark @param {Blob} file */
    keepCover: (id, mark, file) => put('smalls', ['cover', id], { mark, file }),
    /** The small pages of one volume, those made of the file it is now. @param {string} id @param {string} mark @returns {import('./pages.js').Smalls} */
    smalls: (id, mark) => ({
      async all() {
        const store = (await base()).transaction('smalls').objectStore('smalls')
        const range = IDBKeyRange.bound([id, 0], [id, Infinity])
        const [keys, values] = await Promise.all([answer(store.getAllKeys(range)), answer(store.getAll(range))])
        return new Map(keys.flatMap((key, i) => (values[i].mark === mark ? [[/** @type {[string, number]} */ (key)[1], values[i]]] : [])))
      },
      keep: (n, small) => void put('smalls', [id, n], { ...small, mark }).catch(() => {})
    }),
    /** Drops the small pictures of volumes that are not on the shelf, or whose file is another one now. Places and tastes are the person's, and stay. @param {{ id: string, mark: string }[]} shelf */
    async sweep(shelf) {
      const marks = new Map(shelf.map((v) => [v.id, v.mark]))
      const store = (await base()).transaction('smalls').objectStore('smalls')
      const [keys, values] = await Promise.all([answer(store.getAllKeys()), answer(store.getAll())])
      const gone = keys.filter((key, i) => {
        // A cover is under `['cover', id]`, a page under `[id, n]`.
        const [first, second] = /** @type {[string, string | number]} */ (key)
        return marks.get(first === 'cover' ? String(second) : first) !== values[i].mark
      })
      if (gone.length) await write('smalls', (into) => gone.forEach((key) => into.delete(key)))
    }
  }
}
