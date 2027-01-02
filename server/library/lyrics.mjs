// The words of a song, as its file or the .lrc beside it bring them. They come from strangers' files, so what comes
// out of here is plain lines of text, few and short enough, whatever went in. Pure: node --test checks it.
import { latinOr } from './written.mjs'

/** Everything a file can bring, at most: more is nobody's song. */
export const MOST = { bytes: 1 << 20, lines: 2000, letters: 400 }
/** Times written beside the same line, at most. */
const STAMPS = 64

/** The words of a song. `times`: the second each line begins at, in order, or null when they are not known. @typedef {{ lines: string[], times: number[] | null }} Lyrics */
/** What a file says: text, which can have its times written in it, or lines already apart from them. @typedef {{ text: string } | { at: [number, string][] }} Said */

/**
 * One line without what is not letters: what controls a terminal, what turns the direction of the text round, and the
 * times of each word, which are not used.
 * @param {string} s
 */
const clean = (s) => s.slice(0, MOST.letters * 4).replace(/<\d{1,3}:\d{1,2}(?:[.:]\d{1,3})?>/g, '').replace(/[\p{Cc}\u200e\u200f\u2028-\u202e\u2066-\u2069\ufeff\ufffd]+/gu, ' ').replace(/ {2,}/g, ' ').trim().slice(0, MOST.letters)
/** @param {string} text */
const linesOf = (text) => text.slice(0, MOST.bytes).split(/\r\n|\r|\n/, MOST.lines * 2)

/** Without empty lines at the ends, nor two together. @param {string[]} lines @returns {Lyrics | null} */
function untimed(lines) {
  const kept = lines.map(clean).filter((line, i, all) => line || all[i - 1])
  while (kept.length && !kept[kept.length - 1]) kept.pop()
  return kept.length ? { lines: kept.slice(0, MOST.lines), times: null } : null
}
/** In order. An empty one is a rest: nothing is sung. @param {[number, string][]} at @returns {Lyrics | null} */
function timed(at) {
  const all = at.filter(([time]) => Number.isFinite(time)).map(([time, line]) => /** @type {[number, string]} */ ([Math.max(0, time), clean(line)]))
  all.sort((a, b) => a[0] - b[0])
  const kept = all.filter(([, line], i) => line || all[i - 1]?.[1]).slice(0, MOST.lines)
  while (kept.length && !kept[kept.length - 1][1]) kept.pop()
  return kept.length ? { lines: kept.map(([, line]) => line), times: kept.map(([time]) => Math.round(time * 1000) / 1000) } : null
}

const STAMP = /^\s*\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]/
/** Text with its times, if it has any: "[01:02.30] a line". @param {string} text @returns {Lyrics | null} */
export function lyricsIn(text) {
  /** @type {[number, string][]} */
  const at = []
  /** @type {string[]} */
  const others = []
  let late = 0
  for (const line of linesOf(text)) {
    let rest = line
    const times = []
    for (let m; times.length < STAMPS && (m = STAMP.exec(rest)); rest = rest.slice(m[0].length)) times.push(Number(m[1]) * 60 + Number(m[2]) + Number(`0.${m[3] ?? 0}`))
    for (const time of times) at.push([time, rest])
    if (times.length) continue
    const about = /^\s*\[([a-z#]{1,10}):([^\]]{0,400})\]\s*$/i.exec(line) // who made it, for how long: not words
    if (!about) others.push(line)
    else if (about[1].toLowerCase() === 'offset') late = (Number(about[2]) || 0) / 1000
  }
  // A positive offset brings the words earlier.
  return at.length ? timed(at.map(([time, line]) => [time - late, line])) : untimed(others)
}

/** The best of what there is: with times before without, and the first before the rest. @param {Said[]} said @returns {Lyrics | null} */
export function bestOf(said) {
  const all = said.map((one) => ('text' in one ? lyricsIn(one.text) : timed(one.at))).filter((one) => one !== null)
  return all.find((one) => one.times) ?? all[0] ?? null
}

// --- As MP3 files carry them ----------------------------------------------------------------------------

/** Where a text of an ID3 frame ends, and the next thing starts. @param {Buffer} b @param {number} from @param {boolean} wide two bytes a letter */
function ends(b, from, wide) {
  if (!wide) {
    const end = b.indexOf(0, from)
    return end < 0 ? [b.length, b.length] : [end, end + 1]
  }
  for (let i = from; i + 1 < b.length; i += 2) if (!b[i] && !b[i + 1]) return [i, i + 2]
  return [b.length, b.length]
}
/** @param {Buffer} b @param {number} how the frame's own number for how its text is written */
function decoded(b, how) {
  if (how === 0) return latinOr(b)
  if (how === 3) return b.toString('utf8')
  const marked = b.length > 1 && ((b[0] === 0xfe && b[1] === 0xff) || (b[0] === 0xff && b[1] === 0xfe))
  const big = marked ? b[0] === 0xfe : how === 2
  const raw = Buffer.from(b.subarray(marked ? 2 : 0, marked || b.length % 2 === 0 ? b.length - (b.length % 2) : b.length - 1))
  return (big ? raw.swap16() : raw).toString('utf16le')
}
/** Words with no times: how they are written, in which language, what they are, and they. @param {Buffer} b @returns {Said | null} */
export function usltOf(b) {
  if (b.length < 5 || b[0] > 3) return null
  const [, from] = ends(b, 4, b[0] === 1 || b[0] === 2)
  return { text: decoded(b.subarray(from), b[0]).replace(/\0+$/, '') }
}
/**
 * Words with their times: each is a text and when. Some give whole lines, and some a syllable at a time, with a new
 * line before the first of each.
 * @param {Buffer} b @param {number} frame seconds of one MPEG frame, which some count in
 * @returns {Said | null}
 */
export function syltOf(b, frame) {
  if (b.length < 7 || b[0] > 3 || (b[4] !== 1 && b[4] !== 2) || b[5] > 2) return null // chords and pictures are told the same way
  const wide = b[0] === 1 || b[0] === 2
  /** @type {[number, string][]} */
  const parts = []
  for (let [, p] = ends(b, 6, wide); p < b.length && parts.length < MOST.lines * 8; ) {
    const [end, next] = ends(b, p, wide)
    if (next + 4 > b.length) break
    parts.push([b.readUInt32BE(next) * (b[4] === 2 ? 0.001 : frame), decoded(b.subarray(p, end), b[0])])
    p = next + 4
  }
  if (!parts.slice(1).some(([, text]) => /[\r\n]/.test(text))) return parts.length ? { at: parts } : null
  /** @type {[number, string][]} */
  const at = []
  for (const [time, text] of parts) {
    const [first, ...more] = text.split(/\r\n|\r|\n/, STAMPS)
    if (at.length) at[at.length - 1][1] += first
    else at.push([time, first])
    for (const line of more) at.push([time, line])
  }
  return { at }
}
