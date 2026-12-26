// SPDX-License-Identifier: GPL-3.0-or-later
// Panel-side automated tests for Shelfworn Local: multi-case 3D shelf, double.glb
// swinging two-disc tray, single-click lid play & disc play/resume, ring-bead seek,
// Translucent/Classic skin toggle, Sort toggle, Volume/Mute & keyboard shortcuts,
// native Browse folder picker, B1/B2 regressions, and GPU texture disposal.

import assert from 'node:assert/strict'
import test from 'node:test'
import { createLocalBridge } from '../../panel/src/local/bridge.js'
import { createLocalFlow } from '../../panel/src/local/flow.js'
import { mountLocalPanel } from '../../panel/src/local/main.js'

const ALBUM_A = { id: 'lAAAAAAAAAAAA', title: 'Glass Harbor', artist: 'Aurelia Quartet', year: 2021, tracks: 2, discs: 1, hasCover: true }
const ALBUM_B = { id: 'lBBBBBBBBBBBB', title: 'Twin Horizons', artist: 'Kestrel Ensemble', year: 2023, tracks: 5, discs: 2, discTracks: [2, 3], hasCover: true }
const ALBUM_C = { id: 'lCCCCCCCCCCCC', title: 'Bare Sleeve', artist: 'Solstice Trio', year: 2024, tracks: 2, discs: 1, hasCover: false }

const TRACKS_BY_ALBUM = {
  [ALBUM_A.id]: [
    { id: 'tAAAAAAAAAA01', title: 'Morning Tide', seconds: 60, codec: 'WAV', disc: 1, number: 1, trouble: null },
    { id: 'tAAAAAAAAAA02', title: 'Lantern Drift', seconds: 50, codec: 'WAV', disc: 1, number: 2, trouble: null }
  ],
  [ALBUM_B.id]: [
    { id: 'tBBBBBBBBBB01', title: 'First Crossing', seconds: 45, codec: 'WAV', disc: 1, number: 1, trouble: null },
    { id: 'tBBBBBBBBBB02', title: 'Ridge Signal', seconds: 40, codec: 'WAV', disc: 1, number: 2, trouble: null },
    { id: 'tBBBBBBBBBB03', title: 'Return Echo', seconds: 55, codec: 'WAV', disc: 2, number: 1, trouble: null },
    { id: 'tBBBBBBBBBB04', title: 'Night Beacon', seconds: 50, codec: 'WAV', disc: 2, number: 2, trouble: null },
    { id: 'tBBBBBBBBBB05', title: 'Harbour Bell', seconds: 48, codec: 'WAV', disc: 2, number: 3, trouble: null }
  ],
  [ALBUM_C.id]: [
    { id: 'tCCCCCCCCCC01', title: 'Dry Wood', seconds: 35, codec: 'WAV', disc: 1, number: 1, trouble: null },
    { id: 'tCCCCCCCCCC02', title: 'Paper Spine', seconds: 30, codec: 'WAV', disc: 1, number: 2, trouble: null }
  ]
}

/** @param {Record<string, any>} [initialState] */
function makeMultiAlbumBridgeRequest(initialState = {}) {
  /** @type {{ mode: string, status: string, folderPath: string | null, folderLabel: string | null, albums: any[], error: string | null, pickResult: string | null }} */
  const state = {
    mode: initialState.mode ?? 'folder',
    status: initialState.status ?? 'ready',
    folderPath: initialState.folderPath ?? 'C:\\Music\\Synthetic',
    folderLabel: initialState.folderLabel ?? 'Synthetic',
    albums: initialState.albums ?? [ALBUM_C, ALBUM_A, ALBUM_B],
    error: initialState.error ?? null,
    pickResult: initialState.pickResult ?? null
  }
  /** @type {Array<{ name: string, input: any }>} */
  const calls = []
  /** @param {string} name @param {any} input @returns {Promise<any>} */
  const request = async (name, input) => {
    calls.push({ name, input })
    if (name === 'local.config') {
      return {
        mode: state.mode,
        status: state.status,
        folderPath: state.mode === 'folder' ? state.folderPath : null,
        folderLabel: state.folderLabel,
        albumCount: state.albums.length,
        truncated: false,
        error: state.error
      }
    }
    if (name === 'local.library') {
      return { configured: state.status === 'ready' || state.status === 'empty', albums: state.albums }
    }
    if (name === 'local.tracks') {
      return { albumId: input.albumId, tracks: TRACKS_BY_ALBUM[input.albumId] ?? [] }
    }
    if (name === 'local.cover') {
      const album = state.albums.find((a) => a.id === input.albumId)
      if (!album?.hasCover) return { albumId: input.albumId, dataUrl: null, mime: null, bytes: 0 }
      return { albumId: input.albumId, dataUrl: 'data:image/png;base64,iVBORw0KGgo=', mime: 'image/png', bytes: 8 }
    }
    if (name === 'local.setFolder') {
      if (input.path === 'C:\\Empty') {
        state.mode = 'folder'
        state.status = 'empty'
        state.folderPath = 'C:\\Empty'
        state.folderLabel = 'Empty'
        state.albums = []
        state.error = 'folder_empty'
      } else {
        state.mode = 'folder'
        state.status = 'ready'
        state.folderPath = input.path
        state.folderLabel = 'Custom'
        state.albums = [ALBUM_A, ALBUM_B, ALBUM_C]
        state.error = null
      }
      return request('local.config', {})
    }
    if (name === 'local.pickFolder') {
      if (!state.pickResult) return { cancelled: true, config: await request('local.config', {}) }
      state.mode = 'folder'
      state.status = 'ready'
      state.folderPath = state.pickResult
      state.folderLabel = 'Picked'
      state.albums = [ALBUM_A, ALBUM_B]
      state.error = null
      return { cancelled: false, config: await request('local.config', {}) }
    }
    if (name === 'local.resetFolder') {
      state.mode = 'sample'
      state.status = 'ready'
      state.folderPath = null
      state.folderLabel = 'Bundled sample'
      state.albums = [ALBUM_A]
      state.error = null
      return request('local.config', {})
    }
    throw Object.assign(new Error('unknown_method'), { code: 'unknown_method' })
  }
  return { state, calls, request }
}

