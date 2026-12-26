// SPDX-License-Identifier: GPL-3.0-or-later
// Shelfworn Local sidebar panel for Orca.
// Composes upstream src/stage.js (multi-case 3D shelf + double.glb swinging
// two-disc trays + lid track list + progress/volume ring), src/layouts.js
// (poseBetween view transitions), src/skin.js (Translucent/Classic), src/order.js
// (Artist/Album/Year sort), src/words.js (human view/sort names), src/spring.js
// (spring scroll & drag-to-turn), and the bounded local audio/scratch player.

import { Euler, Quaternion, Vector3 } from 'three'
import { seeded } from '../../../../src/art.js'
import { albumAt, lensFor, only, poseBetween, REST, restIn, viewOf } from '../../../../src/layouts.js'
import { orderSays } from '../../../../src/order.js'
import { createSkin, DEFAULT_SKIN } from '../../../../src/skin.js'
import { pull } from '../../../../src/spring.js'
import { VIEWS } from '../../../../src/views/index.js'
import { languageFor, WORDS } from '../../../../src/words.js'
import { mapFolderError, mapMediaTrouble } from '../shared/media-errors.js'
import { decodeCover, listMaskPixels, paintCoverThumb, renderLocalList as defaultRenderLocalList, renderLocalTextures as defaultRenderLocalTextures } from './artwork.js'
import { createLocalBridge } from './bridge.js'
import { createLocalFlow } from './flow.js'
import { mountHolidayCard } from './holiday-card.js'
import { createLocalPlayer as defaultCreateLocalPlayer } from './player.js'
import { bindLocalScratch } from './scratch.js'
import {
  createLocalStage as defaultCreateLocalStage,
  createMaskTexture as defaultCreateMaskTexture,
  createSkinTexture as defaultCreateSkinTexture,
  neighborRange,
  sidebarShelfFrame
} from './stage-wrapper.js'

const MAX_COVER_CACHE = 64
const MAX_COVER_WARM_COUNT = 16
const MAX_COVER_WARM_CONCURRENCY = 2
const MAX_SHELF_SKINS = 24
const VOLUME_STEP = 0.05
const SEEK_STEP_SECONDS = 5
const DRAG_THRESHOLD_PX = 6

/** @param {number} value @param {number} goal @param {number} rate @param {number} dt */
const toward = (value, goal, rate, dt) =>
  Math.abs(goal - value) < 0.0004 ? goal : goal + (value - goal) * Math.exp(-rate * dt)

/** @param {unknown} error */
const errMsg = (error) => (error instanceof Error ? error.message : String(error ?? ''))

const SVG_NS = 'http://www.w3.org/2000/svg'

/** @type {Record<string, Array<[string, Record<string, string>]>>} */
const ICONS = {
  prev: [
    ['rect', { x: '3', y: '3', width: '1.6', height: '10', rx: '0.8', fill: 'currentColor' }],
    ['path', { d: 'M12.6 3.5a.7.7 0 0 1 1.05.61v7.78a.7.7 0 0 1-1.05.61L5.85 8.61a.7.7 0 0 1 0-1.22L12.6 3.5Z', fill: 'currentColor' }]
  ],
  next: [
    ['path', { d: 'M3.4 3.5a.7.7 0 0 0-1.05.61v7.78a.7.7 0 0 0 1.05.61l6.75-3.89a.7.7 0 0 0 0-1.22L3.4 3.5Z', fill: 'currentColor' }],
    ['rect', { x: '11.4', y: '3', width: '1.6', height: '10', rx: '0.8', fill: 'currentColor' }]
  ],
  play: [
    ['path', { d: 'M5.2 3.1a.75.75 0 0 1 1.13-.65l7.2 4.4a.75.75 0 0 1 0 1.3l-7.2 4.4a.75.75 0 0 1-1.13-.65V3.1Z', fill: 'currentColor' }]
  ],
  pause: [
    ['rect', { x: '4', y: '3', width: '2.7', height: '10', rx: '0.9', fill: 'currentColor' }],
    ['rect', { x: '9.3', y: '3', width: '2.7', height: '10', rx: '0.9', fill: 'currentColor' }]
  ],
  volume: [
    ['path', { d: 'M2.5 6.2h2.4l3.3-2.7a.5.5 0 0 1 .8.4v8.2a.5.5 0 0 1-.8.4L4.9 9.8H2.5a.8.8 0 0 1-.8-.8V7a.8.8 0 0 1 .8-.8Z', fill: 'currentColor' }],
    ['path', { d: 'M11.2 5.7a3.2 3.2 0 0 1 0 4.6', fill: 'none', stroke: 'currentColor', 'stroke-width': '1.35', 'stroke-linecap': 'round' }],
    ['path', { d: 'M13 4a5.6 5.6 0 0 1 0 8', fill: 'none', stroke: 'currentColor', 'stroke-width': '1.35', 'stroke-linecap': 'round' }]
  ],
  muted: [
    ['path', { d: 'M2.5 6.2h2.4l3.3-2.7a.5.5 0 0 1 .8.4v8.2a.5.5 0 0 1-.8.4L4.9 9.8H2.5a.8.8 0 0 1-.8-.8V7a.8.8 0 0 1 .8-.8Z', fill: 'currentColor' }],
    ['path', { d: 'M11.1 6.1l3.2 3.8M14.3 6.1l-3.2 3.8', fill: 'none', stroke: 'currentColor', 'stroke-width': '1.4', 'stroke-linecap': 'round' }]
  ],
  chevronLeft: [
    ['path', { d: 'M10 3.5 5.5 8 10 12.5', fill: 'none', stroke: 'currentColor', 'stroke-width': '1.5', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }]
  ],
  chevronRight: [
    ['path', { d: 'M6 3.5 10.5 8 6 12.5', fill: 'none', stroke: 'currentColor', 'stroke-width': '1.5', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }]
  ]
}

/** @param {string} tag */
function createSvgNode(tag) {
  return typeof document.createElementNS === 'function'
    ? document.createElementNS(SVG_NS, tag)
    : document.createElement(tag)
}

/** @param {string} name */
function makeIcon(name) {
  const svg = createSvgNode('svg')
  svg.setAttribute('viewBox', '0 0 16 16')
  svg.setAttribute('aria-hidden', 'true')
  svg.setAttribute('focusable', 'false')
  for (const [tag, attrs] of ICONS[name] ?? []) {
    const child = createSvgNode(tag)
    for (const [k, v] of Object.entries(attrs)) child.setAttribute(k, v)
    svg.append(child)
  }
  return svg
}

/** @param {HTMLElement} button @param {string} iconName */
function setButtonIcon(button, iconName) {
  if (button.dataset?.icon === iconName) return
  button.textContent = ''
  if (Array.isArray(button.children)) button.children.length = 0
  button.append(makeIcon(iconName))
  if (button.dataset) button.dataset.icon = iconName
}

/**
 * @template {keyof HTMLElementTagNameMap} K
 * @param {K} tag
 * @param {string} [className]
 * @param {string} [text]
 * @returns {HTMLElementTagNameMap[K]}
 */
function element(tag, className, text) {
  const node = document.createElement(tag)
  if (className) node.className = className
  if (text !== undefined) node.textContent = text
  return node
}

/** @param {string} albumId @returns {[number, number, number]} */
function chanceOf(albumId) {
  const random = seeded(`${albumId} place`)
  return [random(), random(), random()]
}

/** @param {any} skin */
function disposeSkinObject(skin) {
  if (!skin) return
  for (const key of ['print', 'print2', 'front', 'label']) {
    skin[key]?.dispose?.()
  }
}

/**
 * Camera pose of the open case for a viewport aspect ratio.
 * Uses upstream restIn() and lensFor() so the open case and lid track list
 * stay inside narrow Orca sidebars.
 * @param {number} aspect
 * @param {number} open
 */
export function openFrame(aspect, open) {
  const rest = restIn(aspect, false)
  // In a tall portrait sidebar (where the dock sits outside the canvas), keep the opened
  // case vertically centered with clean headroom so neither lid nor disc clips at any width.
  const wide = rest.tall ? Math.max(rest.wide, 1.15 * aspect) : rest.wide
  const position = new Vector3(REST.shut.x, 0, REST.shut.z + (REST.open.z - REST.shut.z) * open)
  const quaternion = new Quaternion()
    .setFromEuler(new Euler(REST.pitch, REST.yaw * (1 - open * 0.55), 0))
    .multiply(new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), rest.roll * open))
  return {
    position,
    quaternion,
    pivot: REST.open.x * open,
    open,
    tall: rest.tall,
    fov: lensFor(rest.lens, aspect, wide),
    wide,
    lens: rest.lens
  }
}

/** Whether the opened case still needs its lid track list painted. @param {any} snapshot @param {any} stage @param {any} listMade */
export function needsLidList(snapshot, stage, listMade) {
  return Boolean(snapshot?.opened && stage && !listMade)
}

/** Header status text; while playing it names the track that is playing, not the selected row. @param {any} snapshot @param {{ scanning?: boolean }} [options] */
export function statusText(snapshot, { scanning = false } = {}) {
  if (scanning) return 'Scanning folder…'
  const selected = snapshot.tracks[snapshot.selectedIndex]
  if (!snapshot.loaded) return 'Connecting'
  if (!snapshot.album) return snapshot.notice || 'No album'
  if (snapshot.playing) {
    const playing = snapshot.tracks.find((/** @type {{ id: string }} */ track) => track.id === snapshot.playingTrackId)
    return `Playing: ${playing?.title ?? 'track'}`
  }
  if (snapshot.opened) return selected ? `Selected: ${selected.title}` : 'Select a track'
  return 'On the shelf'
}

