// Which published disc one of the collection is, so what its files do not say can be filled in. It is
// asked to MusicBrainz by artist and title, and believed only when the lengths of the tracks agree,
// or when there is a single disc of that artist with that title. In doubt, it is none.
import { discsOf, keyOf, VARIOUS, written } from './model.mjs'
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
export const MAX_MEDIUM_EDITIONS = 6 // editions asked at the Cover Art Archive per album before giving up
/** MusicBrainz medium formats that are compact discs (and CD-sized optical audio discs): never vinyl, cassette, DVD or Blu-ray. */
const CD_FORMAT = /^(?:(?:enhanced |copy control |mixed mode |blu-spec |hq|uhq|shm-|mini-|8cm )?cd(?:-r|\+g|2)?|hdcd|(?:hybrid |shm-)?sacd)$/i
/** Matched MusicBrainz release objects kept in memory alongside their `Found` result, avoiding a redundant lookup. @type {WeakMap<Found, any>} */
const matchedReleases = new WeakMap()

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
const foundIn = (release, group, tracks) => {
  const found = {
    release: release?.id ?? null, group: group.id, artist: clip(credited((release ?? group)['artist-credit'])), title: clip(group.title), year: yearOf(group), tracks,
    art: [`${ART}/release-group/${group.id}/front-1200`, ...(release?.['cover-art-archive']?.front ? [`${ART}/release/${release.id}/front-1200`] : [])]
  }
  // Only what tells which edition it is: kept for a whole collection, their songs would take a hundred times more.
  if (release) matchedReleases.set(found, { id: release.id, 'release-group': { id: group.id }, 'cover-art-archive': release['cover-art-archive'], media: release.media?.map((/** @type {any} */ m) => ({ format: m.format, title: m.title, 'track-count': m['track-count'] ?? m.tracks?.length })) })
  return found
}

/** Whether a MusicBrainz medium format string describes a CD (never vinyl, cassette, DVD, Blu-ray or digital). @param {unknown} format */
export const isCdFormat = (format) => typeof format === 'string' && CD_FORMAT.test(format.trim())
/** Whether every medium of a MusicBrainz release is a CD, so a Medium image cannot come from a bonus DVD, vinyl or cassette. @param {any} release */
export const isCdRelease = (release) => Array.isArray(release?.media) && release.media.length > 0 && release.media.every((/** @type {any} */ m) => isCdFormat(m?.format))
/**
 * Whether a MusicBrainz release is explicitly known to include a non-CD medium (vinyl, cassette, DVD, Blu-ray, digital, etc.).
 * Missing releases or blank formats return false so previously saved art is never removed without proof.
 * @param {any} release
 */
export const isKnownNonCdRelease = (release) =>
  Boolean(isId(release?.id) && Array.isArray(release?.media) && release.media.some((/** @type {any} */ m) => typeof m?.format === 'string' && m.format.trim() !== '' && !isCdFormat(m.format)))
/** @param {any[]} media */
const formatKey = (media) => media.map((m) => String(m?.format ?? '').trim().toLowerCase()).join('|')

/**
 * How many Cover Art Archive images a release has beyond its front and back covers, or null when MusicBrainz did not report a count.
 * Negative means darkened or zero artwork.
 * @param {any} release @returns {number | null}
 */
export function caaExtras(release) {
  const caa = release?.['cover-art-archive']
  if (!caa || typeof caa !== 'object') return null
  if (caa.darkened === true || caa.artwork === false || caa.count === 0) return -1
  if (!Number.isFinite(caa.count)) return null
  return caa.count - (caa.front ? 1 : 0) - (caa.back ? 1 : 0)
}

/**
 * Filters MusicBrainz releases to CD-only editions that may carry Medium art, ordered with the matched release first,
 * then editions with the same format, disc count and track count, then the rest.
 * @param {any[]} editions
 * @param {{ matched?: string | null, format?: string | null, discTracks: number[] }} want
 * @returns {{ id: string, discs: number, titles: string[] }[]}
 */
export function rankCdEditions(editions, want) {
  const need = want.discTracks.length === 2 ? 2 : 1
  const totalTracks = want.discTracks.reduce((a, b) => a + b, 0)
  /** @type {Set<string>} */
  const seen = new Set()
  /** @type {{ id: string, discs: number, titles: string[], tier: number, sameTotal: number, extras: number, count: number }[]} */
  const scored = []
  for (const r of Array.isArray(editions) ? editions : []) {
    if (!isId(r?.id) || seen.has(r.id) || !isCdRelease(r)) continue
    seen.add(r.id)
    if (need === 2 && r.media.length < 2) continue
    const extras = caaExtras(r)
    if (extras !== null && extras <= 0) continue
    const isMatched = r.id === want.matched ? 0 : 1
    const sameDiscs = r.media.length === want.discTracks.length ? 0 : 1
    const sameFormat = want.format
      ? (formatKey(r.media) === want.format ? 0 : 1)
      : (r.media.every((/** @type {any} */ m) => m.format.trim().toLowerCase() === 'cd') ? 0 : 1)
    const sameTracks = sameDiscs === 0 && r.media.every((/** @type {any} */ m, /** @type {number} */ i) => (m['track-count'] ?? m.tracks?.length) === want.discTracks[i]) ? 0 : 1
    const sameTotal = r.media.reduce((/** @type {number} */ s, /** @type {any} */ m) => s + (m['track-count'] ?? m.tracks?.length ?? 0), 0) === totalTracks ? 0 : 1
    const tier = isMatched === 0 ? 0
      : sameFormat === 0 && sameDiscs === 0 && sameTracks === 0 ? 1
        : sameDiscs === 0 && sameTracks === 0 ? 2
          : sameDiscs === 0 && sameFormat === 0 ? 3
            : sameDiscs === 0 ? 4
              : 5
    scored.push({
      id: r.id,
      discs: r.media.length,
      titles: r.media.map((/** @type {any} */ m) => (typeof m?.title === 'string' ? m.title.trim() : '')),
      tier,
      sameTotal,
      extras: extras ?? 0,
      count: Number.isFinite(r['cover-art-archive']?.count) ? r['cover-art-archive'].count : 0
    })
  }
  scored.sort((a, b) => a.tier - b.tier || a.sameTotal - b.sameTotal || b.extras - a.extras || b.count - a.count)
  return scored.map(({ id, discs, titles }) => ({ id, discs, titles }))
}

