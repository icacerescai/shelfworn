// SPDX-License-Identifier: GPL-3.0-or-later
// Bounded, read-only local library bridge for Shelfworn Local.
//
// Serves either a user-configured local music folder (persisted in plugin-owned
// storage, never inside the music folder) or an optional staged synthetic sample
// album as fallback. Audio/cover/track RPCs only accept opaque album/track IDs
// already indexed inside the active root; path validation enforces strict
// canonicalization, read-only access, and link/traversal confinement. Every
// answer is validated and kept under Orca's 1 MiB JSON answer limit; every
// request is checked against the 64 KiB JSON input limit, per-panel rate limits
// and the 128 KiB transfer cap.
//
// The library is opened lazily on the first local request. A missing or bad
// folder configuration is reported cleanly without throwing during activate(),
// so the Windows-session Now Playing panel is unaffected and no unhandled
// promise rejection can stop the worker.

import { basename, join, resolve } from 'node:path'
import { artworkUrl, objectWith } from './contract.mjs'
import {
  clearSavedLibraryConfig, createLocalLibrary, libraryConfigFromEnv, localConfigDirFromEnv,
  MAX_TRANSFER_BYTES, pickLibraryFolder, readSavedLibraryConfig, validateLibraryFolder, writeSavedLibraryConfig
} from './local-library.mjs'

export const MAX_REQUEST_BYTES = 64 * 1024
export const MAX_RESPONSE_BYTES = 1024 * 1024
export const MAX_ALBUM_LIST_BYTES = 900 * 1024
export const MAX_ALBUMS = 2000
export const MAX_AUDIO_BYTES = MAX_TRANSFER_BYTES
export const DEFAULT_PANEL_ID = 'local-library'

/** @param {unknown} value */
const jsonBytes = (value) => Buffer.byteLength(JSON.stringify(value), 'utf8')
/** @param {string} code @param {string} [reason] */
const failure = (code, reason) => Object.assign(new Error(reason ?? code), { code })
/** @param {unknown} value @param {string[]} keys */
const exact = (value, keys) => objectWith(value, keys)

/** @param {string} reason */
function mapFolderErrorStatus(reason) {
  if (reason === 'folder_missing') return 'missing'
  if (reason === 'folder_not_directory') return 'not_directory'
  if (reason === 'folder_unreadable') return 'unreadable'
  if (reason === 'folder_overlaps_data_dir' || reason === 'path_traversal' || reason === 'remote_folder_unsupported') {
    return 'unreadable'
  }
  return 'unreadable'
}

/** Cap the album list so large libraries never exceed Orca's 1 MiB JSON response limit. @param {any[]} allAlbums */
function boundAlbums(allAlbums) {
  const out = []
  let bytes = 32
  for (const album of allAlbums) {
    if (out.length >= MAX_ALBUMS) break
    const nextBytes = jsonBytes(album) + 1
    if (bytes + nextBytes > MAX_ALBUM_LIST_BYTES) break
    out.push(album)
    bytes += nextBytes
  }
  return { albums: out, truncated: out.length < allAlbums.length }
}

/**
 * @typedef {{
 *   sampleRoot?: string | null,
 *   fixtureRoot?: string | null,
 *   dataDir?: string | null,
 *   ownsDataDir?: boolean,
 *   configDir?: string | null,
 *   maxTransferBytes?: number,
 *   maxRequests?: number,
 *   windowMs?: number,
 *   maxInFlight?: number,
 *   panelId?: string,
 *   now?: () => number,
 *   library?: any,
 *   createLibrary?: typeof createLocalLibrary,
 *   chooseFolder?: (title: string) => Promise<string | null>,
 *   platform?: string
 * }} LocalOptions
 */

/**
 * Register the local library handlers on an Orca worker API.
 * Registers: local.library, local.tracks, local.cover, local.audio,
 * local.config, local.setFolder, local.resetFolder, local.pickFolder.
 * Never starts the native Windows-session helper.
 * @param {{ panels: { handle: (name: string, handler: Function) => { dispose: () => void } } }} orca
 * @param {LocalOptions} [options]
 */
