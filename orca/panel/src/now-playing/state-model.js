// Shelfworn Now Playing for Orca — Panel State Model & Untrusted Input Validation
// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (c) 2026 Shelfworn Orca Panel contributors. Based on Shelfworn (GPL-3.0-or-later).

export const VALID_STATUSES = Object.freeze(new Set([
  'playing',
  'paused',
  'idle',
  'unavailable',
  'denied'
]))

/** Maximum encoded data URL byte length per INTERFACE.md ("under 512 KiB encoded"). */
export const MAX_ARTWORK_DATA_URL_BYTES = 512 * 1024
export const MAX_ARTWORK_DIMENSION = 4096
export const MAX_TEXT_LENGTH = 512
export const MAX_SOURCES = 32

const PNG_PREFIX = 'data:image/png;base64,'
const JPEG_PREFIX = 'data:image/jpeg;base64,'
const BASE64_PATTERN = /^[A-Za-z0-9+/]*={0,2}$/
const PNG_MAGIC = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]
const JPEG_MAGIC = [0xff, 0xd8, 0xff]

/**
 * Strip ASCII control characters from untrusted metadata while preserving all
 * printable Unicode, CJK, punctuation and literal symbols.
 * Rendering MUST always use textContent, never HTML interpolation.
 * @param {unknown} value
 * @param {number} [maxLen]
 * @returns {string}
 */
export function sanitizeText(value, maxLen = MAX_TEXT_LENGTH) {
  if (typeof value !== 'string') return ''
  // eslint-disable-next-line no-control-regex
  const cleaned = value.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim()
  return cleaned.length > maxLen ? cleaned.slice(0, maxLen) : cleaned
}

/**
 * Validate and normalize an untrusted State payload from window.orca.plugin.request.
 * Throws a TypeError if the payload violates the shared contract.
 * @param {unknown} raw
 * @returns {{
 *   revision: string,
 *   sequence: number,
 *   epoch: string,
 *   status: 'playing' | 'paused' | 'idle' | 'unavailable' | 'denied',
 *   sourceId: string | null,
 *   manual: boolean,
 *   sources: Array<{ id: string, label: string }>,
 *   title: string,
 *   artist: string,
 *   album: string,
 *   positionMs: number | null,
 *   durationMs: number | null,
 *   hasArt: boolean,
 *   artRevision: string | null,
 *   controls: {selection: string, play: boolean, pause: boolean, previous: boolean, next: boolean, seek: {minMs: number, maxMs: number} | null} | null
 * }}
 */