/** @param {string} tagName @param {{ width: number, height: number }} stageRect @returns {any} */
function makeMockElement(tagName, stageRect) {
  /** @type {Map<string, Function[]>} */
  const listeners = new Map()
  /** @type {Map<string, string>} */
  const attrs = new Map()
  /** @type {any[]} */
  const children = []
  return {
    tagName: tagName.toUpperCase(),
    id: '',
    className: '',
    textContent: '',
    title: '',
    type: '',
    value: '',
    min: '',
    max: '',
    step: '',
    placeholder: '',
    tabIndex: -1,
    hidden: false,
    disabled: false,
    width: 0,
    height: 0,
    dataset: /** @type {Record<string, string>} */ ({}),
    style: {},
    classList: { add() {}, remove() {} },
    children,
    append(/** @type {any[]} */ ...nodes) { children.push(...nodes) },
    setAttribute(/** @type {string} */ k, /** @type {unknown} */ v) { attrs.set(k, String(v)) },
    getAttribute(/** @type {string} */ k) { return attrs.get(k) ?? null },
    addEventListener(/** @type {string} */ type, /** @type {Function} */ fn, /** @type {unknown} */ capture) {
      const key = `${type}:${Boolean(capture)}`
      let list = listeners.get(key)
      if (!list) {
        list = []
        listeners.set(key, list)
      }
      list.push(fn)
    },
    removeEventListener(/** @type {string} */ type, /** @type {Function} */ fn, /** @type {unknown} */ capture) {
      const key = `${type}:${Boolean(capture)}`
      const list = listeners.get(key)
      if (!list) return
      const idx = list.indexOf(fn)
      if (idx >= 0) list.splice(idx, 1)
    },
    dispatchEvent(/** @type {any} */ event) {
      for (const capture of [true, false]) {
        const key = `${event.type}:${capture}`
        for (const fn of [...(listeners.get(key) ?? [])]) fn.call(this, event)
      }
      return true
    },
    getBoundingClientRect() {
      return { left: 0, top: 0, width: stageRect.width, height: stageRect.height }
    },
    getContext() { return null },
    setPointerCapture() {}
  }
}

/** @param {any} node @param {string} id @returns {any} */
function findById(node, id) {
  if (node?.id === id) return node
  for (const child of node?.children ?? []) {
    const found = findById(child, id)
    if (found) return found
  }
  return null
}

/** @param {any} t @param {any} request @param {{ width: number, height: number }} [stageRect] */
function installDom(t, request, stageRect = { width: 360, height: 640 }) {
  const g = /** @type {any} */ (globalThis)
  /** @type {Record<string, any>} */
  const prev = {
    window: g.window,
    document: g.document,
    ResizeObserver: g.ResizeObserver
  }
  /** @type {Map<number, (t: number) => void>} */
  const rafQueue = new Map()
  let nextRafId = 1
  g.window = {
    location: { search: '' },
    devicePixelRatio: 1,
    orca: { plugin: { request } },
    matchMedia: () => ({ matches: true, addEventListener() {}, removeEventListener() {} }),
    requestAnimationFrame(/** @type {(t: number) => void} */ cb) {
      const id = nextRafId++
      rafQueue.set(id, cb)
      return id
    },
    cancelAnimationFrame(/** @type {number} */ id) { rafQueue.delete(id) },
    addEventListener() {},
    removeEventListener() {}
  }
  g.document = {
    hidden: false,
    readyState: 'complete',
    createElement(/** @type {string} */ tag) { return makeMockElement(tag, stageRect) },
    addEventListener() {},
    removeEventListener() {}
  }
  g.ResizeObserver = class {
    observe() {}
    disconnect() {}
  }
  t.after(() => {
    for (const [k, v] of Object.entries(prev)) {
      if (v === undefined) delete g[k]
      else g[k] = v
    }
  })
  const flush = () => {
    let steps = 0
    while (rafQueue.size > 0 && steps < 20) {
      const entries = [...rafQueue.entries()]
      rafQueue.clear()
      for (const [, cb] of entries) { cb(100 + steps * 20); steps++ }
    }
  }
  return { stageRect, flush }
}

