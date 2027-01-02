/** The page src/main.js runs on in Node: a DOM, a clock that only moves when told, and stand-ins for what draws and plays. */
import { registerHooks } from 'node:module'

const g = /** @type {any} */ (globalThis)

const ELEMENTS = {
  div: 'guides close-up loud',
  p: 'note stuck-says lookup-failed hint first-languages first-themes music-says music-begin browse-path lookup-consent-detail',
  span: 'note-says disc-pad-hint bar-name bar-quality bar-time',
  button: 'note-close stuck-again stuck-leave music-retry fresh more back play read volume-play volume-before before after words volume-after mute row-menu choose browse again done pick-music pick-comics pick-books browse-add browse-close quit lookup-yes lookup-no',
  nav: 'views media',
  input: 'place level path online',
  ul: 'folders browse-list',
  details: 'one-by-one',
  form: 'write add',
  section: 'lookups browser',
  small: 'from-music from-comics from-books asking',
  progress: 'reading',
  a: 'look-up-privacy',
  h1: 'lookup-consent-title'
}

/** What every stand-in stage answers; a test adds to it, or changes it, before `start()`. */
const stage = () => /** @type {any} */ ({
  card: 'Test', modest: true,
  compile: async () => {}, prepareWear: async () => {}, warm() {}, look() {}, setLight: () => false, refuses: () => false,
  resize: () => true, reshape() {}, canRest: () => false, light: () => false, feed() {}, send: () => Promise.resolve(),
  lookFrom() {}, inFrame: () => true, pick: () => -1, onDisc: () => false,
  planeOf: () => null, roundDisc: () => null,
  draw() {}
})

const player = () => /** @type {any} */ ({
  ownsVolume: false, volume() {}, position: () => null,
  play: async () => {}, pause: async () => {}, resume: async () => {}, skip: async () => {}, seek: async () => {}, loudness: () => null
})

