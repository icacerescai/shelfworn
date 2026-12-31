import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

/** Minimal DOM + virtual clock harness to test real src/main.js askPace and askRoom behavior in Node. */
function installPage() {
  const g = /** @type {any} */ (globalThis)
  let nowMs = 1000
  let nextTimerId = 1
  /** @type {Map<number, { at: number, fn: Function, args: any[], repeat: number, delay: number }>} */
  const timers = new Map()
  let nextRafId = 1
  /** @type {Map<number, { at: number, fn: FrameRequestCallback }>} */
  const rafs = new Map()
  let timers400 = 0
  let intervalTicks15s = 0
  let rafCallbacks = 0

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
    for (let guard = 0; guard < 40000; guard++) {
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
        if (entry.delay === 400) timers400++
        if (entry.delay === 15000 && entry.repeat) intervalTicks15s++
        if (entry.repeat) entry.at = nowMs + entry.repeat
        else timers.delete(pickId)
        entry.fn(...entry.args)
      } else {
        const entry = rafs.get(pickId)
        if (!entry) continue
        rafs.delete(pickId)
        rafCallbacks++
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
  const win = Object.assign(new EventTarget(), {
    setTimeout: setTimer, clearTimeout: clearTimer, setInterval: setRepeat, clearInterval: clearTimer,
    requestAnimationFrame: reqRaf, cancelAnimationFrame: cancelRaf,
    innerWidth: 1280, innerHeight: 720, outerWidth: 1280, outerHeight: 720, screenX: 0, screenY: 0,
    devicePixelRatio: 1, location: { search: '?full', reload() {} }, screen: { width: 1920, height: 1080 },
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
    getComputedStyle: () => ({ opacity: '0', borderTopLeftRadius: '0px', fontSize: '16px' }),
    localStorage: { getItem: () => null, setItem() {} },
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
    get timers400() { return timers400 },
    get intervalTicks15s() { return intervalTicks15s },
    get rafCallbacks() { return rafCallbacks },
    get pendingRafs() { return rafs.size },
    /** Count of pending timers with delay in [500, 15000] ms (room-check timers), but for the look at the picture 2 s after a return. */
    get activeRoomTimers() {
      let n = 0
      for (const t of timers.values()) if (t.delay >= 500 && t.delay <= 15000 && t.delay !== 2000) n++
      return n
    },
    resetCounts() { timers400 = 0; intervalTicks15s = 0; rafCallbacks = 0 },
    setHidden(/** @type {boolean} */ hidden) {
      doc.hidden = hidden
      doc.dispatchEvent(new Event('visibilitychange'))
    }
  }
}

test('one pace loop runs only on rest without 400 ms polling, and /api/card is not asked while hidden, still, or steady-spinning', async () => {
  const env = installPage()
  let cardRequests = 0
  globalThis.fetch = /** @type {any} */ (async (/** @type {string} */ url) => {
    if (url.startsWith('/api/albums')) return new Response(JSON.stringify([{ id: 'a1', title: 'Album', artist: 'Artist', year: 2000, discs: 1, hasCover: false, hasDiscArt: false }]))
    if (url === '/api/config') return new Response(JSON.stringify({ output: 'direct', away: false, library: false, lyrics: false }))
    if (url === '/api/card') {
      cardRequests++
      return new Response(JSON.stringify({ free: 4000 }))
    }
    return new Response(JSON.stringify({}))
  })

  /** @type {(s: { playing: boolean, albumId: string | null, trackId: string | null }) => void} */
  let emitChanged = () => {}

  /** @type {{ cases: number, fade: number, full: boolean }[]} */
  const draws = []
  const g = /** @type {any} */ (globalThis)
  g.__A4_HOOKS = {
    setEmit(/** @type {typeof emitChanged} */ fn) { emitChanged = fn },
    onDraw(/** @type {any[]} */ cases, /** @type {any} */ view, /** @type {any} */ turned) {
      draws.push({ cases: cases.length, fade: view.fade, full: turned === undefined })
      for (const c of cases) c.seen = true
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
              export const skinTexture = () => ({ image: { data: new Uint8Array(4) }, dispose() {} })
              export const maskTexture = () => ({ dispose() {} })
              export async function createStage() {
                return {
                  renderer: { getContext: () => ({}), domElement: globalThis.__A4_HOOKS.stageEl, resetState() {} },
                  card: 'NVIDIA GeForce RTX 4070', modest: false,
                  compile: async () => {}, prepareWear: async () => {}, warm() {}, look() {}, setLight: () => false, refuses: () => false,
                  resize: () => true, reshape() {}, canRest: () => false, light: () => false, feed() {}, send: () => Promise.resolve(),
                  lookFrom() {}, inFrame: () => true, pick: () => -1, onDisc: () => false,
                  planeOf: () => null, roundDisc: () => null,
                  draw(cases, view, turned) { globalThis.__A4_HOOKS.onDraw(cases, view, turned) }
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
                globalThis.__A4_HOOKS.setEmit(on.changed)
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
    await env.advance(3000)

    // 1. Start playing (visible spinning disc, calm > 2) and trigger 3 resizes spaced 500 ms apart.
    emitChanged({ playing: true, albumId: 'a1', trackId: 't1' })
    await env.advance(2000)
    env.resetCounts()
    cardRequests = 0
    for (let i = 0; i < 3; i++) {
      env.win.dispatchEvent(new Event('resize'))
      await env.advance(500)
    }
    // Reset cardRequests after the 3 explicit resizes to measure 60 s of steady spinning (calm > 2).
    cardRequests = 0
    env.resetCounts()
    await env.advance(60000)
    const steadyPaceTimers400 = env.timers400
    const steadyCardRequests = cardRequests

    // 2. Pause playback so the shelf rests: only ONE 13-rAF pace probe must run after the 3 resizes (not 39).
    let drawsDuringRest = 0
    const origDraw = cds.stage.draw
    cds.stage.draw = (/** @type {any[]} */ ...args) => { drawsDuringRest++; return origDraw(...args) }
    env.resetCounts()
    emitChanged({ playing: false, albumId: 'a1', trackId: 't1' })
    await env.advance(10000) // disc winds down, rests, and runs single pace probe
    const paceRafsOnly = env.rafCallbacks - drawsDuringRest
    cds.stage.draw = origDraw
    assert.equal(paceRafsOnly, 13, `only one 13-rAF pace probe must run on rest after 3 resizes (got ${paceRafsOnly})`)

    // Now visible & completely still for 60 s: zero /api/card requests and zero 15 s interval wakeups.
    cardRequests = 0
    env.resetCounts()
    await env.advance(60000)
    const stillCardRequests = cardRequests
    const stillIntervalTicks = env.intervalTicks15s
    const stillPaceTimers400 = env.timers400

    // 3. Hidden for 60 s (even with a resize event while hidden): zero /api/card requests and zero timers.
    env.setHidden(true)
    cardRequests = 0
    env.resetCounts()
    env.win.dispatchEvent(new Event('resize'))
    await env.advance(60000)
    const hiddenCardRequests = cardRequests
    const hiddenIntervalTicks = env.intervalTicks15s
    const hiddenPaceTimers400 = env.timers400

    assert.deepEqual(
      {
        steadyPaceTimers400,
        steadyCardRequests,
        stillCardRequests,
        stillIntervalTicks,
        stillPaceTimers400,
        hiddenCardRequests,
        hiddenIntervalTicks,
        hiddenPaceTimers400
      },
      {
        steadyPaceTimers400: 0,
        steadyCardRequests: 0,
        stillCardRequests: 0,
        stillIntervalTicks: 0,
        stillPaceTimers400: 0,
        hiddenCardRequests: 0,
        hiddenIntervalTicks: 0,
        hiddenPaceTimers400: 0
      }
    )

    // 4. Visible active movement for 20 s still asks /api/card once at the 15 s mark.
    env.setHidden(false)
    await env.advance(500)
    cardRequests = 0
    for (let s = 0; s < 20; s++) {
      cds.state.goal += 0.5
      cds.wake()
      await env.advance(1000)
    }
    assert.ok(cardRequests >= 1, `active visible movement over 20 s must still check /api/card (${cardRequests})`)

    // 5. Hide and return in quick succession, five times (with a pending pace probe from resize):
    //    must keep one frame loop, at most one pace probe, at most one room timer, and a non-black full first picture on return.
    env.win.dispatchEvent(new Event('resize'))
    await env.advance(250) // triggers askPace() and fit()
    cds.state.scroll = cds.state.goal + 0.25
    cds.wake()
    let maxRoomTimers = 0
    const gaps = [5, 8, 20, 4, 12]
    for (const gap of gaps) {
      env.setHidden(true)
      assert.equal(env.pendingRafs, 0, 'hiding must cancel queued frame/pace rAFs')
      assert.equal(env.activeRoomTimers, 0, 'hiding must clear room timer')
      await env.advance(gap)
      draws.length = 0
      env.resetCounts()
      env.setHidden(false)
      assert.equal(env.pendingRafs, 1, 'returning must queue exactly one frame loop')
      maxRoomTimers = Math.max(maxRoomTimers, env.activeRoomTimers)
      assert.ok(env.activeRoomTimers <= 1, `at most one room timer on return (got ${env.activeRoomTimers})`)
      if (gap !== gaps.at(-1)) await env.advance(gap)
    }
    // First frame right after the 5th return must draw a full non-black scene.
    await env.advance(20)
    assert.equal(draws.length, 1, 'exactly one frame loop runs on the first vsync after 5th return')
    assert.equal(draws[0].full, true, 'first picture on return must be a full-scene draw')
    assert.ok(draws[0].cases >= 1 && draws[0].fade > 0, `first picture on return must not be black (${JSON.stringify(draws[0])})`)
    // Let shelf settle and finish the single pace probe.
    await env.advance(3000)
    const paceRafsAfterCycles = env.rafCallbacks - draws.length
    assert.ok(paceRafsAfterCycles <= 13, `at most one 13-rAF pace probe after 5 rapid hide/returns (got ${paceRafsAfterCycles})`)
    assert.equal(env.pendingRafs, 0, 'all rAFs must rest once settled after 5 rapid hide/returns')
    assert.equal(env.activeRoomTimers, 0, 'room timer must clear once settled after 5 rapid hide/returns')
    assert.ok(maxRoomTimers <= 1, `never more than one room timer across 5 rapid hide/returns (max ${maxRoomTimers})`)
  } finally {
    hooks.deregister()
  }
})
