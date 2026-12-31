import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { createGlass } from '../src/glass.js'

/** Minimal DOM + virtual clock + WebGL/stage harness that runs real src/main.js and src/glass.js in Node. */
function installPage() {
  const g = /** @type {any} */ (globalThis)
  let nowMs = 1000
  let nextTimerId = 1
  /** @type {Map<number, { at: number, fn: Function, args: any[], repeat: number }>} */
  const timers = new Map()
  let nextRafId = 1
  /** @type {Map<number, { at: number, fn: FrameRequestCallback }>} */
  const rafs = new Map()

  const setTimer = (/** @type {Function} */ fn, /** @type {number} */ ms = 0, /** @type {any[]} */ ...args) => {
    const id = nextTimerId++
    timers.set(id, { at: nowMs + Math.max(0, Number(ms) || 0), fn, args, repeat: 0 })
    return id
  }
  const setRepeat = (/** @type {Function} */ fn, /** @type {number} */ ms = 0, /** @type {any[]} */ ...args) => {
    const id = nextTimerId++
    const step = Math.max(1, Number(ms) || 1)
    timers.set(id, { at: nowMs + step, fn, args, repeat: step })
    return id
  }
  const clearTimer = (/** @type {number} */ id) => { timers.delete(id) }
  const reqRaf = (/** @type {FrameRequestCallback} */ fn) => {
    const id = nextRafId++
    rafs.set(id, { at: nowMs + 16, fn })
    return id
  }
  const cancelRaf = (/** @type {number} */ id) => { rafs.delete(id) }

  /** Advance virtual clock by `ms`, running timers and rAF callbacks in chronological order. */
  async function advance(/** @type {number} */ ms) {
    const target = nowMs + ms
    for (let guard = 0; guard < 10000; guard++) {
      for (let m = 0; m < 10; m++) await Promise.resolve()
      let nextAt = Infinity
      /** @type {'timer' | 'raf' | null} */
      let kind = null
      let pickId = 0
      for (const [id, t] of timers) if (t.at <= target && t.at < nextAt) { nextAt = t.at; kind = 'timer'; pickId = id }
      for (const [id, r] of rafs) if (r.at <= target && r.at < nextAt) { nextAt = r.at; kind = 'raf'; pickId = id }
      if (!kind) break
      nowMs = nextAt
      if (kind === 'timer') {
        const entry = timers.get(pickId)
        if (!entry) continue
        if (entry.repeat) entry.at = nowMs + entry.repeat
        else timers.delete(pickId)
        entry.fn(...entry.args)
      } else {
        const entry = rafs.get(pickId)
        if (!entry) continue
        rafs.delete(pickId)
        entry.fn(nowMs)
      }
    }
    nowMs = target
    await Promise.resolve()
    await Promise.resolve()
  }

  /** @type {Set<{ cb: MutationCallback, targets: Map<any, { filter: Set<string> | null, old: boolean }>, queue: any[], scheduled: boolean }>} */
  const observers = new Set()
  function notifyAttr(/** @type {any} */ target, /** @type {string} */ name, /** @type {string | null} */ oldValue) {
    for (const obs of observers) {
      const cfg = obs.targets.get(target)
      if (!cfg || (cfg.filter && !cfg.filter.has(name))) continue
      obs.queue.push({ type: 'attributes', target, attributeName: name, oldValue: cfg.old ? oldValue : null })
      if (!obs.scheduled) {
        obs.scheduled = true
        queueMicrotask(() => {
          obs.scheduled = false
          const records = obs.queue.splice(0)
          if (records.length) obs.cb(records, /** @type {any} */ (obs))
        })
      }
    }
  }

  class FakeMutationObserver {
    /** @param {MutationCallback} cb */
    constructor(cb) {
      this.cb = cb
      /** @type {Map<any, { filter: Set<string> | null, old: boolean }>} */
      this.targets = new Map()
      /** @type {any[]} */
      this.queue = []
      this.scheduled = false
      observers.add(this)
    }
    observe(/** @type {any} */ target, /** @type {MutationObserverInit} */ opts = {}) {
      // As in a browser: one that asks for attributes in no way is told of none.
      if (!opts.attributes && !opts.attributeFilter && !opts.attributeOldValue) return
      this.targets.set(target, { filter: opts.attributeFilter ? new Set(opts.attributeFilter) : null, old: Boolean(opts.attributeOldValue) })
    }
    disconnect() { this.targets.clear(); observers.delete(this) }
    takeRecords() { return [] }
  }
  class FakeResizeObserver {
    observe() {}
    unobserve() {}
    disconnect() {}
  }

  /** @type {Map<string, any>} */
  const byId = new Map()
  let freshHiddenWrites = 0

  class FakeElement extends EventTarget {
    constructor(/** @type {string} */ tag, /** @type {string} */ id = '') {
      super()
      this.tagName = tag.toUpperCase()
      this.id = id
      this.attrs = new Map()
      this.dataset = {}
      this.style = { setProperty() {}, removeProperty() {}, transform: '' }
      this.children = /** @type {any[]} */ ([])
      /** @type {any} */
      this.parentElement = null
      this.lang = 'en'
      this.clientWidth = 1280
      this.clientHeight = 720
      this.offsetWidth = 20
      this.offsetHeight = 16
      this.value = ''
      this.checked = false
      this._textContent = ''
      this.classList = {
        add: (/** @type {string[]} */ ...names) => {
          const old = this.getAttribute('class')
          const cur = new Set((old ?? '').split(/\s+/).filter(Boolean))
          let changed = false
          for (const n of names) if (!cur.has(n)) { cur.add(n); changed = true }
          if (changed) this.setAttribute('class', [...cur].join(' '))
        },
        remove: (/** @type {string[]} */ ...names) => {
          const old = this.getAttribute('class')
          const cur = new Set((old ?? '').split(/\s+/).filter(Boolean))
          let changed = false
          for (const n of names) if (cur.delete(n)) changed = true
          if (changed) this.setAttribute('class', [...cur].join(' '))
        },
        toggle: (/** @type {string} */ name, /** @type {boolean} */ force) => {
          const has = this.classList.contains(name)
          const want = force === undefined ? !has : Boolean(force)
          if (want) this.classList.add(name)
          else this.classList.remove(name)
          return want
        },
        contains: (/** @type {string} */ name) => (this.getAttribute('class') ?? '').split(/\s+/).includes(name)
      }
      if (id) byId.set(id, this)
    }
    get hidden() { return this.attrs.has('hidden') }
    set hidden(v) {
      if (this.id === 'fresh') freshHiddenWrites++
      // Mirrors Chromium: setting .hidden = true always invokes setAttribute('hidden', ''), queuing a MutationRecord even if already hidden.
      if (v) this.setAttribute('hidden', '')
      else this.removeAttribute('hidden')
    }
    get disabled() { return this.attrs.has('disabled') }
    set disabled(v) {
      if (v) this.setAttribute('disabled', '')
      else this.removeAttribute('disabled')
    }
    get open() { return this.attrs.has('open') }
    set open(v) {
      if (v) this.setAttribute('open', '')
      else this.removeAttribute('open')
    }
    get textContent() { return this._textContent }
    set textContent(v) { this._textContent = String(v ?? '') }
    getAttribute(/** @type {string} */ name) { return this.attrs.has(name) ? this.attrs.get(name) : null }
    setAttribute(/** @type {string} */ name, /** @type {string} */ value) {
      const old = this.getAttribute(name)
      this.attrs.set(name, String(value))
      notifyAttr(this, name, old)
    }
    removeAttribute(/** @type {string} */ name) {
      const had = this.attrs.has(name)
      const old = this.getAttribute(name)
      this.attrs.delete(name)
      if (had) notifyAttr(this, name, old)
    }
    toggleAttribute(/** @type {string} */ name, /** @type {boolean} */ force) {
      const want = force === undefined ? !this.attrs.has(name) : Boolean(force)
      if (want) this.setAttribute(name, '')
      else this.removeAttribute(name)
      return want
    }
    append(/** @type {any[]} */ ...nodes) {
      for (const n of nodes) {
        if (typeof n === 'object' && n) n.parentElement = this
        this.children.push(n)
      }
    }
    appendChild(/** @type {any} */ node) { this.append(node); return node }
    prepend(/** @type {any[]} */ ...nodes) {
      for (const n of nodes) if (typeof n === 'object' && n) n.parentElement = this
      this.children.unshift(...nodes)
    }
    after() {}
    replaceWith() {}
    replaceChildren(/** @type {any[]} */ ...nodes) { this.children = []; this.append(...nodes) }
    remove() {}
    focus() {}
    click() { this.dispatchEvent(new Event('click')) }
    closest() { return null }
    matches() { return false }
    querySelector() { return null }
    querySelectorAll() { return [] }
    getClientRects() { return [] }
    getBoundingClientRect() { return { left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 } }
    getAnimations() { return [] }
    setPointerCapture() {}
    releasePointerCapture() {}
    showModal() { this.open = true }
    close() { this.open = false; this.dispatchEvent(new Event('close')) }
  }
  class FakeDialogElement extends FakeElement {}

  const body = new FakeElement('body')
  const docEl = new FakeElement('html')
  docEl.lang = 'en'
  const stageEl = new FakeElement('canvas', 'stage')
  for (const [id, tag] of [
    ['guides', 'div'], ['note', 'p'], ['note-says', 'span'], ['note-close', 'button'], ['stuck-says', 'p'], ['stuck-again', 'button'], ['stuck-leave', 'button'], ['music-retry', 'button'], ['lookup-failed', 'p'], ['hint', 'p'], ['fresh', 'button'], ['more', 'button'],
    ['views', 'nav'], ['media', 'nav'], ['close-up', 'div'], ['back', 'button'], ['play', 'button'], ['read', 'button'], ['volume-play', 'button'], ['disc-pad-hint', 'span'],
    ['bar-name', 'span'], ['bar-quality', 'span'], ['bar-time', 'span'], ['volume-before', 'button'], ['before', 'button'], ['after', 'button'], ['place', 'input'], ['words', 'button'], ['volume-after', 'button'], ['loud', 'div'], ['mute', 'button'], ['level', 'input'], ['row-menu', 'button'],
    ['path', 'input'], ['online', 'input'], ['first-languages', 'p'], ['first-themes', 'p'], ['music-says', 'p'], ['music-begin', 'p'],
    ['folders', 'ul'], ['choose', 'button'], ['browse', 'button'], ['again', 'button'],
    ['done', 'button'], ['one-by-one', 'details'], ['write', 'form'], ['lookups', 'section'], ['from-music', 'small'], ['from-comics', 'small'], ['from-books', 'small'], ['pick-music', 'button'], ['pick-comics', 'button'], ['pick-books', 'button'], ['reading', 'progress'], ['asking', 'small'],
    ['browser', 'section'], ['browse-path', 'p'], ['browse-list', 'ul'], ['browse-add', 'button'],
    ['browse-close', 'button'], ['quit', 'button'], ['look-up-privacy', 'a'], ['add', 'form'],
    ['lookup-consent-title', 'h1'], ['lookup-consent-detail', 'p'], ['lookup-yes', 'button'], ['lookup-no', 'button']
  ]) new FakeElement(tag, id)
  for (const id of ['menu', 'settings', 'lookup-consent', 'music', 'stuck']) new FakeDialogElement('dialog', id)
  // Matches public/index.html: #fresh starts hidden before watchLibrary() runs.
  byId.get('fresh').attrs.set('hidden', '')
  byId.get('close-up').attrs.set('hidden', '')

  const doc = Object.assign(new EventTarget(), {
    hidden: false,
    title: 'Shelfworn',
    body,
    documentElement: docEl,
    activeElement: null,
    getElementById: (/** @type {string} */ id) => byId.get(id) ?? null,
    createElement: (/** @type {string} */ tag) => (tag === 'dialog' ? new FakeDialogElement(tag) : new FakeElement(tag)),
    createElementNS: (/** @type {string} */ _ns, /** @type {string} */ tag) => new FakeElement(tag),
    querySelector: (/** @type {string} */ sel) => (sel.includes('dialog[open]') ? [...byId.values()].find((e) => e instanceof FakeDialogElement && e.open) ?? null : null),
    querySelectorAll: (/** @type {string} */ sel) => {
      if (sel.includes('#fresh')) return [byId.get('views'), byId.get('fresh'), byId.get('more'), byId.get('note'), byId.get('close-up')].filter(Boolean)
      return []
    }
  })

  const win = Object.assign(new EventTarget(), {
    setTimeout: setTimer,
    clearTimeout: clearTimer,
    setInterval: setRepeat,
    clearInterval: clearTimer,
    requestAnimationFrame: reqRaf,
    cancelAnimationFrame: cancelRaf,
    innerWidth: 1280,
    innerHeight: 720,
    outerWidth: 1280,
    outerHeight: 720,
    screenX: 0,
    screenY: 0,
    devicePixelRatio: 1,
    location: { search: '?light', reload() {} },
    screen: { width: 1920, height: 1080 },
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
    getComputedStyle: () => ({ opacity: '0', borderTopLeftRadius: '0px', fontSize: '16px' }),
    localStorage: { getItem: () => null, setItem() {} },
    sessionStorage: { getItem: () => '1', setItem() {} },
    navigator: { language: 'en-US', getGamepads: () => [] }
  })

  const fakeGl = {
    drawingBufferWidth: 1280,
    drawingBufferHeight: 720,
    isContextLost: () => false,
    TEXTURE_2D: 1, RGBA8: 2, TEXTURE_MIN_FILTER: 3, TEXTURE_MAG_FILTER: 4, LINEAR: 5,
    TEXTURE_WRAP_S: 6, TEXTURE_WRAP_T: 7, CLAMP_TO_EDGE: 8, FRAMEBUFFER: 9, COLOR_ATTACHMENT0: 10,
    VERTEX_SHADER: 11, FRAGMENT_SHADER: 12, LINK_STATUS: 13, SCISSOR_TEST: 14, DEPTH_TEST: 15,
    CULL_FACE: 16, STENCIL_TEST: 17, READ_FRAMEBUFFER: 18, DRAW_FRAMEBUFFER: 19, COLOR_BUFFER_BIT: 20,
    BLEND: 21, FUNC_ADD: 22, ONE: 23, ONE_MINUS_SRC_ALPHA: 24, ZERO: 25, TEXTURE0: 26, TRIANGLES: 27,
    createTexture: () => ({}), bindTexture() {}, texStorage2D() {}, texParameteri() {},
    createFramebuffer: () => ({}), bindFramebuffer() {}, framebufferTexture2D() {},
    createProgram: () => ({}), createShader: () => ({}), shaderSource() {}, compileShader() {},
    attachShader() {}, deleteShader() {}, linkProgram() {}, getProgramParameter: () => true,
    getUniformLocation: () => ({}), createVertexArray: () => ({}), deleteFramebuffer() {},
    deleteTexture() {}, deleteProgram() {}, deleteVertexArray() {}, disable() {}, enable() {},
    blitFramebuffer() {}, viewport() {}, bindVertexArray() {}, blendEquation() {}, blendFuncSeparate() {},
    colorMask() {}, activeTexture() {}, bindSampler() {}, useProgram() {}, uniform1i() {}, uniform2f() {},
    uniform4f() {}, scissor() {}, drawArrays() {}
  }

  Object.assign(g, {
    window: win,
    document: doc,
    Element: FakeElement,
    HTMLElement: FakeElement,
    HTMLButtonElement: FakeElement,
    HTMLInputElement: FakeElement,
    HTMLDialogElement: FakeDialogElement,
    HTMLCanvasElement: FakeElement,
    MutationObserver: FakeMutationObserver,
    ResizeObserver: FakeResizeObserver,
    EventSource: class { close() {} },
    Worker: class extends EventTarget {
      postMessage(/** @type {any} */ data) {
        // Nothing is kept from another day: that is answered at once, without the made-up clock, as the page starts with it.
        if (!data.album) return void queueMicrotask(() => this.dispatchEvent(Object.assign(new Event('message'), { data: { job: data.job } })))
        const px = { data: new Uint8ClampedArray(4), width: 1, height: 1 }
        setTimer(() => this.dispatchEvent(Object.assign(new Event('message'), { data: { job: data.job, print: px, print2: null, front: px, spine: px, native: 1, blind: false } })), 0)
      }
    },
    location: win.location,
    screen: win.screen,
    innerWidth: win.innerWidth,
    innerHeight: win.innerHeight,
    outerWidth: win.outerWidth,
    outerHeight: win.outerHeight,
    screenX: 0,
    screenY: 0,
    devicePixelRatio: 1,
    localStorage: win.localStorage,
    sessionStorage: win.sessionStorage,
    matchMedia: win.matchMedia,
    getComputedStyle: win.getComputedStyle,
    addEventListener: win.addEventListener.bind(win),
    removeEventListener: win.removeEventListener.bind(win),
    setTimeout: setTimer,
    clearTimeout: clearTimer,
    setInterval: setRepeat,
    clearInterval: clearTimer,
    requestAnimationFrame: reqRaf,
    cancelAnimationFrame: cancelRaf,
    performance: { now: () => nowMs }
  })

  return {
    doc, win, byId, stageEl, fakeGl, advance,
    get freshHiddenWrites() { return freshHiddenWrites },
    resetFreshHiddenWrites() { freshHiddenWrites = 0 },
    setHidden(/** @type {boolean} */ hidden) {
      doc.hidden = hidden
      doc.dispatchEvent(new Event('visibilitychange'))
    }
  }
}