export function normalizeState(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new TypeError('Invalid state payload: expected object')
  }
  const obj = /** @type {Record<string, unknown>} */ (raw)
  if (typeof obj.revision !== 'string') {
    throw new TypeError('Invalid state payload: revision must be a string')
  }
  if (typeof obj.sequence !== 'number' || !Number.isSafeInteger(obj.sequence) || obj.sequence < 0) {
    throw new TypeError('Invalid state payload: sequence must be a nonnegative safe integer')
  }
  if (typeof obj.epoch !== 'string' || !obj.epoch || obj.epoch.length > 64) {
    throw new TypeError('Invalid state payload: epoch must identify the worker lifetime')
  }
  if (typeof obj.status !== 'string' || !VALID_STATUSES.has(obj.status)) {
    throw new TypeError(`Invalid state payload: unsupported status "${String(obj.status)}"`)
  }
  const status = /** @type {'playing' | 'paused' | 'idle' | 'unavailable' | 'denied'} */ (obj.status)
  const rawSources = Array.isArray(obj.sources) ? obj.sources : []
  /** @type {Array<{ id: string, label: string }>} */
  const sources = []
  const seenIds = new Set()
  for (const item of rawSources) {
    if (sources.length >= MAX_SOURCES) break
    if (!item || typeof item !== 'object') continue
    const rec = /** @type {Record<string, unknown>} */ (item)
    if (typeof rec.id !== 'string' || rec.id.length === 0 || rec.id.length > 256) continue
    if (seenIds.has(rec.id)) continue
    seenIds.add(rec.id)
    const label = sanitizeText(rec.label, 128) || 'Unknown player'
    sources.push({ id: rec.id, label })
  }

  let sourceId = typeof obj.sourceId === 'string' && obj.sourceId.length > 0 && obj.sourceId.length <= 256
    ? obj.sourceId
    : null
  const manual = Boolean(obj.manual)

  const active = status === 'playing' || status === 'paused'
  const artRevision = active && obj.hasArt === true && typeof obj.artRevision === 'string' &&
    obj.artRevision.length > 0 && obj.artRevision.length <= 128 ? obj.artRevision : null
  if (!active && status !== 'idle') {
    sourceId = null
  }

  const rawDuration = typeof obj.durationMs === 'number' && Number.isFinite(obj.durationMs) && obj.durationMs > 0
    ? Math.floor(obj.durationMs)
    : null
  const rawPosition = typeof obj.positionMs === 'number' && Number.isFinite(obj.positionMs) && obj.positionMs >= 0
    ? Math.floor(obj.positionMs)
    : null
  const durationMs = active ? rawDuration : null
  const positionMs = active && rawPosition !== null && durationMs !== null
    ? Math.min(rawPosition, durationMs)
    : null
  const control = /** @type {{selection?: unknown, play?: unknown, pause?: unknown, previous?: unknown, next?: unknown, seek?: {minMs: number, maxMs: number}} | null} */ (obj.controls)
  const seek = control?.seek
  const controls = active && sources.some(source => source.id === sourceId) &&
    typeof control?.selection === 'string' && control.selection.length > 0 && control.selection.length <= 128
    ? {
        selection: control.selection,
        play: status === 'paused' && control.play === true,
        pause: status === 'playing' && control.pause === true,
        previous: control.previous === true,
        next: control.next === true,
        seek: seek && positionMs !== null && durationMs !== null && Number.isSafeInteger(seek.minMs) &&
          Number.isSafeInteger(seek.maxMs) && seek.minMs >= 0 && seek.minMs < seek.maxMs && seek.maxMs <= durationMs
          ? { minMs: seek.minMs, maxMs: seek.maxMs } : null
      } : null

  return {
    revision: obj.revision.slice(0, 256),
    sequence: obj.sequence,
    epoch: obj.epoch,
    status,
    sourceId,
    manual: Boolean(manual && sourceId !== null),
    sources: status === 'denied' || status === 'unavailable' ? [] : sources,
    title: active ? sanitizeText(obj.title) : '',
    artist: active ? sanitizeText(obj.artist) : '',
    album: active ? sanitizeText(obj.album) : '',
    positionMs,
    durationMs,
    hasArt: artRevision !== null,
    artRevision,
    controls
  }
}

/**
 * Create a clean cleared State (used on initial load failure, disconnect, or error).
 * @param {'idle' | 'unavailable' | 'denied'} status
 * @param {string} [revision]
 */
export function clearedState(status = 'unavailable', revision = '') {
  return {
    revision,
    sequence: 0,
    epoch: null,
    status,
    sourceId: null,
    manual: false,
    sources: [],
    title: '',
    artist: '',
    album: '',
    positionMs: null,
    durationMs: null,
    hasArt: false,
    artRevision: null,
    controls: null
  }
}

/**
 * Decode the leading bytes of a base64 string without allocating the whole buffer.
 * @param {string} b64
 * @param {number} [maxBytes]
 * @returns {Uint8Array | null}
 */
function decodeBase64Prefix(b64, maxBytes = 12) {
  const groups = Math.ceil(maxBytes / 3) * 4
  const slice = b64.slice(0, Math.min(b64.length, groups))
  if (slice.length < 4 || slice.length % 4 !== 0) return null
  try {
    if (typeof atob === 'function') {
      const bin = atob(slice)
      const out = new Uint8Array(bin.length)
      for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
      return out
    }
    if (typeof globalThis.Buffer === 'function') {
      return new Uint8Array(globalThis.Buffer.from(slice, 'base64'))
    }
  } catch {
    return null
  }
  return null
}

/**
 * UTF-8 byte length of a string (pure ASCII for valid data URLs, safe for any input).
 * @param {string} text
 * @returns {number}
 */
export function utf8ByteLength(text) {
  if (typeof TextEncoder === 'function') {
    return new TextEncoder().encode(text).byteLength
  }
  return text.length
}