test('flow: multi-album switching, multi-disc selection, sort order and folder set/pick/reset', async () => {
  const { state, request } = makeMultiAlbumBridgeRequest()
  const bridge = createLocalBridge(request)
  /** @type {any[][]} */
  const playerCalls = []
  const player = {
    play: async (/** @type {any[]} */ ...args) => playerCalls.push(['play', ...args]),
    pause: async () => playerCalls.push(['pause']),
    resume: async () => playerCalls.push(['resume']),
    skip: async (/** @type {number} */ by) => playerCalls.push(['skip', by]),
    stop: async () => playerCalls.push(['stop'])
  }

  const flow = createLocalFlow({ bridge, player })
  const ready = await flow.browse()
  assert.deepEqual(ready.albums.map((a) => a.artist), ['Aurelia Quartet', 'Kestrel Ensemble', 'Solstice Trio'])

  // Sort by album title keeps focused album selected
  flow.setOrder('album')
  assert.deepEqual(flow.snapshot().albums.map((a) => a.title), ['Bare Sleeve', 'Glass Harbor', 'Twin Horizons'])
  assert.equal(flow.snapshot().album.id, ALBUM_A.id)
  flow.setOrder('artist')

  // Switching albums stops stale playback and loads multi-disc metadata
  flow.openCase()
  await flow.playSelected()
  flow.onPlayerChanged({ playing: true, albumId: ALBUM_A.id, trackId: TRACKS_BY_ALBUM[ALBUM_A.id][0].id })
  const switched = await flow.selectAlbum(ALBUM_B.id, { open: true })
  assert.ok(switched)
  assert.equal(playerCalls.at(-1)?.[0], 'stop')
  assert.equal(switched.discs.length, 2)
  assert.equal(flow.selectDisc(1), 1)
  assert.equal(flow.snapshot().selectedIndex, 2)

  // pickFolder cancel leaves state untouched; pickFolder with path updates library
  const cancelled = await flow.pickFolder()
  assert.equal(cancelled.cancelled, true)
  assert.equal(flow.snapshot().albums.length, 3)

  state.pickResult = 'C:\\Music\\Picked'
  const picked = await flow.pickFolder()
  assert.equal(picked.cancelled, false)
  assert.equal(picked.snapshot.albums.length, 2)
})

