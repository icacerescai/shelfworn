// A case with two discs: which tracks are on which. Tracks come in the disc's order, CD 1 first.
// Pure, so node --test can check it.

/** @typedef {{ id: string, disc?: number }} Tracked */

/**
 * The discs of a track list, in order: the number each has, the first of its tracks and how many there are.
 * @param {Tracked[]} tracks @returns {{ number: number, from: number, count: number }[]}
 */
export function discsOf(tracks) {
  /** @type {{ number: number, from: number, count: number }[]} */
  const found = []
  tracks.forEach(({ disc = 1 }, i) => {
    const last = found.at(-1)
    if (last?.number === disc) last.count++
    else found.push({ number: disc, from: i, count: 1 })
  })
  return found
}

/** The place, from 0, of the disc a track is on, or -1 when there is no such track. @param {Tracked[]} tracks @param {string | null} id */
export function discOfTrack(tracks, id) {
  const at = tracks.findIndex((t) => t.id === id)
  return at < 0 ? -1 : discsOf(tracks).findIndex((d) => at >= d.from && at < d.from + d.count)
}

/** The first track of a disc, from 0: what a click on the disc plays. @param {Tracked[]} tracks @param {number} disc */
export const firstOfDisc = (tracks, disc) => tracks[discsOf(tracks)[disc]?.from ?? 0]

/** A track's number on its own disc, from 1. @param {Tracked[]} tracks @param {number} at */
export function numberOnDisc(tracks, at) {
  const disc = discsOf(tracks).find((d) => at >= d.from && at < d.from + d.count)
  return disc ? at - disc.from + 1 : at + 1
}
