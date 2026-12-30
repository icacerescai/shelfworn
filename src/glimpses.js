// A glimpse of each album: its cover and its spine, small, worn by its case until its own print is made. A telephone has
// room for some eighteen prints, and a few quick swipes go past more than that. They are made once, in quiet moments or
// as an album is painted, kept from one day to the next, and those near where the shelf is are on the card.

/** @typedef {import('./art.js').Album} Album */
/** @typedef {import('./skin.js').Skin} Look */
/** @typedef {import('./painter.js').Pixels} Pixels */
/** `cover`: as this look shows it. @typedef {{ cover: Pixels, spine: Pixels }} Glimpse */

/** On the card at once: some 0.12 MB each, so 11 MB. */
export const ON_CARD = 96
/** Kept: 7 to 18 kB each, so 36 MB at the very most. */
export const MOST_MADE = 2000
/** Read at once, by one painter. */
const READ = 8

/** Another number, and those kept from before are made again: they have the spine of then. */
const MADE = 2
/** What a glimpse was made from: with another name, or a cover that came or went, it is made again. @param {Album} album */
export const madeOf = (album) => `${MADE}\n${album.title}\n${album.artist}\n${album.hasCover}${album.discs === 2 ? '\nwide' : ''}`

/**
 * @template S
 * @param {{
 *   albums: Album[],
 *   at: (slot: number) => Album,
 *   look: () => Look,
 *   list: () => Promise<string[]>,
 *   read: (wanted: { id: string, of: string }[], look: Look, give: (id: string, glimpse: Glimpse) => void) => Promise<void>,
 *   make: (album: Album, look: Look) => Promise<Glimpse | null>,
 *   wear: (glimpse: Glimpse, look: Look) => Promise<S>,
 *   free: (worn: S) => void,
 *   changed: (album?: Album) => void
 * }} how `at`: the album at a place of the row; `list`: whose are kept, once those of nobody are gone; `read`: gives those kept that were made of that; `make`: paints one and keeps it, null when its cover cannot be read now; `wear`: puts one on the card
 */
export function createGlimpses({ albums, at, look, list, read, make, wear, free, changed }) {
  /** On the card. @type {Map<string, { worn: S, look: Look, of: string }>} */
  const worn = new Map()
  /** Kept, as far as is known: what they were made of is seen as they are read. @type {Set<string> | null} */
  let kept = null
  /** Those that could not be made: not asked for again until something is different. @type {Map<string, string>} */
  const blind = new Map()
  /** On their way, to be read or made. @type {Set<string>} */
  const coming = new Set()
  const around = Math.min(ON_CARD, albums.length)
  let [asked, listing, making, turn] = [NaN, false, false, 0]
  /** Nothing is left to make. */
  let full = false
  /** Made since the app opened, and of what: a cover can be another one than the last time. @type {Map<string, string>} */
  const today = new Map()

  /** The albums nearest a place, the nearest first. @param {number} centre @param {number} many */
  function* nearest(centre, many) {
    for (let k = 0; k < many; k++) yield at(centre + (k % 2 ? (k + 1) / 2 : -k / 2))
  }
  const isRight = (/** @type {Album} */ album) => {
    const one = worn.get(album.id)
    return Boolean(one && one.look === look() && one.of === madeOf(album))
  }
  /** @param {Album} album @param {Glimpse} glimpse @param {Look} made @param {string} of */
  async function put(album, glimpse, made, of) {
    const mine = turn
    const now = await wear(glimpse, made)
    if (mine !== turn || made !== look()) return free(now)
    const old = worn.get(album.id)
    worn.set(album.id, { worn: now, look: made, of })
    if (old) free(old.worn)
    changed(album)
  }
  /** Brings to the card what is kept of those near, and takes away the farthest. @param {number} centre @returns {boolean} whether any is on its way */
  function bring(centre) {
    if (coming.size) return true
    if (asked === centre) return false
    const near = [...nearest(centre, around)]
    const next = near.filter((a) => kept?.has(a.id) && !isRight(a)).slice(0, READ)
    if (!next.length) {
      asked = centre
      return false
    }
    const stay = new Set(near.map((a) => a.id))
    for (const [id, one] of worn) {
      if (worn.size + next.length <= ON_CARD) break
      if (stay.has(id)) continue
      free(one.worn)
      worn.delete(id)
    }
    const [made, wanted] = [look(), next.map((a) => ({ id: a.id, of: madeOf(a) }))]
    for (const { id } of wanted) coming.add(id)
    /** @type {Promise<void>[]} */
    const putting = []
    const came = new Set()
    void read(wanted, made, (id, glimpse) => {
      came.add(id)
      const album = next.find((a) => a.id === id)
      if (album) putting.push(put(album, glimpse, made, wanted[next.indexOf(album)].of))
    }).then(() => Promise.all(putting)).then(() => {
      for (const { id, of } of wanted) {
        coming.delete(id)
        if (came.has(id)) continue
        kept?.delete(id) // it was made of something else
        if (today.get(id) === of) blind.set(id, of) // or nothing can be kept here
        full = false
      }
      changed()
    })
    return true
  }
  /** Those that are not made, the nearest first. @param {number} centre */
  function missing(centre) {
    if (!kept || full || kept.size >= MOST_MADE) return null
    for (const album of nearest(centre, albums.length)) if (!kept.has(album.id) && blind.get(album.id) !== madeOf(album)) return album
    full = true
    return null
  }

  return {
    /** What an album's case can wear meanwhile. @param {string} id @returns {S | null} */
    of: (id) => worn.get(id)?.worn ?? null,
    /**
     * Does the next thing there is to do. To be called often: with nothing to do it costs nothing.
     * @param {number} goal where the shelf is going @param {boolean} quiet whether nothing else has to be painted
     */
    tend(goal, quiet) {
      if (!kept) {
        if (listing) return
        listing = true
        return void list().then((ids) => {
          kept = new Set(ids)
          changed()
        })
      }
      if (bring(Math.round(goal)) || !quiet || making) return
      const album = missing(Math.round(goal))
      if (!album) return
      making = true
      const [made, of] = [look(), madeOf(album)]
      void make(album, made).then((glimpse) => {
        making = false
        this.made(album, glimpse, made, of)
        changed()
      })
    },
    /** One was made, or could not be. @param {Album} album @param {Glimpse | null} glimpse @param {Look} made @param {string} of */
    made(album, glimpse, made, of) {
      if (!glimpse) return void blind.set(album.id, of)
      kept?.add(album.id)
      today.set(album.id, of)
      if (worn.size < ON_CARD || worn.has(album.id)) void put(album, glimpse, made, of)
      else asked = NaN
    },
    /** Whether one should be made as its album is painted. @param {Album} album */
    wants: (album) => Boolean(kept) && today.get(album.id) !== madeOf(album) && (kept?.has(album.id) || Number(kept?.size) < MOST_MADE),
    /** Something is different: the look, the order, a name or a cover. What was there is worn until the right one comes. */
    again() {
      asked = NaN
      full = false
      blind.clear()
    },
    /** Takes them off the card. They come back when asked for. */
    drop() {
      turn++
      asked = NaN
      for (const { worn: one } of worn.values()) free(one)
      worn.clear()
    },
    /** For the tools: `done`, whether there is nothing left to make or to bring. @param {number} goal */
    state: (goal) => ({ onCard: worn.size, made: kept?.size ?? 0, done: Boolean(kept) && !coming.size && !making && asked === Math.round(goal) && !missing(Math.round(goal)) })
  }
}