test('mountLocalPanel: multi-case 3D shelf, double.glb leaf swing, single-click play & disc click, ring seek, skin/sort/volume & zero leaks', async (t) => {
  const hadMediaSession = Object.getOwnPropertyDescriptor(navigator, 'mediaSession')
  let mediaSessionTouches = 0
  Object.defineProperty(navigator, 'mediaSession', {
    configurable: true,
    get() { mediaSessionTouches++; return {} }
  })
  t.after(() => {
    if (hadMediaSession) Object.defineProperty(navigator, 'mediaSession', hadMediaSession)
    else delete (/** @type {any} */ (navigator)).mediaSession
  })

  const { state, request } = makeMultiAlbumBridgeRequest()
  const { stageRect, flush } = installDom(t, request)

  /** @type {Array<{ kind: string, disposed: boolean, dispose: () => void }>} */
  const createdTextures = []
  /** @type {any[]} */
  const textureCalls = []
  /** @type {any[]} */
  const drawnFrames = []
  /** @type {any[][]} */
  const playerActions = []
  const mockPos = { at: 15, of: 60 }
  /** @type {{ x: number, y: number } | null} */
  let mockOnListPoint = null
  let mockDiscUnder = -1
  /** @type {{ turn: number, radius: number, near: boolean } | null} */
  let mockRoundDisc = null

  /** @param {string} kind @returns {any} */
  const makeTrackedTexture = (kind) => {
    const tex = { kind, disposed: false, dispose() { this.disposed = true } }
    createdTextures.push(tex)
    return tex
  }

  const rootEl = makeMockElement('main', stageRect)
  const handle = await mountLocalPanel(rootEl, /** @type {any} */ ({
    createLocalStage: async () => ({
      anisotropy: 4,
      modest: false,
      isLost: () => false,
      resize: () => true,
      draw(/** @type {any[]} */ cases, /** @type {any} */ view) { drawnFrames.push({ cases: [...cases], view }) },
      pick: () => -1,
      discUnder: () => mockDiscUnder,
      roundDisc: () => mockRoundDisc,
      onList: () => mockOnListPoint,
      dispose() {}
    }),
    createLocalPlayer: () => ({
      player: {
        play: (/** @type {string} */ a, /** @type {string} */ tr) => playerActions.push(['play', a, tr]),
        pause: () => playerActions.push(['pause']),
        resume: () => playerActions.push(['resume']),
        skip: (/** @type {number} */ by) => playerActions.push(['skip', by]),
        stop: () => playerActions.push(['stop']),
        volume: (/** @type {number} */ v) => playerActions.push(['volume', v]),
        seek: (/** @type {number} */ at) => playerActions.push(['seek', at]),
        grab: () => false,
        turn() {},
        release() {},
        position: () => mockPos
      },
      async dispose() {}
    }),
    decodeCover: async (/** @type {string} */ dataUrl) => ({ kind: 'decoded-image', src: dataUrl, width: 256, height: 256 }),
    renderLocalTextures: (/** @type {any} */ album, /** @type {any} */ image, /** @type {any} */ opts) => {
      textureCalls.push({ albumId: album.id, hasImage: Boolean(image), skin: opts?.skin, isDouble: album.discs === 2 })
      const pixel = { data: new Uint8ClampedArray(4), width: 1, height: 1 }
      return {
        print: pixel,
        label: pixel,
        ...(album.discs === 2 ? { print2: pixel } : {}),
        ...(opts?.skin === 'classic' ? { front: pixel } : {}),
        native: 256
      }
    },
    renderLocalList: (/** @type {any} */ _album, /** @type {string[]} */ titles) => ({
      vivid: [255, 180, 200],
      lengths: titles.map(() => 8),
      list: { width: 1, height: 1, getContext: () => ({ getImageData: () => ({ data: new Uint8ClampedArray(4), width: 1, height: 1 }) }) }
    }),
    createSkinTexture: () => makeTrackedTexture('skin'),
    createMaskTexture: () => makeTrackedTexture('mask')
  }))

  const liveCount = () => createdTextures.filter((tex) => !tex.disposed).length

  // Wait for bounded warmup so neighbor cases also have skins ready.
  await new Promise((r) => setTimeout(r, 25))
  flush()

  // Multi-case 3D shelf draws neighbor cases (not just 1 lone case).
  const shelfFrame = drawnFrames.at(-1)
  assert.ok(shelfFrame.cases.length >= 2, `multi-case 3D shelf drew ${shelfFrame.cases.length} cases`)

  // Human view labels from WORDS.en (Cascade, Wave, Shelf, Arc, Crate, Floor)
  const stageEl = findById(rootEl, 'local-stage')
  const openBtn = findById(rootEl, 'local-open')
  const playBtn = findById(rootEl, 'local-play')
  const skinBtn = findById(rootEl, 'local-skin')
  const sortBtn = findById(rootEl, 'local-sort')
  const muteBtn = findById(rootEl, 'local-mute')
  assert.equal(skinBtn.textContent, 'Translucent')
  assert.equal(sortBtn.textContent, 'Artist')
  assert.equal(openBtn.getAttribute('aria-label'), 'Open case')
  assert.equal(playBtn.getAttribute('aria-label'), 'Play')
  assert.equal(playBtn.dataset.icon, 'play')
  assert.equal(muteBtn.getAttribute('aria-label'), 'Mute')
  assert.equal(muteBtn.dataset.icon, 'volume')

  // Toggle skin Translucent -> Classic: disposes old skins and rebuilds with front booklet.
  assert.ok(handle.switchAlbum)
  skinBtn.dispatchEvent(new Event('click'))
  await new Promise((r) => setImmediate(r))
  flush()
  assert.equal(handle.getSnapshot().skin, 'classic')
  assert.equal(skinBtn.textContent, 'Classic')
  assert.equal(textureCalls.at(-1).skin, 'classic')

  // Switch to 2-disc album B and open case -> double.glb with leaf = 0 on CD 1, leaf = 1 on CD 2.
  await handle.switchAlbum(ALBUM_B.id, { open: true })
  flush()
  assert.equal(drawnFrames.at(-1).cases[0].double, true)
  assert.equal(drawnFrames.at(-1).cases[0].leaf, 0)
  handle.flow.selectDisc(1)
  flush()
  assert.equal(drawnFrames.at(-1).cases[0].leaf, 1, 'CD 2 swings double.glb tray leaf to 1')

  // Single-click lid track -> plays immediately (no double-click required).
  const row0 = handle.flow.snapshot().layout.rows[0]
  mockOnListPoint = { x: row0.x + 1, y: row0.y + row0.height / 2 }
  stageEl.dispatchEvent(Object.assign(new Event('pointerdown'), { isPrimary: true, button: 0, pointerId: 1, clientX: 50, clientY: 50 }))
  stageEl.dispatchEvent(Object.assign(new Event('pointerup'), { isPrimary: true, button: 0, pointerId: 1, clientX: 50, clientY: 50, pointerType: 'mouse' }))
  await new Promise((r) => setImmediate(r))
  assert.deepEqual(playerActions.at(-1), ['play', ALBUM_B.id, TRACKS_BY_ALBUM[ALBUM_B.id][0].id])

  // Single-click disc face when open & stopped -> plays that disc.
  mockOnListPoint = null
  mockDiscUnder = 1
  stageEl.dispatchEvent(Object.assign(new Event('pointerdown'), { isPrimary: true, button: 0, pointerId: 2, clientX: 200, clientY: 200 }))
  stageEl.dispatchEvent(Object.assign(new Event('pointerup'), { isPrimary: true, button: 0, pointerId: 2, clientX: 200, clientY: 200, pointerType: 'mouse' }))
  await new Promise((r) => setImmediate(r))
  assert.deepEqual(playerActions.at(-1), ['play', ALBUM_B.id, TRACKS_BY_ALBUM[ALBUM_B.id][2].id])

  // Ring-bead drag-to-seek calls player.seek(turn * duration).
  handle.flow.onPlayerChanged({ playing: true, albumId: ALBUM_B.id, trackId: TRACKS_BY_ALBUM[ALBUM_B.id][2].id })
  mockRoundDisc = { turn: 0.5, radius: 1.01, near: true }
  stageEl.dispatchEvent(Object.assign(new Event('pointerdown'), { isPrimary: true, button: 0, pointerId: 3, clientX: 240, clientY: 200, pointerType: 'mouse' }))
  mockRoundDisc = { turn: 0.75, radius: 1.01, near: true }
  stageEl.dispatchEvent(Object.assign(new Event('pointermove'), { isPrimary: true, button: 0, pointerId: 3, clientX: 260, clientY: 220, pointerType: 'mouse' }))
  stageEl.dispatchEvent(Object.assign(new Event('pointerup'), { isPrimary: true, button: 0, pointerId: 3, clientX: 260, clientY: 220, pointerType: 'mouse' }))
  await new Promise((r) => setImmediate(r))
  assert.deepEqual(playerActions.at(-1), ['seek', 45])
  mockRoundDisc = null

  // Keyboard shortcuts: Left/Right seek ±5s when open, M toggles mute, S cycles sort, Esc closes, 2 switches view.
  stageEl.dispatchEvent(Object.assign(new Event('keydown'), { key: 'ArrowRight', preventDefault() {} }))
  await new Promise((r) => setImmediate(r))
  assert.deepEqual(playerActions.at(-1), ['seek', 20])

  stageEl.dispatchEvent(Object.assign(new Event('keydown'), { key: 'm', preventDefault() {} }))
  assert.equal(handle.getSnapshot().muted, true)
  assert.equal(muteBtn.getAttribute('aria-pressed'), 'true')
  assert.equal(muteBtn.getAttribute('aria-label'), 'Sound on')
  assert.equal(muteBtn.dataset.icon, 'muted')
  assert.deepEqual(playerActions.at(-1), ['volume', 0])

  stageEl.dispatchEvent(Object.assign(new Event('keydown'), { key: 's', preventDefault() {} }))
  assert.equal(handle.getSnapshot().order, 'album')

  stageEl.dispatchEvent(Object.assign(new Event('keydown'), { key: 'Escape', preventDefault() {} }))
  assert.equal(handle.getSnapshot().opened, false)

  stageEl.dispatchEvent(Object.assign(new Event('keydown'), { key: '2', preventDefault() {} }))
  assert.equal(handle.getSnapshot().view, 'wave')

  // Native Browse folder picker via handle.pickFolder()
  state.pickResult = 'C:\\Music\\Picked'
  await handle.pickFolder()
  flush()
  assert.equal(handle.getSnapshot().albums.length, 2)

  // Switch to empty folder -> 0 live GPU textures
  await handle.applyFolder('C:\\Empty')
  flush()
  assert.equal(liveCount(), 0, 'empty folder holds zero GPU textures')
  assert.equal(openBtn.disabled, true)

  // Dispose panel -> zero GPU textures, zero mediaSession touches
  await handle.dispose()
  assert.equal(liveCount(), 0)
  assert.equal(mediaSessionTouches, 0)
})

