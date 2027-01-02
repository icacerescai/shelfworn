// The person's comics and manga: which folders they are in, and what each file says it is. They are only read. The app's
// own folder keeps the folders chosen and what was read of each file, so that the next time only what changed is opened.
import { createHash, randomBytes } from 'node:crypto'
import { mkdir, open as openFile, readFile } from 'node:fs/promises'
import { basename, dirname, extname, join, win32 } from 'node:path'
import { cleanFolders, dataFolder, saveBytes } from '../library.mjs'
import { isIn, pathId, pathKey } from '../model.mjs'
import { isStray, scanFolder } from '../scan.mjs'
import { isAudio } from '../tags.mjs'
import { photosIn } from '../telephone.mjs'
import { ComicError, isInfo, isProtectedError, PICTURE, skipped } from './common.mjs'
import { isKnownOtherPath, isSupportedPath } from './formats.mjs'
import { decodeEntities } from './html-safe.mjs'
import { upToLastTag } from './markup.mjs'
import { clearFallen, closeUnpackCache, unpackProgressOf } from './unpack-cache.mjs'
import { namesOf, openBook } from './volume.mjs'

/** @typedef {{ id: string, series: string, number: number | null, title: string, pages: number, rtl: boolean | null, mark: string, kind: import('./common.mjs').VolumeKind, author?: string, year?: number, mode?: import('./common.mjs').BookMode, book?: boolean }} Shelved a volume as the shelf has it; `kind` is `'comic'` or `'book'`; `rtl` is null when nothing says which way it is read; `mark` changes with its file */
/** @typedef {{ name: string, why: 'others' | 'broken' | 'protected' | 'tooLarge' | 'cloud' }} Left */
/**
 * @typedef {{ phase: 'new' | 'looking' | 'reading' | 'ready', read: number, total: number, volumes: number, version: number, recovering?: boolean, settingsUnavailable?: boolean, only?: Record<string, import('./common.mjs').VolumeKind>, inside?: Record<string, { volumes: number, books: number }>,
 *   folders: { path: string, trouble: 'away' | 'closed' | 'empty' | null, closed?: number, volumes?: number, books?: number, others: number, broken: number, cloud: number, protected?: number, tooLarge?: number, left?: Left[], reading?: { read: number, total: number } }[] }} Status
 *   `left`: the first of the files that were left out, by their place in the folder, and why; `volumes`: how many of a folder are on the shelf, once it was gone through, and `books`, how many of them are books; `only`: the folders given to one kind alone; `others`: files in formats that are not opened yet, and ZIPs with more than pictures; `broken`: files that cannot be read; `cloud`: files not on this device; `protected`: files locked by DRM or a password (never decrypted); `tooLarge`: solid archives exceeding this device's memory budget
 */
/** What a file said when it was read; `songs`: it is no comic and there are songs beside it, so it is most likely a disc; `old`: another version read it, and it is read again as soon as it can be. @typedef {{ size: number, mtime: number, series?: string, number?: number | null, title?: string, pages?: number, rtl?: boolean | null, kind?: import('./common.mjs').VolumeKind, author?: string, year?: number, mode?: import('./common.mjs').BookMode, book?: boolean, trouble?: 'other' | 'broken' | 'protected' | 'too_large', songs?: boolean, old?: boolean }} Known */

const READER = 11 // what is read of a file; another number reads all again
const AT_ONCE = 4 // files opened at the same time
const OPEN = 4 // volumes whose list of pages stays in memory
const NAMED = 8 // files left out that are named, for each reason
/** What the status calls each reason. */
const WHY = /** @type {const} */ ({ other: 'others', broken: 'broken', protected: 'protected', too_large: 'tooLarge' })
const COVER_ONLY = /^(?:cover|folder|front|poster)\./i

