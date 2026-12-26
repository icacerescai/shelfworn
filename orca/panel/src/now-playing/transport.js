// Shelfworn Now Playing for Orca — Panel Bridge Transport Controller
// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (c) 2026 Shelfworn Orca Panel contributors. Based on Shelfworn (GPL-3.0-or-later).

import { clearedState, normalizeState, validateArtworkResponse } from './state-model.js'

export const SNAPSHOT_TIMEOUT_MS = 10_000
/** INTERFACE.md: wait returns after 15s; panel timeout is 18s. */
export const WAIT_TIMEOUT_MS = 18_000
export const ARTWORK_TIMEOUT_MS = 10_000
export const SELECT_TIMEOUT_MS = 10_000
export const BACKOFF_BASE_MS = 500
export const BACKOFF_MAX_MS = 8_000

/**
 * @typedef {ReturnType<typeof normalizeState> | ReturnType<typeof clearedState>} PanelState
 * @typedef {(name: string, input: unknown, opts?: { signal?: AbortSignal, timeoutMs?: number }) => Promise<unknown>} RequestFn
 * @typedef {{
 *   request: RequestFn | null,
 *   onState: (state: PanelState, meta: { receivedAt: number, loading: boolean, errorMessage: string | null, reconnecting: boolean }) => void,
 *   onArtwork: (art: { revision: string, dataUrl: string | null, status: 'none' | 'loading' | 'ready' | 'invalid' }) => void,
 *   now?: () => number,
 *   setTimer?: typeof setTimeout,
 *   clearTimer?: typeof clearTimeout,
 *   backoffBaseMs?: number,
 *   backoffMaxMs?: number,
 *   waitTimeoutMs?: number,
 *   snapshotTimeoutMs?: number,
 *   artworkTimeoutMs?: number,
 *   selectTimeoutMs?: number
 * }} TransportOptions
 */

/**
 * Create a request controller with an explicit client-side timeout guard in addition
 * to passing `{ signal, timeoutMs }` to `window.orca.plugin.request`.
 * @param {number} timeoutMs
 * @param {typeof setTimeout} setTimer
 * @param {typeof clearTimeout} clearTimer
 */
function createTimedAbort(timeoutMs, setTimer, clearTimer) {
  const controller = new AbortController()
  let timedOut = false
  let cleared = false
  const timer = setTimer(() => {
    timedOut = true
    cleared = true
    controller.abort(new Error('timeout'))
  }, timeoutMs)
  const clear = () => {
    if (!cleared) {
      cleared = true
      clearTimer(timer)
    }
  }
  return {
    controller,
    didTimeout: () => timedOut,
    clear,
    cancel: (reason = 'cancelled') => {
      clear()
      if (!controller.signal.aborted) controller.abort(new Error(reason))
    }
  }
}

/**
 * Describe a transport error honestly without claiming an account or playback error.
 * @param {unknown} error
 * @returns {string}
 */
export function describeTransportError(error) {
  const code = error && typeof error === 'object' && 'code' in error ? String(error.code) : ''
  if (code === 'unavailable' || code === 'unknown_method') {
    return 'Now Playing plugin worker is unavailable. Waiting to reconnect.'
  }
  if (code === 'timeout') {
    return 'Session bridge timed out while waiting for an update. Reconnecting.'
  }
  return 'Lost connection to the Orca session bridge. Reconnecting.'
}

/**
 * Manages the panel lifecycle over window.orca.plugin.request:
 * - Initial snapshot
 * - Strictly one outstanding wait(revision) with 18s panel timeout
 * - Separate artwork requests keyed by the artwork revision
 * - Manual/automatic source selection via select(sourceId) without persisting IDs
 * - Bounded exponential backoff reconnection via snapshot on failure
 * - Immediate abort of all in-flight work on dispose()
 * @param {TransportOptions} options
 */