/**
 * Finds official CD disc artwork for a disc: prefers its matched release, then other CD editions in the same MusicBrainz release group.
 * Bounded to at most `maxEditions` Cover Art Archive release lookups per album.
 * When `oldSource` is given (re-checking previously saved art), `matchedNonCd` reports whether that old release is known not to be a CD.
 * @param {Disc} disc
 * @param {{ tagged?: string, found?: Found | null }} info
 * @param {Ask} ask
 * @param {(release: string, need: number, meta?: { discs: number, titles: string[] }) => Promise<(Buffer | null)[]>} fetchMedia
 * @param {{ maxEditions?: number, oldSource?: string | null }} [how]
 * @returns {Promise<{ media: (Buffer | null)[], matchedNonCd: boolean }>}
 */
export async function findDiscArt(disc, info, ask, fetchMedia, { maxEditions = MAX_MEDIUM_EDITIONS, oldSource = null } = {}) {
  const { discTracks } = discsOf(disc.tracks)
  const trackCounts = discTracks ?? [disc.tracks.length]
  const need = trackCounts.length === 2 ? 2 : 1
  const matchedId = info.tagged ?? info.found?.release ?? null
  let groupId = info.found?.group && isId(info.found.group) ? info.found.group : null
  let matchedRelease = !info.tagged && info.found ? matchedReleases.get(info.found) ?? null : null
  let oldSourceRelease = oldSource && matchedRelease?.id === oldSource ? matchedRelease : null

  let checked = 0
  /** @type {Set<string>} */
  const tried = new Set()
  /** @type {(Buffer | null)[]} */
  let best = []

  /** @param {{ id: string, discs: number, titles: string[] }} candidate @returns {Promise<boolean>} true when all needed discs are found */
  async function tryEdition(candidate) {
    if (checked >= maxEditions || tried.has(candidate.id)) return false
    tried.add(candidate.id)
    checked++
    const got = await fetchMedia(candidate.id, need, { discs: candidate.discs, titles: candidate.titles })
    if (need === 1) {
      if (got[0]) {
        best = [got[0]]
        return true
      }
      return false
    }
    const [d1 = null, d2 = null] = got
    if (d1 && d2) {
      best = [d1, d2]
      return true
    }
    if ((d1 || d2) && !best.length) best = [d1, d2]
    return false
  }

  // A release ID read from file tags (or a saved release without its group) needs one MusicBrainz lookup to check its format and find its release group.
  if (!matchedRelease && matchedId && isId(matchedId) && (info.tagged || !groupId)) {
    const rel = await ask(`release/${matchedId}?inc=media+release-groups`)
    if (isId(rel?.id)) {
      matchedRelease = rel
      if (oldSource && rel.id === oldSource) oldSourceRelease = rel
      if (!groupId && isId(rel['release-group']?.id)) groupId = rel['release-group'].id
    } else if (info.tagged && !groupId) {
      await tryEdition({ id: info.tagged, discs: need, titles: [] })
      return { media: best, matchedNonCd: false }
    }
  }

  // Try the matched release directly when we already have its metadata, saving a release-group lookup on a hit.
  if (matchedRelease) {
    const first = rankCdEditions([matchedRelease], {
      matched: matchedRelease.id,
      format: isCdRelease(matchedRelease) ? formatKey(matchedRelease.media) : null,
      discTracks: trackCounts
    })
    if (first.length && await tryEdition(first[0])) return { media: best, matchedNonCd: isKnownNonCdRelease(oldSourceRelease) }
  }

  // Otherwise check the other CD editions in the same release group, best fitting first.
  if (groupId && isId(groupId) && checked < maxEditions) {
    const { releases = [] } = await ask(`release?release-group=${groupId}&inc=media&limit=100`)
    if (Array.isArray(releases) && releases.length) {
      if (!matchedRelease && matchedId) matchedRelease = releases.find((/** @type {any} */ r) => r?.id === matchedId) ?? null
      if (!oldSourceRelease && oldSource) oldSourceRelease = releases.find((/** @type {any} */ r) => r?.id === oldSource) ?? null
      const matchedFormat = matchedRelease && isCdRelease(matchedRelease) ? formatKey(matchedRelease.media) : null
      for (const candidate of rankCdEditions(releases, { matched: matchedId, format: matchedFormat, discTracks: trackCounts })) {
        if (checked >= maxEditions) break
        if (await tryEdition(candidate)) return { media: best, matchedNonCd: isKnownNonCdRelease(oldSourceRelease) }
      }
    }
  }

  // When re-checking an old positive and no replacement CD art was found, verify whether the old release itself was non-CD
  // (in case a >100-edition release group omitted it from the first page).
  if (!best.length && oldSource && isId(oldSource) && !oldSourceRelease) {
    const rel = await ask(`release/${oldSource}?inc=media`)
    if (isId(rel?.id)) oldSourceRelease = rel
  }
  return { media: best, matchedNonCd: isKnownNonCdRelease(oldSourceRelease) }
}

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
