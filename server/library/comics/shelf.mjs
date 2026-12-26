// The person's comics and manga: which folders they are in, and what each file says it is. They are only read. The app's
// own folder keeps the folders chosen and what was read of each file, so that the next time only what changed is opened.
import { createHash } from 'node:crypto'
import { mkdir, readFile } from 'node:fs/promises'
import { basename, dirname, extname, join } from 'node:path'
import { cleanFolders, dataFolder, saveBytes } from '../library.mjs'
import { isIn, pathKey } from '../model.mjs'
import { isStray, scanFolder } from '../scan.mjs'
import { ComicError, isInfo, isProtectedError, PICTURE, skipped } from './common.mjs'
import { isKnownOtherPath, isSupportedPath } from './formats.mjs'
import { openBook } from './volume.mjs'

/** @typedef {{ id: string, series: string, number: number | null, title: string, pages: number, rtl: boolean | null, mark: string, author?: string, year?: number, mode?: import('./common.mjs').BookMode, book?: boolean }} Shelved a volume as the shelf has it; `rtl` is null when nothing says which way it is read; `mark` changes with its file */
/**
 * @typedef {{ phase: 'new' | 'looking' | 'reading' | 'ready', read: number, total: number, volumes: number, version: number,
 *   folders: { path: string, trouble: 'away' | 'closed' | 'empty' | null, others: number, broken: number, cloud: number, protected?: number }[] }} Status
 *   `others`: files in formats that are not opened yet, and ZIPs with more than pictures; `broken`: files that cannot be read; `cloud`: files not on this device; `protected`: files locked by DRM or a password (never decrypted)
 */
/** What a file said when it was read. @typedef {{ size: number, mtime: number, series?: string, number?: number | null, title?: string, pages?: number, rtl?: boolean | null, author?: string, year?: number, mode?: import('./common.mjs').BookMode, book?: boolean, trouble?: 'other' | 'broken' | 'protected' }} Known */

const READER = 3 // what is read of a file; another number reads all again
const AT_ONCE = 4 // files opened at the same time
const OPEN = 4 // volumes whose list of pages stays in memory
const COVER_ONLY = /^(?:cover|folder|front|poster)\./i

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
  const infoParents = [...byDir.values()].filter((g) => g.hasInfo).sort((a, b) => a.dir.length - b.dir.length)
  for (const parent of infoParents) {
    const pKey = pathKey(parent.dir)
    for (const [key, child] of [...byDir]) {
      if (key !== pKey && isIn(key, pKey)) {
        parent.files.push(...child.files)
        parent.pics += child.pics
        byDir.delete(key)
      }
    }
  }
  const volumeKeys = [...archiveDirs, ...[...byDir.values()].filter((g) => g.pics > 0).map((g) => pathKey(g.dir))]
  /** @type {import('../scan.mjs').FileRecord[]} */
  const folders = []
  for (const [key, group] of byDir) {
    if (!group.pics) continue
    // A single cover.jpg sitting in a series parent folder above actual volumes is not a 1-page comic.
    if (group.pics === 1 && !group.hasInfo) {
      const only = group.files.find((f) => PICTURE.test(f.path))
      if (only && COVER_ONLY.test(basename(only.path)) && volumeKeys.some((other) => other !== key && isIn(other, key))) continue
    }
    const size = group.files.reduce((sum, f) => sum + f.size, 0)
    const mtime = group.files.reduce((max, f) => Math.max(max, f.mtime), 0) + group.files.length * 1000
    folders.push({ path: group.dir, root, size, mtime, kind: 'audio' })
  }
  return folders
}
const idOf = (/** @type {string} */ path) => createHash('sha1').update(pathKey(path)).digest('hex').slice(0, 16)
const collator = new Intl.Collator('en', { numeric: true, sensitivity: 'base' })
/** Series by series, and each in its order; one without a number goes first. @param {Shelved} a @param {Shelved} b */
const ordered = (a, b) => collator.compare(a.series, b.series) || (a.number ?? -1) - (b.number ?? -1) || collator.compare(a.title, b.title) || (a.id < b.id ? -1 : 1)

