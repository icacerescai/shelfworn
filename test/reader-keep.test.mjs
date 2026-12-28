// What is kept on the device of each volume: its small pictures are of one file, and go when it does.
import assert from 'node:assert/strict'
import { beforeEach, test } from 'node:test'
import { createKeep, wholeShelf } from '../src/reader/keep.js'

/** As much of IndexedDB as is asked of it: stores by key, answered a moment later. */
function fakeBase() {
  /** @type {Map<string, Map<string, [any, any]>>} */
  const stores = new Map()
  const later = (/** @type {unknown} */ result) => {
    const asked = /** @type {any} */ ({ result })
    queueMicrotask(() => asked.onsuccess?.())
    return asked
  }
  const db = {
    createObjectStore: (/** @type {string} */ name) => stores.set(name, new Map()),
    transaction(/** @type {string} */ name) {
      const rows = /** @type {Map<string, [any, any]>} */ (stores.get(name))
      const inside = (/** @type {any} */ range) => [...rows.values()].filter(([key]) => !range || range.has(key))
      const change = /** @type {any} */ ({
        commit: () => queueMicrotask(() => change.oncomplete?.()),
        objectStore: () => ({
          get: (/** @type {unknown} */ key) => later(rows.get(JSON.stringify(key))?.[1]),
          put: (/** @type {unknown} */ value, /** @type {unknown} */ key) => rows.set(JSON.stringify(key), [key, value]),
          delete: (/** @type {unknown} */ key) => rows.delete(JSON.stringify(key)),
          getAll: (/** @type {unknown} */ range) => later(inside(range).map(([, value]) => value)),
          getAllKeys: (/** @type {unknown} */ range) => later(inside(range).map(([key]) => key))
        })
      })
      return change
    }
  }
  return {
    open() {
      const asked = /** @type {any} */ ({ result: db })
      queueMicrotask(() => (stores.size || asked.onupgradeneeded(), asked.onsuccess()))
      return asked
    }
  }
}

beforeEach(() => {
  Object.assign(globalThis, {
    indexedDB: fakeBase(),
    // Only the two bounds that are asked for: all of one volume's pages, and all the names that begin so.
    IDBKeyRange: {
      bound: (/** @type {any} */ from, /** @type {any} */ to) => ({
        has: (/** @type {any} */ key) => (Array.isArray(from) ? key[0] === from[0] && key[1] >= from[1] && key[1] <= to[1] : key >= from && key <= to)
      })
    }
  })
})

const small = (/** @type {number} */ width) => ({ file: new Blob(['x']), width, height: 2 * width })
const settle = () => new Promise((done) => setTimeout(done, 5))

test('the small pages of a file that was replaced are not used for the new one', async () => {
  const keep = createKeep()
  keep.smalls('aaaa', '10-1').keep(0, small(100))
  keep.smalls('aaaa', '10-1').keep(1, small(101))
  await settle()
  assert.deepEqual([...(await keep.smalls('aaaa', '10-1').all()).keys()], [0, 1])
  assert.equal((await keep.smalls('aaaa', '12-7').all()).size, 0, 'another size and date, so another file')
  keep.smalls('aaaa', '12-7').keep(0, small(300))
  await settle()
  assert.equal((await keep.smalls('aaaa', '12-7').all()).get(0)?.width, 300)
})

/** A base that cannot be opened so many times first, as Chrome says it while the app that was there before still holds its files. @param {number} times */
function heldBase(times) {
  const { open } = globalThis.indexedDB
  let asks = 0
  Object.assign(globalThis, {
    indexedDB: {
      open(/** @type {string} */ name) {
        if (asks++ >= times) return open(name)
        const asked = /** @type {any} */ ({ error: new DOMException('Internal error opening backing store for indexedDB.open.', 'UnknownError') })
        queueMicrotask(() => asked.onerror())
        return asked
      }
    }
  })
  return () => asks
}

test('what is held for a moment by the app that was there before is opened a little later', async () => {
  await createKeep().put('place:aaaa', 87)
  heldBase(2)
  const keep = createKeep()
  assert.equal(await keep.get('place:aaaa'), 87)
  await keep.put('place:aaaa', 88)
  assert.equal(await keep.get('place:aaaa'), 88)
})

test('what cannot be opened at all is given up, and stays so: no place is written over one that was not read', async () => {
  await createKeep().put('place:aaaa', 87)
  const asks = heldBase(4)
  const keep = createKeep()
  await assert.rejects(keep.get('place:aaaa'), { name: 'UnknownError' })
  await assert.rejects(keep.put('place:aaaa', 0), { name: 'UnknownError' })
  assert.equal(asks(), 4)
  assert.equal(await createKeep().get('place:aaaa'), 87)
})

