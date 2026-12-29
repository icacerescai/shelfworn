// The collection out of its files: which make up a disc, what it is called, where its cover is. The
// tags say it; where they say nothing, the names of the folders and files do. The rules, and the
// ids, come from B-Side (MIT, see LICENSE in this folder), so a disc keeps its wear and its chances.
// Pure: node --test checks it.
import { createHash } from 'node:crypto'
import { posix, win32 } from 'node:path'
import { joined, onceEach } from './same.mjs'
import { codecOf } from './tags.mjs'

/**
 * @typedef {{ path: string, root: string, size: number, mtime: number, kind: 'audio' | 'image' | 'cue', cloud?: true, sure?: true,
 *   unread?: true, artRead?: boolean, tags?: Partial<import('./tags.mjs').Tags>, sheet?: import('./cue.mjs').Sheet }} FileRecord
 *   `cloud`: only in the cloud, never to be opened; `sure`: it takes no room on its disk and yet it is here; `unread`: it was not opened yet, or could not be
 * @typedef {{ id: string, title: string, seconds: number, codec: string, file: FileRecord, number: number | null, disc: number, named: boolean, taggedTitle?: boolean, lookupTitle?: string, from?: number, to?: number }} Track
 *   `named`: its title is one, and not “Track 1”; `taggedTitle`: its title came from tags (or CUE), not the file name; `from`, `to`: its part of a file with a whole disc, in seconds
 * @typedef {{ id: string, title: string, artist: string, year: number | null, tracks: Track[], cover: { file: FileRecord, picture: import('./tags.mjs').Picture | null } | null, discPictures?: ({ file: FileRecord, picture: import('./tags.mjs').Picture | null } | null)[], tagged?: { artist: boolean, title: boolean }, dirs?: string[] }} Disc
 *   `dirs`: the folders it came from, those of its copies in other formats too
 */

export const VARIOUS = 'Various Artists'
const LIGATURES = /** @type {Record<string, string>} */ ({ ø: 'o', æ: 'ae', œ: 'oe', ł: 'l', đ: 'd', ß: 'ss', þ: 'th', ı: 'i' })
/** A name to compare: without accents, capitals, punctuation or spacing ("AC/DC" is "ac dc"). @param {string} s */
export const keyOf = (s) =>
  s.normalize('NFKD').replace(/([\p{Script=Latin}\p{Script=Greek}\p{Script=Cyrillic}])\p{M}+/gu, '$1').normalize('NFC').toLowerCase()
    .replace(/[øæœłđßþı]/g, (c) => LIGATURES[c]).split(/[^\p{L}\p{N}\p{M}]+/u).filter(Boolean).join(' ')
/**
 * Whose rules a path follows. Linux tells capitals apart, and "\" can be part of a name there. Everywhere else they are those of
 * Windows, on Android too: the ids people already have, and with them covers, wear and reading places, are made of such paths.
 * @param {string} p
 */
export const rulesOf = (p) => (process.platform === 'linux' && p.startsWith('/') ? posix : win32)
/** A path to compare: Windows does not tell capitals apart, and on Linux two names are two files. @param {string} p */
export const pathKey = (p) => (rulesOf(p) === posix ? posix.normalize(p) : win32.normalize(p).normalize('NFC').toLowerCase())
/** Whether a path is a folder's or of something inside it; both as `pathKey` gives them. @param {string} key @param {string} folder */
export function isIn(key, folder) {
  const bar = folder.startsWith('/') ? '/' : '\\' // no key of Windows begins so
  return key === folder || key.startsWith(folder.endsWith(bar) ? folder : folder + bar)
}
/** What a place is called in an id, by its `pathKey` without a bar at its end; the deepest first. @typedef {[place: string, name: string][]} Names */
/** A path as an id is made of it. @param {string} p @param {Names} names */
export function namedPath(p, names) {
  const key = pathKey(p)
  const [place, name] = names.find(([place]) => isIn(key, place)) ?? ['', '']
  return name + key.slice(place.length)
}
/** @type {Names} */
let called = []
/** The places of a portable: what is in them keeps its ids, and so its wear and its reading, wherever the portable goes. @param {Names} names */
export const namePlaces = (names) => { called = names }
/** A path to make an id of. @param {string} p */
export const pathId = (p) => namedPath(p, called)
/** Always the same for the same thing. @param {string} prefix @param {string} text */
const shortId = (prefix, text) => prefix + createHash('sha1').update(text).digest('base64url').slice(0, 12)

const { compare } = new Intl.Collator(undefined, { sensitivity: 'base', numeric: true })

