// Shelfworn Now Playing for Orca — Panel Entrypoint
// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (c) 2026 Shelfworn Orca Panel contributors. Based on Shelfworn (GPL-3.0-or-later).

import { Euler, Quaternion, Vector3 } from 'three'
import { extractPixels, renderFrontBooklet, renderNeutralSleeve, renderSilverDisc, renderSpineLabel } from './art-fit.js'
import { createFallback2D } from './fallback-2d.js'
import { computeCaseFraming, createSceneController } from './scene-controller.js'
import { createPanelStage, createSkinTexture } from './stage-now-playing.js'
import { clearedState, formatTimeMs, MAX_ARTWORK_DIMENSION, projectPosition } from './state-model.js'
import { createPanelTransport } from './transport.js'

/**
 * Decode a validated PNG/JPEG data URL into an HTMLImageElement and check bounded dimensions.
 * Never attaches the image to the DOM; rejects corrupt or oversized dimensions safely.
 * @param {string} dataUrl
 * @returns {Promise<HTMLImageElement>}
 */
function decodeValidatedImage(dataUrl) {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.decoding = 'async'
    img.onload = () => {
      const w = img.naturalWidth
      const h = img.naturalHeight
      if (!(w >= 1 && h >= 1 && w <= MAX_ARTWORK_DIMENSION && h <= MAX_ARTWORK_DIMENSION)) {
        reject(new Error(`Invalid artwork dimensions ${w}x${h}`))
        return
      }
      resolve(img)
    }
    img.onerror = () => reject(new Error('Failed to decode artwork'))
    img.src = dataUrl
  })
}

/**
 * Detect whether the isolated test harness explicitly requested the 2D fallback mode.
 */
function isForced2DFallback() {
  try {
    const params = new URLSearchParams(window.location.search)
    return params.get('fallback') === '2d'
  } catch {
    return false
  }
}

/**
 * Detect whether the isolated test harness explicitly requested reduced-motion preview.
 */
function isForcedReducedMotion() {
  try {
    const params = new URLSearchParams(window.location.search)
    return params.get('reducedMotion') === '1'
  } catch {
    return false
  }
}

/**
 * Mount the Shelfworn Now Playing sidebar panel inside `rootEl`.
 * @param {HTMLElement} rootEl
 */
