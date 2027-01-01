import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { createMenu } from '../src/menu.js'
import { controllerLabels } from '../src/parts.js'
import { createSettings } from '../src/settings.js'
import { WORDS } from '../src/words.js'
import { PRESETS } from '../src/video.js'

test('controller vendors select the right button labels', () => {
  assert.deepEqual(controllerLabels('Wireless Controller (Vendor: 054c Product: 0ce6)'), { left: 'L1', right: 'R1', before: 'L2', after: 'R2', accept: '✕', back: '○', play: '□', top: '△', menu: 'Options' })
  const xbox = { left: 'LB', right: 'RB', before: 'LT', after: 'RT', accept: 'A', back: 'B', play: 'X', top: 'Y', menu: '≡' }
  assert.deepEqual(controllerLabels('Xbox (Vendor: 045e)'), xbox)
  // What Windows says of an Xbox pad names no maker.
  assert.deepEqual(controllerLabels('Xbox 360 Controller (XInput STANDARD GAMEPAD)'), xbox)
  assert.deepEqual(controllerLabels('unknown'), { left: 'L', right: 'R', before: 'L2', after: 'R2', accept: '1', back: '2', play: '3', top: '4', menu: 'Menu' })
})

test('one mark of the brand at a time, none under the white border, and no live blur where it costs', () => {
  const css = readFileSync(new URL('../public/style.css', import.meta.url), 'utf8')
  assert.match(css, /#settings \.set-item\[aria-current="page"\]:focus-visible \.row-title::before, body\.controller-connected #settings \.set-item:focus \.row-title::before \{ visibility: hidden/)
  assert.match(css, /body:has\(#menu\[open\]\) :is\(#views, #media,[^{]*\{ opacity: 0;/, 'the menu says where one is, and the shelf behind it does not say it again')
  assert.doesNotMatch(css, /backdrop-filter/)
  assert.match(css, /\ndialog, #note, #tutorial, #waits, #hint \{[^}]*background: var\(--flat\);/, 'all that is read or asked is one solid surface')
  assert.equal(css.match(/--flat: #\w{6};/g)?.length, 2, 'by night and by day')
})

/** Minimal DOM harness for menu unit tests. */
function makeHarness({ narrow = false } = {}) {
  const saved = {
    window: globalThis.window, document: globalThis.document, HTMLElement: globalThis.HTMLElement,
    HTMLInputElement: globalThis.HTMLInputElement, Element: globalThis.Element, addEventListener: globalThis.addEventListener,
    matchMedia: globalThis.matchMedia, setInterval: globalThis.setInterval, clearInterval: globalThis.clearInterval,
    requestAnimationFrame: globalThis.requestAnimationFrame, cancelAnimationFrame: globalThis.cancelAnimationFrame,
    MutationObserver: globalThis.MutationObserver, localStorage: globalThis.localStorage
  }
  /** @type {Map<number, () => void>} */
  const intervals = new Map()
  let nextId = 0
  let intervalCreated = 0
  const docEvents = new EventTarget()
  const winEvents = new EventTarget()
  /** @type {any[]} */
  const observers = []

  class FakeElement {
    /** @param {string} tag @param {string} [id] */
    constructor(tag, id = '') {
      this.tagName = tag.toUpperCase()
      this.id = id
      this.className = ''
      this.hidden = false
      this.disabled = false
      this.open = false
      this.type = ''
      this.value = '0'
      this.min = '0'
      this.max = '1'
      this.step = '0.01'
      this.scrollTop = 0
      this.textContent = ''
      /** @type {Record<string, string>} */
      this.dataset = {}
      /** @type {any[]} */
      this.children = []
      /** @type {Map<string, string>} */
      this.attributes = new Map()
      /** @type {Map<string, Function[]>} */
      this._listeners = new Map()
      this.focused = false
      const classes = new Set()
      this._classes = classes
      this.classList = {
        add: (/** @type {string[]} */ ...cs) => { for (const c of cs) classes.add(c); this._syncClass() },
        remove: (/** @type {string[]} */ ...cs) => { for (const c of cs) classes.delete(c); this._syncClass() },
        contains: (/** @type {string} */ c) => classes.has(c) || this.className.split(/\s+/).includes(c),
        toggle: (/** @type {string} */ c, /** @type {boolean} */ f) => {
          const on = f === undefined ? !this.classList.contains(c) : Boolean(f)
          if (on) classes.add(c)
          else classes.delete(c)
          this._syncClass()
          return on
        }
      }
      this.style = { setProperty() {} }
    }
    _syncClass() {
      const merged = new Set([...this.className.split(/\s+/).filter(Boolean), ...this._classes])
      for (const c of [...merged]) if (!this._classes.has(c) && !this.className.split(/\s+/).includes(c)) merged.delete(c)
    }
    get firstElementChild() { return this.children[0] ?? null }
    get firstChild() { return this.children[0] ?? (this.textContent ? { textContent: this.textContent } : null) }
    /** @param {any[]} nodes */
    append(...nodes) { this.children.push(...nodes); return nodes[0] }
    /** @param {any[]} nodes */
    prepend(...nodes) { this.children.unshift(...nodes) }
    /** @param {any} node */
    appendChild(node) { this.children.push(node); return node }
    /** @param {any[]} nodes */
    replaceChildren(...nodes) { this.children = [...nodes] }
    replaceWith() {}
    /** @param {string} k @param {string} v */
    setAttribute(k, v) { this.attributes.set(k, v) }
    /** @param {string} k */
    getAttribute(k) { return this.attributes.get(k) ?? null }
    /** @param {string} k @param {boolean} [f] */
    toggleAttribute(k, f) {
      const on = f === undefined ? !this.attributes.has(k) : Boolean(f)
      if (on) this.attributes.set(k, '')
      else this.attributes.delete(k)
      if (k === 'disabled') this.disabled = on
      return on
    }
    /** @param {string} sel */
    matches(sel) {
      return sel.split(',').some((part) => {
        const s = part.trim()
        if (s === '.choice button') return this.tagName === 'BUTTON'
        return false
      })
    }
    /** @param {string} type @param {Function} fn */
    addEventListener(type, fn) { this._listeners.set(type, [...(this._listeners.get(type) ?? []), fn]) }
    /** @param {any} ev */
    dispatchEvent(ev) {
      let prevented = false
      const event = Object.assign(ev, { preventDefault() { prevented = true; ev.defaultPrevented = true } })
      for (const fn of this._listeners.get(ev.type) ?? []) fn(event)
      return !prevented
    }
    click() { this.dispatchEvent({ type: 'click', target: this, detail: 1 }) }
    showModal() { this.open = true }
    close() { this.open = false; this.dispatchEvent({ type: 'close' }) }
    focus() { doc.activeElement = this; this.focused = true }
    blur() { if (doc.activeElement === this) doc.activeElement = null; this.focused = false }
    /** @param {any} node @returns {boolean} */
    contains(node) { return node === this || this.children.some((c) => c instanceof FakeElement && c.contains(node)) }
    /** @param {(e: FakeElement) => boolean} fn @returns {FakeElement[]} */
    findAll(fn) {
      /** @type {FakeElement[]} */
      const out = []
      for (const c of this.children) {
        if (!(c instanceof FakeElement)) continue
        if (fn(c)) out.push(c)
        out.push(...c.findAll(fn))
      }
      return out
    }
    /** @param {string} sel @returns {any} */
    querySelector(sel) {
      if (sel === '.hint') return this.children.find((c) => c?.className === 'hint') ?? null
      return null
    }
    querySelectorAll() { return [] }
    getBoundingClientRect() { return { left: 0, right: 100, top: 0, bottom: 100 } }
  }

  const fresh = new FakeElement('button', 'fresh')
  fresh.hidden = true
  const views = new FakeElement('nav', 'views')
  const body = new FakeElement('body')
  const opener = new FakeElement('button', 'more')
  const panel = new FakeElement('dialog', 'menu')
  const window_ = new FakeElement('dialog', 'settings')
  /** @type {any} */
  const doc = {
    hidden: false,
    activeElement: null,
    body,
    fullscreenElement: null,
    fullscreenEnabled: true,
    hasFocus: () => true,
    getElementById: (/** @type {string} */ id) => (id === 'fresh' ? fresh : null),
    createElement: (/** @type {string} */ tag) => new FakeElement(tag),
    createElementNS: (/** @type {string} */ _ns, /** @type {string} */ tag) => new FakeElement(tag),
    querySelector: (/** @type {string} */ sel) => (sel === '#views' ? views : null),
    querySelectorAll: (/** @type {string} */ sel) => (sel === 'dialog[open]' ? [panel, window_].filter((e) => e.open) : []),
    addEventListener: docEvents.addEventListener.bind(docEvents),
    removeEventListener: docEvents.removeEventListener.bind(docEvents)
  }
  const fakeWindow = {
    shelfworn: { version: '0.3.2' },
    setInterval: (/** @type {() => void} */ fn) => {
      const id = ++nextId
      intervalCreated++
      intervals.set(id, fn)
      return id
    },
    clearInterval: (/** @type {number} */ id) => void intervals.delete(id),
    addEventListener: winEvents.addEventListener.bind(winEvents),
    removeEventListener: winEvents.removeEventListener.bind(winEvents)
  }
  class FakeMutationObserver {
    /** @param {() => void} cb */
    constructor(cb) { this.cb = cb; this.connected = false; observers.push(this) }
    observe() { this.connected = true }
    disconnect() { this.connected = false }
  }
  Object.assign(globalThis, {
    window: fakeWindow, document: doc, HTMLElement: FakeElement, HTMLInputElement: FakeElement, Element: FakeElement,
    addEventListener: fakeWindow.addEventListener, matchMedia: (/** @type {string} */ asked) => ({ matches: narrow && asked.includes('719px'), addEventListener() {} }),
    setInterval: fakeWindow.setInterval, clearInterval: fakeWindow.clearInterval,
    requestAnimationFrame: () => 0, cancelAnimationFrame: () => {},
    MutationObserver: FakeMutationObserver,
    localStorage: { getItem: () => null, setItem() {} }
  })
  /** The menu and Settings of a page, as src/main.js makes them. @param {any} page */
  const both = (page) => {
    const settings = createSettings(/** @type {any} */ (window_), page)
    const menu = createMenu(/** @type {any} */ (opener), /** @type {any} */ (panel), page, settings)
    return { menu, settings, speak(/** @type {any} */ words) { settings.speak(words); menu.speak(words) } }
  }
  return {
    both, window: window_, row: (/** @type {string} */ id) => window_.findAll((e) => e.dataset.set === id)[0],
    FakeElement, doc, body, opener, panel, views, docEvents, winEvents, intervals, observers,
    get intervalCreated() { return intervalCreated },
    restore: () => Object.assign(globalThis, saved)
  }
}

test('the menu turns light and dark, says what a press gives, and Settings has it as chosen', () => {
  const h = makeHarness()
  try {
    let [theme, light] = ['system', true]
    const now = () => ({
      playing: false, sounds: '', place: null, seeks: true, level: 0.8, muted: false, video: { preset: 'auto', values: PRESETS.high, picked: 'high', shape: true },
      zoom: 1, zoomed: false, full: false, canFill: true, order: 'artist', guides: false, touches: true, touchLevel: 1, lyrics: null, folders: true, reports: true, language: 'en', light
    })
    const set = (/** @type {string} */ to) => { [theme, light] = [to, to === 'light'] }
    const { menu, speak } = h.both({ act: { look: () => set(light ? 'dark' : 'light') }, video: {}, looks: { look_theme: { now: () => theme, set } }, now })
    speak(WORDS.en)
    menu.open()
    const button = h.panel.findAll((/** @type {any} */ e) => e.dataset.act === 'look')[0]
    const says = () => button.getAttribute('aria-label')
    assert.deepEqual([button.hidden, says()], [false, 'Dark mode'])
    button.click()
    assert.deepEqual([h.panel.open, theme, says()], [true, 'dark', 'Light mode'], 'who followed the system has chosen')
    button.click()
    assert.deepEqual([theme, says()], ['light', 'Dark mode'])
  } finally {
    h.restore()
  }
})

test('menu polling stops while hidden or paused, and keeps gamepad hints working', () => {
  const h = makeHarness()
  try {
    const state = {
      playing: false, sounds: 'Album · Artist', place: { at: 10, of: 180 }, seeks: true, level: 0.8, muted: false,
      video: { preset: 'auto', values: PRESETS.high, picked: 'high', shape: true },
      zoom: 1, zoomed: false, full: false, canFill: true, order: 'artist', guides: false, touches: true, touchLevel: 1, lyrics: null, folders: true, reports: true, language: 'en'
    }
    let nowCalls = 0
    const { menu, speak } = h.both({ act: {}, video: {}, now: () => (nowCalls++, state) })
    speak(WORDS.en)

    menu.open()
    assert.equal(h.panel.open, true)
    assert.equal(h.intervals.size, 0, 'a paused menu starts no interval')
    h.winEvents.dispatchEvent(Object.assign(new Event('gamepadconnected'), { gamepad: { id: 'Vendor: 054c' } }))
    const prompts = h.panel.children[3]
    assert.equal(prompts.hidden, false, 'gamepad prompt shows while menu is open')
    // The button has its drawing, and keeps its name among the words.
    const words = (/** @type {any} */ e) => /** @type {string} */ (typeof e === 'string' ? e : e.children.length ? e.children.map(words).join('') : e.textContent)
    assert.match(words(prompts), /✕: select/)

    menu.close()
    state.playing = true
    menu.open()
    assert.equal(h.intervals.size, 1, 'a playing one arms one')
    h.doc.hidden = true
    h.docEvents.dispatchEvent(new Event('visibilitychange'))
    assert.equal(h.intervals.size, 0, 'hidden page clears menu interval')
    const callsBeforeShow = nowCalls
    h.doc.hidden = false
    h.docEvents.dispatchEvent(new Event('visibilitychange'))
    assert.ok(nowCalls > callsBeforeShow, 'returning to visibility redraws menu')
    assert.equal(h.intervals.size, 1, 'returning to visibility re-arms playing menu interval')

    menu.close()
    assert.equal(h.intervals.size, 0)
    assert.ok(h.observers.every((o) => !o.connected))
  } finally {
    h.restore()
  }
})

for (const narrow of [false, true]) test(`from the menu to Settings, further in and back${narrow ? ', on a telephone' : ''}`, () => {
  const h = makeHarness({ narrow })
  try {
    /** @type {string[]} */
    const called = []
    const state = {
      playing: false, sounds: '', place: null, seeks: true, level: 0.75, muted: false, video: { preset: 'auto', values: PRESETS.high, picked: 'high', shape: true },
      guide: true, zoom: 1.25, zoomed: true, full: false, canFill: true, order: 'artist', guides: true, touches: true, touchLevel: 0.8, lyrics: true, folders: true, reports: true, language: 'en'
    }
    const { menu, settings, speak } = h.both({
      act: { tutorial: () => { settings.close(); called.push('tutorial') } },
      video: { choose() {}, set: (/** @type {string} */ k, /** @type {unknown} */ v) => void called.push(`set:${k}:${v}`) },
      onSettings: (/** @type {string | null} */ open) => void called.push(`shelf:${open}`), now: () => state
    })
    speak(WORDS.en)
    const place = () => h.window.findAll((e) => Boolean(e.dataset.place) && !e.hidden)[0]?.dataset.place ?? 'list'
    const cancel = (isTrusted = false) => h.window.dispatchEvent({ type: 'cancel', cancelable: true, isTrusted })

    menu.open()
    h.panel.findAll((e) => e.className.includes('settings-row'))[0].click()
    assert.deepEqual([h.panel.open, h.window.open, place()], [false, true, narrow ? 'list' : 'general'])
    assert.deepEqual(called, [`shelf:${narrow ? 'all' : 'some'}`], 'the shelf is told that it is covered')
    const item = (/** @type {string} */ id) => h.window.findAll((e) => e.dataset.section === id)[0]
    assert.equal(h.doc.activeElement, item('general'))

    item('appearance').click()
    h.row('fine').click()
    assert.equal(place(), 'fine')
    h.row('cap').findAll((e) => e.dataset.key === '30')[0].click()
    assert.equal(called.at(-1), 'set:cap:30')
    assert.equal(cancel(), false, 'back is one step')
    assert.equal(place(), 'appearance')
    assert.equal(h.doc.activeElement, h.row('fine'), 'and the focus is where it went in')
    if (narrow) {
      assert.equal(cancel(), false)
      assert.deepEqual([place(), h.doc.activeElement === item('appearance')], ['list', true])
    }
    assert.equal(cancel(), true, 'and then it closes')
    settings.close()
    assert.equal(called.at(-1), 'shelf:null')

    // Straight to a section, as the button with the question mark does.
    settings.open('controls')
    assert.equal(place(), 'controls')
    h.row('tutorial').click()
    assert.deepEqual([h.window.open, called.at(-1)], [false, 'tutorial'])
    state.guide = false
    settings.open('controls')
    assert.equal(h.row('tutorial').hidden, true)
    settings.close()

    // Escape goes one step as well, from further in too.
    settings.open('appearance')
    h.row('fine').click()
    assert.equal(cancel(true), false)
    assert.equal(place(), 'appearance')
  } finally {
    h.restore()
  }
})

// Normal is 1, or 0.8 on a phone held upright: the readout is the real size either way.
for (const [normal, at, farther] of /** @type {const} */ ([[1, '100%', '80%'], [0.8, '80%', '64%']])) test(`Size control keeps Farther enabled at normal size ${at} down to the view limit, shows saved size, and resets with Normal size`, () => {
  const h = makeHarness()
  let zoom = /** @type {number} */ (normal)
  const [farthest, closest] = [0.55, 3.5]
  /** @type {string[]} */
  const called = []
  try {
    const { settings, speak } = h.both({
      act: {
        closer() { zoom = Math.min(closest, zoom * 1.25); called.push('closer') },
        farther() { zoom = Math.max(farthest, zoom * 0.8); called.push('farther') },
        normal() { zoom = normal; called.push('normal') }
      },
      video: {},
      now: () => ({
        playing: false, sounds: '', place: null, seeks: false, level: 0.8, muted: false,
        video: { preset: 'auto', values: { scale: 1, aa: 2, glass: 'full', shine: 'soft', shadows: 'off', detail: 6, cap: 0 }, picked: 'high', shape: true },
        zoom, canZoomOut: zoom > farthest + 0.001, canZoomIn: zoom < closest - 0.001, zoomed: zoom !== normal,
        full: false, canFill: true, order: 'artist', guides: false, touches: true, touchLevel: 1,
        lyrics: null, folders: false, reports: false, language: 'en'
      })
    })
    speak(WORDS.en)
    settings.open('appearance')

    const sizeOut = h.row('size').findAll((e) => e.className === 'step farther')[0]
    const sizeIn = h.row('size').findAll((e) => e.className === 'step closer')[0]
    const sizeReset = h.row('size').findAll((e) => e.className === 'step normal')[0]
    const sizeReadout = h.row('size').findAll((e) => e.className === 'step-value')[0]
    assert.equal(sizeOut.getAttribute('aria-label'), 'Farther')
    assert.equal(sizeReset.getAttribute('aria-label'), 'Normal size')

    // At normal size, Farther stays enabled because the view allows going farther; Normal is disabled.
    assert.equal(sizeReadout.textContent, at)
    assert.equal(sizeOut.disabled, false)
    assert.equal(sizeReset.disabled, true)

    // Stepping farther updates the saved-size readout and enables Normal size.
    sizeOut.click()
    assert.equal(sizeReadout.textContent, farther)
    assert.equal(sizeOut.disabled, false)
    assert.equal(sizeReset.disabled, false)

    // Reaching the view limit disables Farther while keeping Normal size enabled, and the focus on it moves on.
    zoom = farthest
    sizeOut.focus()
    settings.draw()
    assert.equal(sizeReadout.textContent, '55%')
    assert.equal(sizeOut.disabled, true)
    assert.equal(sizeReset.disabled, false)
    assert.equal(h.doc.activeElement, sizeIn, 'focus left on a greyed button')

    // At the closest, Closer greys instead.
    zoom = closest
    sizeIn.focus()
    settings.draw()
    assert.deepEqual([sizeIn.disabled, sizeOut.disabled, sizeReset.disabled], [true, false, false])
    assert.equal(h.doc.activeElement, sizeOut)

    // Normal size invokes the normal action and returns there.
    sizeReset.click()
    assert.equal(called.at(-1), 'normal')
    assert.equal(sizeReadout.textContent, at)
    assert.equal(sizeOut.disabled, false)
    assert.equal(sizeReset.disabled, true)
  } finally {
    h.restore()
  }
})

test('every action the page offers has a control in the menu or in Settings', () => {
  const mainSource = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8')
  const menuCall = mainSource.slice(mainSource.indexOf('const panels = {'))
  const start = menuCall.indexOf('{', menuCall.search(/\bact:\s*\{/))
  assert.ok(start >= 0, 'the act block of the panels is in src/main.js')
  // Walk with balanced braces so nested method bodies are skipped and every top-level key in act: { ... } is collected.
  let depth = 0
  let flat = ''
  for (let i = start + 1; i < menuCall.length; i++) {
    const ch = menuCall[i]
    if (ch === '{') { depth++; continue }
    if (ch === '}') {
      if (depth === 0) break
      depth--
      continue
    }
    if (depth === 0) flat += ch
  }
  const offered = [...flat.matchAll(/(?:^|[,;\n])\s*([a-zA-Z_$][\w$]*)\s*(?::|\()/g)].map((m) => m[1])
  assert.ok(offered.length >= 16, `parsed ${offered.length} page actions: ${offered.join(', ')}`)

  const h = makeHarness()
  /** @type {string[]} */
  const called = []
  try {
    const act = Object.fromEntries(offered.map((name) => [name, () => called.push(name)]))
    const { settings, speak } = h.both({
      act, video: { choose() {}, set() {} }, speak() {}, text() {},
      now: () => ({
        playing: false, sounds: 'Album · Artist', place: null, seeks: false, level: 0.8, muted: false,
        video: { preset: 'auto', values: PRESETS.high, picked: 'high', shape: true }, zoom: 1, canZoomOut: true, zoomed: true,
        full: false, canFill: true, order: 'artist', guides: false, touches: true, touchLevel: 1, lyrics: false, folders: true, comics: true, unopened: 2, text: { size: 19, margin: 'medium', leading: 1.62, font: 'serif', theme: 'warm' }, reports: true, language: 'en'
      })
    })
    for (const [lang, words] of Object.entries(WORDS)) {
      speak(words)
      for (const e of h.panel.findAll((e) => Boolean(e.dataset.act))) assert.ok(e.getAttribute('aria-label')?.trim(), `${e.dataset.act} has accessible label in ${lang}`)
    }
    // Everything there is to press, pressed: what it asks the page for is what the page offers, and nothing is left without a hand.
    const reached = new Set(h.panel.findAll((e) => Boolean(e.dataset.act)).map((e) => String(e.dataset.act)))
    settings.open()
    for (const e of h.window.findAll((e) => e.tagName === 'BUTTON' && !e.dataset.section)) {
      if (e.className !== 'set-close') e.click()
    }
    for (const name of called) reached.add(name)
    assert.deepEqual(offered.filter((name) => !reached.has(name)), [], 'every offered action has a control')
    settings.close()
  } finally {
    h.restore()
  }
})

test('what sounds ends while the menu is open: its lines keep their room, so nothing goes from under a finger', () => {
  const h = makeHarness()
  try {
    const state = /** @type {any} */ ({
      playing: true, sounds: 'Album · Artist', place: { at: 5, of: 6 }, seeks: true, level: 0.8, muted: false,
      video: { preset: 'auto', values: PRESETS.high, picked: 'high', shape: true },
      zoom: 1, zoomed: false, full: false, canFill: true, order: 'artist', view: 'wave', guides: false, touches: true, touchLevel: 1,
      lyrics: false, folders: true, comics: false, medium: 'music', tastes: { light: 0.35, sound: 0 }, worn: { on: true, level: 0.5 }, reports: true, language: 'en'
    })
    const { menu, speak } = h.both({ act: {}, video: {}, order() {}, now: () => state })
    speak(WORDS.en)
    menu.open()
    const lines = () => ['now-row', 'seek-line-row'].map((name) => h.panel.findAll((e) => e.classList.contains(name))[0]).map((e) => [e.hidden, e.classList.contains('spent')])
    assert.deepEqual(lines(), [[false, false], [false, false]])
    Object.assign(state, { playing: false, sounds: null, place: null })
    menu.draw()
    assert.deepEqual(lines(), [[false, true], [false, true]], 'they are not seen, and what is under them stays where it was')
    menu.close()
    menu.open()
    assert.deepEqual(lines(), [[true, true], [true, true]], 'the next time there is no room for them')
  } finally {
    h.restore()
  }
})

test('the folders asked for again as Settings shuts stay open, though the browser says late that it shut', () => {
  const h = makeHarness()
  try {
    /** @type {(string | null)[]} */
    const told = []
    const { settings, speak } = h.both({ act: {}, video: {}, onSettings: (/** @type {string | null} */ open) => void told.push(open), now: () => ({ video: { preset: 'auto', values: PRESETS.high, picked: 'high', shape: true }, order: 'artist', touches: true, reports: true, folders: true, language: 'en' }) })
    speak(WORDS.en)
    const held = /** @type {any} */ (new h.FakeElement('dialog', 'music'))
    held.show = held.showModal
    h.window.findAll((e) => e.dataset.place === 'folders')[0].querySelector = () => (held.open ? held : null)
    h.window.close = () => { h.window.open = false } // and the word of it comes later
    settings.hold('folders', held)
    held.close()
    assert.equal(h.window.open, false, 'opened only for them, it shuts with them')
    settings.hold('folders', held)
    h.window.dispatchEvent({ type: 'close' })
    assert.deepEqual([h.window.open, held.open, told.at(-1)], [true, true, 'some'])
    settings.close()
    h.window.dispatchEvent({ type: 'close' })
    assert.deepEqual([held.open, told.at(-1)], [false, null], 'and shut for good, it lets them go')
  } finally {
    h.restore()
  }
})

test('the views are not asked for again in the menu: the pill at the foot of the shelf has them', () => {
  const state = /** @type {any} */ ({
    playing: false, sounds: '', place: null, seeks: false, level: 0.8, muted: false,
    video: { preset: 'auto', values: PRESETS.high, picked: 'high', shape: true },
    zoom: 1, zoomed: false, full: false, canFill: true, order: 'artist', view: 'wave', guides: false, touches: true, touchLevel: 1,
    lyrics: null, folders: true, comics: true, medium: 'music', collection: 'music', media: ['all', 'music', 'comics'], tastes: { light: 0.35, sound: 0 }, worn: { on: true, level: 0.5 }, reports: true, language: 'en'
  })
  /** Which of the views and the media the menu offers. @param {boolean} remote */
  function offered(remote) {
    const h = makeHarness()
    try {
      const { menu, speak } = h.both({ act: {}, video: {}, now: () => ({ ...state, remote }) })
      speak(WORDS.en)
      menu.open()
      const one = (/** @type {string} */ name) => h.panel.findAll((e) => e.classList.contains(name))[0]
      return { views: !one('view-block').hidden, media: !one('shows').hidden }
    } finally {
      h.restore()
    }
  }
  assert.deepEqual(offered(false), { views: false, media: true })
  assert.deepEqual(offered(true), { views: true, media: true }, "a television's remote reaches no pill: for it they stay")
})

test('what is under the medium follows it: its controls and its orders', () => {
  const h = makeHarness()
  try {
    /** @type {string[]} */
    const called = []
    const state = /** @type {any} */ ({
      playing: true, sounds: 'Album · Artist', place: null, seeks: false, level: 0.8, muted: false,
      video: { preset: 'auto', values: PRESETS.high, picked: 'high', shape: true },
      zoom: 1, zoomed: false, full: false, canFill: true, order: 'artist', view: 'wave', guides: false, touches: true, touchLevel: 1,
      lyrics: false, folders: true, comics: true, medium: 'music', collection: 'music', tastes: { light: 0.35, sound: 0 }, worn: { on: true, level: 0.5 }, reports: true, language: 'en'
    })
    const { menu, speak } = h.both({
      act: { play: () => void called.push('play') }, video: {}, order: (/** @type {string} */ by) => void called.push(`order:${by}`),
      bind: (/** @type {string} */ cover) => void called.push(`bind:${cover}`),
      show: (/** @type {string} */ what) => void called.push(`show:${what}`), view: (/** @type {string} */ id) => void called.push(`view:${id}`),
      now: () => state
    })
    speak(WORDS.en)
    menu.open()
    const one = (/** @type {string} */ name) => h.panel.findAll((e) => e.classList.contains(name))[0]
    const out = (/** @type {string[]} */ ...names) => names.map((name) => one(name).hidden)
    const offered = () => one('order-choice').children.filter((e) => !e.hidden).map((e) => e.firstElementChild.textContent)

    assert.equal(h.panel.children[0].children[1], one('shows'), 'the medium is the first thing in the sheet')
    assert.deepEqual(out('play-block', 'mini-block'), [false, true])
    assert.deepEqual(offered(), ['Artist', 'Album', 'Year', 'Last played', 'Most played'])

    one('view-choice').children.find((/** @type {any} */ e) => e.dataset.key === 'crate').click()
    one('shows').children.find((/** @type {any} */ e) => e.dataset.key === 'comics').click()
    assert.deepEqual(called, ['view:crate', 'show:comics'])

    Object.assign(state, { medium: 'comics', collection: 'comics' })
    menu.draw()
    assert.deepEqual(out('play-block', 'mini-block'), [true, false])
    assert.deepEqual(offered(), ['Series', 'Author', 'Year', 'Last read', 'Most read'])
    // What a series is bound in is asked only of the volume in the hand, and paper is as it was drawn until it is asked for.
    assert.equal(one('covers-block').hidden, true)
    Object.assign(state, { covers: 'auto' })
    menu.draw()
    assert.equal(one('covers-block').hidden, false)
    const bound = one('cover-choice').children
    assert.deepEqual(bound.map((/** @type {any} */ e) => [e.firstElementChild.textContent, e.getAttribute('aria-pressed')]), [['Soft cover', 'false'], ['Hard cover', 'false'], ['Automatic', 'true']])
    bound[1].click()
    assert.equal(called.at(-1), 'bind:hard')
    state.covers = null
    menu.draw()
    // What sounds is one line, which stays to take it up again once it has been paused from it.
    one('mini-row').children[1].click()
    state.playing = false
    menu.draw()
    assert.equal(called.at(-1), 'play')
    assert.equal(one('mini-block').hidden, false)
    menu.close()
    menu.open()
    assert.equal(one('mini-block').hidden, true, 'nothing plays: comics have no player')

    Object.assign(state, { medium: 'all', collection: 'all', order: 'recent' })
    menu.draw()
    assert.deepEqual(out('play-block'), [true])
    assert.deepEqual(offered(), ['Name', 'Title', 'Year', 'Last used', 'Most used'])

    // With nothing to choose between, there is no choice.
    Object.assign(state, { medium: 'music', collection: null, order: 'artist' })
    menu.draw()
    assert.equal(one('shows').hidden, true)
  } finally {
    h.restore()
  }
})


/** A pad that is not there, read by the menu one picture at a time. @param {ReturnType<typeof makeHarness>} h */
function simulatedPads(h) {
  const before = Object.getOwnPropertyDescriptor(globalThis, 'navigator')
  /** @type {any[]} */
  let pads = []
  /** @type {FrameRequestCallback[]} */
  let frames = []
  let time = 0
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { getGamepads: () => pads } })
  globalThis.requestAnimationFrame = (fn) => frames.push(fn)
  const pad = (/** @type {string} */ id, index = 0) => ({ id, index, connected: true, axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })) })
  const step = (ms = 16) => {
    time += ms
    const now = frames
    frames = []
    for (const fn of now) fn(time)
  }
  return {
    pad, step,
    plug(/** @type {any[]} */ ...them) {
      pads = them
      for (const each of them) h.winEvents.dispatchEvent(Object.assign(new Event('gamepadconnected'), { gamepad: each }))
    },
    /** Down for one picture, and up in the next. */
    press(/** @type {any} */ who, /** @type {number} */ i) {
      who.buttons[i] = { pressed: true, value: 1 }
      step()
      who.buttons[i] = { pressed: false, value: 0 }
      step()
    },
    restore: () => Object.defineProperty(globalThis, 'navigator', /** @type {PropertyDescriptor} */ (before))
  }
}

/** The page a pad asks things of, with what it asked. */
function asked() {
  /** @type {string[]} */
  const called = []
  let reading = false
  let held = false
  const state = {
    playing: false, sounds: 'Album · Artist', place: null, seeks: false, level: 0.5, muted: false, video: { preset: 'auto', values: PRESETS.high, picked: 'high', shape: true },
    zoom: 1, zoomed: false, full: false, canFill: true, order: 'artist', guides: false, touches: true, touchLevel: 1, lyrics: false, folders: true, reports: true, language: 'en',
    medium: 'all', collection: 'all', media: ['all', 'music', 'comics']
  }
  const page = {
    act: {}, video: {}, now: () => state,
    gamepad: (/** @type {string} */ action) => void called.push(action),
    changeView: (/** @type {number} */ by) => void called.push(`view ${by}`),
    changeMedium: (/** @type {number} */ by) => void called.push(`medium ${by}`),
    volumeBy: (/** @type {number} */ by) => void called.push(`volume ${by}`),
    camera: (/** @type {number} */ x, /** @type {number} */ y) => void called.push(`look ${Math.sign(x)} ${Math.sign(y)}`),
    reading: () => reading,
    inHand: () => held
  }
  return { page, called, read: (/** @type {boolean} */ on) => { reading = on }, hold: (/** @type {boolean} */ on) => { held = on }, since: () => called.splice(0) }
}

/** @param {(rig: { h: ReturnType<typeof makeHarness>, pads: ReturnType<typeof simulatedPads>, menu: any, settings: any } & ReturnType<typeof asked>) => void} run */
function withPads(run) {
  const h = makeHarness()
  const pads = simulatedPads(h)
  try {
    const rig = asked()
    const { menu, settings, speak } = h.both(rig.page)
    speak(WORDS.en)
    run({ h, pads, menu, settings, ...rig })
  } finally {
    pads.restore()
    h.restore()
  }
}

for (const id of ['DualSense Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 0ce6)', 'Xbox 360 Controller (XInput STANDARD GAMEPAD)']) test(`on the shelf each button does one thing: ${id.split(' ')[0]}`, () => withPads(({ pads, h, since }) => {
  const one = pads.pad(id)
  pads.plug(one)
  pads.step()
  since()
  const does = (/** @type {number} */ i) => {
    pads.press(one, i)
    return since()
  }
  assert.deepEqual([12, 13, 14, 15].map(does), [['up'], ['down'], ['left'], ['right']])
  assert.deepEqual([4, 5].map(does), [['view -1'], ['view 1']])
  assert.deepEqual([6, 7].map(does), [['medium -1'], ['medium 1']])
  assert.deepEqual([0, 1, 2].map(does), [['choose'], ['back'], ['play']])
  assert.deepEqual([3, 8, 10, 11, 16].map(does), [[], [], [], [], []], 'the others have nothing to do')
  one.axes = [-0.9, 0, 0, 0]
  pads.step()
  one.axes = [0, 0, 0, 0]
  pads.step()
  assert.deepEqual(since(), ['left'], 'the left stick only moves')
  pads.press(one, 9)
  assert.equal(h.panel.open, true)
}))

test('in the menu the shoulders and triggers mean the same, and in Settings the shoulders change the section', () => withPads(({ pads, h, settings, since }) => {
  const one = pads.pad('Vendor: 054c')
  pads.plug(one)
  pads.step()
  pads.press(one, 9)
  since()
  for (const i of [5, 4, 7, 6, 2]) pads.press(one, i)
  assert.deepEqual(since(), ['view 1', 'view -1', 'medium 1', 'medium -1', 'play'])
  assert.equal(h.panel.open, true)
  pads.press(one, 9)
  assert.equal(h.panel.open, false)
  settings.open('appearance')
  since()
  for (const i of [5, 7, 6]) pads.press(one, i)
  assert.deepEqual(since(), [], 'nothing changes on the shelf behind Settings')
  pads.press(one, 2)
  assert.deepEqual(since(), ['play'], 'Square plays and pauses here too')
  pads.press(one, 1)
  assert.equal(h.window.open, false)
}))

test('the right stick is the volume, and with something in the hand it looks around it', () => withPads(({ pads, h, read, hold, since }) => {
  const one = pads.pad('Vendor: 054c')
  pads.plug(one)
  pads.step()
  since()
  const axes = (/** @type {number} */ x, /** @type {number} */ y) => {
    one.axes = [0, 0, x, y]
    pads.step()
    return since()
  }
  const push = (/** @type {number} */ x, /** @type {number} */ y) => {
    const did = axes(x, y)
    axes(0, 0)
    return did
  }
  assert.deepEqual(push(0, -0.9), ['volume 1'])
  assert.deepEqual(push(0.9, 0), [], 'nothing on the shelf to look at')
  hold(true)
  assert.deepEqual(push(0, -0.9), ['look 0 -1'], 'up and down it looks, and the volume stays')
  assert.deepEqual(push(0.9, 0), ['look 1 0'])
  assert.deepEqual(push(-0.7, 0.7), ['look -1 1'], 'both at once')
  pads.press(one, 9)
  assert.deepEqual(push(0, -0.9), ['volume 1'], 'in the menu it is the volume, as before')
  assert.deepEqual(push(0.9, 0), [])
  pads.press(one, 9)
  assert.equal(h.panel.open, false)
  read(true)
  since()
  assert.deepEqual(push(0, -0.9), ['volume 1'], 'and while reading')
  read(false)
  // Put back with the stick pushed, and taken out with it pushed: nothing until it has been to the middle.
  assert.deepEqual(axes(0, -0.9), ['look 0 -1'])
  hold(false)
  assert.deepEqual(axes(0, -0.9), [])
  assert.deepEqual(axes(0, 0), [])
  assert.deepEqual(axes(0, -0.9), ['volume 1'])
  hold(true)
  assert.deepEqual(axes(0, -0.9), [])
  assert.deepEqual(axes(0.9, 0), [])
  assert.deepEqual(axes(0, 0), [])
  assert.deepEqual(axes(0.9, 0), ['look 1 0'])
}))

test('a pad that says it is not the standard one moves no volume with what may be a trigger', () => withPads(({ pads, since }) => {
  const one = Object.assign(pads.pad('Unknown pad'), { mapping: '' })
  pads.plug(one)
  pads.step()
  since()
  one.axes = [0, 0, 0, -1]
  for (let n = 0; n < 60; n++) pads.step()
  assert.deepEqual(since(), [])
}))

test('with a controller, what sounds can be skipped from the menu over comics and books too', () => withPads(({ pads, h, page }) => {
  Object.assign(page.now(), { medium: 'comics', collection: 'comics' })
  const one = pads.pad('Vendor: 054c')
  pads.plug(one)
  pads.step()
  pads.press(one, 9)
  const hidden = () => h.panel.findAll((e) => e.classList.contains('play-block'))[0].hidden
  assert.equal(hidden(), false)
  pads.press(one, 9)
  page.now().sounds = ''
  pads.press(one, 9)
  assert.equal(hidden(), true, 'with nothing that sounds there is nothing to skip')
}))

test('two pads and a pad pulled out: no press acts twice', () => withPads(({ pads, since }) => {
  const [one, two] = [pads.pad('Vendor: 054c', 0), pads.pad('Vendor: 045e', 1)]
  pads.plug(one)
  pads.step()
  since()
  one.buttons[0] = { pressed: true, value: 1 }
  pads.step()
  assert.deepEqual(since(), ['choose'])
  pads.plug(one, two)
  pads.step()
  assert.deepEqual(since(), [], 'another one connects while a button is held')
  two.buttons[0] = { pressed: true, value: 1 }
  pads.step()
  assert.deepEqual(since(), [], 'only the first one is listened to')
  pads.plug(two)
  pads.step()
  pads.step()
  assert.deepEqual(since(), [], 'the first is pulled out while both hold the same button')
}))
