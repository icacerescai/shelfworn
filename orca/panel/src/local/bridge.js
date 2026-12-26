// SPDX-License-Identifier: GPL-3.0-or-later
// Panel-side client for the bounded local library bridge.
// All audio bytes come from the worker in base64 JSON answers; track/cover/audio
// RPCs accept only opaque IDs and no request may exceed the 128 KiB transfer cap.

import {
  audioErrorResponse, decodeBase64, isAlbumId, isAudioMime, isTrackId, jsonBytes, MAX_FETCH_RANGE_BYTES,
  MAX_REQUEST_BYTES, MAX_RESPONSE_BYTES, MAX_TRANSFER_BYTES, parseRangeHeader, rangeOf, readRangeThrough, responseLike
} from './protocol.js'

const MAX_ALBUMS = 2000
const MAX_FOLDER_PATH_LENGTH = 1024
const CONFIG_MODES = new Set(['sample', 'folder', 'unconfigured'])
const CONFIG_STATUSES = new Set(['ready', 'empty', 'missing', 'not_directory', 'unreadable', 'unconfigured'])
const PICK_FOLDER_TIMEOUT_MS = 10 * 60_000

/** @param {string} code @param {string} [reason] */
function failure(code, reason) {
  return Object.assign(new Error(reason ?? code), { code })
}

/** @param {unknown} value @param {number} [max] @returns {value is string} */
const isText = (value, max = 512) => typeof value === 'string' && value.length <= max

/** @param {any} value */
function cleanAlbum(value) {
  if (!value || typeof value !== 'object' || !isAlbumId(value.id) ||
      !isText(value.title) || !isText(value.artist) ||
      !(value.year === null || Number.isFinite(value.year)) ||
      !Number.isSafeInteger(value.tracks) || value.tracks < 0 ||
      !Number.isSafeInteger(value.discs) || value.discs < 1 || typeof value.hasCover !== 'boolean') {
    throw failure('unavailable', 'bad_album')
  }
  const hasDiscTracks = Array.isArray(value.discTracks) && value.discTracks.length > 1
  if (hasDiscTracks) {
    if (value.discTracks.length > 64 || !value.discTracks.every((/** @type {unknown} */ n) => Number.isSafeInteger(n) && /** @type {number} */ (n) >= 1)) {
      throw failure('unavailable', 'bad_album')
    }
  }
  return {
    id: value.id,
    title: value.title,
    artist: value.artist,
    year: value.year,
    tracks: value.tracks,
    discs: value.discs,
    ...(hasDiscTracks ? { discTracks: [...value.discTracks] } : {}),
    hasCover: value.hasCover
  }
}

/** @param {any} value */
function cleanTrack(value) {
  if (!value || typeof value !== 'object' || !isTrackId(value.id) ||
      !isText(value.title) || !Number.isFinite(value.seconds) || value.seconds < 0 ||
      !isText(value.codec, 32) || !Number.isSafeInteger(value.disc) || value.disc < 1 ||
      !(value.number === null || (Number.isSafeInteger(value.number) && value.number >= 0)) ||
      !(value.trouble === null || isText(value.trouble, 128))) {
    throw failure('unavailable', 'bad_track')
  }
  return {
    id: value.id, title: value.title, seconds: value.seconds, codec: value.codec,
    disc: value.disc, number: value.number, trouble: value.trouble,
    ...(Number.isFinite(value.from) ? { from: value.from } : {}),
    ...(Number.isFinite(value.to) ? { to: value.to } : {})
  }
}

/** @param {any} value */
function cleanConfig(value) {
  if (!value || typeof value !== 'object' ||
      !CONFIG_MODES.has(value.mode) || !CONFIG_STATUSES.has(value.status) ||
      !(value.folderPath === null || isText(value.folderPath, MAX_FOLDER_PATH_LENGTH)) ||
      !(value.folderLabel === null || isText(value.folderLabel, 256)) ||
      !Number.isSafeInteger(value.albumCount) || value.albumCount < 0 ||
      typeof value.truncated !== 'boolean' ||
      !(value.error === null || isText(value.error, 256))) {
    throw failure('unavailable', 'bad_config')
  }
  return {
    mode: value.mode,
    status: value.status,
    folderPath: value.mode === 'folder' ? value.folderPath : null,
    folderLabel: value.folderLabel,
    albumCount: value.albumCount,
    truncated: value.truncated,
    error: value.error
  }
}

/**
 * @param {(name: string, input: unknown, options?: { signal?: AbortSignal, timeoutMs?: number }) => Promise<unknown>} request
 * @param {{ timeoutMs?: number, maxPending?: number }} [options]
 */
