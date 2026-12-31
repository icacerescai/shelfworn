// The shelf's rows, for whoever moves them: how many there are, where each thing stands in them, and what is seen. A row goes on
// where the one above ends, and all go along together, so a row down is a fixed way along the one line they are all on.
import { lineUp } from './shelf-line.js'
import { PACE, restFor } from './spring.js'
import { FOOT, PITCH, riseFor, roomFor, roomNow, setRoom } from './views/shelf.js'

/** How many rows can be asked for, and how many there are until somebody does. More would be too small to read, and too much to draw. */
export const SHELF_ROWS = /** @type {const} */ ([1, 2, 3])
/** What was written down of it. @param {string | null | undefined} text */
export const shelfRowsFrom = (text) => SHELF_ROWS.find((n) => String(n) === text) ?? 2

/** How thick a case is, and one of two discs. */
const CASE = { one: 1.26, two: 2.18 }
/** Now and then one leans on the one before it: how many of them do, and how far, in radians. */
const LEANS = { often: 0.05, least: 0.07, more: 0.06 }
/** The most that one throw takes it along, in cases. */
const THROW = 55

/** @typedef {import('./shelf-line.js').Thing} Thing */
/** @typedef {{ things: Thing[], sized: number, of: string, line: import('./shelf-line.js').Line }} Known */

/**
 * @template {{ id: string }} T
 * @param {{ row: () => T[], count: number, aspect: () => number, normal: () => number, sized: () => number, chance: (item: T) => number, takes: (item: T) => { thick: number, tall: number, strip: number } | null, double: (item: T) => boolean }} how
 *   `normal`: the size the shelf is seen at; `sized`: changes when what any of them takes does; `takes`: what a volume does, or null for a disc
 */
export function createShelfRows({ row, count, aspect, normal, sized, chance, takes, double }) {
  /** @type {WeakMap<T[], Known>} */
  const lines = new WeakMap()
  let rise = 1
  /** What the rows were laid out for: asked of the page once for each picture, and not for each thing. */
  let of = ''
  /** @param {T} item @returns {Thing} */
  function thingOf(item) {
    const { thick, tall, strip } = takes(item) ?? { thick: double(item) ? CASE.two : CASE.one, tall: 2 * FOOT, strip: 0 }
    const luck = chance(item)
    // The thin ones already lean, the other way.
    return { thick, tall, lean: !strip && luck < LEANS.often ? LEANS.least + (luck / LEANS.often) * LEANS.more : 0 }
  }
  /** One order's things, one beside the other. @param {T[]} items @returns {Known} */
  function knownOf(items) {
    const was = lines.get(items)
    of ||= look()
    if (was && was.of === of && was.sized === sized()) return was
    const things = was?.sized === sized() ? was.things : items.map(thingOf)
    const tall = things.reduce((most, t) => Math.max(most, t.tall), 0) || 2 * FOOT
    const { full } = lineUp(things)
    // Few things do not fill the rows that were asked for: there are as many rows as they do fill.
    let n = count
    let room = roomFor(n, tall, aspect(), normal(), rise * riseFor(tall))
    while (n > 1 && full <= (n - 1) * room.long) room = roomFor(--n, tall, aspect(), normal(), rise * riseFor(tall))
    const known = { things, of, sized: sized(), line: lineUp(things, n * room.long) }
    lines.set(items, known)
    if (items === row()) setRoom(room)
    return known
  }
  const look = () => `${count} ${rise} ${aspect()} ${normal()}`
  const now = () => (of = look(), knownOf(row()).line)
  /** The place so many centimetres from another. @param {number} slot @param {number} cm */
  const along = (slot, cm) => now().slotAt(now().at(slot) + cm)
  return {
    count: () => count,
    /** @param {number} n */
    ask: (n) => void (count = n),
    /** For the tools: the one in front rises so many times as much. @param {number} times */
    rises: (times) => void (rise = times),
    /** The room as it is now. */
    room: () => (now(), roomNow()),
    along,
    /** The same, by what a hand counts in: cases. @param {number} slot @param {number} cases */
    byHand: (slot, cases) => along(slot, cases * PITCH),
    /** A place so many rows down: what stands under it, or the nearest to that. @param {number} slot @param {number} by */
    down: (slot, by) => along(slot, by * (now(), roomNow()).long),
    /** How many rows there are from one place to another. @param {number} from @param {number} to */
    between: (from, to) => Math.round((now().at(to) - now().at(from)) / roomNow().long),
    /**
     * Where one stands, for the view. @param {T[]} items the order it is in @param {number} at its place among them @param {number} slot @param {number} o how far that is from the one in front
     * @param {(row: number) => number} keep it stays in that row while anything is on its way
     */
    stands(items, at, slot, o, keep) {
      const { line, things } = knownOf(items)
      const { long } = roomNow()
      const x = line.at(slot) - line.at(slot - o)
      const which = keep(Math.round(x / long))
      return { x: x - long * which, row: which, lean: line.lean(slot), thick: things[at].thick }
    },
    /** How many places before and after the one in front are in the rows that are seen. @param {number} scroll @param {number} side how many rows down the picture is @param {number} wider how many times more than at normal size is seen @returns {[number, number]} */
    reach(scroll, side, wider) {
      const line = now()
      const { rows, front, long } = roomNow()
      const more = Math.ceil(Math.max(0, wider * normal() - 1.01) * rows) // on a telephone normal is already less than 1
      const [from, to] = [Math.floor(side) - front - more, Math.ceil(side) + rows - 1 - front + more]
      const at = line.at(scroll)
      return [scroll - line.slotAt(at + (from - 0.5) * long), line.slotAt(at + (to + 0.5) * long) - scroll]
    },
    /** Where it comes to rest when a hand lets go of it: at one of them, and at least one on. @param {number} from @param {number} speed cases a second */
    thrown(from, speed) {
      const to = Math.round(along(from, Math.max(-THROW, Math.min(THROW, speed / PACE.glide)) * PITCH))
      const least = restFor(from, speed)
      return speed > 0 ? Math.max(to, Math.min(least, Math.floor(from) + 1)) : Math.min(to, Math.max(least, Math.ceil(from) - 1))
    }
  }
}
