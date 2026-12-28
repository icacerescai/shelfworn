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
