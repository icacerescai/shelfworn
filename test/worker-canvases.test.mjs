// A worker draws each cover and each page once, and is then at rest for a long while: nobody collects what it left. Each canvas it
// is done with gives its memory back there and then, and one that only becomes a file is never on the graphics card.
import assert from 'node:assert/strict'
import { test } from 'node:test'

/** A browser's canvases, of which only the size is told. */
function pretend() {
  /** @type {{ width: number, height: number, asked: any }[]} */
  const all = []
  const world = /** @type {any} */ (globalThis)
  const was = { OffscreenCanvas: world.OffscreenCanvas, createImageBitmap: world.createImageBitmap, self: world.self, postMessage: world.postMessage }
  Object.assign(world, {
    self: world,
    OffscreenCanvas: class {
      asked = null
      constructor(/** @type {number} */ width, /** @type {number} */ height) { this.width = width; this.height = height; all.push(this) }
      getContext(/** @type {string} */ _, /** @type {any} */ how) {
        this.asked ??= how ?? {}
        const own = /** @type {any} */ ({
          measureText: () => ({ width: 1 }),
          getImageData: (/** @type {number} */ _x, /** @type {number} */ _y, /** @type {number} */ width, /** @type {number} */ height) => ({ data: new Uint8ClampedArray(width * height * 4), width, height })
        })
        return new Proxy(own, { get: (o, name) => o[name] ?? (() => {}), set: () => true })
      }
      async convertToBlob() {
        assert.ok(this.width && this.height, 'it was given back before it was a file')
        return 'file'
      }
    },
    createImageBitmap: async (/** @type {any} */ of, /** @type {any} */ how) => ({ width: how?.resizeWidth ?? of.width ?? 1988, height: how?.resizeHeight ?? of.height ?? 3056, close() {} })
  })
  return { all, left: () => all.filter((c) => c.width * c.height > 0), end: () => Object.assign(world, was) }
}

test('the cover and the small pages that are kept as files leave no canvas, here or on the card', async () => {
  const canvases = pretend()
  try {
    await import('../src/reader/decode.js')
    const world = /** @type {any} */ (globalThis)
    for (const how of [{ cover: 512, small: null }, { small: [200, 288], keep: true }]) {
      const done = await new Promise((resolve) => {
        world.postMessage = (/** @type {any} */ said) => said.more || resolve(said) // a cover is seen before it is a file
        void world.onmessage({ data: { job: 1, data: new Blob(['a page']), one: null, double: null, ...how } })
      })
      assert.equal(done.error, undefined)
      assert.equal(done.file, 'file')
    }
    assert.equal(canvases.all.length, 2)
    assert.deepEqual(canvases.left(), [])
    assert.ok(canvases.all.every((c) => c.asked.willReadFrequently), 'the card had a copy of each')
  } finally {
    delete /** @type {any} */ (globalThis).onmessage
    canvases.end()
  }
})

test('what a cover is looked at with, and a drawing that is read, leave no canvas', async () => {
  const canvases = pretend()
  try {
    const [{ discPrint }, { risen }] = await Promise.all([import('../src/art.js'), import('../src/volume/dress.js')])
    const print = discPrint(/** @type {any} */ ({ width: 512, height: 512 }), /** @type {any} */ ({ id: 'a', title: 'A', artist: 'a', year: null, tracks: 3 }), 128)
    assert.deepEqual(canvases.left(), [print], 'only the print itself')
    const pixels = risen(print)
    assert.deepEqual([pixels.width, pixels.height, pixels.data.length], [128, 128, 128 * 128 * 4])
    assert.deepEqual(canvases.left(), [])
  } finally { canvases.end() }
})