/** The one there are most of; the first wins a tie. @template T @param {T[]} values */
function mostOf(values) {
  /** @type {Map<T, number>} */
  const counts = new Map()
  for (const v of values) counts.set(v, (counts.get(v) ?? 0) + 1)
  return [...counts].reduce((best, one) => (one[1] > best[1] ? one : best))[0]
}

// --- What the names of files and folders say ------------------------------------------------------------

/** "1-01 Song", "01 - Song", "01. Song" and "01 Song" are all the "Song". @param {string} name */
export function fromFileName(name) {
  const stem = name.replace(/\.[a-z0-9]{2,5}$/i, '')
  const m = /^(?:(\d{1,2})[-.](?=\d))?(\d{1,3})(?:\s*[-._]\s*|\s+)(?=\S)/.exec(stem)
  if (!m) return { disc: null, number: null, title: stem.trim() }
  return { disc: m[1] ? Number(m[1]) : null, number: Number(m[2]) || null, title: stem.slice(m[0].length).trim() || stem.trim() }
}

/** What programs write when they do not know. @param {string | undefined} name */
const known = (name) => (/^(?:unknown|unknown (?:artist|album)|(?:artista|[aá]lbum) desconocido|desconocido)$/i.test(name?.trim() ?? '') ? '' : name ?? '')
/** The number of "Track 01" or "Pista 1", or of a name that is only its number; null when it is a name. @param {string} title @param {number | null} number what else says it */
export function unnamed(title, number) {
  const [, word, digits] = /^(audio\s*track|track|pista|tema|titel|piste|traccia|faixa|untitled|sin t[ií]tulo|unknown)?[\s._-]*(\d{0,3})$/i.exec(title.trim()) ?? []
  if (digits === undefined) return null
  const n = Number(digits) || null
  return word || !digits || number === null || n === number ? { number: n } : null
}

const DISC_FOLDER = /^(?:cd|dis[ck]|disco|part)[\s._-]*(\d{1,2})(?!\d)/i
const DISC_AT_END = /^(.*\S)[\s,_-]*[\s([](?:cd|dis[ck]|disco|part)[\s._-]*(\d{1,2})[)\]]?$/i
const FORMAT = /\s*[[({][^[\](){}]*(?:flac|dsd|dsf|sacd|alac|mp3|kbps|khz|hz|\d\s*-?bit|hi-?res|24[-_ ]\d{2,3}|lossless|web|vinyl|remaster)[^[\](){}]*[\])}]\s*$/i

/** A folder's name without what it says of the format. @param {string} name */
function bare(name) {
  while (FORMAT.test(name) && name.replace(FORMAT, '')) name = name.replace(FORMAT, '')
  return name
}
/** A name to compare: its letters, or itself when it has none, as a symbol. @param {string} name */
export function written(name) {
  const key = keyOf(name)
  return /[\p{L}\p{N}]/u.test(key) ? key : name.trim() // a symbol can have a mark of its own, which is no letter
}
/**
 * "Artist - Album" with a folder inside that says the same, in that order or as "Album - Artist"; null when they
 * are two things. The longer of the two albums says more of it.
 * @param {string} folder @param {string} above @returns {{ artist: string, album: string } | null}
 */
function saidTwice(folder, above) {
  const [[artist, ...rest], parts] = [above, folder].map((name) => bare(name).split(/\s+[-–—]\s+/))
  if (!rest.length || parts.length < 2) return null
  const is = (/** @type {string | undefined} */ name) => written(name ?? '') === written(artist)
  const inner = is(parts[0]) ? parts.slice(1) : is(parts.at(-1)) ? parts.slice(0, -1) : []
  const [a, b] = [rest, inner].map((some) => some.join(' - '))
  if (!b || !(written(a).includes(written(b)) || written(b).includes(written(a)))) return null
  return { artist, album: a.length >= b.length ? a : b }
}

/**
 * An album's folder: "Album", "1999 - Album", "Album (1999)", "Artist - Album", "Artist - 1999 - Album".
 * @param {string} folder @param {string} above the folder it is in, if it is not the music's own: the artist's, most times
 * @returns {{ artist: string, album: string, year: number | null }}
 */
