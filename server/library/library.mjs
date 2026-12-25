// The person's own collection: which folders it is in, what was read of them, and keeping it from one
// day to the next. The music is only read. What is written goes to the app's own folder: the folders
// chosen, and the index, so the next time it opens at once and only what changed is read.
import { createHash, randomBytes } from 'node:crypto'
import { mkdir, open, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import { isAbsolute, join, normalize } from 'node:path'
import { imageDimensions, imageType } from '../images.mjs'
import { parseCue, textOf } from './cue.mjs'
import { completed, findDiscArt, identify, lacks, wants } from './identify.mjs'
import { askable } from './lrclib.mjs'
import { bestOf, lyricsIn, MOST } from './lyrics.mjs'
import { buildModel, discsOf, isIn, pathKey } from './model.mjs'
import { Away } from './online.mjs'
import { PLAYS } from './same.mjs'
import { findFolders, isStray, isThere, scanFolder } from './scan.mjs'
import { readLyrics, readPicture, readTags } from './tags.mjs'

/**
 * @typedef {import('./model.mjs').FileRecord} FileRecord
 * @typedef {{ id: string, title: string, artist: string, year: number | null, tracks: number, discs?: number, discTracks?: number[], hasCover: boolean, hasDiscArt?: boolean }} Album
 *   `discs`: how many CDs the one case holds (one when missing); `discTracks`: how many tracks each has, only where there is more than one
 * @typedef {'cloud_only' | 'away' | 'format' | 'empty_file' | 'unreadable' | null} Trouble why a track cannot sound
 * @typedef {{ id: string, title: string, seconds: number, codec: string, disc: number, number: number | null, trouble: Trouble, from?: number, to?: number }} Track
 * @typedef {{ needsOnlineConsent: boolean, phase: 'new' | 'looking' | 'reading' | 'ready', files: number, read: number, total: number, discs: number, version: number, art: number, online: boolean, asking: number,
 *   folders: { path: string, trouble: 'away' | 'closed' | 'empty' | null, closed: number, skipped?: string[] }[] }} Status
 *   `new`: no folders chosen yet; `files`: found so far; `read` of `total`: how many were opened for their names; `version` changes with the discs;
 *   `art`: changes when a cover or a track's name is found; `online`: whether they may be looked for; `asking`: how many discs are still to be asked about
 * @typedef {{ asked: number, about: string, found: import('./identify.mjs').Found | null, cover: boolean, mediumChecked?: boolean, mediumVersion?: number, medium?: boolean }} Answer about one disc
 */

const READER = 3 // what the reader finds in a file; another number reads all again
const MEDIUM_VERSION = 2 // release-group CD disc art lookup: discs checked under an older version without art get one new look
const AT_ONCE = 6 // files read at the same time
/** @type {Record<string, string>} */
const TYPES = { FLAC: 'audio/flac', MP3: 'audio/mpeg', AAC: 'audio/mp4', ALAC: 'audio/mp4', Vorbis: 'audio/ogg', Opus: 'audio/ogg', WAV: 'audio/wav', AIFF: 'audio/aiff' }

const LARGEST = 64 << 20 // bytes of a picture
const CUE = 1 << 18 // and of a sheet
const AGAIN = 30 * 86400000 // what was not found is asked about again after a month
const LONG_WAIT = 2000000000 // under 2^31 ms so setTimeout never overflows
const REST = 30000 // the first wait when nobody answers; each one after it is twice as long
const LONGEST = 30 * 60000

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
  for (const key of ['cloud', 'sure', 'unread']) if (key in out && typeof out[key] !== 'boolean') delete out[key]
  if (f.tags !== undefined) {
    if (!f.tags || typeof f.tags !== 'object' || Array.isArray(f.tags)) delete out.tags
    else {
      const tags = { ...f.tags }
      for (const key of ['codec', 'title', 'artist', 'albumArtist', 'album', 'cue', 'releaseId']) if (key in tags && typeof tags[key] !== 'string') delete tags[key]
      for (const key of ['number', 'disc', 'year', 'sampleRate', 'channels', 'bits', 'durationMs']) if (key in tags && tags[key] !== null && !Number.isFinite(tags[key])) delete tags[key]
      for (const key of ['compilation', 'broken']) if (key in tags && typeof tags[key] !== 'boolean') delete tags[key]
      const p = tags.picture
      if (p && (typeof p !== 'object' || Array.isArray(p) || !(p.packed === true || (Number.isSafeInteger(p.offset) && p.offset >= 0 && Number.isSafeInteger(p.length) && p.length >= 0)))) delete tags.picture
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
  for (const key of ['cover', 'medium', 'mediumChecked']) if (key in out && typeof out[key] !== 'boolean') delete out[key]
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
 * @param {{ data?: string, before?: string, scan?: typeof scanFolder, find?: typeof findFolders, read?: typeof readTags, stateRead?: (path: string) => Promise<string>, stateBackup?: (path: string) => Promise<void> }} [how]
 *   `before`: an index of B-Side's, whose folders are taken when none were ever chosen
 */
export async function openLibrary({ data = dataFolder(), before, scan = scanFolder, find = findFolders, read = readTags, stateRead = (path) => readFile(path, 'utf8'), stateBackup = backup } = {}) {
  const [SETTINGS, INDEX, FOUND, COVERS, MEDIA, SUNG] = ['settings.json', 'library.json', 'found.json', 'covers', 'media', 'lyrics'].map((name) => join(data, name))
  await mkdir(data, { recursive: true })
  const protectedFiles = new Set()
  const protect = (/** @type {string} */ path, /** @type {unknown} */ error) => { protectedFiles.add(pathKey(path)); console.error(`Cannot preserve ${path}; leaving it unchanged`, error) }
  const saveBackup = async (/** @type {string} */ path) => { try { await stateBackup(path) } catch (error) { protect(path, error) } }
  const saveState = (/** @type {string} */ path, /** @type {unknown} */ value) => protectedFiles.has(pathKey(path)) ? Promise.resolve() : save(path, value)
  const settings = await state(SETTINGS, stateRead, saveBackup, protect)
  if (settings && (('folders' in settings && (!Array.isArray(settings.folders) || settings.folders.some((/** @type {any} */ p) => typeof p !== 'string'))) || ('online' in settings && typeof settings.online !== 'boolean') || ('lookupConsent' in settings && !['pending', 'answered'].includes(settings.lookupConsent)))) await saveBackup(SETTINGS)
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
  const keepSettings = () => saveState(SETTINGS, { folders, online, ...(consentRecorded ? { lookupConsent: needsOnlineConsent ? 'pending' : 'answered' } : {}) })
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
  const wanted = () => new Set(folders.map(pathKey))
  /** @type {FileRecord[]} */
  let files = (kept?.reader === READER || kept?.reader === 2) && Array.isArray(kept.files)
    ? cleaned.filter((/** @type {FileRecord} */ f) => wanted().has(pathKey(f.root))).map((/** @type {FileRecord} */ f) => kept.reader === 2 && f.kind === 'audio' && !f.cloud ? { ...f, unread: true } : f)
    : []
  /** By folder, what is wrong with it. @type {Map<string, { trouble: Status['folders'][number]['trouble'], closed: number, skipped?: string[] }>} */
  let troubles = new Map()
  /** @type {Status['phase']} */
  let phase = folders.length ? 'ready' : 'new'
  const count = { files: 0, read: 0, total: 0 }
  let turn = 0
  let version = 0
  let art = 0
  let asking = 0

  /** @type {Album[]} */
  let albums = []
  /** @type {Map<string, import('./model.mjs').Disc>} */
  let discs = new Map()
  /** @type {Map<string, import('./model.mjs').Track>} */
  let tracks = new Map()
  let seen = ''
  /** The discs as their own files say they are. @type {Map<string, import('./model.mjs').Disc>} */
  const own = new Map()
  function build() {
    const all = buildModel(files).map((d) => {
      own.set(d.id, d)
      return completed(d, answers.get(d.id)?.found ?? null)
    })
    discs = new Map(all.map((d) => [d.id, d]))
    for (const id of own.keys()) if (!discs.has(id)) own.delete(id)
    tracks = new Map(all.flatMap((d) => d.tracks.map((t) => /** @type {const} */ ([t.id, t]))))
    albums = all.map((d) => ({ id: d.id, title: d.title, artist: d.artist, year: d.year, tracks: d.tracks.length, ...discsOf(d.tracks), hasCover: d.cover !== null || Boolean(answers.get(d.id)?.cover), hasDiscArt: Boolean(online && answers.get(d.id)?.medium) }))
    const now = JSON.stringify(albums.map((a) => ({ ...a, hasCover: true, hasDiscArt: true }))) // a cover or disc art that arrives is shown without starting again
    if (now !== seen) version++
    seen = now
  }
  build()

  const keep = () => saveState(INDEX, { reader: READER, files })
  const troubleOf = (/** @type {import('./model.mjs').Track} */ { file, codec }) => /** @type {Trouble} */ (file.cloud ? 'cloud_only' : troubles.get(file.root)?.trouble === 'away' ? 'away' : !PLAYS.has(codec) ? 'format' : file.size === 0 ? 'empty_file' : file.tags?.broken ? 'unreadable' : null)

  /** Opens a file for what it says of itself. @param {FileRecord} f */
  async function readOne(f) {
    try {
      if (f.kind === 'cue') {
        const text = await upTo(f.path, CUE)
        if (text) f.sheet = parseCue(textOf(text))
        delete f.unread
        return
      }
      const { cue, ...tags } = await read(f.path)
      // Only what is said is kept: there can be tens of thousands.
      f.tags = Object.fromEntries(Object.entries(tags).filter(([, v]) => v !== '' && v !== null && v !== false))
      if (cue) f.sheet = parseCue(cue)
      delete f.unread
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
      wrong.set(root, { trouble: got.away ? 'away' : music ? null : got.closed.length ? 'closed' : 'empty', closed: got.closed.length, ...(got.skipped?.length ? { skipped: got.skipped } : {}) })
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
    let [shown, saved] = [performance.now() - 1500, performance.now()]
    for (let i = 0; i < toRead.length; i += AT_ONCE) {
      const some = toRead.slice(i, i + AT_ONCE)
      await Promise.all(some.map(readOne))
      if (stopped()) return
      count.read = i + some.length
      // Somebody pulled the cable: the rest of that disk is left for when it is back.
      if (some.every((f) => f.unread)) {
        for (const root of new Set(some.map((f) => f.root))) {
          if (await isThere(root)) continue
          wrong.set(root, { trouble: 'away', closed: 0 })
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
      wakeComplete()
    }
  }

  /** The bytes' own path, or why they must not be asked for: opening a file that is only in the cloud would download it. @param {FileRecord} f @returns {Promise<{ size: number, missing: string | null }>} */
  async function place(f) {
    if (f.cloud) return { size: 0, missing: 'cloud_only' }
    if (await isStray(f.path, folders)) return { size: 0, missing: (await isThere(f.root)) ? 'file_gone' : 'away' } // it was something else when it was found
    const info = await stat(f.path).catch(() => null)
    if (!info) return { size: 0, missing: (await isThere(f.root)) ? 'file_gone' : 'away' }
    if (info.size > 0 && info.blocks === 0 && !f.sure) return { size: 0, missing: 'cloud_only' }
    return { size: info.size, missing: null }
  }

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
  /** @type {Map<string, Promise<import('./lyrics.mjs').Lyrics | null>>} */
  const singing = new Map()
  /**
   * The words of a track that its own files do not have, from the internet when that is turned on: kept in the app's own folder,
   * so each track is asked about once (what was not found, again after a month). Nothing is written next to the music.
   * @param {import('./model.mjs').Track} track @returns {Promise<import('./lyrics.mjs').Lyrics | null>}
   */
  async function fromAway(track) {
    const signal = onlineAbort.signal
    if (!online || signal.aborted) return null
    const disc = [...discs.values()].find((d) => d.tracks.includes(track))
    const tags = track.file.tags
    // Names that came only from file or folder names never leave this PC.
    const ask = {
      title: track.taggedTitle ? (track.lookupTitle ?? track.title) : '',
      artist: tags?.artist || tags?.albumArtist || (disc?.tagged?.artist ? disc.artist : ''),
      album: tags?.album || (disc?.tagged?.title ? disc.title : ''),
      seconds: track.seconds
    }
    if (!source || !askable(ask)) return null
    const file = join(SUNG, `${createHash('sha1').update(JSON.stringify([ask.artist, ask.title, ask.album, Math.round(ask.seconds)].map((x) => String(x).toLowerCase()))).digest('hex')}.json`)
    const was = await loadOr(file)
    if (!online || signal.aborted) return null
    const kept = was?.found
    if (Array.isArray(kept?.lines) && kept.lines.every((/** @type {unknown} */ l) => typeof l === 'string') && (kept.times === null || (Array.isArray(kept.times) && kept.times.length === kept.lines.length && kept.times.every(Number.isFinite)))) return { lines: kept.lines, times: kept.times }
    if (was && Date.now() - Number(was.asked) < AGAIN) return null
    if (Date.now() < quiet) return null
    try {
      const got = await source(ask, signal)
      if (!online || signal.aborted) return null
      const found = got && bestOf([...(got.synced ? [{ text: got.synced }] : []), ...(got.plain ? [{ text: got.plain }] : [])])
      await mkdir(SUNG, { recursive: true })
      await save(file, { asked: Date.now(), found })
      return found
    } catch (error) {
      if (!online || signal.aborted) return null
      if (!(error instanceof Away)) console.error(error)
      quiet = Date.now() + 30000 // without internet nobody is asked for a while
      return null
    }
  }

  /** Looks whether each folder is still there: one that went says so at once, and one that is back is gone through again. */
  async function look() {
    for (const root of folders) {
      const there = await isThere(root) // a network folder can take long to say no
      if (phase !== 'ready' || !folders.includes(root)) return
      const was = troubles.get(root)
      if (!there && was?.trouble !== 'away') troubles.set(root, { trouble: 'away', closed: 0 })
      if (there && was?.trouble === 'away') {
        troubles.delete(root)
        return refresh()
      }
    }
  }

  /** Discs whose disc art the classic skin has asked for. @type {Set<string>} */
  const wantedMedia = new Set()
  /** Wakes the background lookup loop when the classic skin asks for a disc's art. */
  let wakeComplete = () => {}

  /** What a disc is asked about by: when it changes, the answer is another. @param {import('./model.mjs').Disc} d */
  const aboutOf = (d) => `${d.artist}|${d.title}|${d.tracks.map((t) => `${Math.round(t.seconds)}:${t.file.tags?.releaseId ?? ''}`).join(' ')}|${Object.values(lacks(d)).map(Number).join('')}`
  /** Whether a disc's medium art needs a lookup: never checked, saved before release-group CD validation, or a negative due for its monthly retry. @param {Answer | undefined} was @param {number} now */
  const mediumDue = (was, now) => !was?.mediumChecked || (was.mediumVersion ?? 1) < MEDIUM_VERSION || (!was.medium && now - was.asked > AGAIN)
  /** The discs to ask about, those without names first. Complete discs are only asked about when the classic skin needs their disc art. */
  function toAsk(hasMedia = false) {
    const now = Date.now()
    const some = [...own.values()].filter((d) => {
      if (d.tracks.some((t) => t.file.unread)) return false
      const was = answers.get(d.id)
      const needMeta = wants(d)
      const needArt = hasMedia && wantedMedia.has(d.id)
      if (!needMeta && !needArt) return false
      const metaDue = needMeta && (!was || was.about !== aboutOf(d) || (now - was.asked > AGAIN && (!was.found || (!was.cover && lacks(d).cover))))
      const artDue = needArt && mediumDue(was, now)
      return metaDue || artDue
    })
    return some.sort((a, b) => Number(lacks(b).names) - Number(lacks(a).names))
  }

  /** Milliseconds until any disc is due to be asked about again, or Infinity when nothing is waiting on the clock. @param {boolean} hasMedia */
  function nextDue(hasMedia = false) {
    if (!online || phase !== 'ready') return Infinity
    const now = Date.now()
    let earliest = Infinity
    for (const d of own.values()) {
      if (d.tracks.some((t) => t.file.unread)) continue
      const was = answers.get(d.id)
      if (!was) continue
      const metaLater = wants(d) && (!was.found || (!was.cover && lacks(d).cover))
      const artLater = hasMedia && wantedMedia.has(d.id) && !was.medium
      if (metaLater || artLater) earliest = Math.min(earliest, artLater && mediumDue(was, now) ? 1 : Math.max(1, was.asked + AGAIN - now + 1))
    }
    return earliest
  }

  /**
   * Looks for what the files do not say, one disc after another, for as long as the program is open.
   * @param {Omit<ReturnType<typeof import('./online.mjs').createOnline>, 'medium' | 'media'> & Partial<Pick<ReturnType<typeof import('./online.mjs').createOnline>, 'medium' | 'media'>>} out @param {{ wait?: (ms: number) => Promise<void> }} [how]
   * @returns {() => Promise<void>} to stop: it settles when the lookups have ended, and nothing more of theirs is written
   */
  function complete(out, { wait } = {}) {
    let on = true
    /** Ends this one's rest: `wakeComplete` is the latest to rest, which may be another's. */
    let rouse = () => {}
    const restUntil = (/** @type {number} */ ms) => new Promise((resolve) => {
      /** @type {ReturnType<typeof setTimeout> | null} */
      let timer = null
      const done = () => {
        if (timer !== null) {
          clearTimeout(timer)
          timer = null
        }
        if (wakeComplete === done) wakeComplete = () => {}
        resolve(undefined)
      }
      wakeComplete = rouse = done
      if (!Number.isFinite(ms)) return
      const delay = Math.min(ms, LONG_WAIT)
      if (wait) void wait(delay).then(done)
      else {
        timer = setTimeout(done, delay)
        timer.unref()
      }
    })
    let rest = REST
    let unsaved = false
    const keepFound = async () => {
      unsaved = true
      await saveState(FOUND, { discs: Object.fromEntries(answers) })
      unsaved = false
    }
    const look = async () => {
      const hasMedia = Boolean(out.medium || out.media)
      while (on) {
        if (unsaved) await keepFound()
        const list = online && phase === 'ready' ? toAsk(hasMedia) : []
        asking = list.length
        if (!list.length) {
          await restUntil(nextDue(hasMedia))
          continue
        }
        let built = performance.now()
        let news = false
        const show = async () => {
          if (news) {
            build()
            art++
          }
          news = false
          built = performance.now()
          await keepFound()
        }
        for (const disc of list) {
          const signal = onlineAbort.signal
          const halted = () => !on || !online || phase !== 'ready' || signal.aborted
          if (halted()) break
          try {
            const was = answers.get(disc.id)
            const needMeta = wants(disc)
            const needArt = hasMedia && wantedMedia.has(disc.id)
            const ids = [...new Set(disc.tracks.flatMap((t) => {
              const id = t.file.tags?.releaseId
              return id && /^[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}$/i.test(id) ? [id.toLowerCase()] : []
            }))]
            const tagged = ids.length === 1 ? ids[0] : undefined
            const ask = (/** @type {string} */ path) => {
              if (halted()) throw new Away('cancelled')
              return out.ask(path, signal)
            }
            const fresh = needMeta || (needArt && !tagged && !was?.found?.release && !was?.found?.group)
              ? await identify(disc, ask, Boolean(needArt && !tagged))
              : null
            // A new search can fail even though an earlier version saved a good answer.
            const found = fresh ?? was?.found ?? null
            if (halted()) break
            const bytes = needMeta && found && lacks(disc).cover ? await out.picture(found.art, signal) : null
            if (halted()) break
            // Look up CD disc art from the matched release first, then other CD editions in its release group.
            const oldPositive = Boolean(needArt && was?.medium && (was.mediumVersion ?? 1) < MEDIUM_VERSION)
            const oldSource = oldPositive ? (tagged ?? was?.found?.release ?? null) : null
            const artResult = needArt && hasMedia
              ? await findDiscArt(disc, { tagged, found }, ask, (release, most, meta) => {
                if (halted()) throw new Away('cancelled')
                return out.media
                  ? out.media(release, most, signal, meta)
                  : out.medium ? out.medium(release, signal).then((m) => (m ? [m] : [])) : Promise.resolve([])
              }, { oldSource })
              : { media: [], matchedNonCd: false }
            if (halted()) break
            const [medium = null, second = null] = artResult.media
            const gotMedium = Boolean(medium || second)
            let hasMedium = gotMedium
            let mediumChanged = false
            if (gotMedium) {
              await mkdir(MEDIA, { recursive: true })
              if (medium) await saveBytes(join(MEDIA, disc.id), medium)
              else if (oldPositive) await rm(join(MEDIA, disc.id), { force: true })
              if (second) await saveBytes(join(MEDIA, `${disc.id}.2`), second)
              else if (oldPositive) await rm(join(MEDIA, `${disc.id}.2`), { force: true })
              mediumChanged = true
            } else if (oldPositive) {
              if (artResult.matchedNonCd) {
                await rm(join(MEDIA, disc.id), { force: true })
                await rm(join(MEDIA, `${disc.id}.2`), { force: true })
                hasMedium = false
                mediumChanged = true
              } else {
                // Keep previously saved picture(s) unless the old source is known not to be a CD.
                hasMedium = true
              }
            }
            if (bytes) {
              await mkdir(COVERS, { recursive: true })
              await saveBytes(join(COVERS, disc.id), bytes)
            }
            if (needArt) wantedMedia.delete(disc.id)
            answers.set(disc.id, {
              asked: Date.now(),
              about: aboutOf(disc),
              found,
              cover: Boolean(bytes) || Boolean(was?.cover && found && found.group === was.found?.group),
              ...(needArt
                ? { mediumChecked: true, mediumVersion: MEDIUM_VERSION, medium: hasMedium }
                : was?.mediumChecked
                  ? { mediumChecked: true, ...(Number.isFinite(was.mediumVersion) ? { mediumVersion: was.mediumVersion } : {}), medium: Boolean(was.medium) }
                  : {})
            })
            news ||= Boolean(found || mediumChanged)
            rest = REST
          } catch (error) {
            if (halted()) break
            if (!(error instanceof Away)) console.error(error)
            // Without internet the collection is the same as ever; it is tried again later.
            await show()
            await restUntil(rest)
            rest = Math.min(LONGEST, rest * 2)
            break
          }
          asking--
          if (performance.now() - built > 3000) await show()
        }
        await show()
      }
    }
    const ended = (async () => {
      while (on) {
        try {
          return await look()
        } catch (error) {
          // A save was refused: Windows can hold a file for a while. What was found is kept here, and saved after a rest.
          console.error(error)
          if (on) await restUntil(rest)
          rest = Math.min(LONGEST, rest * 2)
        }
      }
    })().catch(console.error)
    return () => {
      on = false
      onlineAbort.abort()
      onlineAbort = new AbortController()
      wakeComplete()
      rouse()
      return ended
    }
  }

  return {
    get albums() {
      return albums
    },
    /** The disk a cover is read from, so one that stops answering does not hold up the others. */
    coverSource: (/** @type {string} */ id, /** @type {boolean} */ medium) => medium ? data : discs.get(id)?.cover?.file.root ?? data,
    /** The page retries covers it drew blank when a slow disk starts answering again. */
    coverReadRecovered: () => { art++ },
    /** The cover's bytes, or null when there is none on this PC. @param {string} id */
    async cover(id) {
      const from = discs.get(id)?.cover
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
    /** Cached disc artwork, fetched on demand when the classic skin asks for it and online lookup is enabled. The second disc's, when the case has two and the archive has its image, else none. @param {string} id @param {number} [disc] 1 or 2 */
    async discArt(id, disc = 1) {
      if (!discs.has(id) || !online) return null
      const was = answers.get(id)
      if (mediumDue(was, Date.now())) {
        wantedMedia.add(id)
        wakeComplete()
        // Keep showing any previously saved picture while an upgrade re-check runs in the background.
        if (!was?.medium) return null
      }
      if (!was?.medium) return null
      const bytes = await picture(join(MEDIA, disc === 2 ? `${id}.2` : id)).catch(() => null)
      const type = bytes && imageDimensions(bytes) && imageType(bytes)
      return type ? { bytes, type } : null
    },
    /** An album's tracks, in the disc's order. @param {string} id @returns {Track[]} */
    tracks: (id) => (discs.get(id)?.tracks ?? []).map((t) => ({ id: t.id, title: t.title, seconds: t.seconds, codec: t.codec, disc: t.disc, number: t.number, trouble: troubleOf(t), ...(t.from === undefined ? {} : { from: t.from, to: t.to }) })),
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
      const { path } = track.file
      const beside = await besides(path.replace(/\.[^.\\/]+$/, '.lrc')).catch(() => null)
      const own = beside ?? await readLyrics(path).catch(() => null)
      if (own || !online || !source) return own // what the files have always wins
      const asking = singing.get(id) ?? fromAway(track).finally(() => singing.delete(id))
      singing.set(id, asking)
      return asking
    },
    /** Where the words are asked for when a track has none, as long as the internet option is on. @param {import('./lrclib.mjs').Source} from */
    useLyrics(from) {
      source = from
    },
    /** @returns {Status} */
    status: () => ({ needsOnlineConsent, phase, ...count, discs: albums.length, version, art, online, asking: online ? asking : 0, folders: folders.map((path) => ({ path, trouble: null, closed: 0, ...troubles.get(path) })) }),
    /** Where there may be music, to choose from. */
    find: () => find(),
    refresh,
    look,
    complete,
    /** Whether what is missing may be looked for on the internet. @param {boolean} on */
    async setOnline(on) {
      if (on === online && !needsOnlineConsent) return
      if (needsOnlineConsent) { needsOnlineConsent = false; consentRecorded = true }
      online = on
      if (!on) {
        wantedMedia.clear()
        onlineAbort.abort()
        onlineAbort = new AbortController()
      } else wakeComplete()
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
    /** @param {unknown} said */
    async setFolders(said) {
      folders = cleanFolders(said)
      wantedMedia.clear()
      await keepSettings()
      const keeps = wanted()
      files = files.filter((f) => keeps.has(pathKey(f.root)))
      troubles = new Map()
      build()
      await keep()
      void refresh()
    }
  }
}
/** @typedef {Awaited<ReturnType<typeof openLibrary>>} Library */
