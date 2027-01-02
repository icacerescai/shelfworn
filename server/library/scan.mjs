// What is in the music's folders: names, sizes and dates. No file is opened here, so none that lies
// only in the cloud is downloaded; which ones do is found out too, and nobody opens them later.
import { spawn } from 'node:child_process'
import { access, readdir, readlink, realpath, stat } from 'node:fs/promises'
import { basename, dirname, extname, join, parse, resolve } from 'node:path'
import { PROGRAMS } from '../programs.mjs'
import { isIn, pathKey } from './model.mjs'
import { isAudio } from './tags.mjs'

/** @typedef {import('./model.mjs').FileRecord} FileRecord */

const IMAGE = /^\.(jpe?g|png|webp)$/i
const SKIP = /^(\$recycle\.bin|system volume information|windows|program files.*|programdata|appdata|node_modules|\..*)$/i
const AT_ONCE = 8 // folders looked into at the same time
const DEEP = 24 // folders one inside another
/** Offline, or to be brought on opening or on reading. */
const IN_CLOUD = 0x1000 | 0x40000 | 0x400000

/** @param {string} path @returns {'audio' | 'image' | 'cue' | null} */
const kindOf = (path) => (isAudio(path) ? 'audio' : IMAGE.test(extname(path)) ? 'image' : extname(path).toLowerCase() === '.cue' ? 'cue' : null)

/** Runs a piece of PowerShell; what it wrote by then if it takes too long. @param {string} script @param {{ input?: string, ms?: number, sta?: boolean }} [how] @returns {Promise<{ text: string, whole: boolean }>} */
export function powershell(script, { input = '', ms = 60000, sta = false } = {}) {
  return new Promise((resolve) => {
    const utf8 = '[Console]::OutputEncoding = [Console]::InputEncoding = New-Object Text.UTF8Encoding $false; '
    const child = spawn(PROGRAMS.powershell, ['-NoProfile', '-NonInteractive', ...(sta ? ['-STA'] : []), '-Command', utf8 + script], { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] })
    /** @type {Buffer[]} */
    const parts = []
    const done = (/** @type {boolean} */ whole) => {
      clearTimeout(timer)
      resolve({ text: Buffer.concat(parts).toString('utf8'), whole })
    }
    const timer = setTimeout(() => {
      child.kill()
      done(false)
    }, ms)
    child.stdout.on('data', (d) => parts.push(d))
    child.on('error', () => done(false))
    child.on('close', (code) => done(code === 0))
    child.stdin.on('error', () => {}) // it left before reading
    child.stdin.end(input)
  })
}

/** Windows' own marks on some files, without opening them: null where it does not say. @param {string[]} paths @returns {Promise<(number | null)[]>} */
async function marksOf(paths) {
  if (process.platform !== 'win32') return paths.map(() => 0)
  const { text } = await powershell('while ($null -ne ($p = [Console]::In.ReadLine())) { try { [int][IO.File]::GetAttributes($p) } catch { "x" } }', { input: paths.join('\n') + '\n', ms: 120000 + paths.length * 20 })
  const lines = text.split(/\r?\n/)
  return paths.map((_, i) => (/^\d+$/.test(lines[i] ?? '') ? Number(lines[i]) : null))
}

// Some disks of other makes cannot say where a folder really is: then it is where it seems.
const real = (/** @type {string} */ path) => realpath(path).catch(() => path)
/** On another PC: `\\\\server\\share`, however it is written. */
const isFar = (/** @type {string} */ path) => /^[\\/]{2}(?!\?[\\/][a-z]:[\\/])/i.test(path)

/** Remote browsing needs a selected folder or a path offered by the browser. @param {string} where @param {string | null} destination @param {string[]} selected @param {string[]} offered */
export function browseAllowed(where, destination, selected, offered) {
  if (!destination || !isFar(destination)) return true
  const key = pathKey(where)
  return offered.some((path) => pathKey(path) === key) || selected.some((path) => isIn(key, pathKey(path)))
}

/**
 * The address on another PC that a path leads to through its links, or null. It is found by reading the links
 * and no more: only to ask Windows about such an address is already to call there, with the person's name.
 * @param {string} path @param {(path: string) => Promise<string>} [read] what a link says @returns {Promise<string | null>}
 */
