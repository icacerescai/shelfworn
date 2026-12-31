// Bounded, auto-cleaned temporary cache for large solid CBR/CB7 and compressed CBT archives on BOTH Windows and Android.
// Streams once through Shelfworn's sandboxed libarchive 3.8.12 WASM (zero bsdtar), writing only validated images/ComicInfo
// under flat safe filenames into %TEMP%/shelfworn-volume-cache (PC) or OPFS (Android WebView Worker).
import { createHash } from 'node:crypto'
import { mkdir, open, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fail, isInfo, LIMITS, ordered, PICTURE, range } from './common.mjs'
import { extractStreamEntry, listStream, unpackStream } from './wasm-archive.mjs'

const CACHE_DIR_NAME = 'shelfworn-volume-cache'
const CACHE_ROOT = join(process.env.TEMP || process.env.TMP || process.env.LOCALAPPDATA || '/tmp', CACHE_DIR_NAME)
/** Of this process alone: another Shelfworn may be open, and what it has unpacked is its own. */
const OURS = join(CACHE_ROOT, `p${process.pid}`)
const MAX_VOLUMES = 2
const MAX_CACHE_BYTES = LIMITS.unpacked // across cached volumes
/** Archives or solid spans larger than this unpack once into the bounded temp cache so every page reads in <1 ms. */
export const SOLID_INLINE_LIMIT = LIMITS.inline

/**
 * @typedef {{
 *   hasReady: (key: string) => Promise<boolean>,
 *   touchReady: (key: string) => Promise<void>,
 *   readSlot: (key: string, slot: string, most: number) => Promise<Buffer>,
 *   stage: (key: string) => Promise<{ write: (slot: string, bytes: Buffer) => Promise<void>, commit: (totalBytes: number) => Promise<void>, abort: () => Promise<void> }>,
 *   trim: (held: { has: (key: string) => boolean }) => Promise<void>,
 *   clear: () => Promise<void>
 * }} CacheBackend
 */

/** Parses a `.ready` JSON file safely. @param {string} raw */
function parseReady(raw) {
  try {
    const parsed = JSON.parse(raw)
    return { at: Number(parsed?.at) || 0, bytes: Number(parsed?.bytes) || 0 }
  } catch {
    return null
  }
}

/** Desktop (Node) bounded disk cache under `%TEMP%/shelfworn-volume-cache`.
 * @param {string} [ours] @param {typeof rename} [move] @param {(ms: number) => Promise<void>} [wait] @returns {CacheBackend} */
export function createDiskBackend(ours = OURS, move = rename, wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))) {
  const readyPath = (/** @type {string} */ key) => join(ours, key, '.ready')
  return {
    hasReady: (key) => stat(readyPath(key)).then(() => true, () => false),
    async touchReady(key) {
      const prev = parseReady(await readFile(readyPath(key), 'utf8').catch(() => ''))
      await writeFile(readyPath(key), JSON.stringify({ at: Date.now(), bytes: prev?.bytes ?? 0 })).catch(() => {})
    },
    async readSlot(key, slot, most) {
      const fh = await open(join(ours, key, slot), 'r')
      try {
        const s = await fh.stat()
        if (!s.isFile()) fail('invalid_archive')
        if (s.size > most) fail(most === LIMITS.xml ? 'metadata_too_large' : 'page_too_large')
        return await range(fh, 0, s.size)
      } finally {
        await fh.close()
      }
    },
    async stage(key) {
      const dir = join(ours, key)
      const tmp = `${dir}.tmp`
      await rm(tmp, { recursive: true, force: true }).catch(() => {})
      await mkdir(tmp, { recursive: true })
      return {
        write: (slot, bytes) => writeFile(join(tmp, slot), bytes),
        async commit(totalBytes) {
          await writeFile(join(tmp, '.ready'), JSON.stringify({ at: Date.now(), bytes: totalBytes }))
          await rm(dir, { recursive: true, force: true }).catch(() => {})
          for (let attempt = 0; ; attempt++) {
            try {
              await move(tmp, dir)
              break
            } catch (error) {
              if (attempt >= 4 || !['EPERM', 'EACCES', 'EBUSY'].includes(/** @type {NodeJS.ErrnoException} */ (error).code ?? '')) throw error
              await wait((attempt + 1) * 100)
            }
          }
        },
        abort: () => rm(tmp, { recursive: true, force: true }).catch(() => {})
      }
    },
    async trim(held) {
      const items = await readdir(ours, { withFileTypes: true }).catch(() => [])
      /** @type {{ name: string, path: string, at: number, bytes: number }[]} */
      const dirs = []
      for (const item of items) {
        if (!item.isDirectory()) continue
        const p = join(ours, item.name)
        if (item.name.endsWith('.tmp')) {
          if (held.has(item.name.slice(0, -'.tmp'.length))) continue
          await rm(p, { recursive: true, force: true }).catch(() => {})
          continue
        }
        const meta = parseReady(await readFile(join(p, '.ready'), 'utf8').catch(() => ''))
        if (!meta) {
          if (!held.has(item.name)) await rm(p, { recursive: true, force: true }).catch(() => {})
          continue
        }
        dirs.push({ name: item.name, path: p, at: meta.at, bytes: meta.bytes })
      }
      dirs.sort((a, b) => a.at - b.at)
      let totalBytes = dirs.reduce((s, d) => s + d.bytes, 0)
      let count = dirs.length
      for (const d of dirs) {
        if (held.has(d.name)) continue
        if (count <= MAX_VOLUMES && totalBytes <= MAX_CACHE_BYTES) break
        await rm(d.path, { recursive: true, force: true }).catch(() => {})
        totalBytes -= d.bytes
        count--
      }
    },
    clear: () => rm(ours, { recursive: true, force: true, maxRetries: 3 }).catch(() => {})
  }
}

