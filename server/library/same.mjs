// The same disc in two formats is one disc: somebody who keeps a FLAC and an Apple Lossless of it
// has one on the shelf. Of each track the best copy is the one that plays. Pure: node --test checks it.
import { written } from './model.mjs'

/** @typedef {import('./model.mjs').Track} Track */
/** @typedef {import('./model.mjs').Disc} Disc */
/** A track with its place on the disc. @typedef {{ disc: number, number: number | null, track: Track }} Placed */

/** What the app can play. */
export const PLAYS = new Set(['FLAC', 'ALAC', 'MP3', 'AAC', 'Vorbis', 'Opus', 'WAV', 'AIFF'])
const LOSSLESS = ['FLAC', 'ALAC', 'WAV', 'AIFF', 'WavPack', 'APE', 'TAK', 'TTA', 'DSD']

/** How good a copy is, the first number first. @param {Track} t */
const worth = ({ codec, file }) => {
  const whole = LOSSLESS.indexOf(codec)
  return [file.cloud ? 0 : 1, file.tags?.broken ? 0 : 1, PLAYS.has(codec) ? 1 : 0, whole < 0 ? 0 : 1, (file.tags?.bits ?? 16) * (file.tags?.sampleRate ?? 44100), -whole]
}
/** @param {Track} a @param {Track} b */
const better = (a, b) => {
  const [x, y] = [worth(a), worth(b)]
  const i = x.findIndex((v, k) => v !== y[k])
  return i >= 0 && x[i] > y[i]
}

/** Two copies of one track: the same length, as near as two formats tell it, and the same name or place. @param {Placed} a @param {Placed} b */
function alike(a, b) {
  const [s, t] = [a.track.seconds, b.track.seconds]
  if (a.track.codec === b.track.codec || a.disc !== b.disc || (s && t && Math.abs(s - t) > 2.5)) return false
  const named = written(a.track.title) === written(b.track.title)
  const placed = a.number !== null && a.number === b.number
  // With no length to go by, as in a damaged file, the name and the place both have to say it.
  return s && t ? named || placed : named && placed
}

/** The same tracks twice in one folder, once each. @template {Placed} T @param {T[]} list in the disc's order @returns {T[]} */
export function onceEach(list) {
  if (new Set(list.map((t) => t.track.codec)).size < 2) return list
  /** @type {T[]} */
  const out = []
  for (const one of list) {
    const i = out.findIndex((other) => alike(other, one))
    if (i < 0) out.push(one)
    else if (better(one.track, out[i].track)) out[i] = { ...one, number: out[i].number ?? one.number }
  }
  return out
}

/**
 * The discs that are another's copy in other formats, joined with it. All of the smaller one's tracks
 * have to be in the larger: two editions with something each of their own are two discs.
 * @template {{ disc: Disc, list: Placed[] }} T @param {T[]} discs @returns {T[]}
 */
export function joined(discs) {
  /** @type {Map<string, T[]>} */
  const out = new Map()
  for (const one of discs) {
    const key = `${written(one.disc.artist)}|${written(one.disc.title)}`
    const others = out.get(key) ?? []
    const i = one.disc.title ? others.findIndex((other) => same(other, one)) : -1
    if (i < 0) out.set(key, [...others, one])
    else others[i] = join(others[i], one)
  }
  return [...out.values()].flat()
}

/** Which of `a`'s tracks each of `b`'s is, or null when one is none of them. @param {Placed[]} a @param {Placed[]} b */
function matches(a, b) {
  const left = new Set(a.keys())
  const found = b.map((t) => {
    const i = [...left].find((k) => alike(a[k], t)) ?? -1
    left.delete(i)
    return i
  })
  return found.includes(-1) ? null : found
}
/** @param {{ list: Placed[] }} a @param {{ list: Placed[] }} b */
const same = (a, b) => Boolean(a.list.length >= b.list.length ? matches(a.list, b.list) : matches(b.list, a.list))

/** @template {{ disc: Disc, list: Placed[] }} T @param {T} one @param {T} other @returns {T} */
function join(one, other) {
  const [large, less] = one.list.length >= other.list.length ? [one, other] : [other, one]
  const of = /** @type {number[]} */ (matches(large.list, less.list))
  const tracks = [...large.disc.tracks]
  const list = [...large.list]
  less.list.forEach((t, i) => {
    const k = of[i]
    if (!better(t.track, list[k].track)) return
    list[k] = { ...t, disc: list[k].disc, number: list[k].number }
    tracks[k] = { ...less.disc.tracks[i], title: tracks[k].title, number: tracks[k].number, named: tracks[k].named, taggedTitle: tracks[k].taggedTitle || (less.disc.tracks[i].taggedTitle && less.disc.tracks[i].title === tracks[k].title) }
  })
  const tagged = { artist: Boolean(large.disc.tagged?.artist || (less.disc.tagged?.artist && less.disc.artist === large.disc.artist)), title: Boolean(large.disc.tagged?.title || (less.disc.tagged?.title && less.disc.title === large.disc.title)) }
  const discPictures = [0, 1].map((i) => large.disc.discPictures?.[i] ?? less.disc.discPictures?.[i] ?? null)
  return { ...large, list, disc: { ...large.disc, year: large.disc.year ?? less.disc.year, cover: large.disc.cover ?? less.disc.cover, discPictures, dirs: [...new Set([...large.disc.dirs ?? [], ...less.disc.dirs ?? []])], tagged, tracks } }
}
