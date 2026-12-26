// SPDX-License-Identifier: GPL-3.0-or-later
// Bounded, read-only local library backend for Shelfworn Local.
//
// Imports server/library/{library,model,scan}.mjs directly from the repository
// root with either a user-configured local music folder (persisted in
// plugin-owned storage) or an optional staged sample album as fallback.
// Nothing is ever written into the music folder. Every audio and cover file is
// resolved with realpath and confined to the configured library root after link
// resolution, and its size is bounded before reading.

import { randomBytes } from 'node:crypto'
import { mkdir, mkdtemp, open, readdir, readFile, realpath, rename, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, dirname, extname, isAbsolute, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { openLibrary as originalOpenLibrary } from '../../server/library/library.mjs'
import { buildModel } from '../../server/library/model.mjs'
import { chooseFolder as originalChooseFolder } from '../../server/library/scan.mjs'
import { probeFmp4DurationSeconds } from './fmp4-meta.mjs'

/** Maximum binary bytes moved in one panel request (Orca answers are JSON, so bytes are base64). */
export const MAX_TRANSFER_BYTES = 128 * 1024
/** Maximum bytes read for a cover before it is decoded or encoded. */
export const MAX_COVER_BYTES = 4 * 1024 * 1024
/** Maximum size of one local audio file accepted by the Orca bridge. */
export const MAX_AUDIO_FILE_BYTES = 512 * 1024 * 1024
/** Maximum length of a user-configured library folder path string. */
export const MAX_FOLDER_PATH_LENGTH = 1024
/** Plugin-owned config file storing the chosen local music folder path. */
export const CONFIG_FILE_NAME = 'local-library-config.json'

export const ALBUM_ID = /^l[A-Za-z0-9_-]{12}$/u
export const TRACK_ID = /^t[A-Za-z0-9_-]{12}$/u
const CONTROL_CHARS = /\p{Cc}/u
const REMOTE_PATH = /^[\\/]{2}/u

/** @param {string} code @param {string} [reason] */
export function failure(code, reason) {
  return Object.assign(new Error(reason ?? code), { code })
}

/** Optional deterministic synthetic sample album staged inside packaged plugins. */
export function bundledSampleRoot() {
  return fileURLToPath(new URL('../fixtures/synthetic-album', import.meta.url))
}

/** Default plugin-owned persistent directory for Shelfworn Local settings and index cache. */
export function defaultConfigDir(env = process.env) {
  if (process.platform === 'win32') {
    const base = env.LOCALAPPDATA || env.APPDATA || env.HOME || env.USERPROFILE || tmpdir()
    return resolve(join(base, 'Shelfworn-Orca', 'local-library'))
  }
  const base = env.XDG_CONFIG_HOME || join(env.HOME || tmpdir(), '.config')
  return resolve(join(base, 'shelfworn-orca', 'local-library'))
}

/** Resolve the plugin-owned persistent config directory from environment overrides or defaults. */
export function localConfigDirFromEnv(env = process.env) {
  const explicitConfig = typeof env.SHELFWORN_LOCAL_CONFIG_DIR === 'string' && env.SHELFWORN_LOCAL_CONFIG_DIR.trim()
    ? resolve(env.SHELFWORN_LOCAL_CONFIG_DIR.trim())
    : null
  if (explicitConfig) return explicitConfig
  const explicitData = typeof env.SHELFWORN_LOCAL_DATA === 'string' && env.SHELFWORN_LOCAL_DATA.trim()
    ? resolve(env.SHELFWORN_LOCAL_DATA.trim())
    : null
  return explicitData ?? defaultConfigDir(env)
}

/**
 * Read explicit sample/fallback library configuration from the worker environment.
 * With no environment override the optional staged sample album is used when present,
 * with a fresh owned temporary data root created on first use.
 * @param {Record<string, string | undefined>} [env]
 */
export function libraryConfigFromEnv(env = process.env) {
  const explicitSample = typeof env.SHELFWORN_LOCAL_FIXTURE === 'string' && env.SHELFWORN_LOCAL_FIXTURE.trim()
    ? resolve(env.SHELFWORN_LOCAL_FIXTURE.trim())
    : null
  const explicitData = typeof env.SHELFWORN_LOCAL_DATA === 'string' && env.SHELFWORN_LOCAL_DATA.trim()
    ? resolve(env.SHELFWORN_LOCAL_DATA.trim())
    : null
  return {
    sampleRoot: explicitSample ?? bundledSampleRoot(),
    dataDir: explicitData,
    ownsDataDir: explicitData === null
  }
}

/** Whether `target` (already realpath-resolved) is strictly inside `root` (already realpath-resolved). @param {string} root @param {string} target */
export function isWithin(root, target) {
  const rel = relative(root, target)
  if (!rel || isAbsolute(rel) || rel.includes('\0')) return false
  const checked = process.platform === 'win32' ? rel.toLowerCase() : rel
  const separator = process.platform === 'win32' ? '\\' : '/'
  return checked !== '..' && !checked.startsWith(`..${separator}`) && !checked.startsWith('../')
}

/** @param {string} a @param {string} b */
function samePath(a, b) {
  const normA = resolve(a)
  const normB = resolve(b)
  return process.platform === 'win32' ? normA.toLowerCase() === normB.toLowerCase() : normA === normB
}

/** Whether two resolved paths are identical or one lies inside the other. @param {string} a @param {string} b */
export function pathsOverlap(a, b) {
  return samePath(a, b) || isWithin(a, b) || isWithin(b, a)
}

/**
 * Canonicalize a path even when leaf directories do not yet exist (resolves
 * Windows 8.3 short paths such as RUNNER~1 and symlinks on existing ancestors).
 * @param {string} target
 * @returns {Promise<string>}
 */
async function canonicalizePath(target) {
  const full = resolve(target)
  /** @type {string[]} */
  const suffix = []
  let cursor = full
  for (;;) {
    try {
      const real = await realpath(cursor)
      return suffix.length ? join(real, ...suffix.reverse()) : real
    } catch {
      const parent = dirname(cursor)
      if (parent === cursor) return full
      suffix.push(basename(cursor))
      cursor = parent
    }
  }
}

/** Whether a raw path string contains explicit traversal segments (`..` or `.`). @param {string} inputPath */
export function hasTraversalSegment(inputPath) {
  const segments = inputPath.split(/[\\/]+/u).filter(Boolean)
  return segments.some((segment) => segment === '..' || segment === '.')
}

/**
 * Validate and canonicalize a user-supplied local music library folder path.
 * Enforces local absolute path, no directory traversal, readable directory,
 * and strict separation from plugin-owned config/index directories.
 * Never writes anything to the target folder.
 * @param {unknown} inputPath
 * @param {{ protectedDirs?: (string | null | undefined)[] }} [options]
 */
export async function validateLibraryFolder(inputPath, { protectedDirs = [] } = {}) {
  if (typeof inputPath !== 'string') throw failure('invalid_params', 'folder_invalid')
  const trimmed = inputPath.trim()
  if (!trimmed || trimmed.length > MAX_FOLDER_PATH_LENGTH || CONTROL_CHARS.test(trimmed)) {
    throw failure('invalid_params', 'folder_invalid')
  }
  if (REMOTE_PATH.test(trimmed)) {
    throw failure('invalid_params', 'remote_folder_unsupported')
  }
  if (!isAbsolute(trimmed)) {
    throw failure('invalid_params', 'folder_not_absolute')
  }
  if (hasTraversalSegment(trimmed)) {
    throw failure('invalid_params', 'path_traversal')
  }

  let root
  try {
    root = await realpath(trimmed)
  } catch (error) {
    const code = /** @type {NodeJS.ErrnoException} */ (error)?.code
    if (code === 'ENOENT' || code === 'ENOTDIR') throw failure('invalid_params', 'folder_missing')
    throw failure('invalid_params', 'folder_unreadable')
  }
  if (REMOTE_PATH.test(root)) {
    throw failure('invalid_params', 'remote_folder_unsupported')
  }

  const info = await stat(root).catch(() => null)
  if (!info) throw failure('invalid_params', 'folder_missing')
  if (!info.isDirectory()) throw failure('invalid_params', 'folder_not_directory')

  // Verify read-only directory listing succeeds without touching any files.
  try {
    await readdir(root)
  } catch {
    throw failure('invalid_params', 'folder_unreadable')
  }

  for (const dir of protectedDirs) {
    if (!dir) continue
    const protectedReal = await canonicalizePath(dir)
    if (pathsOverlap(root, protectedReal)) {
      throw failure('invalid_params', 'folder_overlaps_data_dir')
    }
  }

  return { root, label: basename(root) || root }
}

/**
 * Open the native Windows folder picker dialog on an explicit user gesture.
 * Delegates to upstream server/library/scan.mjs `chooseFolder` (ShowNewFolderButton = false).
 * @param {{ chooseFolder?: typeof originalChooseFolder, title?: string, platform?: string }} [options]
 * @returns {Promise<string | null>}
 */
export async function pickLibraryFolder({
  chooseFolder = originalChooseFolder,
  title = 'Choose your music folder',
  platform = process.platform
} = {}) {
  if (platform !== 'win32') throw failure('unavailable', 'picker_unsupported')
  const picked = await chooseFolder(title)
  if (picked === null || picked === undefined) return null
  const trimmed = String(picked).trim()
  return trimmed || null
}

/**
 * Read the saved local library configuration from the plugin-owned config dir.
 * Strictly read-only: never creates directories or files if absent.
 * @param {string | null | undefined} configDir
 * @returns {Promise<{ folderPath: string | null }>}
 */
export async function readSavedLibraryConfig(configDir) {
  if (!configDir) return { folderPath: null }
  const file = join(configDir, CONFIG_FILE_NAME)
  try {
    const parsed = JSON.parse(await readFile(file, 'utf8'))
    if (parsed && typeof parsed === 'object' && typeof parsed.folderPath === 'string' && parsed.folderPath.trim()) {
      return { folderPath: parsed.folderPath.trim() }
    }
    return { folderPath: null }
  } catch {
    return { folderPath: null }
  }
}

/**
 * Atomically persist the chosen library folder path in the plugin-owned config dir.
 * Never writes anything into the music folder itself.
 * @param {string} configDir
 * @param {string} folderPath
 */
export async function writeSavedLibraryConfig(configDir, folderPath) {
  const dir = resolve(configDir)
  await mkdir(dir, { recursive: true })
  const target = join(dir, CONFIG_FILE_NAME)
  const temp = join(dir, `${CONFIG_FILE_NAME}.${randomBytes(6).toString('hex')}.tmp`)
  const payload = JSON.stringify({ version: 1, folderPath }, null, 2) + '\n'
  try {
    await writeFile(temp, payload, 'utf8')
    await rename(temp, target)
  } catch (error) {
    await rm(temp, { force: true }).catch(() => {})
    throw error
  }
}

/**
 * Clear the persisted local library folder choice so the plugin falls back to
 * the bundled sample (if staged) or an empty unconfigured state.
 * Never creates directories if absent.
 * @param {string | null | undefined} configDir
 */
export async function clearSavedLibraryConfig(configDir) {
  if (!configDir) return
  const target = join(resolve(configDir), CONFIG_FILE_NAME)
  await rm(target, { force: true }).catch(() => {})
}

/** @param {any} album */
const albumView = ({ id, title, artist, year, tracks, discs, discTracks, hasCover }) => ({
  id,
  title,
  artist,
  year,
  tracks,
  discs: discs ?? 1,
  ...(Array.isArray(discTracks) && discTracks.length > 1 ? { discTracks } : {}),
  hasCover: Boolean(hasCover)
})

/**
 * Open the Shelfworn library index on one local directory.
 * @param {{ sampleRoot?: string | null, fixtureRoot?: string | null, dataDir?: string | null, ownsDataDir?: boolean, openLibrary?: typeof originalOpenLibrary }} config
 */
export async function createLocalLibrary({
  sampleRoot = null, fixtureRoot = null, dataDir = null, ownsDataDir = false, openLibrary = originalOpenLibrary
} = {}) {
  const requestedRoot = sampleRoot ?? fixtureRoot
  if (!requestedRoot) throw failure('unavailable', 'library_missing')
  if (!isAbsolute(requestedRoot)) throw failure('unavailable', 'library_config')
  const realRoot = await realpath(requestedRoot).catch(() => null)
  if (!realRoot) throw failure('unavailable', 'library_missing')
  const root = realRoot
  const rootInfo = await stat(root).catch(() => null)
  if (!rootInfo?.isDirectory()) throw failure('unavailable', 'library_not_directory')

  let ownedData = ownsDataDir
  /** @type {string} */
  let data
  if (dataDir) {
    if (!isAbsolute(dataDir)) throw failure('unavailable', 'data_config')
    const resolved = await canonicalizePath(dataDir)
    if (isWithin(root, resolved) || samePath(root, resolved)) {
      throw failure('unavailable', 'data_dir_inside_library')
    }
    if (isWithin(resolved, root)) {
      throw failure('unavailable', 'library_inside_data_dir')
    }
    await mkdir(resolved, { recursive: true })
    data = resolved
  } else {
    data = await mkdtemp(join(tmpdir(), 'shelfworn-orca-local-'))
    ownedData = true
  }

  /** @type {Awaited<ReturnType<typeof originalOpenLibrary>>} */
  let library
  try {
    library = await openLibrary({ data })
    await library.setFolders([root])
    await library.setOnline(false)
    await library.refresh()
    if (library.status().phase !== 'ready') throw failure('unavailable', 'library_not_ready')
  } catch (error) {
    if (ownedData) await rm(data, { recursive: true, force: true }).catch(() => {})
    throw error
  }

  // The library model's cover choice per album, used only to check its path and size
  // before reading bytes. Embedded art resolves to its audio file.
  /** @type {Map<string, { path: string, picture: { offset: number, length: number } | { packed: true } | null }>} */
  let coverMeta = new Map()
  try {
    const index = JSON.parse(await readFile(join(data, 'library.json'), 'utf8'))
    if (Array.isArray(index?.files)) {
      /** @type {Array<[string, { path: string, picture: { offset: number, length: number } | { packed: true } | null }]>} */
      const entries = []
      for (const disc of buildModel(index.files)) {
        if (disc.cover) {
          entries.push([disc.id, { path: disc.cover.file.path, picture: disc.cover.picture ?? null }])
        }
      }
      coverMeta = new Map(entries)
    }
  } catch {
    coverMeta = new Map()
  }

  const folderStatus = library.status().folders?.[0] ?? null
  const folderTrouble = folderStatus?.trouble ?? null
  const skippedLinks = Array.isArray(folderStatus?.skipped) ? folderStatus.skipped.length : 0

  /** @param {unknown} albumId @returns {albumId is string} */
  const hasAlbum = (albumId) => typeof albumId === 'string' && ALBUM_ID.test(albumId) && library.albums.some((album) => album.id === albumId)

  /** @param {string} trackId */
  async function findTrack(trackId) {
    if (typeof trackId !== 'string' || !TRACK_ID.test(trackId)) throw failure('invalid_params', 'unknown_track')
    for (const album of library.albums) {
      const track = library.tracks(album.id).find((entry) => entry.id === trackId)
      if (track) return { album, track }
    }
    throw failure('invalid_params', 'unknown_track')
  }

  /** Resolve a file and check that its real path after links is inside the library root. @param {unknown} path */
  async function confined(path) {
    if (typeof path !== 'string' || !path || path.includes('\0') || !isAbsolute(path)) throw failure('invalid_params', 'path_escape')
    const real = await realpath(path).catch(() => null)
    if (!real || !isWithin(root, real)) throw failure('invalid_params', 'path_escape')
    return real
  }

  async function albums() {
    return library.albums.map((album) => {
      if (!ALBUM_ID.test(album.id)) throw failure('unavailable', 'album_id')
      return albumView(album)
    })
  }

  /** @type {Map<string, number>} */
  const durationCache = new Map()

  /** @param {string} albumId */
  async function tracks(albumId) {
    if (!hasAlbum(albumId)) throw failure('invalid_params', 'unknown_album')
    const rawTracks = library.tracks(albumId)
    const out = []
    for (const track of rawTracks) {
      if (!TRACK_ID.test(track.id)) throw failure('unavailable', 'track_id')
      let seconds = track.seconds
      if (!(seconds > 0)) {
        if (durationCache.has(track.id)) {
          seconds = durationCache.get(track.id) ?? seconds
        } else {
          let probed = seconds
          try {
            const place = await library.audio(track.id)
            if (place && !place.missing && place.path) {
              const real = await confined(place.path)
              const ext = extname(real).toLowerCase()
              if (ext === '.m4a' || ext === '.mp4' || ext === '.m4b') {
                const dur = await probeFmp4DurationSeconds(real)
                if (typeof dur === 'number' && Number.isFinite(dur) && dur > 0) probed = dur
              }
            }
          } catch {
            // Keep existing duration on probe failure
          }
          durationCache.set(track.id, probed)
          seconds = probed
        }
      }
      out.push({
        id: track.id,
        title: track.title,
        seconds,
        codec: track.codec,
        disc: track.disc,
        number: track.number,
        trouble: track.trouble ?? null,
        ...(track.from === undefined ? {} : { from: track.from }),
        ...(track.to === undefined ? {} : { to: track.to })
      })
    }
    return out
  }

  /** @param {string} albumId */
  async function cover(albumId) {
    if (!hasAlbum(albumId)) throw failure('invalid_params', 'unknown_album')
    const entry = coverMeta.get(albumId)
    // Fail closed: if the index could not be read to find this album's cover path, do not
    // read bytes we could not stat or confine first.
    if (!entry) return null
    const real = await confined(entry.path)
    const info = await stat(real)
    if (!info.isFile()) throw failure('invalid_params', 'path_escape')
    if (entry.picture) {
      if (info.size > MAX_AUDIO_FILE_BYTES) return null
      if ('length' in entry.picture) {
        const { offset, length } = entry.picture
        if (!Number.isSafeInteger(offset) || offset < 0 || !Number.isSafeInteger(length) || length <= 0 ||
            length > MAX_COVER_BYTES || offset + length > info.size) return null
      }
    } else if (info.size > MAX_COVER_BYTES) {
      return null // too many bytes: use blankCover fallback
    }
    const made = await library.cover(albumId)
    if (!made || made.bytes.length > MAX_COVER_BYTES) return null
    return { bytes: made.bytes, type: made.type }
  }

  /** @param {string} trackId */
  async function audio(trackId) {
    const { track } = await findTrack(trackId)
    const place = await library.audio(track.id)
    if (!place) throw failure('invalid_params', 'unknown_track')
    if ('missing' in place && place.missing) throw failure('invalid_params', place.missing)
    const real = await confined(place.path)
    const info = await stat(real)
    if (!info.isFile()) throw failure('invalid_params', 'path_escape')
    if (info.size <= 0 || info.size > MAX_AUDIO_FILE_BYTES) throw failure('invalid_params', 'file_size')
    const type = extname(real).toLowerCase() === '.aac' && place.type === 'audio/mp4' ? 'audio/aac' : place.type
    return { path: real, size: info.size, type }
  }

  /**
   * Read a bounded range with upstream range semantics: the start must be a
   * valid byte inside the file (offset < total); a request that asks past the
   * end returns the shorter final body. Request length itself stays capped.
   * @param {string} trackId
   * @param {number} offset
   * @param {number} length
   * @param {number} [maxTransferBytes]
   */
  async function readRange(trackId, offset, length, maxTransferBytes = MAX_TRANSFER_BYTES) {
    const { path, size, type } = await audio(trackId)
    if (!Number.isSafeInteger(offset) || offset < 0) throw failure('invalid_params', 'range_out_of_bounds')
    if (!Number.isSafeInteger(length) || length < 1 || length > maxTransferBytes) throw failure('invalid_params', 'range_too_large')
    if (offset >= size) throw failure('invalid_params', 'range_out_of_bounds')
    const actual = Math.min(length, size - offset)
    const handle = await open(path, 'r')
    try {
      const bytes = Buffer.alloc(actual)
      let got = 0
      while (got < actual) {
        const read = await handle.read(bytes, got, actual - got, offset + got)
        if (!read.bytesRead) break
        got += read.bytesRead
      }
      if (got !== actual) throw failure('unavailable', 'short_read')
      return { bytes, total: size, offset, length: actual, requestedLength: length, type }
    } finally {
      await handle.close()
    }
  }

  async function dispose() {
    if (ownedData) await rm(data, { recursive: true, force: true }).catch(() => {})
  }

  return {
    configured: true,
    root,
    dataDir: data,
    folderTrouble,
    skippedLinks,
    albums,
    tracks,
    cover,
    audio,
    readRange,
    dispose
  }
}