test('createGlass ignores no-op attribute writes on #fresh and stirs on real changes', async () => {
  const env = installPage()
  let wakes = 0
  const renderer = /** @type {any} */ ({ getContext: () => env.fakeGl, domElement: env.stageEl, resetState() {} })
  const glass = createGlass(renderer, () => wakes++, { clear: true })
  await Promise.resolve()
  const fresh = env.byId.get('fresh')
  wakes = 0

  // Setting hidden = true when #fresh is already hidden must not stir glass.
  for (let i = 0; i < 5; i++) {
    fresh.hidden = true
    await Promise.resolve()
  }
  assert.equal(wakes, 0, 'no-op hidden=true writes must not stir glass')

  // Actually revealing #fresh must stir glass once.
  fresh.hidden = false
  await Promise.resolve()
  assert.equal(wakes, 1, 'real hidden change must stir glass')
  assert.equal(glass.changing(), true)
})

test('idle shelf #fresh polling causes zero glass stirs or redraws, and hidden page does zero /api/library polls', async () => {
  const env = installPage()
  let libraryPolls = 0
  let stageDraws = 0
  let serverVersion = 1

  const fakeRenderer = { getContext: () => env.fakeGl, domElement: env.stageEl, resetState() {} }
  globalThis.fetch = /** @type {any} */ (async (/** @type {string} */ url) => {
    if (url.startsWith('/api/albums')) return new Response(JSON.stringify([{ id: 'a1', title: 'One', artist: 'Art', year: 2000, discs: 1, hasCover: false, hasDiscArt: false }]))
    if (url === '/api/config') return new Response(JSON.stringify({ output: 'direct', away: false, library: true, lyrics: true }))
    if (url === '/api/library') {
      libraryPolls++
      return new Response(JSON.stringify({ phase: 'ready', folders: [{ path: 'D:\\Music' }], discs: 1, files: 10, read: 10, total: 10, version: serverVersion, art: 1, online: false, asking: 0 }))
    }
    return new Response(JSON.stringify({ free: 4000 }))
  })

  const stagePath = fileURLToPath(new URL('../src/stage.js', import.meta.url))
  const beamsPath = fileURLToPath(new URL('../src/beams.js', import.meta.url))
  const sigPath = fileURLToPath(new URL('../src/signature.js', import.meta.url))
  const playerPath = fileURLToPath(new URL('../src/players/player.js', import.meta.url))
  const g = /** @type {any} */ (globalThis)
  g.__A1_HOOKS = {
    onStageDraw: () => stageDraws++,
    renderer: fakeRenderer
  }

  const hooks = registerHooks({
    load(url, context, nextLoad) {
      if (url.startsWith('file:')) {
        const p = fileURLToPath(url)
        if (p === stagePath) {
          return {
            format: 'module',
            shortCircuit: true,
            source: `
              export const skinTexture = () => ({ image: { data: new Uint8Array(4) }, dispose() {} })
              export const maskTexture = () => ({ dispose() {} })
              export async function createStage() {
                return {
                  renderer: globalThis.__A1_HOOKS.renderer,
                  card: 'Test', modest: true,
                  compile: async () => {}, prepareWear: async () => {}, warm() {}, look() {}, setLight: () => false, refuses: () => false,
                  resize: () => true, reshape() {}, canRest: () => false, light: () => false, feed() {}, send: () => Promise.resolve(),
                  lookFrom() {}, inFrame: () => true, pick: () => -1, onDisc: () => false,
                  planeOf: () => null, roundDisc: () => null,
                  draw(cases) { globalThis.__A1_HOOKS.onStageDraw(); for (const c of cases) c.seen = true }
                }
              }
            `
          }
        }
        if (p === beamsPath) return { format: 'module', shortCircuit: true, source: 'export const createBeams = () => ({ warm() {}, draw() {} }); export const colourOf = () => [0.5, 0.5, 0.5]' }
        if (p === sigPath) return { format: 'module', shortCircuit: true, source: 'export const signature = null' }
        if (p === playerPath) return { format: 'module', shortCircuit: true, source: 'export const createPlayer = () => ({ ownsVolume: false, volume() {}, position: () => null, play: async () => {}, pause: async () => {}, resume: async () => {}, skip: async () => {}, seek: async () => {}, loudness: () => null })' }
      }
      return nextLoad(url, context)
    }
  })

  try {
    await import('../src/main.js')
    // Settle initial startup animations and skins.
    await env.advance(3000)

    // 1. Visible idle shelf for 20 seconds: #fresh stays hidden, zero writes, zero glass stirs, zero stage redraws.
    env.resetFreshHiddenWrites()
    stageDraws = 0
    const pollsBeforeIdle = libraryPolls
    await env.advance(20000)
    const idlePolls = libraryPolls - pollsBeforeIdle
    const idleHiddenWrites = env.freshHiddenWrites
    const idleStageDraws = stageDraws

    // 2. Hide page for 20 seconds: zero /api/library polls and zero redraws.
    env.setHidden(true)
    const pollsBeforeHide = libraryPolls
    stageDraws = 0
    await env.advance(20000)
    const hiddenLibraryPolls = libraryPolls - pollsBeforeHide
    const hiddenStageDraws = stageDraws

    assert.ok(idlePolls >= 5, `visible page still watches library (${idlePolls} polls)`)
    assert.deepEqual(
      { idleHiddenWrites, idleStageDraws, hiddenLibraryPolls, hiddenStageDraws },
      { idleHiddenWrites: 0, idleStageDraws: 0, hiddenLibraryPolls: 0, hiddenStageDraws: 0 }
    )

    // 3. Return to visible with a changed collection version: polls once immediately and shows #fresh.
    serverVersion = 2
    const pollsBeforeReturn = libraryPolls
    stageDraws = 0
    env.setHidden(false)
    await env.advance(100)
    assert.equal(libraryPolls - pollsBeforeReturn, 1, 'returning from hidden must poll /api/library once immediately')
    assert.equal(env.byId.get('fresh').hidden, false, '#fresh must appear on return when collection version changed')
    assert.ok(stageDraws >= 1, 'returning from hidden must redraw the shelf')
  } finally {
    hooks.deregister()
  }
})