export function createPanelTransport(options) {
  const {
    request,
    onState,
    onArtwork,
    now = () => Date.now(),
    setTimer = globalThis.setTimeout.bind(globalThis),
    clearTimer = globalThis.clearTimeout.bind(globalThis),
    backoffBaseMs = BACKOFF_BASE_MS,
    backoffMaxMs = BACKOFF_MAX_MS,
    waitTimeoutMs = WAIT_TIMEOUT_MS,
    snapshotTimeoutMs = SNAPSHOT_TIMEOUT_MS,
    artworkTimeoutMs = ARTWORK_TIMEOUT_MS,
    selectTimeoutMs = SELECT_TIMEOUT_MS
  } = options

  let disposed = false
  let started = false
  let backoffAttempt = 0
  let cycleGeneration = 0
  let artworkGeneration = 0
  let selectionIntent = 0
  /** @type {ReturnType<typeof setTimeout> | null} */
  let reconnectTimer = null
  /** @type {ReturnType<typeof createTimedAbort> | null} */
  let loopTimed = null
  /** @type {ReturnType<typeof createTimedAbort> | null} */
  let artTimed = null
  /** @type {ReturnType<typeof createTimedAbort> | null} */
  let selectTimed = null
  /** @type {ReturnType<typeof createTimedAbort> | null} */
  let controlTimed = null
  /** @type {PanelState | null} */
  let currentState = null

  function clearReconnectTimer() {
    if (reconnectTimer !== null) {
      clearTimer(reconnectTimer)
      reconnectTimer = null
    }
  }

  function abortLoop() {
    if (loopTimed) {
      loopTimed.cancel('cancelled')
      loopTimed = null
    }
  }

  function abortArtwork() {
    if (artTimed) {
      artTimed.cancel('cancelled')
      artTimed = null
    }
  }

  function abortSelect() {
    if (selectTimed) {
      selectTimed.cancel('cancelled')
      selectTimed = null
    }
  }

  /**
   * @param {string} revision
   */
  async function fetchArtwork(revision) {
    if (disposed || !request) return
    abortArtwork()
    const myGen = ++artworkGeneration
    const timed = createTimedAbort(artworkTimeoutMs, setTimer, clearTimer)
    artTimed = timed
    onArtwork({ revision, dataUrl: null, status: 'loading' })
    try {
      const raw = await request('artwork', { revision }, {
        signal: timed.controller.signal,
        timeoutMs: artworkTimeoutMs
      })
      timed.clear()
      if (artTimed === timed) artTimed = null
      if (disposed || myGen !== artworkGeneration || currentState?.artRevision !== revision) {
        return
      }
      const checked = validateArtworkResponse(raw, revision)
      if (!checked.ok) {
        onArtwork({ revision, dataUrl: null, status: 'invalid' })
        return
      }
      onArtwork({
        revision,
        dataUrl: checked.dataUrl,
        status: checked.dataUrl ? 'ready' : 'none'
      })
    } catch {
      timed.clear()
      if (artTimed === timed) artTimed = null
      if (disposed || myGen !== artworkGeneration || currentState?.artRevision !== revision) {
        return
      }
      onArtwork({ revision, dataUrl: null, status: 'none' })
    }
  }

  /**
   * Apply a freshly received authoritative State from snapshot, wait or select.
   * Invalidate earlier artwork when its independent identity changes.
   * @param {PanelState} next
   */
  function applyState(next) {
    const prev = currentState
    if (prev && next.epoch !== prev.epoch) throw Object.assign(new Error('Worker epoch changed'), { code: 'unavailable' })
    if (prev && next.sequence < prev.sequence) return
    const artChanged = prev?.artRevision !== next.artRevision
    currentState = next
    backoffAttempt = 0
    onState(next, {
      receivedAt: now(),
      loading: false,
      errorMessage: null,
      reconnecting: false
    })
    if (artChanged) {
      abortArtwork()
      artworkGeneration++
      if (next.hasArt && next.artRevision && (next.status === 'playing' || next.status === 'paused')) {
        void fetchArtwork(next.artRevision)
      } else {
        onArtwork({ revision: '', dataUrl: null, status: 'none' })
      }
    }
  }

  /**
   * Handle a transport failure by clearing stale metadata/artwork and scheduling snapshot reconnect.
   * @param {unknown} error
   * @param {number} gen
   */
  function handleDisconnect(error, gen) {
    if (disposed || gen !== cycleGeneration) return
    const reconnectGen = ++cycleGeneration
    abortLoop()
    abortSelect()
    abortArtwork()
    artworkGeneration++
    const cleared = clearedState('unavailable', '')
    currentState = null
    onArtwork({ revision: '', dataUrl: null, status: 'none' })
    onState(cleared, {
      receivedAt: now(),
      loading: false,
      errorMessage: describeTransportError(error),
      reconnecting: true
    })
    clearReconnectTimer()
    const delay = Math.min(backoffMaxMs, backoffBaseMs * (2 ** backoffAttempt))
    backoffAttempt = Math.min(backoffAttempt + 1, 10)
    reconnectTimer = setTimer(() => {
      reconnectTimer = null
      if (!disposed && reconnectGen === cycleGeneration) {
        void runSnapshotAndWait(reconnectGen)
      }
    }, delay)
  }

  /**
   * Maintain a single serialized wait loop for the given cycle generation.
   * @param {number} gen
   */
  async function runWaitLoop(gen) {
    if (!request) return
    while (!disposed && gen === cycleGeneration && currentState && !loopTimed) {
      const revision = currentState.revision
      const timed = createTimedAbort(waitTimeoutMs, setTimer, clearTimer)
      loopTimed = timed
      try {
        const raw = await request('wait', { revision }, {
          signal: timed.controller.signal,
          timeoutMs: waitTimeoutMs
        })
        timed.clear()
        if (loopTimed === timed) loopTimed = null
        if (disposed || gen !== cycleGeneration || !currentState) return
        applyState(normalizeState(raw))
      } catch (error) {
        timed.clear()
        if (loopTimed === timed) loopTimed = null
        if (disposed || gen !== cycleGeneration) return
        if (timed.didTimeout()) {
          handleDisconnect({ code: 'timeout' }, gen)
          return
        }
        handleDisconnect(error, gen)
        return
      }
    }
  }

  /**
   * Perform an initial or reconnecting snapshot, then enter the serialized wait loop.
   * @param {number} gen
   */
  async function runSnapshotAndWait(gen, retry = false) {
    if (disposed || gen !== cycleGeneration) return
    if (!request) {
      const cleared = clearedState('unavailable', '')
      currentState = null
      onArtwork({ revision: '', dataUrl: null, status: 'none' })
      onState(cleared, {
        receivedAt: now(),
        loading: false,
        errorMessage: 'Orca plugin bridge (window.orca.plugin.request) is not present in this frame.',
        reconnecting: false
      })
      return
    }
    abortLoop()
    const timed = createTimedAbort(snapshotTimeoutMs, setTimer, clearTimer)
    loopTimed = timed
    try {
      const raw = await request('snapshot', retry ? { retry: true } : {}, {
        signal: timed.controller.signal,
        timeoutMs: snapshotTimeoutMs
      })
      timed.clear()
      if (loopTimed === timed) loopTimed = null
      if (disposed || gen !== cycleGeneration) return
      const next = normalizeState(raw)
      applyState(next)
      void runWaitLoop(gen)
    } catch (error) {
      timed.clear()
      if (loopTimed === timed) loopTimed = null
      if (disposed || gen !== cycleGeneration) return
      handleDisconnect(timed.didTimeout() ? { code: 'timeout' } : error, gen)
    }
  }

  function start() {
    if (disposed || started) return
    started = true
    const gen = ++cycleGeneration
    onState(clearedState('idle', ''), {
      receivedAt: now(),
      loading: true,
      errorMessage: null,
      reconnecting: false
    })
    void runSnapshotAndWait(gen)
  }

  function retryNow() {
    if (disposed) return
    clearReconnectTimer()
    abortLoop()
    abortSelect()
    abortArtwork()
    currentState = null
    onArtwork({ revision: '', dataUrl: null, status: 'none' })
    backoffAttempt = 0
    const gen = ++cycleGeneration
    onState(clearedState('idle', ''), {
      receivedAt: now(),
      loading: true,
      errorMessage: null,
      reconnecting: false
    })
    void runSnapshotAndWait(gen, true)
  }

  /**
   * Switch to automatic mode (null) or a current opaque source id.
   * Keep the active wait open so the worker keeps the source ids leased.
   * @param {string | null} sourceId
   */
  async function selectSource(sourceId) {
    if (disposed || !request || !currentState) return false
    if (sourceId !== null && !currentState.sources.some(source => source.id === sourceId)) return false
    clearReconnectTimer()
    abortSelect()
    const gen = cycleGeneration
    const intent = ++selectionIntent
    const timed = createTimedAbort(selectTimeoutMs, setTimer, clearTimer)
    selectTimed = timed
    const isCurrent = () => !disposed && gen === cycleGeneration && selectTimed === timed
    try {
      const raw = await request('select', { sourceId, intent }, {
        signal: timed.controller.signal,
        timeoutMs: selectTimeoutMs
      })
      if (!isCurrent() || timed.controller.signal.aborted) return false
      applyState(normalizeState(raw))
      return currentState?.manual === (sourceId !== null) && (sourceId === null || currentState.sourceId === sourceId)
    } catch (error) {
      if (!isCurrent()) return false
      const errCode = error && typeof error === 'object' && 'code' in error ? error.code : undefined
      if (errCode === 'conflict' && !timed.controller.signal.aborted) {
        try {
          const raw = await request('snapshot', { refresh: true }, {
            signal: timed.controller.signal,
            timeoutMs: selectTimeoutMs
          })
          if (isCurrent() && !timed.controller.signal.aborted) applyState(normalizeState(raw))
        } catch (refreshError) {
          if (isCurrent()) handleDisconnect(timed.didTimeout() ? { code: 'timeout' } : refreshError, gen)
        }
        return false
      }
      handleDisconnect(timed.didTimeout() ? { code: 'timeout' } : error, gen)
      return false
    } finally {
      timed.clear()
      if (selectTimed === timed) selectTimed = null
    }
  }

  /**
   * Submit once for a current gesture. State is still delivered through the wait loop.
   * @param {string} selection
   * @param {'play' | 'pause' | 'previous' | 'next' | 'seek'} action
   * @param {number | null} positionMs
   */
  async function control(selection, action, positionMs = null) {
    const controls = currentState?.controls
    if (disposed || !request || !currentState?.sourceId || controls?.selection !== selection) return 'stale'
    if (selectTimed || controlTimed) return 'busy'
    if (!controls[action]) return 'unsupported'
    if (action === 'seek') {
      const seek = controls.seek
      if (!seek || typeof positionMs !== 'number' || !Number.isSafeInteger(positionMs) ||
          positionMs < seek.minMs || positionMs > seek.maxMs) return 'invalid'
    }
    const timeoutMs = 4000
    const timed = createTimedAbort(timeoutMs, setTimer, clearTimer)
    controlTimed = timed
    try {
      const reply = /** @type {{ result?: string } | null | undefined} */ (await request(
        'control',
        { sourceId: currentState.sourceId, selection, action, positionMs },
        { signal: timed.controller.signal, timeoutMs }
      ))
      return timed.controller.signal.aborted ? 'uncertain' : reply?.result
    } catch {
      return 'uncertain'
    } finally {
      timed.clear()
      if (controlTimed === timed) controlTimed = null
    }
  }

  function dispose() {
    if (disposed) return
    disposed = true
    cycleGeneration++
    artworkGeneration++
    clearReconnectTimer()
    abortLoop()
    abortArtwork()
    abortSelect()
    controlTimed?.cancel('cancelled')
    currentState = null
  }

  return {
    start,
    retryNow,
    selectSource,
    control,
    dispose,
    getState: () => currentState,
    isDisposed: () => disposed
  }
}
