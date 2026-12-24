import assert from 'node:assert/strict'
import { test } from 'node:test'
import { SECTIONS, nextSection, controllerLabels, createMenu } from '../src/menu.js'
import { WORDS } from '../src/words.js'
import { KEYS, PRESETS } from '../src/video.js'

test('sections stay in order and wrap both ways', () => {
  assert.deepEqual(SECTIONS, ['music', 'appearance', 'video', 'help'])
  assert.equal(nextSection(0, -1), 3)
  assert.equal(nextSection(3, 1), 0)
})

test('controller vendors select the right button labels', () => {
  assert.deepEqual(controllerLabels('Wireless Controller (Vendor: 054c Product: 0ce6)'), { left: 'L1', right: 'R1', accept: '✕', back: '○', extra: '□ △', menu: 'Options', view: 'Create', stickLeft: 'L3', stickRight: 'R3' })
  assert.deepEqual(controllerLabels('Xbox (Vendor: 045e)'), { left: 'LB', right: 'RB', accept: 'A', back: 'B', extra: 'X Y', menu: '≡', view: 'View', stickLeft: 'LS', stickRight: 'RS' })
  assert.deepEqual(controllerLabels('unknown'), { left: 'L', right: 'R', accept: '1', back: '2', extra: '3 4', menu: 'Menu', view: '9', stickLeft: 'L3', stickRight: 'R3' })
})

test('each section and video hint has words in both languages', () => {
  for (const words of Object.values(WORDS)) {
    for (const key of SECTIONS.map((name) => `section_${name}`).concat(KEYS.map((name) => `video_${name}_hint`))) {
      assert.ok(/** @type {Record<string, string>} */ (words)[key]?.trim(), key)
    }
  }
})

test('menu polling stops while hidden, paused or off the music section, and keeps gamepad hints working', () => {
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
  let intervalTicks = 0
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
      const classes = new Set()
      this.classList = {
        add: (/** @type {string} */ c) => classes.add(c),
        remove: (/** @type {string} */ c) => classes.delete(c),
        contains: (/** @type {string} */ c) => classes.has(c),
        toggle: (/** @type {string} */ c, /** @type {boolean} */ f) => {
          const on = f === undefined ? !classes.has(c) : Boolean(f)
          if (on) classes.add(c)
          else classes.delete(c)
          return on
        }
      }
      this.style = { setProperty() {} }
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
        if (s === '.section-tab') return this.classList.contains('section-tab') || this.className.split(' ').includes('section-tab')
        if (s === '.choice button') return this.tagName === 'BUTTON'
        return false
      })
    }
    /** @param {string} type @param {Function} fn */
    addEventListener(type, fn) { this._listeners.set(type, [...(this._listeners.get(type) ?? []), fn]) }
    /** @param {any} ev */
    dispatchEvent(ev) { for (const fn of this._listeners.get(ev.type) ?? []) fn(ev); return true }
    click() { this.dispatchEvent({ type: 'click', target: this, detail: 1, preventDefault() {} }) }
    showModal() { this.open = true }
    close() { this.open = false; this.dispatchEvent({ type: 'close' }) }
    focus() {}
    blur() {}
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
    shelfworn: { version: '0.3.1' },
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

  try {
    Object.assign(globalThis, {
      window: fakeWindow, document: doc, HTMLElement: FakeElement, HTMLInputElement: FakeElement, Element: FakeElement,
      addEventListener: fakeWindow.addEventListener, matchMedia: () => ({ matches: false }),
      setInterval: fakeWindow.setInterval, clearInterval: fakeWindow.clearInterval,
      requestAnimationFrame: () => 0, cancelAnimationFrame: () => {},
      MutationObserver: FakeMutationObserver,
      localStorage: { getItem: () => null, setItem() {} }
    })
    const state = {
      playing: false,
      sounds: 'Album · Artist',
      place: { at: 10, of: 180 },
      seeks: true,
      level: 0.8,
      muted: false,
      video: { preset: 'auto', values: PRESETS.high, picked: 'high', shape: true },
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
    const menu = createMenu(/** @type {any} */ (opener), /** @type {any} */ (panel), {
      act: /** @type {any} */ (Object.fromEntries(['before', 'play', 'after', 'locate', 'mute', 'closer', 'farther', 'normal', 'full', 'first', 'groupBefore', 'groupAfter', 'last', 'guides', 'folders', 'keys', 'touches', 'lyrics', 'report', 'quit'].map((k) => [k, noop]))),
      video: { choose: noop, set: noop },
      changeView: noop, lyricsFocus: () => false, lyricsChoose: () => false,
      gamepad: noop, camera: noop, seek: noop, volume: noop, touchVolume: noop, order: noop, speak: noop,
      now: () => (nowCalls++, state)
    })
    menu.speak(WORDS.en)

    // 1. Open menu while paused on Music section: 0 intervals armed.
    menu.open()
    assert.equal(panel.open, true)
    assert.equal(intervals.size, 0, 'paused menu on Music section starts no interval')

    // 2. Gamepad connected while menu is open still updates prompts and section arrows.
    const padEvent = Object.assign(new Event('gamepadconnected'), { gamepad: { id: 'Vendor: 054c' } })
    winEvents.dispatchEvent(padEvent)
    const prompts = panel.children[2]
    const tabs = panel.children[0]
    assert.equal(prompts.hidden, false, 'gamepad prompt shows while menu is open')
    assert.ok(tabs.children[0].textContent.includes('L1'), 'section arrow shows pad label')

    // 3. Re-open while playing on Music section: 1 interval armed, ticks while visible.
    menu.close()
    state.playing = true
    menu.open()
    assert.equal(intervals.size, 1, 'playing menu on Music section arms one interval')
    const tick = () => { for (const fn of [...intervals.values()]) { intervalTicks++; fn() } }
    tick()
    assert.equal(intervalTicks, 1)

    // 4. Switching to Appearance / Video / Help stops the interval; back to Music resumes it.
    tabs.children[2].click() // Appearance (index 1)
    assert.equal(intervals.size, 0, 'Appearance section clears interval')
    tabs.children[3].click() // Video (index 2, picked already set)
    assert.equal(intervals.size, 0, 'Video section with picked preset clears interval')
    tabs.children[1].click() // Music (index 0)
    assert.equal(intervals.size, 1, 'returning to Music section while playing re-arms interval')

    // 5. Hiding the page clears the interval; returning redraws and re-arms it.
    doc.hidden = true
    docEvents.dispatchEvent(new Event('visibilitychange'))
    assert.equal(intervals.size, 0, 'hidden page clears menu interval')
    const callsBeforeShow = nowCalls
    doc.hidden = false
    docEvents.dispatchEvent(new Event('visibilitychange'))
    assert.ok(nowCalls > callsBeforeShow, 'returning to visibility redraws menu')
    assert.equal(intervals.size, 1, 'returning to visibility re-arms playing menu interval')

    // 6. Closing clears interval and disconnects #fresh observer.
    menu.close()
    assert.equal(intervals.size, 0)
    assert.ok(observers.every((o) => !o.connected))
    assert.ok(intervalCreated >= 1)
  } finally {
    Object.assign(globalThis, saved)
  }
})
