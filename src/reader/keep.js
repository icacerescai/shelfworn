// Where each volume was left, which way its series is read, and the small pages, on this device. In IndexedDB and not in localStorage: Chrome holds on to
// what it is told there for some seconds before it writes it, and an app that is killed meanwhile forgets it.

/**
 * Whether what the server says is all of the comics: every folder looked through, and none only out of reach.
 * @param {Pick<import('../comics-folders.js').Told, 'phase' | 'folders' | 'recovering' | 'settingsUnavailable'>} told
 */
export const wholeShelf = ({ phase, folders, recovering, settingsUnavailable }) => !recovering && !settingsUnavailable && (phase === 'ready' || phase === 'new') && !folders.some((f) => f.trouble === 'away' || f.trouble === 'closed' || f.closed)

/** How long until the base is asked for again, each time, in milliseconds. */
const HELD = [100, 200, 400]
/** And until what does not answer is gone on without. Chrome can take many times as long as it does, and a book has to open. */
const ANSWERS = 3000

/** @template T @param {Promise<T>} coming @returns {Promise<T>} */
function soon(coming) {
  let timer = /** @type {ReturnType<typeof setTimeout> | undefined} */ (undefined)
  const late = new Promise((_, failed) => { timer = setTimeout(failed, ANSWERS, new Error('The base does not answer')) })
  return /** @type {Promise<T>} */ (Promise.race([coming, late])).finally(() => clearTimeout(timer))
}

/** @param {string} [name] */
export function createKeep(name = 'shelfworn-reader') {
  /** @type {Promise<IDBDatabase> | null} */
  let opened = null
  const open = () => /** @type {Promise<IDBDatabase>} */ (new Promise((done, failed) => {
    const asked = indexedDB.open(name, 1)
    asked.onupgradeneeded = () => {
      asked.result.createObjectStore('kept')
      asked.result.createObjectStore('smalls')
    }
    asked.onsuccess = () => done(asked.result)
    asked.onerror = () => failed(asked.error)
  }))
  /** An app that was just killed can hold its files for a moment more, and Chrome says UnknownError then: it is asked again. After that it is given up for good, or a place could be written over one that was not read. */
  async function patient() {
    for (const ms of HELD) {
      try {
        return await open()
      } catch (error) {
        if (/** @type {DOMException} */ (error).name !== 'UnknownError') throw error
        await new Promise((done) => setTimeout(done, ms))
      }
    }
    return open()
  }
  /** @type {Promise<IDBDatabase> | null} */
  let first = null
  /** Only the first who asks waits for a base that does not answer: the others go on at once, until it does. */
  const base = async () => {
    opened ??= patient()
    first ??= soon(opened)
    return Promise.race([opened, first])
  }
  /** The names whose value could not be read: nothing is written over it until it is. @type {Set<string>} */
  const unread = new Set()
  /** @template T @param {IDBRequest<T>} asked @returns {Promise<T>} */
  const answer = (asked) => soon(new Promise((done, failed) => {
    asked.onsuccess = () => done(asked.result)
    asked.onerror = () => failed(asked.error)
  }))
  /** Done once it is written. @param {string} store @param {(into: IDBObjectStore) => void} how */
  async function write(store, how) {
    const change = (await base()).transaction(store, 'readwrite', { durability: 'relaxed' })
    how(change.objectStore(store))
    change.commit()
    await soon(new Promise((done, failed) => {
      change.oncomplete = done
      change.onerror = change.onabort = () => failed(change.error)
    }))
  }
  /** @param {string} store @param {IDBValidKey} key @param {unknown} value */
  const put = (store, key, value) => write(store, (into) => into.put(value, key))
  return {
    /** What was kept under a name, such as `place:` and a volume or `rtl:` and a series. @param {string} key @returns {Promise<any>} */
    async get(key) {
      try {
        const value = await answer((await base()).transaction('kept').objectStore('kept').get(key))
        unread.delete(key)
        return value
      } catch (error) {
        unread.add(key)
        throw error
      }
    },
    /** It is written once this is done, whatever happens to the app then. Not over what could not be read. @param {string} key @param {unknown} value */
    async put(key, value) {
      await base()
      if (unread.has(key)) throw new Error(`${key} was not read`)
      await put('kept', key, value)
    },
    /** @param {string} key */
    drop: (key) => write('kept', (into) => into.delete(key)),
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
    /** The marks of use of a volume, as `src/volume/wear-worker.js` made them: a few thousand bytes. @param {string} id @param {string} mark @param {boolean} rtl @returns {Promise<{ data: Uint8ClampedArray, width: number, height: number } | null>} */
    async wear(id, mark, rtl) {
      const kept = await answer((await base()).transaction('smalls').objectStore('smalls').get(['wear', id]))
      if (kept?.mark !== mark || kept.rtl !== rtl) return null
      const open = kept.file.stream().pipeThrough(new DecompressionStream('deflate-raw'))
      const data = new Uint8ClampedArray(await new Response(open).arrayBuffer())
      return data.length === kept.width * kept.height * 4 ? { data, width: kept.width, height: kept.height } : null
    },
    /** @param {string} id @param {string} mark @param {boolean} rtl @param {{ data: Uint8ClampedArray, width: number, height: number }} pixels */
    async keepWear(id, mark, rtl, { data, width, height }) {
      const file = await new Response(new Blob([/** @type {Uint8ClampedArray<ArrayBuffer>} */ (data)]).stream().pipeThrough(new CompressionStream('deflate-raw'))).blob()
      await put('smalls', ['wear', id], { mark, rtl, width, height, file })
    },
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
      /** By volume, what there is of it: a cover is under `['cover', id]`, its marks of use under `['wear', id]`, a page under `[id, n]`. @type {Map<string, IDBValidKey[]>} */
      const of = new Map()
      for (const key of await answer(store.getAllKeys())) {
        const [first, second] = /** @type {[string, string | number]} */ (key)
        const id = first === 'cover' || first === 'wear' ? String(second) : first
        of.set(id, [...of.get(id) ?? [], key])
      }
      /** @type {IDBValidKey[]} */
      const gone = []
      // One volume at a time: all that is kept of a large collection is not to be in memory at once.
      for (const [id, keys] of of) {
        const mark = marks.get(id)
        const kept = mark === undefined ? [] : await Promise.all(keys.map((key) => answer(store.get(key))))
        gone.push(...keys.filter((_, i) => mark === undefined || kept[i]?.mark !== mark))
      }
      if (gone.length) await write('smalls', (into) => gone.forEach((key) => into.delete(key)))
    }
  }
}
