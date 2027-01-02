// What the open book is drawn with is made once, serves one book after another, and is let go when nobody is about to read.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { clearDesk, createPainter, prepareDesk } from '../src/reader/paint.js'

test('the desk serves the next book, and is let go a while after the comics are left', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  let [made, gone] = [0, 0]
  const g = /** @type {any} */ (globalThis)
  const was = g.document
  g.document = {
    createElement() {
      made++
      let lost = false
      const gl = new Proxy(/** @type {any} */ ({
        isContextLost: () => lost, getShaderParameter: () => true, getProgramParameter: (/** @type {any} */ _, /** @type {string} */ what) => (what === 'ACTIVE_UNIFORMS' ? 0 : true),
        getParameter: () => 'Test GPU', getExtension: (/** @type {string} */ name) => (name === 'WEBGL_lose_context' ? { loseContext() { lost = true; gone++ } } : null)
      }), { get: (own, name) => own[name] ?? (/^[A-Z]/.test(String(name)) ? name : () => ({})) })
      return { getContext: () => gl, addEventListener() {}, width: 300, height: 150 }
    }
  }
  try {
    prepareDesk(true)
    for (let i = 0; i < 3; i++) createPainter({ smooth: true, layers: 4 }).end()
    assert.deepEqual([made, gone], [1, 0], 'three books, one desk')
    clearDesk()
    assert.equal(gone, 0, 'not in the middle of the change to the music')
    t.mock.timers.tick(1000)
    prepareDesk(true)
    t.mock.timers.tick(10000)
    assert.deepEqual([made, gone], [1, 0], 'a volume was taken in the hand meanwhile')
    clearDesk()
    t.mock.timers.tick(10000)
    assert.equal(gone, 1, 'nobody reads')
    prepareDesk(true)
    assert.equal(made, 2)
    clearDesk()
    t.mock.timers.tick(10000)
  } finally { g.document = was }
})

test('a page with no picture at its back is drawn with something there: a card warns of every drawing that has not', () => {
  const g = /** @type {any} */ (globalThis)
  const was = g.document
  /** What each unit has. @type {Record<string, unknown>} */
  const has = {}
  let unit = 'TEXTURE0'
  let drawn = 0
  /** @type {string[]} */
  const bare = []
  g.document = {
    createElement() {
      const gl = new Proxy(/** @type {any} */ ({
        isContextLost: () => false, getShaderParameter: () => true, getProgramParameter: (/** @type {any} */ _, /** @type {string} */ what) => (what === 'ACTIVE_UNIFORMS' ? 0 : true),
        getParameter: (/** @type {string} */ what) => (what === 'MAX_TEXTURE_SIZE' ? 4096 : 'Test GPU'), getExtension: () => null,
        activeTexture: (/** @type {string} */ to) => (unit = to),
        bindTexture: (/** @type {string} */ target, /** @type {unknown} */ tex) => { if (target === 'TEXTURE_2D') has[unit] = tex },
        drawElements() {
          drawn++
          bare.push(...['TEXTURE0', 'TEXTURE1'].filter((name) => !has[name]))
        }
      }), { get: (own, name) => own[name] ?? (/^[A-Z]/.test(String(name)) ? name : () => ({})) })
      return { getContext: () => gl, addEventListener() {}, width: 300, height: 150 }
    }
  }
  try {
    const painter = createPainter({ smooth: true, layers: 4 })
    const print = { tex: {}, width: 100, height: 150 }
    const leaf = { edge: 1, along: 0, tilt: 0, hold: 0, front: { print }, back: null, through: false, order: 0 }
    painter.draw(/** @type {any} */ ({ leaves: [leaf], spine: 0, top: 0, width: 100, height: 150, way: 1, two: false, thick: [0, 0], closer: { size: 1, x: 0, y: 0 }, light: 1, dots: 1, part: 1 }))
    assert.deepEqual([drawn, bare], [1, []])
  } finally { g.document = was }
})

test('a page goes to the card whole, and never more than a megabyte of it at a time', () => {
  const g = /** @type {any} */ (globalThis)
  const was = g.document
  let skipped = 0
  /** @type {number[][]} */
  const sent = []
  g.document = {
    createElement() {
      const gl = new Proxy(/** @type {any} */ ({
        isContextLost: () => false, getShaderParameter: () => true, getProgramParameter: (/** @type {any} */ _, /** @type {string} */ what) => (what === 'ACTIVE_UNIFORMS' ? 0 : true),
        getParameter: (/** @type {string} */ what) => (what === 'MAX_TEXTURE_SIZE' ? 4096 : 'Test GPU'), getExtension: () => null,
        pixelStorei(/** @type {string} */ what, /** @type {number} */ rows) { if (what === 'UNPACK_SKIP_ROWS') skipped = rows },
        texSubImage2D: (/** @type {any[]} */ ...[, , x, y, width, height]) => void sent.push([x, y, width, height, skipped])
      }), { get: (own, name) => own[name] ?? (/^[A-Z]/.test(String(name)) ? name : () => ({})) })
      return { getContext: () => gl, addEventListener() {}, width: 300, height: 150 }
    }
  }
  try {
    createPainter({ smooth: true, layers: 4 }).page(/** @type {any} */ ({ width: 1079, height: 1659 }))
    let next = 0
    for (const [x, y, width, height, from] of sent) {
      assert.deepEqual([x, y, width, from], [0, next, 1079, next], 'each strip is where it is in the picture')
      assert.ok(width * height * 4 <= 1 << 20, `${width} x ${height}`)
      next += height
    }
    assert.deepEqual([next, skipped], [1659, 0], 'to its last row, and the next picture begins at its first')
  } finally { g.document = was }
})