/**
 * Mount the Shelfworn Local panel inside `rootEl`.
 * @param {HTMLElement} rootEl
 * @param {{
 *   createLocalStage?: typeof defaultCreateLocalStage,
 *   createPanelStage?: typeof defaultCreateLocalStage,
 *   createLocalPlayer?: typeof defaultCreateLocalPlayer,
 *   renderLocalTextures?: typeof defaultRenderLocalTextures,
 *   renderLocalList?: typeof defaultRenderLocalList,
 *   createSkinTexture?: typeof defaultCreateSkinTexture,
 *   createMaskTexture?: typeof defaultCreateMaskTexture,
 *   decodeCover?: typeof decodeCover
 * }} [deps]
 */
export async function mountLocalPanel(rootEl, {
  createLocalStage,
  createPanelStage,
  createLocalPlayer = defaultCreateLocalPlayer,
  renderLocalTextures = defaultRenderLocalTextures,
  renderLocalList = defaultRenderLocalList,
  createSkinTexture = defaultCreateSkinTexture,
  createMaskTexture = defaultCreateMaskTexture,
  decodeCover: decodeCoverImg = decodeCover
} = {}) {
  const stageFactory = createLocalStage ?? createPanelStage ?? defaultCreateLocalStage
  let disposed = false
  const lang = languageFor(typeof navigator !== 'undefined' ? navigator.language : 'en')
  const words = WORDS[lang]

  rootEl.textContent = ''
  rootEl.className = 'sw-local'

  // --- DOM ----------------------------------------------------------------------------------------
  const header = element('header', 'sw-local-header')
  const headerTop = element('div', 'sw-local-header-top')
  const title = element('h1', 'sw-local-title', 'Shelfworn')
  const statusEl = element('span', 'sw-local-status', 'Connecting')
  statusEl.setAttribute('role', 'status')
  statusEl.setAttribute('aria-live', 'polite')

  const headerActions = element('div', 'sw-header-actions')
  const drawerToggleBtn = element('button', 'sw-local-btn sw-drawer-toggle', 'List')
  drawerToggleBtn.id = 'local-drawer-toggle'
  drawerToggleBtn.type = 'button'
  drawerToggleBtn.setAttribute('aria-expanded', 'false')
  drawerToggleBtn.setAttribute('aria-label', 'Toggle album list drawer')

  const folderToggleBtn = element('button', 'sw-local-btn sw-folder-toggle', 'Folder')
  folderToggleBtn.id = 'local-folder-toggle'
  folderToggleBtn.type = 'button'
  folderToggleBtn.setAttribute('aria-expanded', 'false')
  headerActions.append(drawerToggleBtn, folderToggleBtn)
  headerTop.append(title, statusEl, headerActions)

  const folderForm = element('form', 'sw-folder-bar')
  folderForm.hidden = true
  const folderMeta = element('div', 'sw-folder-meta', 'Source: Bundled sample')
  const folderRow = element('div', 'sw-folder-row')
  const browseFolderBtn = element('button', 'sw-local-btn sw-folder-browse', 'Browse…')
  browseFolderBtn.id = 'local-folder-browse'
  browseFolderBtn.type = 'button'
  browseFolderBtn.setAttribute('aria-label', 'Browse for a local music folder')

  const folderInput = document.createElement('input')
  folderInput.className = 'sw-folder-input'
  folderInput.id = 'local-folder-input'
  folderInput.type = 'text'
  folderInput.placeholder = 'Local music folder path (read-only)...'
  folderInput.setAttribute('aria-label', 'Local music library folder path')

  const applyFolderBtn = element('button', 'sw-local-btn sw-folder-apply', 'Use folder')
  applyFolderBtn.id = 'local-folder-apply'
  applyFolderBtn.type = 'submit'

  const resetFolderBtn = element('button', 'sw-local-btn sw-folder-reset', 'Sample')
  resetFolderBtn.id = 'local-folder-reset'
  resetFolderBtn.type = 'button'
  folderRow.append(browseFolderBtn, folderInput, applyFolderBtn, resetFolderBtn)
  folderForm.append(folderMeta, folderRow)
  header.append(headerTop, folderForm)

  // Compact optional album drawer (collapsed by default so the 3D shelf gets maximum height).
  const shelf = element('section', 'sw-local-shelf')
  shelf.setAttribute('aria-label', 'Album list')
  shelf.hidden = true

  const stageSection = element('section', 'sw-local-stage-wrap')
  const stageEl = element('div', 'sw-stage')
  stageEl.id = 'local-stage'
  stageEl.tabIndex = 0
  stageEl.setAttribute('role', 'button')
  stageEl.setAttribute('aria-label', '3D CD shelf. Press Enter to open the focused case, or Left and Right to browse.')
  const canvas = document.createElement('canvas')
  canvas.className = 'sw-canvas'
  canvas.setAttribute('aria-hidden', 'true')
  stageEl.append(canvas)
  stageSection.append(stageEl)

  // --- Bottom Control Dock (Hardware-minimal 3-row layout) --------------------------------------
  const footer = element('section', 'sw-dock')
  footer.setAttribute('aria-label', 'Playback and shelf controls')

  const noticeEl = element('p', 'sw-local-notice')
  noticeEl.hidden = true

  // Row 1: Album / Track identity + quiet Open/Close & optional 2-disc switcher
  const identityRow = element('div', 'sw-dock-identity')
  const focusCaption = element('div', 'sw-focus-caption')
  const focusTitleEl = element('span', 'sw-focus-title', '')
  const focusArtistEl = element('span', 'sw-focus-artist', '')
  focusCaption.append(focusTitleEl, focusArtistEl)

  const identityActions = element('div', 'sw-identity-actions')
  const albumNavWrap = element('div', 'sw-album-nav')
  albumNavWrap.setAttribute('role', 'group')
  albumNavWrap.setAttribute('aria-label', 'Switch album')
  albumNavWrap.hidden = true
  const prevAlbumBtn = element('button', 'sw-icon-btn sw-nav-btn')
  prevAlbumBtn.type = 'button'
  prevAlbumBtn.setAttribute('aria-label', 'Previous album')
  prevAlbumBtn.title = 'Previous album (←)'
  setButtonIcon(prevAlbumBtn, 'chevronLeft')
  const albumCounterEl = element('span', 'sw-album-counter', '1 / 1')
  const nextAlbumBtn = element('button', 'sw-icon-btn sw-nav-btn')
  nextAlbumBtn.type = 'button'
  nextAlbumBtn.setAttribute('aria-label', 'Next album')
  nextAlbumBtn.title = 'Next album (→)'
  setButtonIcon(nextAlbumBtn, 'chevronRight')
  albumNavWrap.append(prevAlbumBtn, albumCounterEl, nextAlbumBtn)

  const discSwitchWrap = element('div', 'sw-disc-switch')
  discSwitchWrap.setAttribute('role', 'group')
  discSwitchWrap.setAttribute('aria-label', 'Switch disc')
  discSwitchWrap.hidden = true

  const openBtn = element('button', 'sw-hinge-btn', 'Open')
  openBtn.id = 'local-open'
  openBtn.type = 'button'
  openBtn.setAttribute('aria-label', 'Open case')
  openBtn.setAttribute('aria-pressed', 'false')
  openBtn.title = 'Open or close case (Enter / Esc)'

  identityActions.append(albumNavWrap, discSwitchWrap, openBtn)
  identityRow.append(focusCaption, identityActions)

  // Row 2: Tactile SVG audio transport + custom ultra-slim volume strip
  const controls = element('div', 'sw-local-controls')
  const transportGroup = element('div', 'sw-transport-group')
  const prevBtn = element('button', 'sw-icon-btn')
  prevBtn.type = 'button'
  prevBtn.setAttribute('aria-label', 'Previous track')
  prevBtn.title = 'Previous track (,)'
  setButtonIcon(prevBtn, 'prev')

  const playBtn = element('button', 'sw-local-play')
  playBtn.id = 'local-play'
  playBtn.type = 'button'
  playBtn.setAttribute('aria-label', words.play)
  playBtn.title = `${words.play} (Space)`
  setButtonIcon(playBtn, 'play')

  const nextBtn = element('button', 'sw-icon-btn')
  nextBtn.type = 'button'
  nextBtn.setAttribute('aria-label', 'Next track')
  nextBtn.title = 'Next track (.)'
  setButtonIcon(nextBtn, 'next')
  transportGroup.append(prevBtn, playBtn, nextBtn)

  const volumeGroup = element('div', 'sw-volume-group')
  const muteBtn = element('button', 'sw-icon-btn sw-mute-btn')
  muteBtn.id = 'local-mute'
  muteBtn.type = 'button'
  muteBtn.setAttribute('aria-label', words.menu_mute)
  muteBtn.setAttribute('aria-pressed', 'false')
  muteBtn.title = `${words.menu_mute} (M)`
  setButtonIcon(muteBtn, 'volume')

  const volumeSlider = document.createElement('input')
  volumeSlider.className = 'sw-volume-slider'
  volumeSlider.id = 'local-volume'
  volumeSlider.type = 'range'
  volumeSlider.min = '0'
  volumeSlider.max = '100'
  volumeSlider.step = '1'
  volumeSlider.value = '80'
  volumeSlider.style?.setProperty?.('--vol-pct', '80%')
  volumeSlider.setAttribute('aria-label', words.menu_volume)
  volumeGroup.append(muteBtn, volumeSlider)
  controls.append(transportGroup, volumeGroup)

  // Row 3: Whisper-quiet segmented view bar + borderless Sort / Skin toggles
  const stageBar = element('div', 'sw-local-bar')
  const viewsWrap = element('div', 'sw-local-views')
  viewsWrap.setAttribute('role', 'group')
  viewsWrap.setAttribute('aria-label', words.views)
  /** @type {Map<string, HTMLButtonElement>} */
  const viewButtons = new Map()
  for (const [idx, view] of VIEWS.entries()) {
    const label = words[/** @type {keyof typeof words} */ (view.id)] ?? view.id
    const button = element('button', 'sw-view-btn', label)
    button.type = 'button'
    button.dataset.view = view.id
    button.title = `${label} (${idx + 1})`
    button.setAttribute('aria-pressed', 'false')
    button.addEventListener('click', () => {
      if (flow.snapshot().opened) return
      selectView(view.id)
    })
    viewButtons.set(view.id, button)
    viewsWrap.append(button)
  }

  const styleGroup = element('div', 'sw-bar-group')
  const sortBtn = element('button', 'sw-meta-btn', words.artist)
  sortBtn.id = 'local-sort'
  sortBtn.type = 'button'
  sortBtn.setAttribute('aria-label', `${words.menu_order}: ${words.artist}`)
  sortBtn.title = 'Cycle sort order (S)'

  const skinBtn = element('button', 'sw-meta-btn', words.skin_translucent)
  skinBtn.id = 'local-skin'
  skinBtn.type = 'button'
  skinBtn.setAttribute('aria-label', `${words.menu_case_style}: ${words.skin_translucent}`)
  skinBtn.setAttribute('aria-pressed', 'false')
  skinBtn.title = 'Toggle case style'
  styleGroup.append(sortBtn, skinBtn)
  stageBar.append(viewsWrap, styleGroup)

  footer.append(noticeEl, identityRow, controls, stageBar)
  rootEl.append(header, shelf, stageSection, footer)
  const disposeHolidayCard = mountHolidayCard(rootEl)

  // --- State --------------------------------------------------------------------------------------
  const params = new URLSearchParams(window.location.search)
  let currentViewId = viewOf(params.get('view') ?? '').id
  const skinState = createSkin({ read: () => DEFAULT_SKIN, write: () => {} })
  const reducedQuery = window.matchMedia?.('(prefers-reduced-motion: reduce)')
  let reducedMotion = Boolean(reducedQuery?.matches)
  const pluginApi = window.orca?.plugin
  const requestFn = pluginApi?.request
  const bridge = requestFn && pluginApi ? createLocalBridge(requestFn.bind(pluginApi)) : null

  /** @type {{ playing: boolean, albumId: string | null, trackId: string | null }} */
  const now = { playing: false, albumId: null, trackId: null }
  const sound = { level: 0.8, muted: false }
  /** @type {any} */
  let realPlayer = null
  /** @type {any} */
  let playerHandle = null
  const playerProxy = {
    play: (/** @type {any[]} */ ...args) => realPlayer?.play(...args),
    pause: (/** @type {any[]} */ ...args) => realPlayer?.pause(...args),
    resume: (/** @type {any[]} */ ...args) => realPlayer?.resume(...args),
    skip: (/** @type {any[]} */ ...args) => realPlayer?.skip(...args),
    stop: (/** @type {any[]} */ ...args) => realPlayer?.stop?.(...args),
    volume: (/** @type {any[]} */ ...args) => realPlayer?.volume?.(...args),
    grab: () => Boolean(realPlayer?.grab?.()),
    turn: (/** @type {any[]} */ ...args) => realPlayer?.turn?.(...args),
    release: (/** @type {any[]} */ ...args) => realPlayer?.release?.(...args),
    position: () => realPlayer?.position?.() ?? null,
    seek: (/** @type {any[]} */ ...args) => realPlayer?.seek?.(...args)
  }

  /** @type {any} */
  let stage = null
  let stageFailed = ''
  /** @type {Map<string, { skin: any, key: string, used: number }>} */
  const skinCache = new Map()
  /** @type {any} */ let listInk = null
  /** @type {any} */ let listMade = null
  let listKey = ''
  /** @type {string | null} */
  let lastAlbumId = null
  /** @type {number | null} */
  let lastDiscNumber = null
  let visualGeneration = 0
  let coverVersion = 0
  let folderBusy = false
  let folderPanelOpen = false
  let drawerOpen = false
  /** @type {string | null} */
  let lastRenderedFolderPath = null
  let suppressVisualSync = false

  /** @type {Map<string, any>} */
  const coverCache = new Map()
  /** @type {Map<string, Promise<any>>} */
  const coverInflight = new Map()
  /** @type {Set<string>} */
  const skinInflight = new Set()

  /** @type {any} */
  let scratch = null
  const disc = { spin: 0, spin2: 0, whirl: 0 }
  const hinge = { open: 0, leaf: 0 }
  const turn = { yaw: 0, pitch: 0, dyaw: 0, dpitch: 0 }
  const shelfScroll = { pos: 0, goal: 0, vel: 0 }
  let mix = only(currentViewId)
  let mixSpeed = only()
  let viewElapsed = 2
  const gaugeUi = { ringHover: false, ringDragging: false, ringTurn: 0, volumeUntil: 0 }
  /** @type {any[]} */
  let lastPlaced = []
  /** @type {any | null} */
  let lastOpenPlaced = null

  /** Pointer drag state for shelf scroll, drag-to-turn case, and progress ring seek. */
  const pointer = {
    down: false,
    mode: /** @type {'none' | 'shelf' | 'turn' | 'ring'} */ ('none'),
    id: -1,
    startX: 0,
    startY: 0,
    lastX: 0,
    lastY: 0,
    moved: false
  }

  let rafId = 0
  let lastFrameMs = 0
  /** @type {any} */
  let lastSnapshot = null
  let hoverRow = -1

  const flow = createLocalFlow({
    bridge: bridge ?? { library: async () => ({ configured: false, albums: [] }), tracks: async () => [] },
    player: playerProxy,
    onChange(snapshot) {
      const albumChanged = snapshot.album?.id !== lastAlbumId
      const discNumber = snapshot.activeDisc?.number ?? 1
      const discChanged = !albumChanged && snapshot.album && discNumber !== lastDiscNumber
      if (albumChanged) {
        lastAlbumId = snapshot.album?.id ?? null
        lastDiscNumber = snapshot.album ? discNumber : null
        hoverRow = -1
        disc.spin = 0
        disc.spin2 = 0
        disc.whirl = 0
        turn.yaw = 0
        turn.pitch = 0
        turn.dyaw = 0
        turn.dpitch = 0
        if (snapshot.albumIndex >= 0) {
          shelfScroll.goal = snapshot.albumIndex
          if (reducedMotion || Math.abs(shelfScroll.pos - snapshot.albumIndex) > Math.max(4, snapshot.albums.length / 2)) {
            shelfScroll.pos = snapshot.albumIndex
            shelfScroll.vel = 0
          }
        }
        disposeLidList()
        if (stage && snapshot.album && !suppressVisualSync) void syncActiveVisuals()
      } else if (discChanged) {
        lastDiscNumber = discNumber
        if (stage && snapshot.album && !suppressVisualSync && snapshot.album.discs !== 2) {
          void syncActiveVisuals()
        }
      }
      render(snapshot)
    }
  })

  function disposeLidList() {
    if (listInk) {
      listInk.dispose?.()
      listInk = null
    }
    listMade = null
    listKey = ''
  }

  function disposeAllSkins() {
    for (const entry of skinCache.values()) {
      disposeSkinObject(entry.skin)
    }
    skinCache.clear()
    skinInflight.clear()
    disposeLidList()
  }

  /** @param {Set<string>} [keepIds] */
  function trimSkinCache(keepIds = new Set()) {
    if (skinCache.size <= MAX_SHELF_SKINS) return
    const orderedEntries = [...skinCache.entries()].sort((a, b) => a[1].used - b[1].used)
    for (const [id, entry] of orderedEntries) {
      if (skinCache.size <= MAX_SHELF_SKINS) break
      if (id === lastAlbumId || keepIds.has(id)) continue
      disposeSkinObject(entry.skin)
      skinCache.delete(id)
    }
  }

  /** @param {string} albumId @param {any} image */
  function cacheCover(albumId, image) {
    if (coverCache.has(albumId)) coverCache.delete(albumId)
    coverCache.set(albumId, image)
    while (coverCache.size > MAX_COVER_CACHE) {
      const oldest = coverCache.keys().next().value
      if (oldest === undefined || oldest === lastAlbumId) break
      coverCache.delete(oldest)
    }
  }

  /** @param {any} album */
  function loadCoverForAlbum(album) {
    if (!album || !album.hasCover || !bridge) return Promise.resolve(null)
    if (coverCache.has(album.id)) return Promise.resolve(coverCache.get(album.id))
    const existing = coverInflight.get(album.id)
    if (existing) return existing
    const version = coverVersion
    /** @type {Promise<any> | null} */
    let pending = null
    pending = (async () => {
      try {
        const res = await bridge.cover(album.id)
        const img = res.dataUrl ? await decodeCoverImg(res.dataUrl).catch(() => null) : null
        if (!disposed && version === coverVersion) cacheCover(album.id, img)
        return img
      } catch {
        // Never poison coverCache with null on transient/rate-limited RPC failures.
        return null
      } finally {
        if (coverInflight.get(album.id) === pending) coverInflight.delete(album.id)
      }
    })()
    coverInflight.set(album.id, pending)
    return pending
  }

  function clearCoverCache() {
    coverVersion++
    coverCache.clear()
    coverInflight.clear()
  }

  /** @param {any} album @param {any} image @param {{ discPart?: { number: number, tracks: number } }} [opts] */
  function buildSkinForAlbum(album, image, { discPart } = {}) {
    if (!stage || !album) return null
    const skinName = skinState.get()
    const key = `${album.id}:${skinName}:${album.discs === 2 ? 'double' : (discPart?.number ?? 1)}:${coverVersion}:${image ? 'img' : 'blank'}`
    const existing = skinCache.get(album.id)
    if (existing && existing.key === key) {
      existing.used = performance.now()
      return existing.skin
    }
    const pixels = renderLocalTextures(album, image, { size: 1024, spineWidth: 128, skin: skinName, discPart })
    const built = {
      print: createSkinTexture(pixels.print, stage.anisotropy),
      label: createSkinTexture(pixels.label, stage.anisotropy),
      native: pixels.native ?? 1024,
      ...(pixels.print2 ? { print2: createSkinTexture(pixels.print2, stage.anisotropy) } : {}),
      ...(pixels.front ? { front: createSkinTexture(pixels.front, stage.anisotropy) } : {})
    }
    if (existing) disposeSkinObject(existing.skin)
    skinCache.set(album.id, { skin: built, key, used: performance.now() })
    trimSkinCache()
    return built
  }

  /** @param {any} album @param {{ discPart?: { number: number, tracks: number }, imageOverride?: any }} [opts] */
  async function ensureSkinAsync(album, { discPart, imageOverride } = {}) {
    if (!stage || !album || disposed) return null
    const gen = visualGeneration
    const image = imageOverride !== undefined ? imageOverride : await loadCoverForAlbum(album)
    if (disposed || gen !== visualGeneration) return null
    return buildSkinForAlbum(album, image, { discPart })
  }

  /** @param {any} album */
  function requestNeighborSkin(album) {
    if (!stage || !album || disposed || skinInflight.has(album.id)) return
    const skinName = skinState.get()
    const existing = skinCache.get(album.id)
    const wantPrefix = `${album.id}:${skinName}:`
    if (existing && existing.key.startsWith(wantPrefix)) return
    skinInflight.add(album.id)
    const gen = visualGeneration
    void (async () => {
      try {
        const img = await loadCoverForAlbum(album)
        if (disposed || gen !== visualGeneration) return
        buildSkinForAlbum(album, img)
        requestRender()
      } catch {
        // neighbor skin error is non-fatal
      } finally {
        skinInflight.delete(album.id)
      }
    })()
  }

  /** @param {boolean} open */
  function setFolderPanelOpen(open) {
    folderPanelOpen = Boolean(open)
    folderForm.hidden = !folderPanelOpen
    folderToggleBtn.setAttribute('aria-expanded', String(folderPanelOpen))
  }

  /** @param {boolean} open */
  function setDrawerOpen(open) {
    drawerOpen = Boolean(open)
    const snap = flow.snapshot()
    shelf.hidden = !drawerOpen && !(snap.loaded && snap.albums.length === 0)
    drawerToggleBtn.setAttribute('aria-expanded', String(drawerOpen))
  }

  /** @param {string} viewId */
  function selectView(viewId) {
    const resolved = viewOf(viewId).id
    if (resolved === currentViewId) return
    currentViewId = resolved
    viewElapsed = 0
    if (reducedMotion) {
      mix = only(currentViewId)
      mixSpeed = only()
    }
    updateViewButtons()
    requestRender()
  }

  /** @param {number} effective */
  function syncVolumeUi(effective) {
    const pct = Math.round(effective * 100)
    const isMuted = sound.muted || effective === 0
    volumeSlider.value = String(pct)
    volumeSlider.style?.setProperty?.('--vol-pct', `${pct}%`)
    const label = isMuted ? words.menu_unmute : words.menu_mute
    muteBtn.setAttribute('aria-pressed', String(isMuted))
    muteBtn.setAttribute('aria-label', label)
    muteBtn.title = `${label} (M)`
    setButtonIcon(muteBtn, isMuted ? 'muted' : 'volume')
  }

  /** @param {number} nextLevel @param {{ showGauge?: boolean }} [opts] */
  function applyVolume(nextLevel, { showGauge = true } = {}) {
    sound.level = Math.max(0, Math.min(1, Math.round(nextLevel * 100) / 100))
    if (sound.level > 0 && sound.muted) sound.muted = false
    const effective = sound.muted ? 0 : sound.level
    playerProxy.volume(effective)
    syncVolumeUi(effective)
    if (showGauge) {
      gaugeUi.volumeUntil = performance.now() + 1800
      requestRender()
    }
  }

  function toggleMute() {
    sound.muted = !sound.muted
    const effective = sound.muted ? 0 : sound.level
    playerProxy.volume(effective)
    syncVolumeUi(effective)
    gaugeUi.volumeUntil = performance.now() + 1800
    requestRender()
  }

  function toggleSkin() {
    const next = skinState.get() === 'translucent' ? 'classic' : 'translucent'
    skinState.set(next)
    updateStyleButtons(flow.snapshot())
    // Rebuild cached textures cleanly without touching coverCache.
    disposeAllSkins()
    void syncActiveVisuals()
    requestRender()
  }

  function updateViewButtons() {
    for (const [id, button] of viewButtons) {
      button.setAttribute('aria-pressed', String(id === currentViewId))
      button.disabled = Boolean(lastSnapshot?.opened)
    }
  }

  /** @param {any} snapshot */
  function updateStyleButtons(snapshot) {
    const orderKey = orderSays(snapshot.order, 'music')
    const orderLabel = words[/** @type {keyof typeof words} */ (orderKey)] ?? snapshot.order
    sortBtn.textContent = orderLabel
    sortBtn.setAttribute('aria-label', `${words.menu_order}: ${orderLabel}`)
    sortBtn.disabled = snapshot.albums.length <= 1

    const isClassic = skinState.get() === 'classic'
    const skinLabel = isClassic ? words.skin_classic : words.skin_translucent
    skinBtn.textContent = skinLabel
    skinBtn.setAttribute('aria-pressed', String(isClassic))
    skinBtn.setAttribute('aria-label', `${words.menu_case_style}: ${skinLabel}`)
  }

  /** @param {any} snapshot */
  function updateDiscButtons(snapshot) {
    discSwitchWrap.textContent = ''
    if (Array.isArray(discSwitchWrap.children)) discSwitchWrap.children.length = 0
    if (!snapshot.album || snapshot.discs.length <= 1) {
      discSwitchWrap.hidden = true
      return
    }
    discSwitchWrap.hidden = false
    snapshot.discs.forEach((/** @type {{ number: number }} */ entry, /** @type {number} */ index) => {
      const btn = element('button', 'sw-view-btn sw-disc-btn', `CD ${entry.number}`)
      btn.type = 'button'
      btn.dataset.disc = String(entry.number)
      btn.setAttribute('aria-pressed', String(index === snapshot.activeDiscIndex))
      btn.addEventListener('click', () => {
        flow.selectDisc(index)
      })
      discSwitchWrap.append(btn)
    })
  }

  /** @param {any} snapshot */
  function updateFolderUi(snapshot) {
    const cfg = snapshot.config
    const isFolder = cfg?.mode === 'folder'
    const label = cfg?.folderLabel ?? (isFolder ? 'Custom folder' : 'Bundled sample')
    const countText = snapshot.albums.length === 1 ? '1 album' : `${snapshot.albums.length} albums`
    folderMeta.textContent = folderBusy
      ? 'Scanning folder…'
      : isFolder
        ? `Read-only folder: ${label} (${countText})`
        : `Source: ${label} (${countText})`
    if (isFolder && cfg.folderPath && cfg.folderPath !== lastRenderedFolderPath) {
      folderInput.value = cfg.folderPath
      lastRenderedFolderPath = cfg.folderPath
    } else if (!isFolder && lastRenderedFolderPath !== null) {
      folderInput.value = ''
      lastRenderedFolderPath = null
    }
    browseFolderBtn.disabled = folderBusy
    applyFolderBtn.disabled = folderBusy
    resetFolderBtn.disabled = folderBusy || !isFolder
    folderInput.disabled = folderBusy
    if (snapshot.loaded && isFolder && cfg.status !== 'ready') {
      setFolderPanelOpen(true)
    }
  }

  /** @param {any} snapshot */
  function updateShelf(snapshot) {
    shelf.textContent = ''
    if (Array.isArray(shelf.children)) shelf.children.length = 0

    if (snapshot.loaded && snapshot.albums.length === 0) {
      shelf.hidden = false
      const empty = element('div', 'sw-shelf-empty')
      const msg = element('p', 'sw-shelf-empty-msg', snapshot.notice || 'No albums available.')
      empty.append(msg)
      if (snapshot.config?.mode === 'folder') {
        const backBtn = element('button', 'sw-local-btn', 'Reset to bundled sample')
        backBtn.type = 'button'
        backBtn.addEventListener('click', () => { void handleResetFolder() })
        empty.append(backBtn)
      }
      shelf.append(empty)
      return
    }

    shelf.hidden = !drawerOpen
    for (const album of snapshot.albums) {
      const active = snapshot.album?.id === album.id
      const button = element('button', 'sw-shelf-case')
      button.type = 'button'
      button.dataset.album = album.id
      button.dataset.active = active ? 'true' : 'false'
      if (active) button.setAttribute('aria-current', 'true')
      button.setAttribute('aria-label', active
        ? `Open ${album.title} by ${album.artist}`
        : `Select ${album.title} by ${album.artist}`)
      const thumb = document.createElement('canvas')
      thumb.width = 72
      thumb.height = 72
      thumb.className = 'sw-shelf-cover'
      try {
        paintCoverThumb(thumb, {
          id: album.id, title: album.title, artist: album.artist, year: album.year,
          tracks: album.tracks, discs: album.discs
        }, coverCache.get(album.id) ?? null)
      } catch {
        // blank thumb is safe
      }
      const meta = element('span', 'sw-shelf-meta')
      const name = element('span', 'sw-shelf-name', album.title)
      const who = element('span', 'sw-shelf-artist', album.artist)
      meta.append(name, who)
      if (album.discs > 1) {
        const badge = element('span', 'sw-shelf-discs', `${album.discs} CDs`)
        meta.append(badge)
      }
      button.append(thumb, meta)
      button.addEventListener('click', () => {
        const current = flow.snapshot()
        if (current.album?.id === album.id) {
          if (!current.opened) void openCase()
        } else {
          void switchAlbum(album.id, { open: current.opened })
        }
      })
      shelf.append(button)
    }
  }

  /** @param {any[]} albums */
  function warmShelfCovers(albums) {
    const version = coverVersion
    const queue = albums
      .slice(0, MAX_COVER_WARM_COUNT)
      .filter((album) => album.hasCover && !coverCache.has(album.id))
    if (!queue.length) return
    let cursor = 0
    const workers = Math.min(MAX_COVER_WARM_CONCURRENCY, queue.length)
    const runWorker = async () => {
      while (!disposed && version === coverVersion && cursor < queue.length) {
        const album = queue[cursor++]
        if (!album.hasCover || coverCache.has(album.id)) continue
        const img = await loadCoverForAlbum(album)
        if (disposed || version !== coverVersion || !img) continue
        if (stage && !skinCache.has(album.id)) {
          buildSkinForAlbum(album, img)
        }
        updateShelf(flow.snapshot())
        requestRender()
      }
    }
    for (let i = 0; i < workers; i++) void runWorker()
  }

  /** @param {any} snapshot */
  function render(snapshot) {
    lastSnapshot = snapshot
    const album = snapshot.album
    rootEl.dataset.open = snapshot.opened ? 'true' : 'false'
    rootEl.dataset.playing = snapshot.playing ? 'true' : 'false'
    rootEl.dataset.mode = snapshot.config?.mode ?? 'unconfigured'
    rootEl.dataset.skin = skinState.get()
    rootEl.dataset.order = snapshot.order

    statusEl.textContent = statusText(snapshot, { scanning: folderBusy })
    statusEl.title = album ? `${album.title} — ${album.artist}` : ''

    focusCaption.hidden = !album
    const activeTrack = snapshot.playing && snapshot.playingAlbumId === album?.id
      ? snapshot.tracks.find((/** @type {{ id: string }} */ tr) => tr.id === snapshot.playingTrackId)
      : null
    focusTitleEl.textContent = activeTrack ? activeTrack.title : (album ? album.title : '')
    focusArtistEl.textContent = activeTrack && album
      ? `${album.artist} · ${album.title}`
      : (album ? album.artist : '')

    openBtn.textContent = snapshot.opened ? 'Close' : 'Open'
    openBtn.setAttribute('aria-label', snapshot.opened ? 'Close case' : 'Open case')
    openBtn.setAttribute('aria-pressed', String(snapshot.opened))
    openBtn.disabled = !album || snapshot.tracks.length === 0

    stageEl.hidden = Boolean(snapshot.loaded && !album)
    stageEl.setAttribute('aria-label', snapshot.opened
      ? 'Open jewel case. Click a track to play, click the disc to play or scratch, or drag the ring to seek.'
      : '3D CD shelf. Click or press Enter to open, drag or use Left and Right to browse.')

    albumNavWrap.hidden = snapshot.opened || snapshot.albums.length <= 1
    drawerToggleBtn.hidden = snapshot.albums.length <= 1
    if (snapshot.albums.length > 1) {
      albumCounterEl.textContent = `${snapshot.albumIndex + 1} / ${snapshot.albums.length}`
    }

    const playLabel = snapshot.playing ? words.pause : words.play
    playBtn.setAttribute('aria-label', playLabel)
    playBtn.title = `${playLabel} (Space)`
    setButtonIcon(playBtn, snapshot.playing ? 'pause' : 'play')
    playBtn.disabled = !snapshot.opened || snapshot.tracks.length === 0
    prevBtn.disabled = !snapshot.opened || snapshot.tracks.length === 0
    nextBtn.disabled = !snapshot.opened || snapshot.tracks.length === 0
    viewsWrap.hidden = snapshot.opened || !album
    updateViewButtons()
    updateStyleButtons(snapshot)
    updateDiscButtons(snapshot)
    updateFolderUi(snapshot)

    noticeEl.hidden = !snapshot.notice
    noticeEl.textContent = snapshot.notice
    updateShelf(snapshot)
    requestRender()
  }

  /** @param {any} [imageOverride] */
  async function ensureList(imageOverride) {
    const snapshot = flow.snapshot()
    const artAlbum = flow.artAlbum()
    if (!artAlbum || !snapshot.opened || !stage) return
    const discCounts = flow.discCounts()
    const image = imageOverride !== undefined ? imageOverride : (coverCache.get(artAlbum.id) ?? null)
    const nextKey = `${artAlbum.id}:${snapshot.tracks.length}:${discCounts.join(',')}:${coverVersion}:${image ? 'img' : 'blank'}`
    if (listMade && listInk && listKey === nextKey) return
    try {
      const made = renderLocalList(
        artAlbum,
        flow.listTitles(),
        image,
        1408,
        flow.quietIndexes(),
        discCounts
      )
      const ink = createMaskTexture(listMaskPixels(made), stage.anisotropy)
      flow.setListLengths(made.lengths)
      listInk?.dispose?.()
      listMade = made
      listInk = ink
      listKey = nextKey
    } catch (error) {
      flow.setNotice(`Track list could not be painted: ${errMsg(error)}`)
    }
    render(flow.snapshot())
  }

  async function syncActiveVisuals() {
    const artAlbum = flow.artAlbum()
    if (!stage || !artAlbum) return
    const gen = ++visualGeneration
    const image = await loadCoverForAlbum(artAlbum)
    if (disposed || gen !== visualGeneration || flow.snapshot().album?.id !== artAlbum.id) return
    try {
      buildSkinForAlbum(artAlbum, image, { discPart: flow.activeDiscPart() })
    } catch (error) {
      flow.setNotice(`Case art could not be painted: ${errMsg(error)}`)
    }
    if (disposed || gen !== visualGeneration || flow.snapshot().album?.id !== artAlbum.id) return
    if (flow.snapshot().opened) {
      await ensureList(image)
    }
    updateShelf(flow.snapshot())
    requestRender()
  }

  async function openCase() {
    flow.openCase()
    await ensureList()
  }

  /** @param {string} albumId @param {{ open?: boolean }} [opts] */
  async function switchAlbum(albumId, { open = false } = {}) {
    await flow.selectAlbum(albumId, { open })
    await syncActiveVisuals()
  }

  /** @param {number} delta */
  async function stepAlbum(delta) {
    await flow.stepAlbum(delta, { open: flow.snapshot().opened })
    await syncActiveVisuals()
  }

  /** @param {number} index */
  async function jumpAlbum(index) {
    await flow.jumpAlbum(index, { open: flow.snapshot().opened })
    await syncActiveVisuals()
  }

  /** @param {any} next */
  async function finishLibrarySwitch(next) {
    clearCoverCache()
    visualGeneration++
    disposeAllSkins()
    disc.spin = 0
    disc.spin2 = 0
    disc.whirl = 0
    hinge.leaf = 0
    hoverRow = -1
    shelfScroll.pos = 0
    shelfScroll.goal = 0
    shelfScroll.vel = 0
    suppressVisualSync = false
    if (next.config?.status === 'ready') setFolderPanelOpen(false)
    await syncActiveVisuals()
    warmShelfCovers(next.albums)
  }

  /** @param {unknown} rawPath */
  async function handleApplyFolder(rawPath) {
    if (folderBusy || !bridge) return
    const trimmed = String(rawPath ?? '').trim()
    if (!trimmed) {
      flow.setNotice('Enter a local folder path.')
      return
    }
    folderBusy = true
    suppressVisualSync = true
    render(flow.snapshot())
    try {
      const next = await flow.setFolder(trimmed)
      await finishLibrarySwitch(next)
    } catch (error) {
      suppressVisualSync = false
      flow.setNotice(mapFolderError(error))
    } finally {
      suppressVisualSync = false
      folderBusy = false
      if (!disposed) render(flow.snapshot())
    }
  }

  async function handlePickFolder() {
    if (folderBusy || !bridge) return
    folderBusy = true
    suppressVisualSync = true
    render(flow.snapshot())
    try {
      const result = await flow.pickFolder()
      if (result.cancelled) {
        suppressVisualSync = false
        return
      }
      await finishLibrarySwitch(result.snapshot)
    } catch (error) {
      suppressVisualSync = false
      flow.setNotice(mapFolderError(error))
    } finally {
      suppressVisualSync = false
      folderBusy = false
      if (!disposed) render(flow.snapshot())
    }
  }

  async function handleResetFolder() {
    if (folderBusy || !bridge) return
    folderBusy = true
    suppressVisualSync = true
    render(flow.snapshot())
    try {
      const next = await flow.resetFolder()
      setFolderPanelOpen(false)
      await finishLibrarySwitch(next)
    } catch (error) {
      suppressVisualSync = false
      flow.setNotice(`Could not reset library: ${errMsg(error)}`)
    } finally {
      suppressVisualSync = false
      folderBusy = false
      if (!disposed) render(flow.snapshot())
    }
  }

  const isDocHidden = () => Boolean(globalThis.document?.hidden)

  function requestRender() {
    if (disposed || rafId !== 0 || isDocHidden()) return
    rafId = window.requestAnimationFrame(frame)
  }

  /** @param {any[]} rows @param {number} index */
  function rowRect(rows, index) {
    return index >= 0 && index < rows.length ? rows[index] : null
  }

  /** @param {any} snapshot */
  function listOf(snapshot) {
    const rows = snapshot.layout.rows
    const playingRow = snapshot.playingAlbumId === snapshot.album?.id
      ? flow.rowOfTrack(snapshot.playingTrackId)
      : -1
    const selectedRow = snapshot.selectedIndex
    const lit = [
      { rect: rowRect(rows, playingRow >= 0 ? playingRow : selectedRow), amount: 1 },
      { rect: rowRect(rows, playingRow >= 0 && selectedRow !== playingRow ? selectedRow : -1), amount: 1 },
      { rect: rowRect(rows, hoverRow), amount: hoverRow >= 0 ? 1 : 0 }
    ]
    return {
      ink: listInk,
      vivid: listMade.vivid,
      lit,
      mark: hoverRow >= 0 ? 1 : 0
    }
  }

  /** @param {number} dt */
  function stepViewMix(dt) {
    viewElapsed = Math.min(4, viewElapsed + dt)
    if (reducedMotion) {
      const changed = mix[currentViewId] !== 1
      mix = only(currentViewId)
      mixSpeed = only()
      return changed
    }
    const goal = only(currentViewId)
    let far = 0
    const next = { ...mix }
    for (const { id } of VIEWS) {
      ;[next[id], mixSpeed[id]] = pull(mix[id], mixSpeed[id], goal[id], dt)
      far = Math.max(far, Math.abs(next[id] - goal[id]), Math.abs(mixSpeed[id]))
    }
    if (far < 0.0006) {
      mix = goal
      mixSpeed = only()
      return false
    }
    mix = next
    return true
  }

  /** @param {number} dt */
  function stepTurn(dt) {
    if (pointer.down && pointer.mode === 'turn') return false
    if (reducedMotion) {
      const moved = turn.yaw !== 0 || turn.pitch !== 0
      turn.yaw = 0; turn.pitch = 0; turn.dyaw = 0; turn.dpitch = 0
      return moved
    }
    if (Math.abs(turn.yaw) < 0.0005 && Math.abs(turn.pitch) < 0.0005 && Math.abs(turn.dyaw) < 0.001 && Math.abs(turn.dpitch) < 0.001) {
      turn.yaw = 0; turn.pitch = 0; turn.dyaw = 0; turn.dpitch = 0
      return false
    }
    ;[turn.yaw, turn.dyaw] = pull(turn.yaw, turn.dyaw, 0, dt)
    ;[turn.pitch, turn.dpitch] = pull(turn.pitch, turn.dpitch, 0, dt)
    return true
  }

  /** @param {number} dt */
  function stepShelfScroll(dt) {
    if (pointer.down && pointer.mode === 'shelf') return false
    if (reducedMotion) {
      const moved = shelfScroll.pos !== shelfScroll.goal
      shelfScroll.pos = shelfScroll.goal
      shelfScroll.vel = 0
      return moved
    }
    if (Math.abs(shelfScroll.pos - shelfScroll.goal) < 0.001 && Math.abs(shelfScroll.vel) < 0.002) {
      shelfScroll.pos = shelfScroll.goal
      shelfScroll.vel = 0
      return false
    }
    ;[shelfScroll.pos, shelfScroll.vel] = pull(shelfScroll.pos, shelfScroll.vel, shelfScroll.goal, dt)
    return true
  }

  const turnQuat = new Quaternion()
  const turnEuler = new Euler()

  /** @param {number} nowMs */
  function frame(nowMs) {
    rafId = 0
    if (disposed) return
    const dt = lastFrameMs > 0 ? Math.min(0.05, Math.max(0, (nowMs - lastFrameMs) / 1000)) : 1 / 60
    lastFrameMs = nowMs
    const snapshot = flow.snapshot()

    const openGoal = snapshot.opened ? 1 : 0
    const leafGoal = snapshot.opened && snapshot.album?.discs === 2 && snapshot.activeDiscIndex === 1 ? 1 : 0
    if (reducedMotion) {
      hinge.open = openGoal
      hinge.leaf = leafGoal
    } else {
      hinge.open = toward(hinge.open, openGoal, 7.5, dt)
      hinge.leaf = toward(hinge.leaf, leafGoal, 7.5, dt)
    }

    let moving = hinge.open !== openGoal || hinge.leaf !== leafGoal
    moving = stepViewMix(dt) || moving
    moving = stepTurn(dt) || moving
    moving = stepShelfScroll(dt) || moving

    if (scratch) {
      const isSecondDisc = snapshot.album?.discs === 2 && snapshot.activeDiscIndex === 1
      const target = isSecondDisc ? { spin: disc.spin2, whirl: disc.whirl } : { spin: disc.spin, whirl: disc.whirl }
      if (scratch.follow(target, dt)) {
        if (isSecondDisc) disc.spin2 = target.spin
        else disc.spin = target.spin
        disc.whirl = target.whirl
      }
    }

    const volumeShowing = nowMs < gaugeUi.volumeUntil
    if (volumeShowing) moving = true

    if (stage && snapshot.album && !stage.isLost()) {
      const rect = stageEl.getBoundingClientRect()
      const width = Math.max(1, rect.width)
      const height = Math.max(1, rect.height)
      stage.resize(width, height)
      const aspect = width / height
      const activeSkin = skinCache.get(snapshot.album.id)?.skin ?? null

      if (snapshot.opened && activeSkin) {
        const pose = openFrame(aspect, hinge.open)
        const pos = playerProxy.position()
        const hasPos = Boolean(pos && pos.of > 0 && snapshot.playingAlbumId === snapshot.album.id)
        const trackFrac = gaugeUi.ringDragging
          ? gaugeUi.ringTurn
          : (hasPos ? Math.max(0, Math.min(1, pos.at / pos.of)) : 0)
        const trackShows = hasPos && hinge.open > 0.5
          ? (gaugeUi.ringDragging || gaugeUi.ringHover ? 1 : 0.55) * hinge.open
          : 0
        const volumeFrac = sound.muted ? 0 : sound.level
        const volumeShows = volumeShowing && hinge.open > 0.5 ? 0.9 * hinge.open : 0
        const gauge = trackShows + volumeShows > 0
          ? { track: trackFrac, trackShows, volume: volumeFrac, volumeShows }
          : undefined
        const list = listInk && listMade ? listOf(snapshot) : null
        const placedCase = {
          album: snapshot.album.id,
          position: pose.position,
          quaternion: pose.quaternion,
          pivot: pose.pivot,
          open: pose.open,
          tall: pose.tall,
          spin: disc.spin,
          spin2: disc.spin2,
          double: snapshot.album.discs === 2,
          leaf: hinge.leaf,
          playing: snapshot.activeDiscIndex,
          focus: 0,
          skin: activeSkin,
          list,
          gauge
        }
        lastPlaced = [placedCase]
        lastOpenPlaced = placedCase
        stage.draw(lastPlaced, {
          fov: pose.lens,
          wide: pose.wide,
          fade: 1,
          close: 1,
          bend: 1,
          dim: 0,
          flat: 0,
          zoom: { z: 1, x: 0, y: 0 },
          live: moving
        })
      } else if (activeSkin) {
        const view = viewOf(currentViewId)
        const framing = sidebarShelfFrame(mix, aspect, { light: Boolean(stage.modest) })
        const fov = framing.fov
        const [before, after] = neighborRange(view, Boolean(stage.modest), snapshot.albums.length)
        const centerSlot = Math.round(shelfScroll.pos)
        const cases = []
        const keepIds = new Set([snapshot.album.id])

        for (let offset = -before; offset <= after; offset++) {
          const slot = centerSlot + offset
          const idx = albumAt(slot, snapshot.albums.length)
          const entryAlbum = snapshot.albums[idx]
          if (!entryAlbum) continue
          keepIds.add(entryAlbum.id)
          const entrySkin = skinCache.get(entryAlbum.id)?.skin ?? null
          if (!entrySkin) {
            requestNeighborSkin(entryAlbum)
            continue
          }
          const relativeOffset = slot - shelfScroll.pos
          const pose = poseBetween(mix, relativeOffset, viewElapsed, fov, {
            chance: chanceOf(entryAlbum.id),
            slot,
            side: 0,
            light: Boolean(stage.modest),
            wider: 1
          })
          const quaternion = pose.quaternion.clone()
          if (offset === 0 && (turn.yaw !== 0 || turn.pitch !== 0)) {
            turnEuler.set(turn.pitch, turn.yaw, 0, 'YXZ')
            turnQuat.setFromEuler(turnEuler)
            quaternion.multiply(turnQuat)
          }
          cases.push({
            album: entryAlbum.id,
            slot,
            position: pose.position,
            quaternion,
            pivot: 0,
            open: 0,
            tall: false,
            spin: 0,
            spin2: 0,
            double: entryAlbum.discs === 2,
            leaf: 0,
            playing: 0,
            focus: offset === 0 ? 0.55 : 0,
            skin: entrySkin
          })
        }
        trimSkinCache(keepIds)
        // Far-to-near ordering so closer clear plastic refracts cases behind it.
        cases.sort((a, b) => b.position.lengthSq() - a.position.lengthSq())
        lastPlaced = cases
        lastOpenPlaced = null
        stage.draw(cases, {
          fov,
          wide: framing.wide,
          fade: 1,
          close: 0,
          bend: 0,
          dim: view.dim ?? 0,
          flat: 'flat' in view && view.flat ? 1 : 0,
          zoom: { z: 1, x: 0, y: framing.zoomY },
          slide: framing.slide,
          live: moving
        })
      }
    }

    if ((moving || snapshot.playing || gaugeUi.ringDragging) && !disposed && !isDocHidden()) {
      rafId = window.requestAnimationFrame(frame)
    } else {
      lastFrameMs = 0
    }
  }

  // --- Pointer & Keyboard Interactions -----------------------------------------------------------
  /** @param {PointerEvent} event */
  const localXY = (event) => {
    const rect = stageEl.getBoundingClientRect()
    return { x: event.clientX - rect.left, y: event.clientY - rect.top, width: rect.width, height: rect.height }
  }

  /** @param {PointerEvent} event */
  const listPoint = (event) => {
    if (!stage || !flow.snapshot().opened || !lastOpenPlaced) return null
    const { x, y } = localXY(event)
    return stage.onList(lastOpenPlaced, x, y)
  }

  /** @param {PointerEvent} event */
  const discRingHit = (event) => {
    if (!stage || !flow.snapshot().opened || !lastOpenPlaced) return null
    const { x, y } = localXY(event)
    const slack = event.pointerType === 'touch' ? 1.15 : 0.65
    return stage.roundDisc(lastOpenPlaced, x, y, flow.snapshot().activeDiscIndex, slack)
  }

  /** @param {PointerEvent} event */
  const onStagePointerDown = (event) => {
    if (!event.isPrimary || event.button !== 0 || !stage) return
    const snapshot = flow.snapshot()
    if (!snapshot.album) return
    pointer.down = true
    pointer.id = event.pointerId
    pointer.startX = pointer.lastX = event.clientX
    pointer.startY = pointer.lastY = event.clientY
    pointer.moved = false
    pointer.mode = 'none'

    if (snapshot.opened) {
      // Ring-bead drag-to-seek when pointer lands on the outer progress ring.
      const hit = discRingHit(event)
      const pos = playerProxy.position()
      if (hit?.near && pos && pos.of > 0 && snapshot.playingAlbumId === snapshot.album.id) {
        pointer.mode = 'ring'
        gaugeUi.ringDragging = true
        gaugeUi.ringTurn = hit.turn
        canvas.setPointerCapture?.(event.pointerId)
        requestRender()
      }
      return
    }

    // Closed shelf: drag horizontally to browse (if multi-album) or drag to turn the focused case.
    pointer.mode = snapshot.albums.length > 1 && !event.shiftKey ? 'shelf' : 'turn'
    canvas.setPointerCapture?.(event.pointerId)
  }

  /** @param {PointerEvent} event */
  const onStagePointerMove = (event) => {
    const snapshot = flow.snapshot()
    if (pointer.down && event.pointerId === pointer.id) {
      const dx = event.clientX - pointer.lastX
      const dy = event.clientY - pointer.lastY
      pointer.lastX = event.clientX
      pointer.lastY = event.clientY
      if (!pointer.moved && Math.hypot(event.clientX - pointer.startX, event.clientY - pointer.startY) > DRAG_THRESHOLD_PX) {
        pointer.moved = true
        if (pointer.mode === 'shelf' && Math.abs(event.clientY - pointer.startY) > Math.abs(event.clientX - pointer.startX) * 1.35) {
          pointer.mode = 'turn'
        }
      }
      if (pointer.mode === 'ring') {
        const hit = discRingHit(event)
        if (hit) {
          gaugeUi.ringTurn = hit.turn
          requestRender()
        }
        return
      }
      if (pointer.moved && pointer.mode === 'shelf' && snapshot.albums.length > 1) {
        const width = Math.max(120, stageEl.getBoundingClientRect().width)
        shelfScroll.pos -= (dx / width) * 2.4
        shelfScroll.goal = shelfScroll.pos
        requestRender()
        return
      }
      if (pointer.moved && pointer.mode === 'turn') {
        turn.yaw = Math.max(-0.9, Math.min(0.9, turn.yaw + dx * 0.01))
        turn.pitch = Math.max(-0.45, Math.min(0.45, turn.pitch + dy * 0.008))
        requestRender()
        return
      }
      return
    }

    if (event.pointerType === 'touch' || !stage) return
    if (!snapshot.opened) return

    const at = listPoint(event)
    const row = at ? flow.rowAtPoint(at, false) : -1
    if (row !== hoverRow) {
      hoverRow = row
      requestRender()
    }
    const ringHit = row < 0 ? discRingHit(event) : null
    const pos = playerProxy.position()
    const nextHover = Boolean(ringHit?.near && pos && pos.of > 0 && snapshot.playingAlbumId === snapshot.album?.id)
    if (nextHover !== gaugeUi.ringHover) {
      gaugeUi.ringHover = nextHover
      requestRender()
    }
    if (row >= 0) canvas.style.cursor = 'pointer'
    else if (nextHover) canvas.style.cursor = 'ew-resize'
    else if (canvas.style.cursor === 'pointer' || canvas.style.cursor === 'ew-resize') canvas.style.cursor = ''
  }

  const onStagePointerLeave = () => {
    if (hoverRow !== -1 || gaugeUi.ringHover) {
      hoverRow = -1
      gaugeUi.ringHover = false
      requestRender()
    }
    if (!pointer.down) canvas.style.cursor = ''
  }

  /** @param {PointerEvent} event @param {boolean} [cancelled] */
  const finishPointer = (event, cancelled = false) => {
    const snapshot = flow.snapshot()
    const wasDown = pointer.down && event.pointerId === pointer.id
    const wasMode = pointer.mode
    const wasMoved = pointer.moved
    if (wasDown) {
      pointer.down = false
      pointer.mode = 'none'
      pointer.id = -1
      pointer.moved = false
    }

    if (wasMode === 'ring') {
      gaugeUi.ringDragging = false
      if (!cancelled) {
        const pos = playerProxy.position()
        if (pos && pos.of > 0) void flow.seekTo(gaugeUi.ringTurn * pos.of)
      }
      requestRender()
      return
    }

    if (wasMode === 'turn') {
      requestRender()
      if (wasMoved || cancelled) return
    }

    if (wasMode === 'shelf' && wasMoved) {
      const targetSlot = Math.round(shelfScroll.pos)
      shelfScroll.goal = targetSlot
      if (snapshot.albums.length > 1) {
        const idx = albumAt(targetSlot, snapshot.albums.length)
        if (idx !== snapshot.albumIndex) void switchAlbum(snapshot.albums[idx].id, { open: false })
      }
      requestRender()
      return
    }

    if (cancelled || !snapshot.album) return

    if (!snapshot.opened) {
      // Closed shelf click: clicking a neighbor scrolls to it; clicking the focused case opens it.
      if (stage && lastPlaced.length > 1) {
        const { x, y } = localXY(event)
        const picked = stage.pick(lastPlaced, x, y)
        if (picked >= 0 && lastPlaced[picked] && lastPlaced[picked].album !== snapshot.album.id) {
          void switchAlbum(lastPlaced[picked].album, { open: false })
          return
        }
      }
      void openCase()
      return
    }

    // Open case click:
    // 1. Single-click lid track -> play immediately (authentic OG Shelfworn).
    const at = listPoint(event)
    if (at) {
      const row = flow.selectRow(at, event.pointerType === 'touch')
      if (row >= 0) void flow.playIndex(row)
      return
    }
    // 2. Single-click disc face when stopped/paused -> play or resume that disc.
    if (stage && lastOpenPlaced && !snapshot.playing) {
      const { x, y } = localXY(event)
      const which = stage.discUnder(lastOpenPlaced, x, y)
      if (which >= 0) {
        void flow.playDisc(which)
      }
    }
  }

  /** @param {PointerEvent} event */
  const onStagePointerUp = (event) => finishPointer(event, false)
  /** @param {PointerEvent} event */
  const onStagePointerCancel = (event) => finishPointer(event, true)

  /** @param {WheelEvent} event */
  const onStageWheel = (event) => {
    const snapshot = flow.snapshot()
    if (!snapshot.album) return
    if (snapshot.opened) {
      event.preventDefault()
      const step = event.deltaY < 0 ? VOLUME_STEP : -VOLUME_STEP
      applyVolume(sound.level + step)
      return
    }
    if (snapshot.albums.length <= 1) return
    event.preventDefault()
    const delta = Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY
    if (delta === 0) return
    void stepAlbum(delta > 0 ? 1 : -1)
  }

  /** @param {KeyboardEvent} event */
  const onStageKeyDown = (event) => {
    const snapshot = flow.snapshot()
    if (!snapshot.album) return

    // Global shelf & playback shortcuts
    const lower = event.key.toLowerCase()
    if (lower === 'm') {
      event.preventDefault()
      toggleMute()
      return
    }
    if (lower === 's') {
      event.preventDefault()
      flow.cycleOrder()
      return
    }
    if (!snapshot.opened && /^[1-6]$/.test(event.key)) {
      const view = VIEWS[Number(event.key) - 1]
      if (view) {
        event.preventDefault()
        selectView(view.id)
      }
      return
    }

    if (!snapshot.opened) {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault()
        void openCase()
      } else if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
        event.preventDefault()
        void stepAlbum(event.key === 'ArrowRight' ? 1 : -1)
      } else if (event.key === 'Home') {
        event.preventDefault()
        void jumpAlbum(0)
      } else if (event.key === 'End') {
        event.preventDefault()
        void jumpAlbum(snapshot.albums.length - 1)
      } else if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
        event.preventDefault()
        applyVolume(sound.level + (event.key === 'ArrowUp' ? VOLUME_STEP : -VOLUME_STEP))
      }
      return
    }

    if (event.key === 'Escape') {
      event.preventDefault()
      flow.closeCase()
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      if (event.altKey) {
        applyVolume(sound.level + (event.key === 'ArrowUp' ? VOLUME_STEP : -VOLUME_STEP))
      } else {
        flow.stepSelection(event.key === 'ArrowDown' ? 1 : -1)
      }
    } else if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      event.preventDefault()
      void flow.seekBy(event.key === 'ArrowRight' ? SEEK_STEP_SECONDS : -SEEK_STEP_SECONDS)
    } else if (event.key === ',') {
      event.preventDefault()
      void flow.skip(-1)
    } else if (event.key === '.') {
      event.preventDefault()
      void flow.skip(1)
    } else if (event.key === 'Enter') {
      event.preventDefault()
      void flow.playSelected()
    } else if (event.key === ' ') {
      event.preventDefault()
      void flow.playOrPause()
    }
  }

  const onDrawerToggleClick = () => { setDrawerOpen(!drawerOpen) }
  const onFolderToggleClick = () => { setFolderPanelOpen(!folderPanelOpen) }
  const onBrowseFolderClick = () => { void handlePickFolder() }
  /** @param {SubmitEvent} event */
  const onFolderSubmit = (event) => {
    event.preventDefault()
    void handleApplyFolder(folderInput.value)
  }
  const onFolderResetClick = () => { void handleResetFolder() }
  const onPrevAlbumClick = () => { void stepAlbum(-1) }
  const onNextAlbumClick = () => { void stepAlbum(1) }
  const onSortClick = () => { flow.cycleOrder() }
  const onSkinClick = () => { toggleSkin() }
  const onOpenClick = () => {
    if (flow.snapshot().opened) flow.closeCase()
    else void openCase()
  }
  const onPlayClick = () => { void flow.playOrPause() }
  const onPrevClick = () => { void flow.skip(-1) }
  const onNextClick = () => { void flow.skip(1) }
  const onMuteClick = () => { toggleMute() }
  const onVolumeInput = () => { applyVolume(Number(volumeSlider.value) / 100) }
  const onMotionChange = () => {
    reducedMotion = Boolean(reducedQuery?.matches)
    requestRender()
  }

  drawerToggleBtn.addEventListener('click', onDrawerToggleClick)
  folderToggleBtn.addEventListener('click', onFolderToggleClick)
  browseFolderBtn.addEventListener('click', onBrowseFolderClick)
  folderForm.addEventListener('submit', onFolderSubmit)
  resetFolderBtn.addEventListener('click', onFolderResetClick)
  prevAlbumBtn.addEventListener('click', onPrevAlbumClick)
  nextAlbumBtn.addEventListener('click', onNextAlbumClick)
  sortBtn.addEventListener('click', onSortClick)
  skinBtn.addEventListener('click', onSkinClick)
  openBtn.addEventListener('click', onOpenClick)
  playBtn.addEventListener('click', onPlayClick)
  prevBtn.addEventListener('click', onPrevClick)
  nextBtn.addEventListener('click', onNextClick)
  muteBtn.addEventListener('click', onMuteClick)
  volumeSlider.addEventListener('input', onVolumeInput)
  stageEl.addEventListener('keydown', onStageKeyDown)
  stageEl.addEventListener('pointerdown', onStagePointerDown)
  stageEl.addEventListener('pointermove', onStagePointerMove)
  stageEl.addEventListener('pointerleave', onStagePointerLeave)
  stageEl.addEventListener('pointerup', onStagePointerUp)
  stageEl.addEventListener('pointercancel', onStagePointerCancel)
  stageEl.addEventListener('wheel', onStageWheel, { passive: false })
  reducedQuery?.addEventListener?.('change', onMotionChange)

  // --- Boot ---------------------------------------------------------------------------------------
  if (!bridge) {
    flow.setNotice('Orca plugin bridge is not available in this frame.')
    return { dispose: () => {}, getSnapshot: () => flow.snapshot() }
  }

  const onResize = () => requestRender()
  const resizeObserver = typeof ResizeObserver === 'function'
    ? new ResizeObserver(onResize)
    : null
  resizeObserver?.observe(stageEl)
  window.addEventListener('resize', onResize)

  try {
    const made = createLocalPlayer({
      bridge,
      workerUrl: new URL('./feeder-worker.js', import.meta.url).href,
      reelUrl: new URL('./reel-worklet.js', import.meta.url).href,
      listener: {
        changed(/** @type {any} */ nowPlaying) {
          Object.assign(now, nowPlaying)
          flow.onPlayerChanged(now)
        },
        trouble(/** @type {string} */ what, /** @type {string} */ about, /** @type {string} */ codec) {
          flow.setNotice(mapMediaTrouble(what, about, codec))
        },
        heard() {}
      }
    })
    realPlayer = made.player
    playerHandle = made
    playerProxy.volume(sound.level)
  } catch (error) {
    flow.setNotice(`Audio player unavailable: ${errMsg(error)}`)
  }

  let ready = null
  try {
    ready = await flow.browse()
  } catch (error) {
    flow.setNotice(`Local library could not be read: ${errMsg(error)}`)
  }
  const initialCover = ready?.album ? await loadCoverForAlbum(ready.album) : null
  if (ready && ready.albums.length > 1) warmShelfCovers(ready.albums)

  try {
    stage = await stageFactory(canvas, {
      doubles: true,
      onContextLost: () => {
        stageFailed = 'graphics context lost'
        flow.setNotice('3D case unavailable: graphics context lost')
      },
      onContextRestored: () => {
        stageFailed = ''
        flow.setNotice('')
        requestRender()
      }
    })
    rootEl.dataset.renderer = 'webgl2'
  } catch (error) {
    stageFailed = errMsg(error)
    rootEl.dataset.renderer = 'none'
    flow.setNotice(`3D case unavailable: ${stageFailed}`)
  }

  try {
    if (ready?.album) {
      await ensureSkinAsync(flow.artAlbum(), { discPart: flow.activeDiscPart(), imageOverride: initialCover })
    }
  } catch (error) {
    flow.setNotice(`Case art could not be painted: ${errMsg(error)}`)
  }
  if (needsLidList(flow.snapshot(), stage, listMade)) await ensureList(initialCover)

  // Scratch binding claims only pointers on the sounding disc's face.
  if (stage) {
    scratch = bindLocalScratch(canvas, playerProxy, now, {
      open: () => (lastSnapshot?.opened && lastSnapshot.album
        ? { album: lastSnapshot.album.id, playing: lastSnapshot.activeDiscIndex }
        : null),
      project: (_c, x, y, playing) => {
        if (!lastOpenPlaced) return null
        const rect = canvas.getBoundingClientRect()
        return stage.roundDisc(lastOpenPlaced, x - rect.left, y - rect.top, playing ?? 0) ?? null
      },
      wake: requestRender,
      stop: () => {},
      restful: () => reducedMotion,
      tap: () => { void flow.playOrPause() },
      fingers: { active: () => false, down: () => {} }
    })
  }

  render(flow.snapshot())

  // With whenHidden: "keep", switching away from the sidebar pauses only the 3D rAF loop
  // while Web Audio playback continues cleanly in the background.
  const onVisibilityChange = () => {
    if (disposed) return
    if (isDocHidden()) {
      if (rafId !== 0) {
        window.cancelAnimationFrame(rafId)
        rafId = 0
      }
      lastFrameMs = 0
      return
    }
    lastFrameMs = 0
    render(flow.snapshot())
    requestRender()
  }
  globalThis.document?.addEventListener?.('visibilitychange', onVisibilityChange)

  async function dispose() {
    if (disposed) return
    disposed = true
    visualGeneration++
    clearCoverCache()
    if (rafId !== 0) {
      window.cancelAnimationFrame(rafId)
      rafId = 0
    }
    globalThis.document?.removeEventListener?.('visibilitychange', onVisibilityChange)
    reducedQuery?.removeEventListener?.('change', onMotionChange)
    resizeObserver?.disconnect()
    window.removeEventListener('resize', onResize)
    drawerToggleBtn.removeEventListener('click', onDrawerToggleClick)
    folderToggleBtn.removeEventListener('click', onFolderToggleClick)
    browseFolderBtn.removeEventListener('click', onBrowseFolderClick)
    folderForm.removeEventListener('submit', onFolderSubmit)
    resetFolderBtn.removeEventListener('click', onFolderResetClick)
    prevAlbumBtn.removeEventListener('click', onPrevAlbumClick)
    nextAlbumBtn.removeEventListener('click', onNextAlbumClick)
    sortBtn.removeEventListener('click', onSortClick)
    skinBtn.removeEventListener('click', onSkinClick)
    openBtn.removeEventListener('click', onOpenClick)
    playBtn.removeEventListener('click', onPlayClick)
    prevBtn.removeEventListener('click', onPrevClick)
    nextBtn.removeEventListener('click', onNextClick)
    muteBtn.removeEventListener('click', onMuteClick)
    volumeSlider.removeEventListener('input', onVolumeInput)
    stageEl.removeEventListener('keydown', onStageKeyDown)
    stageEl.removeEventListener('pointerdown', onStagePointerDown)
    stageEl.removeEventListener('pointermove', onStagePointerMove)
    stageEl.removeEventListener('pointerleave', onStagePointerLeave)
    stageEl.removeEventListener('pointerup', onStagePointerUp)
    stageEl.removeEventListener('pointercancel', onStagePointerCancel)
    stageEl.removeEventListener('wheel', onStageWheel)
    window.removeEventListener('pagehide', dispose)
    window.removeEventListener('beforeunload', dispose)
    disposeHolidayCard()
    scratch?.destroy()
    scratch = null
    try {
      await playerHandle?.dispose?.()
    } catch {
      // page unloading
    }
    playerHandle = null
    realPlayer = null
    stage?.dispose()
    stage = null
    disposeAllSkins()
  }
  window.addEventListener('pagehide', dispose)
  window.addEventListener('beforeunload', dispose)

  return {
    dispose,
    bridge,
    flow,
    switchAlbum,
    selectView,
    toggleSkin,
    applyVolume,
    toggleMute,
    applyFolder: handleApplyFolder,
    pickFolder: handlePickFolder,
    resetFolder: handleResetFolder,
    getSnapshot: () => ({
      ...flow.snapshot(),
      view: currentViewId,
      skin: skinState.get(),
      volume: sound.level,
      muted: sound.muted,
      hinge: hinge.open,
      leaf: hinge.leaf,
      renderer: rootEl.dataset.renderer || 'initializing',
      stageFailed
    })
  }
}

// Auto-mount when loaded by panel/local.html
if (typeof document !== 'undefined') {
  const boot = () => {
    const app = document.getElementById('app')
    if (app) {
      void mountLocalPanel(app).then((handle) => {
        ;(/** @type {any} */ (window)).__shelfwornLocal = handle
      })
    }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot, { once: true })
  else boot()
}