/** @param {string} path @param {(path: string) => Promise<string>} read @param {{ left: number }} [budget] @param {Set<string>} [seen] @returns {Promise<{ path: string, far: string | null, loop: boolean }>} */
async function walkLinks(path, read, budget = { left: 40 }, seen = new Set()) {
  if (isFar(path)) return { path, far: path, loop: false }
  let { root: at } = parse(path)
  const parts = path.slice(at.length).split(/[\\/]+/).filter(Boolean)
  for (const [i, part] of parts.entries()) {
    at = join(at, part)
    const to = await read(at).catch(() => null) // OneDrive's files look like links and are not
    if (to === null) continue
    if (seen.has(pathKey(at))) return { path: at, far: null, loop: true }
    seen.add(pathKey(at))
    const next = resolve(dirname(at), to)
    const found = budget.left-- > 0 ? await walkLinks(next, read, budget, seen) : { path: '\0', far: '\0', loop: false }
    seen.delete(pathKey(at))
    if (found.loop) return found
    if (found.far) return { path: join(found.path, ...parts.slice(i + 1)), far: join(found.far, ...parts.slice(i + 1)), loop: false }
    at = found.path
  }
  return { path: at, far: null, loop: false }
}
/** @param {string} path @param {(path: string) => Promise<string>} [read] @param {number} [links] @param {Set<string>} [seen] */
export async function farEnd(path, read = readlink, links = 40, seen = new Set()) {
  return (await walkLinks(path, read, { left: links }, seen)).far
}
/** Where the folders chosen really are. @param {string[]} folders @param {(path: string) => Promise<string>} [read] @param {(path: string) => Promise<string>} [locate] */
const homesOf = (folders, read = readlink, locate = realpath) => Promise.all(folders.map(async (path) => {
  const walked = await walkLinks(path, read)
  return pathKey(walked.far ?? await locate(path).catch(() => walked.path))
}))

/** Whether a path (or any folder along it) resolves via links outside the folders chosen: somebody else put it there. @param {string} path @param {string[]} folders @param {{ read?: (path: string) => Promise<string>, real?: (path: string) => Promise<string> }} [how] */
export async function isStray(path, folders, { read = readlink, real: locate = realpath } = {}) {
  const walked = await walkLinks(path, read)
  if (walked.loop) return true
  const target = walked.far ?? (await locate(path).catch((error) => ['ENOENT', 'ELOOP', 'ENOTDIR'].includes(error.code) ? null : walked.path))
  if (target === null || target.includes('\0')) return true
  return !(await homesOf(folders, read, locate)).some((home) => isIn(pathKey(target), home))
}

/** Whether an error says that something is there and nobody is let in, which is not that it is gone. @param {string | undefined} code */
export const isShut = (code) => code === 'EACCES' || code === 'EPERM'
/** Why a folder cannot be reached, or null when it can. @param {string} path @returns {Promise<'away' | 'closed' | null>} */
export const whyNot = (path) => access(path).then(() => null, (error) => (isShut(error.code) ? 'closed' : 'away'))
export const isThere = async (/** @type {string} */ path) => (await whyNot(path)) !== 'away'

/**
 * Goes through a folder and those inside it, some at a time, each one once by where it really is: a link to
 * one already seen, or back to the one it lies in, leads nowhere new. Links wait until the folders
 * themselves are done, so what is in both is known by its own name.
 * @param {string} root
 * @param {(dir: string) => Promise<{ dirs: string[], links: string[] }>} look what a folder has inside
 * @param {() => boolean} stopped
 * @returns {Promise<boolean>} whether something was left
 */
async function walk(root, look, stopped) {
  /** @type {{ dir: string, is: string, depth: number }[]} */
  const next = [{ dir: root, is: await real(root), depth: 0 }]
  /** @type {{ dir: string, depth: number }[]} */
  const links = []
  const seen = new Set([pathKey(next[0].is)])
  const add = (/** @type {typeof next[number]} */ one) => {
    const key = pathKey(one.is)
    if (seen.has(key) || one.depth >= DEEP) return
    seen.add(key)
    next.push(one)
  }
  while (next.length + links.length && !stopped()) {
    const link = next.length ? undefined : links.shift()
    if (link) add({ ...link, is: await real(link.dir) })
    const some = next.splice(0, AT_ONCE)
    const found = await Promise.all(some.map(({ dir }) => look(dir)))
    found.forEach(({ dirs, links: to }, i) => {
      const { dir, is, depth } = some[i]
      for (const one of dirs) add({ dir: one, is: is === dir ? one : join(is, basename(one)), depth: depth + 1 })
      for (const one of to.sort()) links.push({ dir: one, depth: depth + 1 }) // always in the same order, so names do not change from one day to the next
    })
  }
  return next.length + links.length > 0
}

/** Where a telephone keeps sounds that are not music: Android's ringtones, WhatsApp's voice notes, and what the recorders of Samsung, Xiaomi, Realme and OnePlus make. */
const SOUNDS = /^(ringtones|whatsapp.* voice notes|voice recorder|sound_recorder|(call|standard|interview|meeting) recordings)$/i
/** Android's own too, but a disc can be called so: only right in Music, or beside a folder that no disc has. */
const ALERTS = /^(notifications|alarms)$/i
/** And this one only beside it: people keep music of their own in one. */
const RECORDINGS = /^recordings$/i
const TELEPHONE = /^(ringtones|dcim)$/i
const MUSIC = /^music$/i

