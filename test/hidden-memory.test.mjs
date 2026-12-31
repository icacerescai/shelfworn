import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

/** Minimal DOM + virtual clock harness to test real src/main.js hidden memory eviction in Node. */
function installPage({ handheld = false } = {}) {
  const g = /** @type {any} */ (globalThis)
  let nowMs = 1000
  let nextTimerId = 1
  /** @type {Map<number, { at: number, fn: Function, args: any[], repeat: number, delay: number }>} */
  const timers = new Map()
  let nextRafId = 1
  /** @type {Map<number, { at: number, fn: FrameRequestCallback }>} */
  const rafs = new Map()

  const setTimer = (/** @type {Function} */ fn, /** @type {number} */ ms = 0, /** @type {any[]} */ ...args) => {
    const delay = Math.max(0, Number(ms) || 0)
    const id = nextTimerId++
    timers.set(id, { at: nowMs + delay, fn, args, repeat: 0, delay })
    return id
  }
  const setRepeat = (/** @type {Function} */ fn, /** @type {number} */ ms = 0, /** @type {any[]} */ ...args) => {
    const id = nextTimerId++
    const step = Math.max(1, Number(ms) || 1)
    timers.set(id, { at: nowMs + step, fn, args, repeat: step, delay: step })
    return id
  }
  const clearTimer = (/** @type {number} */ id) => { timers.delete(id) }
  const reqRaf = (/** @type {FrameRequestCallback} */ fn) => {
    const id = nextRafId++
    rafs.set(id, { at: nowMs + 16, fn })
    return id
  }
  const cancelRaf = (/** @type {number} */ id) => { rafs.delete(id) }

  async function advance(/** @type {number} */ ms) {
    const target = nowMs + ms
    for (let guard = 0; guard < 50000; guard++) {
      for (let m = 0; m < 8; m++) await Promise.resolve()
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
    for (let m = 0; m < 8; m++) await Promise.resolve()
  }

  /** @type {Map<string, any>} */
  const byId = new Map()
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
      this.clientWidth = handheld ? 390 : 1280
      this.clientHeight = handheld ? 844 : 720
      this.offsetWidth = 20
      this.offsetHeight = 16
      this.value = ''
      this.checked = false
      this.textContent = ''
      this.classList = {
        add: (/** @type {string[]} */ ...names) => {
          const cur = new Set((this.getAttribute('class') ?? '').split(/\s+/).filter(Boolean))
          for (const n of names) cur.add(n)
          this.setAttribute('class', [...cur].join(' '))
        },
        remove: (/** @type {string[]} */ ...names) => {
          const cur = new Set((this.getAttribute('class') ?? '').split(/\s+/).filter(Boolean))
          for (const n of names) cur.delete(n)
          this.setAttribute('class', [...cur].join(' '))
        },
        toggle: (/** @type {string} */ name, /** @type {boolean} */ force) => {
          const want = force === undefined ? !this.classList.contains(name) : Boolean(force)
          if (want) this.classList.add(name)
          else this.classList.remove(name)
          return want
        },
        contains: (/** @type {string} */ name) => (this.getAttribute('class') ?? '').split(/\s+/).includes(name)
      }
      if (id) byId.set(id, this)
    }
    get hidden() { return this.attrs.has('hidden') }
    set hidden(v) { if (v) this.setAttribute('hidden', ''); else this.removeAttribute('hidden') }
    get disabled() { return this.attrs.has('disabled') }
    set disabled(v) { if (v) this.setAttribute('disabled', ''); else this.removeAttribute('disabled') }
    get open() { return this.attrs.has('open') }
    set open(v) { if (v) this.setAttribute('open', ''); else this.removeAttribute('open') }
    getAttribute(/** @type {string} */ name) { return this.attrs.has(name) ? this.attrs.get(name) : null }
    setAttribute(/** @type {string} */ name, /** @type {string} */ value) { this.attrs.set(name, String(value)) }
    removeAttribute(/** @type {string} */ name) { this.attrs.delete(name) }
    toggleAttribute(/** @type {string} */ name, /** @type {boolean} */ force) {
      const want = force === undefined ? !this.attrs.has(name) : Boolean(force)
      if (want) this.setAttribute(name, '')
      else this.removeAttribute(name)
      return want
    }
    append(/** @type {any[]} */ ...nodes) {
      for (const n of nodes) if (typeof n === 'object' && n) n.parentElement = this
      this.children.push(...nodes)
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
    setPointerCapture() {}
    releasePointerCapture() {}
    showModal() { this.open = true }
    close() { this.open = false; this.dispatchEvent(new Event('close')) }
  }
  class FakeDialogElement extends FakeElement {}

  const body = new FakeElement('body')
  const docEl = new FakeElement('html')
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
    querySelector: () => null,
    querySelectorAll: () => []
  })
  const win = Object.assign(new EventTarget(), {
    setTimeout: setTimer, clearTimeout: clearTimer, setInterval: setRepeat, clearInterval: clearTimer,
    requestAnimationFrame: reqRaf, cancelAnimationFrame: cancelRaf,
    innerWidth: handheld ? 390 : 1280, innerHeight: handheld ? 844 : 720,
    outerWidth: handheld ? 390 : 1280, outerHeight: handheld ? 844 : 720, screenX: 0, screenY: 0,
    devicePixelRatio: 1, location: { search: '?full', reload() {} },
    screen: { width: handheld ? 390 : 1920, height: handheld ? 844 : 1080 },
    matchMedia: (/** @type {string} */ q) => ({ matches: handheld && q.includes('coarse'), addEventListener() {}, removeEventListener() {} }),
    getComputedStyle: () => ({ opacity: '0', borderTopLeftRadius: '0px', fontSize: '16px' }),
    localStorage: { getItem: () => null, setItem() {} },
    sessionStorage: { getItem: () => '1', setItem() {} },
    navigator: { language: 'en-US', getGamepads: () => [] }
  })

  let painterJobs = 0
  Object.assign(g, {
    window: win, document: doc,
    Element: FakeElement, HTMLElement: FakeElement, HTMLButtonElement: FakeElement,
    HTMLInputElement: FakeElement, HTMLDialogElement: FakeDialogElement, HTMLCanvasElement: FakeElement,
    MutationObserver: class { observe() {}; disconnect() {}; takeRecords() { return [] } },
    ResizeObserver: class { observe() {}; unobserve() {}; disconnect() {} },
    EventSource: class { close() {} },
    Worker: class extends EventTarget {
      postMessage(/** @type {any} */ data) {
        // Nothing is kept from another day: that is answered at once, without the made-up clock, as the page starts with it.
        if (!data.album) return void queueMicrotask(() => this.dispatchEvent(Object.assign(new Event('message'), { data: { job: data.job } })))
        painterJobs++
        const px = { data: new Uint8ClampedArray(4), width: 1, height: 1 }
        setTimer(() => this.dispatchEvent(Object.assign(new Event('message'), { data: { job: data.job, print: px, print2: null, front: px, spine: px, native: 1, blind: false } })), 0)
      }
    },
    location: win.location, screen: win.screen,
    innerWidth: win.innerWidth, innerHeight: win.innerHeight,
    outerWidth: win.outerWidth, outerHeight: win.outerHeight, screenX: 0, screenY: 0,
    devicePixelRatio: 1, localStorage: win.localStorage, sessionStorage: win.sessionStorage,
    matchMedia: win.matchMedia, getComputedStyle: win.getComputedStyle,
    addEventListener: win.addEventListener.bind(win), removeEventListener: win.removeEventListener.bind(win),
    setTimeout: setTimer, clearTimeout: clearTimer, setInterval: setRepeat, clearInterval: clearTimer,
    requestAnimationFrame: reqRaf, cancelAnimationFrame: cancelRaf,
    performance: { now: () => nowMs }
  })
  return {
    win, doc, stageEl, advance,
    get painterJobs() { return painterJobs },
    resetPainterJobs() { painterJobs = 0 },
    get shedTimers60s() {
      let n = 0
      for (const t of timers.values()) if (t.delay === 60000) n++
      return n
    },
    setHidden(/** @type {boolean} */ hidden) {
      doc.hidden = hidden
      doc.dispatchEvent(new Event('visibilitychange'))
    }
  }
}

