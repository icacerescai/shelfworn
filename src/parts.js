// What the menu and Settings are made of: the icons, a slider, one of a few, and how both go about with arrows or a pad.
import { focusNext } from './controller-input.js'

/** @param {string} id */
export function controllerLabels(id) {
  if (/054c/i.test(id)) return { left: 'L1', right: 'R1', before: 'L2', after: 'R2', accept: '✕', back: '○', play: '□', top: '△', menu: 'Options' }
  // Windows says of an Xbox pad that it is one, or how it speaks, and not who made it.
  if (/045e|xbox|xinput/i.test(id)) return { left: 'LB', right: 'RB', before: 'LT', after: 'RT', accept: 'A', back: 'B', play: 'X', top: 'Y', menu: '≡' }
  return { left: 'L', right: 'R', before: 'L2', after: 'R2', accept: '1', back: '2', play: '3', top: '4', menu: 'Menu' }
}

/** Drawn here, in a square of 24. @type {Record<string, string>} */
const ICONS = {
  // What stands where a cover is not: a disc, a comic of panels, and the book below.
  note: 'M9.25 17.5a3 2.5 0 1 1-6 0 3 2.5 0 1 1 6 0zM9.25 17.5V4c.6 3 4.6 3.3 4.6 7',
  disc: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 9.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5z',
  comic: 'M5 4h14v16H5zM5 11h14M12 11v9',
  menu: 'M4 7h16M4 12h16M4 17h16',
  help: 'M9.1 9a3.1 3.1 0 0 1 5.9 1.2c0 2.1-3 2.5-3 4.3M12 18.2h.01',
  search: 'M10.5 4a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13zM15.2 15.2 20 20',
  close: 'M6 6l12 12M18 6L6 18',
  before: 'M18 6v12l-9-6zM6 6v12', after: 'M6 6v12l9-6zM18 6v12', play: 'M8 5.5v13l10.5-6.5z', pause: 'M8.5 5.5v13M15.5 5.5v13',
  // Another volume: a book with its spine, and the side it is at. A song has the sign of a player.
  volumeBefore: 'M10.5 4.5h9v15h-9zM13.5 4.5v15M6.5 8.5L3 12l3.5 3.5', volumeAfter: 'M4.5 4.5h9v15h-9zM7.5 4.5v15M17.5 8.5L21 12l-3.5 3.5',
  locate: 'M12 5a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM12 11a1 1 0 1 0 0 2 1 1 0 0 0 0-2zM12 2v3M12 19v3M2 12h3M19 12h3',
  loud: 'M4 9.5v5h3.5L12 18.5v-13L7.5 9.5zM15.5 9a4.2 4.2 0 0 1 0 6M18 6.5a7.8 7.8 0 0 1 0 11', mute: 'M4 9.5v5h3.5L12 18.5v-13L7.5 9.5zM16 9.5l5 5M21 9.5l-5 5',
  sun: 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6L7 7M17 17l1.4 1.4M18.4 5.6L17 7M7 17l-1.4 1.4',
  moon: 'M19.5 14.5A8 8 0 1 1 9.5 4.5a6.5 6.5 0 0 0 10 10z',
  closer: 'M12 6v12M6 12h12', farther: 'M6 12h12',
  normal: 'M5 8V5h3M16 5h3v3M19 16v3h-3M8 19H5v-3M9.5 9.5h5v5h-5z',
  full: 'M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5', small: 'M9 4v5H4M20 9h-5V4M15 20v-5h5M4 15h5v5',
  quit: 'M9 4H5v16h4M15 8l4 4-4 4M19 12H9',
  guides: 'M4 18l4.5-12L13 18M5.6 14h5.8M16 8h4M16 12h4M16 16h4',
  folders: 'M3.5 7a1.5 1.5 0 0 1 1.5-1.5h4l2 2.5h8A1.5 1.5 0 0 1 20.5 9.5v8A1.5 1.5 0 0 1 19 19H5a1.5 1.5 0 0 1-1.5-1.5z',
  unopened: 'M6 3.5h8l4 4V20.5H6zM14 3.5v4h4M12 11v4M12 17.6h.01',
  // Two ways: from one shelf to the other.
  move: 'M5 8h13M14 4l4 4-4 4M19 16H6M10 12l-4 4 4 4',
  keys: 'M3.5 7h17v10h-17zM7 10.5h.01M10.3 10.5h.01M13.7 10.5h.01M17 10.5h.01M8 14h8',
  // The buttons of a controller, each in the middle of its square. The triangle by its weight: its corners are on a circle about
  // the middle, so that its middle of mass is there. By its box it would look as if it had dropped.
  padCross: 'M8 8l8 8M16 8l-8 8', padRing: 'M12 7a5 5 0 1 0 0 10 5 5 0 0 0 0-10z', padSquare: 'M7.5 7.5h9v9h-9z', padTriangle: 'M12 5.75l5.41 9.375H6.59z',
  padA: 'M8 17l4-10 4 10M9.6 13.5h4.8', padB: 'M8.75 7v10M8.75 7h3.5a2.5 2.5 0 0 1 0 5h-3.5M8.75 12h4a2.5 2.5 0 0 1 0 5h-4', padX: 'M8.5 7l7 10M15.5 7l-7 10', padY: 'M8 7l4 5.5L16 7M12 12.5V17',
  pad1: 'M10.75 9.5L13.25 7v10', pad2: 'M8.5 9.5a3.5 2.5 0 0 1 7 0c0 2.5-7 4.5-7 7.5h7', pad3: 'M8.5 7h7L12 11a3.5 3 0 1 1-3.5 4', pad4: 'M14 17V7l-6 7h8',
  touches: 'M9 20l-3-5.5a1.5 1.5 0 0 1 2.5-1.6L10 15V7.5a1.5 1.5 0 0 1 3 0V12l4.5 1a2 2 0 0 1 1.5 2v5M7.2 9.5a4.8 4.8 0 1 1 8.6 0',
  still: 'M9 20l-3-5.5a1.5 1.5 0 0 1 2.5-1.6L10 15V7.5a1.5 1.5 0 0 1 3 0V12l4.5 1a2 2 0 0 1 1.5 2v5M16 4l4 4M20 4l-4 4',
  lyrics: 'M4 6h16M4 10.7h11M4 15.4h14M4 20h7',
  report: 'M4 5.5h16v11h-9l-4 3.5v-3.5H4zM12 8.5v3M12 13.8h.01',
  look: 'M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16zM12 4v16M12 8h6.5M12 12h8M12 16h6.5',
  book: 'M12 6.5C10 5 7 4.6 4 4.8v13c3-.2 6 .2 8 1.7 2-1.5 5-1.9 8-1.7v-13c-3-.2-6 .2-8 1.7zM12 6.5v13',
  about: 'M12 3.5a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17zM12 11v5M12 7.9h.01',
  outside: 'M8 16L17 7M9.5 7H17v7.5',
  sliders: 'M4 7h10M18 7h2M14 5v4M4 12h4M12 12h8M8 10v4M4 17h12M20 17h0M16 15v4',
  update: 'M12 4v11M7.5 10.5L12 15l4.5-4.5M5 19.5h14',
  support: 'M12 20s-7-4.4-7-9.4a4.2 4.2 0 0 1 7-3.1 4.2 4.2 0 0 1 7 3.1c0 5-7 9.4-7 9.4z',
  chevR: 'M9 6l6 6-6 6',
  back: 'M19 12H5M11 6l-6 6 6 6',
  chapters: 'M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01',
  chevL: 'M15 6l-6 6 6 6',
  // A die, its five dots as rings small enough to be seen as dots.
  surprise: 'M7 4h10a3 3 0 0 1 3 3v10a3 3 0 0 1-3 3H7a3 3 0 0 1-3-3V7a3 3 0 0 1 3-3zM9 8.5a.5.5 0 1 1-1 0 .5.5 0 1 1 1 0M16 8.5a.5.5 0 1 1-1 0 .5.5 0 1 1 1 0M12.5 12a.5.5 0 1 1-1 0 .5.5 0 1 1 1 0M9 15.5a.5.5 0 1 1-1 0 .5.5 0 1 1 1 0M16 15.5a.5.5 0 1 1-1 0 .5.5 0 1 1 1 0'
}
const SOLID = ['play', 'before', 'after']
/** The music while something else is in the hand: a note, and small at its foot what a press does. A play alone would be that of a voice that reads. */
const MUSIC = { play: 'M15.5 14v6.5l5.25-3.25z', pause: 'M16.5 14.25v6M20.25 14.25v6' }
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
/** That sign, and `does`, which changes what it says a press does. The drawing itself stays: a finger may be on it, and one taken away under it is no press. */
export function musicSign() {
  const svg = icon('note')
  const small = document.createElementNS('http://www.w3.org/2000/svg', 'path')
  svg.append(small)
  return { svg, does(/** @type {'play' | 'pause'} */ to) {
    small.setAttribute('d', MUSIC[to])
    small.setAttribute('fill', to === 'play' ? 'currentColor' : 'none')
  } }
}
/** Minutes and seconds, and hours from one on: 3:45, 1:02:33. @param {number} s in seconds */
export const clock = (s) => {
  const [hours, minutes, seconds] = [Math.floor(s / 3600), Math.floor(s / 60) % 60, String(Math.floor(s % 60)).padStart(2, '0')]
  return hours ? `${hours}:${String(minutes).padStart(2, '0')}:${seconds}` : `${minutes}:${seconds}`
}
export const pct = (/** @type {number} */ v, /** @type {string} */ lang) => `${Math.round(v * 100)}${lang === 'es' ? ' %' : '%'}`

