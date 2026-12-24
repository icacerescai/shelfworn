// Which published disc one of the collection is, so what its files do not say can be filled in. It is
// asked to MusicBrainz by artist and title, and believed only when the lengths of the tracks agree,
// or when there is a single disc of that artist with that title. In doubt, it is none.
import { keyOf, VARIOUS, written } from './model.mjs'
import { clip } from './tags.mjs'

/** @typedef {import('./model.mjs').Disc} Disc */
/**
 * What was found. `tracks`: by the track's id, its name and its place on the disc, only when the lengths agree;
 * `art`: where its cover may be, the likeliest first.
 * @typedef {{ release: string | null, group: string, artist: string, title: string, year: number | null, tracks: Record<string, { title: string, place: number }>, art: string[] }} Found
 */
/** @typedef {(path: string) => Promise<any>} Ask to MusicBrainz, one at a time and without hurry */
/** @typedef {{ title: string, seconds: number }} Song */

const ART = 'https://coverartarchive.org'
const TOLERANCE = 5 // seconds a track's length can be off: another pressing has other silences
const AVERAGE = 2.5
const LOOKED = 4 // editions whose tracks are looked at before giving up
const SEARCHED = 10 // when only its title is known

/** Words that tell an edition, not a disc. */
const EDITION = /\s*[([][^()[\]]*\b(?:remaster(?:ed|izado)?|deluxe|expanded|anniversary|aniversario|edition|edici[oó]n|version|bonus|reissue|mono|stereo|disc|cd|explicit|\d{2}[-/ ]?\d{2,3})\b[^()[\]]*[)\]]\s*$/i
const DASHED = /\s+[-–—:]\s+(?:\d{4}\s+)?(?:(?:digital(?:ly)?\s+)?remaster(?:ed|izado)?|deluxe|expanded|anniversary)\b.*$/i
/** @param {string} title */
export function plain(title) {
  let name = title.replace(DASHED, '')
  while (EDITION.test(name) && name.replace(EDITION, '')) name = name.replace(EDITION, '')
  return name
}
/** A name without what people write in many ways. @param {string} s */
const loosely = (s) => written(s.replace(/&/g, ' and ')).replace(/^(the|los|las|el|la) /, '').replace(/ /g, '')
const sameTitle = (/** @type {string} */ a, /** @type {string} */ b) => loosely(plain(a)) === loosely(plain(b))
/** @param {{ name: string, joinphrase?: string, artist?: { name: string } }[]} credit */
const credited = (credit) => credit?.map((c) => c.name + (c.joinphrase ?? '')).join('') ?? ''
/** @param {string} name @param {any[]} credit */
const sameArtist = (name, credit) => [credited(credit), ...(credit ?? []).flatMap((c) => [c.name, c.artist?.name ?? ''])].some((other) => other && loosely(other) === loosely(name))

/** For a search: between quotes, nothing in a name is an order. @param {string} s */
const quoted = (s) => `"${s.replace(/["\\]/g, ' ').trim()}"`
/** @param {'release' | 'release-group'} what @param {string[]} terms */
const search = (what, terms) => `${what}/?query=${encodeURIComponent(terms.join(' AND '))}&limit=${what === 'release' ? 50 : 25}`

/** Each side or disc of an edition, and all of them as one. @param {any} release @returns {Song[][]} */
function listsOf(release) {
  /** @type {Song[][]} */
  const media = (release.media ?? []).filter((/** @type {any} */ m) => !/dvd|blu-?ray|vhs|video/i.test(m.format ?? ''))
    .map((/** @type {any} */ m) => [...(m.pregap ? [m.pregap] : []), ...(m.tracks ?? [])].map((/** @type {any} */ t) => ({
      title: credited(release['artist-credit']) === VARIOUS ? `${credited(t['artist-credit'])} – ${t.title}` : t.title, seconds: (t.length ?? t.recording?.length ?? 0) / 1000
    })))
  return media.length > 1 ? [media.flat(), ...media] : media
}