/**
 * Strictly validate an artwork response against INTERFACE.md:
 * - revision must match expectedRevision
 * - dataUrl must be null or a validated PNG/JPEG base64 data URL strictly under 512 KiB encoded
 * - decoded leading bytes must match actual PNG or JPEG magic bytes
 * @param {unknown} raw
 * @param {string} expectedRevision
 * @returns {{ ok: true, revision: string, dataUrl: string | null, mime: 'image/png' | 'image/jpeg' | null } | { ok: false, reason: string }}
 */
export function validateArtworkResponse(raw, expectedRevision) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, reason: 'Malformed artwork response' }
  }
  const obj = /** @type {Record<string, unknown>} */ (raw)
  if (typeof obj.revision !== 'string' || obj.revision !== expectedRevision) {
    return { ok: false, reason: 'Stale artwork revision' }
  }
  if (obj.dataUrl === null) {
    return { ok: true, revision: obj.revision, dataUrl: null, mime: null }
  }
  if (typeof obj.dataUrl !== 'string') {
    return { ok: false, reason: 'Invalid artwork dataUrl type' }
  }
  if (utf8ByteLength(obj.dataUrl) >= MAX_ARTWORK_DATA_URL_BYTES) {
    return { ok: false, reason: 'Artwork exceeds 512 KiB encoded limit' }
  }
  /** @type {'image/png' | 'image/jpeg' | null} */
  let mime = null
  let payload = ''
  if (obj.dataUrl.startsWith(PNG_PREFIX)) {
    mime = 'image/png'
    payload = obj.dataUrl.slice(PNG_PREFIX.length)
  } else if (obj.dataUrl.startsWith(JPEG_PREFIX)) {
    mime = 'image/jpeg'
    payload = obj.dataUrl.slice(JPEG_PREFIX.length)
  } else {
    return { ok: false, reason: 'Unsupported artwork media type' }
  }
  if (payload.length === 0 || payload.length % 4 !== 0 || !BASE64_PATTERN.test(payload)) {
    return { ok: false, reason: 'Malformed base64 artwork payload' }
  }
  const header = decodeBase64Prefix(payload, 12)
  if (!header) {
    return { ok: false, reason: 'Failed to decode artwork header' }
  }
  const expectedMagic = mime === 'image/png' ? PNG_MAGIC : JPEG_MAGIC
  if (header.length < expectedMagic.length || !expectedMagic.every((byte, idx) => header[idx] === byte)) {
    return { ok: false, reason: 'Artwork bytes do not match declared image type' }
  }
  return { ok: true, revision: obj.revision, dataUrl: obj.dataUrl, mime }
}

/**
 * Project current playback position conservatively from last state timestamp.
 * Advances only while playing; freezes on pause; returns null if timeline is missing/invalid.
 * @param {{ status: string, positionMs: number | null, durationMs: number | null }} state
 * @param {number} receivedAtMs
 * @param {number} nowMs
 * @returns {{ positionMs: number, durationMs: number, fraction: number } | null}
 */
export function projectPosition(state, receivedAtMs, nowMs) {
  if (state.status !== 'playing' && state.status !== 'paused') return null
  if (typeof state.durationMs !== 'number' || !Number.isFinite(state.durationMs) || state.durationMs <= 0) return null
  if (typeof state.positionMs !== 'number' || !Number.isFinite(state.positionMs) || state.positionMs < 0) return null
  const elapsed = state.status === 'playing' ? Math.max(0, nowMs - receivedAtMs) : 0
  const positionMs = Math.min(state.durationMs, Math.max(0, state.positionMs + elapsed))
  return {
    positionMs,
    durationMs: state.durationMs,
    fraction: Math.min(1, Math.max(0, positionMs / state.durationMs))
  }
}

/**
 * Format milliseconds as m:ss or h:mm:ss.
 * @param {number} ms
 * @returns {string}
 */
export function formatTimeMs(ms) {
  const totalSeconds = Math.max(0, Math.floor(ms / 1000))
  const hours = Math.floor(totalSeconds / 3600)
  const minutes = Math.floor((totalSeconds % 3600) / 60)
  const seconds = totalSeconds % 60
  const pad = (/** @type {number} */ n) => String(n).padStart(2, '0')
  return hours > 0 ? `${hours}:${pad(minutes)}:${pad(seconds)}` : `${minutes}:${pad(seconds)}`
}
