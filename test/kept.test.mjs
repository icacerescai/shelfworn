import assert from 'node:assert/strict'
import { test } from 'node:test'

test('a base that does not say whether it opened holds no print back, nor what was kept, nor a glimpse', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const saved = /** @type {any} */ (globalThis).indexedDB
  t.after(() => Object.assign(globalThis, { indexedDB: saved }))
  Object.assign(globalThis, { indexedDB: { open: () => ({}) } })
  const { glimpsesOf, keeper, readKept } = await import('../src/kept.js')
  const settle = () => new Promise((resolve) => setImmediate(resolve))
  /** @type {string[]} */
  const went = []
  // As src/painter.js asks: what cannot be kept is painted all the same.
  void keeper().catch(() => {}).then(() => went.push('print'))
  void readKept(() => {}).catch(() => {}).then(() => went.push('kept'))
  void glimpsesOf(['a']).catch(() => []).then(() => went.push('glimpses'))
  await settle()
  t.mock.timers.tick(5000)
  await settle()
  assert.deepEqual(went.sort(), ['glimpses', 'kept', 'print'])
  // And it is waited for only once: the next prints go at once.
  await assert.rejects(keeper(), /does not open/)
})

test('a base that opens late is used from then on, and the small covers of meanwhile are kept in it', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const saved = { indexedDB: /** @type {any} */ (globalThis).indexedDB, OffscreenCanvas: /** @type {any} */ (globalThis).OffscreenCanvas }
  t.after(() => Object.assign(globalThis, saved))
  /** @type {Map<string, unknown>} */
  const written = new Map()
  /** @type {any[]} */
  const asked = []
  const done = (/** @type {unknown} */ result) => {
    const it = /** @type {any} */ ({ result })
    setImmediate(() => it.onsuccess?.())
    return it
  }
  const db = { transaction: () => ({ objectStore: () => ({ put: (/** @type {unknown} */ what, /** @type {string} */ key) => done(void written.set(key, what)) }) }) }
  Object.assign(globalThis, {
    indexedDB: { open: () => (asked.push({}), asked.at(-1)) },
    OffscreenCanvas: class {
      getContext() { return null }
      async convertToBlob() { return 'small' }
    }
  })
  const { keeper, keepSmall } = await import(`../src/kept.js?late=${process.pid}`)
  const settle = async () => { for (let i = 0; i < 5; i++) await new Promise((resolve) => setImmediate(resolve)) }
  const cover = /** @type {any} */ ({ width: 1, height: 1 })
  const [first, print] = [keepSmall('/first', cover), keeper().catch((/** @type {Error} */ error) => error.message)]
  await settle()
  t.mock.timers.tick(3000)
  assert.equal(await first, 'small', 'what is painted waits for no base')
  assert.match(await print, /does not open/)
  assert.equal(await keepSmall('/second', cover), 'small')
  assert.equal(asked.length, 2, 'each base is asked for once')
  assert.equal(written.size, 0)
  for (const one of asked) Object.assign(one, { result: db }).onsuccess()
  await settle()
  assert.deepEqual([...written.keys()], ['/first', '/second'], 'those of meanwhile are not kept')
  await keepSmall('/third', cover)
  ;(await keeper())('a', /** @type {any} */ ({}))
  assert.deepEqual([...written.keys()], ['/first', '/second', '/third', 'a'], 'it opened, and nothing is kept in it')
})
