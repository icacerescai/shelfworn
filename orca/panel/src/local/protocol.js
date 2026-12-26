// SPDX-License-Identifier: GPL-3.0-or-later
// Shared bounded protocol helpers for Shelfworn Local panel and feeder worker.

export const MAX_TRANSFER_BYTES = 128 * 1024
export const MAX_FETCH_RANGE_BYTES = 1024 * 1024
export const MAX_RANGE_SPAN_BYTES = 512 * 1024 * 1024
export const MAX_REQUEST_BYTES = 64 * 1024
export const MAX_RESPONSE_BYTES = 1024 * 1024
export const ALBUM_ID = /^l[A-Za-z0-9_-]{12}$/u
export const TRACK_ID = /^t[A-Za-z0-9_-]{12}$/u
export const RANGE_HEADER = /^bytes=(\d+)-(\d+)$/u
export const AUDIO_MIME = /^audio\/[a-z0-9.+-]+$/iu
export const UPSTREAM_AUDIO_ERRORS = new Set(['away', 'format', 'empty_file', 'cloud_only', 'file_gone', 'unreadable'])

/** @param {unknown} value @returns {value is string} */
export const isAlbumId = (value) => typeof value === 'string' && ALBUM_ID.test(value)
/** @param {unknown} value @returns {value is string} */
export const isTrackId = (value) => typeof value === 'string' && TRACK_ID.test(value)
/** @param {unknown} value @returns {value is string} */
export const isAudioMime = (value) => typeof value === 'string' && value.length <= 64 && (value === 'application/octet-stream' || AUDIO_MIME.test(value))

/** UTF-8 byte length of a JSON encoding. @param {unknown} value */
export function jsonBytes(value) {
  return new TextEncoder().encode(JSON.stringify(value)).length
}

/** Parse an exact, closed `bytes=from-to` Range header and enforce the transfer cap. @param {unknown} value @param {number} [maxBytes] */
export function parseRangeHeader(value, maxBytes = MAX_TRANSFER_BYTES) {
  if (typeof value !== 'string') throw Object.assign(new Error('range_missing'), { code: 'invalid_params' })
  const match = RANGE_HEADER.exec(value.trim())
  if (!match) throw Object.assign(new Error('range_malformed'), { code: 'invalid_params' })
  const offset = Number(match[1])
  const end = Number(match[2])
  if (!Number.isSafeInteger(offset) || !Number.isSafeInteger(end) || offset < 0 || end < offset) {
    throw Object.assign(new Error('range_malformed'), { code: 'invalid_params' })
  }
  const length = end - offset + 1
  if (!Number.isSafeInteger(length) || length < 1 || length > maxBytes) {
    throw Object.assign(new Error('range_too_large'), { code: 'invalid_params' })
  }
  return { offset, length }
}

/**
 * Parse a closed `bytes=from-to` Range header for the feeder worker.
 * @param {unknown} value @param {number} [maxChunkBytes] @param {number} [maxSpanBytes]
 */
export function parseClampedRangeHeader(value, maxChunkBytes = MAX_FETCH_RANGE_BYTES, maxSpanBytes = MAX_RANGE_SPAN_BYTES) {
  const { offset, length } = parseRangeHeader(value, maxSpanBytes)
  return { offset, length: Math.min(length, maxChunkBytes), requestedLength: length }
}

/** Map a local audio bridge error to the HTTP status/body expected by src/players/feeder.js. @param {any} error */
export function audioErrorResponse(error) {
  const code = error?.code ?? 'unavailable'
  const message = typeof error?.message === 'string' ? error.message : ''
  if (message === 'range_out_of_bounds') {
    const body = new TextEncoder().encode(JSON.stringify({ error: 'range_out_of_bounds' }))
    return responseLike({ status: 416, headers: { 'content-type': 'application/json' }, bytes: body, json: { error: 'range_out_of_bounds' } })
  }
  const reported = UPSTREAM_AUDIO_ERRORS.has(message) ? message : code
  const body = new TextEncoder().encode(JSON.stringify({ error: reported }))
  return responseLike({
    status: code === 'rate_limited' ? 429 : 404,
    headers: { 'content-type': 'application/json' },
    bytes: body,
    json: { error: reported }
  })
}

