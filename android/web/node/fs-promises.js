// The part of node:fs/promises that server/library/ uses. What is under DATA is the app's own and is kept by the
// WebView; everything else is the person's music, which the Android half only lets be read.
import { Buffer } from 'buffer/index.js'

export const DATA = '/data'
const isOurs = (/** @type {string} */ path) => path.startsWith(`${DATA}/`)
const HEAD = 64 * 1024 // what server/library/tags.mjs reads at once from the start of a file
const FRESH = 3000 // milliseconds a folder's listing answers for its files: a scan asks about each just after it
const AT_ONCE = 2 << 20 // bytes the Android half gives in one answer, as `MusicFiles.read` has it: it holds them whole, for each of those that ask at once

/** @typedef {import('../bridge.js').Stat} Stat */
/**
 * Where the bytes are. `head`: the start of a file, and how long the whole of it is.
 * @typedef {{
 *   list: (path: string) => Promise<(Stat & { name: string })[]>, stat: (path: string) => Promise<Stat>,
 *   read: (path: string, from: number, length: number) => Promise<{ bytes: Uint8Array, size: number }>
 * }} Music each fails with an error that has Node's `code`
 * @typedef {{ get: (path: string) => Promise<Uint8Array | string | undefined>, put: (path: string, what: Uint8Array | string) => Promise<void>, move: (from: string, to: string) => Promise<void>, remove: (path: string) => Promise<void> }} Store
 */
/** @type {{ music: Music, store: Store }} */
let from
export const use = (/** @type {typeof from} */ places) => void (from = places)

export const trouble = (/** @type {string} */ code, /** @type {string} */ path) => Object.assign(new Error(`${code}: ${path}`), { code })

/** By folder, what its listing said of its files. @type {Map<string, Map<string, Stat>>} */
const listed = new Map()

/** `blocks`: never none, which would say that it lies in the cloud. @param {Stat} s */
const statsOf = ({ dir, size, mtime }) => ({ size, mtimeMs: mtime, blocks: 1, isFile: () => !dir, isDirectory: () => dir })

export async function readdir(/** @type {string} */ path) {
  const entries = await from.music.list(path)
  listed.set(path, new Map(entries.map((e) => [e.name, e])))
  setTimeout(() => listed.delete(path), FRESH)
  return entries.map((e) => ({ name: e.name, isDirectory: () => e.dir, isSymbolicLink: () => false }))
}

export async function stat(/** @type {string} */ path) {
  if (isOurs(path)) {
    const what = await from.store.get(path)
    if (what === undefined) throw trouble('ENOENT', path)
    return statsOf({ dir: false, size: what.length, mtime: 0 })
  }
  const cut = path.lastIndexOf('/')
  const said = listed.get(path.slice(0, cut))?.get(path.slice(cut + 1))
  return statsOf(said ?? await from.music.stat(path))
}
export const access = (/** @type {string} */ path) => stat(path).then(() => {})
// There are no links here: everything is where it says.
export const realpath = async (/** @type {string} */ path) => path
export const readlink = async (/** @type {string} */ path) => Promise.reject(trouble('EINVAL', path))

/** The file that was read last, how long it is and when that was said. A PDF is read in hundreds of pieces, and it is opened for each. */
let latest = { path: '', size: 0, at: 0 }
/** @param {string} path @param {number} at @param {number} length */
async function piece(path, at, length) {
  const it = await from.music.read(path, at, length)
  latest = { path, size: it.size, at: performance.now() }
  return it
}

/** For reading, a piece at a time. @param {string} path */
export async function open(path) {
  const whole = isOurs(path) ? await from.store.get(path) : null
  if (whole === undefined) throw trouble('ENOENT', path)
  const own = typeof whole === 'string' ? Buffer.from(whole) : whole
  // Its start tells how long it is, and is what most want of it. Of one that was read a moment ago that is known, and it waits until it is wanted.
  const known = !own && latest.path === path && performance.now() - latest.at < FRESH
  const start = own ? { bytes: own, size: own.length } : known ? { bytes: null, size: latest.size } : await piece(path, 0, HEAD)
  const { size } = start
  let head = start.bytes
  return {
    stat: async () => statsOf({ dir: false, size, mtime: 0 }),
    /** @param {Uint8Array} into @param {number} at @param {number} length @param {number} pos */
    async read(into, at, length, pos) {
      const to = Math.min(pos + length, size)
      if (to <= pos) return { bytesRead: 0 }
      if (!head && to <= HEAD) head = (await piece(path, 0, HEAD)).bytes
      if (head && to <= head.length) {
        into.set(head.subarray(pos, to), at)
        return { bytesRead: to - pos }
      }
      // In pieces, so that what is read whole, such as a cover, is bounded by who asks for it and not by one answer.
      let done = 0
      while (pos + done < to) {
        const { bytes } = await piece(path, pos + done, Math.min(AT_ONCE, to - pos - done))
        if (!bytes.length) break
        into.set(bytes, at + done)
        done += bytes.length
      }
      return { bytesRead: done }
    },
    close: async () => {}
  }
}

export async function readFile(/** @type {string} */ path, /** @type {string} */ how = '') {
  const what = await from.store.get(path)
  if (what === undefined) throw trouble('ENOENT', path)
  if (how) return typeof what === 'string' ? what : new TextDecoder().decode(what)
  return Buffer.from(/** @type {string} */ (what))
}
export const writeFile = (/** @type {string} */ path, /** @type {Uint8Array | string} */ what) => from.store.put(path, what)
export const rename = (/** @type {string} */ path, /** @type {string} */ to) => from.store.move(path, to)
export const rm = (/** @type {string} */ path) => from.store.remove(path)
export const mkdir = async () => {}
