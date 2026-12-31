// What chance decides: the order of the songs when they are shuffled, and what is taken off the shelf
// without looking. Pure: node --test can check it.

/** @typedef {'off' | 'disc' | 'all'} Mode the songs of the disc in the player, or of the whole collection */
/** @type {Mode[]} */
export const MODES = ['off', 'disc', 'all']
/** @param {string | null | undefined} kept @returns {Mode} */
export const modeFrom = (kept) => MODES.find((m) => m === kept) ?? 'off'

/** @typedef {'off' | 'disc' | 'song'} Repeat what comes round again when it ends: nothing, the disc in the player, or the song */
/** @type {Repeat[]} */
export const REPEATS = ['off', 'disc', 'song']
/** @param {string | null | undefined} kept @returns {Repeat} */
export const repeatFrom = (kept) => REPEATS.find((r) => r === kept) ?? 'off'

/** @template T @param {T[]} items @param {() => number} [random] @returns {T[]} the same, in another order */
export function shuffled(items, random = Math.random) {
  const out = [...items]
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1))
    ;[out[i], out[j]] = [out[j], out[i]]
  }
  return out
}

/**
 * The line a player goes along: what was heard, in the order it was, then the next one, then what this
 * round has not had yet. Back and forth along it is what really played, and the order to come.
 * @template {{ id: string }} S
 * @param {S[]} pool what is shuffled
 * @param {S[]} heard what played, the last one last
 * @param {S} next the one that sounds, or is about to
 * @param {Set<string>} done the ids this round has had
 * @param {() => number} [random]
 * @returns {{ songs: S[], index: number }} `index`: where `next` is
 */
export function lineUp(pool, heard, next, done, random) {
  const past = heard.filter((song, i) => song.id !== next.id || i < heard.length - 1)
  const rest = shuffled(pool.filter((song) => song.id !== next.id && !done.has(song.id)), random)
  return { songs: [...past, next, ...rest], index: past.length }
}

/**
 * The first of a disc that was asked for and no track: one this round has not had. When it has had them
 * all, a new round begins with them.
 * @template {{ id: string }} S @param {S[]} songs @param {Set<string>} done @param {() => number} [random] @returns {S | undefined}
 */
export function firstOf(songs, done, random = Math.random) {
  if (songs.length && songs.every((song) => done.has(song.id))) for (const song of songs) done.delete(song.id)
  const left = songs.filter((song) => !done.has(song.id))
  return left[Math.floor(random() * left.length)]
}

/**
 * A bag to take from without looking: nothing comes out twice until everything has.
 * @param {() => number} [random]
 */
export function createBag(random = Math.random) {
  /** @type {Set<string>} */
  const out = new Set()
  return {
    /**
     * @param {string[]} ids what there is now
     * @param {string | null} [not] the one that is out already: it comes only when there is no other
     * @returns {string | null}
     */
    draw(ids, not = null) {
      let left = ids.filter((id) => !out.has(id) && id !== not)
      if (!left.length) {
        out.clear()
        left = ids.filter((id) => id !== not)
      }
      const id = left[Math.floor(random() * left.length)] ?? ids[0] ?? null
      if (id !== null) out.add(id)
      return id
    }
  }
}

/** The most places the shelf is run along, and the fewest, for it to be seen that it goes somewhere. */
const [FAR, NEAR] = [16, 6]

/**
 * How the shelf is run along to a place, as a hand along the spines that stops at one: where it starts
 * from, and each place it goes by with the seconds it stays there, slower as it comes.
 * @param {number} from where the shelf is @param {number} to the place to stop at
 * @param {number} around how many places until the same disc comes again
 * @returns {{ start: number, stops: { slot: number, stays: number }[] }}
 */
export function runTo(from, to, around) {
  // Where it goes round, there is always room to run: the same disc comes again further on.
  while (Math.abs(to - from) < NEAR) to += to >= from ? around : -around
  const way = to < from ? -1 : 1
  const far = Math.min(FAR, Math.abs(to - from))
  const start = to - way * far
  const stops = Array.from({ length: far }, (_, i) => ({ slot: start + way * (i + 1), stays: 0.05 + 0.2 * ((i + 1) / far) ** 4 }))
  return { start, stops }
}