test('B1 regression: failed applyFolder, pickFolder and resetFolder keep live GPU textures, coverCache and playback intact', async (t) => {
  const { request: baseRequest } = makeMultiAlbumBridgeRequest()
  /** @type {Map<string, number>} */
  const coverCounts = new Map()
  let failReset = false
  /** @param {string} name @param {any} input */
  const request = async (name, input) => {
    if (name === 'local.cover') coverCounts.set(input.albumId, (coverCounts.get(input.albumId) ?? 0) + 1)
    if (name === 'local.setFolder' && input.path === 'C:\\Typo\\Missing') {
      throw Object.assign(new Error('folder_missing'), { code: 'invalid_params' })
    }
    if (name === 'local.pickFolder') {
      throw Object.assign(new Error('picker_unsupported'), { code: 'unavailable' })
    }
    if (name === 'local.resetFolder' && failReset) {
      throw Object.assign(new Error('storage_unavailable'), { code: 'unavailable' })
    }
    return baseRequest(name, input)
  }

  const { stageRect, flush } = installDom(t, request)
  /** @type {Array<{ kind: string, disposed: boolean, dispose: () => void }>} */
  const createdTextures = []
  /** @type {any[]} */
  const drawn = []
  let stopCalls = 0
  /** @param {string} kind @returns {any} */
  const makeTrackedTexture = (kind) => {
    const tex = { kind, disposed: false, dispose() { this.disposed = true } }
    createdTextures.push(tex)
    return tex
  }

  const rootEl = makeMockElement('main', stageRect)
  const handle = await mountLocalPanel(rootEl, /** @type {any} */ ({
    createLocalStage: async () => ({
      anisotropy: 4,
      modest: false,
      isLost: () => false,
      resize: () => true,
      draw(/** @type {any[]} */ cases, /** @type {any} */ view) { drawn.push({ cases, view }) },
      pick: () => -1,
      discUnder: () => -1,
      roundDisc: () => null,
      onList: () => null,
      dispose() {}
    }),
    createLocalPlayer: () => ({
      player: {
        play() {}, pause() {}, resume() {}, skip() {}, volume() {},
        stop() { stopCalls++ },
        grab: () => false, turn() {}, release() {}, position: () => null, seek() {}
      },
      async dispose() {}
    }),
    decodeCover: async (/** @type {string} */ dataUrl) => ({ kind: 'decoded-image', src: dataUrl, width: 256, height: 256 }),
    renderLocalTextures: () => ({
      print: { data: new Uint8ClampedArray(4), width: 1, height: 1 },
      label: { data: new Uint8ClampedArray(4), width: 1, height: 1 },
      native: 256
    }),
    renderLocalList: (/** @type {any} */ _album, /** @type {string[]} */ titles) => ({
      vivid: [255, 180, 200],
      lengths: titles.map(() => 8),
      list: { width: 1, height: 1, getContext: () => ({ getImageData: () => ({ data: new Uint8ClampedArray(4), width: 1, height: 1 }) }) }
    }),
    createSkinTexture: () => makeTrackedTexture('skin'),
    createMaskTexture: () => makeTrackedTexture('mask')
  }))
  assert.ok(handle.flow)

  const liveCount = () => createdTextures.filter((tex) => !tex.disposed).length
  const disposedCount = () => createdTextures.filter((tex) => tex.disposed).length
  await new Promise((r) => setTimeout(r, 20))
  flush()
  await new Promise((r) => setTimeout(r, 10))
  flush()
  const initialLive = liveCount()
  assert.ok(initialLive >= 2)
  assert.equal(disposedCount(), 0)
  const albumACoversBefore = coverCounts.get(ALBUM_A.id)

  handle.flow.onPlayerChanged({ playing: true, albumId: ALBUM_A.id, trackId: TRACKS_BY_ALBUM[ALBUM_A.id][0].id })
  const drawsBefore = drawn.length

  await handle.applyFolder('C:\\Typo\\Missing')
  flush()
  assert.equal(handle.getSnapshot().notice, 'That folder does not exist.')
  assert.equal(disposedCount(), 0, 'failed applyFolder must NOT dispose any live GPU textures')
  assert.equal(liveCount(), initialLive, 'failed applyFolder preserves all live GPU textures')
  assert.equal(stopCalls, 0)
  assert.ok(drawn.length > drawsBefore)

  await handle.pickFolder()
  flush()
  assert.match(handle.getSnapshot().notice, /Windows/i)
  assert.equal(disposedCount(), 0, 'failed pickFolder must NOT dispose any live GPU textures')
  assert.equal(liveCount(), initialLive, 'failed pickFolder preserves all live GPU textures')
  assert.equal(stopCalls, 0)
  assert.equal(coverCounts.get(ALBUM_A.id), albumACoversBefore)

  failReset = true
  await handle.resetFolder()
  flush()
  assert.match(handle.getSnapshot().notice, /Could not reset library/)
  assert.equal(disposedCount(), 0, 'failed resetFolder must NOT dispose any live GPU textures')
  assert.equal(liveCount(), initialLive)
  assert.equal(stopCalls, 0)

  await handle.dispose()
  assert.equal(liveCount(), 0)
})

