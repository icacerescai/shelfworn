// SPDX-License-Identifier: GPL-3.0-or-later
// Shared offline harness for the built orca/panel/feeder-worker.js bundle:
// upstream feeder and decoders request bytes over its private MessagePort,
// read only through the bounded local bridge, decode the sample WAV/FLAC/ALAC
// and feed upstream src/players/reel.js. No browser or audio device is used.

import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = dirname(fileURLToPath(import.meta.url))
export const ORCA_DIR = resolve(HERE, '..', '..')
export const HZ = 48000
export const BLOCK = 128
let harnessInstance = 0

/** @param {number} ms */
export function wait(ms) {
  return new Promise((resolveWait) => setTimeout(resolveWait, ms))
}

/** @param {any} t */
export async function createBuiltFeederHarness(t) {
  const g = /** @type {any} */ (globalThis)
  const saved = {
    fetch: g.fetch,
    addEventListener: g.addEventListener,
    removeEventListener: g.removeEventListener,
    postMessage: g.postMessage,
    sampleRate: g.sampleRate,
    registerProcessor: g.registerProcessor,
    AudioWorkletProcessor: g.AudioWorkletProcessor
  }
  Object.assign(g, {
    sampleRate: HZ,
    registerProcessor() {},
    AudioWorkletProcessor: class { port = { postMessage() {} } }
  })
  const { Reel } = await import(new URL('../../../src/players/reel.js', import.meta.url).href)

  /** @type {Map<string, Set<any>>} */
  const listeners = new Map()
  g.addEventListener = (/** @type {string} */ type, /** @type {any} */ listener) => {
    let set = listeners.get(type)
    if (!set) {
      set = new Set()
      listeners.set(type, set)
    }
    set.add(listener)
  }
  g.removeEventListener = (/** @type {string} */ type, /** @type {any} */ listener) => listeners.get(type)?.delete(listener)
  /** @type {{ port: MessagePort | null }} */
  const bridgeRef = { port: null }
  /** @type {any[]} */
  const workerMessages = []
  g.postMessage = (/** @type {any} */ data) => {
    if (data && data.__shelfwornLocalBridge) bridgeRef.port = data.port
    else workerMessages.push(data)
  }
  t.after(() => {
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete g[key]
      else g[key] = value
    }
  })

  const workerUrl = new URL('../../panel/feeder-worker.js', import.meta.url)
  workerUrl.searchParams.set('harness', String(++harnessInstance))
  await import(workerUrl.href)
  if (!bridgeRef.port) throw new Error('the built feeder worker did not announce its bridge port')
  const port = bridgeRef.port
  t.after(() => { try { port.close() } catch { /* closed */ } })
  return { Reel, listeners, bootstrapPort: port, workerMessages }
}

/**
 * Run one track through the built feeder worker and into a fresh upstream Reel.
 * @param {any} env from createBuiltFeederHarness
 * @param {{ bridge: any, trackId: string }} options
 */
export async function startTrack(env, { bridge, trackId }) {
  /** @type {Array<{ trackId: string, offset: number, length: number }>} */
  const audioRequests = []
  env.bootstrapPort.onmessage = async (/** @type {{ data: any }} */ { data }) => {
    if (!data || data.type !== 'local-request') return
    try {
      let value
      if (data.method === 'local.tracks') {
        value = { albumId: data.input.albumId, tracks: await bridge.tracks(data.input.albumId) }
      } else if (data.method === 'local.audio') {
        audioRequests.push({ ...data.input })
        const read = await bridge.audio(data.input.trackId, data.input.offset, data.input.length)
        value = { bytes: read.bytes, total: read.total, offset: read.offset, length: read.length, type: read.type }
      } else {
        throw Object.assign(new Error('unknown_method'), { code: 'invalid_params' })
      }
      env.bootstrapPort.postMessage({ type: 'local-response', id: data.id, ok: true, value })
    } catch (error) {
      const code = error && typeof error === 'object' && 'code' in error ? error.code : 'unavailable'
      const message = error instanceof Error ? error.message : String(error ?? 'error')
      env.bootstrapPort.postMessage({
        type: 'local-response', id: data.id, ok: false,
        error: { code, message }
      })
    }
  }

  const reel = new env.Reel()
  const reelChannel = new MessageChannel()
  const reelPort = reelChannel.port1
  const feederSide = reelChannel.port2
  /** @type {any[]} */
  const receivedByReel = []
  reelPort.onmessage = ({ data }) => {
    receivedByReel.push(data)
    reel.port.onmessage?.(new MessageEvent('message', { data }))
  }
  const close = () => {
    try { reelPort.close() } catch { /* closed */ }
    try { feederSide.close() } catch { /* closed */ }
  }

  for (const listener of env.listeners.get('message') ?? []) {
    listener({ data: { run: 1, tracks: [{ id: trackId }], first: 0, at: 0, ahead: 2 } })
  }
  const started = performance.now()
  while (!env.workerMessages.some((/** @type {any} */ message) => message.rate === HZ) && performance.now() - started < 15_000) await wait(10)
  if (!env.workerMessages.some((/** @type {any} */ message) => message.rate === HZ)) throw new Error('the feeder did not ask for an output rate')
  for (const listener of env.listeners.get('message') ?? []) listener({ data: { reel: feederSide, rate: HZ } })

  return {
    reel,
    audioRequests,
    receivedByReel,
    close,
    /** @param {number} frames */
    async waitForFrames(frames) {
      const limit = performance.now() + 15_000
      while (reel.written < frames && performance.now() < limit) await wait(10)
      if (reel.written < frames) throw new Error(`only ${reel.written} frames delivered`)
    },
    quit() {
      for (const listener of env.listeners.get('message') ?? []) listener({ data: { quit: true } })
    }
  }
}

/** @param {{ base64: string }} answer */
export function bytesOf(answer) {
  return Uint8Array.from(Buffer.from(answer.base64, 'base64'))
}
