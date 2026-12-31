import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

/** Minimal DOM + virtual clock harness to test real src/main.js visibility rest and lyrics sync in Node. */
function installPage() {
  const g = /** @type {any} */ (globalThis)
  let nowMs = 1000
  let nextTimerId = 1
  /** @type {Map<number, { at: number, fn: Function, args: any[], repeat: number }>} */
  const timers = new Map()
  let nextRafId = 1
  /** @type {Map<number, { at: number, fn: FrameRequestCallback }>} */
  const rafs = new Map()
  let rafRequests = 0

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
    rafRequests++
    const id = nextRafId++
    rafs.set(id, { at: nowMs + 16, fn })
    return id
  }
  const cancelRaf = (/** @type {number} */ id) => { rafs.delete(id) }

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
    for (let m = 0; m < 10; m++) await Promise.resolve()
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
      this.clientWidth = 1280
      this.clientHeight = 720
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
  const scenario = process.env.SHELFWORN_VIEW_CASE ?? 'kept'
  const privateWindow = scenario === 'private'
  const savedView = scenario === 'unknown' ? 'removed-view' : scenario === 'first' || privateWindow ? null : 'wave'
  const storage = new Map(savedView ? [['view', savedView]] : [])
  const win = Object.assign(new EventTarget(), {
    setTimeout: setTimer, clearTimeout: clearTimer, setInterval: setRepeat, clearInterval: clearTimer,
    requestAnimationFrame: reqRaf, cancelAnimationFrame: cancelRaf,
    innerWidth: 1280, innerHeight: 720, outerWidth: 1280, outerHeight: 720, screenX: 0, screenY: 0,
    devicePixelRatio: 1, location: { search: scenario === 'query' ? '?view=crate&light' : scenario === 'empty-query' ? '?view=&light' : '?light', reload() {} }, screen: { width: 1920, height: 1080 },
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
    getComputedStyle: () => ({ opacity: '0', borderTopLeftRadius: '0px', fontSize: '16px' }),
    localStorage: { getItem: (/** @type {string} */ key) => { if (privateWindow) throw new Error('storage unavailable'); return storage.get(key) ?? null }, setItem: (/** @type {string} */ key, /** @type {string} */ value) => { if (privateWindow) throw new Error('storage unavailable'); storage.set(key, value) } },
    sessionStorage: { getItem: () => '1', setItem() {} },
    navigator: { language: 'en-US', getGamepads: () => [] }
  })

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
        const px = { data: new Uint8ClampedArray(4), width: 1, height: 1 }
        setTimer(() => this.dispatchEvent(Object.assign(new Event('message'), { data: { job: data.job, print: px, print2: null, front: px, spine: px, native: 1, blind: false } })), 0)
      }
    },
    location: win.location, screen: win.screen,
    innerWidth: 1280, innerHeight: 720, outerWidth: 1280, outerHeight: 720, screenX: 0, screenY: 0,
    devicePixelRatio: 1, localStorage: win.localStorage, sessionStorage: win.sessionStorage,
    matchMedia: win.matchMedia, getComputedStyle: win.getComputedStyle,
    addEventListener: win.addEventListener.bind(win), removeEventListener: win.removeEventListener.bind(win),
    setTimeout: setTimer, clearTimeout: clearTimer, setInterval: setRepeat, clearInterval: clearTimer,
    requestAnimationFrame: reqRaf, cancelAnimationFrame: cancelRaf,
    performance: { now: () => nowMs }
  })
  return {
    win, doc, stageEl, advance,
    get rafRequests() { return rafRequests },
    resetRafRequests() { rafRequests = 0 },
    get pendingRafs() { return rafs.size },
    setHidden(/** @type {boolean} */ hidden) {
      doc.hidden = hidden
      doc.dispatchEvent(new Event('visibilitychange'))
    }
  }
}

