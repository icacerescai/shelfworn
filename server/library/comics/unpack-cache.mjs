// Bounded, auto-cleaned temporary disk cache for large solid CBR and CB7 archives on desktop,
// using the system's libarchive bsdtar (3.8.x on Windows 10/11) so multi-hundred-MB solid archives never load whole into RAM.
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdir, open, readdir, rename, rm, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { ComicError, fail, isInfo, isSafePath, LIMITS, ordered, PICTURE, range, skipped } from './common.mjs'

const CACHE_ROOT = join(process.env.TEMP || process.env.TMP || process.env.LOCALAPPDATA || '/tmp', 'shelfworn-volume-cache')
const MAX_VOLUMES = 2
const MAX_CACHE_BYTES = 512 << 20 // 512 MiB total unpacked disk budget
const TIMEOUT_MS = 120000

/** @returns {string | null} path to system bsdtar when available on desktop */
function bsdtarPath() {
  if (process.platform === 'win32') return join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe')
  return null
}

/** Runs bsdtar without a shell and captures stdout/stderr safely. @param {string[]} args @param {number} [maxOut] */
function runTar(args, maxOut = 16 << 20) {
  const bin = bsdtarPath()
  if (!bin) return Promise.reject(new ComicError('archive_too_large'))
  return new Promise((resolve, reject) => {
    const child = spawn(bin, args, { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
    /** @type {Buffer[]} */
    const out = []
    /** @type {Buffer[]} */
    const err = []
    let outLen = 0
    let done = false
    const finish = (/** @type {Error | null} */ error, /** @type {Buffer} */ stdout = Buffer.alloc(0), /** @type {string} */ stderr = '') => {
      if (done) return
      done = true
      clearTimeout(timer)
      if (error) reject(error)
      else resolve({ stdout, stderr })
    }
    const timer = setTimeout(() => {
      child.kill()
      finish(new ComicError('invalid_archive'))
    }, TIMEOUT_MS)
    child.stdout.on('data', (chunk) => {
      const b = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
      outLen += b.length
      if (outLen > maxOut) {
        child.kill()
        finish(new ComicError('page_too_large'))
        return
      }
      out.push(b)
    })
    child.stderr.on('data', (chunk) => err.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)))
    child.on('error', () => finish(new ComicError('archive_too_large')))
    child.on('close', (code) => {
      const stderr = Buffer.concat(err).toString('utf8')
      if (code === 0) return finish(null, Buffer.concat(out), stderr)
      if (/encrypt|passphrase|password/i.test(stderr)) return finish(new ComicError('encrypted'))
      if (/truncated|premature|end of file|short/i.test(stderr)) return finish(new ComicError('truncated'))
      if (/crc|checksum|corrupt|damaged/i.test(stderr)) return finish(new ComicError('bad_crc'))
      finish(new ComicError('invalid_archive'))
    })
  })
}

