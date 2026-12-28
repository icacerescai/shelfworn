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
