// The person's own collection: which folders it is in, what was read of them, and keeping it from one
// day to the next. The music is only read. What is written goes to the app's own folder: the folders
// chosen, and the index, so the next time it opens at once and only what changed is read.
import { createHash, randomBytes } from 'node:crypto'
import { mkdir, open, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import { dirname, isAbsolute, join, normalize } from 'node:path'
import { imageDimensions, imageType } from '../images.mjs'
import { parseCue, textOf } from './cue.mjs'
import { completed, findDiscArt, identify, lacks, wants } from './identify.mjs'
import { askable } from './lrclib.mjs'
import { bestOf, lyricsIn, MOST } from './lyrics.mjs'
import { buildModel, discsOf, foldersOf, isIn, pathKey } from './model.mjs'
import { Away } from './online.mjs'
import { PLAYS } from './same.mjs'
import { findFolders, isShut, isStray, scanFolder, whyNot } from './scan.mjs'
import { cleanGain, readLyrics, readPicture, readTags } from './tags.mjs'
import { lengthOf } from './length.mjs'
import { createTurns, SIDE_BY_SIDE } from './turns.mjs'

/**
 * @typedef {import('./model.mjs').FileRecord} FileRecord
 * @typedef {{ id: string, title: string, artist: string, year: number | null, tracks: number, discs?: number, discTracks?: number[], hasCover: boolean, hasDiscArt?: boolean, was?: string }} Album
 *   `discs`: how many CDs the one case holds (one when missing); `discTracks`: how many tracks each has, only where there is more than one; `was`: its id until its songs were read, where that is another
 * @typedef {'cloud_only' | 'away' | 'closed' | 'format' | 'empty_file' | 'unreadable' | null} Trouble why a track cannot sound
 * @typedef {{ id: string, title: string, seconds: number, codec: string, disc: number, number: number | null, trouble: Trouble, from?: number, to?: number, gain?: import('./tags.mjs').Gain }} Track
 * @typedef {{ needsOnlineConsent: boolean, phase: 'new' | 'looking' | 'reading' | 'ready', files: number, read: number, total: number, discs: number, version: number, art: number, online: boolean, recovering?: true, asking: number, left: Left, lookups: 'going' | 'waiting' | 'busy' | 'later', songs: number,
 *   folders: { path: string, trouble: 'away' | 'closed' | 'empty' | null, closed: number, skipped?: string[], discs: number, reading?: { read: number, total: number } }[] }} Status
 *   `new`: no folders chosen yet; `files`: found so far; `read` of `total`: how many were opened for their names; `version` changes with the discs;
 *   `art`: changes when a cover or a track's name is found; `online`: whether they may be looked for; `asking`: how many discs are still to be asked about, for anything;
 *   `lookups`: whether that goes on, waits for a connection, is refused by MusicBrainz, or failed and is left for a while; `songs`: changes when words come for the song that sounds, which had none
 * @typedef {{ names: number, art: number, lyrics: number }} Left how many discs still lack each: `names`, with their covers
 * @typedef {{ asked: number, about: string, found: import('./identify.mjs').Found | null, cover: boolean, coverOwed?: boolean, coverAsked?: number, mediumChecked?: boolean, mediumVersion?: number, medium?: boolean, mediumAsked?: number }} Answer about one disc
 *   `coverOwed`: its cover is still to be asked for; `coverAsked`, `mediumAsked`: when each was, if not with the names
 * @typedef {{ asked: number, about: string, missing: boolean }} Sung that every song of a disc was asked for, by those names; `missing`: some had no words
 */

const READER = 3 // what the reader finds in a file; another number reads all again
const MEDIUM_VERSION = 4 // older results may have come from an unverified edition or an image also labelled as a cover
const AT_ONCE = 6 // files read at the same time
/** @type {Record<string, string>} */
const TYPES = { FLAC: 'audio/flac', MP3: 'audio/mpeg', AAC: 'audio/mp4', ALAC: 'audio/mp4', Vorbis: 'audio/ogg', Opus: 'audio/ogg', WAV: 'audio/wav', AIFF: 'audio/aiff' }
/** What a file has over a CD, for the page to say it: more bits, or more samples. @param {Partial<import('./tags.mjs').Tags> | null | undefined} tags */
const finer = (tags) => (tags?.bits && tags.sampleRate && tags.bits >= 16 && (tags.bits > 16 || tags.sampleRate > 48000) ? { bits: tags.bits, hz: tags.sampleRate } : {})

const LARGEST = 64 << 20 // bytes of a picture
const CUE = 1 << 18 // and of a sheet
const AGAIN = 30 * 86400000 // what was not found is asked about again after a month
const LONG_WAIT = 2000000000 // under 2^31 ms so setTimeout never overflows
const REST = 30000 // the first wait when what was found cannot be saved; each one after it is twice as long
const LONGEST = 30 * 60000
const SHOWN = 3000 // milliseconds between two times that what was found is saved and shown, at least
const PARTING = 5000 // the longest that closing the app waits for the last of it
const SHARE = 20 // and never more than one part in so many of the time goes to that
const ANSWERED = 16 // discs whose answers from MusicBrainz are kept while something of theirs fails: some have a hundred editions
const BREATH = 150 // milliseconds between two songs whose own files are looked in
const CALM = 5000 // after the collection was gone through, until songs that do not say how long they are begin to be counted: the covers go first

export const dataFolder = (env = process.env) => env.SHELFWORN_DATA || join(env.LOCALAPPDATA || env.HOME || '.', 'Shelfworn')

/** @type {Map<string, Promise<void>>} */
const saving = new Map()
/** Writes it whole or not at all, one write at a time per file. @param {string} path @param {string | Buffer} payload @param {(path: string, payload: string | Buffer) => Promise<void>} write */
function atomic(path, payload, write) {
  const key = pathKey(path)
  const next = (saving.get(key) ?? Promise.resolve()).then(async () => {
    const temp = `${path}.${randomBytes(6).toString('hex')}.new`
    try {
      await write(temp, payload)
      for (let tries = 0; ; tries++) {
        try {
          return await rename(temp, path)
        } catch (error) {
          if (tries > 4) throw error // an antivirus can hold it for a moment
          await new Promise((resolve) => setTimeout(resolve, 100 * 2 ** tries))
        }
      }
    } catch (error) {
      await rm(temp, { force: true }).catch(() => {})
      throw error
    }
  })
  const tail = next.catch(() => {})
  saving.set(key, tail)
  void tail.then(() => { if (saving.get(key) === tail) saving.delete(key) })
  return next
}
/** @param {string} path @param {unknown} what */
const save = (path, what) => atomic(path, JSON.stringify(what), writeFile)
/** @param {string} path @param {Buffer} bytes @param {{ write?: (path: string, payload: string | Buffer) => Promise<void> }} [how] */
export const saveBytes = (path, bytes, { write = writeFile } = {}) => atomic(path, bytes, write)
const load = async (/** @type {string} */ path) => JSON.parse(await readFile(path, 'utf8').catch(() => 'null')) // a damaged one says so
/** A whole file, or null when it is larger than it may be: what is measured is what is read. @param {string} path @param {number} most bytes */
async function upTo(path, most) {
  const file = await open(path, 'r')
  try {
    const { size } = await file.stat()
    if (size > most) return null
    const b = Buffer.alloc(size)
    return b.subarray(0, (await file.read(b, 0, size, 0)).bytesRead)
  } finally {
    await file.close()
  }
}
const picture = (/** @type {string} */ path) => upTo(path, LARGEST)
const loadOr = (/** @type {string} */ path) => load(path).catch(() => null)
/** @type {Map<string, Promise<void>>} */
const backing = new Map()
/** Keep the first and the most recent distinct damaged copies. @param {string} path */
function backup(path) {
  const key = pathKey(path)
  const next = (backing.get(key) ?? Promise.resolve()).then(async () => {
    const bytes = await readFile(path)
    const first = `${path}.1.backup`, last = `${path}.2.backup`
    const existing = await Promise.all([first, last].map(async (name) => {
      try { return await readFile(name) } catch (error) {
        if (/** @type {NodeJS.ErrnoException} */ (error).code === 'ENOENT') return null
        throw error
      }
    }))
    if (existing.some((copy) => copy?.equals(bytes))) return
    await saveBytes(existing[0] ? last : first, bytes)
  })
  const tail = next.catch(() => {})
  backing.set(key, tail)
  void tail.then(() => { if (backing.get(key) === tail) backing.delete(key) })
  return next
}
/** Adding defaults or reordering keys does not damage a saved value. @param {any} original @param {any} cleaned @returns {boolean} */
function preserves(original, cleaned) {
  if (original === cleaned) return true
  if (!original || !cleaned || typeof original !== 'object' || typeof cleaned !== 'object' || Array.isArray(original) !== Array.isArray(cleaned)) return false
  if (Array.isArray(original) && original.length !== cleaned.length) return false
  return Object.keys(original).every((key) => Object.hasOwn(cleaned, key) && preserves(original[key], cleaned[key]))
}
/** Preserve an unreadable JSON state before the application can save over it. */
async function state(/** @type {string} */ path, /** @type {(path: string) => Promise<string>} */ readState, /** @type {(path: string) => Promise<void>} */ saveBackup, /** @type {(path: string, error: unknown) => void} */ protect) {
  let text
  for (let attempt = 0; ; attempt++) {
    try { text = await readState(path); break } catch (error) {
      if (/** @type {NodeJS.ErrnoException} */ (error).code === 'ENOENT') return null
      if (attempt < 2) { await new Promise((resolve) => setTimeout(resolve, 50 * (attempt + 1))); continue }
      protect(path, error)
      return null
    }
  }
  try {
    const value = JSON.parse(text)
    if (value && typeof value === 'object' && !Array.isArray(value)) return value
    await saveBackup(path)
    return null
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error
    await saveBackup(path)
    return null
  }
}

/** The folders as they are kept: whole paths, each once, and none that is inside another. @param {unknown} said */
export function cleanFolders(said) {
  const paths = (Array.isArray(said) ? said : []).filter((p) => typeof p === 'string' && p.length < 1000 && isAbsolute(p.trim())).map((p) => {
    const path = normalize(p.trim())
    return path.length > 3 ? path.replace(/[\\/]+$/, '') : path
  })
  const each = [...new Map(paths.map((p) => [pathKey(p), p])).entries()]
  return each.filter(([key]) => !each.some(([other]) => key !== other && isIn(key, other))).map(([, path]) => path).slice(0, 32)
}

/** Keep valid parts of a saved file record even if another part was damaged. @param {any} f */
function cleanRecord(f) {
  if (!f || typeof f !== 'object' || Array.isArray(f) || typeof f.root !== 'string' || typeof f.path !== 'string' || !['audio', 'image', 'cue'].includes(f.kind) || !Number.isFinite(f.size) || f.size < 0 || !Number.isFinite(f.mtime)) return null
  const out = { ...f }
  for (const key of ['cloud', 'sure', 'unread', 'artRead', 'gainOwed']) if (key in out && typeof out[key] !== 'boolean') delete out[key]
  if ('length' in out && out.length !== 'doubt' && out.length !== 'none') delete out.length
  if (f.tags !== undefined) {
    if (!f.tags || typeof f.tags !== 'object' || Array.isArray(f.tags)) delete out.tags
    else {
      const tags = { ...f.tags }
      for (const key of ['codec', 'title', 'artist', 'albumArtist', 'album', 'cue', 'releaseId']) if (key in tags && typeof tags[key] !== 'string') delete tags[key]
      for (const key of ['number', 'disc', 'year', 'sampleRate', 'channels', 'bits', 'durationMs']) if (key in tags && tags[key] !== null && !Number.isFinite(tags[key])) delete tags[key]
      for (const key of ['compilation', 'broken']) if (key in tags && typeof tags[key] !== 'boolean') delete tags[key]
      const gain = cleanGain(tags.gain)
      if (gain) tags.gain = gain
      else delete tags.gain
      for (const key of ['picture', 'discPicture']) {
        const p = tags[key]
        if (p && (typeof p !== 'object' || Array.isArray(p) || !((p.packed === true && (p.index === undefined || (Number.isSafeInteger(p.index) && p.index >= 0))) || (Number.isSafeInteger(p.offset) && p.offset >= 0 && Number.isSafeInteger(p.length) && p.length >= 0)))) delete tags[key]
      }
      out.tags = tags
    }
  }
  if (f.sheet !== undefined) {
    const s = f.sheet
    if (!s || typeof s !== 'object' || Array.isArray(s) || !Array.isArray(s.files)) delete out.sheet
    else out.sheet = {
      title: typeof s.title === 'string' ? s.title : '', performer: typeof s.performer === 'string' ? s.performer : '', year: Number.isFinite(s.year) ? s.year : null,
      files: s.files.filter((/** @type {any} */ x) => x && typeof x === 'object' && typeof x.name === 'string' && Array.isArray(x.tracks)).map((/** @type {any} */ x) => ({
        name: x.name, tracks: x.tracks.filter((/** @type {any} */ t) => t && typeof t === 'object' && Number.isFinite(t.number) && typeof t.title === 'string' && typeof t.performer === 'string' && Number.isFinite(t.start))
      }))
    }
  }
  return out
}

/** @param {any} a */
function cleanAnswer(a) {
  if (!a || typeof a !== 'object' || Array.isArray(a)) return null
  const out = { ...a }
  if (!Number.isFinite(out.asked)) out.asked = 0
  if (typeof out.about !== 'string') out.about = ''
  for (const key of ['cover', 'coverOwed', 'medium', 'mediumChecked']) if (key in out && typeof out[key] !== 'boolean') delete out[key]
  for (const key of ['coverAsked', 'mediumAsked']) if (key in out && !Number.isFinite(out[key])) delete out[key]
  if ('mediumVersion' in out && (!Number.isInteger(out.mediumVersion) || out.mediumVersion < 1)) delete out.mediumVersion
  if (a.found !== null && a.found !== undefined) {
    const f = a.found
    if (!f || typeof f !== 'object' || Array.isArray(f)) out.found = null
    else {
      const tracks = f.tracks && typeof f.tracks === 'object' && !Array.isArray(f.tracks) ? f.tracks : {}
      out.found = { ...f, artist: typeof f.artist === 'string' ? f.artist : '', title: typeof f.title === 'string' ? f.title : '', group: typeof f.group === 'string' ? f.group : '', release: typeof f.release === 'string' ? f.release : null, year: Number.isFinite(f.year) ? f.year : null,
        tracks: Object.fromEntries(Object.entries(tracks).filter(([, t]) => t && typeof t === 'object' && typeof t.title === 'string' && Number.isFinite(t.place))),
        art: Array.isArray(f.art) ? f.art.filter((/** @type {any} */ x) => typeof x === 'string') : [] }
    }
  }
  return out
}

/**
 * @param {{ data?: string, before?: string, scan?: typeof scanFolder, find?: typeof findFolders, read?: typeof readTags, count?: typeof lengthOf, calm?: number, stateRead?: (path: string) => Promise<string>, stateBackup?: (path: string) => Promise<void> }} [how]
 *   `before`: an index of B-Side's, whose folders are taken when none were ever chosen; `calm`: milliseconds, see `CALM`
 */
export async function openLibrary({ data = dataFolder(), before, scan = scanFolder, find = findFolders, read = readTags, count: countLength = lengthOf, calm = CALM, stateRead = (path) => readFile(path, 'utf8'), stateBackup = backup } = {}) {
  const [SETTINGS, INDEX, FOUND, COVERS, MEDIA, SUNG] = ['settings.json', 'library.json', 'found.json', 'covers', 'media', 'lyrics'].map((name) => join(data, name))
  await mkdir(data, { recursive: true })
  const protectedFiles = new Set()
  /** The list of folders could not be read: until the person chooses them again, the ones it had are not taken for given up. */
  let recovering = false
  const protect = (/** @type {string} */ path, /** @type {unknown} */ error) => { recovering ||= path === SETTINGS; protectedFiles.add(pathKey(path)); console.error(`Cannot preserve ${path}; leaving it unchanged`, error) }
  const saveBackup = async (/** @type {string} */ path) => { recovering ||= path === SETTINGS; try { await stateBackup(path) } catch (error) { protect(path, error) } }
  const saveState = (/** @type {string} */ path, /** @type {unknown} */ value) => protectedFiles.has(pathKey(path)) ? Promise.resolve() : save(path, value)
  const settings = await state(SETTINGS, stateRead, saveBackup, protect)
  if (settings && (('folders' in settings && (!Array.isArray(settings.folders) || settings.folders.some((/** @type {any} */ p) => typeof p !== 'string'))) || ('online' in settings && typeof settings.online !== 'boolean') || ('lookupConsent' in settings && !['pending', 'answered'].includes(settings.lookupConsent)))) await saveBackup(SETTINGS)
  recovering ||= settings?.recovering === true
  let folders = cleanFolders(settings?.folders)
  const kept = await state(INDEX, stateRead, saveBackup, protect)
  const cleaned = Array.isArray(kept?.files) ? kept.files.map(cleanRecord).filter(Boolean) : []
  if (kept && (!Array.isArray(kept.files) || !preserves(kept.files, cleaned))) {
    await saveBackup(INDEX)
  }
  // Existing settings without a recorded 0.2.0 decision need a choice even if the old index is missing.
  let needsOnlineConsent = settings?.lookupConsent === 'pending' || (settings?.lookupConsent !== 'answered' && (Boolean(settings) || kept?.reader === 2))
  // A fresh installation records its offline default the first time it saves settings.
  let consentRecorded = !settings || Boolean(settings?.lookupConsent) || needsOnlineConsent
  let online = !needsOnlineConsent && settings?.online === true
  const keepSettings = () => saveState(SETTINGS, { folders, online, ...(consentRecorded ? { lookupConsent: needsOnlineConsent ? 'pending' : 'answered' } : {}), ...(recovering ? { recovering } : {}) })
  // Save the pending decision before a scan can upgrade the old index.
  if (needsOnlineConsent) await keepSettings()
  if (!settings && before) {
    folders = cleanFolders((await loadOr(before))?.folders?.map?.((/** @type {any} */ f) => f?.path ?? f))
    if (folders.length) await keepSettings()
  }
  const foundState = await state(FOUND, stateRead, saveBackup, protect)
  const savedDiscs = foundState?.discs
  const cleanedAnswers = Object.fromEntries(Object.entries(savedDiscs && typeof savedDiscs === 'object' && !Array.isArray(savedDiscs) ? savedDiscs : {}).map(([id, a]) => [id, cleanAnswer(a)]).filter(([, a]) => a))
  if (foundState && (!savedDiscs || typeof savedDiscs !== 'object' || Array.isArray(savedDiscs) || !preserves(savedDiscs, cleanedAnswers))) await saveBackup(FOUND)
  /** What the internet said, by disc. @type {Map<string, Answer>} */
  const answers = /** @type {Map<string, Answer>} */ (new Map(Object.entries(cleanedAnswers)))
  /** The discs whose songs were all asked for. @type {Map<string, Sung>} */
  const sung = new Map(Object.entries(foundState?.sung && typeof foundState.sung === 'object' ? foundState.sung : {}).filter(([, a]) => a && Number.isFinite(a.asked) && typeof a.about === 'string'))
  const wanted = () => new Set(folders.map(pathKey))
  /** @type {FileRecord[]} */
  let files = (kept?.reader === READER || kept?.reader === 2) && Array.isArray(kept.files)
    ? cleaned.filter((/** @type {FileRecord} */ f) => wanted().has(pathKey(f.root))).map((/** @type {FileRecord} */ f) => kept.reader === 2 && f.kind === 'audio' && !f.cloud ? { ...f, unread: true } : f)
    : []
  // Until 0.5.3 an MP3 or a bare AAC that did not say how long it is was estimated from its start, and nothing tells which were.
  if (kept?.lengths !== true) for (const f of files) if (f.tags?.durationMs && (f.tags.codec === 'MP3' || /\.aac$/i.test(f.path))) f.length = 'doubt'
  // Until 0.5.5 how loud a file says it is was not read. The shelf stays as it is while each one is asked.
  if (kept?.gains !== true) for (const f of files) if (f.kind === 'audio' && f.tags) f.gainOwed = true
  /** By folder, what is wrong with it. @type {Map<string, { trouble: Status['folders'][number]['trouble'], closed: number, skipped?: string[] }>} */
  let troubles = new Map()
  /** @type {Status['phase']} */
  let phase = folders.length ? 'ready' : 'new'
  const count = { files: 0, read: 0, total: 0 }
  /** By folder, how far its reading is, while there is something to read in it. @type {Map<string, { read: number, total: number }>} */
  let far = new Map()
  let turn = 0
  let version = 0
  let art = 0
  let songs = 0
  /** The last song whose words were asked for, when it had none. @type {string | null} */
  let silent = null

  /** @type {Album[]} */
  let albums = []
  /** @type {Map<string, import('./model.mjs').Disc>} */
  let discs = new Map()
  /** By folder, how many discs have songs in it. @type {Map<string, number>} */
  let perFolder = new Map()
  /** @type {Map<string, import('./model.mjs').Track>} */
  let tracks = new Map()
  let seen = ''
  /** The discs as their own files say they are. @type {Map<string, import('./model.mjs').Disc>} */
  const own = new Map()
  const hasArt = (/** @type {import('./model.mjs').Disc} */ d) => ({ hasCover: d.cover !== null || Boolean(answers.get(d.id)?.cover), hasDiscArt: Boolean(d.discPictures?.some(Boolean) || (online && answers.get(d.id)?.medium)) })
  function build() {
    const all = buildModel(files).map((d) => {
      own.set(d.id, d)
      return completed(d, answers.get(d.id)?.found ?? null)
    })
    discs = new Map(all.map((d) => [d.id, d]))
    for (const id of own.keys()) if (!discs.has(id)) own.delete(id)
    perFolder = new Map()
    for (const d of all) for (const root of new Set(d.tracks.map((t) => t.file.root))) perFolder.set(root, (perFolder.get(root) ?? 0) + 1)
    tracks = new Map(all.flatMap((d) => d.tracks.map((t) => /** @type {const} */ ([t.id, t]))))
    albums = all.map((d) => ({ id: d.id, title: d.title, artist: d.artist, year: d.year, tracks: d.tracks.length, ...discsOf(d.tracks), ...hasArt(d), ...(d.was ? { was: d.was } : {}) }))
    const now = JSON.stringify(albums.map((a) => ({ ...a, hasCover: true, hasDiscArt: true }))) // a cover or disc art that arrives is shown without starting again
    if (now !== seen) version++
    seen = now
  }
  build()

  /** Where each folder's files are in the list of them all, worked out once for each list. @type {WeakMap<FileRecord[], Map<string, number[]>>} */
  const placed = new WeakMap()
  function byFolder() {
    const known = placed.get(files)
    if (known) return known
    /** @type {Map<string, number[]>} */
    const places = new Map()
    /** @type {Map<string, number[]>} The same by the folder as it is written, so each is made a key once. */
    const written = new Map()
    files.forEach(({ path }, i) => {
      const dir = dirname(path)
      let list = written.get(dir)
      if (!list) {
        const key = pathKey(dir)
        list = places.get(key) ?? []
        places.set(key, list)
        written.set(dir, list)
      }
      list.push(i)
    })
    placed.set(files, places)
    return places
  }
  /**
   * One disc again, whose files said more of their pictures. Going through the whole collection for each case
   * that is seen would hold up everything else.
   * @param {string} id
   */
  function pictureAgain(id) {
    const [was, shown, i] = [own.get(id), discs.get(id), albums.findIndex((a) => a.id === id)]
    if (!was || !shown || i < 0) return
    const places = byFolder()
    const near = foldersOf(was).flatMap((dir) => places.get(dir) ?? []).sort((a, b) => a - b).map((at) => files[at])
    const now = buildModel(near).find((d) => d.id === id)
    if (!now) return // the folders are being gone through, and it is another by now
    const { cover, discPictures } = now
    const next = { ...shown, cover, discPictures }
    own.set(id, shown === was ? next : { ...was, cover, discPictures })
    discs.set(id, next)
    const [before, has] = [albums[i], hasArt(next)]
    if (before.hasCover === has.hasCover && before.hasDiscArt === has.hasDiscArt) return
    albums = albums.with(i, { ...before, ...has })
    art++
  }

  /** What was read as the cases were seen is not all in the index; `since`: from when; `notBefore`: until when it is not tried, after it failed. */
  const late = { owed: false, since: 0, notBefore: 0, rest: REST }
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let later
  async function keep() {
    const { owed } = late
    late.owed = false
    clearTimeout(later)
    try {
      await saveState(INDEX, { reader: READER, lengths: true, gains: true, files })
      Object.assign(late, { notBefore: 0, rest: REST })
    } catch (error) {
      Object.assign(late, { notBefore: performance.now() + late.rest, rest: Math.min(LONGEST, late.rest * 2) })
      if (owed) owe()
      throw error
    }
  }
  /** The index is written once for all that is seen together: a little after the last of it, and now and then while it goes on. */
  function owe() {
    const t = performance.now()
    if (!late.owed) Object.assign(late, { owed: true, since: t })
    clearTimeout(later)
    later = setTimeout(() => void settle(), Math.max(0, late.notBefore - t, Math.min(SHOWN, late.since + REST - t)))
    later.unref()
  }
  /** Writes now what the index still lacks, as when the app closes. It never fails: what cannot be written is tried again later, and only read once more if it never is. */
  async function settle() {
    /** @type {ReturnType<typeof setTimeout> | undefined} */
    let enough
    await Promise.race([
      late.owed ? keep().catch(console.error) : saving.get(pathKey(INDEX)),
      new Promise((resolve) => { enough = setTimeout(resolve, PARTING) })
    ])
    clearTimeout(enough)
  }
  /** Why nothing of a folder can be opened. @param {string} root */
  const unreachable = (root) => {
    const trouble = troubles.get(root)?.trouble
    return trouble === 'away' || trouble === 'closed' ? trouble : null
  }
  const troubleOf = (/** @type {import('./model.mjs').Track} */ { file, codec }) => /** @type {Trouble} */ (file.cloud ? 'cloud_only' : unreachable(file.root) ?? (!PLAYS.has(codec) ? 'format' : file.size === 0 ? 'empty_file' : file.tags?.broken ? 'unreadable' : null))

  /** Opens a file for what it says of itself. @param {FileRecord} f */
  async function readOne(f) {
    try {
      if (f.kind === 'cue') {
        const text = await upTo(f.path, CUE)
        if (text) f.sheet = parseCue(textOf(text))
        delete f.unread
        return
      }
      const had = f.tags?.durationMs
      const { cue, ...tags } = await read(f.path)
      // Only what is said is kept: there can be tens of thousands.
      f.tags = Object.fromEntries(Object.entries(tags).filter(([, v]) => v !== '' && v !== null && v !== false))
      f.artRead = true
      if (cue) f.sheet = parseCue(cue)
      delete f.unread
      delete f.gainOwed
      if (f.tags.durationMs) delete f.length
      else if (had) f.tags.durationMs = had // it was counted, or is still in doubt
    } catch {
      // In use, or its disk is gone: another time.
    }
  }

  /** Goes through the folders again, and reads what is new or changed. Another call leaves this one behind. */
  async function refresh() {
    const mine = ++turn
    const stopped = () => mine !== turn
    if (!folders.length) {
      phase = 'new'
      return
    }
    phase = 'looking'
    Object.assign(count, { files: 0, read: 0, total: 0 })
    far = new Map()
    const old = new Map(files.map((f) => [f.path, f]))
    /** @type {FileRecord[]} */
    const found = []
    /** @type {typeof troubles} */
    const wrong = new Map()
    for (const root of folders) {
      const before = count.files
      const got = await scan(root, { folders, stopped, onFolder: (n) => (count.files = before + n) })
      if (stopped()) return
      // What cannot be seen now is not lost: a disk that is not connected, a folder that does not open.
      const hidden = got.away ? [pathKey(root)] : got.closed.map(pathKey)
      const was = hidden.length ? files.filter((f) => pathKey(f.root) === pathKey(root) && hidden.some((dir) => isIn(pathKey(f.path), dir))) : []
      found.push(...got.files, ...was)
      count.files = before + got.files.length + was.length
      const music = found.some((f) => f.root === root && f.kind === 'audio')
      const shut = got.closed.some((dir) => pathKey(dir) === pathKey(root))
      wrong.set(root, { trouble: got.away ? 'away' : shut ? 'closed' : music ? null : got.closed.length ? 'closed' : 'empty', closed: got.closed.length, ...(got.skipped?.length ? { skipped: got.skipped } : {}) })
    }
    troubles = wrong
    /** @type {FileRecord[]} */
    const toRead = []
    const next = found.map((f) => {
      const was = old.get(f.path)
      if (was && was.root === f.root && was.size === f.size && was.mtime === f.mtime && !was.unread && !was.cloud === !f.cloud) return was
      if (f.kind === 'image' || f.cloud) return f
      f.unread = true
      if (wrong.get(f.root)?.trouble !== 'away') toRead.push(f)
      return f
    })
    const changed = toRead.length > 0 || next.length !== files.length || next.some((f) => !old.has(f.path))
    files = next
    if (toRead.length) phase = 'reading'
    count.total = toRead.length
    for (const { root } of toRead) far.set(root, { read: 0, total: (far.get(root)?.total ?? 0) + 1 })
    let [shown, saved] = [performance.now() - 1500, performance.now()]
    for (let i = 0; i < toRead.length; i += AT_ONCE) {
      const some = toRead.slice(i, i + AT_ONCE)
      await Promise.all(some.map(readOne))
      if (stopped()) return
      count.read = i + some.length
      for (const { root } of some) {
        const its = far.get(root)
        if (its && ++its.read === its.total) far.delete(root)
      }
      // Somebody pulled the cable: the rest of that disk is left for when it is back.
      if (some.every((f) => f.unread)) {
        for (const root of new Set(some.map((f) => f.root))) {
          const why = await whyNot(root)
          if (!why) continue
          wrong.set(root, { trouble: why, closed: 0 })
          far.delete(root)
          for (let k = toRead.length - 1; k >= i + AT_ONCE; k--) if (toRead[k].root === root) toRead.splice(k, 1)
          count.total = toRead.length
        }
      }
      const t = performance.now()
      if (t - shown > 2500) {
        build()
        shown = performance.now() + (performance.now() - t) * 10 // never more than a tenth of the time
      }
      if (t - saved > 20000) {
        await keep()
        saved = performance.now()
      }
    }
    if (changed) {
      build()
      await keep()
    }
    if (!stopped()) {
      phase = 'ready'
      far = new Map()
      turns.again()
      void countLengths().catch(console.error)
      wakeComplete()
    }
  }

  /** The files whose length is to be counted or whose gain is to be read, and those of them that somebody is looking at. @type {Set<FileRecord>} */
  const uncounted = new Set()
  /** @type {Set<FileRecord>} */
  const looked = new Set()
  let counting = false
  /** Whether how long it lasts is not known, and its sound can tell. @param {FileRecord} f */
  const isUncounted = (f) => f.kind === 'audio' && !f.cloud && !f.unread && !f.tags?.broken && PLAYS.has(f.tags?.codec ?? '') && (f.length === 'doubt' || (!f.length && !f.tags?.durationMs))
  /** Whether it was read before anybody asked how loud it is. @param {FileRecord} f */
  const owesGain = (f) => f.gainOwed && !f.cloud && !f.unread
  /**
   * Counts how long the songs last that do not say it, one by one and without haste: a bare one is read whole for it.
   * Those of an older index are asked how loud they are on the way. What comes is kept, so each is done once.
   */
  async function countLengths() {
    uncounted.clear()
    for (const f of files) if (isUncounted(f) || owesGain(f)) uncounted.add(f)
    if (counting || !uncounted.size) return
    counting = true
    try {
      const rest = (/** @type {number} */ ms) => new Promise((resolve) => { setTimeout(resolve, ms).unref?.() })
      await rest(calm)
      let news = false
      let shown = -Infinity
      const show = () => {
        const from = performance.now()
        build()
        art++ // an open case asks for its songs again
        owe()
        news = false
        shown = performance.now() + (performance.now() - from) * 10 // never more than a tenth of the time
      }
      while (uncounted.size) {
        const [f] = looked.size ? looked : uncounted
        looked.delete(f)
        if (!uncounted.has(f)) continue
        const from = performance.now()
        try {
          if (!(await place(f)).missing) {
            const said = f.length === 'doubt' || f.gainOwed ? await read(f.path) : null
            if (f.gainOwed) {
              delete f.gainOwed
              if (said?.gain) f.tags = { ...f.tags, gain: said.gain }
              owe()
            }
            if (isUncounted(f)) {
              // Most of those in doubt do say it, at their start.
              const durationMs = (f.length === 'doubt' ? said?.durationMs : null) || await countLength(f.path)
              f.tags = { ...f.tags, durationMs }
              if (durationMs) delete f.length
              else f.length = 'none'
              news = true
            }
          }
        } catch {
          // In use, or its disk is gone: another time.
        }
        uncounted.delete(f)
        if (news && performance.now() - shown > SHOWN) show()
        await rest(Math.min(calm, Math.max(BREATH / 10, performance.now() - from))) // half of the time is for everybody else
      }
      if (news) show()
    } finally {
      counting = false
      looked.clear()
    }
    wakeComplete()
  }

  /** The bytes' own path, or why they must not be asked for: opening a file that is only in the cloud would download it. @param {FileRecord} f @returns {Promise<{ size: number, missing: string | null }>} */
  async function place(f) {
    if (f.cloud) return { size: 0, missing: 'cloud_only' }
    const gone = async () => ({ size: 0, missing: (await whyNot(f.root)) ?? 'file_gone' })
    if (await isStray(f.path, folders)) return gone() // it was something else when it was found
    const info = await stat(f.path).catch((error) => /** @type {{ code?: string }} */ ({ code: error.code }))
    if (!('size' in info)) return isShut(info.code) ? { size: 0, missing: 'closed' } : gone()
    if (info.size > 0 && info.blocks === 0 && !f.sure) return { size: 0, missing: 'cloud_only' }
    return { size: info.size, missing: null }
  }

  /** What a track's own files say: the .lrc beside it, or the file itself. @param {import('./model.mjs').Track} track */
  const ownLyrics = async ({ file: { path } }) => await besides(path.replace(/\.[^.\\/]+$/, '.lrc')).catch(() => null) ?? await readLyrics(path).catch(() => null)

  /** The words in a file of their own. @param {string} path */
  async function besides(path) {
    if (await isStray(path, folders)) return null
    const { size, blocks } = await stat(path)
    // Only in the cloud, opening it would download it. The smallest ones take no room of their own either.
    if (blocks === 0 && size > 1024) return null
    const text = await upTo(path, MOST.bytes)
    return text && lyricsIn(textOf(text))
  }

  /** Aborts any in-flight or queued online lookup the moment lookups are switched off or stopped. */
  let onlineAbort = new AbortController()
  /** Where the internet is asked for the words of a track, once it is told where; and until when it is not asked, after it did not answer. @type {import('./lrclib.mjs').Source | null} */
  let source = null
  let quiet = 0
  /** What is said of a song when its words are asked for. Names that came only from file or folder names never leave this PC. @param {import('./model.mjs').Track} track @param {import('./model.mjs').Disc | undefined} disc */
  function askOf(track, disc) {
    const tags = track.file.tags
    return {
      title: track.taggedTitle ? (track.lookupTitle ?? track.title) : '',
      artist: tags?.artist || tags?.albumArtist || (disc?.tagged?.artist ? disc.artist : ''),
      album: tags?.album || (disc?.tagged?.title ? disc.title : ''),
      seconds: track.seconds
    }
  }
  const songKey = (/** @type {ReturnType<typeof askOf>} */ ask) => JSON.stringify([ask.artist, ask.title, ask.album, Math.round(ask.seconds)].map((x) => String(x).toLowerCase()))
  const songFile = (/** @type {ReturnType<typeof askOf>} */ ask) => join(SUNG, `${createHash('sha1').update(songKey(ask)).digest('hex')}.json`)
  /** The words kept of a song; null, nobody had them; undefined, they are still to be asked for. @param {string} file @returns {Promise<import('./lyrics.mjs').Lyrics | null | undefined>} */
  async function keptSong(file) {
    const was = await loadOr(file)
    const kept = was?.found
    if (Array.isArray(kept?.lines) && kept.lines.every((/** @type {unknown} */ l) => typeof l === 'string') && (kept.times === null || (Array.isArray(kept.times) && kept.times.length === kept.lines.length && kept.times.every(Number.isFinite)))) return { lines: kept.lines, times: kept.times }
    return was && Date.now() - Number(was.asked) < AGAIN ? null : undefined
  }
  /** The songs being asked for now, by where they will be kept: nobody asks twice. @type {Map<string, Promise<import('./lyrics.mjs').Lyrics | null>>} */
  const singing = new Map()
  /** Asks for the words of a song and keeps them, or that there are none. @param {ReturnType<typeof askOf>} ask @param {string} file @param {AbortSignal} signal */
  function askSong(ask, file, signal) {
    const asking = singing.get(file) ?? (async () => {
      const got = await /** @type {import('./lrclib.mjs').Source} */ (source)(ask, signal)
      if (!online || signal.aborted) throw new Away('cancelled')
      const found = got && bestOf([...(got.synced ? [{ text: got.synced }] : []), ...(got.plain ? [{ text: got.plain }] : [])])
      await mkdir(SUNG, { recursive: true })
      await save(file, { asked: Date.now(), found })
      return found
    })().finally(() => singing.delete(file))
    singing.set(file, asking)
    return asking
  }
  /**
   * The words of a track that its own files do not have, from the internet when that is turned on: kept in the app's own folder,
   * so each track is asked about once (what was not found, again after a month). Nothing is written next to the music.
   * @param {import('./model.mjs').Track} track @returns {Promise<import('./lyrics.mjs').Lyrics | null>}
   */
  async function fromAway(track) {
    const signal = onlineAbort.signal
    if (!online || signal.aborted) return null
    const ask = askOf(track, [...discs.values()].find((d) => d.tracks.includes(track)))
    if (!source || !askable(ask)) return null
    const file = songFile(ask)
    const kept = await keptSong(file)
    if (!online || signal.aborted) return null
    if (kept !== undefined) return kept
    if (Date.now() < quiet) return null
    try {
      return await askSong(ask, file, signal)
    } catch (error) {
      if (!online || signal.aborted) return null
      if (!(error instanceof Away)) console.error(error)
      quiet = Date.now() + 30000 // without internet nobody is asked for a while
      return null
    }
  }

  /** The folders that were out of reach the last time they were looked at. A folder can also be `closed` and be reached: Windows lets it be seen and not gone through. @type {Set<string>} */
  const lost = new Set()
  /** Looks whether each folder is still there: one that went says so at once, and one that is back is gone through again. */
  async function look() {
    for (const root of folders) {
      const why = await whyNot(root) // a network folder can take long to say no
      if (phase !== 'ready' || !folders.includes(root)) return
      const was = troubles.get(root)?.trouble
      if (why) {
        lost.add(root)
        if (was !== why) troubles.set(root, { trouble: why, closed: 0 })
      } else if (lost.delete(root) || was === 'away') {
        troubles.delete(root)
        return refresh()
      }
    }
  }

  /** How much later it is than the clock says: only where the rests are pretended. */
  let ahead = 0
  const turns = createTurns(() => Date.now() + ahead)
  /** Has the lookups see what there is to do now. */
  let wakeComplete = () => {}
  /** Whether anybody can be asked for what is on the discs, while the lookups go on; null when they do not. @type {{ media: boolean } | null} */
  let lookups = null

  /** Works it out once for each disc: they are gone through at every step. @param {(disc: import('./model.mjs').Disc) => string} how */
  const once = (how) => {
    /** @type {WeakMap<import('./model.mjs').Disc, string>} */
    const kept = new WeakMap()
    return (/** @type {import('./model.mjs').Disc} */ disc) => {
      const about = kept.get(disc) ?? how(disc)
      kept.set(disc, about)
      return about
    }
  }
  /** What a disc is asked about by: when it changes, the answer is another. */
  const aboutOf = once((d) => `${d.artist}|${d.title}|${d.tracks.map((t) => `${Math.round(t.seconds)}:${t.file.tags?.releaseId ?? ''}`).join(' ')}|${Object.values(lacks(d)).map(Number).join('')}`)
  /** The songs whose words can be asked for. Of a whole disc in one file, nobody knows whose they are. @param {import('./model.mjs').Disc} disc */
  const songsOf = (disc) => disc.tracks.flatMap((track) => {
    const ask = askOf(track, disc)
    return track.from === undefined && askable(ask) ? [{ track, ask }] : []
  })
  /** The same for the words of its songs, of a disc as it is once completed; empty, there is none to ask for. */
  const songsAbout = once((d) => {
    const all = songsOf(d).map(({ track, ask }) => `${songKey(ask)}${track.file.cloud ? ' away' : ''}`)
    return all.length ? createHash('sha1').update(all.join('\n')).digest('hex').slice(0, 16) : ''
  })
  /** When a disc's own art is to be asked for: never checked, checked before release-group CD validation, or not found a month ago. @param {Answer | undefined} was */
  const mediumDue = (was) => !was?.mediumChecked || (was.mediumVersion ?? 1) < MEDIUM_VERSION ? 0 : was.medium ? Infinity : (was.mediumAsked ?? was.asked) + AGAIN

  /** What is left to look up, from what is known and nothing else: so it goes on where it was whenever it is asked, and a new disc is in it by itself. */
  function survey() {
    const now = Date.now()
    /** @type {import('./turns.mjs').Owed[][]} */
    const owed = [[], []]
    const left = { names: 0, art: 0, lyrics: 0 }
    let [asking, due] = [0, Infinity]
    if (online && phase === 'ready' && lookups) for (const d of own.values()) {
      if (d.tracks.some((t) => t.file.unread || (uncounted.has(t.file) && isUncounted(t.file)))) continue
      const was = answers.get(d.id)
      const missing = lacks(d)
      const isDue = (/** @type {number} */ when) => {
        if (when > now) due = Math.min(due, when)
        return when <= now
      }
      const known = !wants(d) || was?.about === aboutOf(d)
      const names = !known || (wants(d) && !was?.found && isDue((was?.asked ?? 0) + AGAIN))
      const cover = !names && wants(d) && missing.cover && Boolean(was?.found) && !was?.cover && isDue(was?.coverOwed ? 0 : (was?.coverAsked ?? was?.asked ?? 0) + AGAIN)
      const localFaces = d.discPictures ?? []
      const completeLocally = Array.from({ length: Math.min(discsOf(d.tracks).discs, 2) }, (_, i) => localFaces[i]).every(Boolean)
      const art = lookups.media && !completeLocally && isDue(mediumDue(was))
      const disc = discs.get(d.id)
      const about = source && disc && troubles.get(d.tracks[0].file.root)?.trouble !== 'away' ? songsAbout(disc) : ''
      const had = sung.get(d.id)
      const lyrics = about !== '' && (had?.about !== about || (had.missing && isDue(had.asked + AGAIN)))
      if (!names && !cover && !art && !lyrics) continue
      asking++
      left.names += Number(names || cover)
      left.art += Number(art)
      left.lyrics += Number(lyrics)
      /** @type {import('./turns.mjs').Kind[]} */
      const kinds = []
      if (names) kinds.push('names')
      if (cover) kinds.push('cover')
      if (art && !names) kinds.push('art') // which edition it is comes with its names
      if (lyrics && !(names && (missing.names || missing.artist))) kinds.push('lyrics')
      owed[missing.names ? 0 : 1].push({ id: d.id, kinds })
    }
    return { owed: owed.flat(), left, asking, due }
  }
  const howLookupsGo = () => {
    const { owed, left, asking } = survey()
    return { left, asking, lookups: turns.state(owed) }
  }

  /** Adds to what is known of a disc. @param {import('./model.mjs').Disc} disc @param {Partial<Answer>} what */
  const learn = (disc, what) => void answers.set(disc.id, { asked: Date.now(), about: aboutOf(disc), found: null, cover: false, ...answers.get(disc.id), ...what })

  /**
   * Looks for what the files do not say, for as long as the program is open and lookups are on. What fails is left for later, and the rest goes on.
   * @param {Omit<ReturnType<typeof import('./online.mjs').createOnline>, 'medium' | 'media'> & Partial<Pick<ReturnType<typeof import('./online.mjs').createOnline>, 'medium' | 'media'>>} out @param {{ wait?: (ms: number) => Promise<void> }} [how]
   * @returns {() => Promise<void>} to stop: it settles when the lookups have ended, and nothing more of theirs is written
   */
  function complete(out, { wait } = {}) {
    let on = true
    const mine = { media: Boolean(out.medium || out.media) }
    lookups = mine
    let woken = false
    /** Ends the rest. */
    let rouse = () => {}
    const wake = () => {
      woken = true
      rouse()
    }
    wakeComplete = wake
    /** Until then, or until something changes. @param {number} ms */
    const rest = async (ms) => {
      if (woken) return
      /** @type {ReturnType<typeof setTimeout> | undefined} */
      let timer
      await new Promise((resolve) => {
        rouse = () => resolve(undefined)
        if (!Number.isFinite(ms)) return
        const [delay, from] = [Math.min(ms, LONG_WAIT), Date.now()]
        if (wait) {
          void wait(delay).then(() => {
            ahead += Math.max(0, delay - (Date.now() - from))
            resolve(undefined)
          })
        } else {
          timer = setTimeout(resolve, delay)
          timer.unref()
        }
      })
      clearTimeout(timer)
    }
    const breath = () => (wait ? wait(BREATH) : new Promise((resolve) => void setTimeout(resolve, BREATH).unref()))

    /** What is known changed and is not saved yet; `news`: and it can be seen. */
    let [unsaved, news] = [false, false]
    let shown = performance.now()
    let every = SHOWN
    const show = async () => {
      const from = performance.now()
      if (news) {
        build()
        art++
      }
      ;[unsaved, news] = [false, false]
      try {
        await saveState(FOUND, { discs: Object.fromEntries(answers), sung: Object.fromEntries(sung) })
      } catch (error) {
        unsaved = true
        throw error
      }
      shown = performance.now()
      every = Math.max(SHOWN, (shown - from) * SHARE)
    }

    /** What each kind of turn does. It throws when it did not come, and then nothing is learnt. @type {Record<import('./turns.mjs').Kind, (disc: import('./model.mjs').Disc, signal: AbortSignal) => Promise<void>>} */
    const does = {
      async names(disc, signal) {
        const was = answers.get(disc.id)
        // A new search can fail even though an earlier version saved a good answer.
        const found = await identify(disc, asker(disc.id, signal)) ?? was?.found ?? null
        halt(signal)
        const cover = Boolean(was?.cover && found && found.group === was.found?.group)
        learn(disc, { asked: Date.now(), about: aboutOf(disc), found, cover, coverOwed: Boolean(found && !cover && lacks(disc).cover) })
        news ||= Boolean(found)
      },
      async cover(disc, signal) {
        const bytes = await out.picture(answers.get(disc.id)?.found?.art ?? [], signal)
        halt(signal)
        if (bytes) {
          await mkdir(COVERS, { recursive: true })
          await saveBytes(join(COVERS, disc.id), bytes)
        }
        learn(disc, { cover: Boolean(bytes), coverOwed: false, coverAsked: Date.now() })
        news ||= Boolean(bytes)
      },
      async art(disc, signal) {
        const ask = asker(disc.id, signal)
        const was = answers.get(disc.id)
        const ids = [...new Set(disc.tracks.flatMap((t) => {
          const id = t.file.tags?.releaseId
          return id && /^[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}$/i.test(id) ? [id.toLowerCase()] : []
        }))]
        const tagged = ids.length === 1 ? ids[0] : undefined
        // When something else was missing too, who it is was asked just before.
        const found = was?.found ?? (tagged || wants(disc) ? null : await identify(disc, ask, true))
        halt(signal)
        // Look up CD disc art from the matched release first, then other CD editions in its release group.
        const oldPositive = Boolean(was?.medium && (was.mediumVersion ?? 1) < MEDIUM_VERSION)
        // Version 1 only fetched the matched release; later versions could save a sibling whose source was not recorded.
        const { media: [medium = null, second = null], matchedNonCd } = await findDiscArt(disc, { tagged, found }, ask, async (release, most, meta) => {
          halt(signal)
          if (out.media) return out.media(release, most, signal, meta)
          const one = await out.medium?.(release, signal)
          return one ? [one] : []
        }, { oldSource: oldPositive && (was?.mediumVersion ?? 1) < 2 ? (tagged ?? was?.found?.release ?? null) : null })
        halt(signal)
        const got = Boolean(medium || second)
        // Keep each old face until a replacement arrives or its source is known not to be a CD.
        const goes = oldPositive && matchedNonCd
        const faces = /** @type {const} */ ([[join(MEDIA, disc.id), medium], [join(MEDIA, `${disc.id}.2`), second]])
        if (got) await mkdir(MEDIA, { recursive: true })
        for (const [file, bytes] of faces) {
          if (bytes) await saveBytes(file, bytes)
          else if (goes) await rm(file, { force: true })
        }
        learn(disc, { found, mediumChecked: true, mediumVersion: MEDIUM_VERSION, medium: got || (oldPositive && !goes), mediumAsked: Date.now() })
        news ||= got || goes || Boolean(found && !was?.found)
      },
      async lyrics({ id }, signal) {
        const disc = discs.get(id)
        if (!disc) return
        const about = songsAbout(disc)
        let missing = false
        /** @type {unknown} */
        let failed = null
        for (const { track, ask } of songsOf(disc)) {
          halt(signal)
          const file = songFile(ask)
          const kept = await keptSong(file)
          if (kept !== undefined) {
            missing ||= !kept
            continue
          }
          const lies = (await place(track.file)).missing
          if (lies === 'away') throw new Away('its disk is not there')
          if (lies) {
            missing = true
            continue
          }
          if (await ownLyrics(track)) {
            await breath() // nobody was asked, so nothing else holds this back
            continue
          }
          halt(signal)
          try {
            const found = await askSong(ask, file, signal)
            missing ||= !found
            if (found && silent === track.id) {
              silent = null
              songs++
            }
          } catch (error) {
            if (!(error instanceof Away) || error.why || signal.aborted) throw error
            failed = error
          }
        }
        if (failed) throw failed
        sung.set(id, { asked: Date.now(), about, missing })
      }
    }
    const halt = (/** @type {AbortSignal} */ signal) => {
      if (!on || !online || signal.aborted) throw new Away('cancelled')
    }
    /** What MusicBrainz answered of the discs that are not done yet, so that one that fails half way goes on from there. @type {Map<string, Map<string, any>>} */
    const answered = new Map()
    /** @param {string} id the disc's @param {AbortSignal} signal */
    const asker = (id, signal) => async (/** @type {string} */ path) => {
      halt(signal)
      const kept = answered.get(id) ?? new Map()
      if (kept.has(path)) return kept.get(path)
      const answer = await out.ask(path, signal, () => turns.refused('musicbrainz'))
      answered.delete(id)
      answered.set(id, kept.set(path, answer))
      if (answered.size > ANSWERED) answered.delete([...answered.keys()][0])
      return answer
    }

    /** What goes on now, in each of the places there are. @type {(import('./turns.mjs').Job | null)[]} */
    const going = SIDE_BY_SIDE.map(() => null)
    // One disc is in one place at a time, but for its lyrics, which nothing else touches.
    const isBusy = (/** @type {import('./turns.mjs').Job} */ job) => going.some((other) => other?.id === job.id && (other.kind === 'lyrics') === (job.kind === 'lyrics'))
    /** @param {number} at @param {import('./turns.mjs').Job} job */
    async function go(at, job) {
      const [disc, signal] = [own.get(job.id), onlineAbort.signal]
      try {
        if (!disc) return
        await does[job.kind](disc, signal)
        turns.came(job)
        if (job.kind !== 'lyrics') answered.delete(job.id)
        unsaved = true
      } catch (error) {
        if (!on || !online || signal.aborted) return
        if (!(error instanceof Away)) console.error(error)
        turns.lost(job, error instanceof Away ? error : undefined)
      } finally {
        going[at] = null
        wake()
      }
    }

    const run = async () => {
      let refused = REST
      /** @type {ReturnType<typeof setTimeout> | undefined} */
      let soon
      while (on) {
        woken = false
        const { owed, due } = survey()
        for (const [at, kinds] of SIDE_BY_SIDE.entries()) {
          if (going[at]) continue
          const job = turns.next(owed, kinds, isBusy)
          if (!job) continue
          going[at] = job
          void go(at, job)
        }
        const idle = going.every((job) => !job)
        clearTimeout(soon)
        if (unsaved) {
          const left = shown + every - performance.now()
          if (idle || left <= 0) {
            try {
              await show()
              refused = REST
            } catch (error) {
              // Windows can hold a file for a while. What was found is kept here, and saved after a rest.
              console.error(error)
              await rest(refused)
              refused = Math.min(LONGEST, refused * 2)
            }
            continue
          }
          soon = setTimeout(wake, left)
          soon.unref()
        }
        // What nobody has begun waits for its time; what goes on wakes this when it ends.
        const open = owed.map(({ id, kinds }) => ({ id, kinds: kinds.filter((kind) => SIDE_BY_SIDE.some((some, at) => !going[at] && some.includes(kind))) }))
        await rest(Math.max(0, Math.min(turns.soonest(open, isBusy), due - Date.now())))
      }
      clearTimeout(soon)
    }
    const ended = run().catch(console.error).then(async () => {
      while (going.some(Boolean)) {
        woken = false
        await rest(Infinity)
      }
      if (online || unsaved) await show().catch(console.error)
    })
    return () => {
      on = false
      if (lookups === mine) lookups = null
      onlineAbort.abort()
      onlineAbort = new AbortController()
      wake()
      return ended
    }
  }

  /** Old indexes are upgraded only as a case is viewed, never by rereading the whole collection at startup. */
  const upgrading = /** @type {Map<string, Promise<void>>} */ (new Map())
  /** The files being opened for their pictures: a cover and a disc asked for together open each once. @type {Map<FileRecord, Promise<boolean>>} */
  const opening = new Map()
  /** Opens a file of an old index for its pictures. @param {FileRecord} f @returns {Promise<boolean>} whether they are others than it had */
  function reopen(f) {
    const going = opening.get(f)
    if (going) return going
    const pictures = () => JSON.stringify([f.tags?.picture ?? null, f.tags?.discPicture ?? null])
    const work = (async () => {
      const before = pictures()
      await readOne(f)
      if (f.artRead) owe()
      return before !== pictures()
    })().finally(() => opening.delete(f))
    opening.set(f, work)
    return work
  }
  /** @param {string} id @param {number} number */
  async function upgradeArt(id, number) {
    const key = `${id}:${number}`
    const prior = upgrading.get(key)
    if (prior) return prior
    const work = (async () => {
      const album = discs.get(id)
      if (!album || album.discPictures?.[number - 1]) return
      let changed = false
      for (const track of album.tracks.filter((t) => t.disc === number)) {
        const f = track.file
        if (f.artRead || f.cloud || (await place(f)).missing) continue
        if (await reopen(f)) changed = true
        if (f.tags?.discPicture) break
      }
      if (changed) pictureAgain(id)
    })()
    upgrading.set(key, work)
    try { await work } finally { upgrading.delete(key) }
  }

  return {
    get albums() {
      return albums
    },
    /** The disk a cover is read from, so one that stops answering does not hold up the others. */
    coverSource: (/** @type {string} */ id, /** @type {boolean} */ medium) => medium ? discs.get(id)?.discPictures?.find(Boolean)?.file.root ?? data : discs.get(id)?.cover?.file.root ?? data,
    /** The page retries covers it drew blank when a slow disk starts answering again. */
    coverReadRecovered: () => { art++ },
    /** The cover's bytes, or null when there is none on this PC. @param {string} id */
    async cover(id) {
      let from = discs.get(id)?.cover
      // When this file's picture was only the disc's, the next one's takes its place: that is looked at too.
      while (from?.picture && !from.file.artRead && !(await place(from.file)).missing) {
        if (await reopen(from.file)) pictureAgain(id)
        if (!from.file.artRead) break
        from = discs.get(id)?.cover
      }
      if (!from && answers.get(id)?.cover) {
        const bytes = await picture(join(COVERS, id)).catch(() => null)
        const type = bytes && imageDimensions(bytes) && imageType(bytes)
        return type ? { bytes, type } : null
      }
      if (!from || (await place(from.file)).missing) return null
      const bytes = from.picture ? await readPicture(from.file.path, from.picture) : await picture(from.file.path)
      const type = bytes && imageDimensions(bytes) && imageType(bytes)
      return type ? { bytes, type } : null
    },
    /** The disc's own art: what the files bring, always; what was looked up, while lookups are on. The second disc's, when the case has two and there is an image of it, else none. @param {string} id @param {number} [disc] 1 or 2 */
    async discArt(id, disc = 1) {
      await upgradeArt(id, disc)
      const local = discs.get(id)?.discPictures?.[disc - 1]
      if (local) {
        if ((await place(local.file)).missing) return null
        const bytes = local.picture ? await readPicture(local.file.path, local.picture).catch(() => null) : await picture(local.file.path).catch(() => null)
        const type = bytes && imageDimensions(bytes) && imageType(bytes)
        return type ? { bytes, type } : null
      }
      if (!discs.has(id) || !online) return null
      const was = answers.get(id)
      // One that is to be looked at again is shown as it was meanwhile.
      if (!was?.medium || mediumDue(was) <= Date.now()) turns.glance(id)
      if (!was?.medium) return null
      const bytes = await picture(join(MEDIA, disc === 2 ? `${id}.2` : id)).catch(() => null)
      const type = bytes && imageDimensions(bytes) && imageType(bytes)
      return type ? { bytes, type } : null
    },
    /** An album's tracks, in the disc's order. @param {string} id @returns {Track[]} */
    tracks: (id) => (discs.get(id)?.tracks ?? []).map((t) => (uncounted.has(t.file) && looked.add(t.file), { id: t.id, title: t.title, seconds: t.file.length === 'doubt' ? 0 : t.seconds, codec: t.codec, disc: t.disc, number: t.number, trouble: troubleOf(t), ...finer(t.file.tags), ...(t.from === undefined ? {} : { from: t.from, to: t.to }), ...(t.file.tags?.gain ? { gain: t.file.tags.gain } : {}) })),
    /** Where a track is, its size and its kind, or why it cannot sound. Only ids of the collection have a place. @param {string} id */
    async audio(id) {
      const track = tracks.get(id)
      if (!track) return null
      const { size, missing } = await place(track.file)
      return { path: track.file.path, size, type: TYPES[track.codec] ?? 'application/octet-stream', missing: missing ?? (!size ? 'empty_file' : PLAYS.has(track.codec) ? null : 'format') }
    },
    /**
     * The words of a track, from the .lrc beside it or from its own file: read when they are asked for, and not kept.
     * @param {string} id @returns {Promise<import('./lyrics.mjs').Lyrics | null>}
     */
    async lyrics(id) {
      const track = tracks.get(id)
      if (!track || track.from !== undefined || (await place(track.file)).missing) return null // of a whole disc in one file, nobody knows whose they are
      const own = await ownLyrics(track)
      silent = null
      if (own || !online || !source) return own // what the files have always wins
      const found = await fromAway(track)
      silent = found ? null : id
      return found
    },
    /** Where the words are asked for when a track has none, as long as the internet option is on. @param {import('./lrclib.mjs').Source} from */
    useLyrics(from) {
      source = from
      wakeComplete()
    },
    /** @returns {Status} */
    status: () => ({ needsOnlineConsent, phase, ...count, discs: albums.length, version, art, online, ...howLookupsGo(), songs, ...(recovering ? { recovering } : {}), folders: folders.map((path) => ({ path, trouble: null, closed: 0, ...troubles.get(path), discs: perFolder.get(path) ?? 0, ...(far.has(path) ? { reading: { .../** @type {{ read: number, total: number }} */ (far.get(path)) } } : {}) })) }),
    /** Where there may be music, to choose from. */
    find: () => find(),
    refresh,
    /** The person asks for it again: what is being read is not begun twice. */
    again() {
      if (phase !== 'looking' && phase !== 'reading') void refresh()
    },
    settle,
    look,
    complete,
    /** The discs somebody is looking at or listening to, from the first: they are looked up before the others. @param {unknown} ids */
    first(ids) {
      if (Array.isArray(ids) && turns.look(ids.filter((id) => discs.has(id)))) wakeComplete()
    },
    /** There is a connection again: what waited for one goes on now. */
    connected() {
      quiet = 0
      turns.again()
      wakeComplete()
    },
    /** Whether what is missing may be looked for on the internet. @param {boolean} on */
    async setOnline(on) {
      if (on === online && !needsOnlineConsent) return
      if (needsOnlineConsent) { needsOnlineConsent = false; consentRecorded = true }
      online = on
      if (!on) {
        onlineAbort.abort()
        onlineAbort = new AbortController()
      } else {
        turns.again()
        wakeComplete()
      }
      await keepSettings()
      build()
      art++
    },
    /** Keeps looking, for as long as the program is open. @param {number} [every] milliseconds */
    watch(every = 3000) {
      let on = true
      let paused = false
      let looking = false
      /** @type {ReturnType<typeof setTimeout> | null} */
      let timer = null
      const clear = () => {
        if (timer === null) return
        clearTimeout(timer)
        timer = null
      }
      const run = async () => {
        if (!on || paused || looking) return
        looking = true
        try {
          await look().catch(console.error)
        } finally {
          looking = false
          if (on && !paused) next()
        }
      }
      const next = () => {
        clear()
        if (!on || paused || looking) return
        timer = setTimeout(() => {
          timer = null
          void run()
        }, every)
        timer.unref()
      }
      next()
      const stop = () => {
        on = false
        clear()
      }
      return Object.assign(stop, {
        pause() {
          paused = true
          clear()
        },
        resume() {
          if (!on || !paused) return
          paused = false
          clear()
          void run()
        }
      })
    },
    /** @param {unknown} said @param {boolean} [recovered] the person chose them, seeing the list */
    async setFolders(said, recovered = false) {
      folders = cleanFolders(said)
      if (recovered && !protectedFiles.has(pathKey(SETTINGS))) recovering = false
      await keepSettings()
      const keeps = wanted()
      files = files.filter((f) => keeps.has(pathKey(f.root)))
      troubles = new Map([...troubles].filter(([root]) => keeps.has(pathKey(root))))
      build()
      await keep()
      void refresh()
    }
  }
}
/** @typedef {Awaited<ReturnType<typeof openLibrary>>} Library */