test('B2 regression: warmShelfCovers bounds concurrency <= 2 across >16 albums and retries transient rate_limited errors', async (t) => {
  const albums = Array.from({ length: 18 }, (_, i) => {
    const num = String(i + 1).padStart(2, '0')
    return { id: `lAlbumTest0${num}`, title: `Album ${num}`, artist: `Artist ${num}`, year: 2020 + (i % 5), tracks: 1, discs: 1, hasCover: true }
  })
  const transientAlbum = albums[10]
  const noCoverAlbum = albums[11]
  const lateAlbum = albums[17]

  let inFlightCover = 0
  let maxConcurrentCover = 0
  /** @type {Map<string, number>} */
  const coverAttempts = new Map()
  /** @param {string} name @param {any} input */
  const request = async (name, input) => {
    if (name === 'local.config') {
      return { mode: 'folder', status: 'ready', folderPath: 'C:\\Music\\Large', folderLabel: 'Large', albumCount: albums.length, truncated: false, error: null }
    }
    if (name === 'local.library') return { configured: true, albums }
    if (name === 'local.tracks') {
      const idx = albums.findIndex((a) => a.id === input.albumId)
      const num = String(idx + 1).padStart(2, '0')
      return { albumId: input.albumId, tracks: [{ id: `tTrackTest0${num}`, title: `Track ${num}`, seconds: 1.0, codec: 'FLAC', disc: 1, number: 1, trouble: null }] }
    }
    if (name === 'local.cover') {
      inFlightCover++
      if (inFlightCover > maxConcurrentCover) maxConcurrentCover = inFlightCover
      const attempt = (coverAttempts.get(input.albumId) ?? 0) + 1
      coverAttempts.set(input.albumId, attempt)
      try {
        await new Promise((r) => setTimeout(r, 8))
        if (input.albumId === transientAlbum.id && attempt === 1) {
          throw Object.assign(new Error('too_many_requests'), { code: 'rate_limited' })
        }
        if (input.albumId === noCoverAlbum.id) return { albumId: input.albumId, dataUrl: null, mime: null, bytes: 0 }
        return { albumId: input.albumId, dataUrl: 'data:image/png;base64,iVBORw0KGgo=', mime: 'image/png', bytes: 8 }
      } finally {
        inFlightCover--
      }
    }
    throw Object.assign(new Error('unknown_method'), { code: 'unknown_method' })
  }

  const { stageRect } = installDom(t, request)
  /** @type {Array<{ kind: string, disposed: boolean, dispose: () => void }>} */
  const createdTextures = []
  /** @type {any[]} */
  const textureCalls = []
  /** @param {string} kind @returns {any} */
  const makeTrackedTexture = (kind) => {
    const tex = { kind, disposed: false, dispose() { this.disposed = true } }
    createdTextures.push(tex)
    return tex
  }

  const rootEl = makeMockElement('main', stageRect)
  const handle = await mountLocalPanel(rootEl, /** @type {any} */ ({
    createLocalStage: async () => ({
      anisotropy: 4, modest: false, isLost: () => false, resize: () => true, draw() {},
      pick: () => -1, discUnder: () => -1, roundDisc: () => null, onList: () => null, dispose() {}
    }),
    createLocalPlayer: () => ({
      player: { play() {}, pause() {}, resume() {}, skip() {}, stop() {}, volume() {}, grab: () => false, turn() {}, release() {}, position: () => null, seek() {} },
      async dispose() {}
    }),
    decodeCover: async (/** @type {string} */ dataUrl) => ({ kind: 'decoded-image', src: dataUrl, width: 256, height: 256 }),
    renderLocalTextures: (/** @type {any} */ album, /** @type {any} */ image) => {
      textureCalls.push({ albumId: album.id, hasImage: Boolean(image) })
      return { print: { data: new Uint8ClampedArray(4), width: 1, height: 1 }, label: { data: new Uint8ClampedArray(4), width: 1, height: 1 }, native: 256 }
    },
    renderLocalList: (/** @type {any} */ _album, /** @type {string[]} */ titles) => ({
      vivid: [255, 180, 200], lengths: titles.map(() => 8),
      list: { width: 1, height: 1, getContext: () => ({ getImageData: () => ({ data: new Uint8ClampedArray(4), width: 1, height: 1 }) }) }
    }),
    createSkinTexture: () => makeTrackedTexture('skin'),
    createMaskTexture: () => makeTrackedTexture('mask')
  }))
  assert.ok(handle.switchAlbum)

  const deadline = Date.now() + 2000
  while (Date.now() < deadline && (coverAttempts.size < 16 || inFlightCover > 0)) {
    await new Promise((r) => setTimeout(r, 15))
  }

  assert.equal(coverAttempts.size, 16)
  assert.ok(maxConcurrentCover >= 1 && maxConcurrentCover <= 2, `maxConcurrentCover=${maxConcurrentCover}`)
  assert.equal(coverAttempts.get(lateAlbum.id), undefined)

  await handle.switchAlbum(transientAlbum.id)
  assert.equal(coverAttempts.get(transientAlbum.id), 2, 'transient rate_limited retried cleanly')
  assert.equal(textureCalls.at(-1).hasImage, true)

  await handle.switchAlbum(noCoverAlbum.id)
  assert.equal(coverAttempts.get(noCoverAlbum.id), 1, 'legitimate null stayed cached')

  await handle.switchAlbum(lateAlbum.id)
  assert.equal(coverAttempts.get(lateAlbum.id), 1)
  assert.equal(textureCalls.at(-1).hasImage, true)

  await handle.dispose()
  assert.equal(createdTextures.filter((tex) => !tex.disposed).length, 0)
})

