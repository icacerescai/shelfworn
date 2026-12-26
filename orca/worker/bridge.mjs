// SPDX-License-Identifier: GPL-3.0-or-later
import { randomUUID } from 'node:crypto'
import { controlActions, emptyState, isPanelRevision, isSelection, isSourceId, objectWith } from './contract.mjs'

/** @param {string} code */
function failure(code) {
  return Object.assign(new Error(code), { code })
}

/**
 * @param {any} orca
 * @param {any} launch
 * @param {{ waitMs?: number, leaseMs?: number }} [options]
 */
export function register(orca, launch, { waitMs = 15_000, leaseMs = 20_000 } = {}) {
  /** @type {Map<string, any>} */
  const leases = new Map()
  /** @type {Array<{ dispose: () => void }>} */
  const registrations = []
  const epoch = randomUUID()
  let sequence = 0
  /** @type {{ state: any, revision: string, sequence: number, at: number, transitMs: number }} */
  let current = { state: emptyState(), revision: `${epoch}:0`, sequence: 0, at: performance.now(), transitMs: 0 }
  /** @type {any} */
  let active
  /** @type {Promise<any>} */
  let retiring = Promise.resolve()
  let disposed = false
  let terminal = false
  let controlling = false
  let selecting = 0

  function view() {
    const { rate, controls, ...state } = current.state
    delete state.sampledAtMs
    state.controls = controls && { ...controls, selection: `${epoch}:${controls.selection}` }
    state.revision = current.revision
    state.sequence = current.sequence
    state.epoch = epoch
    if (state.positionMs !== null) {
      const elapsed = current.transitMs + performance.now() - current.at
      state.positionMs = Math.min(state.durationMs, state.positionMs + rate * elapsed)
    }
    return state
  }

  /** @param {any} state @param {string} [artworkNamespace] */
  function publish(state, artworkNamespace) {
    const transitMs = state.sampledAtMs === null ? 0 : Math.max(0, Date.now() - state.sampledAtMs)
    if (state.artRevision !== null) state = { ...state, artRevision: `${artworkNamespace}:${state.artRevision}` }
    current = { state, revision: `${epoch}:${++sequence}`, sequence, at: performance.now(), transitMs }
    for (const lease of leases.values()) lease.waiter?.()
  }

  /** @param {any} record @param {boolean} [keepState] */
  function retire(record, keepState = false) {
    if (active !== record) return
    active = undefined
    record.controller.abort()
    record.ready()
    retiring = record.started.then((/** @type {any} */ helper) => helper?.close()).catch(() => {})
    if (!keepState) publish(emptyState())
  }

  /** @param {any} record @param {any} [state] */
  function park(record, state = emptyState()) {
    if (active !== record) return
    terminal = true
    record.terminal = true
    publish(state)
    retire(record, true)
  }

  function start() {
    if (active) return active
    /** @type {() => void} */
    let ready = () => {}
    const firstState = new Promise((/** @type {(value?: void) => void} */ resolve) => { ready = resolve })
    /** @type {any} */
    const record = { controller: new AbortController(), firstState, ready, latest: -1n, artworkNamespace: randomUUID() }
    active = record
    const timer = setTimeout(() => park(record), 8_000)
    void firstState.then(() => clearTimeout(timer))
    record.started = retiring.then(async () => {
      if (record.controller.signal.aborted) return
      try {
        return await launch(record.controller.signal, {
          /** @param {any} state */
          state(state) {
            if (active !== record || BigInt(state.revision) <= record.latest) return
            record.latest = BigInt(state.revision)
            if (state.status === 'denied' || state.status === 'unavailable') {
              park(record, state)
              return
            }
            terminal = false
            publish(state, record.artworkNamespace)
            ready()
          },
          lost() {
            if (record.latest < 0n) park(record)
            else retire(record)
          }
        })
      } catch {
        park(record)
      }
    })
    return record
  }

  /** @param {any} lease */
  function end(lease) {
    if (leases.get(lease.id) !== lease) return
    clearTimeout(lease.timer)
    leases.delete(lease.id)
    lease.controller.abort()
    if (!leases.size && active) retire(active)
  }

  /** @param {any} lease */
  function renew(lease) {
    clearTimeout(lease.timer)
    lease.timer = setTimeout(() => end(lease), leaseMs)
  }

  /** @param {any} panel */
  function acquire(panel) {
    if (disposed) throw failure('unavailable')
    if (panel?.surface !== 'panel' || panel.contributionId !== 'now-playing' ||
        typeof panel.id !== 'string' || !panel.id || panel.id.length > 256) throw failure('not_permitted')
    const id = panel.id
    let lease = leases.get(id)
    if (!lease) {
      lease = { id, controller: new AbortController(), latestIntent: 0 }
      leases.set(id, lease)
      renew(lease)
    }
    return lease
  }

  /** @param {Promise<any>} promise @param {AbortSignal} signal */
  function abortable(promise, signal) {
    if (signal.aborted) return Promise.reject(failure('cancelled'))
    return new Promise((resolve, reject) => {
      const cancel = () => reject(failure('cancelled'))
      signal.addEventListener('abort', cancel, { once: true })
      promise.then(resolve, reject).then(() => signal.removeEventListener('abort', cancel))
    })
  }

  /** @param {string} name @param {string[]} keys @param {(input: any, lease: any, signal: AbortSignal) => Promise<any>} run */
  function handle(name, keys, run) {
    const registration = orca.panels.handle(name, async (/** @type {any} */ input, /** @type {any} */ { panel, signal }) => {
      const explicitRetry = name === 'snapshot' && objectWith(input, ['retry']) && input.retry === true
      const refreshing = name === 'snapshot' && objectWith(input, ['refresh']) && input.refresh === true
      if ((!objectWith(input, keys) && !explicitRetry && !refreshing) ||
          (Object.hasOwn(input, 'revision') && !isPanelRevision(input.revision)) ||
          (name === 'select' && (!Number.isSafeInteger(input.intent) || input.intent < 1 ||
            (input.sourceId !== null &&
              (typeof input.sourceId !== 'string' || input.sourceId.length > 128))))) throw failure('invalid_params')
      if (signal?.aborted) throw failure('cancelled')
      if (name === 'control' && !leases.has(panel?.id)) throw failure('not_permitted')
      const lease = acquire(panel)
      const combined = signal ? AbortSignal.any([lease.controller.signal, signal]) : lease.controller.signal
      const abort = () => end(lease)
      // Only the visibility requests own the lease. A track change may cancel
      // artwork or supersede a selection while the panel keeps waiting.
      const ownsLease = (name === 'snapshot' && !refreshing) || name === 'wait'
      if (ownsLease) signal?.addEventListener('abort', abort, { once: true })
      try {
        const result = await run(input, lease, combined)
        if (combined.aborted) throw failure('cancelled')
        renew(lease)
        return result
      } finally {
        if (ownsLease) signal?.removeEventListener('abort', abort)
      }
    })
    registrations.push(registration)
  }

  handle('snapshot', [], async ({ refresh, retry }, _lease, signal) => {
    if (refresh && !active && !terminal) throw failure('unavailable')
    if (terminal && !active && !retry) return view()
    const record = start()
    await abortable(record.firstState, signal)
    if (active !== record && !record.terminal) throw failure('unavailable')
    return view()
  })

  handle('wait', ['revision'], async ({ revision }, lease, signal) => {
    if (lease.waiter) throw failure('conflict')
    const record = active
    if (!record && !terminal) throw failure('unavailable')
    if (revision !== current.revision) return view()
    await new Promise((/** @type {(value?: void) => void} */ resolve, reject) => {
      const finish = () => {
        clearTimeout(timer)
        lease.waiter = undefined
        signal.removeEventListener('abort', finish)
        if (signal.aborted) reject(failure('cancelled'))
        else resolve()
      }
      const timer = setTimeout(finish, waitMs)
      lease.waiter = finish
      signal.addEventListener('abort', finish, { once: true })
    })
    if (record && active !== record && !record.terminal) throw failure('unavailable')
    return view()
  })

  handle('artwork', ['revision'], async ({ revision }, _lease, signal) => {
    const record = active
    let dataUrl = null
    if (record && revision === current.state.artRevision) {
      const nativeRevision = revision.slice(record.artworkNamespace.length + 1)
      const helper = await abortable(record.started, signal)
      if (helper && record === active && revision === current.state.artRevision) {
        try {
          dataUrl = await helper.request('artwork', { revision: nativeRevision }, signal)
        } catch (error) {
          const code = error && typeof error === 'object' && 'code' in error ? error.code : undefined
          if (code !== 'unavailable') throw error
        }
      }
    }
    return { revision, dataUrl: revision === current.state.artRevision ? dataUrl : null }
  })

  handle('select', ['sourceId', 'intent'], async ({ sourceId, intent }, lease, signal) => {
    if (intent <= lease.latestIntent) throw failure('conflict')
    lease.latestIntent = intent
    const record = active
    if (!record) throw failure('unavailable')
    if (sourceId !== null && !current.state.sources.some((/** @type {{ id: string }} */ source) => source.id === sourceId)) throw failure('conflict')
    selecting++
    try {
      const helper = await abortable(record.started, signal)
      if (intent !== lease.latestIntent || signal.aborted) throw failure('cancelled')
      if (helper && record === active && record.latest >= 0n) {
        if (current.state.status === 'denied' || current.state.status === 'unavailable') return view()
        try {
          await helper.request('select', { sourceId }, signal)
        } catch (error) {
          const code = error && typeof error === 'object' && 'code' in error ? error.code : undefined
          if (code === 'unknown_source') throw failure('conflict')
          throw error
        }
      }
      if (active !== record) throw failure('unavailable')
      return view()
    } finally {
      selecting--
    }
  })

  handle('control', ['sourceId', 'selection', 'action', 'positionMs'], async ({ sourceId, selection, action, positionMs }, _lease, signal) => {
    const prefix = `${epoch}:`
    if (!isSourceId(sourceId) || typeof selection !== 'string' || !selection.startsWith(prefix) ||
        !isSelection(selection.slice(prefix.length)) || !controlActions.has(action) ||
        (action === 'seek' ? !Number.isSafeInteger(positionMs) : positionMs !== null)) throw failure('invalid_params')
    if (controlling || selecting) return { result: 'busy' }
    const record = active
    const token = selection.slice(prefix.length)
    controlling = true
    try {
      const helper = await abortable(record?.started ?? Promise.resolve(), signal)
      const state = current.state
      if (!helper || record !== active || state.sourceId !== sourceId || state.controls?.selection !== token) return { result: 'stale' }
      if (selecting) return { result: 'busy' }
      if (!state.controls[action]) return { result: 'unsupported' }
      if (action === 'seek' && (positionMs < state.controls.seek.minMs || positionMs > state.controls.seek.maxMs)) return { result: 'invalid' }
      signal.throwIfAborted()
      // After submission the helper owns the outcome. An abandoned panel reply
      // cannot release the global pending fence while another panel is open.
      const result = await helper.request('control', { sourceId, selection: token, action, positionMs }, record.controller.signal)
      return { result }
    } finally {
      controlling = false
    }
  })

  return async () => {
    if (disposed) {
      await retiring
      return
    }
    disposed = true
    for (const registration of registrations) registration.dispose()
    registrations.length = 0
    for (const lease of leases.values()) end(lease)
    if (active) retire(active)
    await retiring
  }
}