export function mountPanel(rootEl) {
  let disposed = false

  // Build clean, static DOM structure using textContent only (no HTML string interpolation)
  rootEl.textContent = ''
  rootEl.className = 'sw-panel'

  const header = document.createElement('header')
  header.className = 'sw-header'

  const statusWrap = document.createElement('div')
  statusWrap.className = 'sw-status'
  statusWrap.setAttribute('role', 'status')
  statusWrap.setAttribute('aria-live', 'polite')

  const statusDot = document.createElement('span')
  statusDot.className = 'sw-status-dot'
  statusDot.dataset.state = 'loading'

  const statusLabel = document.createElement('span')
  statusLabel.className = 'sw-status-text'
  statusLabel.textContent = 'Connecting'

  statusWrap.append(statusDot, statusLabel)

  const sourceWrap = document.createElement('div')
  sourceWrap.className = 'sw-source-wrap'

  const sourceSelect = document.createElement('select')
  sourceSelect.className = 'sw-source-select'
  sourceSelect.id = 'sw-source-select'
  sourceSelect.setAttribute('aria-label', 'Media player source')
  sourceSelect.disabled = true

  const autoOpt = document.createElement('option')
  autoOpt.value = ''
  autoOpt.textContent = 'Auto'
  sourceSelect.append(autoOpt)

  sourceWrap.append(sourceSelect)
  header.append(statusWrap, sourceWrap)

  // Stage container (keyboard-operable button controlling the jewel-case hinge)
  const stageSection = document.createElement('section')
  stageSection.className = 'sw-stage-wrap'
  stageSection.setAttribute('aria-label', 'Now Playing jewel case')

  const stageButton = document.createElement('div')
  stageButton.className = 'sw-stage'
  stageButton.id = 'sw-stage'
  stageButton.tabIndex = 0
  stageButton.setAttribute('role', 'button')
  stageButton.setAttribute('aria-pressed', 'false')
  stageButton.setAttribute('aria-label', 'Jewel case closed. Press Enter or click to open lid and reveal disc.')

  const canvas = document.createElement('canvas')
  canvas.className = 'sw-canvas'
  canvas.setAttribute('aria-hidden', 'true')
  stageButton.append(canvas)

  const hingeBar = document.createElement('div')
  hingeBar.className = 'sw-stage-bar'

  const hingeBtn = document.createElement('button')
  hingeBtn.type = 'button'
  hingeBtn.className = 'sw-hinge-btn'
  hingeBtn.id = 'sw-hinge-btn'
  hingeBtn.textContent = 'Open case'
  hingeBtn.setAttribute('aria-pressed', 'false')

  const artNote = document.createElement('span')
  artNote.className = 'sw-art-note'
  artNote.hidden = true

  hingeBar.append(hingeBtn, artNote)
  stageSection.append(stageButton, hingeBar)

  // Metadata and controls for the selected player.
  const footer = document.createElement('footer')
  footer.className = 'sw-meta'

  const titleEl = document.createElement('h1')
  titleEl.className = 'sw-title'
  titleEl.textContent = ''

  const sublineEl = document.createElement('p')
  sublineEl.className = 'sw-subline'
  sublineEl.textContent = ''

  const noticeEl = document.createElement('p')
  noticeEl.className = 'sw-notice'
  noticeEl.hidden = true

  const retryBtn = document.createElement('button')
  retryBtn.type = 'button'
  retryBtn.className = 'sw-retry-btn'
  retryBtn.textContent = 'Retry'
  retryBtn.hidden = true

  const progressWrap = document.createElement('div')
  progressWrap.className = 'sw-progress'
  progressWrap.hidden = true

  const progressTrack = document.createElement('div')
  progressTrack.className = 'sw-progress-track'
  progressTrack.setAttribute('role', 'progressbar')
  progressTrack.setAttribute('aria-label', 'Track progress')
  progressTrack.setAttribute('aria-valuemin', '0')
  progressTrack.setAttribute('aria-valuemax', '100')
  progressTrack.setAttribute('aria-valuenow', '0')

  const progressFill = document.createElement('div')
  progressFill.className = 'sw-progress-fill'
  progressTrack.append(progressFill)

  const seekInput = document.createElement('input')
  seekInput.className = 'sw-seek'
  seekInput.type = 'range'
  seekInput.step = '1'
  seekInput.hidden = true
  seekInput.setAttribute('aria-label', 'Seek within track')

  const timeRow = document.createElement('div')
  timeRow.className = 'sw-time-row'
  const elapsedEl = document.createElement('span')
  elapsedEl.className = 'sw-time'
  const durationEl = document.createElement('span')
  durationEl.className = 'sw-time'
  timeRow.append(elapsedEl, durationEl)

  const controlRow = document.createElement('div')
  controlRow.className = 'sw-controls'
  controlRow.setAttribute('role', 'group')
  controlRow.setAttribute('aria-label', 'Selected player controls')
  controlRow.hidden = true
  const controlButtons = ['Previous', 'Play', 'Next'].map(label => {
    const button = document.createElement('button')
    button.className = 'sw-hinge-btn'
    button.type = 'button'
    button.textContent = label
    return button
  })
  controlRow.append(...controlButtons)
  const controlNotice = document.createElement('p')
  controlNotice.className = 'sw-control-notice'
  controlNotice.setAttribute('role', 'status')

  progressWrap.append(progressTrack, seekInput, timeRow)
  footer.append(titleEl, sublineEl, noticeEl, retryBtn, controlRow, progressWrap, controlNotice)
  rootEl.append(header, stageSection, footer)

  let commandPending = false
  /** @type {string | null} */
  let seekGesture = null
  /** @type {ReturnType<typeof setTimeout> | null} */
  let seekResetTimer = null
  const playbackListeners = new AbortController()
  const playbackListenerOptions = { signal: playbackListeners.signal }

  // Controller & renderer state
  const controller = createSceneController()
  const motionQuery = typeof window.matchMedia === 'function'
    ? window.matchMedia('(prefers-reduced-motion: reduce)')
    : null

  /** @type {import('./transport.js').PanelState} */
  let state = clearedState('idle', '')
  let stateReceivedAt = Date.now()
  let isLoading = true
  /** @type {string | null} */
  let transportError = null
  let isReconnecting = false
  let stageFocused = false
  let artDecodeToken = 0
  /** @type {string} */
  let lastDiscMetaKey = ''
  /** @type {string} */
  let lastSourcesKey = ''

  /** @type {Awaited<ReturnType<typeof createPanelStage>> | null} */
  let stage3d = null
  /** @type {ReturnType<typeof createFallback2D> | null} */
  let fallback2d = null
  /** @type {{ front: import('three').DataTexture, print: import('three').DataTexture, label: import('three').DataTexture } | null} */
  let skin3d = null

  /** @type {HTMLImageElement | null} */
  let currentCoverImage = null
  let rafId = 0
  let lastFrameMs = 0
  /** @type {ReturnType<typeof setInterval> | null} */
  let progressTimer = null

  const syncReducedMotion = (shouldRender = true) => {
    const reduced = isForcedReducedMotion() || Boolean(motionQuery?.matches)
    controller.setReducedMotion(reduced)
    rootEl.dataset.reducedMotion = reduced ? 'true' : 'false'
    if (shouldRender) requestRender()
  }
  syncReducedMotion(false)

  const handleMotionChange = () => syncReducedMotion(true)
  motionQuery?.addEventListener?.('change', handleMotionChange)

  const posVec = new Vector3()
  const quat = new Quaternion()
  const eulerObj = new Euler()
  const rollQuat = new Quaternion()
  const zAxis = new Vector3(0, 0, 1)

  function disposeSkin3d() {
    if (!skin3d) return
    skin3d.front.dispose()
    skin3d.print.dispose()
    skin3d.label.dispose()
    skin3d = null
  }

  function rebuildFrontTexture() {
    if (stage3d && skin3d) {
      const surface = currentCoverImage
        ? renderFrontBooklet(currentCoverImage, 1024)
        : renderNeutralSleeve(512, state)
      const nextTex = createSkinTexture(extractPixels(surface), stage3d.anisotropy)
      skin3d.front.dispose()
      skin3d.front = nextTex
    }
    if (fallback2d) {
      fallback2d.setCover(currentCoverImage, state)
    }
    requestRender()
  }

  function rebuildDiscAndSpineTextures() {
    const meta = (state.status === 'playing' || state.status === 'paused')
      ? { title: state.title, artist: state.artist }
      : { title: '', artist: '' }
    const metaKey = `${meta.title}\u0000${meta.artist}`
    if (metaKey === lastDiscMetaKey && (skin3d || fallback2d)) return
    lastDiscMetaKey = metaKey

    if (stage3d && skin3d) {
      const discTex = createSkinTexture(extractPixels(renderSilverDisc(meta, 1024)), stage3d.anisotropy)
      const spineTex = createSkinTexture(extractPixels(renderSpineLabel(meta, 96)), stage3d.anisotropy)
      skin3d.print.dispose()
      skin3d.label.dispose()
      skin3d.print = discTex
      skin3d.label = spineTex
    }
    if (fallback2d) {
      fallback2d.setDiscMeta(meta)
    }
    requestRender()
  }

  function activate2DFallback() {
    if (disposed || fallback2d) return
    disposeSkin3d()
    if (stage3d) {
      stage3d.dispose()
      stage3d = null
    }
    canvas.hidden = true
    fallback2d = createFallback2D(stageButton)
    rootEl.dataset.renderer = '2d'
    lastDiscMetaKey = ''
    fallback2d.setCover(currentCoverImage, state)
    rebuildDiscAndSpineTextures()
    requestRender()
  }

  async function initRenderer() {
    if (disposed) return
    if (isForced2DFallback()) {
      activate2DFallback()
      return
    }
    try {
      const created = await createPanelStage(canvas, {
        modelUrl: './assets/case.glb',
        onContextLost: () => {
          if (!disposed) activate2DFallback()
        }
      })
      if (disposed) {
        created.dispose()
        return
      }
      stage3d = created
      rootEl.dataset.renderer = 'webgl2'
      const initialFront = currentCoverImage
        ? renderFrontBooklet(currentCoverImage, 1024)
        : renderNeutralSleeve(512, state)
      const activeMeta = (state.status === 'playing' || state.status === 'paused')
        ? { title: state.title, artist: state.artist }
        : { title: '', artist: '' }
      skin3d = {
        front: createSkinTexture(extractPixels(initialFront), stage3d.anisotropy),
        print: createSkinTexture(extractPixels(renderSilverDisc(activeMeta, 1024)), stage3d.anisotropy),
        label: createSkinTexture(extractPixels(renderSpineLabel(activeMeta, 96)), stage3d.anisotropy)
      }
      lastDiscMetaKey = `${activeMeta.title}\u0000${activeMeta.artist}`
      const rect = stageButton.getBoundingClientRect()
      stage3d.resize(rect.width || 240, rect.height || 240)
      requestRender()
    } catch (err) {
      rootEl.dataset.fallbackReason = err instanceof Error ? err.message : String(err)
      activate2DFallback()
    }
  }

  function updateHingeAccessibility() {
    const snap = controller.snapshot()
    const isOpen = snap.targetOpen
    stageButton.setAttribute('aria-pressed', isOpen ? 'true' : 'false')
    stageButton.setAttribute(
      'aria-label',
      isOpen
        ? 'Jewel case open showing the cover and disc. Press Enter or click to close.'
        : 'Jewel case closed showing cover sleeve. Press Enter or click to open.'
    )
    hingeBtn.setAttribute('aria-pressed', isOpen ? 'true' : 'false')
    hingeBtn.textContent = isOpen ? 'Close case' : 'Open case'
    rootEl.dataset.caseOpen = isOpen ? 'true' : 'false'
  }

  function toggleHinge() {
    controller.toggleOpen()
    updateHingeAccessibility()
    requestRender()
  }

  function updateProgressUI() {
    const proj = projectPosition(state, stateReceivedAt, Date.now())
    if (!proj) {
      progressWrap.hidden = true
      return
    }
    progressWrap.hidden = false
    const seek = state.controls?.seek
    progressTrack.hidden = Boolean(seek)
    seekInput.hidden = !seek
    seekInput.disabled = !seek || commandPending
    if (seek && seekGesture === null) {
      seekInput.min = String(seek.minMs)
      seekInput.max = String(seek.maxMs)
      seekInput.value = String(Math.round(Math.min(seek.maxMs, Math.max(seek.minMs, proj.positionMs))))
      seekInput.setAttribute('aria-valuetext', formatTimeMs(Number(seekInput.value)))
    }
    const pct = Math.round(proj.fraction * 100)
    progressTrack.setAttribute('aria-valuenow', String(pct))
    progressFill.style.width = `${(proj.fraction * 100).toFixed(2)}%`
    elapsedEl.textContent = formatTimeMs(proj.positionMs)
    durationEl.textContent = formatTimeMs(proj.durationMs)
  }

  function syncSourceSelector() {
    const sourcesKey = JSON.stringify({
      sources: state.sources,
      sourceId: state.sourceId,
      manual: state.manual,
      disabled: isLoading || state.status === 'denied' || state.status === 'unavailable' || state.sources.length === 0
    })
    if (sourcesKey === lastSourcesKey) {
      sourceSelect.value = state.manual ? state.sourceId ?? '' : ''
      return
    }
    lastSourcesKey = sourcesKey

    const activeSource = state.sources.find((s) => s.id === state.sourceId)
    sourceSelect.textContent = ''

    const autoOption = document.createElement('option')
    autoOption.value = ''
    autoOption.textContent = activeSource && !state.manual
      ? `Auto · ${activeSource.label}`
      : 'Auto'
    sourceSelect.append(autoOption)

    for (const src of state.sources) {
      const opt = document.createElement('option')
      opt.value = src.id
      opt.textContent = src.label
      sourceSelect.append(opt)
    }

    sourceSelect.value = state.manual && state.sourceId && activeSource ? state.sourceId : ''
    sourceSelect.disabled = isLoading || state.status === 'denied' || state.status === 'unavailable' || state.sources.length === 0
    sourceSelect.title = state.manual && activeSource
      ? `Manual player: ${activeSource.label}`
      : activeSource
        ? `Automatic player: ${activeSource.label}`
        : 'Player selection'
  }

  function updateUI() {
    rootEl.dataset.status = isLoading ? 'loading' : state.status
    statusDot.dataset.state = isLoading ? 'loading' : state.status

    if (isLoading) {
      statusLabel.textContent = 'Connecting'
    } else if (state.status === 'playing') {
      statusLabel.textContent = 'Playing'
    } else if (state.status === 'paused') {
      statusLabel.textContent = 'Paused'
    } else if (state.status === 'idle') {
      statusLabel.textContent = 'No player'
    } else if (state.status === 'denied') {
      statusLabel.textContent = 'Access denied'
    } else {
      statusLabel.textContent = isReconnecting ? 'Reconnecting' : 'Unavailable'
    }

    syncSourceSelector()

    const active = !isLoading && (state.status === 'playing' || state.status === 'paused')
    const controls = active ? state.controls : null
    controlRow.hidden = !controls
    const primary = state.status === 'playing' ? 'pause' : 'play'
    controlButtons[1].textContent = primary === 'pause' ? 'Pause' : 'Play'
    /** @type {Array<'previous' | 'play' | 'pause' | 'next'>} */
    const actions = ['previous', primary, 'next']
    actions.forEach((action, index) => {
      controlButtons[index].setAttribute('aria-disabled', String(commandPending || !controls?.[action]))
    })
    if (active) {
      const title = state.title || 'Untitled track'
      titleEl.textContent = title
      titleEl.title = title
      titleEl.hidden = false

      const subParts = [state.artist, state.album].filter(Boolean)
      const subline = subParts.join(' · ')
      sublineEl.textContent = subline
      sublineEl.title = subline
      sublineEl.hidden = subline.length === 0

      noticeEl.hidden = true
      retryBtn.hidden = true
    } else {
      titleEl.textContent = ''
      titleEl.title = ''
      titleEl.hidden = true

      sublineEl.textContent = ''
      sublineEl.title = ''
      sublineEl.hidden = true

      noticeEl.hidden = false
      if (isLoading) {
        noticeEl.textContent = 'Reading active media session…'
        retryBtn.hidden = true
      } else if (state.status === 'idle') {
        noticeEl.textContent = 'No active media player. Start playback in a player to display it here.'
        retryBtn.hidden = true
      } else if (state.status === 'denied') {
        noticeEl.textContent = 'Media session access is denied. Enable media session access in system or plugin settings to inspect active players.'
        retryBtn.hidden = false
      } else {
        noticeEl.textContent = transportError || 'Now Playing session bridge is unavailable.'
        retryBtn.hidden = false
      }
    }

    updateProgressUI()
    updateHingeAccessibility()
  }

  /** @param {number} nowMs */
  function renderFrame(nowMs) {
    rafId = 0
    if (disposed) return
    const dt = lastFrameMs > 0 ? (nowMs - lastFrameMs) / 1000 : 0.016
    lastFrameMs = nowMs

    const stillMoving = controller.step(dt)
    const snap = controller.snapshot()

    if (stage3d && skin3d && !stage3d.isLost()) {
      const rect = stageButton.getBoundingClientRect()
      const w = Math.max(1, rect.width)
      const h = Math.max(1, rect.height)
      stage3d.resize(w, h)
      const framing = computeCaseFraming({ aspect: w / h, open: snap.open })
      posVec.set(framing.position.x, framing.position.y, framing.position.z)
      eulerObj.set(framing.euler.pitch, framing.euler.yaw, 0, 'XYZ')
      quat.setFromEuler(eulerObj)
      if (framing.euler.roll !== 0) {
        rollQuat.setFromAxisAngle(zAxis, framing.euler.roll)
        quat.multiply(rollQuat)
      }
      const proj = projectPosition(state, stateReceivedAt, Date.now())
      stage3d.draw({
        position: posVec,
        quaternion: quat,
        pivot: framing.pivot,
        open: framing.open,
        spin: snap.spin + framing.euler.roll,
        tall: framing.tall,
        fov: framing.fov,
        focus: stageFocused ? 0.65 : 0,
        skin: skin3d,
        gauge: proj ? { track: proj.fraction, trackShows: snap.open > 0.55 ? 0.65 : 0 } : null
      })
    } else if (fallback2d) {
      fallback2d.render({
        open: snap.open,
        spin: snap.spin,
        reducedMotion: snap.reducedMotion
      })
    }

    if (stillMoving && !disposed) {
      rafId = window.requestAnimationFrame(renderFrame)
    } else {
      lastFrameMs = 0
    }
  }

  function requestRender() {
    if (disposed || rafId !== 0) return
    rafId = window.requestAnimationFrame(renderFrame)
  }

  // Wire pointer and keyboard controls
  const onStageClick = () => toggleHinge()
  const onStageKeyDown = (/** @type {KeyboardEvent} */ e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault()
      toggleHinge()
    }
  }
  const onStageFocus = () => { stageFocused = true; requestRender() }
  const onStageBlur = () => { stageFocused = false; requestRender() }
  const onHingeBtnClick = () => toggleHinge()
  const onRetryClick = () => transport.retryNow()
  const onSourceChange = () => {
    const val = sourceSelect.value
    void transport.selectSource(val === '' ? null : val)
  }
  /** @param {'play' | 'pause' | 'previous' | 'next' | 'seek'} action @param {string | undefined} target @param {number | null} [positionMs] */
  async function submitControl(action, target, positionMs = null) {
    if (disposed || commandPending || !target || state.controls?.selection !== target) return
    commandPending = true
    controlNotice.textContent = ''
    updateUI()
    const result = await transport.control(target, action, positionMs)
    if (disposed) return
    commandPending = false
    if (target === state.controls?.selection && result !== 'accepted') {
      controlNotice.textContent = result === 'uncertain'
        ? 'Player did not confirm the command. Check playback before trying again.'
        : 'Player command unavailable. You can try again.'
    }
    updateUI()
  }

  controlButtons.forEach((button, index) => {
    button.addEventListener('keydown', event => {
      if (event.repeat && (event.key === 'Enter' || event.key === ' ')) event.preventDefault()
    }, playbackListenerOptions)
    button.addEventListener('click', event => {
      if (!event.isTrusted || button.getAttribute('aria-disabled') === 'true') return
      const action = index === 0 ? 'previous' : index === 2 ? 'next' : state.status === 'playing' ? 'pause' : 'play'
      void submitControl(action, state.controls?.selection)
    }, playbackListenerOptions)
  })
  seekInput.addEventListener('pointerdown', event => {
    if (event.isTrusted) seekGesture = state.controls?.selection ?? null
  }, playbackListenerOptions)
  seekInput.addEventListener('keydown', event => {
    const control = state.controls
    const seek = control?.seek
    if (!event.isTrusted || !seek) return
    const step = Math.min(5000, Math.max(1, Math.round((seek.maxMs - seek.minMs) / 20)))
    const offset = Number(seekInput.value)
    const positions = new Map([
      ['Home', seek.minMs], ['End', seek.maxMs],
      ['ArrowLeft', offset - step], ['ArrowDown', offset - step],
      ['ArrowRight', offset + step], ['ArrowUp', offset + step],
      ['PageDown', offset - step * 4], ['PageUp', offset + step * 4]
    ])
    const nextPos = positions.get(event.key)
    if (nextPos === undefined) return
    event.preventDefault()
    if (!event.repeat) {
      const target = Math.min(seek.maxMs, Math.max(seek.minMs, nextPos))
      if (target !== offset) void submitControl('seek', control.selection, target)
    }
  }, playbackListenerOptions)
  seekInput.addEventListener('change', event => {
    if (!event.isTrusted) return
    const target = seekGesture
    seekGesture = null
    if (!target || target !== state.controls?.selection) updateProgressUI()
    else void submitControl('seek', target, Number(seekInput.value))
  }, playbackListenerOptions)
  function resetSeek() {
    if (seekResetTimer !== null) {
      clearTimeout(seekResetTimer)
      seekResetTimer = null
    }
    seekGesture = null
    updateProgressUI()
  }
  seekInput.addEventListener('blur', resetSeek, playbackListenerOptions)
  seekInput.addEventListener('pointercancel', resetSeek, playbackListenerOptions)
  seekInput.addEventListener('lostpointercapture', () => {
    if (seekResetTimer !== null) clearTimeout(seekResetTimer)
    seekResetTimer = setTimeout(resetSeek, 0)
  }, playbackListenerOptions)

  stageButton.addEventListener('click', onStageClick)
  stageButton.addEventListener('keydown', onStageKeyDown)
  stageButton.addEventListener('focus', onStageFocus)
  stageButton.addEventListener('blur', onStageBlur)
  hingeBtn.addEventListener('click', onHingeBtnClick)
  retryBtn.addEventListener('click', onRetryClick)
  sourceSelect.addEventListener('change', onSourceChange)

  const resizeObserver = typeof ResizeObserver === 'function'
    ? new ResizeObserver(() => requestRender())
    : null
  resizeObserver?.observe(stageButton)

  // Connect to window.orca.plugin.request per INTERFACE.md
  const pluginBridge = /** @type {any} */ (window).orca?.plugin
  const requestFn = pluginBridge && typeof pluginBridge.request === 'function'
    ? pluginBridge.request.bind(pluginBridge)
    : null

  const transport = createPanelTransport({
    request: requestFn,
    onState(nextState, meta) {
      if (disposed) return
      const artworkChanged = state.artRevision !== nextState.artRevision
      if (state.controls?.selection !== nextState.controls?.selection) controlNotice.textContent = ''
      const sleeveTextChanged = state.title !== nextState.title || state.artist !== nextState.artist
      if (artworkChanged) currentCoverImage = null
      state = nextState
      stateReceivedAt = meta.receivedAt
      isLoading = meta.loading
      transportError = meta.errorMessage
      isReconnecting = meta.reconnecting
      controller.setPlaybackStatus(meta.loading ? 'idle' : nextState.status)
      updateUI()
      if (artworkChanged || (!currentCoverImage && sleeveTextChanged)) rebuildFrontTexture()
      rebuildDiscAndSpineTextures()
      requestRender()
    },
    onArtwork(art) {
      if (disposed) return
      const token = ++artDecodeToken
      if (art.status === 'loading') {
        artNote.textContent = 'Loading art…'
        artNote.hidden = false
        return
      }
      if (!art.dataUrl) {
        currentCoverImage = null
        artNote.hidden = true
        artNote.textContent = ''
        rebuildFrontTexture()
        return
      }
      void decodeValidatedImage(art.dataUrl)
        .then((img) => {
          if (disposed || token !== artDecodeToken || state.artRevision !== art.revision) return
          currentCoverImage = img
          artNote.hidden = true
          artNote.textContent = ''
          rebuildFrontTexture()
        })
        .catch(() => {
          if (disposed || token !== artDecodeToken) return
          currentCoverImage = null
          artNote.hidden = true
          artNote.textContent = ''
          rebuildFrontTexture()
        })
    }
  })

  progressTimer = setInterval(() => {
    if (!disposed && state.status === 'playing') {
      updateProgressUI()
    }
  }, 500)

  function dispose() {
    if (disposed) return
    disposed = true
    artDecodeToken++
    if (rafId !== 0) {
      window.cancelAnimationFrame(rafId)
      rafId = 0
    }
    if (progressTimer !== null) {
      clearInterval(progressTimer)
      progressTimer = null
    }
    motionQuery?.removeEventListener?.('change', handleMotionChange)
    resizeObserver?.disconnect()
    stageButton.removeEventListener('click', onStageClick)
    stageButton.removeEventListener('keydown', onStageKeyDown)
    stageButton.removeEventListener('focus', onStageFocus)
    stageButton.removeEventListener('blur', onStageBlur)
    hingeBtn.removeEventListener('click', onHingeBtnClick)
    retryBtn.removeEventListener('click', onRetryClick)
    sourceSelect.removeEventListener('change', onSourceChange)
    playbackListeners.abort()
    if (seekResetTimer !== null) {
      clearTimeout(seekResetTimer)
      seekResetTimer = null
    }
    window.removeEventListener('pagehide', dispose)
    window.removeEventListener('beforeunload', dispose)
    transport.dispose()
    disposeSkin3d()
    stage3d?.dispose()
    stage3d = null
    fallback2d?.dispose()
    fallback2d = null
    currentCoverImage = null
  }

  window.addEventListener('pagehide', dispose)
  window.addEventListener('beforeunload', dispose)

  updateUI()
  void initRenderer()
  transport.start()

  return {
    dispose,
    toggleHinge,
    getSnapshot: () => ({
      state,
      scene: controller.snapshot(),
      renderer: rootEl.dataset.renderer || 'initializing'
    })
  }
}

// Auto-mount when loaded by panel/now-playing.html
if (typeof document !== 'undefined') {
  const boot = () => {
    const app = document.getElementById('app')
    if (app) {
      const handle = mountPanel(app)
      ;(/** @type {any} */ (window)).__shelfwornPanel = handle
    }
  }
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot, { once: true })
  } else {
    boot()
  }
}
