// SPDX-License-Identifier: GPL-3.0-or-later
// Main-thread wrapper around the local feeder Web Worker.
// Answers bounded track/audio range requests over a private MessagePort.

/** @param {{ bridge: any, workerUrl: string | URL, WorkerImpl?: any }} opts */
export function createLocalFeederWorkerClass({ bridge, workerUrl, WorkerImpl = globalThis.Worker }) {
  if (typeof WorkerImpl !== 'function') throw Object.assign(new Error('worker_missing'), { code: 'unavailable' })
  return class LocalFeederWorker extends EventTarget {
    /** @param {string | URL} url @param {{ type?: 'classic' | 'module' }} [options] */
    constructor(url, options = {}) {
      super()
      if (String(url) !== '/src/players/feeder.js') {
        throw Object.assign(new Error('unsupported_worker_url'), { code: 'not_permitted' })
      }
      this.inner = new WorkerImpl(workerUrl, { type: options?.type === 'classic' ? 'classic' : 'module' })
      /** @type {MessagePort | null} */
      this.port = null
      this.closed = false
      /** @param {any} event */
      this.listen = (event) => {
        const data = event?.data
        if (data && data.__shelfwornLocalBridge) {
          if (this.port) return
          this.port = data.port
          if (this.port) this.port.onmessage = (/** @type {any} */ message) => void this.answer(message.data)
          return
        }
        this.dispatchEvent(new MessageEvent('message', { data }))
      }
      this.inner.addEventListener('message', this.listen)
    }

    /** @param {any} message */
    async answer(message) {
      if (!message || message.type !== 'local-request' || this.closed) return
      /** @param {any} payload */
      const respond = (payload) => { try { this.port?.postMessage(payload) } catch { /* port closed */ } }
      try {
        let value
        if (message.method === 'local.tracks') {
          value = { albumId: message.input?.albumId, tracks: await bridge.tracks(message.input?.albumId) }
        } else if (message.method === 'local.audio') {
          const read = await bridge.audio(message.input?.trackId, message.input?.offset, message.input?.length)
          value = { bytes: read.bytes, total: read.total, offset: read.offset, length: read.length, type: read.type }
        } else {
          throw Object.assign(new Error('unknown_method'), { code: 'invalid_params' })
        }
        respond({ type: 'local-response', id: message.id, ok: true, value })
      } catch (/** @type {any} */ error) {
        respond({
          type: 'local-response', id: message.id, ok: false,
          error: { code: error?.code ?? 'unavailable', message: String(error?.message ?? 'local_error') }
        })
      }
    }

    /** @param {any} data @param {any} [transfer] */
    postMessage(data, transfer) {
      if (this.closed) return
      this.inner.postMessage(data, transfer)
    }

    terminate() {
      if (this.closed) return
      this.closed = true
      this.inner.removeEventListener('message', this.listen)
      try { this.port?.close() } catch { /* already closed */ }
      this.inner.terminate()
    }
  }
}