/** Whether a process is still there. @param {number} pid */
function isOpen(pid) {
  try {
    return process.kill(pid, 0)
  } catch (error) {
    return /** @type {NodeJS.ErrnoException} */ (error).code === 'EPERM'
  }
}

/** Removes what a Shelfworn that could not close as it should left unpacked on this PC. */
export async function clearFallen() {
  if (process.platform === 'android') return
  for (const name of await readdir(CACHE_ROOT).catch(() => [])) {
    const pid = Number(/^p(\d+)$/.exec(name)?.[1])
    if (pid && !isOpen(pid)) await rm(join(CACHE_ROOT, name), { recursive: true, force: true }).catch(() => {})
  }
}

/** Android WebView Worker bounded OPFS cache (`navigator.storage.getDirectory()`). @returns {CacheBackend | null} */
function createOpfsBackend() {
  const storage = /** @type {any} */ (globalThis.navigator?.storage)
  if (!storage || typeof storage.getDirectory !== 'function') return null

  const rootDir = async () => {
    const root = await storage.getDirectory()
    return root.getDirectoryHandle(CACHE_DIR_NAME, { create: true })
  }
  const writeOpfsFile = async (/** @type {any} */ dir, /** @type {string} */ name, /** @type {Uint8Array} */ bytes) => {
    const fh = await dir.getFileHandle(name, { create: true })
    if (typeof fh.createSyncAccessHandle === 'function') {
      const sync = await fh.createSyncAccessHandle()
      try {
        sync.truncate(0)
        sync.write(bytes, { at: 0 })
        sync.flush()
      } finally {
        sync.close()
      }
      return
    }
    const w = await fh.createWritable()
    await w.write(bytes)
    await w.close()
  }
  const readOpfsText = async (/** @type {any} */ dir, /** @type {string} */ name) => {
    try {
      const fh = await dir.getFileHandle(name)
      return await (await fh.getFile()).text()
    } catch {
      return ''
    }
  }

  return {
    async hasReady(key) {
      try {
        const root = await rootDir()
        const dir = await root.getDirectoryHandle(key)
        const text = await readOpfsText(dir, '.ready')
        return parseReady(text) !== null
      } catch {
        return false
      }
    },
    async touchReady(key) {
      try {
        const root = await rootDir()
        const dir = await root.getDirectoryHandle(key)
        const prev = parseReady(await readOpfsText(dir, '.ready'))
        await writeOpfsFile(dir, '.ready', Buffer.from(JSON.stringify({ at: Date.now(), bytes: prev?.bytes ?? 0 })))
      } catch { /* ignore */ }
    },
    async readSlot(key, slot, most) {
      const root = await rootDir()
      const dir = await root.getDirectoryHandle(key)
      const fh = await dir.getFileHandle(slot)
      const file = await fh.getFile()
      if (file.size > most) fail(most === LIMITS.xml ? 'metadata_too_large' : 'page_too_large')
      return Buffer.from(await file.arrayBuffer())
    },
    async stage(key) {
      const root = await rootDir()
      await root.removeEntry(key, { recursive: true }).catch(() => {})
      const dir = await root.getDirectoryHandle(key, { create: true })
      return {
        write: (slot, bytes) => writeOpfsFile(dir, slot, bytes),
        commit: (totalBytes) => writeOpfsFile(dir, '.ready', Buffer.from(JSON.stringify({ at: Date.now(), bytes: totalBytes }))),
        abort: () => root.removeEntry(key, { recursive: true }).catch(() => {})
      }
    },
    async trim(held) {
      const root = await rootDir()
      /** @type {{ name: string, at: number, bytes: number }[]} */
      const dirs = []
      for await (const [name, handle] of root.entries()) {
        if (handle.kind !== 'directory') continue
        const meta = parseReady(await readOpfsText(handle, '.ready'))
        if (!meta) {
          if (!held.has(name)) await root.removeEntry(name, { recursive: true }).catch(() => {})
          continue
        }
        dirs.push({ name, at: meta.at, bytes: meta.bytes })
      }
      dirs.sort((a, b) => a.at - b.at)
      let totalBytes = dirs.reduce((s, d) => s + d.bytes, 0)
      let count = dirs.length
      for (const d of dirs) {
        if (held.has(d.name)) continue
        if (count <= MAX_VOLUMES && totalBytes <= MAX_CACHE_BYTES) break
        await root.removeEntry(d.name, { recursive: true }).catch(() => {})
        totalBytes -= d.bytes
        count--
      }
    },
    async clear() {
      const root = await storage.getDirectory()
      await root.removeEntry(CACHE_DIR_NAME, { recursive: true }).catch(() => {})
    }
  }
}

