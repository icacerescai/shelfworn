// Everything the keys do, for a hand on a mouse, a finger, a keyboard, a remote or a controller: first which medium is on
// the shelf, then three lean sections that follow it in a glass sheet, with second levels for fine-tuning video and the
// full controls list. The sheet of a phone is pulled down to close it.
import { CHOICES, KEYS, NAMES } from './video.js'
import { KEYS as HELP_KEYS } from './words.js'
import { keyGroups } from './keys.js'
import { SKINS, getSkin, setSkin, onSkinChange } from './skin.js'
import { createDirectionRepeater, focusNext, watchControllers } from './controller-input.js'
import { CREDIT, GITHUB, PRIVACY, SUPPORT } from './links.js'
import { orderSays, ordersFor } from './order.js'
import { bindPull } from './pull.js'
import { createUpdates } from './updates.js'
import { WORDS as READS } from './reader/words.js'
import { VIEWS } from './views/index.js'

export const SECTIONS = /** @type {const} */ (['shelf', 'look', 'help'])
/** Whether the shelf offers its wear setting: see src/uses.js. */
export const WORN_ROW = true
/** @typedef {(typeof SECTIONS)[number]} Section */
/** @param {number} index @param {number} delta */
export const nextSection = (index, delta) => (index + delta + SECTIONS.length) % SECTIONS.length
/** @param {string} id */
export function controllerLabels(id) {
  if (/054c/i.test(id)) return { left: 'L1', right: 'R1', accept: '✕', back: '○', extra: '□ △', menu: 'Options', view: 'Create', stickLeft: 'L3', stickRight: 'R3' }
  if (/045e/i.test(id)) return { left: 'LB', right: 'RB', accept: 'A', back: 'B', extra: 'X Y', menu: '≡', view: 'View', stickLeft: 'LS', stickRight: 'RS' }
  return { left: 'L', right: 'R', accept: '1', back: '2', extra: '3 4', menu: 'Menu', view: '9', stickLeft: 'L3', stickRight: 'R3' }
}

/**
 * How things are. `covers`: what was said of those of the series in the hand, null with none there; `cream`: whether manga and novels have such paper; `comics`: there can be some; `medium`: what the shelf shows; `collection`: the same, or null when there is nothing to choose; `tastes`: how a page is lit and how its paper sounds; `lyrics`: whether they are shown, null where there are none; `sounds`: something sounds or is paused, and what it is; `place`: seconds of its track.
 * @typedef {{ playing: boolean, sounds: string, place: { at: number, of: number } | null, seeks: boolean, level: number, muted: boolean, video: { preset: string, values: import('./video.js').Values, picked: string | null, shape: boolean }, zoom?: number, zoomed: boolean, canZoomOut?: boolean, canZoomIn?: boolean, full: boolean, canFill: boolean, order: string, view?: string, guides: boolean, touches: boolean, touchLevel: number, lyrics: boolean | null, folders: boolean, comics?: boolean, medium?: import('./order.js').Medium, collection?: string | null, tastes?: { light: number, sound: number }, worn?: import('./uses.js').Worn, reports: boolean, guide?: boolean, language: string, shuffle?: string | null, picks?: boolean, media?: string[], moves?: 'comics' | 'books' | null, covers?: import('./volume/soft.js').Cover | null, cream?: boolean, unopened?: number, remote?: boolean }} Now
 * @typedef {'before' | 'play' | 'after' | 'locate' | 'mute' | 'closer' | 'farther' | 'normal' | 'full' | 'first' | 'groupBefore' | 'groupAfter' | 'last' | 'guides' | 'folders' | 'comicFolders' | 'touches' | 'lyrics' | 'report' | 'quit' | 'tutorial' | 'surprise' | 'move' | 'unopened'} Act
 * @typedef {{ act: Record<Act, () => void>, video: { choose: (preset: import('./video.js').Preset | 'auto') => void, set: (key: keyof import('./video.js').Values, value: string | number) => void }, changeView: (direction: number) => void, lyricsFocus: (direction: number) => boolean, lyricsChoose: () => boolean, gamepad: (action: string) => void, camera: (x: number, y: number, dt: number) => void, seek: (at: number) => void, volume: (level: number) => void, touchVolume: (level: number) => void, order: (by: string) => void, shuffle?: (to: string) => void, view?: (id: string) => void, show?: (what: string) => void, taste?: (which: 'light' | 'sound', level: number) => void, wear?: (to: import('./uses.js').Worn) => void, bind?: (cover: import('./volume/soft.js').Cover) => void, paper?: (cream: boolean) => void, reading?: () => boolean, idle?: () => boolean, speak: (language: string) => void, onOpen?: () => void, onPadChange?: (labels: ReturnType<typeof controllerLabels> | null) => void, now: () => Now }} Page
 */
/** @typedef {typeof import('./words.js').WORDS.en} Words */