export function registerLocal(orca, options = {}) {
  const panelId = options.panelId ?? DEFAULT_PANEL_ID
  const maxTransferBytes = options.maxTransferBytes ?? MAX_AUDIO_BYTES
  const maxRequests = options.maxRequests ?? 480
  const windowMs = options.windowMs ?? 10_000
  const maxInFlight = options.maxInFlight ?? 8
  const now = options.now ?? (() => Date.now())

  if (!Number.isSafeInteger(maxTransferBytes) || maxTransferBytes < 1 || maxTransferBytes > MAX_AUDIO_BYTES) {
    throw failure('invalid_params', 'max_transfer')
  }

  const config = {
    sampleRoot: options.sampleRoot ?? options.fixtureRoot ?? null,
    dataDir: options.dataDir ?? null,
    ownsDataDir: options.ownsDataDir ?? false
  }
  const configDir = options.configDir !== undefined
    ? (options.configDir ? resolve(options.configDir) : null)
    : (config.dataDir && !config.ownsDataDir ? resolve(config.dataDir) : null)

  const factory = options.createLibrary ?? createLocalLibrary
  const unconfigured = { configured: false, albums: async () => [] }

  let disposed = false
  let initialized = false
  let picking = false
  /** @type {Promise<void> | null} */
  let initPromise = null
  /** Serialize folder config mutations so concurrent calls never race or leak libraries. */
  /** @type {Promise<any>} */
  let mutationChain = Promise.resolve()

  /** @type {any} */
  let activeLibrary = unconfigured
  /** @type {'sample' | 'folder' | 'unconfigured'} */
  let activeMode = 'unconfigured'
  /** @type {'ready' | 'empty' | 'missing' | 'not_directory' | 'unreadable' | 'unconfigured'} */
  let activeStatus = 'unconfigured'
  /** @type {string | null} */
  let activeFolderPath = null
  /** @type {string | null} */
  let activeError = null
  let activeAlbumCount = 0
  let activeTruncated = false

  function configSnapshot() {
    return {
      mode: activeMode,
      status: activeStatus,
      folderPath: activeMode === 'folder' ? activeFolderPath : null,
      folderLabel: activeMode === 'folder'
        ? (activeFolderPath ? (basename(activeFolderPath) || activeFolderPath) : null)
        : (activeMode === 'sample' ? 'Bundled sample' : null),
      albumCount: activeAlbumCount,
      truncated: activeTruncated,
      error: activeError
    }
  }

  async function openSampleFallback() {
    if (!config.sampleRoot) {
      activeLibrary = unconfigured
      activeMode = 'unconfigured'
      activeStatus = 'unconfigured'
      activeFolderPath = null
      activeError = null
      activeAlbumCount = 0
      activeTruncated = false
      return
    }
    try {
      const lib = await factory(config)
      if (disposed) {
        await lib?.dispose?.()
        return
      }
      const all = await lib.albums()
      const boundedList = boundAlbums(all)
      activeLibrary = lib
      activeMode = 'sample'
      activeFolderPath = null
      activeAlbumCount = all.length
      activeTruncated = boundedList.truncated
      activeStatus = all.length > 0 ? 'ready' : 'empty'
      activeError = all.length > 0 ? null : 'folder_empty'
    } catch (error) {
      activeLibrary = unconfigured
      activeMode = 'unconfigured'
      activeStatus = 'unconfigured'
      activeFolderPath = null
      activeAlbumCount = 0
      activeTruncated = false
      activeError = error instanceof Error ? error.message : String(error ?? 'library_missing')
    }
  }

  /** @param {string} savedPath */
  async function openSavedFolder(savedPath) {
    if (!configDir) return
    const protectedDirs = [configDir, config.dataDir]
    try {
      const validated = await validateLibraryFolder(savedPath, { protectedDirs })
      const indexDir = join(configDir, 'index')
      const lib = await factory({ sampleRoot: validated.root, dataDir: indexDir, ownsDataDir: false })
      if (disposed) {
        await lib?.dispose?.()
        return
      }
      const all = await lib.albums()
      const boundedList = boundAlbums(all)
      activeLibrary = lib
      activeMode = 'folder'
      activeFolderPath = validated.root
      activeAlbumCount = all.length
      activeTruncated = boundedList.truncated
      activeStatus = all.length > 0 ? 'ready' : 'empty'
      activeError = all.length > 0 ? null : 'folder_empty'
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error ?? 'folder_unreadable')
      activeLibrary = unconfigured
      activeMode = 'folder'
      activeFolderPath = savedPath
      activeAlbumCount = 0
      activeTruncated = false
      activeStatus = mapFolderErrorStatus(reason)
      activeError = reason
    }
  }

  /** @param {string} path @param {AbortSignal | undefined} signal */
  async function applyFolder(path, signal) {
    if (options.library || !configDir) throw failure('unavailable', 'storage_unavailable')
    return runExclusive(async () => {
      if (disposed || signal?.aborted) throw failure('cancelled')
      const protectedDirs = [configDir, config.dataDir]
      const validated = await validateLibraryFolder(path, { protectedDirs })
      if (disposed || signal?.aborted) throw failure('cancelled')

      const indexDir = join(configDir, 'index')
      const nextLib = await factory({ sampleRoot: validated.root, dataDir: indexDir, ownsDataDir: false })
      if (disposed || signal?.aborted) {
        await nextLib?.dispose?.()
        throw failure('cancelled')
      }

      const all = await nextLib.albums()
      const boundedList = boundAlbums(all)
      await writeSavedLibraryConfig(configDir, validated.root)

      const previous = activeLibrary
      activeLibrary = nextLib
      activeMode = 'folder'
      activeFolderPath = validated.root
      activeAlbumCount = all.length
      activeTruncated = boundedList.truncated
      activeStatus = all.length > 0 ? 'ready' : 'empty'
      activeError = all.length > 0 ? null : 'folder_empty'

      if (previous && previous !== unconfigured && previous !== nextLib) {
        await previous.dispose?.()
      }
      return configSnapshot()
    })
  }

  function ensureInitialized() {
    if (initialized) return Promise.resolve()
    if (!initPromise) {
      initPromise = (async () => {
        if (options.library) {
          activeLibrary = options.library
          const isConfigured = Boolean(options.library.configured)
          activeMode = isConfigured ? 'sample' : 'unconfigured'
          const all = isConfigured ? await options.library.albums() : []
          const boundedList = boundAlbums(all)
          activeAlbumCount = all.length
          activeTruncated = boundedList.truncated
          activeStatus = isConfigured ? (all.length > 0 ? 'ready' : 'empty') : 'unconfigured'
          activeFolderPath = null
          activeError = null
        } else {
          const saved = await readSavedLibraryConfig(configDir)
          if (saved.folderPath && configDir) {
            await openSavedFolder(saved.folderPath)
          } else {
            await openSampleFallback()
          }
        }
        initialized = true
      })()
      // Attach a no-op catch so a rejected lazy open can never be an unhandled rejection.
      initPromise.catch(() => {})
    }
    return initPromise
  }

  /** @template T @param {() => Promise<T>} task @returns {Promise<T>} */
  function runExclusive(task) {
    const next = mutationChain.then(task, task)
    mutationChain = next.catch(() => {})
    return next
  }

  /** @type {Map<string, { start: number, count: number, inFlight: number }>} */
  const buckets = new Map()

  /** @param {string} id */
  function take(id) {
    const at = now()
    let bucket = buckets.get(id)
    if (!bucket || at - bucket.start >= windowMs) {
      bucket = { start: at, count: 0, inFlight: 0 }
      buckets.set(id, bucket)
    }
    if (bucket.count >= maxRequests) {
      throw Object.assign(failure('rate_limited', 'too_many_requests'), {
        retryAfterMs: Math.max(1, bucket.start + windowMs - at)
      })
    }
    if (bucket.inFlight >= maxInFlight) throw failure('rate_limited', 'too_many_requests')
    bucket.count++
    bucket.inFlight++
    return () => { bucket.inFlight-- }
  }

  /** @param {unknown} input */
  function checked(input) {
    if (jsonBytes(input) > MAX_REQUEST_BYTES) throw failure('invalid_params', 'too_large')
  }

  /** @template T @param {T} result @returns {T} */
  function bounded(result) {
    if (jsonBytes(result) > MAX_RESPONSE_BYTES) throw failure('unavailable', 'answer_too_large')
    return result
  }

  const READ_NO_LIB_OK = new Set(['local.library', 'local.config', 'local.setFolder', 'local.resetFolder', 'local.pickFolder'])

  /** @type {Array<{ dispose: () => void }>} */
  const handlers = []
  /** @param {string} name @param {string[]} keys @param {(input: any, lib: any, signal?: AbortSignal) => Promise<any>} run */
  function handle(name, keys, run) {
    const registration = orca.panels.handle(name, async (/** @type {any} */ input, /** @type {any} */ context = {}) => {
      const { panel, signal } = context
      if (!panel || panel.surface !== 'panel' || panel.contributionId !== panelId ||
          typeof panel.id !== 'string' || !panel.id || panel.id.length > 256) throw failure('not_permitted')
      if (signal?.aborted) throw failure('cancelled')
      checked(input)
      if (!exact(input, keys)) throw failure('invalid_params')
      const release = take(panel.id)
      try {
        await ensureInitialized()
        if (signal?.aborted) throw failure('cancelled')
        if (!READ_NO_LIB_OK.has(name) && activeLibrary === unconfigured) {
          throw failure('unavailable', 'unconfigured')
        }
        return bounded(await run(input, activeLibrary, signal))
      } finally {
        release()
      }
    })
    handlers.push(registration)
    return registration
  }

  handle('local.library', [], async (_input, lib) => {
    if (!lib || lib === unconfigured) return { configured: false, albums: [] }
    const all = await lib.albums()
    const { albums, truncated } = boundAlbums(all)
    activeAlbumCount = all.length
    activeTruncated = truncated
    return { configured: Boolean(lib.configured), albums }
  })

  handle('local.config', [], async () => configSnapshot())

  handle('local.setFolder', ['path'], async ({ path }, _lib, signal) => applyFolder(path, signal))

  handle('local.pickFolder', [], async (_input, _lib, signal) => {
    if (options.library || !configDir) throw failure('unavailable', 'storage_unavailable')
    if (picking) throw failure('conflict', 'picker_busy')
    picking = true
    try {
      const picked = await pickLibraryFolder({
        chooseFolder: options.chooseFolder,
        title: 'Choose your music folder',
        platform: options.platform
      })
      if (disposed || signal?.aborted) throw failure('cancelled')
      if (!picked) return { cancelled: true, config: configSnapshot() }
      const next = await applyFolder(picked, signal)
      return { cancelled: false, config: next }
    } finally {
      picking = false
    }
  })

  handle('local.resetFolder', [], async (_input, _lib, signal) => {
    if (options.library) throw failure('unavailable', 'storage_unavailable')
    return runExclusive(async () => {
      if (disposed || signal?.aborted) throw failure('cancelled')
      if (configDir) await clearSavedLibraryConfig(configDir)
      const previous = activeLibrary
      activeLibrary = unconfigured
      if (previous && previous !== unconfigured) {
        await previous.dispose?.()
      }
      await openSampleFallback()
      return configSnapshot()
    })
  })

  handle('local.tracks', ['albumId'], async ({ albumId }, lib) => ({
    albumId,
    tracks: await lib.tracks(albumId)
  }))

  handle('local.cover', ['albumId'], async ({ albumId }, lib) => {
    const made = await lib.cover(albumId)
    if (!made) return { albumId, dataUrl: null, mime: null, bytes: 0 }
    const dataUrl = artworkUrl({ mime: made.type, bytes: made.bytes.toString('base64') })
    if (!dataUrl) return { albumId, dataUrl: null, mime: null, bytes: 0 }
    return { albumId, dataUrl, mime: made.type, bytes: made.bytes.length }
  })

  handle('local.audio', ['trackId', 'offset', 'length'], async ({ trackId, offset, length }, lib, signal) => {
    if (!Number.isSafeInteger(length) || length < 1 || length > maxTransferBytes) throw failure('invalid_params', 'range_too_large')
    if (!Number.isSafeInteger(offset) || offset < 0) throw failure('invalid_params', 'range_out_of_bounds')
    if (signal?.aborted) throw failure('cancelled')
    const { bytes, total, length: actualLength, type } = await lib.readRange(trackId, offset, length, maxTransferBytes)
    if (signal?.aborted) throw failure('cancelled')
    return {
      trackId, offset, length: actualLength, requestedLength: length, total,
      type: typeof type === 'string' && type ? type : 'application/octet-stream',
      base64: bytes.toString('base64')
    }
  })

  return async function dispose() {
    disposed = true
    for (const registration of handlers) registration.dispose()
    handlers.length = 0
    await mutationChain.catch(() => {})
    if (initPromise) await initPromise.catch(() => {})
    if (activeLibrary && activeLibrary !== unconfigured) {
      await activeLibrary.dispose?.()
      activeLibrary = unconfigured
    }
  }
}

export { libraryConfigFromEnv, localConfigDirFromEnv }
