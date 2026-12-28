import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { SECTIONS, nextSection, controllerLabels, createMenu } from '../src/menu.js'
import { WORDS } from '../src/words.js'
import { KEYS, PRESETS } from '../src/video.js'

test('sections stay in order (Collection, Look & Video, Help) and wrap both ways', () => {
  assert.deepEqual(SECTIONS, ['shelf', 'look', 'help'])
  assert.equal(nextSection(0, -1), 2)
  assert.equal(nextSection(2, 1), 0)
})

test('controller vendors select the right button labels', () => {
  assert.deepEqual(controllerLabels('Wireless Controller (Vendor: 054c Product: 0ce6)'), { left: 'L1', right: 'R1', accept: '✕', back: '○', extra: '□ △', menu: 'Options', view: 'Create', stickLeft: 'L3', stickRight: 'R3' })
  assert.deepEqual(controllerLabels('Xbox (Vendor: 045e)'), { left: 'LB', right: 'RB', accept: 'A', back: 'B', extra: 'X Y', menu: '≡', view: 'View', stickLeft: 'LS', stickRight: 'RS' })
  assert.deepEqual(controllerLabels('unknown'), { left: 'L', right: 'R', accept: '1', back: '2', extra: '3 4', menu: 'Menu', view: '9', stickLeft: 'L3', stickRight: 'R3' })
})

test('each section, second level, size control and video hint has words in both languages', () => {
  const needed = [
    ...SECTIONS.map((name) => `section_${name}`),
    ...KEYS.map((name) => `video_${name}_hint`),
    'menu_size', 'menu_fine_video', 'menu_fine_video_sub', 'menu_guide', 'menu_guide_sub',
    'menu_controls', 'menu_back_section', 'tutorial_label', 'tutorial_skip', 'tutorial_done'
  ]
  for (const words of Object.values(WORDS)) {
    for (const key of needed) assert.ok(/** @type {Record<string, string>} */ (words)[key]?.trim(), key)
  }
})

