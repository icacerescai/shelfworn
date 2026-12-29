// The row of discs, and its way from one order to another. While it changes, each disc has a place
// in the old row and another in the new one, and goes from one to the other: shares that add up to
// one, as between views, so a change of mind half way bends the path. Pure: node --test can check it.
import { albumAt } from './layouts.js'
import { ordered } from './order.js'
import { pull } from './spring.js'

/**
 * @template {import('./order.js').Named} T
 * @typedef {{ id: number, by: import('./order.js').Order, row: T[], at: Map<string, number>, base: number, shift: number, share: number, speed: number }} Layer
 *   `base`: the place of the disc they are all counted from; `shift`: from the newest layer's scroll to this one's
 */
/** Each layer's share, by its id. @typedef {Record<number, number>} Shares */

/** More than are ever drawn at once, seen from as far as it goes: a row this long goes round and nobody sees one twice. */
export const ENDLESS = 72

/**
 * @template {import('./order.js').Named} T @param {T[]} albums @param {import('./order.js').Order} first
 * @param {boolean} [once] each is seen once: a row that is not long enough to go round has two ends
 * @param {(id: string, by: import('./order.js').Order) => number} [used] what each is worth in an order by use: it is asked as a row is put in order, and not again until the next
 */
export function createRows(albums, first, once = false, used = () => 0) {
  const n = albums.length
  const ends = once && n < ENDLESS
  const half = Math.floor(n / 2)
  let made = 0
  /** @returns {Layer<T>} */
  const layer = (/** @type {import('./order.js').Order} */ by) => {
    const row = ordered(albums, by, used)
    return { id: made++, by, row, at: new Map(row.map((a, i) => [a.id, i])), base: 0, shift: 0, share: 0, speed: 0 }
  }
  let layers = [{ ...layer(first), share: 1 }]
  /** The disc all are counted from: at the first layer's base. */
  let centre = layers[0].row[0]?.id ?? ''
  const now = () => layers[layers.length - 1]

  // The row goes round, so a disc is in it many times. Which one it is, is the same in every layer. With ends it is there once.
  const which = (/** @type {Layer<T>} */ l, /** @type {number} */ slot) => ({ album: l.row[albumAt(slot, n)], round: Math.floor((slot - l.base + half) / n) })
  const slotOf = (/** @type {Layer<T>} */ l, /** @type {{ album: T, round: number }} */ { album, round }) => ends ? Number(l.at.get(album.id)) :
    l.base + albumAt(Number(l.at.get(album.id)) - Number(l.at.get(centre)) + half, n) - half + round * n

  return {
    by: () => now().by,
    /** Whether putting them in their order again would move any: something was used since. */
    outdated: () => ordered(albums, now().by, used).some((a, i) => a !== now().row[i]),
    row: () => now().row,
    /** Whether it has two ends, and does not go round. */
    ends,
    /** The nearest place there is to one: the same, where it goes round. @param {number} slot @param {number} [give] how far past its ends */
    hold: (slot, give = 0) => (ends ? Math.max(0 - give, Math.min(Math.max(0, n - 1) + give, slot)) : slot),
    /** @param {number} slot */
    album: (slot) => now().row[albumAt(slot, n)],
    /** An album's place in the row, or -1. @param {string | null} id */
    placeOf: (id) => now().at.get(id ?? '') ?? -1,
    /**
     * Puts them in another order, with one disc staying where it is.
     * @param {import('./order.js').Order} by @param {number} slot that disc's
     * @returns {number} how much further its place is now: the scroll has to move as much
     */
    change(by, slot) {
      const old = now()
      if (layers.length === 1) {
        centre = old.row[albumAt(slot, n)].id
        old.base = slot
      }
      const next = layer(by)
      next.base = Number(next.at.get(centre))
      const moved = slotOf(next, which(old, slot)) - slot
      for (const l of layers) l.shift -= moved
      layers.push(next)
      return moved
    },
    /** @param {number} dt @returns {boolean} whether the shares are still changing */
    step(dt) {
      if (layers.length === 1) return false
      let far = 0
      for (const l of layers) {
        const goal = l === now() ? 1 : 0
        ;[l.share, l.speed] = pull(l.share, l.speed, goal, dt)
        far = Math.max(far, Math.abs(l.share - goal), Math.abs(l.speed))
      }
      if (far >= 0.0006) return true
      for (const l of layers) Object.assign(l, { share: l === now() ? 1 : 0, speed: 0 })
      return false
    },
    /** @returns {Shares} */
    shares: () => Object.fromEntries(layers.map((l) => [l.id, l.share])),
    newest: () => now().id,
    changing: () => layers.length > 1,
    /** They are all in their new place: the old ones are forgotten. */
    settle() {
      layers = [Object.assign(now(), { share: 1, speed: 0, shift: 0 })]
    },
    /**
     * The discs in reach in any of the rows, with their offset from the focus in each.
     * @param {number} scroll @param {number} before @param {number} after
     * @returns {{ album: T, slot: number, at: { layer: number, slot: number, o: number, share: number }[] }[]}
     */
    inReach(scroll, before, after) {
      /** @type {Map<string, { album: T, round: number }>} */
      const found = new Map()
      const add = (/** @type {Layer<T>} */ l, /** @type {number} */ from, /** @type {number} */ to) => {
        if (ends) [from, to] = [Math.max(0, from), Math.min(n - 1, to)]
        for (let slot = Math.ceil(from); slot <= to; slot++) {
          const w = ends ? { album: l.row[slot], round: 0 } : which(l, slot)
          found.set(`${w.album.id} ${w.round}`, w)
        }
      }
      for (const l of layers) add(l, scroll + l.shift - before, scroll + l.shift + after)
      return [...found.values()].map((w) => ({
        album: w.album,
        slot: slotOf(now(), w),
        at: layers.map((l) => ({ layer: l.id, slot: slotOf(l, w), o: slotOf(l, w) - scroll - l.shift, share: l.share }))
      }))
    }
  }
}