/** Formats that are comics or books wherever they are. A picture, a PDF or a plain archive can be a disc's. */
const ALWAYS_READ = /\.(cbz|cbr|cb7|cbt|cba|epub)$/i
const DISC_FOLDER = /^(?:cd|dis[ck]|disco)[ ._-]*\d{1,2}(?!\d)/i
const ARTWORK_FOLDER = /^(?:art|artworks?|covers?|scans?|booklets?|photos|libreto|car[aá]tulas?|portadas?)$/i
/** What a disc comes with, whatever else its name says. */
const ARTWORK = /(?<!\p{L})(?:art|artworks?|covers?|scans?|booklets?|photos?|inlays?|inserts?|lyrics?|cds?|dis[ck]s?|discos?|libretos?|letras?|fotos?|car[aá]tulas?|portadas?)(?!\p{L})/iu
/** A folder of pages that says which volume it is. */
const VOLUME_FOLDER = /(?:^|[\s._-])(?:v|vol|volume|volumen|t|tomo|ch|chapter|cap|cap[ií]tulo|#)[\s._-]*\d+/iu
/** A file named as a volume of a series is: `Lamp v01.zip`, `Lamp 002.pdf`. A year or a larger number says nothing. @param {string} path */
const isNumbered = (path) => (namesOf(path, false).number ?? 1000) < 1000

/**
 * A folder with audio is music: says which of the files found are a disc's, so they are neither shown nor counted as
 * files that could not be opened. One folder can hold all the person has, and the covers in it never become comics.
 * Songs can be loose beside comics too: what is named as a volume stays, and so do the archives and PDFs right in the
 * folder chosen or beside a file that can only be a comic, unless they are named as what a disc comes with.
 * @param {Set<string>} sounds folders with audio right in them
 * @param {{ path: string }[]} files what was found
 * @param {string} root the folder chosen: what is loose in it says nothing of the folders inside
 */
function musicsOwn(sounds, files, root) {
  const home = pathKey(root)
  /** The keys of the folders a folder is inside, up to the one chosen. @param {string} dir */
  const over = (dir) => {
    const keys = []
    for (let at = dir; pathKey(at) !== home && dirname(at) !== at;) keys.push(pathKey(at = dirname(at)))
    return keys
  }
  // A disc in several parts is the folder that holds them.
  const music = new Set([...sounds].flatMap((dir) => (DISC_FOLDER.test(basename(dir)) ? [pathKey(dir), pathKey(dirname(dir))] : [pathKey(dir)])))
  const aboveMusic = new Set([...sounds].flatMap(over))
  // Loose songs beside comics do not make music of the folders inside.
  const read = new Set(files.filter((f) => ALWAYS_READ.test(f.path)).map((f) => pathKey(dirname(f.path))))
  return (/** @type {{ path: string }} */ { path }) => {
    if (ALWAYS_READ.test(path)) return false
    const dir = dirname(path), key = pathKey(dir)
    if (music.has(key) || over(dir).some((key) => key !== home && music.has(key) && !read.has(key))) {
      if (PICTURE.test(path) || isInfo(path)) return music.has(key) || ARTWORK.test(basename(dir)) || !VOLUME_FOLDER.test(basename(dir))
      return ARTWORK.test(basename(path)) || !(key === home || read.has(key) || isNumbered(path))
    }
    // The picture of an artist, or a folder of artwork beside the discs.
    return PICTURE.test(path) && (aboveMusic.has(key) || (ARTWORK_FOLDER.test(basename(dir)) && aboveMusic.has(pathKey(dirname(dir)))))
  }
}

/** `audio` = supported book/archive, `image` = known unsupported format, `cue` = loose picture or ComicInfo.xml for image folders. @param {string} path */
const kindOf = (path) => (isSupportedPath(path) ? /** @type {const} */ ('audio') : isKnownOtherPath(path) ? /** @type {const} */ ('image') : (PICTURE.test(path) || isInfo(path)) && !skipped(basename(path)) ? /** @type {const} */ ('cue') : null)

/**
 * Turns scanned loose image files into image-folder volume candidates, skipping stray cover pictures in archive/series directories.
 * @param {import('../scan.mjs').FileRecord[]} loose @param {import('../scan.mjs').FileRecord[]} archives @param {string} root
 * @returns {import('../scan.mjs').FileRecord[]}
 */
function imageFoldersFrom(loose, archives, root) {
  if (!loose.length) return []
  const archiveDirs = new Set(archives.map((f) => pathKey(dirname(f.path))))
  /** @type {Map<string, { dir: string, files: import('../scan.mjs').FileRecord[], pics: number, hasInfo: boolean }>} */
  const byDir = new Map()
  for (const f of loose) {
    if (f.cloud) continue
    const dir = dirname(f.path)
    const key = pathKey(dir)
    if (archiveDirs.has(key)) continue
    let entry = byDir.get(key)
    if (!entry) byDir.set(key, (entry = { dir, files: [], pics: 0, hasInfo: false }))
    entry.files.push(f)
    if (PICTURE.test(f.path)) entry.pics++
    else if (isInfo(f.path)) entry.hasInfo = true
  }
  // If a parent folder has ComicInfo.xml and child image folders (no archives), group them into the parent volume.
  const parents = (/** @type {string} */ key) => {
    const out = []
    for (let at = win32.dirname(key); at !== key; at = win32.dirname(at)) {
      out.push(at)
      key = at
    }
    return out
  }
  for (const [key, child] of byDir) {
    const parent = parents(key).map((at) => byDir.get(at)).filter((group) => group?.hasInfo).at(-1)
    if (!parent) continue
    parent.files.push(...child.files)
    parent.pics += child.pics
    byDir.delete(key)
  }
  const volumeKeys = [...archiveDirs, ...[...byDir.values()].filter((g) => g.pics > 0).map((g) => pathKey(g.dir))]
  const aboveVolumes = new Set(volumeKeys.flatMap(parents))
  /** @type {import('../scan.mjs').FileRecord[]} */
  const folders = []
  for (const [key, group] of byDir) {
    if (!group.pics) continue
    // A single cover.jpg sitting in a series parent folder above actual volumes is not a 1-page comic.
    if (group.pics === 1 && !group.hasInfo) {
      const only = group.files.find((f) => PICTURE.test(f.path))
      if (only && COVER_ONLY.test(basename(only.path)) && aboveVolumes.has(key)) continue
    }
    const size = group.files.reduce((sum, f) => sum + f.size, 0)
    const mtime = group.files.reduce((max, f) => Math.max(max, f.mtime), 0) + group.files.length * 1000
    folders.push({ path: group.dir, root, size, mtime, kind: 'audio' })
  }
  return folders
}
/** @param {string} root @param {string} path @param {Left['why']} why @returns {Left} */
const leftOut = (root, path, why) => ({ name: path.slice(root.length).replaceAll('\\', '/').replace(/^\/+/, ''), why })
const idOf = (/** @type {string} */ path) => createHash('sha1').update(pathId(path)).digest('hex').slice(0, 16)
const collator = new Intl.Collator('en', { numeric: true, sensitivity: 'base' })
/** Series by series, and each in its order; one without a number goes first. @param {Shelved} a @param {Shelved} b */
const ordered = (a, b) => collator.compare(a.series, b.series) || (a.number ?? -1) - (b.number ?? -1) || collator.compare(a.title, b.title) || (a.id < b.id ? -1 : 1)

/** @param {unknown} said folders and their kind, as they are kept @returns {Map<string, { path: string, kind: import('./common.mjs').VolumeKind }>} */
const onlyOf = (said) => new Map((said && typeof said === 'object' && !Array.isArray(said) ? Object.entries(said) : []).flatMap(([folder, kind]) =>
  kind === 'comic' || kind === 'book' ? cleanFolders([folder]).map((path) => /** @type {const} */ ([pathKey(path), { path, kind }])) : []))

/** @param {{ data?: string, scan?: typeof scanFolder, every?: number, stateRead?: (path: string) => Promise<Buffer> }} [how] `every`: milliseconds from keeping what was read to keeping it again, while there is more */
export async function openComics({ data = dataFolder(), scan = scanFolder, every = 1500, stateRead = (path) => readFile(path) } = {}) {
  const [settings, index] = [join(data, 'comics.json'), join(data, 'comics-index.json')]
  /** Apart from the settings: the versions up to 0.5.2 write those whole, and would leave this out. */
  const onlyKept = join(data, 'comics-only.json')
  const save = (/** @type {string} */ path, /** @type {unknown} */ what) => saveBytes(path, Buffer.from(JSON.stringify(what)))
  const load = async (/** @type {string} */ path) => {
    let bytes
    for (let attempt = 0; ; attempt++) {
      try { bytes = await stateRead(path); break } catch (error) {
        if (/** @type {NodeJS.ErrnoException} */ (error).code === 'ENOENT') return { value: null, blocked: false }
        if (attempt < 2) { await new Promise((resolve) => setTimeout(resolve, 50 * (attempt + 1))); continue }
        return { value: null, blocked: true }
      }
    }
    try {
      const it = JSON.parse(bytes.toString('utf8'))
      if (!it || typeof it !== 'object' || Array.isArray(it)) throw new Error('invalid data')
      if (path === settings && (('folders' in it && (!Array.isArray(it.folders) || it.folders.some((/** @type {unknown} */ p) => typeof p !== 'string'))) || ('kinds' in it && (!it.kinds || typeof it.kinds !== 'object' || Array.isArray(it.kinds) || Object.values(it.kinds).some((kind) => kind !== 'comic' && kind !== 'book'))) || ('recovering' in it && typeof it.recovering !== 'boolean'))) throw new Error('invalid settings')
      if (path === index && 'files' in it && (!it.files || typeof it.files !== 'object' || Array.isArray(it.files) || Object.values(it.files).some((/** @type {any} */ file) => !file || typeof file !== 'object' || Array.isArray(file) || !Number.isFinite(file.size) || !Number.isFinite(file.mtime)))) throw new Error('invalid index')
      return { value: it, blocked: false }
    } catch {
      // Keep the bytes before replacing anything. The recovery marker keeps Android's grants until the person chooses.
      try {
        await saveBytes(`${path}.${Date.now()}.${randomBytes(4).toString('hex')}.backup`, bytes)
        const value = path === settings ? { folders: [], recovering: true } : { reader: READER, files: {} }
        await save(path, value)
        return { value, blocked: false }
      } catch { return { value: null, blocked: true } }
    }
  }
  /** @type {Promise<unknown>} */
  let keeping = Promise.resolve()
  /** What was read of the files, one after another: an app that is closed half way goes on from here. */
  const keepKnown = () => (keeping = keeping.catch(() => {}).then(() => save(index, { reader: READER, files: Object.fromEntries(known) })))
  void clearFallen()
  await mkdir(data, { recursive: true })
  // A failed read is not an empty shelf; Android's folder grants depend on this too.
  const initialSettings = await load(settings)
  let settingsBlocked = initialSettings.blocked
  const savedSettings = initialSettings.value
  let recovering = savedSettings?.recovering === true
  let folders = cleanFolders(savedSettings?.folders)
  /** User kind overrides (`'comic' | 'book'`) by volume ID, kept in settings without ever modifying the original file. @type {Map<string, import('./common.mjs').VolumeKind>} */
  const kinds = new Map(
    savedSettings?.kinds && typeof savedSettings.kinds === 'object'
      ? Object.entries(savedSettings.kinds).filter(([, v]) => v === 'comic' || v === 'book')
      : []
  )
  /** The folders the person gave to one kind alone, by their key: what is in them is of that kind. The others say it file by file, as always. @type {Map<string, { path: string, kind: import('./common.mjs').VolumeKind }>} */
  let only = onlyOf(null)
  /** Those of folders that are chosen no more are left out: another version may have taken them away. */
  const readOnly = async () => {
    const said = await readFile(onlyKept, 'utf8').then(JSON.parse).catch(() => null)
    only = new Map([...onlyOf(said?.only)].filter(([key]) => folders.some((folder) => isIn(key, pathKey(folder)))))
  }
  await readOnly()
  let onlySaved = only.size > 0
  /** With none, there is no file unless there was one. */
  const saveOnly = async () => {
    if (!only.size && !onlySaved) return
    await save(onlyKept, { only: Object.fromEntries([...only.values()].map(({ path, kind }) => [path, kind])) })
    onlySaved = true
  }
  /** By folder, how far its reading is, while there is something to read in it. @type {Map<string, { read: number, total: number }>} */
  let far = new Map()
  /** What there is in the folders given to one kind that are inside another that is read. @type {Record<string, { volumes: number, books: number }>} */
  let inside = {}
  const saveSettings = () => settingsBlocked ? Promise.reject(new Error('comics settings unavailable')) : save(settings, { folders, ...(kinds.size ? { kinds: Object.fromEntries(kinds) } : {}), ...(recovering ? { recovering: true } : {}) })
  const initialIndex = await load(index)
  let indexBlocked = initialIndex.blocked
  const kept = initialIndex.value
  /** By path. @type {Map<string, Known>} */
  let known = new Map(kept?.files && typeof kept.files === 'object' ? Object.entries(kept.files) : [])
  if (kept?.reader !== READER) for (const it of known.values()) it.old = true
  /** @type {Shelved[]} */
  let volumes = []
  /** Last scanned file list so user kind overrides rebuild the shelf immediately. @type {{ path: string, size: number, mtime: number }[]} */
  let lastFiles = []
  /** Where each one is. @type {Map<string, { path: string, size: number, mtime: number }>} */
  let places = new Map()
  /** @type {Map<string, Partial<Status['folders'][number]>>} */
  let troubles = new Map()
  /** @type {Status['phase']} */
  let phase = folders.length ? (settingsBlocked || indexBlocked ? 'ready' : 'looking') : 'new'
  let [read, total, version, round] = [0, 0, 0, 0]
  /** @type {Map<string, ReturnType<typeof openBook>>} */
  const open = new Map()

  /** The kind of the nearest folder around it that was given to one. @param {string} path */
  function givenTo(path) {
    if (!only.size) return undefined
    const key = pathKey(path)
    return [...only].filter(([folder]) => isIn(key, folder)).sort(([a], [b]) => b.length - a.length)[0]?.[1].kind
  }
  /** @param {string} path @param {Known} it @returns {Shelved | null} */
  const shelved = (path, it) => {
    if (it.trouble || !it.pages) return null
    const id = idOf(path)
    const kind = kinds.get(id) ?? givenTo(path) ?? it.kind ?? (it.book ? 'book' : 'comic')
    return {
      id, series: String(it.series), number: it.number ?? null, title: it.title ?? '', pages: it.pages, rtl: it.rtl ?? null,
      mark: `${it.size}-${it.mtime}`, kind,
      ...(it.author ? { author: it.author } : {}),
      ...(it.year ? { year: it.year } : {}),
      ...(it.mode ? { mode: it.mode } : {}),
      ...(kind === 'book' ? { book: true } : {})
    }
  }
  /** @param {{ path: string, size: number, mtime: number }[]} files */
  function build(files) {
    lastFiles = files
    const next = files.flatMap((f) => {
      const it = known.get(f.path)
      return it && it.size === f.size && it.mtime === f.mtime ? shelved(f.path, it) ?? [] : []
    }).sort(ordered)
    places = new Map(files.map((f) => [idOf(f.path), f]))
    if (JSON.stringify(next) === JSON.stringify(volumes)) return
    volumes = next
    version++
  }

  /** @param {{ path: string, size: number, mtime: number }} file @returns {Promise<Known | null>} null when it could not be told: it is tried again the next time */
  async function look({ path, size, mtime }) {
    const ext = extname(path).toLowerCase()
    const looseZip = ext === '.zip' || ext === '.rar' || ext === '.7z'
    try {
      const { volume: { series, number, title, pages, rtl, kind, author, year, mode, book }, strangers } = await openBook(path, '')
      if (looseZip && strangers) return { size, mtime, trouble: 'other' }
      return { size, mtime, series, number, title, pages, rtl, kind, author, year, ...(mode ? { mode } : {}), ...(book ? { book } : {}) }
    } catch (error) {
      if (!(error instanceof ComicError)) return null
      if (isProtectedError(error)) return { size, mtime, trouble: 'protected' }
      if (error.code === 'archive_too_large') return { size, mtime, trouble: 'too_large' }
      return { size, mtime, trouble: looseZip || error.code === 'unsupported_format' ? 'other' : 'broken' }
    }
  }

  async function goThrough(/** @type {number} */ mine) {
    const stopped = () => mine !== round
    /** @type {(import('../scan.mjs').FileRecord)[]} */
    const files = []
    /** @type {typeof troubles} */
    const found = new Map()
    /** Folders with songs. @type {Set<string>} */
    const beside = new Set()
    /** Inaccessible folders by chosen root. @type {Map<string, string[]>} */
    const closed = new Map()
    const hidden = (/** @type {string} */ root, /** @type {string} */ path) => (closed.get(root) ?? []).some((dir) => isIn(pathKey(path), dir) || isIn(dir, pathKey(path)))
    phase = folders.length ? 'looking' : 'new'
    for (const root of folders) {
      /** @type {Set<string>} */
      const sounds = new Set()
      const got = await scan(root, { stopped, folders, kind: (path) => (isAudio(path) && sounds.add(dirname(path)), kindOf(path)) })
      if (stopped()) return
      for (const dir of sounds) beside.add(pathKey(dir))
      const musics = musicsOwn(sounds, got.files, root)
      const theirs = got.files.filter((f) => !musics(f))
      const archives = theirs.filter((f) => f.kind === 'audio')
      const others = theirs.filter((f) => f.kind === 'image')
      const photos = photosIn(got.files, [root, ...[...only.values()].map(({ path }) => path)])
      const loose = theirs.filter((f) => f.kind === 'cue' && !photos(f))
      const imageDirs = imageFoldersFrom(loose, [...archives, ...others], root)
      const shut = got.closed.length > 0
      const rootShut = got.closed.some((dir) => pathKey(dir) === pathKey(root))
      // Nobody is let in, and all that was in it is still there: it stays on the shelf until it is known to be gone.
      if (shut) closed.set(root, got.closed.map(pathKey))
      const were = shut ? [...known].flatMap(([path, { size, mtime }]) => (isIn(pathKey(path), pathKey(root)) && hidden(root, path) ? [/** @type {import('../scan.mjs').FileRecord} */ ({ path, root, size, mtime, kind: 'audio' })] : [])) : []
      const preserved = new Set(were.map(({ path }) => pathKey(path)))
      const here = [...archives, ...imageDirs].filter(({ path }) => !preserved.has(pathKey(path))).concat(were)
      files.push(...here.filter((f) => !f.cloud))
      found.set(root, {
        // A folder of music is looked into for comics too: with none there, nothing is wrong.
        trouble: got.away ? 'away' : rootShut ? 'closed' : here.length || sounds.size ? null : shut ? 'closed' : 'empty',
        ...(shut ? { closed: got.closed.length } : {}),
        others: others.length, cloud: here.filter((f) => f.cloud).length,
        left: [...others.map(({ path }) => leftOut(root, path, 'others')), ...here.filter((f) => f.cloud).map(({ path }) => leftOut(root, path, 'cloud'))]
      })
    }
    const todo = files.filter((f) => {
      const it = known.get(f.path)
      return !it || (it.old && !hidden(f.root, f.path)) || it.size !== f.size || it.mtime !== f.mtime
    })
    ;[read, total] = [0, todo.length]
    far = new Map()
    for (const { root } of todo) far.set(root, { read: 0, total: (far.get(root)?.total ?? 0) + 1 })
    build(files)
    if (todo.length) phase = 'reading'
    let shown = performance.now()
    const hands = Array.from({ length: AT_ONCE }, async () => {
      for (let f; !stopped() && (f = todo.shift());) {
        const it = await look(f)
        if (stopped()) return
        if (it) known.set(f.path, it)
        read++
        const its = far.get(f.root)
        if (its && ++its.read === its.total) far.delete(f.root)
        if (performance.now() - shown > every) {
          shown = performance.now()
          build(files)
          await keepKnown().catch(console.warn) // a full disk does not stop the reading
        }
      }
    })
    await Promise.all(hands)
    if (stopped()) return
    for (const [root, says] of found) {
      const theirs = files.filter((f) => f.root === root)
      const of = theirs.map(({ path }) => {
        const it = known.get(path)
        if (it?.trouble !== 'other') return it?.trouble
        // In a folder that lets nobody in no songs are seen: what was known of it stays.
        if (!hidden(root, path)) it.songs = beside.has(pathKey(dirname(path)))
        return it.songs ? undefined : it.trouble // a disc is nothing to tell of
      })
      const left = [...says.left ?? [], ...theirs.flatMap(({ path }, i) => { const why = of[i]; return why ? [leftOut(root, path, WHY[why])] : [] })]
      /** @type {Record<string, number>} */
      const named = {}
      const few = left.filter(({ why }) => (named[why] = (named[why] ?? 0) + 1) <= NAMED)
      delete says.left
      const locked = of.filter((t) => t === 'protected').length
      const huge = of.filter((t) => t === 'too_large').length
      const shown = theirs.filter(({ path }) => !known.get(path)?.trouble).length
      const books = theirs.filter(({ path }) => { const it = known.get(path); return it && shelved(path, it)?.kind === 'book' }).length
      Object.assign(says, { ...(shown ? { volumes: shown } : {}), ...(books ? { books } : {}), others: Number(says.others) + of.filter((t) => t === 'other').length, broken: of.filter((t) => t === 'broken').length, ...(locked ? { protected: locked } : {}), ...(huge ? { tooLarge: huge } : {}), ...(few.length ? { left: few } : {}) })
    }
    troubles = found
    inside = {}
    for (const { path } of only.values()) if (!found.has(path)) {
      const theirs = files.filter((f) => isIn(pathKey(f.path), pathKey(path))).flatMap((f) => { const it = known.get(f.path); return (it && shelved(f.path, it)) || [] })
      inside[path] = { volumes: theirs.length, books: theirs.filter((v) => v.kind === 'book').length }
    }
    build(files)
    const away = [...found].filter(([, says]) => says.trouble === 'away').map(([root]) => root)
    const here = new Set(files.map((f) => f.path))
    // A disk that is not there keeps what was known of it: its files are not all opened again the day it is back.
    known = new Map([...known].filter(([path]) => here.has(path) || away.some((root) => isIn(pathKey(path), pathKey(root)))))
    phase = folders.length ? 'ready' : 'new'
    await keepKnown()
  }
  /** @type {Promise<void> | null} */
  let going = null
  let looked = -Infinity
  /** Looks at the folders again; what is already being looked at is not begun twice. */
  function refresh() {
    looked = performance.now()
    const mine = ++round
    going = (async () => {
      if (settingsBlocked) {
        const again = await load(settings)
        settingsBlocked = again.blocked
        if (!settingsBlocked) {
          folders = cleanFolders(again.value?.folders)
          await readOnly()
          recovering = again.value?.recovering === true
          kinds.clear()
          for (const [id, kind] of Object.entries(again.value?.kinds ?? {})) if (kind === 'comic' || kind === 'book') kinds.set(id, kind)
        }
      }
      if (indexBlocked) {
        const again = await load(index)
        indexBlocked = again.blocked
        if (!indexBlocked) {
          known = new Map(Object.entries(again.value?.files ?? {}))
          if (again.value?.reader !== READER) for (const it of known.values()) it.old = true
        }
      }
      if (mine !== round) return
      if (settingsBlocked || indexBlocked) { phase = folders.length ? 'ready' : 'new'; return }
      // Until the recovered folder list is confirmed, a partial list cannot prune the old index.
      if (recovering) { phase = 'new'; return }
      await goThrough(mine)
    })().catch((error) => {
      console.error(error)
      if (mine === round) phase = 'ready'
    })
    return going
  }

  /** The list of pages of a volume, kept for the few read last. @param {string} id */
  async function opened(id) {
    const at = places.get(id)
    if (!at || !volumes.some((v) => v.id === id)) return null
    if (await isStray(at.path, folders)) return null // changed for a link since it was found
    const key = `${id} ${at.size} ${at.mtime}`
    const was = open.get(key) ?? openBook(at.path, id)
    open.delete(key)
    open.set(key, was)
    was.catch(() => open.delete(key))
    for (const old of [...open.keys()].slice(0, -OPEN)) open.delete(old)
    return was
  }

  return {
    get volumes() { return volumes },
    /** @returns {Status} */
    status: () => ({ phase, read, total, volumes: volumes.length, version, ...(only.size ? { only: Object.fromEntries([...only.values()].map(({ path, kind }) => [path, kind])) } : {}), ...(Object.keys(inside).length ? { inside } : {}), ...(recovering ? { recovering: true } : {}), ...(settingsBlocked || indexBlocked ? { settingsUnavailable: true } : {}), folders: folders.map((path) => ({ path, trouble: null, others: 0, broken: 0, cloud: 0, ...troubles.get(path), ...(far.has(path) ? { reading: { .../** @type {{ read: number, total: number }} */ (far.get(path)) } } : {}) })) }),
    refresh,
    /** The person asks for it again: what is being read is not begun twice. */
    again() {
      if (phase !== 'looking' && phase !== 'reading') void refresh()
    },
    /** Looks again, if it did not just now. */
    glance() {
      if (phase !== 'looking' && phase !== 'reading' && performance.now() - looked > 60000) void refresh()
    },
    /** Once nothing is being looked at: for the tools and the checks. */
    settled: async () => { while (going) { const was = going; await was; if (was === going) return } },
    /** @param {unknown} said @param {boolean} [recovered] @param {unknown} [given] the folders given to one kind alone; with nothing said, those that stay keep theirs */
    async setFolders(said, recovered = false, given = undefined) {
      if (settingsBlocked || indexBlocked) throw new Error('comics state unavailable')
      folders = cleanFolders(said)
      const chosen = new Set((Array.isArray(said) ? said : []).flatMap((path) => cleanFolders([path]).map(pathKey)))
      only = new Map([...(given === undefined ? only : onlyOf(given))].filter(([folder]) => chosen.has(folder)))
      const stay = new Set(folders.map(pathKey))
      troubles = new Map([...troubles].filter(([root]) => stay.has(pathKey(root))))
      const wasRecovering = recovering
      if (recovered) recovering = false
      try {
        await saveOnly()
        await saveSettings()
      } catch (error) { recovering = wasRecovering; throw error }
      void refresh()
    },
    /** Lets the person override a volume's kind (`'comic'` or `'book'`, or `null` to reset to the file's default) and persists it in settings without modifying the original file. @param {string} id @param {import('./common.mjs').VolumeKind | null} kind */
    async setKind(id, kind) {
      if (settingsBlocked || indexBlocked) throw new Error('comics state unavailable')
      if (typeof id !== 'string' || !id || id.length > 64) return false
      if (kind !== 'comic' && kind !== 'book' && kind !== null) return false
      if (kind === null) kinds.delete(id)
      else kinds.set(id, kind)
      await saveSettings()
      build(lastFiles)
      return true
    },
    /** One page, from 0; null when there is no such volume or page. For text books, page 0 returns the embedded cover if present. @param {string} id @param {number} n @returns {Promise<{ bytes: Buffer, type: string } | null>} */
    async page(id, n) {
      const comic = await opened(id)
      if (!comic) return null
      if (comic.mode === 'text') return n === 0 ? comic.cover() : null
      if (!Number.isInteger(n) || n < 0 || n >= comic.volume.pages) return null
      const out = await comic.page(n)
      if (await comic.refreshMeta().catch(() => false)) {
        const at = places.get(id)
        if (at) {
          const prev = known.get(at.path)
          if (prev && !prev.trouble) {
            known.set(at.path, {
              ...prev,
              series: comic.volume.series,
              number: comic.volume.number,
              title: comic.volume.title,
              rtl: comic.volume.rtl,
              ...(comic.volume.author ? { author: comic.volume.author } : {}),
              ...(comic.volume.year ? { year: comic.volume.year } : {})
            })
            const cur = volumes.find((v) => v.id === id)
            if (cur) {
              Object.assign(cur, {
                series: comic.volume.series,
                number: comic.volume.number,
                title: comic.volume.title,
                rtl: comic.volume.rtl,
                ...(comic.volume.author ? { author: comic.volume.author } : {}),
                ...(comic.volume.year ? { year: comic.volume.year } : {})
              })
              version++
              void keepKnown().catch(() => {})
            }
          }
        }
      }
      return out
    },
    /** Once, as the program closes: the pages unpacked for a while do not stay on the disk. */
    close: closeUnpackCache,
    /** Live unpacking progress for large solid CBR/CB7 volumes on first read. @param {string} id */
    progress(id) {
      const at = places.get(id)
      return unpackProgressOf(at?.path ?? '')
    },
    /** Metadata and table of contents for a text book. @param {string} id */
    async bookMeta(id) {
      const comic = await opened(id)
      if (!comic || comic.mode !== 'text') return null
      const toc = (await comic.toc?.()) ?? []
      return { format: comic.format, chapters: comic.chapters, pages: comic.volume.pages, title: comic.volume.title || comic.volume.series, author: comic.volume.author ?? '', rtl: Boolean(comic.volume.rtl), language: comic.language ?? null, toc }
    },
    /** One sanitized chapter of a text book, with local image URLs bound to `/api/book/:id/res/...`. @param {string} id @param {number} n */
    async bookChapter(id, n) {
      const comic = await opened(id)
      if (!comic || comic.mode !== 'text' || !comic.chapter) return null
      if (!Number.isInteger(n) || n < 0 || n >= comic.chapters) return null
      const ch = await comic.chapter(n)
      const html = upToLastTag(ch.html, (some) => some.replace(/(<img\b[^>]*\bsrc=")([^"]+)(")/g, (_, pre, src, post) => `${pre}/api/book/${id}/res/${encodeURIComponent(decodeEntities(src))}${post}`))
      return { index: ch.index, title: ch.title, html, chapters: comic.chapters }
    },
    /** One embedded image resource of a text book. @param {string} id @param {string} href */
    async bookResource(id, href) {
      const comic = await opened(id)
      if (!comic || comic.mode !== 'text' || !comic.resource) return null
      return comic.resource(href)
    },
    /** A bounded byte slice of a volume's file (used for PDF range transport on PC and Android). @param {string} id @param {number} from @param {number} length */
    async readRange(id, from, length) {
      const at = places.get(id)
      if (!at || !volumes.some((v) => v.id === id)) return null
      if (!Number.isInteger(from) || !Number.isInteger(length) || from < 0 || length < 0 || length > (2 << 20)) return null
      if (await isStray(at.path, folders)) return null
      const fh = await openFile(at.path, 'r')
      try {
        const { size } = await fh.stat()
        const want = Math.max(0, Math.min(length, size - from))
        const buf = Buffer.alloc(want)
        const { bytesRead } = want ? await fh.read(buf, 0, want, from) : { bytesRead: 0 }
        return { bytes: buf.subarray(0, bytesRead), size }
      } finally {
        await fh.close()
      }
    }
  }
}
/** @typedef {Awaited<ReturnType<typeof openComics>>} Comics */
