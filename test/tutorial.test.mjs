import assert from 'node:assert/strict'
import { test } from 'node:test'
import { EXISTING_KEYS, STEPS, createTutorial, isExistingUser } from '../src/tutorial.js'

/** @param {Record<string, string>} [initial] */
function memoryStore(initial = {}) {
  const map = new Map(Object.entries(initial))
  return {
    map,
    read: (/** @type {string} */ k) => map.get(k) ?? null,
    write: (/** @type {string} */ k, /** @type {string} */ v) => void map.set(k, v)
  }
}

test('tutorial steps stay in order: browse, open, play, menu', () => {
  assert.deepEqual(STEPS, ['browse', 'open', 'play', 'menu'])
})

test('existing users are detected from any prior preference key and never forced into the tutorial', () => {
  for (const key of EXISTING_KEYS) {
    const store = memoryStore({ [key]: '1' })
    assert.equal(isExistingUser(store.read), true, key)
    /** @type {Array<number | null>} */
    const seen = []
    const tut = createTutorial({ read: store.read, write: store.write, changed: (step) => seen.push(step) })
    assert.equal(tut.start({ manual: false, hasDiscs: true, blocked: false }), false)
    assert.equal(tut.active(), false)
    assert.equal(store.map.get('tutorial'), 'existing')
    assert.deepEqual(seen, [])
  }
})

test('tutorial never starts without discs or while folder/consent dialogs are open', () => {
  const store = memoryStore()
  const tut = createTutorial({ read: store.read, write: store.write, changed() {} })
  assert.equal(tut.start({ manual: false, hasDiscs: false, blocked: false }), false)
  assert.equal(tut.start({ manual: false, hasDiscs: true, blocked: true }), false)
  assert.equal(tut.active(), false)
  assert.equal(store.map.get('tutorial'), undefined)
})

test('first-run tutorial walks all four steps once and persists completion', () => {
  const store = memoryStore()
  /** @type {Array<number | null>} */
  const history = []
  const tut = createTutorial({ read: store.read, write: store.write, changed: (step) => history.push(step) })

  assert.equal(tut.start({ manual: false, hasDiscs: true, blocked: false }), true)
  assert.equal(tut.step(), 0)
  // Opening the menu early does not terminate the tutorial before step 4.
  assert.equal(tut.done('menu'), false)
  assert.equal(tut.step(), 0)

  assert.equal(tut.done('browse'), true)
  assert.equal(tut.step(), 1)
  assert.equal(tut.done('open'), true)
  assert.equal(tut.step(), 2)
  assert.equal(tut.done('play'), true)
  assert.equal(tut.step(), 3)
  assert.equal(tut.done('menu'), true)
  assert.equal(tut.active(), false)
  assert.equal(store.map.get('tutorial'), 'done')
  assert.deepEqual(history, [0, 1, 2, 3, null])

  // Once-only: automatic start will not trigger again.
  assert.equal(tut.start({ manual: false, hasDiscs: true, blocked: false }), false)
  assert.equal(tut.active(), false)
})

test('skip ends the tutorial immediately and prevents automatic replay, while manual repeat always restarts', () => {
  const store = memoryStore()
  /** @type {Array<number | null>} */
  const history = []
  const tut = createTutorial({ read: store.read, write: store.write, changed: (step) => history.push(step) })

  assert.equal(tut.start({ manual: false, hasDiscs: true, blocked: false }), true)
  assert.equal(tut.skip(), true)
  assert.equal(tut.active(), false)
  assert.equal(store.map.get('tutorial'), 'skipped')
  assert.equal(tut.skip(), false)
  assert.equal(tut.start({ manual: false, hasDiscs: true, blocked: false }), false)

  // Manual repeat from Help works even after skip or for an existing user.
  assert.equal(tut.start({ manual: true, hasDiscs: true, blocked: false }), true)
  assert.equal(tut.step(), 0)
  // Jumping straight to opening a disc skips step 0 naturally to step 2 (play).
  assert.equal(tut.done('open'), true)
  assert.equal(tut.step(), 2)
  assert.equal(tut.done('play'), true)
  assert.equal(tut.step(), 3)
  assert.equal(tut.done('menu'), true)
  assert.equal(tut.active(), false)
  assert.equal(store.map.get('tutorial'), 'done')
  assert.deepEqual(history, [0, null, 0, 2, 3, null])
})

test('startup writes like seen or video do not suppress first-run tutorial when snapshotted beforehand', () => {
  const store = memoryStore()
  const existing = isExistingUser(store.read)
  assert.equal(existing, false)
  // Startup records seen and auto-measured video before signature.over resolves.
  store.write('seen', '1')
  store.write('video', '{"preset":"auto","picked":"low","card":"Test"}')
  const tut = createTutorial({ read: store.read, write: store.write, existing, changed() {} })
  assert.equal(tut.start({ manual: false, hasDiscs: true, blocked: false }), true)
  assert.equal(tut.step(), 0)
})