/** A base that says nothing until it is woken. `what`: that it opened, or what is read of it. @param {'open' | 'get'} what */
function sleepingBase(what) {
  const { open } = globalThis.indexedDB
  let awake = false
  /** @type {(() => void)[]} */
  const waiting = []
  /** @param {any} asked */
  const held = (asked) => {
    const late = /** @type {any} */ ({ get result() { return asked.result } })
    asked.onsuccess = () => (awake ? late.onsuccess?.() : waiting.push(() => late.onsuccess?.()))
    return late
  }
  Object.assign(globalThis, {
    indexedDB: {
      open(/** @type {string} */ name) {
        const asked = /** @type {any} */ (open(name))
        if (what === 'open') return held(asked)
        const { transaction } = asked.result
        asked.result = { ...asked.result, transaction: (/** @type {any} */ ...of) => {
          const change = transaction(...of)
          const { objectStore } = change
          return Object.assign(change, { objectStore: () => ({ ...objectStore(), get: (/** @type {any} */ key) => held(objectStore().get(key)) }) })
        } }
        return asked
      }
    }
  })
  return () => {
    awake = true
    for (const say of waiting.splice(0)) say()
  }
}

for (const what of /** @type {const} */ (['open', 'get'])) {
  test(`a book opens though the base does not answer (${what}), and its place is not written over when it wakes`, async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] })
    const turns = async () => { for (let i = 0; i < 20; i++) await new Promise((done) => setImmediate(done)) }
    await createKeep().put('place:aaaa', 87)
    const wake = sleepingBase(what)
    const keep = createKeep()
    let place = 'waits'
    // As src/comics.js asks before it opens one.
    void keep.get('place:aaaa').catch(() => 0).then((at) => (place = at))
    await turns()
    t.mock.timers.tick(5000)
    await turns()
    assert.equal(place, 0)
    await assert.rejects(keep.put('place:aaaa', 0))
    wake()
    await turns()
    await assert.rejects(keep.put('place:aaaa', 1), /was not read/)
    // Another book is kept, and this one again once its place was read.
    await keep.put('place:bbbb', 5)
    assert.equal(await keep.get('place:bbbb'), 5)
    assert.equal(await keep.get('place:aaaa'), 87)
    await keep.put('place:aaaa', 88)
    assert.equal(await keep.get('place:aaaa'), 88)
  })
}

test('a place written while it is being read again is kept', async () => {
  const keep = createKeep()
  await Promise.all([keep.put('place:aaaa', 90), keep.get('place:aaaa')])
  assert.equal(await keep.get('place:aaaa'), 90)
})

test('the marks of use come back as they were, for that file and that way of reading', async () => {
  const keep = createKeep()
  const pixels = { data: Uint8ClampedArray.from({ length: 4 * 6 * 4 }, (_, i) => i), width: 4, height: 6 }
  await keep.keepWear('aaaa', '10-1', true, pixels)
  assert.deepEqual(await keep.wear('aaaa', '10-1', true), pixels)
  assert.equal(await keep.wear('aaaa', '10-1', false), null, 'the spine is at the other side')
  assert.equal(await keep.wear('aaaa', '12-7', true), null)
  await keep.sweep([{ id: 'aaaa', mark: '12-7' }])
  assert.equal(await keep.wear('aaaa', '10-1', true), null, 'its file is another one now')
})

test('what is kept of volumes no longer there is dropped, and nothing that is the person’s', async () => {
  const keep = createKeep()
  for (const id of ['same', 'changed', 'gone']) {
    await keep.keepCover(id, '1-1', new Blob([id]))
    keep.smalls(id, '1-1').keep(0, small(100))
    keep.smalls(id, '1-1').keep(7, small(100))
    await keep.put(`place:${id}`, 3)
  }
  await keep.put('tastes', { sound: 1 })
  await settle()
  await keep.sweep([{ id: 'same', mark: '1-1' }, { id: 'changed', mark: '2-2' }])
  assert.ok(await keep.cover('same', '1-1'))
  assert.equal((await keep.smalls('same', '1-1').all()).size, 2)
  for (const id of ['changed', 'gone']) {
    assert.equal(await keep.cover(id, '1-1'), null)
    assert.equal((await keep.smalls(id, '1-1').all()).size, 0)
  }
  for (const id of ['same', 'changed', 'gone']) assert.equal(await keep.get(`place:${id}`), 3)
  assert.deepEqual(await keep.get('tastes'), { sound: 1 })
})

test('the shelf is whole only once every folder was looked through', () => {
  const told = (/** @type {string} */ phase, /** @type {(string | null)[]} */ ...troubles) => /** @type {any} */ ({ phase, folders: troubles.map((trouble) => ({ trouble })) })
  assert.equal(wholeShelf(told('ready', null, 'empty')), true)
  assert.equal(wholeShelf(told('new')), true)
  assert.equal(wholeShelf({ ...told('new'), recovering: true }), false)
  assert.equal(wholeShelf({ ...told('new'), settingsUnavailable: true }), false)
  assert.equal(wholeShelf({ ...told('ready'), folders: [{ path: 'x', trouble: null, closed: 1, others: 0, broken: 0, cloud: 0 }] }), false)
  for (const not of [told('looking', null), told('reading', null), told('ready', null, 'away'), told('ready', 'closed')]) assert.equal(wholeShelf(not), false)
})