/**
 * What a folder has, without the sounds of a telephone that are not music. In doubt they stay, and how long one lasts is never
 * asked: a short song is a song. Whoever chose one of those folders, or one inside it, asked for what it has.
 * @template {{ name: string }} T @param {T[]} inside @param {string} dir @param {string} root the folder chosen @returns {T[]}
 */
function withoutSounds(inside, dir, root) {
  if (root.split(/[\\/]/).some((name) => [SOUNDS, ALERTS, RECORDINGS].some((which) => which.test(name)))) return inside
  const inMusic = MUSIC.test(basename(dir))
  // With this file an app hides a folder, and all in it, from what plays music. Android does not heed one in Music, and on a PC it means nothing.
  if (process.platform === 'android' && dir !== root && !inMusic && inside.some(({ name }) => name === '.nomedia')) return []
  const telephone = inside.some(({ name }) => TELEPHONE.test(name))
  return inside.filter(({ name }) => !(SOUNDS.test(name) || ((inMusic || telephone) && ALERTS.test(name)) || (telephone && RECORDINGS.test(name))))
}

/**
 * Goes through a folder and all inside it.
 * @param {string} root
 * @param {{ onFolder?: (files: number) => void, stopped?: () => boolean, marks?: typeof marksOf, folders?: string[], kind?: (path: string) => FileRecord['kind'] | null }} [how] `folders`: all the ones chosen; `kind`: which files are wanted, by their names, if not those of music
 * @returns {Promise<{ files: FileRecord[], closed: string[], away: boolean, skipped?: string[] }>} `skipped`: links outside the chosen folders; `away`: the folder itself is not there
 */
export async function scanFolder(root, { onFolder = () => {}, stopped = () => false, marks = marksOf, folders = [root], kind: kindIs = kindOf } = {}) {
  /** @type {FileRecord[]} */
  const files = []
  /** @type {string[]} */
  const closed = []
  const suspects = /** @type {FileRecord[]} */ ([])
  const skipped = /** @type {string[]} */ ([])
  const rootHome = pathKey(await real(root))
  const chosenHomes = await homesOf(folders)
  let away = false
  const look = async (/** @type {string} */ dir) => {
    const inside = await readdir(dir, { withFileTypes: true }).catch(async (error) => {
      if (dir === root && (error.code === 'ENOENT' || !(await isThere(root)))) away = true
      else closed.push(dir)
      return []
    })
    /** @type {string[]} */
    const dirs = []
    /** @type {string[]} */
    const links = []
    await Promise.all((kindIs === kindOf ? withoutSounds(inside, dir, root) : inside).map(async (entry) => {
      const path = join(dir, entry.name)
      const kind = kindIs(path)
      if (entry.isDirectory()) return void (SKIP.test(entry.name) || dirs.push(path))
      // OneDrive's files and folders look like links: only what they are says it.
      if (!kind && !entry.isSymbolicLink()) return
      if (entry.isSymbolicLink()) {
        if (await isStray(path, folders)) {
          skipped.push(path) // Do not follow an untrusted destination merely to describe it.
          return
        }
      }
      const info = await stat(path).catch(() => null)
      if (info?.isDirectory()) {
        if (entry.isSymbolicLink()) {
          const target = await realpath(path).catch(() => null)
          // A separately chosen root supplies its own files; do not index them twice through this folder link.
          if (target && !isIn(pathKey(target), rootHome) && chosenHomes.some((home) => isIn(pathKey(target), home))) return
        }
        return void (SKIP.test(entry.name) || links.push(path))
      }
      if (!info?.isFile() || !kind) return
      /** @type {FileRecord} */
      const file = { path, root, size: info.size, mtime: Math.round(info.mtimeMs), kind }
      // On this PC's own disks a file without room of its own is in the cloud; small ones and some network drives say so too.
      if (info.size > 0 && info.blocks === 0) suspects.push(file)
      files.push(file)
    }))
    onFolder(files.length)
    return { dirs, links }
  }
  await walk(root, look, stopped)
  for (let i = 0; i < suspects.length && !stopped(); i += 2000) {
    const some = suspects.slice(i, i + 2000)
    const said = await marks(some.map((f) => f.path))
    // Without an answer it counts as in the cloud: the worst is a track that does not sound, never a download.
    some.forEach((f, k) => Object.assign(f, said[k] === null || Number(said[k]) & IN_CLOUD ? { cloud: true } : { sure: true }))
  }
  // Its cable was pulled half way: half a disk is not what there is.
  if (!away && !(await isThere(root))) away = true
  if (away) return { files: [], closed: [], away }
  files.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0))
  return { files, closed, away, ...(skipped.length ? { skipped: skipped.sort() } : {}) }
}