/** Drawn here, in a square of 24. @type {Record<string, string>} */
const ICONS = {
  menu: 'M4 7h16M4 12h16M4 17h16',
  help: 'M9.1 9a3.1 3.1 0 0 1 5.9 1.2c0 2.1-3 2.5-3 4.3M12 18.2h.01',
  close: 'M6 6l12 12M18 6L6 18',
  before: 'M18 6v12l-9-6zM6 6v12', after: 'M6 6v12l9-6zM18 6v12', play: 'M8 5.5v13l10.5-6.5z', pause: 'M8.5 5.5v13M15.5 5.5v13',
  locate: 'M12 5a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM12 11a1 1 0 1 0 0 2 1 1 0 0 0 0-2zM12 2v3M12 19v3M2 12h3M19 12h3',
  loud: 'M4 9.5v5h3.5L12 18.5v-13L7.5 9.5zM15.5 9a4.2 4.2 0 0 1 0 6M18 6.5a7.8 7.8 0 0 1 0 11', mute: 'M4 9.5v5h3.5L12 18.5v-13L7.5 9.5zM16 9.5l5 5M21 9.5l-5 5',
  closer: 'M12 6v12M6 12h12', farther: 'M6 12h12',
  normal: 'M5 8V5h3M16 5h3v3M19 16v3h-3M8 19H5v-3M9.5 9.5h5v5h-5z',
  full: 'M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5', small: 'M9 4v5H4M20 9h-5V4M15 20v-5h5M4 15h5v5',
  first: 'M19 6l-7 6 7 6M12 12H20M6 5v14', groupBefore: 'M17 6l-6 6 6 6M10 6l-6 6 6 6',
  groupAfter: 'M7 6l6 6-6 6M14 6l6 6-6 6', last: 'M5 6l7 6-7 6M12 12H4M18 5v14',
  quit: 'M9 4H5v16h4M15 8l4 4-4 4M19 12H9',
  guides: 'M4 18l4.5-12L13 18M5.6 14h5.8M16 8h4M16 12h4M16 16h4',
  folders: 'M3.5 7a1.5 1.5 0 0 1 1.5-1.5h4l2 2.5h8A1.5 1.5 0 0 1 20.5 9.5v8A1.5 1.5 0 0 1 19 19H5a1.5 1.5 0 0 1-1.5-1.5z',
  comicFolders: 'M5 4.5h11a2 2 0 0 1 2 2V20H7a2 2 0 0 1-2-2zM5 18a2 2 0 0 1 2-2h11M8.5 8h6M8.5 11h4',
  unopened: 'M6 3.5h8l4 4V20.5H6zM14 3.5v4h4M12 11v4M12 17.6h.01',
  // Two ways: from one shelf to the other.
  move: 'M5 8h13M14 4l4 4-4 4M19 16H6M10 12l-4 4 4 4',
  keys: 'M3.5 7h17v10h-17zM7 10.5h.01M10.3 10.5h.01M13.7 10.5h.01M17 10.5h.01M8 14h8',
  touches: 'M9 20l-3-5.5a1.5 1.5 0 0 1 2.5-1.6L10 15V7.5a1.5 1.5 0 0 1 3 0V12l4.5 1a2 2 0 0 1 1.5 2v5M7.2 9.5a4.8 4.8 0 1 1 8.6 0',
  still: 'M9 20l-3-5.5a1.5 1.5 0 0 1 2.5-1.6L10 15V7.5a1.5 1.5 0 0 1 3 0V12l4.5 1a2 2 0 0 1 1.5 2v5M16 4l4 4M20 4l-4 4',
  lyrics: 'M4 6h16M4 10.7h11M4 15.4h14M4 20h7',
  report: 'M4 5.5h16v11h-9l-4 3.5v-3.5H4zM12 8.5v3M12 13.8h.01',
  sliders: 'M4 7h10M18 7h2M14 5v4M4 12h4M12 12h8M8 10v4M4 17h12M20 17h0M16 15v4',
  guide: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM10 8.5l6 3.5-6 3.5z',
  update: 'M12 4v11M7.5 10.5L12 15l4.5-4.5M5 19.5h14',
  daily: 'M5 6.5h14V20H5zM5 10.5h14M8.5 4v4M15.5 4v4M9 15l2 2 4-4',
  support: 'M12 20s-7-4.4-7-9.4a4.2 4.2 0 0 1 7-3.1 4.2 4.2 0 0 1 7 3.1c0 5-7 9.4-7 9.4z',
  chevR: 'M9 6l6 6-6 6',
  chevL: 'M15 6l-6 6 6 6',
  // A die, its five dots as rings small enough to be seen as dots.
  surprise: 'M7 4h10a3 3 0 0 1 3 3v10a3 3 0 0 1-3 3H7a3 3 0 0 1-3-3V7a3 3 0 0 1 3-3zM9 8.5a.5.5 0 1 1-1 0 .5.5 0 1 1 1 0M16 8.5a.5.5 0 1 1-1 0 .5.5 0 1 1 1 0M12.5 12a.5.5 0 1 1-1 0 .5.5 0 1 1 1 0M9 15.5a.5.5 0 1 1-1 0 .5.5 0 1 1 1 0M16 15.5a.5.5 0 1 1-1 0 .5.5 0 1 1 1 0'
}
const SOLID = ['play', 'before', 'after']
/** @param {string} name */
export function icon(name) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  svg.setAttribute('viewBox', '0 0 24 24')
  svg.setAttribute('aria-hidden', 'true')
  const path = svg.appendChild(document.createElementNS('http://www.w3.org/2000/svg', 'path'))
  path.setAttribute('d', ICONS[name])
  svg.classList.toggle('solid-icon', SOLID.includes(name))
  return svg
}
const clock = (/** @type {number} */ s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`
const pct = (/** @type {number} */ v, /** @type {string} */ lang) => `${Math.round(v * 100)}${lang === 'es' ? ' %' : '%'}`

/** Pixels a finger goes before it is known where to. */
const SLOP = 8
/**
 * A slider under a finger. The browser takes it to where the finger lands, though it only came to scroll the menu. Here
 * that waits until it is known: sideways it moves, up or down it stays, and a tap takes it there as the finger leaves.
 * To be called before anybody else listens to it.
 * @param {HTMLInputElement} e
 */
function underFinger(e) {
  /** `was`: what it said; `landed`: what the browser made of where the finger came down. @type {{ x: number, y: number, was: string, landed: string | null, goes: 'nowhere' | 'aside' | 'along' } | null} */
  let finger = null
  /** @param {string} value */
  const say = (value) => {
    e.value = value
    e.dispatchEvent(new Event('input', { bubbles: true }))
  }
  e.addEventListener('touchstart', ({ touches: [{ clientX: x, clientY: y }] }) => { finger = { x, y, was: e.value, landed: null, goes: 'nowhere' } }, { passive: true })
  e.addEventListener('touchmove', ({ touches: [{ clientX, clientY }] }) => {
    if (finger?.goes !== 'nowhere') return
    const [across, down] = [Math.abs(clientX - finger.x), Math.abs(clientY - finger.y)]
    if (Math.max(across, down) >= SLOP) finger.goes = across > down ? 'aside' : 'along'
  }, { passive: true })
  // The menu scrolls: the finger is the browser's from here on.
  e.addEventListener('pointercancel', () => {
    if (!finger) return
    const { was, goes } = finger
    if (goes === 'aside') say(was)
    finger.goes = 'along'
  })
  for (const what of ['touchend', 'touchcancel']) {
    e.addEventListener(what, () => {
      const mine = finger
      if (what === 'touchend' && mine?.goes === 'nowhere' && mine.landed !== null) {
        mine.goes = 'aside'
        say(mine.landed)
      }
      setTimeout(() => { if (finger === mine) finger = null }) // the browser says its last word right after this
    }, { passive: true })
  }
  for (const what of ['input', 'change']) {
    e.addEventListener(what, (event) => {
      if (!finger || finger.goes === 'aside') return
      finger.landed ??= e.value
      e.value = finger.was
      event.stopImmediatePropagation()
    })
  }
  return e
}

/** @param {HTMLElement} opener the button that opens it @param {HTMLDialogElement} panel @param {Page} page */
export function createMenu(opener, panel, page) {
  /** @template {keyof HTMLElementTagNameMap} K @param {K} tag @param {string} [cls] @param {...Node} inside */
  const make = (tag, cls = '', ...inside) => {
    const e = document.createElement(tag)
    e.className = cls
    e.append(...inside)
    return e
  }
  /** @type {Map<string, { e: HTMLButtonElement, svg: SVGElement, says: HTMLElement, shape: string }>} */
  const buttons = new Map()
  /** @type {Words} */
  let words
  let timer = 0
  /** Until when to keep checking after an async play/pause/skip button press in the menu. */
  let waitUntil = 0
  let wasPlaying = false
  /** The place is being chosen: it does not follow the music until it is let go. */
  let seeking = false

  /** @param {Act} act @param {string} [cls] @param {...Node} extra */
  const button = (act, cls = 'tbtn', ...extra) => {
    const svg = icon(act === 'mute' ? 'loud' : act)
    const says = make('span')
    const e = make('button', cls, svg, says, ...extra)
    e.dataset.act = act
    e.addEventListener('click', () => {
      if (act === 'play' || act === 'before' || act === 'after') waitUntil = performance.now() + 5000
      page.act[act]()
      draw()
    })
    buttons.set(act, { e, svg, says, shape: '' })
    return e
  }
  const slider = (/** @type {number} */ max, /** @type {number} */ step) => underFinger(Object.assign(make('input'), { type: 'range', min: '0', max: String(max), step: String(step) }))
  const [at, of] = [make('span', 'time'), make('span', 'time')]
  const place = slider(1, 0.001)
  const level = slider(1, 0.01)
  const volSays = make('span', 'time')
  const touchLevel = slider(1, 0.01)
  const touchSays = make('span', 'time')
  touchLevel.addEventListener('input', () => { page.touchVolume(Number(touchLevel.value)); draw() })
  place.addEventListener('input', () => {
    seeking = true
    at.textContent = clock(Number(place.value) * (page.now().place?.of ?? 0))
  })
  place.addEventListener('change', () => {
    seeking = false
    const { place: was } = page.now()
    if (was) page.seek(Number(place.value) * was.of)
  })
  level.addEventListener('input', () => {
    page.volume(Number(level.value))
    draw()
  })

  /** Whether a coarse touch screen is in use without a gamepad: avoid forcing focus rings on tap. */
  const isTouchOnly = () => typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches && !document.body.classList.contains('controller-connected')

  /** One of a few. @param {string[]} keys @param {(key: string) => void} act */
  const choice = (keys, act) => {
    const row = make('div', 'choice', ...keys.map((key) => {
      const e = make('button', '', make('span'))
      e.dataset.key = key
      e.addEventListener('click', (event) => {
        if (!isTouchOnly() || event.detail === 0) e.focus({ preventScroll: true })
        else e.blur()
        act(key)
        draw()
      })
      return e
    }))
    row.setAttribute('role', 'group')
    return row
  }

  // --- Tabs & sections -------------------------------------------------------------------------------
  const [main, look, help] = ['main', 'appearance', 'menu-help'].map((name) => make('div', name))
  const pages = [main, look, help]
  const content = make('div', 'menu-pages', ...pages)
  let section = 0
  /** @type {'video' | 'controls' | null} */
  let subView = null

  const tabs = make('nav', 'sections')
  const previous = make('button', 'section-arrow')
  const next = make('button', 'section-arrow')
  previous.textContent = '←'
  next.textContent = '→'
  const tabButtons = SECTIONS.map((_name, index) => {
    const tab = make('button', 'section-tab', make('span'))
    tab.addEventListener('click', (event) => select(index, !isTouchOnly() || event.detail === 0))
    return tab
  })
  tabs.append(previous, ...tabButtons, next)

  // --- Level 2 helpers -------------------------------------------------------------------------------
  const lookRoot = make('div', 'look-root')
  const videoFine = make('div', 'sub-page video-fine')
  videoFine.hidden = true
  const helpRoot = make('div', 'help-root')
  const helpControls = make('div', 'sub-page help-controls')
  helpControls.hidden = true

  /** @param {'video' | 'controls'} which @param {HTMLElement} trigger @param {HTMLElement} backButton */
  function enterSub(which, trigger, backButton) {
    subView = which
    if (which === 'video') {
      look.classList.add('in-sub')
      lookRoot.hidden = true
      videoFine.hidden = false
    } else {
      help.classList.add('in-sub')
      helpRoot.hidden = true
      helpControls.hidden = false
    }
    subReturn = trigger
    content.scrollTop = 0
    if (!isTouchOnly()) backButton.focus({ preventScroll: true })
    if (panel.open) draw()
  }
  /** @type {HTMLElement | null} */
  let subReturn = null
  /** @param {boolean} [restoreFocus] */
  function exitSub(restoreFocus = false) {
    if (!subView) return false
    subView = null
    look.classList.remove('in-sub')
    lookRoot.hidden = false
    videoFine.hidden = true
    help.classList.remove('in-sub')
    helpRoot.hidden = false
    helpControls.hidden = true
    content.scrollTop = 0
    const backTo = subReturn
    subReturn = null
    if (restoreFocus && !isTouchOnly()) backTo?.focus({ preventScroll: true })
    if (panel.open) draw()
    return true
  }

  /** @param {number} index @param {boolean} [focus] */
  function select(index, focus = false) {
    exitSub(false)
    section = (index + pages.length) % pages.length
    pages.forEach((p, i) => { p.hidden = i !== section })
    tabButtons.forEach((tab, i) => tab.setAttribute('aria-current', i === section ? 'page' : 'false'))
    if (focus) tabButtons[section].focus()
    else if (isTouchOnly() && document.activeElement instanceof HTMLElement && tabs.contains(document.activeElement)) document.activeElement.blur()
    content.scrollTop = 0
    if (panel.open) draw()
  }
  previous.addEventListener('click', () => select(nextSection(section, -1), true))
  next.addEventListener('click', () => select(nextSection(section, 1), true))

  // --- Section 1: Music ------------------------------------------------------------------------------
  const nowTitle = make('span', 'now-title')
  const nowJumpText = make('span')
  const nowJump = make('span', 'now-jump', icon('locate'), nowJumpText)
  const nowRow = make('button', 'now-row', nowTitle, nowJump)
  nowRow.dataset.act = 'locate'
  nowRow.addEventListener('click', () => {
    page.act.locate()
    draw()
  })
  const seek = make('div', 'line seek-line-row', at, place, of)
  const lyricsBtn = button('lyrics', 'chip wide')
  const transportRow = make('div', 'transport-row', make('div', 'transport-btns', button('before', 'tbtn'), button('play', 'tbtn main-play'), button('after', 'tbtn')), lyricsBtn)
  const volRow = make('div', 'line vol-row', button('mute', 'round'), level, volSays)
  const shuffleLabel = make('p', 'sec-label')
  const shuffle = choice(['off', 'disc', 'all'], (key) => page.shuffle?.(key))
  const shuffleRow = make('div', 'shuffle-row', shuffleLabel, shuffle)
  const surpriseBtn = button('surprise', 'row-action surprise-btn')
  const moveBtn = button('move', 'row-action move-btn')
  const surpriseBlock = make('section', 'surprise-block', surpriseBtn, moveBtn)
  const coversLabel = make('p', 'sec-label')
  const covers = choice(['soft', 'hard', 'auto'], (key) => page.bind?.(/** @type {import('./volume/soft.js').Cover} */ (key)))
  covers.classList.add('cover-choice')
  const coversBlock = make('section', 'covers-block', coversLabel, covers)
  /** What the shelf shows, as last drawn: what is below follows it. @type {import('./order.js').Medium} */
  let medium = 'music'
  const viewLabel = make('p', 'sec-label')
  const views = choice(VIEWS.map(({ id }) => id), (id) => page.view?.(id))
  views.classList.add('view-choice')
  const orderLabel = make('p', 'sec-label')
  const order = choice(['artist', 'album', 'author', 'year', 'recent'], page.order)
  order.classList.add('order-choice')
  const jumpRow = make('div', 'jump-row', button('first', 'jump-btn'), button('groupBefore', 'jump-btn'), button('groupAfter', 'jump-btn'), button('last', 'jump-btn'))
  const guidesState = make('span', 'row-state')
  const guidesBtn = button('guides', 'row-action', guidesState)
  const refresh = make('button', 'row-action refresh-btn')
  refresh.addEventListener('click', () => /** @type {HTMLElement} */ (document.getElementById('fresh')).click())
  const foldersBtn = button('folders', 'row-action', icon('chevR'))
  const comicsBtn = button('comicFolders', 'row-action', icon('chevR'))
  const quitBtn = button('quit', 'row-action quit-btn')
  // What could not be opened is said here, once, and never over the shelf.
  const unopenedBtn = button('unopened', 'row-action unopened-btn', icon('chevR'))

  // With no discs on the shelf, what sounds is one line: what it is, and whether it goes on.
  const miniTitle = make('span', 'now-title')
  const miniPlay = make('button', 'tbtn main-play', icon('pause'))
  miniPlay.dataset.act = 'play'
  miniPlay.addEventListener('click', () => {
    waitUntil = performance.now() + 5000
    page.act.play()
    draw()
  })
  let miniShape = 'pause'
  /** It was playing while the menu was open: the line stays for it to be taken up again. */
  let accompanied = false

  const caseLabel = make('p', 'sec-label')
  const skins = choice([...SKINS], (key) => setSkin(key))

  /** A name, a slider and what it says. @param {HTMLInputElement} input */
  const tasteRow = (input) => {
    const [name, says] = [make('span', 'taste-name'), make('span', 'time')]
    return { name, input, says, e: make('div', 'line taste-row', name, input, says) }
  }
  const tasteRows = /** @type {const} */ (['light', 'sound']).map((which) => {
    const row = tasteRow(slider(1, 0.05))
    row.input.addEventListener('input', () => { page.taste?.(which, Number(row.input.value)); draw() })
    return { which, ...row }
  })

  const wornState = make('span', 'row-state')
  const wornName = make('span')
  const wornSwitch = make('button', 'row-action worn-switch', wornName, wornState)
  const wornRow = tasteRow(slider(1, 0.5))
  const wornNow = () => page.now().worn ?? { on: true, level: 0.5 }
  wornSwitch.addEventListener('click', () => { page.wear?.({ ...wornNow(), on: !wornNow().on }); draw() })
  wornRow.input.addEventListener('input', () => { page.wear?.({ ...wornNow(), level: Number(wornRow.input.value) }); draw() })

  const playBlock = make('section', 'play-block', nowRow, seek, transportRow, shuffleRow, volRow)
  const miniBlock = make('section', 'mini-block', make('div', 'mini-row', miniTitle, miniPlay))
  const caseBlock = make('section', 'case-block', caseLabel, skins)
  const [creamName, creamState] = [make('span'), make('span', 'row-state')]
  const creamSwitch = make('button', 'row-action cream-switch', creamName, creamState)
  creamSwitch.addEventListener('click', () => { page.paper?.(!page.now().cream); draw() })
  const readingBlock = make('section', 'reading-block', ...tasteRows.map((row) => row.e), creamSwitch)
  const wornBlock = make('section', 'worn-block', wornSwitch, wornRow.e)
  const supportRowLabel = make('span')
  const supportRow = Object.assign(make('a', 'row-action support-row', icon('support'), supportRowLabel, icon('chevR')), {
    href: SUPPORT,
    target: '_blank',
    rel: 'noopener noreferrer'
  })
  Object.assign(supportRow.style, { color: 'var(--ash)', textDecoration: 'none', borderRadius: '0.72em', touchAction: 'manipulation', webkitTapHighlightColor: 'transparent' })
  main.append(
    playBlock,
    miniBlock,
    surpriseBlock,
    coversBlock,
    make('section', 'view-block', viewLabel, views),
    make('section', 'shelf-block', orderLabel, order, jumpRow, guidesBtn),
    caseBlock,
    readingBlock,
    wornBlock,
    make('section', 'ends', refresh, unopenedBtn, foldersBtn, comicsBtn, quitBtn),
    make('section', 'support-end', supportRow)
  )

  // --- Section 2: Look & Video (Level 1 + Level 2 Fine-tune) -----------------------------------------
  onSkinChange(() => draw())

  const sizeLabel = make('p', 'sec-label')
  const sizeValue = make('span', 'size-value')
  const sizeOut = button('farther', 'size-step')
  const sizeIn = button('closer', 'size-step')
  const sizeReset = button('normal', 'size-reset')
  const sizeRow = make('div', 'size-row', sizeOut, sizeValue, sizeIn, sizeReset)

  const touchesBtn = button('touches', 'row-action touches-btn', touchSays)
  const touchSliderRow = make('div', 'line touch-slider-row', touchLevel)
  const fullState = make('span', 'row-state')
  const fullBtn = button('full', 'row-action', fullState)

  const videoLabel = make('p', 'sec-label')
  const presets = choice(['auto', ...NAMES], (key) => page.video.choose(/** @type {any} */ (key)))
  presets.dataset.setting = 'preset'
  const says = make('p', 'sounds says')

  const fineTitle = make('span', 'row-title')
  const fineSub = make('span', 'row-sub')
  const fineTrigger = make('button', 'row-action sub-trigger', icon('sliders'), make('span', 'row-text', fineTitle, fineSub), icon('chevR'))
  fineTrigger.dataset.sub = 'video'

  const videoBackTitle = make('span', 'sub-title')
  const videoBackCrumb = make('span', 'sub-crumb')
  const videoBack = make('button', 'sub-back', icon('chevL'), videoBackTitle, videoBackCrumb)
  videoBack.addEventListener('click', () => exitSub(true))
  fineTrigger.addEventListener('click', () => enterSub('video', fineTrigger, videoBack))

  /** @type {Map<string, HTMLElement>} */
  const settings = new Map()
  const pretty = {
    scale: (/** @type {string | number} */ v) => pct(Number(v), page.now().language),
    aa: (/** @type {string | number} */ v) => (Number(v) ? `${v}×` : words.video_off),
    detail: (/** @type {string | number} */ v) => (Number(v) ? String(v) : words.video_all),
    cap: (/** @type {string | number} */ v) => (Number(v) ? String(v) : words.video_screen)
  }
  const saying = (/** @type {string} */ key, /** @type {string | number} */ v) => /** @type {(v: string | number) => string} */ (pretty[/** @type {'scale'} */ (key)] ?? ((x) => words[/** @type {'video_off'} */ (`video_${x}`)]))(v)
  videoFine.append(videoBack)
  for (const key of KEYS) {
    const row = make('div', 'setting', make('span', 'name'), make('span', 'hint'), choice(CHOICES[key].map(String), (value) => page.video.set(key, typeof CHOICES[key][0] === 'number' ? Number(value) : /** @type {any} */ (value))))
    row.dataset.setting = key
    settings.set(key, row)
    videoFine.append(row)
  }
  const videoHint = make('p', 'video-hint')
  let described = ''
  videoFine.append(videoHint)
  const describe = (/** @type {Event} */ event) => {
    const row = event.target instanceof Element ? event.target.closest('.setting') : null
    const text = row?.querySelector('.hint')?.textContent
    if (row instanceof HTMLElement) described = row.dataset.setting ?? ''
    if (text && videoHint.textContent !== text) videoHint.textContent = text
  }
  videoFine.addEventListener('focusin', describe)
  videoFine.addEventListener('mouseover', describe)

  lookRoot.append(
    make('section', 'look-group', sizeLabel, sizeRow),
    make('section', 'look-group', touchesBtn, touchSliderRow, fullBtn),
    make('section', 'look-group video', videoLabel, presets, says, fineTrigger)
  )
  look.append(lookRoot, videoFine)

  // --- Section 3: Help (Level 1 + Level 2 Controls & keys) -------------------------------------------
  const guideTitle = make('span', 'row-title')
  const guideSub = make('span', 'row-sub')
  const guideBtn = make('button', 'row-action guide-btn', icon('guide'), make('span', 'row-text', guideTitle, guideSub), icon('chevR'))
  guideBtn.dataset.act = 'tutorial'
  guideBtn.addEventListener('click', () => {
    panel.close()
    page.act.tutorial?.()
  })

  const controlsTitle = make('span', 'row-title')
  const controlsTrigger = make('button', 'row-action sub-trigger', icon('keys'), make('span', 'row-text', controlsTitle), icon('chevR'))
  controlsTrigger.dataset.sub = 'controls'

  const controlsBackTitle = make('span', 'sub-title')
  const controlsBackCrumb = make('span', 'sub-crumb')
  const controlsBack = make('button', 'sub-back', icon('chevL'), controlsBackTitle, controlsBackCrumb)
  controlsBack.addEventListener('click', () => exitSub(true))
  controlsTrigger.addEventListener('click', () => enterSub('controls', controlsTrigger, controlsBack))

  const langLabel = make('p', 'sec-label')
  const language = choice(['en', 'es'], page.speak)
  language.classList.add('language')
  const reportBtn = button('report', 'row-action', icon('chevR'))
  const updates = createUpdates({ icon, busy() {
    if (page.now().playing) return 'music'
    if (page.reading?.()) return 'book'
    // Another question, the menu, the tutorial, the drawing of the start, a case in the hand.
    return document.querySelector('dialog[open], #tutorial:not([hidden]), #signature') || !page.idle?.() ? 'other' : null
  } })

  /** A page outside, in the browser. @param {string} href @param {string} text */
  const outside = (href, text = '') => Object.assign(make('a'), { href, target: '_blank', rel: 'noopener noreferrer', textContent: text })
  const about = make('p', 'help-intro about-line')
  const github = outside(GITHUB, 'GitHub')
  const privacy = outside(PRIVACY)
  const support = make('p', 'help-intro support-line')
  const supportLink = outside(SUPPORT)
  const credit = make('p', 'help-intro credit-line')
  const creditLink = outside(CREDIT, 'yi.xiang')

  const helpIntro = make('p', 'help-intro')
  const helpController = make('p', 'help-intro')
  helpController.hidden = true
  const helpViews = make('p', 'help-intro')
  const helpKeys = make('div', 'menu-keys')

  helpRoot.append(
    make('section', 'help-top', guideBtn, controlsTrigger),
    make('section', 'help-mid', langLabel, language, reportBtn, ...updates.rows),
    make('section', 'about-foot', about, support, credit)
  )
  helpControls.append(controlsBack, helpIntro, helpController, helpViews, helpKeys)
  help.append(helpRoot, helpControls)

  select(0)

  // --- The head: the bar it is pulled by, the medium, and the sections -----------------------------------
  const shows = choice(['all', 'music', 'comics', 'books'], (key) => page.show?.(key))
  shows.classList.add('shows')
  const bar = make('div', 'sheet-bar')
  bar.setAttribute('aria-hidden', 'true')

  const prompts = make('p', 'menu-prompts')
  prompts.hidden = true
  panel.append(make('div', 'sheet-head', bar, shows, tabs), content, prompts)
  bindPull(panel, { bar, content, still: () => matchMedia('(prefers-reduced-motion: reduce)').matches })

  opener.append(icon('menu'))
  const viewBar = document.querySelector('#views')
  const viewLeft = make('span', 'view-pad-hint view-pad-left')
  const viewRight = make('span', 'view-pad-hint view-pad-right')
  const menuHint = make('span', 'menu-pad-hint')
  for (const hint of [viewLeft, viewRight, menuHint]) { hint.hidden = true; hint.setAttribute('aria-hidden', 'true') }
  viewBar?.prepend(viewLeft)
  viewBar?.append(viewRight)
  opener.append(menuHint)

  const shape = (/** @type {string} */ act, /** @type {string} */ name, /** @type {string} */ label, /** @type {string} */ visible = label) => {
    const b = /** @type {NonNullable<ReturnType<typeof buttons.get>>} */ (buttons.get(act))
    if (b.shape !== name) {
      const svg = icon(name)
      b.svg.replaceWith(svg)
      Object.assign(b, { svg, shape: name })
    }
    if (b.says.textContent !== visible) b.says.textContent = visible
    if (b.e.getAttribute('aria-label') !== label) b.e.setAttribute('aria-label', label)
  }

  function stopTimer() {
    if (!timer) return
    clearInterval(timer)
    timer = 0
  }
  /** Only tick while the menu is visible and showing something that moves on its own. @param {Now} now */
  function syncTimer(now) {
    if (now.playing !== wasPlaying) waitUntil = 0
    wasPlaying = now.playing
    const active = panel.open && !document.hidden && (
      (section === 0 && (now.playing || performance.now() < waitUntil)) ||
      (section === 1 && now.video.preset === 'auto' && !now.video.picked && now.video.shape)
    )
    if (active && !timer) timer = window.setInterval(draw, 250)
    else if (!active) stopTimer()
  }
  /** Mirrors the shelf's new-discs button into the menu. */
  function syncFresh() {
    const fresh = /** @type {HTMLButtonElement | null} */ (document.getElementById('fresh'))
    if (!fresh) return
    refresh.hidden = fresh.hidden || medium !== 'music'
    refresh.disabled = fresh.disabled
    if (refresh.textContent !== fresh.textContent) refresh.textContent = fresh.textContent
  }

  /** Shows how things are now. */
  function draw() {
    const now = page.now()
    if (medium !== (now.medium ?? 'music')) {
      medium = now.medium ?? 'music'
      content.scrollTop = 0
      accompanied = false
    }
    const music = medium === 'music'
    syncFresh()
    syncTimer(now)
    const b = (/** @type {string} */ act) => /** @type {NonNullable<ReturnType<typeof buttons.get>>} */ (buttons.get(act)).e
    const say = (/** @type {Element} */ e, /** @type {string} */ text) => {
      const target = e.matches('.choice button, .section-tab') ? e.firstElementChild ?? e : e
      if (target.textContent !== text) target.textContent = text
    }
    const pressed = (/** @type {Element} */ e, /** @type {boolean} */ on) => {
      const value = String(on)
      if (e.getAttribute('aria-pressed') !== value) e.setAttribute('aria-pressed', value)
    }
    const setDisabled = (/** @type {HTMLButtonElement} */ e, /** @type {boolean} */ off) => {
      if (e.disabled !== off) e.toggleAttribute('disabled', off)
    }

    shape('before', 'before', words.menu_before, '')
    shape('play', now.playing ? 'pause' : 'play', now.playing ? words.pause : words.play, '')
    shape('after', 'after', words.menu_after, '')
    shape('mute', now.muted || !now.level ? 'mute' : 'loud', now.muted ? words.menu_unmute : words.menu_mute, '')
    shape('lyrics', 'lyrics', words.menu_lyrics)
    shape('guides', 'guides', words.menu_guides)
    for (const act of /** @type {const} */ (['first', 'groupBefore', 'groupAfter', 'last'])) {
      const own = (act === 'first' || act === 'last') && !music ? `_${medium}` : ''
      const label = words[/** @type {'menu_first'} */ (`menu_${act}${own}`)]
      shape(act, act, label, '')
      if (b(act).title !== label) b(act).title = label
    }
    // A medium with nothing in it takes no room on the switch: the way to it is the name of its folders.
    const lacks = (/** @type {string[]} */ ...any) => Boolean(now.media?.length) && !any.some((m) => now.media?.includes(m))
    shape('folders', 'folders', lacks('music') ? words.add_music : words.menu_folders)
    shape('comicFolders', 'comicFolders', lacks('comics', 'books') ? words.add_comics : words.menu_comic_folders)
    shape('unopened', 'unopened', now.unopened === 1 ? words.unopened_one : words.unopened.replace('{n}', String(now.unopened ?? 0)))
    b('unopened').hidden = !now.unopened
    shape('quit', 'quit', words.menu_quit)
    shape('farther', 'farther', words.menu_farther, '')
    shape('closer', 'closer', words.menu_closer, '')
    shape('normal', 'normal', words.menu_normal, words.menu_size_reset)
    shape('touches', now.touches ? 'touches' : 'still', words.menu_touches)
    shape('full', now.full ? 'small' : 'full', now.full ? words.menu_small : words.menu_full)
    shape('report', 'report', words.menu_report)
    shape('surprise', 'surprise', words[`surprise_${medium}`])
    shuffleRow.hidden = !now.shuffle
    // The die on the shelf is the way to it. A controller and a television's remote cannot reach that one.
    surpriseBtn.hidden = now.picks === false || (padId === null && !now.remote)
    moveBtn.hidden = !now.moves
    surpriseBlock.hidden = surpriseBtn.hidden && moveBtn.hidden
    shape('move', 'move', words[`move_to_${now.moves ?? 'books'}`])
    coversBlock.hidden = !now.covers
    say(coversLabel, words.menu_covers)
    if (covers.getAttribute('aria-label') !== words.menu_covers) covers.setAttribute('aria-label', words.menu_covers)
    for (const e of covers.children) {
      const { key } = /** @type {HTMLElement} */ (e).dataset
      say(e, words[/** @type {'covers_soft'} */ (`covers_${key}`)])
      pressed(e, key === now.covers)
    }
    say(creamName, words.menu_cream)
    say(creamState, now.cream ? words.video_on : words.video_off)
    pressed(creamSwitch, Boolean(now.cream))
    say(shuffleLabel, words.menu_shuffle)
    shuffle.setAttribute('aria-label', words.menu_shuffle)
    for (const e of shuffle.children) {
      const { key } = /** @type {HTMLElement} */ (e).dataset
      say(e, words[/** @type {'shuffle_off'} */ (`shuffle_${key}`)])
      pressed(e, key === now.shuffle)
    }

    setDisabled(b('before'), !now.sounds)
    setDisabled(b('after'), !now.sounds)
    const zoomPct = pct(now.zoom ?? 1, now.language)
    if (sizeValue.textContent !== zoomPct) sizeValue.textContent = zoomPct
    const sizes = [b('farther'), b('closer'), b('normal')]
    const [farther, closer, normal] = sizes
    setDisabled(farther, now.canZoomOut === false)
    setDisabled(closer, now.canZoomIn === false)
    setDisabled(normal, !now.zoomed)
    // One with nothing left to do hands the focus on: a remote or a gamepad is not left on nothing.
    if (sizes.some((e) => e.disabled && e === document.activeElement)) sizes.find((e) => !e.disabled)?.focus()

    b('full').hidden = !now.canFill
    // Each medium has its own folders; with nothing to choose between, both are here, or the other could not be added.
    b('folders').hidden = !now.folders || !(music || !now.collection || lacks('music'))
    b('comicFolders').hidden = !now.comics || !(medium === 'comics' || medium === 'books' || !now.collection)
    shows.hidden = !now.collection
    // By when they were used there are no groups to jump between.
    b('groupBefore').hidden = b('groupAfter').hidden = now.order === 'recent'
    playBlock.hidden = caseBlock.hidden = !music
    accompanied ||= !music && panel.open && now.playing
    miniBlock.hidden = music || !(now.playing || (accompanied && Boolean(now.sounds)))
    readingBlock.hidden = medium !== 'comics' && medium !== 'books'
    wornBlock.hidden = !WORN_ROW
    b('quit').hidden = !(/** @type {{ shelfworn?: { quit?: () => void } }} */ (window).shelfworn?.quit)
    b('report').hidden = !now.reports
    updates.draw()
    b('lyrics').hidden = now.lyrics === null
    pressed(b('lyrics'), Boolean(now.lyrics))
    pressed(b('guides'), now.guides)
    pressed(b('touches'), now.touches)
    pressed(b('full'), now.full)
    say(guidesState, now.guides ? words.video_on : words.video_off)
    say(fullState, now.full ? words.video_on : words.video_off)

    nowRow.hidden = !now.sounds
    say(nowTitle, now.sounds)
    say(nowJumpText, words.menu_locate)
    if (nowRow.getAttribute('aria-label') !== `${now.sounds} · ${words.menu_locate}`) nowRow.setAttribute('aria-label', `${now.sounds} · ${words.menu_locate}`)

    seek.hidden = !now.place || !now.seeks
    if (now.place && !seeking) {
      place.value = String(now.place.of ? now.place.at / now.place.of : 0)
      say(at, clock(now.place.at))
      say(of, clock(now.place.of))
    }
    if (now.place) place.style.setProperty('--part', `${Number(place.value) * 100}%`)
    if (document.activeElement !== level || !level.matches(':active')) level.value = String(now.muted ? 0 : now.level)
    level.style.setProperty('--part', `${Number(level.value) * 100}%`)
    const volText = pct(Number(level.value), now.language)
    say(volSays, volText)
    if (level.getAttribute('aria-valuetext') !== volText) level.setAttribute('aria-valuetext', volText)

    if (document.activeElement !== touchLevel || !touchLevel.matches(':active')) touchLevel.value = String(now.touchLevel)
    touchLevel.style.setProperty('--part', `${Number(touchLevel.value) * 100}%`)
    const touchText = pct(Number(touchLevel.value), now.language)
    say(touchSays, touchText)
    if (touchLevel.getAttribute('aria-valuetext') !== touchText) touchLevel.setAttribute('aria-valuetext', touchText)

    const orders = ordersFor(medium)
    for (const e of order.children) {
      const by = /** @type {import('./order.js').Order} */ (/** @type {HTMLElement} */ (e).dataset.key)
      ;/** @type {HTMLElement} */ (e).hidden = !orders.includes(by)
      say(e, words[/** @type {'artist'} */ (orderSays(by, medium))])
      pressed(e, by === now.order)
    }
    say(orderLabel, words.menu_order)
    for (const e of views.children) {
      const { key } = /** @type {HTMLElement} */ (e).dataset
      say(e, words[/** @type {'shelf'} */ (key)])
      pressed(e, key === now.view)
    }
    say(viewLabel, words.views)
    for (const e of shows.children) {
      const { key } = /** @type {HTMLElement} */ (e).dataset
      say(e, words[/** @type {'show_music'} */ (`show_${key}`)])
      pressed(e, key === now.collection)
      ;/** @type {HTMLElement} */ (e).hidden = !now.media?.includes(String(key))
    }

    say(miniTitle, now.sounds)
    const mini = now.playing ? 'pause' : 'play'
    if (miniShape !== mini) miniPlay.replaceChildren(icon(miniShape = mini))
    if (miniPlay.getAttribute('aria-label') !== words[mini]) miniPlay.setAttribute('aria-label', words[mini])

    const reads = READS[now.language === 'es' ? 'es' : 'en']
    /** @param {HTMLInputElement} input @param {Element} says @param {number} value @param {number} part of its way @param {string} text */
    const sits = (input, says, value, part, text) => {
      if (document.activeElement !== input || !input.matches(':active')) input.value = String(value)
      input.style.setProperty('--part', `${part * 100}%`)
      say(says, text)
      if (input.getAttribute('aria-valuetext') !== text) input.setAttribute('aria-valuetext', text)
    }
    for (const { which, name, input, says } of tasteRows) {
      const level = now.tastes?.[which] ?? 0
      say(name, reads[which])
      if (input.getAttribute('aria-label') !== reads[which]) input.setAttribute('aria-label', reads[which])
      sits(input, says, level, level, level ? pct(level, now.language) : reads.off)
    }
    const worn = now.worn ?? { on: true, level: 0.5 }
    say(wornName, words.menu_worn)
    pressed(wornSwitch, worn.on)
    say(wornState, worn.on ? words.video_on : words.video_off)
    wornRow.e.hidden = !worn.on
    const much = words[/** @type {'worn_1'} */ (`worn_${worn.level * 2}`)]
    say(wornRow.name, words.menu_worn_level)
    if (wornRow.input.getAttribute('aria-label') !== words.menu_worn_level) wornRow.input.setAttribute('aria-label', words.menu_worn_level)
    sits(wornRow.input, wornRow.says, worn.level, worn.level, much)
    say(caseLabel, words.menu_case_style)
    say(sizeLabel, words.menu_size)
    say(videoLabel, words.menu_video_quality)
    say(fineTitle, words.menu_fine_video)
    say(fineSub, words.menu_fine_video_sub)
    say(videoBackTitle, words.menu_fine_video)
    say(videoBackCrumb, words.section_look)
    guideBtn.hidden = now.guide === false
    say(guideTitle, words.menu_guide)
    say(guideSub, words.menu_guide_sub)
    if (guideBtn.getAttribute('aria-label') !== `${words.menu_guide} · ${words.menu_guide_sub}`) guideBtn.setAttribute('aria-label', `${words.menu_guide} · ${words.menu_guide_sub}`)
    say(controlsTitle, words.menu_controls)
    say(controlsBackTitle, words.menu_controls)
    say(controlsBackCrumb, words.section_help)
    say(langLabel, words.language)

    tabs.setAttribute('aria-label', words.menu_sections)
    previous.setAttribute('aria-label', words.menu_previous_section)
    next.setAttribute('aria-label', words.menu_next_section)
    controllerHints()
    tabButtons.forEach((tab, i) => say(tab, words[/** @type {'section_shelf'} */ (`section_${SECTIONS[i]}`)]))

    for (const e of skins.children) {
      const key = /** @type {HTMLElement} */ (e).dataset.key
      say(e, words[/** @type {'skin_classic'} */ (`skin_${key}`)])
      pressed(e, key === getSkin())
    }
    say(helpIntro, words.help_how)
    const info = /** @type {{shelfworn?: {version?: string, build?: string | null}}} */ (window).shelfworn
    const aboutText = `${words.menu_about} · Shelfworn${info?.version ? ` ${info.version}` : ''}${info?.build ? ` (${words.menu_test_build} ${info.build})` : ''} · `
    if (about.firstChild?.textContent !== aboutText || privacy.textContent !== words.menu_privacy) about.replaceChildren(aboutText, github, ' · ', Object.assign(privacy, { textContent: words.menu_privacy }))
    if (support.firstChild?.textContent !== words.menu_support_before || supportLink.textContent !== words.menu_support_link) support.replaceChildren(words.menu_support_before, Object.assign(supportLink, { textContent: words.menu_support_link }), '.')
    say(supportRowLabel, words.menu_support_row)
    say(helpViews, words.help_view_descriptions)
    if (credit.firstChild?.textContent !== `${words.menu_credit} `) credit.replaceChildren(`${words.menu_credit} `, creditLink, '.')

    for (const e of presets.children) {
      const { key } = /** @type {HTMLElement} */ (e).dataset
      say(e, words[/** @type {'video_auto'} */ (`video_${key}`)])
      pressed(e, key === now.video.preset)
    }
    for (const [key, row] of settings) {
      const [name, hint, options] = /** @type {[HTMLElement, HTMLElement, HTMLElement]} */ ([...row.children])
      say(name, words[/** @type {'video_scale'} */ (`video_${key}`)])
      say(hint, words[/** @type {'video_scale_hint'} */ (`video_${key}_hint`)])
      row.hidden = !now.video.shape && ['scale', 'aa', 'glass'].includes(key)
      for (const o of options.children) {
        const { key: value } = /** @type {HTMLElement} */ (o).dataset
        say(o, saying(key, /** @type {string} */ (value)))
        pressed(o, String(/** @type {Record<string, unknown>} */ (now.video.values)[key]) === value)
      }
    }
    say(videoHint, described ? settings.get(described)?.querySelector('.hint')?.textContent ?? '' : '')
    const saysText = now.video.preset === 'custom' ? words.video_custom : now.video.preset === 'auto' ? (now.video.picked ? words.video_picked.replace('{preset}', words[/** @type {'video_low'} */ (`video_${now.video.picked}`)]) : words.video_waiting) : ''
    say(says, saysText)
    says.hidden = !saysText || !now.video.shape
    says.classList.toggle('tag', now.video.preset === 'custom')
    for (const e of language.children) {
      const { key } = /** @type {HTMLElement} */ (e).dataset
      say(e, key === 'en' ? 'English' : 'Español')
      pressed(e, key === now.language)
    }
  }

  const freshObserver = typeof MutationObserver === 'function' ? new MutationObserver(() => { if (panel.open && !document.hidden) syncFresh() }) : null
  document.addEventListener('visibilitychange', () => {
    if (!panel.open) return
    if (document.hidden) stopTimer()
    else draw()
  })
  document.addEventListener('fullscreenchange', () => {
    if (panel.open && !document.hidden) draw()
  })

  /** Opens the menu cleanly on the given section index. @param {number} [index] */
  function openAt(index) {
    if (typeof index === 'number') select(index, false)
    if (!panel.open) {
      draw()
      panel.showModal()
      const fresh = document.getElementById('fresh')
      if (fresh) freshObserver?.observe(fresh, { attributes: true, attributeFilter: ['hidden', 'disabled'], childList: true, characterData: true, subtree: true })
      syncTimer(page.now())
      page.onOpen?.()
    }
    if (!isTouchOnly()) tabButtons[section].focus()
  }
  /** Open at its first section; one that is open stays where it is. */
  function open() {
    openAt(panel.open ? section : 0)
  }
  /** Open directly to a named section (used by the "?" help button). @param {Section} name */
  function openSection(name) {
    const index = SECTIONS.indexOf(name)
    openAt(index >= 0 ? index : 0)
  }
  opener.addEventListener('click', () => {
    if (!panel.open) select(0, false)
    draw()
    panel.showModal()
    const fresh = document.getElementById('fresh')
    if (fresh) freshObserver?.observe(fresh, { attributes: true, attributeFilter: ['hidden', 'disabled'], childList: true, characterData: true, subtree: true })
    syncTimer(page.now())
    page.onOpen?.()
  })

  panel.addEventListener('cancel', (event) => {
    if (subView) {
      event.preventDefault()
      exitSub(true)
    }
  })

  panel.addEventListener('keydown', (event) => {
    if (event.altKey || event.ctrlKey || event.metaKey) return
    const key = event.key.toLowerCase()
    if ((key === 'arrowleft' || key === 'arrowright') && event.target instanceof HTMLInputElement) return
    if (['arrowleft', 'q', 'arrowright', 'e'].includes(key)) {
      event.preventDefault()
      select(nextSection(section, key === 'arrowleft' || key === 'q' ? -1 : 1), true)
    }
  })

  // Standard gamepad mapping: shoulders switch sections, D-pad moves focus, Cross activates, Circle goes back.
  let held = /** @type {boolean[]} */ ([])
  const directions = createDirectionRepeater()
  let padId = /** @type {string | null} */ (null)
  let lastPoll = 0
  /** @param {HTMLInputElement} input @param {number} direction */
  function adjust(input, direction) {
    if (input === place) {
      const duration = page.now().place?.of ?? 0
      const amount = duration > 0 ? Math.max(0.001, Math.round(5000 / duration) / 1000) : 0.02
      input.value = String(Math.max(0, Math.min(1, Number(input.value) + direction * amount)))
    } else input.stepUp(direction)
    input.dispatchEvent(new Event('input', { bubbles: true }))
    input.dispatchEvent(new Event('change', { bubbles: true }))
  }
  const activeFocusRoot = () => (subView === 'video' ? videoFine : subView === 'controls' ? helpControls : pages[section])
  /** The D-pad goes about what is in front, and up from its top to the medium. @param {'up' | 'down' | 'left' | 'right'} way */
  function steer(way) {
    const media = shows.hidden || subView ? [] : /** @type {HTMLElement[]} */ ([...shows.children]).filter((e) => !e.hidden)
    if (way !== 'down' && media.includes(/** @type {HTMLElement} */ (document.activeElement))) focusNext(shows, way)
    else if (!focusNext(activeFocusRoot(), way) && way === 'up') media.find((e) => e.getAttribute('aria-pressed') === 'true')?.focus()
  }
  function controllerHints() {
    const labels = padId === null ? null : controllerLabels(padId)
    document.body.classList.toggle('controller-connected', Boolean(labels))
    if (labels && document.activeElement?.id === 'choose') /** @type {HTMLElement} */ (document.getElementById('browse')).focus()
    previous.textContent = labels ? `${labels.left} ←` : '←'
    next.textContent = labels ? `→ ${labels.right}` : '→'
    prompts.hidden = helpController.hidden = !labels
    viewLeft.hidden = viewRight.hidden = menuHint.hidden = !labels
    if (labels && words) {
      viewLeft.textContent = labels.left
      viewRight.textContent = labels.right
      menuHint.textContent = `${labels.menu}: ${words.menu}`
      prompts.textContent = words.menu_pad_hint.replace('{accept}', labels.accept).replace('{back}', labels.back)
      const [play, lyrics] = labels.extra.split(' ')
      const prevTrig = labels.left === 'L1' ? 'L2' : labels.left === 'LB' ? 'LT' : 'L trigger'
      const nextTrig = labels.right === 'R1' ? 'R2' : labels.right === 'RB' ? 'RT' : 'R trigger'
      const discHint = document.querySelector('#disc-pad-hint')
      if (discHint) discHint.textContent = words.menu_pad_disc.replace('{previous}', prevTrig).replace('{next}', nextTrig)
      helpController.textContent = words.help_pad_hint.replace('{menu}', labels.menu).replace('{left}', labels.left).replace('{right}', labels.right).replaceAll('{accept}', labels.accept).replace('{back}', labels.back).replace('{view}', labels.view).replace('{stickLeft}', labels.stickLeft).replace('{stickRight}', labels.stickRight).replace('{play}', play).replace('{lyrics}', lyrics).replace('{previous}', prevTrig).replace('{next}', nextTrig)
    }
    page.onPadChange?.(labels)
  }
  /** What the menu has depends on there being a controller. */
  const padChanged = () => {
    controllerHints()
    if (words && panel.open) draw()
  }
  addEventListener('gamepadconnected', (event) => { padId = event.gamepad.id; padChanged() })
  addEventListener('gamepaddisconnected', () => {
    padId = navigator.getGamepads?.().find((p) => p?.connected)?.id ?? null
    held = []
    directions.reset()
    padChanged()
  })
  function pollGamepad(/** @type {number} */ time) {
    const dt = Math.min(0.05, Math.max(0, (time - (lastPoll || time)) / 1000))
    lastPoll = time
    const pad = navigator.getGamepads?.().find((p) => p?.connected)
    if ((pad?.id ?? null) !== padId) { padId = pad?.id ?? null; held = []; directions.reset(); padChanged() }
    const pressed = pad ? pad.buttons.map((b) => b.pressed) : []
    const moved = directions.read(pressed, pad?.axes ?? [], time)
    const hit = (/** @type {number} */ i) => i >= 12 && i <= 15 ? moved.includes(i) : pressed[i] && !held[i]
    // The reader has the controller while it is there.
    if (page.reading?.()) return void (held = pressed)
    if (hit(9) && panel.open) panel.close()
    else if (hit(9) && !document.querySelector('dialog[open]')) open()
    else if (panel.open) {
      const y = pad?.axes?.[3] ?? 0
      if (Math.abs(y) > 0.22) content.scrollTop += Math.sign(y) * (Math.abs(y) - 0.22) / 0.78 * 600 * dt
      if (hit(1)) {
        if (!exitSub(true)) panel.close()
      } else if (hit(4) || hit(5)) select(nextSection(section, hit(4) ? -1 : 1), true)
      else if ((hit(14) || hit(15)) && document.activeElement instanceof HTMLInputElement && document.activeElement.type === 'range') adjust(document.activeElement, hit(15) ? 1 : -1)
      else if (hit(12) || hit(13) || hit(14) || hit(15)) steer(hit(12) ? 'up' : hit(13) ? 'down' : hit(14) ? 'left' : 'right')
      else if (hit(0) && document.activeElement instanceof HTMLElement && !(document.activeElement instanceof HTMLInputElement && document.activeElement.type === 'range')) document.activeElement.click()
    } else {
      const dialog = /** @type {HTMLDialogElement | null} */ (document.querySelector('dialog[open]'))
      // On a line of the lyrics, the D-pad, Cross and Circle are for the lines until it is let go; View picks one.
      const line = document.activeElement instanceof HTMLElement && document.activeElement.classList.contains('seek-line') ? document.activeElement : null
      if (!dialog && hit(8)) { if (line) line.blur(); else page.lyricsFocus(0) }
      else if (!dialog && hit(10)) page.act.farther()
      else if (!dialog && hit(11)) page.act.closer()
      else if (!dialog && (hit(4) || hit(5))) page.changeView(hit(4) ? -1 : 1)
      else if (!dialog && (hit(12) || hit(13))) { if (line) page.lyricsFocus(hit(12) ? -1 : 1); else page.gamepad(hit(12) ? 'up' : 'down') }
      else if (!dialog && (hit(14) || hit(15))) page.gamepad(hit(14) ? 'left' : 'right')
      else if (!dialog && hit(0)) { if (line) page.lyricsChoose(); else page.gamepad('choose') }
      else if (!dialog && hit(1)) { if (line) line.blur(); else page.gamepad('back') }
      else if (!dialog && hit(2)) page.gamepad('play')
      else if (!dialog && hit(3)) page.gamepad('lyrics')
      else if (!dialog && hit(6)) page.gamepad('previous')
      else if (!dialog && hit(7)) page.gamepad('next')
      else if (dialog && hit(1)) {
        if (dialog.dispatchEvent(new Event('cancel', { cancelable: true }))) dialog.close()
      } else if (dialog && (hit(14) || hit(15)) && document.activeElement instanceof HTMLInputElement && document.activeElement.type === 'range') {
        adjust(document.activeElement, hit(15) ? 1 : -1)
      } else if (dialog && (hit(12) || hit(13) || hit(14) || hit(15))) {
        focusNext(dialog, hit(12) ? 'up' : hit(13) ? 'down' : hit(14) ? 'left' : 'right')
      } else if (dialog && hit(0) && document.activeElement instanceof HTMLElement) document.activeElement.click()
      if (!dialog && pad && dt) {
        const x = pad.axes?.[2] ?? 0
        const y = pad.axes?.[3] ?? 0
        const dead = (/** @type {number} */ v) => Math.abs(v) < 0.22 ? 0 : Math.sign(v) * (Math.abs(v) - 0.22) / 0.78
        const dx = dead(x), dy = dead(y)
        if (dx || dy) page.camera(dx, dy, dt)
      }
    }
    held = pressed
  }
  watchControllers(pollGamepad)

  // Outside it is its backdrop, which is the panel itself: that click closes it, and is for nothing else.
  panel.addEventListener('click', (e) => {
    const box = panel.getBoundingClientRect()
    if (e.target === panel && e.detail && (e.clientX < box.left || e.clientX > box.right || e.clientY < box.top || e.clientY > box.bottom)) panel.close()
  })
  panel.addEventListener('close', () => {
    stopTimer()
    waitUntil = 0
    accompanied = false
    freshObserver?.disconnect()
    seeking = false
    if (!opener.matches(':focus-visible')) opener.blur() // the next Space is for the disc
  })

  return {
    open,
    openSection,
    draw,
    close: () => panel.close(),
    padLabels: () => (padId === null ? null : controllerLabels(padId)),
    /** @param {Words} to */
    speak(to) {
      words = to
      helpKeys.replaceChildren(...keyGroups(HELP_KEYS, words))
      place.setAttribute('aria-label', to.menu_place)
      level.setAttribute('aria-label', to.menu_volume)
      touchLevel.setAttribute('aria-label', to.menu_touch_volume)
      order.setAttribute('aria-label', to.menu_order)
      views.setAttribute('aria-label', to.views)
      shows.setAttribute('aria-label', to.menu_show)
      language.setAttribute('aria-label', to.language)
      draw()
    }
  }
}
