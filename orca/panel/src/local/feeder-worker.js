// SPDX-License-Identifier: GPL-3.0-or-later
// Web Worker bootstrap wrapping src/players/feeder.js over a bounded MessagePort
// bridge to the panel's window.orca.plugin.request client.

import {
  audioErrorResponse, decodeBase64, isAlbumId, isTrackId, MAX_FETCH_RANGE_BYTES, parseClampedRangeHeader, rangeOf,
  readRangeThrough, responseLike
} from './protocol.js'

const scope = /** @type {any} */ (globalThis)
const channel = new MessageChannel()
const port = channel.port1
let nextId = 0
const pending = new Map()

scope.postMessage({ __shelfwornLocalBridge: true, port: channel.port2 }, [channel.port2])

port.onmessage = (/** @type {MessageEvent} */ { data }) => {
  if (!data || data.type !== 'local-response') return
  const entry = pending.get(data.id)
  if (!entry) return
  pending.delete(data.id)
  clearTimeout(entry.timer)
  entry.signal?.removeEventListener('abort', entry.cancel)
  if (data.ok) entry.resolve(data.value)
  else entry.reject(Object.assign(new Error(data.error?.message ?? 'local_error'), { code: data.error?.code ?? 'unavailable' }))
}

/** @param {string} method @param {Record<string, any>} input @param {AbortSignal} [signal] @returns {Promise<any>} */
function rpc(method, input, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(Object.assign(new Error('cancelled'), { code: 'cancelled' }))
      return
    }
    const id = ++nextId
    const finish = () => {
      pending.delete(id)
      clearTimeout(timer)
      signal?.removeEventListener('abort', cancel)
    }
    const cancel = () => {
      finish()
      reject(Object.assign(new Error('cancelled'), { code: 'cancelled' }))
    }
    const timer = setTimeout(() => {
      finish()
      reject(Object.assign(new Error('timeout'), { code: 'timeout' }))
    }, 20_000)
    pending.set(id, { resolve, reject, timer, signal, cancel })
    signal?.addEventListener('abort', cancel, { once: true })
    port.postMessage({ type: 'local-request', id, method, input })
  })
}

/** @param {string | URL} url @param {any} [init] */
async function localFetch(url, init = {}) {
  const target = String(url)
  const trackMatch = /^\/api\/tracks\/([^/?#]+)$/u.exec(target)
  if (trackMatch) {
    if (!isAlbumId(trackMatch[1])) {
      return responseLike({ status: 404, headers: { 'content-type': 'application/json' }, json: { error: 'invalid_params' }, bytes: new TextEncoder().encode('{"error":"invalid_params"}') })
    }
    try {
      const result = await rpc('local.tracks', { albumId: trackMatch[1] }, init.signal)
      if (!result || result.albumId !== trackMatch[1] || !Array.isArray(result.tracks)) throw Object.assign(new Error('bad_tracks'), { code: 'unavailable' })
      return responseLike({ status: 200, headers: { 'content-type': 'application/json' }, json: result.tracks })
    } catch (/** @type {any} */ error) {
      const code = error?.code ?? 'unavailable'
      const body = new TextEncoder().encode(JSON.stringify({ error: code }))
      return responseLike({ status: code === 'rate_limited' ? 429 : 404, headers: { 'content-type': 'application/json' }, bytes: body, json: { error: code } })
    }
  }
  const audioMatch = /^\/api\/audio\/([^/?#]+)$/u.exec(target)
  if (audioMatch) {
    const trackId = audioMatch[1]
    if (!isTrackId(trackId)) throw Object.assign(new Error('unknown_track'), { code: 'invalid_params' })
    /** @param {string} id @param {number} at @param {number} take @param {{ signal?: AbortSignal }} [opts] */
    const audio = (id, at, take, { signal } = {}) => rpc('local.audio', { trackId: id, offset: at, length: take }, signal)
    let offset
    let result
    try {
      const parsed = parseClampedRangeHeader(rangeOf(init), MAX_FETCH_RANGE_BYTES)
      offset = parsed.offset
      result = await readRangeThrough(audio, trackId, offset, parsed.length, { signal: init.signal })
    } catch (error) {
      return audioErrorResponse(error)
    }
    const actual = result.bytes.byteLength
    return responseLike({
      status: 206,
      headers: {
        'content-type': result.type || 'application/octet-stream',
        'content-length': String(actual),
        'content-range': `bytes ${offset}-${offset + actual - 1}/${result.total}`
      },
      bytes: result.bytes
    })
  }
  throw Object.assign(new Error('local_network_disabled'), { code: 'not_permitted' })
}

export { decodeBase64 }

scope.fetch = localFetch

// Load upstream feeder directly after localFetch is bound in this worker scope.
await import('../../../../src/players/feeder.js')