test('bridge client: validates local.config, local.setFolder, local.pickFolder, local.resetFolder', async () => {
  const { request } = makeMultiAlbumBridgeRequest()
  const bridge = createLocalBridge(request)

  const cfg = await bridge.config()
  assert.equal(cfg.mode, 'folder')
  assert.equal(cfg.status, 'ready')

  const lib = await bridge.library()
  const twoDisc = lib.albums.find((/** @type {any} */ a) => a.id === ALBUM_B.id)
  assert.deepEqual(twoDisc?.discTracks, [2, 3])

  await assert.rejects(bridge.setFolder(''), { code: 'invalid_params', message: 'folder_invalid' })
  await assert.rejects(bridge.setFolder('x'.repeat(2000)), { code: 'invalid_params', message: 'folder_invalid' })

  const afterReset = await bridge.resetFolder()
  assert.equal(afterReset.mode, 'sample')
  assert.equal(afterReset.folderPath, null)
})

test('visibilitychange pauses WebGL rAF while hidden without stopping playback and resumes cleanly when visible', async (t) => {
  const { request } = makeMultiAlbumBridgeRequest()
  const { stageRect, flush } = installDom(t, request)
  /** @type {Map<string, Function[]>} */
  const docListeners = new Map()
  /** @type {number[]} */
  const cancelCalls = []
  const doc = /** @type {any} */ (globalThis.document)
  const origCancel = globalThis.window.cancelAnimationFrame
  globalThis.window.cancelAnimationFrame = (id) => {
    cancelCalls.push(id)
    origCancel(id)
  }
  doc.addEventListener = (/** @type {string} */ type, /** @type {Function} */ fn) => {
    let list = docListeners.get(type)
    if (!list) {
      list = []
      docListeners.set(type, list)
    }
    list.push(fn)
  }
  doc.removeEventListener = (/** @type {string} */ type, /** @type {Function} */ fn) => {
    const list = docListeners.get(type)
    if (!list) return
    const idx = list.indexOf(fn)
    if (idx >= 0) list.splice(idx, 1)
  }
  const emitVisibility = () => {
    for (const fn of [...(docListeners.get('visibilitychange') ?? [])]) fn()
  }

  let drawCount = 0
  let stopOrPauseCalls = 0
  const rootEl = makeMockElement('main', stageRect)
  const handle = await mountLocalPanel(rootEl, /** @type {any} */ ({
    createLocalStage: async () => ({
      anisotropy: 4,
      modest: false,
      isLost: () => false,
      resize: () => true,
      draw() { drawCount++ },
      pick: () => -1,
      discUnder: () => -1,
      roundDisc: () => null,
      onList: () => null,
      dispose() {}
    }),
    createLocalPlayer: () => ({
      player: {
        play() {},
        pause() { stopOrPauseCalls++ },
        resume() {},
        skip() {},
        stop() { stopOrPauseCalls++ },
        volume() {},
        seek() {},
        grab: () => false,
        turn() {},
        release() {},
        position: () => ({ at: 10, of: 60 })
      },
      async dispose() {}
    }),
    decodeCover: async () => ({ width: 64, height: 64 }),
    renderLocalTextures: () => ({
      print: { data: new Uint8ClampedArray(4), width: 1, height: 1 },
      label: { data: new Uint8ClampedArray(4), width: 1, height: 1 },
      native: 64
    }),
    renderLocalList: (/** @type {any} */ _album, /** @type {string[]} */ titles) => ({
      vivid: [255, 180, 200],
      lengths: titles.map(() => 8),
      list: { width: 1, height: 1, getContext: () => ({ getImageData: () => ({ data: new Uint8ClampedArray(4), width: 1, height: 1 }) }) }
    }),
    createSkinTexture: () => ({ dispose() {} }),
    createMaskTexture: () => ({ dispose() {} })
  }))

  assert.ok(handle.switchAlbum && handle.flow)
  await handle.switchAlbum(ALBUM_A.id, { open: true })
  handle.flow.onPlayerChanged({ playing: true, albumId: ALBUM_A.id, trackId: TRACKS_BY_ALBUM[ALBUM_A.id][0].id })
  flush()
  const drawsBeforeHide = drawCount
  assert.ok(drawsBeforeHide > 0)

  // Hiding the sidebar panel cancels WebGL rAF without pausing or stopping music.
  doc.hidden = true
  emitVisibility()
  assert.ok(cancelCalls.length > 0, 'hiding cancels pending WebGL rAF')
  assert.equal(stopOrPauseCalls, 0, 'hiding must not pause or stop background audio')
  flush()
  assert.equal(drawCount, drawsBeforeHide, 'no WebGL frames drawn while hidden')

  // Returning to the sidebar resumes rendering cleanly.
  doc.hidden = false
  emitVisibility()
  flush()
  assert.ok(drawCount > drawsBeforeHide, 'becoming visible resumes WebGL rendering')

  await handle.dispose()
  assert.equal((docListeners.get('visibilitychange') ?? []).length, 0, 'visibilitychange listener removed on dispose')
})