export function fakePage({ search = '?light', storage = { getItem: () => null, setItem() {} } } = /** @type {any} */ ({})) {
  let nowMs = 1000
  let nextId = 1
  /** @type {Map<number, { at: number, fn: Function, args: any[], repeat: number, delay: number }>} */
  const timers = new Map()
  /** @type {Map<number, { at: number, fn: FrameRequestCallback }>} */
  const rafs = new Map()
  /** @type {Map<string, any>} */
  const byId = new Map()

  const setTimer = (/** @type {Function} */ fn, /** @type {number} */ ms = 0, /** @type {any[]} */ ...args) => {
    const delay = Math.max(0, Number(ms) || 0)
    timers.set(nextId, { at: nowMs + delay, fn, args, repeat: 0, delay })
    return nextId++
  }
  const setRepeat = (/** @type {Function} */ fn, /** @type {number} */ ms = 0, /** @type {any[]} */ ...args) => {
    const step = Math.max(1, Number(ms) || 1)
    timers.set(nextId, { at: nowMs + step, fn, args, repeat: step, delay: step })
    return nextId++
  }
  const clearTimer = (/** @type {number} */ id) => { timers.delete(id) }
  const reqRaf = (/** @type {FrameRequestCallback} */ fn) => {
    env.rafsAsked++
    rafs.set(nextId, { at: nowMs + 16, fn })
    return nextId++
  }
  const cancelRaf = (/** @type {number} */ id) => { rafs.delete(id) }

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
      const names = () => new Set((this.getAttribute('class') ?? '').split(/\s+/).filter(Boolean))
      /** Written only when it changes, so a class asked for again tells an observer nothing. */
      const put = (/** @type {Set<string>} */ next, /** @type {boolean} */ changed) => { if (changed) this.setAttribute('class', [...next].join(' ')) }
      this.classList = {
        add: (/** @type {string[]} */ ...add) => {
          const cur = names()
          const size = cur.size
          for (const n of add) cur.add(n)
          put(cur, cur.size !== size)
        },
        remove: (/** @type {string[]} */ ...gone) => {
          const cur = names()
          const size = cur.size
          for (const n of gone) cur.delete(n)
          put(cur, cur.size !== size)
        },
        toggle: (/** @type {string} */ name, /** @type {boolean} */ force) => {
          const want = force === undefined ? !this.classList.contains(name) : Boolean(force)
          if (want) this.classList.add(name)
          else this.classList.remove(name)
          return want
        },
        contains: (/** @type {string} */ name) => names().has(name)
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
    setAttribute(/** @type {string} */ name, /** @type {string} */ value) {
      const old = this.getAttribute(name)
      this.attrs.set(name, String(value))
      env.changed(this, name, old)
    }
    removeAttribute(/** @type {string} */ name) {
      const old = this.getAttribute(name)
      if (this.attrs.delete(name)) env.changed(this, name, old)
    }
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
    getAnimations() { return [] }
    setPointerCapture() {}
    releasePointerCapture() {}
    showModal() { this.open = true }
    close() { this.open = false; this.dispatchEvent(new Event('close')) }
  }
  class FakeDialogElement extends FakeElement {}

  const body = new FakeElement('body')
  const docEl = new FakeElement('html')
  const stageEl = new FakeElement('canvas', 'stage')
  for (const [tag, ids] of Object.entries(ELEMENTS)) for (const id of ids.split(' ')) new FakeElement(tag, id)
  for (const id of ['menu', 'settings', 'lookup-consent', 'music', 'stuck']) new FakeDialogElement('dialog', id)
  // As in public/index.html, both start hidden.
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
    querySelector: /** @type {(sel: string) => any} */ (() => null),
    querySelectorAll: /** @type {(sel: string) => any[]} */ (() => [])
  })
  const win = Object.assign(new EventTarget(), {
    setTimeout: setTimer, clearTimeout: clearTimer, setInterval: setRepeat, clearInterval: clearTimer,
    requestAnimationFrame: reqRaf, cancelAnimationFrame: cancelRaf,
    innerWidth: 1280, innerHeight: 720, outerWidth: 1280, outerHeight: 720, screenX: 0, screenY: 0,
    devicePixelRatio: 1, location: { search, reload() {} }, screen: { width: 1920, height: 1080 },
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
    getComputedStyle: () => ({ opacity: '0', borderTopLeftRadius: '0px', fontSize: '16px' }),
    localStorage: storage,
    sessionStorage: { getItem: () => '1', setItem() {} },
    navigator: { language: 'en-US', getGamepads: () => [] },
    cds: /** @type {any} */ (undefined)
  })

  const skin = () => ({ image: { data: new Uint8Array(4) }, dispose() { env.disposed++ } })

  const env = {
    win, doc, byId, stageEl, timers,
    stage: stage(), player: player(),
    /** 'real' leaves src/glass.js as it is. */
    glass: /** @type {any} */ ({ draw: () => 0, setClear() {}, isClear: () => false, changing: () => false }),
    /** More of what the painter answers with, for a test that needs more than the prints. */
    painted: {},
    skin,
    /** What main.js gave createStage, and the player's way of saying something changed. */
    context: /** @type {any} */ (null),
    emit: /** @type {(state: { playing: boolean, albumId: string | null, trackId: string | null }) => void} */ (() => {}),
    changed: /** @type {(target: any, name: string, old: string | null) => void} */ (() => {}),
    ran: /** @type {(timer: { delay: number, repeat: number }) => void} */ (() => {}),
    painterJobs: 0, rafsAsked: 0, rafsRun: 0, disposed: 0,
    get pendingRafs() { return rafs.size },

    /** Moves the clock on by `ms`, running timers and frames in the order they fall due. */
    async advance(/** @type {number} */ ms) {
      const target = nowMs + ms
      const settle = async () => { for (let m = 0; m < 10; m++) await Promise.resolve() }
      for (let guard = 0; guard < 50000; guard++) {
        await settle()
        let nextAt = Infinity
        /** @type {'timer' | 'raf' | null} */
        let kind = null
        let pickId = 0
        for (const [id, t] of timers) if (t.at <= target && t.at < nextAt) { nextAt = t.at; kind = 'timer'; pickId = id }
        for (const [id, r] of rafs) if (r.at <= target && r.at < nextAt) { nextAt = r.at; kind = 'raf'; pickId = id }
        if (!kind) break
        nowMs = nextAt
        if (kind === 'timer') {
          const entry = /** @type {NonNullable<ReturnType<typeof timers.get>>} */ (timers.get(pickId))
          env.ran(entry)
          if (entry.repeat) entry.at = nowMs + entry.repeat
          else timers.delete(pickId)
          entry.fn(...entry.args)
        } else {
          const entry = /** @type {NonNullable<ReturnType<typeof rafs.get>>} */ (rafs.get(pickId))
          rafs.delete(pickId)
          env.rafsRun++
          entry.fn(nowMs)
        }
      }
      nowMs = target
      await settle()
    },

    setHidden(/** @type {boolean} */ hidden) {
      doc.hidden = hidden
      doc.dispatchEvent(new Event('visibilitychange'))
    },

    /** Answers what the page asks the server: these albums, this config over a plain one, and `other` for the rest. */
    serve(/** @type {any[]} */ albums, /** @type {object} */ config = {}, /** @type {(url: string) => unknown} */ other = () => ({ free: 4000 })) {
      g.fetch = async (/** @type {string} */ url) => {
        if (url.startsWith('/api/albums')) return new Response(JSON.stringify(albums))
        if (url === '/api/config') return new Response(JSON.stringify({ output: 'direct', away: false, library: false, lyrics: false, ...config }))
        return new Response(JSON.stringify(other(url)))
      }
    },

    /** Runs the real src/main.js on this page and gives back what it leaves at window.cds. */
    async start() {
      const source = new Map([
        ['stage.js', `
          export const skinTexture = () => globalThis.fakePage.skin()
          export const maskTexture = () => globalThis.fakePage.skin()
          export async function createStage(_canvas, opts) {
            const page = globalThis.fakePage
            page.context = opts
            page.stage.renderer ??= { getContext: () => ({}), domElement: page.stageEl, resetState() {} }
            return page.stage
          }`],
        ['beams.js', 'export const createBeams = () => ({ warm() {}, draw() {} }); export const colourOf = () => [0.5, 0.5, 0.5]'],
        ['signature.js', 'export const signature = null'],
        ['players/player.js', 'export const createPlayer = (_out, on) => { globalThis.fakePage.emit = on.changed; return globalThis.fakePage.player }']
      ])
      if (env.glass !== 'real') source.set('glass.js', 'export const createGlass = () => globalThis.fakePage.glass')
      const stubs = new Map([...source].map(([file, code]) => [new URL(`../../src/${file}`, import.meta.url).href, code]))
      g.fakePage = env
      // Never taken back: node --test gives each file a process of its own.
      registerHooks({
        load(url, context, nextLoad) {
          const code = stubs.get(url)
          return code === undefined ? nextLoad(url, context) : { format: 'module', shortCircuit: true, source: code }
        }
      })
      await import('../../src/main.js')
      return win.cds
    }
  }

  Object.assign(g, {
    window: win, document: doc,
    Element: FakeElement, HTMLElement: FakeElement, HTMLButtonElement: FakeElement,
    HTMLInputElement: FakeElement, HTMLDialogElement: FakeDialogElement, HTMLCanvasElement: FakeElement,
    MutationObserver: class { observe() {} disconnect() {} takeRecords() { return [] } },
    ResizeObserver: class { observe() {} unobserve() {} disconnect() {} },
    EventSource: class { close() {} },
    Worker: class extends EventTarget {
      postMessage(/** @type {any} */ data) {
        const answer = (/** @type {object} */ said) => this.dispatchEvent(Object.assign(new Event('message'), { data: { job: data.job, ...said } }))
        // Nothing is kept from another day: that is answered at once, without the made-up clock, as the page starts with it.
        if (!data.album) return void queueMicrotask(() => answer({}))
        env.painterJobs++
        const px = { data: new Uint8ClampedArray(4), width: 1, height: 1 }
        setTimer(() => answer({ print: px, print2: null, front: px, spine: px, native: 1, blind: false, ...env.painted }), 0)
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
  return env
}

/** `count` discs with no cover and no art, named a1, a2… */
export const discs = (/** @type {number} */ count) => Array.from({ length: count }, (_, i) => ({
  id: `a${i + 1}`, title: `Album ${String(i).padStart(2, '0')}`, artist: `Artist ${String(i).padStart(2, '0')}`,
  year: 2000 + (i % 20), discs: 1, hasCover: false, hasDiscArt: false
}))
