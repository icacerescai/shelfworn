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

/**
 * @template {import('./order.js').Named} T @param {T[]} albums @param {import('./order.js').Order} first
 * @param {(id: string, by: import('./order.js').Order) => number} [used] what each is worth in an order by use: it is asked as a row is put in order, and not again until the next
 */
export function createRows(albums, first, used = () => 0) {
  const n = albums.length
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

  // The row goes round, so a disc is in it many times. Which one it is, is the same in every layer.
  const which = (/** @type {Layer<T>} */ l, /** @type {number} */ slot) => ({ album: l.row[albumAt(slot, n)], round: Math.floor((slot - l.base + half) / n) })
  const slotOf = (/** @type {Layer<T>} */ l, /** @type {{ album: T, round: number }} */ { album, round }) =>
    l.base + albumAt(Number(l.at.get(album.id)) - Number(l.at.get(centre)) + half, n) - half + round * n

  return {
    by: () => now().by,
    /** Whether putting them in their order again would move any: something was used since. */
    outdated: () => ordered(albums, now().by, used).some((a, i) => a !== now().row[i]),
    row: () => now().row,
    /** The row of one of the layers. @param {number} id */
    rowOf: (id) => (layers.find((l) => l.id === id) ?? now()).row,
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
        for (let slot = Math.ceil(from); slot <= to; slot++) {
          const w = which(l, slot)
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