test('hidden eviction waits 60 s, keeps visible + neighbor + sounding skins, drops far skins/near/quick, survives 5 hides with 1 timer and context loss', async () => {
  const env = installPage()
  const albums = Array.from({ length: 80 }, (_, i) => ({
    id: `a${i}`, title: `Album ${String(i).padStart(2, '0')}`, artist: `Artist ${String(i).padStart(2, '0')}`,
    year: 2000 + (i % 20), discs: 1, hasCover: false, hasDiscArt: false
  }))
  globalThis.fetch = /** @type {any} */ (async (/** @type {string} */ url) => {
    if (url.startsWith('/api/albums')) return new Response(JSON.stringify(albums))
    if (url === '/api/config') return new Response(JSON.stringify({ output: 'direct', away: false, library: false, lyrics: false }))
    return new Response(JSON.stringify({ free: 4000 }))
  })

  let shedCalls = 0
  let disposedTextures = 0
  /** @type {(s: { playing: boolean, albumId: string | null, trackId: string | null }) => void} */
  let emitChanged = () => {}
  /** @type {() => void} */
  let emitTaken = () => {}
  /** @type {() => void} */
  let emitGiven = () => {}
  /** @type {any[]} */
  let lastDrawnCases = []

  const g = /** @type {any} */ (globalThis)
  g.__M1_HOOKS = {
    setEmit(/** @type {typeof emitChanged} */ fn) { emitChanged = fn },
    setContextHooks(/** @type {() => void} */ taken, /** @type {() => void} */ given) { emitTaken = taken; emitGiven = given },
    onShed() { shedCalls++ },
    onDispose() { disposedTextures++ },
    onStageDraw(/** @type {any[]} */ cases) {
      lastDrawnCases = cases
      const scroll = g.window.cds?.state.scroll ?? 0
      const slots = g.window.cds?.slots() ?? []
      for (let i = 0; i < cases.length; i++) {
        const slot = slots[i]
        // Visible window shows 7 cases centered on scroll (slots scroll-3 .. scroll+3).
        cases[i].seen = typeof slot === 'number' && Math.abs(slot - scroll) <= 3
      }
    },
    stageEl: env.stageEl
  }

  const stagePath = fileURLToPath(new URL('../src/stage.js', import.meta.url))
  const glassPath = fileURLToPath(new URL('../src/glass.js', import.meta.url))
  const beamsPath = fileURLToPath(new URL('../src/beams.js', import.meta.url))
  const sigPath = fileURLToPath(new URL('../src/signature.js', import.meta.url))
  const playerPath = fileURLToPath(new URL('../src/players/player.js', import.meta.url))

  const hooks = registerHooks({
    load(url, context, nextLoad) {
      if (url.startsWith('file:')) {
        const p = fileURLToPath(url)
        if (p === stagePath) {
          return {
            format: 'module',
            shortCircuit: true,
            source: `
              export const skinTexture = () => ({ image: { data: new Uint8Array(4) }, dispose() { globalThis.__M1_HOOKS.onDispose() } })
              export const maskTexture = () => ({ image: { data: new Uint8Array(4) }, dispose() { globalThis.__M1_HOOKS.onDispose() } })
              export async function createStage(_canvas, opts) {
                globalThis.__M1_HOOKS.setContextHooks(opts?.taken ?? (() => {}), opts?.given ?? (() => {}))
                return {
                  renderer: { getContext: () => ({}), domElement: globalThis.__M1_HOOKS.stageEl, resetState() {} },
                  card: 'NVIDIA GeForce RTX 4070', modest: false, anisotropy: 1,
                  compile: async () => {}, prepareWear: async () => {}, warm() {}, look() {}, setLight: () => false, canRest: () => false, refuses: () => false,
                  resize: () => true, reshape() {}, light: () => false, feed: () => false, send: () => Promise.resolve(),
                  shed() { globalThis.__M1_HOOKS.onShed() },
                  lookFrom() {}, inFrame: () => true, pick: () => -1, onDisc: () => false,
                  discAt: () => ({ x: 0, y: 0 }),
                  extent: () => ({ left: 100, right: 1180, top: 80, bottom: 640 }),
                  planeOf: () => null, roundDisc: () => null,
                  draw(cases) { globalThis.__M1_HOOKS.onStageDraw(cases) }
                }
              }
            `
          }
        }
        if (p === glassPath) return { format: 'module', shortCircuit: true, source: 'export const createGlass = () => ({ draw: () => 0, setClear() {}, isClear: () => false, changing: () => false })' }
        if (p === beamsPath) return { format: 'module', shortCircuit: true, source: 'export const createBeams = () => ({ warm() {}, draw() {} }); export const colourOf = () => [0.5, 0.5, 0.5]' }
        if (p === sigPath) return { format: 'module', shortCircuit: true, source: 'export const signature = null' }
        if (p === playerPath) {
          return {
            format: 'module',
            shortCircuit: true,
            source: `
              export const createPlayer = (_out, on) => {
                globalThis.__M1_HOOKS.setEmit(on.changed)
                return { ownsVolume: false, volume() {}, position: () => null, play: async () => {}, pause: async () => {}, resume: async () => {}, skip: async () => {}, seek: async () => {}, loudness: () => null }
              }
            `
          }
        }
      }
      return nextLoad(url, context)
    }
  })

  try {
    await import('../src/main.js')
    const { cds } = g.window
    // Let all KEEP=72 skins finish painting.
    await env.advance(5000)
    assert.equal(cds.skins.size, 72, 'baseline desktop shelf fills KEEP=72 skins')

    // Put album at slot 25 (already painted in KEEP=72, yet far off-screen) as the playing disc, and seed a zoomed `near` texture.
    const playingFarId = cds.rows.album(25).id
    assert.ok(cds.skins.has(playingFarId), 'slot 25 must be painted in baseline KEEP=72')
    emitChanged({ playing: true, albumId: playingFarId, trackId: 't1' })
    await env.advance(500)
    cds.near.set(cds.rows.album(0).id, { skin: { print: { dispose() { disposedTextures++ } }, label: { dispose() { disposedTextures++ } }, native: 2048 } })
    assert.equal(cds.near.size, 1)

    // Snapshot skin objects for visible + neighbor slots before hiding.
    const beforeVisibleSkins = new Map()
    for (let slot = -7; slot <= 7; slot++) {
      const id = cds.rows.album(slot).id
      beforeVisibleSkins.set(id, cds.skins.get(id)?.skin)
    }

    // 1. Coming back before 60 s (at 55 s) changes nothing and cancels the timer.
    env.setHidden(true)
    assert.equal(env.shedTimers60s, 1, 'hiding schedules one 60 s shed timer')
    await env.advance(55000)
    env.setHidden(false)
    assert.equal(env.shedTimers60s, 0, 'returning before 60 s cancels shed timer')
    await env.advance(10000)
    assert.equal(cds.skins.size, 72, 'returning before 60 s must evict zero skins')
    assert.equal(cds.near.size, 1, 'returning before 60 s must keep near')
    assert.equal(shedCalls, 0, 'returning before 60 s must not shed quick buffer')

    // 2. Five hides in a row leave exactly one 60 s timer.
    for (let i = 0; i < 5; i++) {
      env.setHidden(true)
      await env.advance(1000)
      if (i < 4) {
        env.setHidden(false)
        await env.advance(100)
      }
    }
    assert.equal(env.shedTimers60s, 1, 'five hides in a row must leave exactly one shed timer')

    // 3. After 60 s hidden, far skins + near + quick are shed; visible + neighbors + playing disc stay.
    disposedTextures = 0
    env.resetPainterJobs()
    await env.advance(60000)
    const skinsAfterShed = cds.skins.size
    assert.ok(skinsAfterShed <= 22 && skinsAfterShed >= 15, `expected ~17-18 kept skins after shedding 72 (got ${skinsAfterShed})`)
    assert.equal(cds.near.size, 0, 'near must be dropped after 60 s hidden')
    assert.equal(shedCalls, 1, 'stage.shed() must be called once after 60 s hidden')
    assert.ok(disposedTextures > 50, `far skin textures must be disposed (${disposedTextures})`)
    assert.ok(cds.skins.has(playingFarId), 'off-screen sounding disc skin must stay')
    for (const [id, skin] of beforeVisibleSkins) {
      assert.equal(cds.skins.get(id)?.skin, skin, `visible/neighbor skin ${id} must stay intact`)
    }

    // Extra 30 s hidden: must not repaint evicted skins while still hidden.
    await env.advance(30000)
    assert.equal(cds.skins.size, skinsAfterShed, 'must not refill evicted skins while still hidden')
    assert.equal(env.painterJobs, 0, 'must spawn zero painter jobs while hidden')

    // 4. Graphics context lost while hidden after shedding, then restored, then return: shelf comes back with exact kept skins.
    emitTaken()
    await env.advance(500)
    emitGiven()
    await env.advance(500)
    lastDrawnCases = []
    env.setHidden(false)
    await env.advance(50)
    assert.ok(lastDrawnCases.length >= 7, 'first picture on return draws all visible cases')
    for (const c of lastDrawnCases) {
      if (c.seen) {
        assert.equal(c.skin, beforeVisibleSkins.get(c.album), `first picture on return uses exact same kept skin for ${c.album}`)
        assert.ok(c.skin.print.image.data, 'kept skin still has CPU pixels for Three.js context restore')
      }
    }

    // 5. First swipe (3 discs) right after return uses already-kept skins with zero missing covers.
    cds.state.goal = 3
    cds.wake()
    await env.advance(50)
    for (let slot = 0; slot <= 6; slot++) {
      const id = cds.rows.album(slot).id
      assert.equal(cds.skins.get(id)?.skin, beforeVisibleSkins.get(id), `first swipe slot ${slot} must already be ready`)
    }

    // 6. Empty shelf / unavailable row (rows.album returns undefined) hidden for 60 s: must neither throw nor skip shedding.
    const origAlbum = cds.rows.album
    cds.rows.album = () => undefined
    cds.near.set('temp', { skin: { print: { dispose() { disposedTextures++ } }, label: { dispose() { disposedTextures++ } }, native: 2048 } })
    const shedsBeforeEmpty = shedCalls
    env.setHidden(true)
    await env.advance(60000)
    cds.rows.album = origAlbum
    assert.equal(cds.near.size, 0, 'empty shelf after 60 s hidden must still drop near')
    assert.equal(shedCalls, shedsBeforeEmpty + 1, 'empty shelf after 60 s hidden must still call stage.shed()')
  } finally {
    hooks.deregister()
  }
})