/** Whether these lengths are those. @param {number[]} ours @param {number[]} theirs @param {number} few how many there have to be, at least */
function agree(ours, theirs, few) {
  if (ours.length < few || ours.some((s) => !s) || theirs.some((s) => !s)) return false
  const off = ours.map((s, i) => Math.abs(s - theirs[i]))
  return Math.max(...off) <= TOLERANCE && off.reduce((a, b) => a + b, 0) / off.length <= AVERAGE
}

/**
 * Which song of the list each track is, or null when that is not sure.
 * @param {Disc['tracks']} tracks @param {Song[]} list @param {number} few @returns {number[] | null}
 */
export function placesIn(tracks, list, few) {
  const ours = tracks.map((t) => t.seconds)
  const theirs = (/** @type {number[]} */ places) => places.map((i) => list[i].seconds)
  if (tracks.length > list.length) return null
  const inOrder = tracks.map((_, i) => i)
  if (tracks.length === list.length && agree(ours, theirs(inOrder), few)) return inOrder
  // Some are missing, but each says which one it is.
  const byNumber = tracks.map((t) => (t.number ?? 0) - 1)
  const each = new Set(byNumber).size === tracks.length && byNumber.every((i) => i >= 0 && i < list.length)
  if (each && agree(ours, theirs(byNumber), Math.max(few, 3))) return byNumber
  // They do not say it, or say it wrong: by name, or by a length that no other has.
  const found = tracks.map((t) => {
    const named = list.flatMap((song, i) => (t.named && sameTitle(song.title, t.title) ? [i] : []))
    if (named.length === 1) return named[0]
    const long = list.flatMap((song, i) => (Math.abs(song.seconds - t.seconds) <= AVERAGE ? [i] : []))
    return long.length === 1 ? long[0] : -1
  })
  return !found.includes(-1) && new Set(found).size === found.length && agree(ours, theirs(found), Math.max(few, 3)) ? found : null
}

/** Names that came only from folder names are never sent online. @param {Disc} disc */
const askTitle = (disc) => (disc.tagged?.title === false ? '' : disc.title)
/** @param {Disc} disc */
const askArtist = (disc) => (disc.tagged?.artist === false ? '' : disc.artist)

/** What a disc does not say by itself. @param {Disc} disc */
export const lacks = (disc) => ({
  names: disc.tracks.some((t) => !t.named), order: disc.tracks.length > 1 && disc.tracks.some((t) => t.number === null),
  artist: !disc.artist, year: !disc.year, cover: !disc.cover
})
/** Whether it is worth asking about: it has a tagged name to ask by, and something is missing. @param {Disc} disc */
export const wants = (disc) => Boolean(keyOf(askTitle(disc))) && disc.tracks.length > 0 && Object.values(lacks(disc)).some(Boolean)

/** Their ids go into addresses: only what looks like one does. @param {unknown} id */
const isId = (id) => typeof id === 'string' && /^[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}$/i.test(id)
/** @param {any} group */
const yearOf = (group) => Number(/^\d{4}/.exec(group?.['first-release-date'] ?? '')?.[0]) || null

/**
 * @param {Disc} disc @param {Ask} ask @returns {Promise<Found | null>}
 */