test('CSS limits the fuchsia block to one per screen inside the menu and avoids live blur on coarse/simple glass', () => {
  const css = readFileSync(new URL('../public/style.css', import.meta.url), 'utf8')
  // Inside #menu, only the open section tab uses the fuchsia marker.
  assert.match(css, /#menu \.section-tab\[aria-current="page"\] span::before/)
  assert.doesNotMatch(css, /#menu :is\(\.choice button, \.tile\)\[aria-pressed="true"\] span::before/)
  assert.doesNotMatch(css, /#menu \.wide\[aria-pressed="true"\] span::before/)
  // White focus border suppresses the fuchsia block on the focused section tab.
  assert.match(css, /#menu \.section-tab\[aria-current="page"\]:focus-visible span::before/)
  assert.match(css, /body\.controller-connected #menu \.section-tab\[aria-current="page"\]:focus span::before\s*\{\s*visibility:\s*hidden/)
  // While #menu is open, #views suppresses its fuchsia block so only one appears on screen.
  assert.match(css, /body:has\(#menu\[open\]\) #views button\[aria-pressed="true"\]::before\s*\{\s*visibility:\s*hidden/)
  // Flat smoked glass without live blur on Android / simple glass.
  assert.match(css, /body\.simple-glass #menu/)
  assert.match(css, /backdrop-filter:\s*none/)
})

/** Minimal DOM harness for menu unit tests. */
function makeHarness() {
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
        if (s === '.section-tab') return this.classList.contains('section-tab')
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
    addEventListener: fakeWindow.addEventListener, matchMedia: () => ({ matches: false }),
    setInterval: fakeWindow.setInterval, clearInterval: fakeWindow.clearInterval,
    requestAnimationFrame: () => 0, cancelAnimationFrame: () => {},
    MutationObserver: FakeMutationObserver,
    localStorage: { getItem: () => null, setItem() {} }
  })
  return {
    FakeElement, doc, body, opener, panel, views, docEvents, winEvents, intervals, observers,
    get intervalCreated() { return intervalCreated },
    restore: () => Object.assign(globalThis, saved)
  }
}

test('menu polling stops while hidden, paused or off the music section, and keeps gamepad hints working', () => {
  const h = makeHarness()
  try {
    const state = {
      playing: false,
      sounds: 'Album · Artist',
      place: { at: 10, of: 180 },
      seeks: true,
      level: 0.8,
      muted: false,
      video: { preset: 'auto', values: PRESETS.high, picked: 'high', shape: true },
      zoom: 1,
      zoomed: false,
      full: false,
      canFill: true,
      order: 'artist',
      guides: false,
      touches: true,
      touchLevel: 1,
      lyrics: null,
      folders: true,
      reports: true,
      language: 'en'
    }
    let nowCalls = 0
    const noop = () => {}
    const menu = createMenu(/** @type {any} */ (h.opener), /** @type {any} */ (h.panel), {
      act: /** @type {any} */ (Object.fromEntries(['before', 'play', 'after', 'locate', 'mute', 'closer', 'farther', 'normal', 'full', 'first', 'groupBefore', 'groupAfter', 'last', 'guides', 'folders', 'keys', 'touches', 'lyrics', 'report', 'quit', 'tutorial'].map((k) => [k, noop]))),
      video: { choose: noop, set: noop },
      changeView: noop, lyricsFocus: () => false, lyricsChoose: () => false,
      gamepad: noop, camera: noop, seek: noop, volume: noop, touchVolume: noop, order: noop, speak: noop,
      now: () => (nowCalls++, state)
    })
    menu.speak(WORDS.en)

    menu.open()
    assert.equal(h.panel.open, true)
    assert.equal(h.intervals.size, 0, 'paused menu on Music section starts no interval')

    const padEvent = Object.assign(new Event('gamepadconnected'), { gamepad: { id: 'Vendor: 054c' } })
    h.winEvents.dispatchEvent(padEvent)
    const tabs = h.panel.children[0].children[2]
    const prompts = h.panel.children[2]
    assert.equal(prompts.hidden, false, 'gamepad prompt shows while menu is open')
    assert.ok(tabs.children[0].textContent.includes('L1'), 'section arrow shows pad label')

    menu.close()
    state.playing = true
    menu.open()
    assert.equal(h.intervals.size, 1, 'playing menu on Music section arms one interval')
    let ticks = 0
    for (const fn of [...h.intervals.values()]) { ticks++; fn() }
    assert.equal(ticks, 1)

    // Switching to Look & Video (index 1) or Help (index 2) clears interval; back to Music resumes it.
    tabs.children[2].click()
    assert.equal(h.intervals.size, 0, 'Look & Video section with picked preset clears interval')
    tabs.children[3].click()
    assert.equal(h.intervals.size, 0, 'Help section clears interval')
    tabs.children[1].click()
    assert.equal(h.intervals.size, 1, 'returning to Music section while playing re-arms interval')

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
    assert.ok(h.intervalCreated >= 1)
  } finally {
    h.restore()
  }
})

test('every section, second level, size control, tutorial trigger and Back focus restoration work cleanly', () => {
  const h = makeHarness()
  try {
    /** @type {string[]} */
    const called = []
    const state = {
      playing: false,
      sounds: 'Glass Horizon · Amber Signal',
      place: { at: 40, of: 200 },
      seeks: true,
      level: 0.75,
      muted: false,
      video: { preset: 'auto', values: PRESETS.high, picked: 'high', shape: true },
      guide: true,
      zoom: 1.25,
      zoomed: true,
      full: false,
      canFill: true,
      order: 'artist',
      guides: true,
      touches: true,
      touchLevel: 0.8,
      lyrics: true,
      folders: true,
      reports: true,
      language: 'en'
    }
    const act = /** @type {any} */ (Object.fromEntries(
      ['before', 'play', 'after', 'locate', 'mute', 'closer', 'farther', 'normal', 'full', 'first', 'groupBefore', 'groupAfter', 'last', 'guides', 'folders', 'keys', 'touches', 'lyrics', 'report', 'quit', 'tutorial']
        .map((k) => [k, () => void called.push(k)])
    ))
    const menu = createMenu(/** @type {any} */ (h.opener), /** @type {any} */ (h.panel), {
      act,
      video: { choose: (p) => void called.push(`preset:${p}`), set: (k, v) => void called.push(`set:${k}:${v}`) },
      changeView() {}, lyricsFocus: () => false, lyricsChoose: () => false,
      gamepad() {}, camera() {}, seek() {}, volume() {}, touchVolume() {}, order: (by) => void called.push(`order:${by}`), speak: (l) => void called.push(`lang:${l}`),
      now: () => state
    })
    menu.speak(WORDS.en)

    // Open directly to Help (used by the "?" button on the shelf).
    menu.openSection('help')
    assert.equal(h.panel.open, true)
    const tabs = h.panel.children[0].findAll((/** @type {any} */ e) => e.classList.contains('section-tab'))
    assert.equal(tabs.length, 3)
    assert.equal(tabs[2].getAttribute('aria-current'), 'page')
    assert.equal(h.doc.activeElement, tabs[2], 'opening Help focuses the Help tab')

    // Help second level: Keys & controls opens, Back / cancel returns to Help level 1 and restores focus.
    const openControls = h.panel.findAll((e) => e.dataset.sub === 'controls')[0]
    assert.ok(openControls, 'Help has second-level trigger for Controls')
    openControls.click()
    const helpControls = h.panel.findAll((e) => e.classList.contains('help-controls'))[0]
    assert.equal(helpControls.hidden, false)
    const controlsBack = helpControls.findAll((e) => e.classList.contains('sub-back'))[0]
    assert.equal(h.doc.activeElement, controlsBack, 'entering second level focuses Back header')

    // Canceling dialog (Escape / Android Back) exits second level instead of closing the menu.
    const closedOnCancel = h.panel.dispatchEvent({ type: 'cancel', cancelable: true })
    assert.equal(closedOnCancel, false, 'cancel from second level is intercepted')
    assert.equal(helpControls.hidden, true)
    assert.equal(h.panel.open, true)
    assert.equal(h.doc.activeElement, openControls, 'leaving second level restores focus to trigger')

    // Tutorial repeat trigger in Help closes the menu and calls tutorial().
    const guideBtn = h.panel.findAll((e) => e.dataset.act === 'tutorial')[0]
    assert.ok(guideBtn, 'Help has Interactive guide button')
    guideBtn.click()
    assert.equal(h.panel.open, false)
    assert.ok(called.includes('tutorial'))
    // Where the page has no guide to show, the menu does not offer one.
    state.guide = false
    menu.openSection('help')
    assert.equal(guideBtn.hidden, true)
    state.guide = true
    menu.draw()
    assert.equal(guideBtn.hidden, false)

    // Look & Video: compact Size control calls farther, closer, normal, and Fine-tune opens Level 2 video settings.
    menu.openSection('look')
    assert.equal(tabs[1].getAttribute('aria-current'), 'page')
    const sizeOut = h.panel.findAll((e) => e.dataset.act === 'farther')[0]
    const sizeIn = h.panel.findAll((e) => e.dataset.act === 'closer')[0]
    const sizeReset = h.panel.findAll((e) => e.dataset.act === 'normal')[0]
    const sizeReadout = h.panel.findAll((e) => e.classList.contains('size-value'))[0]
    assert.ok(sizeOut && sizeIn && sizeReset && sizeReadout)
    assert.equal(sizeReadout.textContent, '125%')
    sizeOut.click()
    sizeIn.click()
    sizeReset.click()
    assert.deepEqual(called.slice(-3), ['farther', 'closer', 'normal'])

    const openVideo = h.panel.findAll((e) => e.dataset.sub === 'video')[0]
    assert.ok(openVideo, 'Look & Video has second-level trigger for Fine-tune video')
    openVideo.click()
    const videoFine = h.panel.findAll((e) => e.classList.contains('video-fine'))[0]
    assert.equal(videoFine.hidden, false)
    const cap30 = videoFine.findAll((e) => e.dataset.key === '30')[0]
    assert.ok(cap30, 'all granular video settings exist in second level')
    cap30.click()
    assert.equal(called.at(-1), 'set:cap:30')

    // Exiting video second level restores focus to Fine-tune trigger, and second cancel allows dialog close.
    assert.equal(h.panel.dispatchEvent({ type: 'cancel', cancelable: true }), false)
    assert.equal(videoFine.hidden, true)
    assert.equal(h.doc.activeElement, openVideo)
    assert.equal(h.panel.dispatchEvent({ type: 'cancel', cancelable: true }), true)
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
    const menu = createMenu(/** @type {any} */ (h.opener), /** @type {any} */ (h.panel), {
      act: {
        before() {}, play() {}, after() {}, locate() {}, mute() {},
        closer() { zoom = Math.min(closest, zoom * 1.25); called.push('closer') },
        farther() { zoom = Math.max(farthest, zoom * 0.8); called.push('farther') },
        normal() { zoom = normal; called.push('normal') },
        full() {}, first() {}, groupBefore() {}, groupAfter() {}, last() {}, guides() {},
        folders() {}, touches() {}, lyrics() {}, report() {}, quit() {}, tutorial() {}, comicFolders() {}, surprise() {}, move() {}, unopened() {}
      },
      video: { choose() {}, set() {} },
      changeView() {}, lyricsFocus: () => false, lyricsChoose: () => false,
      gamepad() {}, camera() {}, seek() {}, volume() {}, touchVolume() {}, order() {}, speak() {},
      now: () => ({
        playing: false, sounds: '', place: null, seeks: false, level: 0.8, muted: false,
        video: { preset: 'auto', values: { scale: 1, aa: 2, glass: 'full', shine: 'soft', shadows: 'off', detail: 6, cap: 0 }, picked: 'high', shape: true },
        zoom, canZoomOut: zoom > farthest + 0.001, canZoomIn: zoom < closest - 0.001, zoomed: zoom !== normal,
        full: false, canFill: true, order: 'artist', guides: false, touches: true, touchLevel: 1,
        lyrics: null, folders: false, reports: false, language: 'en'
      })
    })
    menu.speak(WORDS.en)
    menu.openSection('look')

    const sizeOut = h.panel.findAll((e) => e.dataset.act === 'farther')[0]
    const sizeIn = h.panel.findAll((e) => e.dataset.act === 'closer')[0]
    const sizeReset = h.panel.findAll((e) => e.dataset.act === 'normal')[0]
    const sizeReadout = h.panel.findAll((e) => e.classList.contains('size-value'))[0]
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
    menu.draw()
    assert.equal(sizeReadout.textContent, '55%')
    assert.equal(sizeOut.disabled, true)
    assert.equal(sizeReset.disabled, false)
    assert.equal(h.doc.activeElement, sizeIn, 'focus left on a greyed button')

    // At the closest, Closer greys instead.
    zoom = closest
    sizeIn.focus()
    menu.draw()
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

test('theme and background are two choices of their own in Look, and a page without them has no such rows', () => {
  for (const [offered, language] of /** @type {const} */ ([[true, 'en'], [true, 'es'], [false, 'en']])) {
    const h = makeHarness()
    try {
      const chosen = { theme: 'dark', background: 'plain' }
      const menu = createMenu(/** @type {any} */ (h.opener), /** @type {any} */ (h.panel), /** @type {any} */ ({
        act: {}, video: { choose() {}, set() {} }, changeView() {}, lyricsFocus: () => false, lyricsChoose: () => false,
        gamepad() {}, camera() {}, seek() {}, volume() {}, touchVolume() {}, order() {}, speak() {},
        looks: offered ? {
          theme: () => chosen.theme, setTheme: (/** @type {string} */ to) => (chosen.theme = to),
          background: () => chosen.background, setBackground: (/** @type {string} */ to) => (chosen.background = to)
        } : undefined,
        now: () => ({
          playing: false, sounds: '', place: null, seeks: false, level: 0.8, muted: false,
          video: { preset: 'auto', values: PRESETS.high, picked: 'high', shape: true }, zoom: 1, zoomed: false,
          full: false, canFill: true, order: 'artist', guides: false, touches: true, touchLevel: 1, lyrics: null, folders: false, reports: false, language
        })
      }))
      menu.speak(WORDS[language])
      menu.openSection('look')
      const rows = ['look_theme', 'look_background'].map((name) => h.panel.findAll((e) => e.dataset.setting === name)[0])
      if (!offered) {
        assert.deepEqual(rows, [undefined, undefined])
        continue
      }
      const says = () => rows.map((row) => row.children.map((e) => `${e.children[0].textContent}${e.getAttribute('aria-pressed') === 'true' ? '*' : ''}`))
      assert.deepEqual(says(), language === 'en' ? [['Follow the system', 'Light', 'Dark*'], ['Plain*', 'Room']] : [['Según el sistema', 'Claro', 'Oscuro*'], ['Liso*', 'Cuarto']])
      rows[0].children[1].click()
      assert.deepEqual(chosen, { theme: 'light', background: 'plain' })
      rows[1].children[1].click()
      assert.deepEqual(chosen, { theme: 'light', background: 'room' })
      assert.deepEqual(rows.map((row) => row.children.map((e) => e.getAttribute('aria-pressed'))), [['false', 'true', 'false'], ['false', 'true']])
      assert.equal(rows[1].getAttribute('aria-label'), language === 'en' ? 'Background' : 'Fondo')
    } finally {
      h.restore()
    }
  }
})

test('every action the page offers in createMenu has a labeled control in the menu, and shelf jumps keep the menu open', () => {
  const mainSource = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8')
  const menuCall = mainSource.slice(mainSource.indexOf('createMenu('))
  const start = menuCall.indexOf('{', menuCall.search(/\bact:\s*\{/))
  assert.ok(start >= 0, 'createMenu act block found in src/main.js')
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
  assert.ok(offered.length >= 20, `parsed ${offered.length} page actions: ${offered.join(', ')}`)

  const h = makeHarness()
  /** @type {string[]} */
  const called = []
  try {
    const act = Object.fromEntries(offered.map((name) => [name, () => called.push(name)]))
    const menu = createMenu(/** @type {any} */ (h.opener), /** @type {any} */ (h.panel), {
      act: /** @type {any} */ (act),
      video: { choose() {}, set() {} },
      changeView() {}, lyricsFocus: () => false, lyricsChoose: () => false,
      gamepad() {}, camera() {}, seek() {}, volume() {}, touchVolume() {}, order() {}, speak() {},
      now: () => ({
        playing: false, sounds: 'Album · Artist', place: null, seeks: false, level: 0.8, muted: false,
        video: { preset: 'auto', values: { scale: 1, aa: 2, glass: 'full', shine: 'soft', shadows: 'off', detail: 6, cap: 0 }, picked: 'high', shape: true },
        zoom: 1, canZoomOut: true, zoomed: true,
        full: false, canFill: true, order: 'artist', guides: false, touches: true, touchLevel: 1,
        lyrics: false, folders: true, reports: true, language: 'en'
      })
    })

    for (const [lang, words] of Object.entries(WORDS)) {
      menu.speak(words)
      const missing = offered.filter((name) => h.panel.findAll((e) => e.dataset.act === name).length === 0)
      assert.deepEqual(missing, [], `every offered action has a control in #menu (${lang})`)
      for (const name of offered) {
        const control = h.panel.findAll((e) => e.dataset.act === name)[0]
        assert.ok(control.getAttribute('aria-label')?.trim(), `${name} has accessible label in ${lang}`)
      }
    }

    menu.open()
    for (const jump of ['first', 'groupBefore', 'groupAfter', 'last']) {
      const btn = h.panel.findAll((e) => e.dataset.act === jump)[0]
      btn.click()
      assert.equal(h.panel.open, true, `${jump} keeps the menu open`)
    }
    assert.deepEqual(called, ['first', 'groupBefore', 'groupAfter', 'last'])
  } finally {
    h.restore()
  }
})

test('what is under the medium follows it: its controls, its orders and its folders', () => {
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
    const menu = createMenu(/** @type {any} */ (h.opener), /** @type {any} */ (h.panel), {
      act: /** @type {any} */ ({ play: () => void called.push('play') }),
      video: { choose() {}, set() {} },
      changeView() {}, lyricsFocus: () => false, lyricsChoose: () => false,
      gamepad() {}, camera() {}, seek() {}, volume() {}, touchVolume() {}, order: (by) => void called.push(`order:${by}`), speak() {},
      show: (what) => void called.push(`show:${what}`), view: (id) => void called.push(`view:${id}`),
      taste: (which, level) => void called.push(`${which}:${level}`),
      now: () => state
    })
    menu.speak(WORDS.en)
    menu.open()
    const one = (/** @type {string} */ name) => h.panel.findAll((e) => e.classList.contains(name))[0]
    const by = (/** @type {string} */ name) => h.panel.findAll((e) => e.dataset.act === name)[0]
    const out = (/** @type {string[]} */ ...names) => names.map((name) => one(name).hidden)
    const offered = () => one('order-choice').children.filter((e) => !e.hidden).map((e) => e.firstElementChild.textContent)

    assert.equal(h.panel.children[0].children[1], one('shows'), 'the medium is the first thing in the sheet, over the sections')
    assert.deepEqual(out('play-block', 'case-block', 'mini-block', 'reading-block'), [false, false, true, true])
    assert.deepEqual(offered(), ['Artist', 'Album', 'Year', 'Last played'])
    assert.deepEqual([by('folders').hidden, by('comicFolders').hidden], [false, true])
    assert.equal(one('worn-block').hidden, false, 'music has a wear setting')

    one('view-choice').children.find((/** @type {any} */ e) => e.dataset.key === 'crate').click()
    one('shows').children.find((/** @type {any} */ e) => e.dataset.key === 'comics').click()
    assert.deepEqual(called, ['view:crate', 'show:comics'])

    Object.assign(state, { medium: 'comics', collection: 'comics' })
    menu.draw()
    assert.deepEqual(out('play-block', 'case-block', 'mini-block', 'reading-block'), [true, true, false, false])
    assert.equal(one('worn-block').hidden, false, 'comics have the wear setting')
    assert.deepEqual(offered(), ['Series', 'Author', 'Year', 'Last read'])
    assert.deepEqual([by('folders').hidden, by('comicFolders').hidden], [true, false])
    const [light, sound] = h.panel.findAll((e) => e.classList.contains('taste-row'))
    assert.deepEqual([light.children[0].textContent, light.children[2].textContent, sound.children[0].textContent, sound.children[2].textContent], ['Warm light', '35%', 'Paper sound', 'Off'])
    state.language = 'es'
    menu.speak(WORDS.es)
    menu.draw()
    assert.deepEqual([light.children[0].textContent, light.children[2].textContent, sound.children[0].textContent, sound.children[2].textContent], ['Luz cálida', '35 %', 'Sonido del papel', 'No'])
    state.language = 'en'
    menu.speak(WORDS.en)
    menu.draw()
    sound.children[1].value = '0.5'
    sound.children[1].dispatchEvent({ type: 'input', stopImmediatePropagation() {} })
    assert.equal(called.at(-1), 'sound:0.5')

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
    assert.deepEqual(out('play-block', 'case-block', 'reading-block'), [true, true, true])
    assert.equal(one('worn-block').hidden, false, 'everything includes music')
    assert.deepEqual(offered(), ['Name', 'Title', 'Year', 'Last used'])
    assert.equal(by('groupBefore').hidden, true, 'by when they were used there are no groups')

    // With nothing to choose between, both kinds of folders are here, or the other could not be added.
    Object.assign(state, { medium: 'music', collection: null, order: 'artist' })
    menu.draw()
    assert.equal(one('shows').hidden, true)
    assert.deepEqual([by('folders').hidden, by('comicFolders').hidden], [false, false])
  } finally {
    h.restore()
  }
})

