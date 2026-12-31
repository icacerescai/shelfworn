// What the person uses: for each album or volume, when it was last used and how much, in seconds listened and pages read.
// Opening something is not using it. It stays on this device and is never of more than MOST, the longest unused going
// first; it is kept by each one's id, so a library read again finds it. Pure but for what it is handed: node --test checks it.

/** @typedef {{ at: number, seconds: number, pages: number }} Use `at`: when it was last used, in milliseconds since 1970 */
/** @typedef {ReturnType<typeof createUses>} Uses */

export const MOST = 500
/** Seconds one album has to sound before it counts: putting a disc on and taking it off is not listening to it. */
export const LISTENED = 10
/** Milliseconds a page has to be in front before it can count. */
export const DWELT = 3000
/** No stretch counts for more seconds than this: a PC that slept was not listening. */
export const STRETCH = 90
/** Seconds of listening a page is worth, where discs and volumes are on one shelf: about what it takes to read one of a comic. */
export const PAGE = 30
/** Seconds of listening that are written down together, while the same goes on. */
const SAVED = 5

/** @param {string | null} kept @returns {[string, Use][]} what was written before, without what cannot be read */
function readBack(kept) {
  try {
    const all = JSON.parse(kept ?? '[]')
    return !Array.isArray(all) ? [] : all.flatMap((one) => {
      const [id, at, seconds, pages] = Array.isArray(one) ? one : []
      return typeof id === 'string' && [at, seconds, pages].every(Number.isFinite) ? [[id, { at, seconds, pages }]] : []
    })
  } catch {
    return []
  }
}

/** @param {{ read: () => string | null, write: (all: string) => void, now?: () => number, changed?: (id: string, use: Use | null) => void }} store `changed`: with null, it was forgotten */
export function createUses({ read, write, now = Date.now, changed = () => {} }) {
  /** In the order they were last used, the longest ago first. */
  const kept = new Map(readBack(read()).slice(-MOST))
  const save = () => write(JSON.stringify([...kept].map(([key, use]) => [key, use.at, use.seconds, use.pages])))
  /** @param {string} id @param {number} seconds @param {number} pages */
  function add(id, seconds, pages) {
    const was = kept.get(id)
    kept.delete(id)
    kept.set(id, { at: now(), seconds: Math.round(((was?.seconds ?? 0) + seconds) * 10) / 10, pages: (was?.pages ?? 0) + pages })
    for (const old of kept.keys()) {
      if (kept.size <= MOST) break
      kept.delete(old)
    }
    changed(id, /** @type {Use} */ (kept.get(id)))
    save()
  }
  return {
    /** @param {string} id @returns {Use | null} */
    of: (id) => kept.get(id) ?? null,
    /** When it was last used, or 0 when it never was. @param {string} id */
    at: (id) => kept.get(id)?.at ?? 0,
    /** How much it was used, or 0. @param {string} id */
    much: (id) => (kept.get(id)?.seconds ?? 0) + (kept.get(id)?.pages ?? 0) * PAGE,
    /** @param {string} id @param {number} seconds */
    listened: (id, seconds) => add(id, seconds, 0),
    /** @param {string} id @param {number} pages */
    turned: (id, pages) => add(id, 0, pages),
    /** Forgets all that was used up to a moment, and says of how many. @param {number} [until] */
    forget(until = Infinity) {
      const gone = [...kept].filter(([, use]) => use.at <= until).map(([id]) => id)
      for (const id of gone) kept.delete(id)
      if (gone.length) save()
      for (const id of gone) changed(id, null)
      return gone.length
    }
  }
}

/** Whether the shelf shows its use, and how much: 0 not at all, 0.5 as it would be, 1 a lot. The scale is that of the look. @typedef {{ on: boolean, level: number }} Worn */
/** The setting as it was kept: on and as it would be until the person says otherwise. @param {string | null} kept @returns {Worn} */
export function wornFrom(kept) {
  try {
    const { on, level } = JSON.parse(kept ?? '{}')
    return { on: on !== false, level: [0, 0.5, 1].includes(level) ? level : 0.5 }
  } catch {
    return { on: true, level: 0.5 }
  }
}

/**
 * Told which album sounds, or none, as it changes and every little while: the time it has sounded goes to it, once it is
 * enough to be listening. Another album starts from nothing; a pause does not.
 * @param {Uses} uses @param {() => number} [clock] milliseconds that only go forward
 */
export function createListening(uses, clock = () => performance.now()) {
  /** @type {string | null} */
  let sounding = null
  /** @type {string | null} */
  let sitting = null
  let [since, owed, counted] = [0, 0, false]
  return {
    /** @param {string | null} album @param {boolean} [now] write down what there is: the page may not be there later */
    hear(album, now = false) {
      const time = clock()
      if (sounding) {
        owed += Math.min(STRETCH, (time - since) / 1000)
        if (counted ? owed >= SAVED || ((now || album !== sounding) && owed > 0) : owed >= LISTENED) {
          uses.listened(sounding, owed)
          ;[owed, counted] = [0, true]
        }
      }
      if (album && album !== sitting) [sitting, owed, counted] = [album, 0, false]
      ;[sounding, since] = [album, time]
    },
    /** What sounds now begins again from nothing. */
    forget() {
      ;[since, owed, counted] = [clock(), 0, false]
    }
  }
}

/**
 * Told what the open volume shows every little while. A page counts once it has stayed in front, in a sitting in which
 * a page was turned: to open a volume, look and close it is not reading it. Each page counts once in a sitting.
 * @param {Uses} uses @param {() => number} [clock] milliseconds that only go forward
 */
export function createReading(uses, clock = () => performance.now()) {
  /** @type {string | null} */
  let volume = null
  let front = ''
  /** @type {number[]} */
  let pages = []
  /** @type {number | null} since when they have been in front; null while nobody sees them */
  let since = null
  let turned = false
  const [waiting, done] = [/** @type {Set<number>} */ (new Set()), /** @type {Set<number>} */ (new Set())]
  function settle() {
    if (since !== null && clock() - since >= DWELT) for (const page of pages) if (!done.has(page)) waiting.add(page)
    since = null
  }
  function count() {
    if (!volume || !turned || !waiting.size) return
    uses.turned(volume, waiting.size)
    for (const page of waiting) done.add(page)
    waiting.clear()
  }
  function forget() {
    ;[volume, front, pages, since, turned] = [null, '', [], null, false]
    waiting.clear()
    done.clear()
  }
  function close() {
    settle()
    count()
    forget()
  }
  return {
    /** @param {string} id @param {number[]} seen the pages in front, from 0 */
    see(id, seen) {
      if (id !== volume) {
        close()
        volume = id
      }
      const key = seen.join()
      if (key !== front) {
        const first = !front
        settle()
        turned ||= !first
        ;[front, pages, since] = [key, seen, clock()]
        count()
      } else since ??= clock()
    },
    /** Out of sight for a while: what was in front so far counts, and the time away does not. */
    away() {
      settle()
      count()
    },
    close,
    /** The open volume begins again from nothing. */
    forget
  }
}