/** Decode canonical base64 to bytes, checking the advertised length. @param {unknown} text @param {number} expectedLength */
export function decodeBase64(text, expectedLength) {
  if (typeof text !== 'string' || text.length % 4 !== 0) {
    throw Object.assign(new Error('bad_base64'), { code: 'unavailable' })
  }
  const binary = atob(text)
  if (binary.length !== expectedLength) {
    throw Object.assign(new Error('bad_length'), { code: 'unavailable' })
  }
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
  return bytes
}

/** The Range header of a fetch init, whether plain object or Headers. @param {any} init */
export function rangeOf(init) {
  const headers = init?.headers
  if (!headers) return undefined
  if (typeof headers.get === 'function') return headers.get('range') ?? undefined
  for (const [key, value] of Object.entries(headers)) if (key.toLowerCase() === 'range') return String(value)
  return undefined
}

/**
 * Read one fetcher-style range through the bounded bridge. Decoders may ask for
 * up to 1 MiB at once, so the adapter splits that into sequential transfers of
 * at most 128 KiB each. A failure anywhere rejects the whole read.
 * @param {(trackId: string, offset: number, length: number, opts?: { signal?: AbortSignal }) => Promise<any>} audio
 * @param {string} trackId
 * @param {number} offset
 * @param {number} length
 * @param {{ signal?: AbortSignal }} [options]
 */
export async function readRangeThrough(audio, trackId, offset, length, { signal } = {}) {
  if (!Number.isSafeInteger(offset) || offset < 0) throw Object.assign(new Error('range_out_of_bounds'), { code: 'invalid_params' })
  if (!Number.isSafeInteger(length) || length < 1 || length > MAX_FETCH_RANGE_BYTES) {
    throw Object.assign(new Error('range_too_large'), { code: 'invalid_params' })
  }
  const chunks = []
  let total = null
  let type = null
  let got = 0
  while (got < length) {
    if (signal?.aborted) throw Object.assign(new Error('cancelled'), { code: 'cancelled' })
    const at = offset + got
    const take = Math.min(MAX_TRANSFER_BYTES, length - got)
    const read = await audio(trackId, at, take, { signal })
    if (!read || read.offset !== at || !Number.isSafeInteger(read.length) || read.length < 1 || read.length > take ||
        !(read.bytes instanceof Uint8Array) || read.bytes.byteLength !== read.length) {
      throw Object.assign(new Error('bad_audio'), { code: 'unavailable' })
    }
    if (read.type !== undefined) {
      if (!isAudioMime(read.type)) throw Object.assign(new Error('bad_audio'), { code: 'unavailable' })
      if (type === null) type = read.type
      else if (read.type !== type) throw Object.assign(new Error('type_changed'), { code: 'unavailable' })
    }
    if (total === null) total = read.total
    else if (read.total !== total) throw Object.assign(new Error('total_changed'), { code: 'unavailable' })
    chunks.push(read.bytes)
    got += read.length
    if (read.length < take) {
      if (at + read.length !== total) throw Object.assign(new Error('short_body'), { code: 'unavailable' })
      break
    }
  }
  const bytes = new Uint8Array(got)
  let at = 0
  for (const chunk of chunks) {
    bytes.set(chunk, at)
    at += chunk.length
  }
  return { bytes, total, type: type ?? 'application/octet-stream' }
}

/**
 * A minimal Response-like object for src/players/feeder.js fetch calls.
 * @param {{ status?: number, headers?: Record<string, string>, json?: any, bytes?: Uint8Array }} opts
 */
export function responseLike({ status = 200, headers = {}, json, bytes }) {
  const table = new Map(Object.entries(headers).map(([key, value]) => [key.toLowerCase(), String(value)]))
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: {
      get: (/** @type {string} */ name) => table.get(String(name).toLowerCase()) ?? null
    },
    async json() {
      if (json !== undefined) return json
      throw new Error('no_json')
    },
    async arrayBuffer() {
      if (bytes !== undefined) return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)
      throw new Error('no_bytes')
    }
  }
}