/** @param {{ data?: string, scan?: typeof scanFolder, every?: number }} [how] `every`: milliseconds from keeping what was read to keeping it again, while there is more */
export async function openComics({ data = dataFolder(), scan = scanFolder, every = 1500 } = {}) {
  const [settings, index] = [join(data, 'comics.json'), join(data, 'comics-index.json')]
  const load = async (/** @type {string} */ path) => {
    try {
      const it = JSON.parse(await readFile(path, 'utf8'))
      return it && typeof it === 'object' ? it : null
    } catch {
      return null // the first time, or damaged: the folders are chosen again and the files are read again
    }
  }
  const save = (/** @type {string} */ path, /** @type {unknown} */ what) => saveBytes(path, Buffer.from(JSON.stringify(what)))
  /** @type {Promise<unknown>} */
  let keeping = Promise.resolve()
  /** What was read of the files, one after another: an app that is closed half way goes on from here. */
  const keepKnown = () => (keeping = keeping.catch(() => {}).then(() => save(index, { reader: READER, files: Object.fromEntries(known) })))
  await mkdir(data, { recursive: true })
  let folders = cleanFolders((await load(settings))?.folders)
  const kept = await load(index)
  /** By path. @type {Map<string, Known>} */
  let known = new Map(kept?.reader === READER && kept.files && typeof kept.files === 'object' ? Object.entries(kept.files) : [])
  /** @type {Shelved[]} */
  let volumes = []
  /** Where each one is. @type {Map<string, { path: string, size: number, mtime: number }>} */
  let places = new Map()
  /** @type {Map<string, Partial<Status['folders'][number]>>} */
  let troubles = new Map()
  /** @type {Status['phase']} */
  let phase = folders.length ? 'looking' : 'new'
  let [read, total, version, round] = [0, 0, 0, 0]
  /** @type {Map<string, ReturnType<typeof openBook>>} */
  const open = new Map()

  /** @param {string} path @param {Known} it @returns {Shelved | null} */
  const shelved = (path, it) => (it.trouble || !it.pages ? null : { id: idOf(path), series: String(it.series), number: it.number ?? null, title: it.title ?? '', pages: it.pages, rtl: it.rtl ?? null, mark: `${it.size}-${it.mtime}`, ...(it.author ? { author: it.author } : {}), ...(it.year ? { year: it.year } : {}), ...(it.mode ? { mode: it.mode } : {}), ...(it.book ? { book: it.book } : {}) })
  /** @param {{ path: string, size: number, mtime: number }[]} files */
  function build(files) {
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
      const { volume: { series, number, title, pages, rtl, author, year, mode, book }, strangers } = await openBook(path, '')
      if (looseZip && strangers) return { size, mtime, trouble: 'other' }
      return { size, mtime, series, number, title, pages, rtl, author, year, ...(mode ? { mode } : {}), ...(book ? { book } : {}) }
    } catch (error) {
      if (!(error instanceof ComicError)) return null
      if (isProtectedError(error)) return { size, mtime, trouble: 'protected' }
      return { size, mtime, trouble: looseZip || error.code === 'unsupported_format' ? 'other' : 'broken' }
    }
  }

  async function goThrough(/** @type {number} */ mine) {
    const stopped = () => mine !== round
    /** @type {(import('../scan.mjs').FileRecord)[]} */
    const files = []
    /** @type {typeof troubles} */
    const found = new Map()
    phase = folders.length ? 'looking' : 'new'
    for (const root of folders) {
      const got = await scan(root, { stopped, folders, kind: kindOf })
      if (stopped()) return
      const archives = got.files.filter((f) => f.kind === 'audio')
      const others = got.files.filter((f) => f.kind === 'image')
      const loose = got.files.filter((f) => f.kind === 'cue')
      const imageDirs = imageFoldersFrom(loose, [...archives, ...others], root)
      const here = [...archives, ...imageDirs]
      files.push(...here.filter((f) => !f.cloud))
      found.set(root, {
        trouble: got.away ? 'away' : got.closed.includes(root) ? 'closed' : here.length ? null : 'empty',
        others: others.length, cloud: here.filter((f) => f.cloud).length
      })
    }
    const todo = files.filter((f) => {
      const it = known.get(f.path)
      return !it || it.size !== f.size || it.mtime !== f.mtime
    })
    ;[read, total] = [0, todo.length]
    build(files)
    if (todo.length) phase = 'reading'
    let shown = performance.now()
    const hands = Array.from({ length: AT_ONCE }, async () => {
      for (let f; !stopped() && (f = todo.shift());) {
        const it = await look(f)
        if (stopped()) return
        if (it) known.set(f.path, it)
        read++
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
      const of = files.filter((f) => f.root === root).map((f) => known.get(f.path)?.trouble)
      const locked = of.filter((t) => t === 'protected').length
      Object.assign(says, { others: Number(says.others) + of.filter((t) => t === 'other').length, broken: of.filter((t) => t === 'broken').length, ...(locked ? { protected: locked } : {}) })
    }
    troubles = found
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
    going = goThrough(mine).catch((error) => {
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
    status: () => ({ phase, read, total, volumes: volumes.length, version, folders: folders.map((path) => ({ path, trouble: null, others: 0, broken: 0, cloud: 0, ...troubles.get(path) })) }),
    refresh,
    /** Looks again, if it did not just now. */
    glance() {
      if (phase !== 'looking' && phase !== 'reading' && performance.now() - looked > 60000) void refresh()
    },
    /** Once nothing is being looked at: for the tools and the checks. */
    settled: async () => { while (going) { const was = going; await was; if (was === going) return } },
    /** @param {unknown} said */
    async setFolders(said) {
      folders = cleanFolders(said)
      troubles = new Map()
      await save(settings, { folders })
      void refresh()
    },
    /** One page, from 0; null when there is no such volume or page. @param {string} id @param {number} n @returns {Promise<{ bytes: Buffer, type: string } | null>} */
    async page(id, n) {
      const comic = await opened(id)
      if (!comic || !Number.isInteger(n) || n < 0 || n >= comic.volume.pages) return null
      return comic.page(n)
    }
  }
}
/** @typedef {Awaited<ReturnType<typeof openComics>>} Comics */