test('hiding the page rests rendering and defers lyrics lookups until visible again, then redraws full frame and catches up lyrics', async () => {
  const env = installPage()
  /** @type {string[]} */
  const lyricsFetches = []
  globalThis.fetch = /** @type {any} */ (async (/** @type {string} */ url) => {
    if (url.startsWith('/api/albums')) return new Response(JSON.stringify([{ id: 'a1', title: 'Album', artist: 'Artist', year: 2000, discs: 1, hasCover: false, hasDiscArt: false }]))
    if (url === '/api/config') return new Response(JSON.stringify({ output: 'direct', away: false, library: false, lyrics: true }))
    if (url.startsWith('/api/lyrics/')) {
      const id = url.slice('/api/lyrics/'.length)
      lyricsFetches.push(id)
      return new Response(JSON.stringify({ lines: [`words for ${id}`], times: [0] }))
    }
    return new Response(JSON.stringify({ free: 4000 }))
  })

  /** @type {{ full: boolean }[]} */
  const draws = []
  /** @type {(s: { playing: boolean, albumId: string | null, trackId: string | null }) => void} */
  let emitChanged = () => {}

  const g = /** @type {any} */ (globalThis)
  g.__A3_HOOKS = {
    onStageDraw(/** @type {any[]} */ cases, /** @type {any} */ turned) {
      draws.push({ full: turned === undefined })
      for (const c of cases) c.seen = true
    },
    setEmit(/** @type {typeof emitChanged} */ fn) { emitChanged = fn },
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
              export const skinTexture = () => ({ image: { data: new Uint8Array(4) }, dispose() {} })
              export const maskTexture = () => ({ dispose() {} })
              export async function createStage() {
                return {
                  renderer: { getContext: () => ({}), domElement: globalThis.__A3_HOOKS.stageEl, resetState() {} },
                  card: 'Test', modest: true,
                  compile: async () => {}, prepareWear: async () => {}, warm() {}, look() {}, setLight: () => false, refuses: () => false,
                  resize: () => true, reshape() {}, canRest: () => false, light: () => false, feed() {}, send: () => Promise.resolve(),
                  lookFrom() {}, inFrame: () => true, pick: () => -1, onDisc: () => false,
                  planeOf: () => null, roundDisc: () => null,
                  draw(cases, _view, turned) { globalThis.__A3_HOOKS.onStageDraw(cases, turned) }
                }
              }
            `
          }
        }
        if (p === glassPath) return { format: 'module', shortCircuit: true, source: 'export const createGlass = () => ({ draw: () => 0, setClear() {}, isClear: () => true, changing: () => false })' }
        if (p === beamsPath) return { format: 'module', shortCircuit: true, source: 'export const createBeams = () => ({ warm() {}, draw() {} }); export const colourOf = () => [0.5, 0.5, 0.5]' }
        if (p === sigPath) return { format: 'module', shortCircuit: true, source: 'export const signature = null' }
        if (p === playerPath) {
          return {
            format: 'module',
            shortCircuit: true,
            source: `
              export const createPlayer = (_out, on) => {
                globalThis.__A3_HOOKS.setEmit(on.changed)
                return { ownsVolume: false, volume() {}, position: () => ({ at: 1, of: 100 }), play: async () => {}, pause: async () => {}, resume: async () => {}, skip: async () => {}, seek: async () => {}, loudness: () => null }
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
    await env.advance(2000)
    const scenario = process.env.SHELFWORN_VIEW_CASE ?? 'kept'
    assert.equal(cds.state.view, scenario === 'query' ? 'crate' : scenario === 'kept' ? 'wave' : 'skewed')
    cds.show('shelf')
    assert.equal(cds.state.view, 'shelf')
    if (scenario !== 'private') assert.equal(env.win.localStorage.getItem('view'), 'shelf')

    // 1. Play track t1 while visible: follows lyrics immediately and spins.
    emitChanged({ playing: true, albumId: 'a1', trackId: 't1' })
    await env.advance(500)
    assert.deepEqual(lyricsFetches, ['t1'])
    assert.deepEqual(cds.lyrics.now()?.lines, ['words for t1'])

    // 2. Hide page while spinning, then advance and switch tracks twice while hidden (t2 -> t3).
    env.resetRafRequests()
    draws.length = 0
    lyricsFetches.length = 0
    env.setHidden(true)
    const pendingAfterHide = env.pendingRafs
    await env.advance(1000)
    emitChanged({ playing: true, albumId: 'a1', trackId: 't2' })
    await env.advance(1000)
    emitChanged({ playing: true, albumId: 'a1', trackId: 't3' })
    await env.advance(3000)

    assert.deepEqual(
      { pendingAfterHide, hiddenRafs: env.rafRequests, hiddenDraws: draws.length, hiddenLyricsFetches: lyricsFetches.length },
      { pendingAfterHide: 0, hiddenRafs: 0, hiddenDraws: 0, hiddenLyricsFetches: 0 }
    )

    // 3. Return to visible: immediately draws a full frame (never black) and follows current track t3 only.
    draws.length = 0
    lyricsFetches.length = 0
    env.setHidden(false)
    await env.advance(100)
    assert.ok(draws.length >= 1 && draws[0].full, 'returning from hidden must draw a full frame right away')
    assert.deepEqual(lyricsFetches, ['t3'], 'returning from hidden must follow only the current track')
    assert.deepEqual(cds.lyrics.now()?.lines, ['words for t3'])

    // 4. Hide and return again with the same track t3: redraws full frame with zero redundant lyrics fetches.
    env.setHidden(true)
    await env.advance(500)
    draws.length = 0
    lyricsFetches.length = 0
    env.setHidden(false)
    await env.advance(100)
    assert.ok(draws.length >= 1 && draws[0].full, 'returning with same track must still draw a full frame')
    assert.equal(lyricsFetches.length, 0, 'returning with unchanged track must not refetch lyrics')
  } finally {
    hooks.deregister()
  }
})
