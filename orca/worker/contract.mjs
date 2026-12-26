// SPDX-License-Identifier: GPL-3.0-or-later
const statuses = new Set(['playing', 'paused', 'idle', 'unavailable', 'denied'])
const maxEncodedArtwork = 512 * 1024
const pngSignature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])
const jpegFrames = new Set([0xc0, 0xc1, 0xc2])
const controls = /\p{Cc}/u

/** @param {unknown} value @param {string[]} keys @returns {value is Record<string, any>} */
export function objectWith(value, keys) {
  return value !== null && typeof value === 'object' && !Array.isArray(value) &&
    Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key))
}

/** @param {unknown} value @returns {value is string} */
export const isSourceId = value => typeof value === 'string' && /^s[a-f0-9]{32}$/u.test(value)
/** @param {unknown} value @returns {value is string} */
export const isNativeRevision = value => typeof value === 'string' && /^(0|[1-9]\d{0,18})$/u.test(value)
/** @param {unknown} value @returns {value is string} */
export const isPanelRevision = value => typeof value === 'string' && value.length <= 128
/** @param {unknown} value @returns {value is string} */
export const isSelection = value => typeof value === 'string' && /^[a-f0-9]{32}$/u.test(value)
export const controlActions = new Set(['play', 'pause', 'previous', 'next', 'seek'])
export const controlResults = new Set(['accepted', 'rejected', 'unsupported', 'stale', 'invalid', 'busy', 'uncertain'])

/** @param {unknown} value @param {number} maxLength */
function text(value, maxLength) {
  return typeof value === 'string' && value.length <= maxLength && !controls.test(value)
}

export function emptyState(status = 'unavailable') {
  return {
    revision: '0', status, sourceId: null, manual: false, sources: [],
    title: '', artist: '', album: '', positionMs: null, durationMs: null, rate: null, sampledAtMs: null,
    hasArt: false, artRevision: null, controls: null
  }
}

/** @param {Record<string, any>} state */
function validControls(state) {
  const control = state.controls
  if (!objectWith(control, ['selection', 'play', 'pause', 'previous', 'next', 'seek']) ||
      !isSelection(control.selection) || !['play', 'pause', 'previous', 'next'].every(key => typeof control[key] === 'boolean') ||
      (state.status === 'playing' ? control.play : control.pause)) return false
  const seek = control.seek
  return seek === null || (state.positionMs !== null && objectWith(seek, ['minMs', 'maxMs']) &&
    Number.isSafeInteger(seek.minMs) && Number.isSafeInteger(seek.maxMs) &&
    seek.minMs >= 0 && seek.minMs < seek.maxMs && seek.maxMs <= state.durationMs)
}

/** @param {unknown} value @returns {value is Record<string, any>} */
export function validateState(value) {
  if (!objectWith(value, Object.keys(emptyState())) || !isNativeRevision(value.revision) ||
      !statuses.has(value.status) || typeof value.manual !== 'boolean' || typeof value.hasArt !== 'boolean' ||
      (value.hasArt ? !isNativeRevision(value.artRevision) : value.artRevision !== null) ||
      !text(value.title, 384) || !text(value.artist, 384) || !text(value.album, 384) ||
      !Array.isArray(value.sources) || value.sources.length > 32) return false

  const ids = new Set()
  for (const source of value.sources) {
    if (!objectWith(source, ['id', 'label']) || !isSourceId(source.id) ||
        !text(source.label, 128) || ids.has(source.id)) return false
    ids.add(source.id)
  }

  if (value.status !== 'playing' && value.status !== 'paused') {
    return value.sourceId === null && !value.manual && !value.hasArt && ids.size === 0 &&
      value.title === '' && value.artist === '' && value.album === '' && value.positionMs === null &&
      value.durationMs === null && value.rate === null && value.sampledAtMs === null && value.controls === null
  }
  if (!ids.has(value.sourceId) || !validControls(value)) return false
  if (value.positionMs === null) return value.durationMs === null && value.rate === null && value.sampledAtMs === null
  return Number.isFinite(value.positionMs) && Number.isFinite(value.durationMs) &&
    value.positionMs >= 0 && value.durationMs > 0 && value.positionMs <= value.durationMs &&
    value.durationMs <= 7 * 24 * 60 * 60 * 1000 && Number.isSafeInteger(value.sampledAtMs) && value.sampledAtMs > 0 &&
    (value.status === 'paused' ? value.rate === 0 : Number.isFinite(value.rate) && value.rate > 0 && value.rate <= 16)
}

/** @param {number} width @param {number} height */
function bounds(width, height) {
  return width > 0 && height > 0 && width <= 2048 && height <= 2048
}

/** @param {Buffer} bytes */
function validPng(bytes) {
  if (bytes.length < 57 || !bytes.subarray(0, 8).equals(pngSignature)) return false
  let imageData = false
  for (let offset = 8; offset + 12 <= bytes.length;) {
    const length = bytes.readUInt32BE(offset)
    const kind = bytes.toString('latin1', offset + 4, offset + 8)
    const end = offset + 12 + length
    if (end > bytes.length) return false
    if (offset === 8 && (kind !== 'IHDR' || length !== 13 ||
        !bounds(bytes.readUInt32BE(offset + 8), bytes.readUInt32BE(offset + 12)))) return false
    if (offset !== 8 && kind === 'IHDR') return false
    if (['acTL', 'fcTL', 'fdAT'].includes(kind)) return false
    if (kind === 'IDAT') imageData ||= length > 0
    if (kind === 'IEND') return imageData && length === 0 && end === bytes.length
    offset = end
  }
  return false
}

/** @param {Buffer} bytes */
function validJpeg(bytes) {
  if (bytes.length < 24 || bytes[0] !== 0xff || bytes[1] !== 0xd8 ||
      bytes.at(-2) !== 0xff || bytes.at(-1) !== 0xd9) return false
  let frame = false
  for (let offset = 2; offset + 4 < bytes.length;) {
    if (bytes[offset++] !== 0xff) return false
    while (bytes[offset] === 0xff) offset++
    const marker = bytes[offset++]
    if (offset + 2 >= bytes.length || marker === 0 || marker === 0xd9) return false
    const length = bytes.readUInt16BE(offset)
    if (length < 2 || offset + length > bytes.length - 2) return false
    if (jpegFrames.has(marker)) {
      if (frame || length < 8 || !bounds(bytes.readUInt16BE(offset + 5), bytes.readUInt16BE(offset + 3))) return false
      frame = true
    }
    if (marker === 0xda) return frame && length >= 6 && offset + length < bytes.length - 2
    offset += length
  }
  return false
}

// The native helper performs a complete raster decode. This second check also
// rejects oversized, noncanonical, structurally invalid or non-raster replies.
/** @param {unknown} art */
export function artworkUrl(art) {
  if (!objectWith(art, ['mime', 'bytes']) || !['image/png', 'image/jpeg'].includes(art.mime) ||
      typeof art.bytes !== 'string') return null
  const url = `data:${art.mime};base64,${art.bytes}`
  if (url.length >= maxEncodedArtwork || art.bytes.length % 4 !== 0) return null
  const bytes = Buffer.from(art.bytes, 'base64')
  if (bytes.toString('base64') !== art.bytes) return null
  const valid = art.mime === 'image/png' ? validPng(bytes) : validJpeg(bytes)
  return valid ? url : null
}