// --- Where somebody may keep their music ------------------------------------------------------------------

const MUSICAL = '(?i)m[uú]sic|musik|musique|muziek|flac|hi-?res|hi-?fi|lossless|\\bdsd|sacd|discos|\\bcds?\\b|[aá]lbum'

/** Windows' own music folder, and those at the root of a disk named like one. @returns {Promise<string[]>} */
export async function likelyFolders() {
  const { text } = await powershell(`[Environment]::GetFolderPath('MyMusic')
foreach ($d in [IO.DriveInfo]::GetDrives()) { if ($d.IsReady -and $d.DriveType -ne 'CDRom') { foreach ($f in [IO.Directory]::EnumerateDirectories($d.Name)) { if ([IO.Path]::GetFileName($f) -match '${MUSICAL}') { $f } } } }`, { ms: 8000 })
  return text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean)
}

/**
 * About how many discs a folder has: the folders with music, where CD1 and CD2 are one. Only names are read.
 * @param {string} root @param {number} [ms] after which it says what it has @param {string[]} [folders] @returns {Promise<{ discs: number, more: boolean }>}
 */
export async function countDiscs(root, ms = 4000, folders = [root]) {
  const until = performance.now() + ms
  const discs = new Set()
  const more = await walk(root, async (dir) => {
    const inside = withoutSounds(await readdir(dir, { withFileTypes: true }).catch(() => []), dir, root)
    if (inside.some((e) => !e.isDirectory() && isAudio(e.name))) discs.add(pathKey(/^(cd|dis[ck]|disco|part)[\s._-]*\d/i.test(basename(dir)) ? join(dir, '..') : dir))
    const all = inside.filter((e) => !SKIP.test(e.name))
    const of = (/** @type {typeof all} */ some) => some.map((e) => join(dir, e.name))
    // A link to a folder, or one of OneDrive's, has no kind of file in its name.
    const links = of(all.filter((e) => e.isSymbolicLink() && !extname(e.name)))
    const stray = await Promise.all(links.map((path) => isStray(path, folders)))
    return { dirs: of(all.filter((e) => e.isDirectory())), links: links.filter((_, i) => !stray[i]) }
  }, () => performance.now() > until || discs.size > 20000)
  return { discs: discs.size, more }
}

/** @returns {Promise<{ path: string, discs: number, more: boolean }[]>} the ones with music first */
export async function findFolders(likely = likelyFolders) {
  const paths = [...new Map((await likely()).map((p) => [pathKey(p), p])).values()]
  const found = await Promise.all(paths.map(async (path) => ({ path, ...(await countDiscs(path)) })))
  return found.sort((a, b) => b.discs - a.discs)
}

/** Windows' own window to choose a folder. @param {string} title @returns {Promise<string | null>} */
export async function chooseFolder(title) {
  const { text } = await powershell(`$t = [Console]::In.ReadLine(); Add-Type -AssemblyName System.Windows.Forms
$top = New-Object Windows.Forms.Form -Property @{ TopMost = $true; ShowInTaskbar = $false }
$d = New-Object Windows.Forms.FolderBrowserDialog -Property @{ Description = $t; ShowNewFolderButton = $false }
if ($d.ShowDialog($top) -eq 'OK') { $d.SelectedPath }`, { input: `${title}\n`, ms: 10 * 60000, sta: true })
  return text.trim() || null
}

/**
 * The folders inside one, for a window that has no keyboard to write a place: nothing says the drives.
 * @param {string} where an absolute place, or '' for the drives @returns {Promise<{ path: string, parent: string | null, folders: { name: string, path: string }[] }>}
 */
export async function browseFolders(where) {
  const folder = where.trim()
  if (!folder) {
    const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('').map((l) => `${l}:\\`)
    const here = await Promise.all(letters.map((path) => Promise.race([access(path).then(() => true, () => false), new Promise((r) => setTimeout(() => r(false), 600))])))
    return { path: '', parent: null, folders: letters.filter((_, i) => here[i]).map((path) => ({ name: path, path })) }
  }
  if (!/^([a-z]:[\\/]|\\\\[^\\/]+[\\/][^\\/]+)/i.test(folder)) throw new Error('not a whole place')
  const path = resolve(folder)
  const inside = await readdir(path, { withFileTypes: true })
  const up = dirname(path)
  const folders = inside.filter((e) => (e.isDirectory() || (e.isSymbolicLink() && !extname(e.name))) && !SKIP.test(e.name))
    .map((e) => ({ name: e.name, path: join(path, e.name) }))
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }))
    .slice(0, 500)
  return { path, parent: up === path ? '' : up, folders }
}