export async function identify(disc, ask, needRelease = false) {
  const rawTitle = askTitle(disc)
  if (!keyOf(rawTitle)) return null
  const missing = lacks(disc)
  const [title, count] = [plain(rawTitle), disc.tracks.length]
  const rawArtist = askArtist(disc)
  const artist = rawArtist === VARIOUS ? VARIOUS : rawArtist
  const by = artist ? [`artist:${quoted(artist)}`] : []

  /** @type {any | null} */
  let only = null
  if (artist) {
    const { 'release-groups': groups = [] } = await ask(search('release-group', [`releasegroup:${quoted(title)}`, ...by]))
    const same = groups.filter((/** @type {any} */ g) => isId(g.id) && sameTitle(g.title, rawTitle) && sameArtist(artist, g['artist-credit']))
    // «Greatest Hits» is the name of many, even of one artist's.
    if (same.length === 1 && artist !== VARIOUS) only = same[0]
    if (only && !needRelease && !missing.names && !missing.order) return foundIn(null, only, {})
  }

  /** @type {any[]} */
  const editions = []
  const here = `(tracks:${count} OR tracksmedium:${count})`
  for (const terms of [[`release:${quoted(title)}`, ...by, here], ...(artist ? [[`release:${quoted(title)}`, ...by]] : [])]) {
    const { releases = [] } = await ask(search('release', terms))
    for (const r of releases) {
      if (!isId(r.id) || !sameTitle(r.title, rawTitle) || (artist && !sameArtist(artist, r['artist-credit'])) || (r['track-count'] ?? 0) < count || editions.some((e) => e.id === r.id)) continue
      editions.push(r)
    }
    if (editions.length) break
  }
  // One of each disc first, beginning with the one that was published most times, and then others of the same.
  /** @type {Map<string, number>} */
  const times = new Map()
  const order = editions.map((r) => {
    const n = times.get(r['release-group']?.id) ?? 0
    times.set(r['release-group']?.id, n + 1)
    return { r, n }
  }).sort((a, b) => a.n - b.n || (times.get(b.r['release-group']?.id) ?? 0) - (times.get(a.r['release-group']?.id) ?? 0))
  for (const { r } of order.slice(0, artist ? LOOKED : SEARCHED)) {
    const release = await ask(`release/${r.id}?inc=recordings+artist-credits+release-groups`)
    if (!isId(release.id) || !isId(release['release-group']?.id)) continue
    // With no artist to agree on, the lengths have to say it all.
    const few = artist ? (count === 1 ? 1 : 2) : 4
    for (const list of listsOf(release)) {
      const places = placesIn(disc.tracks, list, few)
      if (places) return foundIn(release, release['release-group'], Object.fromEntries(disc.tracks.map((t, i) => [t.id, { title: clip(list[places[i]].title), place: places[i] }])))
    }
  }
  // Which edition it is stays unknown, but not which disc.
  return only && foundIn(null, only, {})
}

/** @param {any} release @param {any} group @param {Found['tracks']} tracks @returns {Found} */
const foundIn = (release, group, tracks) => ({
  release: release?.id ?? null, group: group.id, artist: clip(credited((release ?? group)['artist-credit'])), title: clip(group.title), year: yearOf(group), tracks,
  art: [`${ART}/release-group/${group.id}/front-1200`, ...(release?.['cover-art-archive']?.front ? [`${ART}/release/${release.id}/front-1200`] : [])]
})

/** A disc with what was found where it had nothing: what its own files say always stays. @param {Disc} disc @param {Found | null | undefined} found @returns {Disc} */
export function completed(disc, found) {
  if (!found || typeof found !== 'object') return disc
  const savedTracks = found.tracks && typeof found.tracks === 'object' && !Array.isArray(found.tracks) ? found.tracks : {}
  const usable = (/** @type {string} */ id) => {
    const track = savedTracks[id]
    return track && typeof track.title === 'string' && Number.isFinite(track.place) ? track : null
  }
  const missing = lacks(disc)
  let tracks = disc.tracks.map((t) => {
    const saved = usable(t.id)
    return t.named || !saved ? t : { ...t, title: saved.title, taggedTitle: true }
  })
  if (missing.order && tracks.every((t) => usable(t.id))) tracks = tracks.sort((a, b) => (usable(a.id)?.place ?? 0) - (usable(b.id)?.place ?? 0))
  const tagged = { artist: Boolean(disc.tagged?.artist || (!disc.artist && found.artist)), title: Boolean(disc.tagged?.title) }
  return { ...disc, artist: disc.artist || found.artist, year: disc.year ?? found.year, tagged, tracks }
}
