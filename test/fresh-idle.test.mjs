import assert from 'node:assert/strict'
import test from 'node:test'
import { createGlass } from '../src/glass.js'
import { discs, fakePage } from './fixtures/fake-page.mjs'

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

let freshHiddenWrites = 0

/** The shared page, with src/glass.js left as it is: a GL that does nothing, and observers that are told of attributes. */
function page() {
  const env = fakePage()
  env.glass = 'real'
  env.changed = notifyAttr
  Object.assign(globalThis, { MutationObserver: FakeMutationObserver })
  env.doc.querySelector = (sel) => (sel.includes('dialog[open]') ? [...env.byId.values()].find((e) => e.tagName === 'DIALOG' && e.open) ?? null : null)
  env.doc.querySelectorAll = (sel) => (sel.includes('#fresh') ? ['views', 'fresh', 'more', 'note', 'close-up'].map((id) => env.byId.get(id)) : [])
  const fresh = env.byId.get('fresh')
  Object.defineProperty(fresh, 'hidden', {
    get: () => fresh.attrs.has('hidden'),
    set: (v) => {
      freshHiddenWrites++
      // Mirrors Chromium: setting .hidden = true always invokes setAttribute('hidden', ''), queuing a MutationRecord even if already hidden.
      if (v) fresh.setAttribute('hidden', '')
      else fresh.removeAttribute('hidden')
    }
  })
  return env
}

test('createGlass ignores no-op attribute writes on #fresh and stirs on real changes', async () => {
  const env = page()
  let wakes = 0
  const renderer = /** @type {any} */ ({ getContext: () => fakeGl, domElement: env.stageEl, resetState() {} })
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
  const env = page()
  let libraryPolls = 0
  let stageDraws = 0
  let serverVersion = 1

  env.serve(discs(1), { library: true, lyrics: true }, (url) => {
    if (url !== '/api/library') return { free: 4000 }
    libraryPolls++
    return { phase: 'ready', folders: [{ path: 'D:\\Music' }], discs: 1, files: 10, read: 10, total: 10, version: serverVersion, art: 1, online: false, asking: 0 }
  })
  Object.assign(env.stage, {
    renderer: { getContext: () => fakeGl, domElement: env.stageEl, resetState() {} },
    draw(/** @type {any[]} */ cases) { stageDraws++; for (const c of cases) c.seen = true }
  })

  await env.start()
  // Settle initial startup animations and skins.
  await env.advance(3000)

  // 1. Visible idle shelf for 20 seconds: #fresh stays hidden, zero writes, zero glass stirs, zero stage redraws.
  freshHiddenWrites = 0
  stageDraws = 0
  const pollsBeforeIdle = libraryPolls
  await env.advance(20000)
  const idlePolls = libraryPolls - pollsBeforeIdle
  const idleHiddenWrites = freshHiddenWrites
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
})