/** Pixels a finger goes before it is known where to. */
const SLOP = 8
/**
 * A slider under a finger. The browser takes it to where the finger lands, though it only came to scroll the panel. Here
 * that waits until it is known: sideways it moves, up or down it stays, and a tap takes it there as the finger leaves.
 * To be called before anybody else listens to it.
 * @param {HTMLInputElement} e
 */
export function underFinger(e) {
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
  // The panel scrolls: the finger is the browser's from here on.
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

/** What a wheel changes with each pixel: a notch of 100 is 5 in 100, as a key. */
const TURNED = 0.0005
/** Milliseconds without the wheel after which it is another turn of it. */
const APART = 250
/** Pixels the pointer goes when it is taken somewhere: a hand that rolls the wheel shakes it by less. */
const TAKEN = 8
/**
 * The wheel over the control of the volume, and over nothing else, moves it, and only where the pointer was taken to it. A panel
 * that rolls brings the control under a pointer that is still, and however slow its notches come, they go on being for the panel.
 * @param {HTMLElement} e @param {(by: number) => void} act @param {EventTarget} [all] where the wheel is heard
 */
export function turnedOver(e, act, all = globalThis) {
  let last = -Infinity
  let mine = false
  /** @type {{ x: number, y: number } | null} where the wheel last was for something else */
  let other = null
  all.addEventListener('wheel', (event) => {
    const { target, deltaX, deltaY, deltaMode, ctrlKey, timeStamp, clientX: x, clientY: y } = /** @type {WheelEvent} */ (event)
    const inside = e.contains(/** @type {Node | null} */ (target))
    if (timeStamp - last > APART) mine = inside && (!other || Math.hypot(x - other.x, y - other.y) > TAKEN)
    last = timeStamp
    if (!inside || !mine) other = { x, y }
    if (!inside || !mine || ctrlKey) return
    event.preventDefault()
    act(-(Math.abs(deltaY) > Math.abs(deltaX) ? deltaY : -deltaX) * (deltaMode ? 30 : 1) * TURNED)
  }, { passive: false, capture: true })
}

/** @template {keyof HTMLElementTagNameMap} K @param {K} tag @param {string} [cls] @param {...Node} inside */
export const make = (tag, cls = '', ...inside) => {
  const e = document.createElement(tag)
  e.className = cls
  e.append(...inside)
  return e
}
/** A finger and nothing else: no focus ring is put where it did not ask for one. */
export const isTouchOnly = () => typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches && !document.body.classList.contains('controller-connected')

export const slider = (/** @type {number} */ max, /** @type {number} */ step) => underFinger(Object.assign(make('input'), { type: 'range', min: '0', max: String(max), step: String(step) }))

/** One of a few. @param {readonly string[]} keys @param {(key: string) => void} act */
export const choice = (keys, act) => {
  const row = make('div', 'choice', ...keys.map((key) => {
    const e = make('button', '', make('span'))
    e.dataset.key = key
    e.addEventListener('click', (event) => {
      if (!isTouchOnly() || event.detail === 0) e.focus({ preventScroll: true })
      else e.blur()
      act(key)
    })
    return e
  }))
  row.setAttribute('role', 'group')
  return row
}

// Each writes only what changed: the menu is drawn four times a second while the music plays.
/** @param {Element} e @param {string} text */
export const say = (e, text) => {
  const target = e.matches('.choice button') ? e.firstElementChild ?? e : e
  if (target.textContent !== text) target.textContent = text
}
/** The buttons that have a drawing of their own; the others are said with their letters. @type {Record<string, string>} */
const GLYPHS = { '✕': 'padCross', '○': 'padRing', '□': 'padSquare', '△': 'padTriangle', A: 'padA', B: 'padB', X: 'padX', Y: 'padY', 1: 'pad1', 2: 'pad2', 3: 'pad3', 4: 'pad4' }
/** A button of a controller, drawn in its circle. Its name stays as its words. @param {string} name @returns {Node | string} */
export function padGlyph(name) {
  if (!GLYPHS[name]) return name
  const said = make('span')
  said.textContent = name
  return make('span', 'pad-glyph', icon(GLYPHS[name]), said)
}
/**
 * Says a line with the controller's buttons in it, `{accept}` and the like, each of those that have one with its drawing.
 * @param {Element} e @param {string} line @param {Record<string, string>} buttons
 */
export function sayButtons(e, line, buttons) {
  const named = (/** @type {string} */ part) => part.replace(/\{(\w+)\}/g, (all, key) => buttons[key] ?? all)
  const parts = line.split(/\{(accept|back|play|top)\}/)
  if (e.textContent === named(line) && (parts.length === 1 || e.firstElementChild)) return
  e.replaceChildren(...parts.map((part, i) => (i % 2 ? padGlyph(buttons[part]) : named(part))))
}
/** @param {Element} e @param {string} name @param {string} value */
export const mark = (e, name, value) => {
  if (e.getAttribute(name) !== value) e.setAttribute(name, value)
}
/** @param {HTMLButtonElement | HTMLInputElement} e @param {boolean} off */
export const setDisabled = (e, off) => {
  if (e.disabled !== off) e.toggleAttribute('disabled', off)
}
/** How much of a slider is behind its knob: that part is drawn full. @param {HTMLInputElement} input */
export const filled = (input) => input.style.setProperty('--part', `${((Number(input.value) - Number(input.min)) / (Number(input.max) - Number(input.min) || 1)) * 100}%`)
/** Where a slider from 0 to 1 is, unless a hand has it. @param {HTMLInputElement} input @param {Element} says @param {number} value @param {string} text */
export const sits = (input, says, value, text) => {
  if (document.activeElement !== input || !input.matches(':active')) input.value = String(value)
  filled(input)
  say(says, text)
  mark(input, 'aria-valuetext', text)
}

/** The arrows of a keyboard or of a remote go about a panel. A slider keeps the two that move it. @param {HTMLElement} panel @param {(way: 'up' | 'down' | 'left' | 'right') => boolean} steer whether there was anything that way: if not, the arrow scrolls */
export function steerWithArrows(panel, steer) {
  panel.addEventListener('keydown', (event) => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || !event.key.startsWith('Arrow')) return
    const way = /** @type {'up' | 'down' | 'left' | 'right'} */ (event.key.slice(5).toLowerCase())
    if ((way === 'left' || way === 'right') && event.target instanceof HTMLInputElement) return
    if (steer(way)) event.preventDefault()
  })
}
/** Down goes on to what is in `below`, and up to what is in `above`, only from the ends of what is in between: what is scrolled out of sight is not passed by. @param {HTMLElement[]} parts from the top down @param {'up' | 'down' | 'left' | 'right'} way */
export function steerParts(parts, way) {
  const seen = parts.filter((e) => e.getClientRects().length > 0)
  const at = seen.findIndex((e) => e.contains(document.activeElement))
  if (at < 0) return seen.some((e) => focusNext(e, 'down'))
  if (focusNext(seen[at], way)) return true
  if (way === 'left' || way === 'right') return false
  const next = seen[at + (way === 'down' ? 1 : -1)]
  if (!next) return false
  const all = /** @type {HTMLElement[]} */ (next.matches('button, a') ? [next] : [...next.querySelectorAll('button:not([disabled]), input:not([disabled]), a[href]')]).filter((e) => e.getClientRects().length > 0)
  const to = all.find((e) => e.getAttribute('aria-pressed') === 'true' && next.matches('.sheet-head, .has-choice')) ?? all.at(way === 'down' ? 0 : -1)
  to?.focus()
  return Boolean(to)
}
