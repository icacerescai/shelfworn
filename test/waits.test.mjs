import assert from 'node:assert/strict'
import { beforeEach, test } from 'node:test'

// As much of a page as it uses.
const classes = new Set()
const root = { id: '', textContent: '', classList: { add: (/** @type {string} */ c) => void classes.add(c), remove: (/** @type {string} */ c) => void classes.delete(c), contains: (/** @type {string} */ c) => classes.has(c) } }
Object.assign(globalThis, { document: { getElementById: () => null, createElement: () => root, body: { append() {} } } })
const { createWaits } = await import('../src/waits.js')

let clock = 0
/** @type {import('node:test').TestContext['mock']['timers']} */
let timers
/** @type {ReturnType<typeof createWaits>} */
let waits
beforeEach((t) => {
  const { mock } = /** @type {import('node:test').TestContext} */ (t)
  mock.timers.enable({ apis: ['setTimeout'] })
  mock.method(performance, 'now', () => clock)
  timers = mock.timers
  classes.clear()
  root.textContent = ''
  waits = createWaits(() => 'Opening')
})
const after = (/** @type {number} */ ms) => {
  for (let i = 0; i < ms; i += 10) {
    clock += 10
    timers.tick(10)
  }
}
const seen = () => (classes.has('on') ? root.textContent : null)

test('a short wait is never said, nor are two short ones with something seen between them', () => {
  waits.wait(true)
  after(300)
  waits.moves()
  after(700)
  assert.equal(seen(), null)
  waits.wait(true)
  after(300)
  assert.equal(seen(), null)
  waits.wait(false)
  after(2000)
  assert.equal(seen(), null)
  assert.equal(root.textContent, '')
})

test('a long one is said in less than half a second, until it is over, and never for a moment only', () => {
  waits.wait(true)
  after(450)
  assert.equal(seen(), 'Opening')
  waits.moves() // the cover opens meanwhile: it is still the same wait
  after(1000)
  assert.equal(seen(), 'Opening')
  waits.wait(false)
  after(20)
  assert.equal(seen(), null)
  waits.wait(true)
  after(410)
  waits.wait(false)
  after(400)
  assert.equal(seen(), 'Opening')
  after(300)
  assert.equal(seen(), null)
  after(300)
  assert.equal(root.textContent, '', 'and a screen reader finds nothing left')
})

test('what is being done is said in its place, and by itself', () => {
  waits.wait(true)
  after(450)
  waits.say('Unpacking 12%')
  assert.equal(seen(), 'Unpacking 12%')
  waits.say(null)
  assert.equal(seen(), 'Opening')
  waits.wait(false)
  after(1000)
  assert.equal(seen(), null)
  waits.say('Unpacking 40%')
  assert.equal(seen(), 'Unpacking 40%')
  waits.say(null)
  after(700)
  assert.equal(seen(), null)
})

test('with two that wait, it stays until the last of them is done', () => {
  const song = createWaits(() => 'Opening')
  waits.wait(true)
  after(450)
  song.wait(true)
  waits.wait(false)
  after(2000)
  assert.equal(seen(), 'Opening')
  song.wait(false)
  after(20)
  assert.equal(seen(), null)
  after(300)
  assert.equal(root.textContent, '')
})
