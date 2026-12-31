import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

/** Minimal DOM + virtual clock harness to test real src/main.js off-screen disc rendering in Node. */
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

  async function advance(/** @type {number} */ ms) {
    const target = nowMs + ms
    for (let guard = 0; guard < 20000; guard++) {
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
      this.style = { setProperty() {}, getPropertyValue: () => '', removeProperty() {}, transform: '' }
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
    devicePixelRatio: 1, location: { search: '?light', reload() {} }, screen: { width: 1920, height: 1080 },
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
        setTimer(() => this.dispatchEvent(Object.assign(new Event('message'), { data: { job: data.job, print: px, print2: null, front: px, spine: px, native: 1, blind: false, ink: px, lengths: [], inks: { paper: [20, 20, 20], ink: [180, 180, 180], on: [220, 220, 220], soft: [140, 140, 140] }, layout: { rows: [], heads: [], title: { x: 0, y: 0, width: 1, height: 1 }, artist: { x: 0, y: 1, width: 1, height: 1 }, size: 0.5, first: 0.7, more: 0.6, high: 12.1 }, folds: { n: 1, tall: 12.1, pad: 0, width: 1, height: 1 } } })), 0)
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
  return { win, doc, stageEl, advance }
}

test('an off-screen playing disc does not keep drawing, while an on-screen playing disc keeps spinning', async (t) => {
  const env = installPage()
  const albums = Array.from({ length: 30 }, (_, i) => ({
    id: `a${i}`, title: `Album ${String(i).padStart(2, '0')}`, artist: `Artist ${String(i).padStart(2, '0')}`,
    year: 2000 + i, discs: 1, hasCover: false, hasDiscArt: false
  }))
  globalThis.fetch = /** @type {any} */ (async (/** @type {string} */ url) => {
    if (url.startsWith('/api/albums')) return new Response(JSON.stringify(albums))
    if (url.startsWith('/api/tracks/')) return new Response(JSON.stringify([{ id: 't1', title: 'Track 1', seconds: 200 }]))
    if (url === '/api/config') return new Response(JSON.stringify({ output: 'direct', away: false, library: false, lyrics: false }))
    return new Response(JSON.stringify({ free: 4000 }))
  })

  let stageDraws = 0
  let forceSeen = false
  let forceUnseen = false
  /** @type {(s: { playing: boolean, albumId: string | null, trackId: string | null }) => void} */
  let emitChanged = () => {}

  // Simulated Reel audio engine (runs independently of rAF, like src/players/reel.js AudioWorklet).
  const reel = {
    session: 1,
    held: false,
    gliding: false,
    rate: 1,
    at: 10,
    grabs: 0,
    releases: 0,
    timer: /** @type {number} */ (0),
    startAudioClock() {
      if (this.timer) return
      this.timer = env.win.setInterval(() => {
        if (this.held) {
          this.rate = 0
        } else if (this.gliding) {
          this.rate += (1 - this.rate) * 0.25
          this.at += 0.02 * this.rate
          if (Math.abs(1 - this.rate) < 0.005) {
            this.rate = 1
            this.gliding = false
          }
        } else {
          this.at += 0.02
        }
      }, 20)
    },
    grab() {
      if (this.held) return false
      this.held = true
      this.gliding = false
      this.rate = 0
      this.grabs++
      return true
    },
    turn(/** @type {number} */ deltaSeconds) {
      if (this.held) this.at += deltaSeconds
    },
    release(/** @type {boolean} */ still = false) {
      if (!this.held) return
      this.held = false
      this.gliding = true
      this.rate = still ? 0 : 0.25
      this.releases++
    },
    position() {
      return { at: this.at, of: 200, rate: this.rate, scratching: this.held || this.gliding, tapeAt: this.at, session: this.session }
    }
  }

  const g = /** @type {any} */ (globalThis)
  g.__A2_HOOKS = {
    onStageDraw(/** @type {any[]} */ cases) {
      stageDraws++
      const scroll = g.window.cds?.state.scroll ?? 0
      const slots = g.window.cds?.slots() ?? []
      for (let i = 0; i < cases.length; i++) {
        // Simulates a viewport seeing only the 5 cases around the scroll focus (or all if viewport widened, or none if panned off).
        const slot = slots[i]
        cases[i].seen = !forceUnseen && (forceSeen || (typeof slot === 'number' && Math.abs(slot - scroll) <= 2.5))
      }
    },
    setEmit(/** @type {typeof emitChanged} */ fn) { emitChanged = fn },
    reel,
    pick: -1,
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
                  renderer: { getContext: () => ({}), domElement: globalThis.__A2_HOOKS.stageEl, resetState() {} },
                  card: 'Test', modest: true,
                  compile: async () => {}, prepareWear: async () => {}, warm() {}, look() {}, setLight: () => false, refuses: () => false,
                  resize: () => true, reshape() {}, canRest: () => false, light: () => false, feed() {}, send: () => Promise.resolve(),
                  lookFrom() {}, inFrame: () => true, pick: () => globalThis.__A2_HOOKS.pick, onDisc: () => false, onList: () => null,
                  extent: () => ({ left: 100, right: 1180, top: 80, bottom: 640 }),
                  planeOf: () => null, roundDisc: () => ({ turn: 0.25, radius: 0.6 }),
                  printsLast: () => false,
                  draw(cases) { globalThis.__A2_HOOKS.onStageDraw(cases) }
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
                globalThis.__A2_HOOKS.setEmit(on.changed)
                const { reel } = globalThis.__A2_HOOKS
                return {
                  ownsVolume: false, volume() {}, position: () => reel.position(),
                  grab: () => reel.grab(), turn: (d) => reel.turn(d), release: (s) => reel.release(s),
                  play: async () => {}, pause: async () => {}, resume: async () => {}, skip: async () => {}, seek: async () => {}, loudness: () => null
                }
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

    // 1. Play album 0 while it is in sight: it must keep spinning and drawing steadily.
    const firstId = cds.rows.album(0).id
    emitChanged({ playing: true, albumId: firstId, trackId: 't1' })
    await env.advance(2000)
    stageDraws = 0
    const spinBefore = cds.discOf(firstId).spin
    await env.advance(1000)
    const onScreenDraws = stageDraws
    assert.ok(onScreenDraws >= 50, `visible playing disc must keep spinning (${onScreenDraws} draws/s)`)
    assert.notEqual(cds.discOf(firstId).spin, spinBefore, 'visible playing disc angle must advance')

    // 2. Scroll 15 cases away (completely out of reach), let scroll settle, then measure 10 s.
    cds.state.goal = 15
    cds.wake()
    await env.advance(3000)
    stageDraws = 0
    await env.advance(10000)
    const offScreenDraws = stageDraws
    assert.equal(offScreenDraws, 0, 'off-screen playing disc must do zero stage.draw calls over 10 s')

    // 3. Scroll near enough to be in reach (slot 4) yet still off-screen (> 2.5 away): still zero draws.
    cds.state.goal = 4
    cds.wake()
    await env.advance(3000)
    stageDraws = 0
    await env.advance(5000)
    assert.equal(stageDraws, 0, 'in-reach but off-screen playing disc must also do zero stage.draw calls')

    // 4. Even if the playing disc re-enters sight without scrolling (e.g. window widened), it resumes spinning.
    forceSeen = true
    cds.wake()
    await env.advance(500)
    const resumedSpinBefore = cds.discOf(firstId).spin
    stageDraws = 0
    await env.advance(1000)
    assert.ok(stageDraws >= 50, `disc back in sight must resume spinning (${stageDraws} draws/s)`)
    assert.notEqual(cds.discOf(firstId).spin, resumedSpinBefore, 'disc back in sight must advance spin')

    // 5. Scratched disc leaving view in the middle of a hold: must release hold, let music return to normal speed, and rest.
    forceSeen = false
    cds.state.goal = 0
    cds.state.scroll = 0
    reel.startAudioClock()
    cds.choose(0)
    await env.advance(1500)
    cds.toggleLid()
    await env.advance(1500)
    const downHold = Object.assign(new Event('pointerdown'), { isPrimary: true, button: 0, ctrlKey: false, pointerId: 1, pointerType: 'mouse', clientX: 640, clientY: 360 })
    env.stageEl.dispatchEvent(downHold)
    await env.advance(100)
    assert.equal(reel.held, true, 'pointerdown on open playing disc must grab it')
    assert.equal(reel.position().rate, 0, 'held disc must hold music at rate 0')
    // Move open disc out of sight mid-hold (e.g., panned/zoomed off-screen).
    forceUnseen = true
    await env.advance(1500)
    assert.equal(reel.held, false, 'leaving view mid-hold must release the scratch hold')
    assert.equal(reel.position().scratching, false, 'scratch must end after leaving view mid-hold')
    assert.equal(reel.position().rate, 1, 'music must return to normal speed after leaving view mid-hold')
    stageDraws = 0
    await env.advance(2000)
    assert.equal(stageDraws, 0, 'page must rest once out-of-sight scratch has released')

    // 6. Scratched disc leaving view in the middle of a glide (both panned off-screen and via leave()): glide finishes to normal speed and page rests.
    forceUnseen = false
    cds.wake()
    await env.advance(500)
    const downGlide = Object.assign(new Event('pointerdown'), { isPrimary: true, button: 0, ctrlKey: false, pointerId: 2, pointerType: 'mouse', clientX: 640, clientY: 360 })
    env.stageEl.dispatchEvent(downGlide)
    await env.advance(40)
    env.stageEl.dispatchEvent(Object.assign(new Event('pointermove'), { isPrimary: true, button: 0, buttons: 1, ctrlKey: false, pointerId: 2, pointerType: 'mouse', clientX: 680, clientY: 360 }))
    await env.advance(40)
    const upGlide = Object.assign(new Event('pointerup'), { isPrimary: true, button: 0, ctrlKey: false, pointerId: 2, pointerType: 'mouse', clientX: 680, clientY: 360 })
    env.stageEl.dispatchEvent(upGlide)
    await env.advance(40)
    assert.equal(reel.held, false)
    assert.equal(reel.position().scratching, true, 'disc must be mid-glide right after pointerup')
    // First test panning out of sight mid-glide:
    forceUnseen = true
    await env.advance(1500)
    assert.equal(reel.position().scratching, false, 'glide must finish to end of scratch when panned out of sight')
    assert.equal(reel.position().rate, 1, 'music must return to normal speed when panned out of sight mid-glide')
    stageDraws = 0
    await env.advance(1000)
    assert.equal(stageDraws, 0, 'page must rest once off-screen after glide')
    // Then test leaving close-up mid-glide (keyboard/wheel/gamepad/touch):
    forceUnseen = false
    cds.wake()
    await env.advance(500)
    env.stageEl.dispatchEvent(Object.assign(new Event('pointerdown'), { isPrimary: true, button: 0, ctrlKey: false, pointerId: 3, pointerType: 'mouse', clientX: 640, clientY: 360 }))
    await env.advance(40)
    env.stageEl.dispatchEvent(Object.assign(new Event('pointermove'), { isPrimary: true, button: 0, buttons: 1, ctrlKey: false, pointerId: 3, pointerType: 'mouse', clientX: 680, clientY: 360 }))
    await env.advance(40)
    env.stageEl.dispatchEvent(Object.assign(new Event('pointerup'), { isPrimary: true, button: 0, ctrlKey: false, pointerId: 3, pointerType: 'mouse', clientX: 680, clientY: 360 }))
    await env.advance(40)
    assert.equal(reel.position().scratching, true)
    cds.leave()
    await env.advance(1500)
    cds.state.goal = 15
    cds.wake()
    await env.advance(3000)
    assert.equal(reel.position().scratching, false, 'glide must finish to end of scratch after leaving close-up')
    assert.equal(reel.position().rate, 1, 'music must return to normal speed after leaving close-up mid-glide')
    stageDraws = 0
    await env.advance(2000)
    assert.equal(stageDraws, 0, 'page must rest once off-screen after leaving close-up')

    // 7. Paused disc still slowing down when it leaves the view must be at rest and at the right angle when it comes back.
    cds.state.goal = 0
    cds.wake()
    await env.advance(3000)
    // Pause while visible and spinning, then scroll away while still slowing down (whirl > 0, out > 0).
    emitChanged({ playing: false, albumId: firstId, trackId: 't1' })
    await env.advance(150)
    assert.ok(cds.discOf(firstId).whirl > 0 && cds.discOf(firstId).out > 0, 'paused disc is still slowing down before leaving view')
    cds.state.goal = 15
    cds.wake()
    await env.advance(3000)
    const angleWhileAway = cds.discOf(firstId).spin
    assert.equal(cds.discOf(firstId).whirl, 0, 'paused disc off-screen must settle whirl to 0')
    assert.equal(cds.discOf(firstId).out, 0, 'paused disc off-screen must settle out to 0')
    // Scroll back to the paused disc: must already be at rest at its paused angle, with zero further draws after settling.
    cds.state.goal = 0
    cds.wake()
    await env.advance(3000)
    assert.equal(cds.discOf(firstId).whirl, 0, 'returning paused disc must be at rest (whirl 0)')
    assert.equal(cds.discOf(firstId).out, 0, 'returning paused disc must be at rest (out 0)')
    assert.equal(cds.discOf(firstId).spin, angleWhileAway, 'returning paused disc must keep its paused angle')
    stageDraws = 0
    await env.advance(2000)
    assert.equal(stageDraws, 0, 'returning to paused disc must stay at rest')

    // And when another disc plays while a slowing disc leaves view, returning to the old disc finds it at rest and straight (angle 0).
    emitChanged({ playing: true, albumId: firstId, trackId: 't1' })
    await env.advance(1500)
    const otherId = cds.rows.album(15).id
    emitChanged({ playing: true, albumId: otherId, trackId: 't2' })
    await env.advance(150) // firstId is now homing back to straight
    cds.state.goal = 15
    cds.wake()
    await env.advance(3000)
    assert.equal(cds.discOf(firstId).whirl, 0)
    assert.equal(cds.discOf(firstId).out, 0)
    assert.equal(cds.discOf(firstId).spin, 0, 'stopped disc that left view while homing must be straight (angle 0) on return')

    for (const pointerType of ['touch', 'mouse']) {
      await t.test(`a shelf stopped by ${pointerType} leaves the case that comes out by itself answering taps`, async () => {
        const tap = async () => {
          for (const what of ['pointerdown', 'pointerup']) {
            env.stageEl.dispatchEvent(Object.assign(new Event(what), { isPrimary: true, button: 0, ctrlKey: false, pointerId: 9, pointerType, clientX: 640, clientY: 360 }))
            await env.advance(50)
          }
        }
        emitChanged({ playing: false, albumId: firstId, trackId: 't1' })
        cds.state.goal = 15
        await env.advance(3000)
        cds.state.goal = 0
        cds.wake()
        await env.advance(150)
        assert.ok(Math.abs(cds.state.speed) > 2, 'the shelf is going by')
        await tap()
        await env.advance(2000)
        assert.equal(cds.state.chosen, null, 'the touch that stops the shelf takes nothing out')

        cds.choose(Math.round(cds.state.goal)) // as Random and the keys do, with no hand on the shelf
        await env.advance(1500)
        g.__A2_HOOKS.pick = 0
        await tap()
        assert.equal(cds.state.chosen.opening, true, 'a tap opens the case')
        await env.advance(1500)
        await tap()
        assert.equal(cds.state.chosen.opening, false, 'and another shuts it')
        g.__A2_HOOKS.pick = -1
        cds.leave()
        await env.advance(3000)
      })
    }
  } finally {
    env.win.clearInterval(reel.timer)
    hooks.deregister()
  }
})