export function fromFolder(folder, above) {
  const twice = saidTwice(folder, above)
  let name = twice?.album ?? bare(folder)
  /** @type {number | null} */
  let year = null
  const dated = () => {
    const front = /^[([]?((?:19|20)\d\d)[)\]]?\s*(?:[-–—._]\s*|\s+(?<=[)\]]\s+))(\S.*)$/.exec(name)
    const back = /^(.*\S)\s*[([]((?:19|20)\d\d)[)\]]$/.exec(name)
    if (front) [year, name] = [Number(front[1]), front[2]]
    else if (back) [year, name] = [Number(back[2]), back[1]]
  }
  dated()
  if (twice) return { artist: twice.artist, album: name, year }
  const [, who, what] = /^(.*?\S)\s+[-–—]\s+(\S.*)$/.exec(name) ?? []
  // "Artist/Album - Live" is one name; "Artist/Artist - Album" and, with nothing above, "Artist - Album" are two.
  if (who && (!above || written(who) === written(above))) {
    name = what
    dated()
    return { artist: above || who, album: name, year }
  }
  return { artist: above, album: name, year }
}

/** Whoever comes first in "Artist feat. Another". @param {string} name */
const lead = (name) => name.split(/\s+[([]?(?:feat|ft|featuring|with|con)\b\.?\s/i)[0].trim()

// --- Covers -----------------------------------------------------------------------------------------------

const NAMES = ['cover', 'folder', 'front', 'album']
const KINDS = ['jpg', 'jpeg', 'png', 'webp']
/** How good a picture's name is for a cover: the lowest is the best. @param {string} path */
function rank(path) {
  const [, stem, kind] = /^(.*)\.(\w+)$/.exec(rulesOf(path).basename(path).toLowerCase()) ?? ['', '', '']
  const own = NAMES.indexOf(stem)
  return (own >= 0 ? own : /\b(front|cover|folder)\b|^albumart.*large/.test(stem) ? 4 : 5) * 10 + KINDS.indexOf(kind)
}
const SCANS = ['Artwork', 'Covers', 'Cover', 'Scans', 'Art'] // where the pictures of a disc are put, inside its folder
/** Those folders of a disc. Where capitals are told apart, each as it is usually written. @param {string} dir */
const scansOf = (dir) => (rulesOf(dir) === posix ? SCANS.flatMap((sub) => [sub, sub.toLowerCase(), sub.toUpperCase()]) : SCANS).map((sub) => rulesOf(dir).join(dir, sub))
const OWN = 40 // below it, the name says it is the cover
/** A deliberately named disc face, and its optional number. @param {string} path */
function discName(path) {
  const stem = rulesOf(path).basename(path, rulesOf(path).extname(path)).toLowerCase()
  const m = /^(?:disc|disk|cd|cdart|media|label)[\s._-]*(\d{1,2})?$/.exec(stem)
  return m ? (m[1] ? Number(m[1]) : 0) : null
}

/**
 * How many CDs a case holds, and how many tracks each has: one case is one album however many discs it has.
 * @param {{ disc: number }[]} tracks @returns {{ discs: number, discTracks?: number[] }}
 */
export function discsOf(tracks) {
  const counts = new Map()
  for (const { disc } of tracks) counts.set(disc, (counts.get(disc) ?? 0) + 1)
  const discTracks = [...counts].sort((a, b) => a[0] - b[0]).map(([, n]) => n)
  return discTracks.length > 1 ? { discs: discTracks.length, discTracks } : { discs: 1 }
}

// --- The collection -------------------------------------------------------------------------------------

/** @typedef {{ dir: string, disc: number, number: number | null, artist: string, albumArtist: string, fallback: string, compilation: boolean, album: string, taggedAlbum: boolean, year: number | null, name: string, track: Track }} Loose a track before its disc is known */

/** @param {FileRecord} file @param {import('./cue.mjs').Sheet | undefined} sheet what the cue next to it says @returns {Loose[]} */
function loose(file, sheet) {
  const t = file.tags ?? {}
  const at = rulesOf(file.path)
  const name = at.basename(file.path)
  let dir = at.dirname(file.path)
  /** @type {number | null} */
  let disc = null
  const top = pathKey(file.root)
  const own = DISC_FOLDER.exec(at.basename(dir))
  const end = DISC_AT_END.exec(at.basename(dir))
  if (own && pathKey(dir) !== top) [disc, dir] = [Number(own[1]), at.dirname(dir)]
  else if (end && pathKey(dir) !== top) [disc, dir] = [Number(end[2]), at.join(at.dirname(dir), end[1])]
  const rel = at.relative(file.root, dir)
  const steps = rel && !rel.startsWith('..') ? rel.split(at.sep) : []
  const above = steps.at(-2) ?? ''
  const folder = fromFolder(steps.at(-1) ?? (disc && pathKey(dir) === top ? at.basename(dir) : ''), above)
  const said = fromFileName(name)
  const album = disc ? known(t.album).replace(/(?<=\S)[\s,_-]*[\s([](?:cd|dis[ck]|disco|part)[\s._-]*\d{1,2}[)\]]?$/i, '') : known(t.album)
  const codec = t.codec || codecOf(file.path)
  const seconds = (t.durationMs ?? 0) / 1000
  const common = {
    dir, artist: known(t.artist), albumArtist: known(t.albumArtist), fallback: folder.artist, compilation: Boolean(t.compilation),
    album: album || sheet?.title || folder.album, taggedAlbum: Boolean(album || sheet?.title), year: t.year || sheet?.year || folder.year, name, disc: t.disc || disc || said.disc || 1
  }
  const id = shortId('t', pathId(file.path))
  if (!sheet) {
    const own = t.title && !unnamed(t.title, t.number ?? null) ? t.title : ''
    const title = own || (unnamed(said.title, said.number) ? t.title : '') || said.title
    const blank = unnamed(title, t.number || said.number)
    const number = t.number || said.number || blank?.number || unnamed(said.title, null)?.number || null
    return [{ ...common, number, track: { id, title, seconds, codec, file, number, disc: common.disc, named: !blank, taggedTitle: Boolean(own) } }]
  }
  const { tracks } = sheet.files[0]
  return tracks.map(({ number, title, performer, start }, i) => {
    const to = tracks[i + 1]?.start
    return {
      ...common, number, artist: performer || sheet.performer || common.artist, albumArtist: common.albumArtist || sheet.performer,
      track: { id: shortId('t', `${pathId(file.path)}#${number}`), title: title || `${number}`, seconds: Math.max(0, (to ?? seconds) - start), codec, file, number, disc: common.disc, named: Boolean(title), taggedTitle: Boolean(title), from: start, ...(to ? { to } : {}) }
    }
  })
}

/** A disc's artist: the album's, or the one all its tracks share, or the folder's; and if not, several. @param {Loose[]} list @returns {{ name: string, tagged: boolean }} */
function artistOf(list) {
  const said = list.map((t) => t.albumArtist).filter(Boolean)
  if (said.length) return { name: mostOf(said), tagged: true }
  const own = list.map((t) => t.artist).filter(Boolean)
  if (!own.length) return { name: list[0].fallback, tagged: false }
  if (new Set(own.map(written)).size === 1) return { name: own[0], tagged: true }
  const leads = own.map(lead)
  if (new Set(leads.map(written)).size === 1) return { name: leads[0], tagged: true }
  // Guests on somebody's disc are still that somebody's disc.
  const { fallback } = list[0]
  const matched = fallback ? leads.find((name) => written(name) === written(fallback)) : undefined
  if (matched) return { name: fallback, tagged: matched === fallback }
  return { name: VARIOUS, tagged: true }
}

/** The files with a whole disc, and the sheet of each. @param {FileRecord[]} files */
function wholeDiscs(files) {
  /** @type {Map<string, import('./cue.mjs').Sheet>} */
  const sheets = new Map()
  const stem = (/** @type {string} */ path) => pathKey(path).replace(/\.[^.\\/]+$/, '')
  /** @type {Map<string, FileRecord[]>} */
  const byStem = new Map()
  for (const f of files) if (f.kind === 'audio') byStem.set(stem(f.path), [...(byStem.get(stem(f.path)) ?? []), f])
  /** Who made the sheet may have had Windows, and written the name with other capitals. */
  const anyCase = new Map([...byStem].map(([key, list]) => [key.toLowerCase(), list]))
  const named = (/** @type {string} */ path) => byStem.get(stem(path)) ?? anyCase.get(stem(path).toLowerCase())
  const fits = (/** @type {import('./cue.mjs').CueTrack[]} */ tracks, /** @type {FileRecord} */ file) =>
    tracks.length > 1 && (!file.tags?.durationMs || tracks[tracks.length - 1].start * 1000 < file.tags.durationMs)
  for (const f of files) {
    for (const one of f.sheet?.files ?? []) {
      // It often names the .wav that was later made a .flac, or keeps the name of before.
      const found = f.kind === 'audio' ? [f] : named(rulesOf(f.path).join(rulesOf(f.path).dirname(f.path), win32.basename(one.name))) ?? named(f.path) ?? []
      for (const file of found) if (f.sheet && fits(one.tracks, file)) sheets.set(file.path, { ...f.sheet, files: [one] })
    }
  }
  return sheets
}

/** Every folder that has to do with a disc, as `pathKey` gives them: from the files in these alone, it comes out as it does from all of them. @param {Disc} disc */
export const foldersOf = ({ dirs = [] }) => [...new Set(dirs.flatMap((dir) => [dir, ...scansOf(dir)]).map(pathKey))]

/** @param {FileRecord[]} files @returns {Disc[]} by artist, then year */
export function buildModel(files) {
  /** @type {Map<string, FileRecord[]>} */
  const pictures = new Map()
  for (const f of files) {
    if (f.kind !== 'image' || f.cloud) continue
    const dir = pathKey(rulesOf(f.path).dirname(f.path))
    pictures.set(dir, [...(pictures.get(dir) ?? []), f])
  }
  const picturesIn = (/** @type {string} */ dir) => (pictures.get(pathKey(dir)) ?? []).map((file) => ({ file, rank: rank(file.path) })).sort((a, b) => a.rank - b.rank || compare(a.file.path, b.file.path))
  const sheets = wholeDiscs(files)

  /** @type {Map<string, Loose[]>} */
  const groups = new Map()
  for (const f of files) {
    if (f.kind !== 'audio') continue
    for (const one of loose(f, sheets.get(f.path))) {
      const key = `${pathKey(one.dir)}|${written(one.album)}`
      const group = groups.get(key)
      if (group) group.push(one)
      else groups.set(key, [one])
    }
  }

  const discs = [...groups.values()].map((all) => {
    const list = onceEach(all.sort((a, b) => a.disc - b.disc || (a.number ?? 1e9) - (b.number ?? 1e9) || compare(a.name, b.name)))
    const [{ album, dir }] = list
    const { name: artist, tagged: taggedArtist } = artistOf(list)
    const dirs = [...new Set([dir, ...list.map((t) => rulesOf(t.track.file.path).dirname(t.track.file.path))])]
    const around = dirs.flatMap(picturesIn)
    const inside = list.find((t) => t.track.file.tags?.picture && !t.track.file.cloud)?.track.file
    const named = around.find((p) => p.rank < OWN)
    const scans = () => dirs.flatMap((base) => scansOf(base).flatMap(picturesIn))
    const candidates = [...around, ...scans()]
    const discPictures = [1, 2].map((n) => {
      const explicit = candidates.find(({ file }) => discName(file.path) === n)
      if (explicit) return { file: explicit.file, picture: null }
      const inDisc = candidates.find(({ file }) => {
        if (discName(file.path) !== 0) return false
        const at = rulesOf(file.path)
        const parent = at.dirname(file.path)
        const folder = /^(?:artwork|covers?|scans|art)$/i.test(at.basename(parent)) ? at.dirname(parent) : parent
        return Number(DISC_FOLDER.exec(at.basename(folder))?.[1]) === n
      })
      if (inDisc) return { file: inDisc.file, picture: null }
      const plain = n === 1 && new Set(list.map((t) => t.disc)).size === 1 ? candidates.find(({ file }) => discName(file.path) === 0) : null
      if (plain) return { file: plain.file, picture: null }
      const embedded = list.find((t) => t.disc === n && !t.track.file.cloud && t.track.file.tags?.discPicture)?.track.file
      return embedded?.tags?.discPicture ? { file: embedded, picture: embedded.tags.discPicture } : null
    })
    const cover = named ? { file: named.file, picture: null }
      : inside?.tags?.picture ? { file: inside, picture: inside.tags.picture }
        : [...around.sort((a, b) => a.rank - b.rank), ...scans()].filter(({ file }) => discName(file.path) === null && !/\b(?:vinyl|cassette|tape)\b/i.test(rulesOf(file.path).basename(file.path))).map(({ file }) => ({ file, picture: null }))[0] ?? null
    const years = list.flatMap((t) => t.year ?? [])
    const disc = {
      id: shortId('l', `${written(artist)}|${written(album)}|${pathId(dir)}`),
      title: album, artist, year: years.length ? mostOf(years) : null, cover, discPictures, dirs,
      tagged: { artist: taggedArtist, title: list.some((t) => t.taggedAlbum && t.album === album) },
      // On a disc by several, each track says whose it is.
      tracks: list.map(({ track, artist: by }) => (written(artist) === written(VARIOUS) && by && written(by) !== written(artist) ? { ...track, lookupTitle: track.title, title: `${by} – ${track.title}` } : track))
    }
    return { disc, list }
  })
  return joined(discs).map(({ disc }) => disc).sort((a, b) => compare(a.artist, b.artist) || (a.year ?? 9999) - (b.year ?? 9999) || compare(a.title, b.title))
}
