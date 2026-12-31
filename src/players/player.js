// What the page needs from whatever makes the sound. Two do it: the page itself, and AIMP.
import { aimpPlayer } from './aimp.js'
import { directPlayer } from './direct.js'

/**
 * @typedef {{ playing: boolean, albumId: string | null, trackId: string | null }} Now the truth, not the wish: `playing` is sound coming out
 * @typedef {{ changed: (now: Now) => void, waits?: () => void, heard?: (level: number) => void, trouble: (what: string, about?: string, codec?: string) => void }} Listener
 *   `waits`: what `coming` says is another; `heard`: the volume was changed elsewhere; `trouble`: a key of words.js, the track it is about, and its format
 * @typedef {{
 *   play: (albumId: string, trackId?: string, order?: Order, at?: number) => Promise<void>,
 *   songs?: (albumId: string) => Promise<import('./direct.js').Song[] | null>,
 *   line?: () => Line | null,
 *   cancelFill?: () => void,
 *   queueAll?: (on: boolean) => void,
 *   follow?: (songs: import('./direct.js').Song[], index: number) => void,
 *   pause: () => Promise<void>,
 *   resume: () => Promise<void>,
 *   skip: (by: 1 | -1) => Promise<void>,
 *   volume: (level: number) => void,
 *   even?: (on: boolean) => void,
 *   position: () => { at: number, of: number, rate?: number, scratching?: boolean, tapeAt?: number, session?: number } | null,
 *   ready?: (on: boolean) => void,
 *   grab?: () => boolean,
 *   turn?: (deltaSeconds: number, atMilliseconds: number) => void,
 *   release?: (still?: boolean, rate?: number) => void,
 *   seek: (at: number) => Promise<void>,
 *   loudness?: () => number | null,
 *   ownsVolume?: boolean,
 *   coming?: () => { albumId: string, held: boolean } | null,
 *   ear?: (n: number) => ReturnType<typeof import('./ear.js').createEar> | null,
 * }} Player `play` goes through the album in order, from the track named to the end; with `order`, along the line it makes of
 *   the album's songs that can sound, and `asked`, the one named; `at` is the second of the named song to begin at, where the player can. `songs`, `line` and `follow` are what shuffling needs, and
 *   not every player has them: `line` is what is being gone along, and `follow` changes it around the song that sounds, which goes on;
 *   `level` goes from 0 to 1 as the ear hears it; `even`: whether songs are made as loud as each other by what their files
 *   say, on unless it is told otherwise, and not there where whoever makes the sound does that itself; `position` and `seek` are seconds of the track that sounds;
 *   `ready`: the disc that plays can be reached by a hand, or no longer; `grab`, `turn` and `release` are that hand, and `still` lets it go without throwing it, and `rate` is how fast the hand went, see docs/scratch.md;
 *   in a position, `tapeAt` is seconds that go on from song to song, for the disc's picture, and `session` is another after a jump: then the hand has lost the disc;
 *   `loudness` is the decibels of what comes out now, above 2 kHz; `ear` listens to it, in `n` bands, where the sound passes through the page;
 *   `ownsVolume`: it has a volume before the page says one, and tells it with `heard`;
 *   `coming`: the disc whose sound is on its way, where that takes a while; `held`: a `pause` meanwhile holds it back, and `resume` lets it sound
 */

/** @typedef {{ songs: import('./direct.js').Song[], index: number }} Line */
/** @typedef {(songs: import('./direct.js').Song[], asked: import('./direct.js').Song | null) => Line | Promise<Line>} Order */
/** @typedef {{ far?: boolean }} Where `far`: the music comes over a telephone's connection, which comes and goes */
/** @type {Record<string, (listener: Listener, where: Where) => Player>} */
const KINDS = { direct: directPlayer, aimp: aimpPlayer }

/** @param {string} kind @param {Listener} listener @param {Where} [where] */
export const createPlayer = (kind, listener, where = {}) => (KINDS[kind] ?? directPlayer)(listener, where)
