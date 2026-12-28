import assert from 'node:assert/strict'
import { test } from 'node:test'
import { keptOnce } from '../android/web/once.js'
import { store } from '../android/web/store.js'
import { askUntil } from '../src/start.js'

const wait = (/** @type {number} */ ms) => new Promise((resolve) => setTimeout(resolve, ms))

/** What a panel would be told, and a hand on its buttons. */
function panel() {
  /** @type {string[]} */
  const said = []
  /** @type {(what: 'again' | 'leave') => void} */
  let press = () => {}
  let done = false
  return {
    said,
    press: (/** @type {'again' | 'leave'} */ what) => press(what),
    get done() {
      return done
    },
    how: {
      say: (/** @type {string} */ what) => void said.push(what),
      pressed: () => /** @type {Promise<'again' | 'leave'>} */ (new Promise((resolve) => { press = resolve })),
      done: () => void (done = true),
      slow: 30,
      beat: 1
    }
  }
}

test('what comes in time is given at once, and nothing is said', async (t) => {
  const it = panel()
  assert.equal(await askUntil(async () => 'discs', it.how), 'discs')
  await wait(50)
  assert.deepEqual(it.said, [])
  assert.equal(it.done, true)
  t.diagnostic('no timer is left to say it takes long')
})

test('what cannot be read is said, and asked again when Retry is pressed', async (t) => {
  t.mock.method(console, 'error', () => {})
  const it = panel()
  let tries = 0
  const got = askUntil(async () => {
    if (++tries < 3) throw new Error('no')
    return tries
  }, it.how)
  await wait(10)
  assert.deepEqual(it.said, ['failed'])
  it.press('again')
  await wait(20)
  assert.deepEqual(it.said, ['failed', 'again', 'failed'])
  it.press('again')
  assert.equal(await got, 3)
  assert.equal(it.done, true)
})

test('what takes long is said; it is still taken when it comes, and Retry leaves it for another', async () => {
  const late = panel()
  const slow = askUntil(async () => (await wait(60), 'late'), late.how)
  assert.equal(await slow, 'late')
  assert.deepEqual(late.said, ['slow'])

  const it = panel()
  /** @type {AbortSignal[]} */
  const signals = []
  const got = askUntil((signal) => (signals.push(signal) > 1 ? Promise.resolve('second') : new Promise(() => {})), it.how)
  await wait(50)
  assert.deepEqual(it.said, ['slow'])
  it.press('again')
  assert.equal(await got, 'second')
  assert.equal(signals[0].aborted, true, 'the one on its way is left')
})

test('where there is something to go back to, leaving ends it', async (t) => {
  t.mock.method(console, 'error', () => {})
  const it = panel()
  const got = askUntil(async () => { throw new Error('no') }, it.how)
  await wait(10)
  it.press('leave')
  assert.equal(await got, undefined)
  assert.equal(it.done, true)
})

test('a library that did not open is opened again by the next who asks, and only one that failed', async () => {
  let opened = 0
  const open = keptOnce(async () => {
    if (++opened === 1) throw new Error('no room')
    return opened
  })
  await assert.rejects(open(), /no room/)
  assert.deepEqual(await Promise.all([open(), open()]), [2, 2])
  assert.equal(await open(), 2)
})

test("the app's own files that could not be read for want of space are read once there is some", async () => {
  const saved = /** @type {any} */ (globalThis).indexedDB
  let full = true
  const db = { transaction() {
    const change = /** @type {any} */ ({ objectStore: () => ({ get: () => ({ result: 'kept' }) }) })
    queueMicrotask(() => queueMicrotask(() => change.oncomplete()))
    return change
  } }
  Object.assign(globalThis, { indexedDB: { open() {
    const asked = /** @type {any} */ ({ result: db, error: new Error('no space') })
    queueMicrotask(() => (full ? asked.onerror() : asked.onsuccess()))
    return asked
  } } })
  try {
    const own = store('made')
    await assert.rejects(own.get('/data/settings.json'), /no space/)
    full = false
    assert.equal(await own.get('/data/settings.json'), 'kept')
  } finally {
    Object.assign(globalThis, { indexedDB: saved })
  }
})