/** @type {CacheBackend | null} */
let customBackend = null
/** @type {CacheBackend | null} */
let defaultBackend = null

/** Allows tests (including Android-bundle tests in Node) to inject a bounded cache backend. @param {CacheBackend | null} backend */
export function setCacheBackend(backend) {
  customBackend = backend
}

/** Resolves the active cache backend (desktop disk or Android OPFS), or null if unavailable. */
function backend() {
  if (customBackend) return customBackend
  if (!defaultBackend) {
    defaultBackend = process.platform === 'android' ? createOpfsBackend() : createDiskBackend()
  }
  return defaultBackend
}

/** Deterministic short cache key for a file's path, size and mtime. @param {string} path @param {number} size @param {number} mtime */
const cacheKey = (path, size, mtime) => createHash('sha1').update(`${path}|${size}|${Math.round(mtime)}`).digest('hex').slice(0, 16)

/** @type {Map<string, Promise<void>>} */
const unpacking = new Map()
/** Set as the program closes: nothing more is unpacked. */
let closing = false
/** How many are unpacking or reading each volume now: the clean-up leaves those alone. @type {Map<string, number>} */
const held = new Map()
/** Pages unpacked so far, of any volume: one that waits for another goes on while this grows. */
let steps = 0
/** Live progress for archives currently streaming into the temporary cache, keyed by archive path. @type {Map<string, { done: number, total: number, fraction: number }>} */
const activeProgress = new Map()

/** Returns live unpacking progress for `path`, or `busy: false` when idle. @param {string} path */
export function unpackProgressOf(path) {
  const cur = activeProgress.get(path)
  return cur ? { busy: true, ...cur, steps } : { busy: false, done: 0, total: 0, fraction: 0, steps }
}

/** Whether this archive is already unpacked in the bounded temporary cache. @param {string} path @param {number} size @param {number} mtime */
export async function hasCachedArchive(path, size, mtime) {
  const store = backend()
  return store ? store.hasReady(cacheKey(path, size, mtime)) : false
}

/** @typedef {{ path: string, size: number, mtime: number, wanted: Map<string, { slot: string, most: number }>, total: number, tar?: boolean }} Unpackable a volume to unpack whole; `total`: the bytes its pages say they take */

/** Streams a volume once through WASM into the cache, unless it is there. @param {Unpackable} volume @param {string} key @param {CacheBackend} store */
async function unpack({ path, wanted, tar }, key, store) {
  if (await store.hasReady(key)) return store.touchReady(key)
  activeProgress.set(path, { done: 0, total: wanted.size, fraction: 0 })
  try {
    await store.trim(held)
    const staged = await store.stage(key)
    try {
      const written = await unpackStream(path, {
        wanted,
        tar,
        maxTotalBytes: MAX_CACHE_BYTES,
        onEntry: async (slot, bytes) => (closing ? fail('closed') : staged.write(slot, bytes)),
        onProgress: ({ done, total }) => {
          steps++
          activeProgress.set(path, { done, total, fraction: total > 0 ? Math.min(1, done / total) : 0 })
        }
      })
      await staged.commit(written)
    } catch (error) {
      await staged.abort()
      if (/** @type {{ name?: string }} */ (error)?.name === 'QuotaExceededError') fail('archive_too_large')
      throw error
    }
    await store.trim(held)
  } finally {
    activeProgress.delete(path)
  }
}

/** Refuses a volume whose pages would not fit once unpacked. @param {Unpackable} volume */
export function assertFits(volume) {
  if (volume.total > MAX_CACHE_BYTES) fail('archive_too_large')
}

