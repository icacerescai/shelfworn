// Even volume between songs, from what each file already says of itself (ReplayGain): nothing is measured here, and a
// song that says nothing is left as it is. Pure: node --test checks it.

/** @typedef {import('../../server/library/tags.mjs').Gain} Gain */

/**
 * What a song's samples are multiplied by. Of one disc, its album's gain, so that its quiet and loud songs stay so;
 * among other discs, its own. Never past its highest sample, and never louder when that one is not known.
 * @param {Gain | undefined} gain @param {boolean} oneDisc
 */
export function factorOf(gain, oneDisc) {
  if (!gain) return 1
  const album = gain.album !== undefined && (oneDisc || gain.track === undefined)
  const db = album ? gain.album : gain.track
  if (db === undefined) return 1
  const peak = album ? gain.albumPeak : gain.trackPeak
  return Math.min(10 ** (db / 20), peak ? 1 / peak : 1)
}

/**
 * The factor of each song of a line. What counts is from `from` on, where the music is: a line also keeps what was
 * heard before, which may be of other discs.
 * @param {{ albumId?: string, gain?: Gain }[]} songs @param {number} from @returns {(song: { gain?: Gain }) => number}
 */
export function levelsOf(songs, from) {
  const oneDisc = songs.slice(from).every((song) => song.albumId === songs[from].albumId)
  return (song) => factorOf(song.gain, oneDisc)
}

/** @param {Float32Array[]} planes @param {number} [level] */
export function scale(planes, level = 1) {
  if (level !== 1) for (const plane of planes) for (let i = 0; i < plane.length; i++) plane[i] *= level
}
