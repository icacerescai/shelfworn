// What was used last, to go on with it the next time: one record, kept on this device, of a disc with its song and second, or of
// a comic or a book, whose page is kept by its reader. Each writes over the other. Music that goes on behind what is read does
// not: it counts again when a song begins with nothing open to read. Pure, so node --test can check it.

/** @typedef {{ album: string, track: string, at: number, when: number }} LeftDisc `at`, seconds into the song; `when`, the moment it was written */
/** @typedef {{ volume: string, when: number }} LeftVolume */
/** @typedef {LeftDisc | LeftVolume} Left what is kept */
/**
 * @typedef {{ album: string, track: string, at: number, of: number, playing: boolean, first: boolean, behind?: boolean }} Place what is loaded now: `of`, how long
 * the song is, 0 if that is not known; `first`: it is the song the disc began with; `behind`: a comic or a book is open over it
 */

/** Seconds of the song a disc begins with that are only putting it on. */
export const PUTTING_ON = 10
/** Seconds: a song that was this near its end, and then nothing is loaded, ran out. */
const ENDING = 3
/** Milliseconds between writings while nothing but the time changes. */
const EVERY = 5000

/** @param {{ read: () => string | null, write: (record: string | null) => void, now?: () => number }} how `write`: null takes the record away */
export function createResume({ read, write, now = Date.now }) {
  /** What was loaded the last time it was told. @type {Place | null} */
  let last = null
  let written = -Infinity
  /** After forgetting: what is still loaded was forgotten too, until it sounds. */
  let quiet = false

  /** @returns {Left | null} what is kept, if it can be read */
  function left() {
    try {
      const { album, track, at, volume, when } = JSON.parse(read() ?? 'null') ?? {}
      if (typeof volume === 'string' && Number.isFinite(when)) return { volume, when }
      return typeof album === 'string' && typeof track === 'string' && at >= 0 && Number.isFinite(at) && Number.isFinite(when) ? { album, track, at, when } : null
    } catch {
      return null
    }
  }

  /** What was used last is a comic or a book, whatever sounds. */
  let reading = 'volume' in (left() ?? {})

  function keep(/** @type {Place} */ { album, track, at, first }) {
    if (first && at < PUTTING_ON) return
    written = now()
    write(JSON.stringify({ album, track, at, when: written }))
  }

  return {
    left,
    /**
     * Told at each change, and now and then while it sounds.
     * @param {Place | null} place null: nothing is loaded @param {boolean} [atOnce] the page is hidden or closed, and there may be no later
     */
    hear(place, atOnce = false) {
      const before = last
      last = place
      if (place?.playing) quiet = false
      if (place?.playing && !place.behind && (!before?.playing || before.track !== place.track)) reading = false
      if (quiet || reading) return
      if (!place) {
        // A stop in the middle of a song keeps it: the end of Android's service is one.
        if (before && before.of > 0 && before.of - before.at <= ENDING) write(null)
        else if (before) keep(before)
        return
      }
      // At the end of its line Android stays quiet at the end of the last song, which is still loaded.
      if (!place.playing && place.of > 0 && place.of - place.at < 1) return write(null)
      if (atOnce || before?.track !== place.track || before.playing !== place.playing || now() - written >= EVERY) keep(place)
    },
    /** A page of a comic or a book was left in front. @param {string} volume */
    read(volume) {
      reading = true
      write(JSON.stringify({ volume, when: now() }))
    },
    /** @param {number} [until] only what was written up to this moment @returns {number} how many records went */
    forget(until = Infinity) {
      quiet = true
      const kept = left()
      if (!kept || kept.when > until) return 0
      reading = false
      write(null)
      return 1
    }
  }
}

/**
 * The volume to go on with: the one read last, or the first after it in its series that was not read to its end.
 * @template {{ volume: { id: string, pages: number } }} V @param {V[]} series in its order @param {string} id the one read last
 * @param {(id: string) => Promise<unknown>} placeOf the page each was left at, from 0 @returns {Promise<{ item: V, at: number } | null>}
 */
export async function volumeToGoOn(series, id, placeOf) {
  const from = series.findIndex(({ volume }) => volume.id === id)
  for (const item of from < 0 ? [] : series.slice(from)) {
    const at = Number(await placeOf(item.volume.id) ?? -1)
    if (at < item.volume.pages - 1) return { item, at: Math.max(0, at) }
  }
  return null
}