/**
 * One entry of a volume that is unpacked whole into the bounded temporary cache the first time.
 * @param {Unpackable} volume @param {string} slot @param {number} most
 */
export async function readUnpacked(volume, slot, most) {
  const store = backend()
  if (!store) fail('archive_too_large')
  if (closing) fail('closed')
  assertFits(volume)
  const key = cacheKey(volume.path, volume.size, volume.mtime)
  held.set(key, (held.get(key) ?? 0) + 1)
  try {
    let job = unpacking.get(key)
    if (!job) unpacking.set(key, job = unpack(volume, key, store).finally(() => unpacking.delete(key)))
    await job
    return await store.readSlot(key, slot, most)
  } finally {
    const left = (held.get(key) ?? 1) - 1
    if (left) held.set(key, left)
    else held.delete(key)
  }
}

/**
 * Opens a CB7 or compressed CBT archive via streaming libarchive 3.8.12 WASM.
 * Small archives stream entries directly; large solid archives (> 16 MiB) stream page 0 directly for fast shelf scans
 * and unpack once into the bounded temporary cache (disk on PC, OPFS on Android) when reading pages.
 * @param {string} path @param {'cb7' | 'cbt' | 'cbr'} format
 * @returns {Promise<import('./common.mjs').BookSource>}
 */
export async function openWasmArchive(path, format) {
  const infoStat = await stat(path)
  const tar = format === 'cbt'
  const { size, entries: found, strangers } = await listStream(path, tar)
  const rawOrder = new Map(found.map((e, i) => [e.name, i]))
  const entries = [...found].sort(ordered)
  const pages = entries.filter((e) => PICTURE.test(e.name))
  if (!pages.length) fail('no_pages')
  const info = entries.filter((e) => isInfo(e.name)).sort((a, b) => a.name.split('/').length - b.name.split('/').length)[0]

  /** @type {Map<string, { slot: string, most: number }>} */
  const wanted = new Map()
  pages.forEach((p, idx) => wanted.set(p.name, { slot: `p${idx}`, most: LIMITS.page }))
  if (info) wanted.set(info.name, { slot: 'meta', most: LIMITS.xml })
  /** @type {Unpackable} */
  const volume = { path, size: infoStat.size, mtime: infoStat.mtimeMs, wanted, tar, total: pages.reduce((s, p) => s + p.size, 0) + (info?.size ?? 0) }
  if (size > SOLID_INLINE_LIMIT) assertFits(volume)

  /** @param {string} name @param {string} slot @param {number} most @param {boolean} allowDirect */
  async function readEntry(name, slot, most, allowDirect) {
    if (size <= SOLID_INLINE_LIMIT) return extractStreamEntry(path, name, most, tar)
    const isNearStart = (rawOrder.get(name) ?? Infinity) <= 3
    if (allowDirect && isNearStart && !(await hasCachedArchive(path, infoStat.size, infoStat.mtimeMs))) {
      return extractStreamEntry(path, name, most, tar)
    }
    return readUnpacked(volume, slot, most)
  }

  const infoIsLate = Boolean(info && size > SOLID_INLINE_LIMIT && (rawOrder.get(info.name) ?? Infinity) > 3)

  return {
    format,
    mode: 'pages',
    pages: pages.length,
    strangers,
    async page(number) {
      if (!Number.isInteger(number) || number < 0 || number >= pages.length) fail('page_not_found')
      return readEntry(pages[number].name, `p${number}`, LIMITS.page, number === 0)
    },
    async metadata() {
      if (!info) return null
      // Never block opening or shelf scanning for 15+ s on a late ComicInfo.xml in a huge solid CB7;
      // return null immediately and fill in details via deferredMetadata() once unpacked into cache.
      if (infoIsLate && !(await hasCachedArchive(path, infoStat.size, infoStat.mtimeMs))) return null
      return readEntry(info.name, 'meta', LIMITS.xml, true)
    },
    async deferredMetadata() {
      if (!info || !infoIsLate) return null
      if (!(await hasCachedArchive(path, infoStat.size, infoStat.mtimeMs))) return null
      return readUnpacked(volume, 'meta', LIMITS.xml).catch(() => null)
    }
  }
}

/** The longest that closing the program waits for it: what is left then goes the next time, with `clearFallen`. */
const PARTING = 2000

/** Stops unpacking and removes what was unpacked: the program is closing. */
export async function closeUnpackCache() {
  closing = true
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let enough
  await Promise.race([
    Promise.allSettled(unpacking.values()).then(clearUnpackCache),
    new Promise((resolve) => { enough = setTimeout(resolve, PARTING) })
  ])
  clearTimeout(enough)
}

/** Removes all cached temporary unpacked volumes. */
export async function clearUnpackCache() {
  const store = backend()
  if (store) await store.clear()
}