export function createLocalBridge(request, { timeoutMs = 15_000, maxPending = 8 } = {}) {
  if (typeof request !== 'function') throw failure('unavailable', 'bridge_missing')
  let pending = 0

  /**
   * @param {string} name
   * @param {unknown} input
   * @param {{ signal?: AbortSignal, timeoutMs?: number }} [opts]
   * @returns {Promise<any>}
   */
  async function call(name, input, { signal, timeoutMs: customTimeout } = {}) {
    if (pending >= maxPending) throw failure('rate_limited', 'too_many_requests')
    if (jsonBytes(input) > MAX_REQUEST_BYTES) throw failure('invalid_params', 'too_large')
    pending++
    try {
      const result = await request(name, input, { signal, timeoutMs: customTimeout ?? timeoutMs })
      if (jsonBytes(result) > MAX_RESPONSE_BYTES) throw failure('unavailable', 'answer_too_large')
      return result
    } finally {
      pending--
    }
  }

  async function library() {
    const result = await call('local.library', {})
    if (!result || typeof result !== 'object' || typeof result.configured !== 'boolean' || !Array.isArray(result.albums) || result.albums.length > MAX_ALBUMS) {
      throw failure('unavailable', 'bad_library')
    }
    return { configured: result.configured, albums: result.albums.map(cleanAlbum) }
  }

  async function config() {
    const result = await call('local.config', {})
    return cleanConfig(result)
  }

  /** @param {string} path */
  async function setFolder(path) {
    if (typeof path !== 'string' || !path.trim() || path.trim().length > MAX_FOLDER_PATH_LENGTH) {
      throw failure('invalid_params', 'folder_invalid')
    }
    const result = await call('local.setFolder', { path: path.trim() })
    return cleanConfig(result)
  }

  /** @param {{ signal?: AbortSignal }} [opts] */
  async function pickFolder({ signal } = {}) {
    const result = await call('local.pickFolder', {}, { signal, timeoutMs: PICK_FOLDER_TIMEOUT_MS })
    if (!result || typeof result !== 'object' || typeof result.cancelled !== 'boolean') {
      throw failure('unavailable', 'bad_config')
    }
    return { cancelled: result.cancelled, config: cleanConfig(result.config) }
  }

  async function resetFolder() {
    const result = await call('local.resetFolder', {})
    return cleanConfig(result)
  }

  /** @param {string} albumId */
  async function tracks(albumId) {
    if (!isAlbumId(albumId)) throw failure('invalid_params', 'unknown_album')
    const result = await call('local.tracks', { albumId })
    if (!result || result.albumId !== albumId || !Array.isArray(result.tracks) || result.tracks.length > 1000) {
      throw failure('unavailable', 'bad_tracks')
    }
    return result.tracks.map(cleanTrack)
  }

  /** @param {string} albumId */
  async function cover(albumId) {
    if (!isAlbumId(albumId)) throw failure('invalid_params', 'unknown_album')
    const result = await call('local.cover', { albumId })
    if (!result || result.albumId !== albumId) throw failure('unavailable', 'bad_cover')
    if (result.dataUrl === null) return { albumId, dataUrl: null, mime: null, bytes: 0 }
    if (!isText(result.dataUrl, 512 * 1024) || !/^data:image\/(?:png|jpeg);base64,/u.test(result.dataUrl)) {
      throw failure('unavailable', 'bad_cover')
    }
    return { albumId, dataUrl: result.dataUrl, mime: result.mime, bytes: result.bytes }
  }

  /** @param {string} trackId @param {number} offset @param {number} length @param {{ signal?: AbortSignal }} [opts] */
  async function audio(trackId, offset, length, { signal } = {}) {
    if (!isTrackId(trackId)) throw failure('invalid_params', 'unknown_track')
    if (!Number.isSafeInteger(offset) || offset < 0) throw failure('invalid_params', 'range_out_of_bounds')
    if (!Number.isSafeInteger(length) || length < 1 || length > MAX_TRANSFER_BYTES) throw failure('invalid_params', 'range_too_large')
    const result = await call('local.audio', { trackId, offset, length }, { signal })
    if (!result || result.trackId !== trackId || result.offset !== offset ||
        !Number.isSafeInteger(result.length) || result.length < 1 || result.length > length ||
        !Number.isSafeInteger(result.total) || result.total < 1 || offset + result.length > result.total ||
        typeof result.base64 !== 'string' ||
        (result.type !== undefined && !isAudioMime(result.type))) {
      throw failure('unavailable', 'bad_audio')
    }
    const bytes = decodeBase64(result.base64, result.length)
    const type = result.type ?? 'application/octet-stream'
    return { bytes, total: result.total, offset, length: result.length, requestedLength: length, type }
  }

  /** Narrow fetch adapter for src/players/feeder.js URLs. Everything else is refused. @param {string} url @param {{ headers?: any, signal?: AbortSignal }} [init] */
  async function localFetch(url, init = {}) {
    const target = String(url)
    const trackMatch = /^\/api\/tracks\/([^/?#]+)$/u.exec(target)
    if (trackMatch) {
      try {
        const list = await tracks(trackMatch[1])
        return responseLike({ status: 200, headers: { 'content-type': 'application/json' }, json: list })
      } catch (error) {
        const code = error && typeof error === 'object' && 'code' in error ? String(error.code) : 'unavailable'
        return responseLike({
          status: code === 'rate_limited' ? 429 : 404,
          headers: { 'content-type': 'application/json' },
          json: { error: code },
          bytes: new TextEncoder().encode(JSON.stringify({ error: code }))
        })
      }
    }
    const audioMatch = /^\/api\/audio\/([^/?#]+)$/u.exec(target)
    if (audioMatch) {
      try {
        const { offset, length } = parseRangeHeader(rangeOf(init), MAX_FETCH_RANGE_BYTES)
        const read = await readRangeThrough(audio, audioMatch[1], offset, length, { signal: init.signal })
        const actual = read.bytes.byteLength
        return responseLike({
          status: 206,
          headers: {
            'content-type': read.type || 'application/octet-stream',
            'content-length': String(actual),
            'content-range': `bytes ${offset}-${offset + actual - 1}/${read.total}`
          },
          bytes: read.bytes
        })
      } catch (error) {
        const code = error && typeof error === 'object' && 'code' in error ? String(error.code) : 'unavailable'
        const message = error instanceof Error ? error.message : String(error ?? '')
        if (code === 'invalid_params' && /range_too_large|range_malformed|range_missing/u.test(message)) throw error
        return audioErrorResponse(error)
      }
    }
    throw failure('not_permitted', 'local_network_disabled')
  }

  return { call, library, config, setFolder, pickFolder, resetFolder, tracks, cover, audio, localFetch }
}
