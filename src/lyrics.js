// The words of the song that sounds: what its file brings, and which line is being sung. Pure: node --test checks it.

/** @typedef {import('../server/library/lyrics.mjs').Lyrics} Lyrics */

/** Seconds a line is lit before it is sung: the eye needs them. */
const EARLY = 0.2

/** The seekable moment for a line, or null for untimed words. @param {Lyrics | null} lyrics @param {number} index */
export const lineTime = (lyrics, index) => Number.isInteger(index) && index >= 0 && Number.isFinite(lyrics?.times?.[index]) ? /** @type {number} */ (lyrics?.times?.[index]) : null

/** The line of a moment, or -1 before the first. @param {number[]} times from first to last @param {number} at seconds */
export function lineAt(times, at) {
  let [from, to] = [0, times.length]
  while (from < to) {
    const middle = (from + to) >> 1
    if (times[middle] <= at) from = middle + 1
    else to = middle
  }
  return from - 1
}

/** @param {{ ask: (track: string) => Promise<Lyrics | null>, at: () => number | null, came: () => void }} page `at`: seconds of the song; `came`: there are other words, or none */
export function createLyrics({ ask, at, came }) {
  /** @type {string | null} */
  let song = null
  /** @type {Lyrics | null} */
  let found = null
  let asking = false
  return {
    /** Whether it is still to be known if it has any. */
    asking: () => asking,
    /** The words of the song that sounds, if it has any. */
    now: () => found,
    /** The line that is sung, or will be in so many seconds. -1 before the first, and where nobody knows. @param {number} [ahead] */
    line: (ahead = 0) => (found?.times ? lineAt(found.times, (at() ?? 0) + EARLY + ahead) : -1),
    /** Words may have come for the song that sounds, which had none. */
    again() {
      const track = song
      if (!track || found || asking) return
      song = null
      void this.follow(track)
    },
    /** Another song sounds, or the same. @param {string | null} track */
    async follow(track) {
      if (track === song) return
      song = track
      const had = found
      found = null
      asking = track !== null
      if (had) came()
      const words = track ? await ask(track).catch(() => null) : null
      if (track !== song) return
      ;[found, asking] = [words, false]
      if (words || had) came()
    }
  }
}