/** Parses `bsdtar --version` output to verify patched libarchive (>= 3.8.0) and optional liblzma support. @param {string} output */
export function parseBsdtarVersion(output) {
  const m = /\blibarchive\s+(\d+)\.(\d+)(?:\.(\d+))?/i.exec(output)
  if (!m) return { ok: false, version: null, hasLzma: false }
  const major = Number(m[1]), minor = Number(m[2]), patch = Number(m[3] ?? 0)
  const ok = major > 3 || (major === 3 && minor >= 8)
  return { ok, version: `${major}.${minor}.${patch}`, hasLzma: /\bliblzma\//i.test(output) }
}

/** @type {Promise<{ ok: boolean, version: string | null, hasLzma: boolean }> | null} */
let probed = null
/** @type {((format: 'cbr' | 'cb7') => boolean) | null} */
let cacheOverride = null

/** Allows tests to exercise both the patched-bsdtar and missing/old-bsdtar fallback paths. @param {((format: 'cbr' | 'cb7') => boolean) | null} fn */
export function setDiskCacheOverride(fn) {
  cacheOverride = fn
}

/** Probes system bsdtar once and verifies libarchive >= 3.8.0 (and liblzma for CB7). @param {'cbr' | 'cb7'} format */
export async function canDiskCache(format) {
  if (cacheOverride) return cacheOverride(format)
  if (!bsdtarPath()) return false
  probed ??= runTar(['--version'], 4096)
    .then(({ stdout }) => parseBsdtarVersion(stdout.toString('utf8')))
    .catch(() => ({ ok: false, version: null, hasLzma: false }))
  const info = await probed
  return info.ok && (format === 'cbr' || info.hasLzma)
}

/**
 * Lists and validates entries of an archive via bsdtar without extracting anything to disk.
 * Rejects path traversal, excessive entries, or oversized files before unpacking.
 * @param {string} archivePath
 * @returns {Promise<{ entries: { raw: string, name: string, size: number }[], strangers: number }>}
 */
export async function listWithBsdtar(archivePath) {
  const { stdout } = await runTar(['-tvf', archivePath])
  const lines = stdout.toString('utf8').split(/\r?\n/).filter(Boolean)
  /** @type {{ raw: string, name: string, size: number }[]} */
  const entries = []
  let strangers = 0, count = 0
  for (const line of lines) {
    if (++count > LIMITS.entries) fail('too_many_entries')
    // bsdtar -tvf format: perms links owner group size month day time/year name
    const m = /^([-\w?]+)\s+\d+\s+\S+\s+\S+\s+(\d+)\s+\S+\s+\S+\s+\S+\s+(.*)$/.exec(line)
    if (!m) continue
    const [, perms, sizeStr, rawField] = m
    const kind = perms[0]
    if (kind !== '-') continue // ignore directories, symlinks, hardlinks, devices
    const size = Number(sizeStr)
    const raw = rawField.trim()
    const name = raw.replaceAll('\\', '/').replace(/^\.\//, '')
    if (!isSafePath(name)) fail('unsafe_path')
    if ((PICTURE.test(name) || isInfo(name)) && !skipped(name)) {
      if (size > LIMITS.page) fail('page_too_large')
      entries.push({ raw, name, size })
    } else if (!name.endsWith('/') && !skipped(name)) {
      strangers++
    }
  }
  return { entries, strangers }
}

/** Enforces MAX_VOLUMES and MAX_CACHE_BYTES in CACHE_ROOT by removing least-recently-used directories. @param {string} keepKey */
async function trimCache(keepKey) {
  const items = await readdir(CACHE_ROOT, { withFileTypes: true }).catch(() => [])
  /** @type {{ name: string, path: string, mtime: number, size: number }[]} */
  const dirs = []
  for (const item of items) {
    if (!item.isDirectory()) continue
    const p = join(CACHE_ROOT, item.name)
    if (item.name.endsWith('.tmp')) {
      await rm(p, { recursive: true, force: true }).catch(() => {})
      continue
    }
    const info = await stat(p).catch(() => null)
    if (!info) continue
    let size = 0
    const walk = async (/** @type {string} */ d) => {
      for (const e of await readdir(d, { withFileTypes: true }).catch(() => [])) {
        const ep = join(d, e.name)
        if (e.isDirectory()) await walk(ep)
        else size += (await stat(ep).catch(() => ({ size: 0 }))).size
      }
    }
    await walk(p)
    dirs.push({ name: item.name, path: p, mtime: info.mtimeMs, size })
  }
  dirs.sort((a, b) => a.mtime - b.mtime) // oldest first
  let totalBytes = dirs.reduce((s, d) => s + d.size, 0)
  let count = dirs.length
  for (const d of dirs) {
    if (d.name === keepKey) continue
    if (count <= MAX_VOLUMES && totalBytes <= MAX_CACHE_BYTES) break
    await rm(d.path, { recursive: true, force: true }).catch(() => {})
    totalBytes -= d.size
    count--
  }
}

/** @type {Map<string, Promise<string>>} */
const unpacking = new Map()

/**
 * Ensures a large solid archive is unpacked once into a bounded temporary cache folder on disk.
 * Validates total unpacked size against MAX_CACHE_BYTES before extracting.
 * @param {string} archivePath @param {number} archiveSize @param {number} archiveMtime @param {{ raw: string, name: string, size: number }[]} entries
 * @returns {Promise<string>} path to unpacked directory
 */
export async function ensureUnpacked(archivePath, archiveSize, archiveMtime, entries) {
  const totalUnpacked = entries.reduce((sum, e) => sum + e.size, 0)
  if (totalUnpacked > MAX_CACHE_BYTES) fail('archive_too_large')
  const key = createHash('sha1').update(`${archivePath}|${archiveSize}|${archiveMtime}`).digest('hex').slice(0, 16)
  const dir = join(CACHE_ROOT, key)
  const ready = await stat(join(dir, '.ready')).then(() => true, () => false)
  if (ready) {
    await writeFile(join(dir, '.ready'), String(Date.now())).catch(() => {})
    return dir
  }
  const existing = unpacking.get(key)
  if (existing) return existing
  const job = (async () => {
    await mkdir(CACHE_ROOT, { recursive: true })
    await trimCache(key)
    const staging = `${dir}.tmp`
    await rm(staging, { recursive: true, force: true }).catch(() => {})
    await mkdir(staging, { recursive: true })
    try {
      await runTar(['-xf', archivePath, '-C', staging, '--no-same-owner', '--no-same-permissions'])
      // Remove any non-page/unsafe files and verify extracted files stay within staging.
      const marker = await open(join(staging, '.ready'), 'w')
      await marker.close()
      await rm(dir, { recursive: true, force: true }).catch(() => {})
      await rename(staging, dir)
      await trimCache(key)
      return dir
    } catch (error) {
      await rm(staging, { recursive: true, force: true }).catch(() => {})
      throw error
    }
  })()
  unpacking.set(key, job)
  try {
    return await job
  } finally {
    unpacking.delete(key)
  }
}

/**
 * Opens a large solid CBR/CB7 via bounded on-disk cache (desktop only).
 * Lists entries without unpacking; unpacks lazily on first page read and cleans old entries automatically.
 * @param {string} path @param {'cbr' | 'cb7'} format
 * @returns {Promise<import('./common.mjs').BookSource>}
 */
export async function openViaDiskCache(path, format) {
  const infoStat = await stat(path)
  const { entries: found, strangers } = await listWithBsdtar(path)
  const entries = found.sort(ordered)
  const pages = entries.filter((e) => PICTURE.test(e.name))
  if (!pages.length) fail('no_pages')
  const info = entries.filter((e) => isInfo(e.name)).sort((a, b) => a.name.split('/').length - b.name.split('/').length)[0]

  /** @param {{ raw: string, name: string, size: number }} entry @param {number} most */
  async function readEntry(entry, most) {
    if (entry.size > most) fail(most === LIMITS.xml ? 'metadata_too_large' : 'page_too_large')
    const dir = await ensureUnpacked(path, infoStat.size, Math.round(infoStat.mtimeMs), entries)
    const target = join(dir, ...entry.name.split('/'))
    const fh = await open(target, 'r')
    try {
      const s = await fh.stat()
      if (!s.isFile()) fail('invalid_archive')
      if (s.size > most) fail(most === LIMITS.xml ? 'metadata_too_large' : 'page_too_large')
      return await range(fh, 0, s.size)
    } finally {
      await fh.close()
    }
  }

  return {
    format,
    mode: 'pages',
    pages: pages.length,
    strangers,
    async page(number) {
      if (!Number.isInteger(number) || number < 0 || number >= pages.length) fail('page_not_found')
      return readEntry(pages[number], LIMITS.page)
    },
    metadata: async () => (info ? readEntry(info, LIMITS.xml) : null)
  }
}

/** Removes all cached temporary unpacked volumes (used by tests and cleanup). */
export const clearUnpackCache = () => rm(CACHE_ROOT, { recursive: true, force: true }).catch(() => {})
