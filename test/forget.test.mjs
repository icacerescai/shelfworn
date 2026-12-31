// Deleting what was counted of the person's use: it is gone at once, after starting again, and nothing else is touched.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createForget } from '../src/forget.js'
import { createListening, createReading, createUses, DWELT, LISTENED } from '../src/uses.js'
import { createWear } from '../src/worn.js'

/** A device: `late`, what localStorage was told and is not written yet; `lasts`, the other base. */
function device() {
  const at = { uses: /** @type {string | null} */ (null), lasts: new Map([['place:b', 7]]), day: 1000, ms: 0 }
  const keep = { get: async (/** @type {string} */ k) => at.lasts.get(k), put: async (/** @type {string} */ k, /** @type {any} */ v) => at.lasts.set(k, v), drop: async (/** @type {string} */ k) => at.lasts.delete(k) }
  const open = () => {
    const wear = createWear({ level: 0.5 })
    const uses = createUses({ read: () => at.uses, write: (all) => void (at.uses = all), now: () => at.day, changed: (id, use) => void wear.use(id, use) })
    for (const id of ['a', 'comic:b']) wear.use(id, uses.of(id))
    const [listening, reading] = [createListening(uses, () => at.ms), createReading(uses, () => at.ms)]
    const forget = (/** @type {number} */ until = Infinity) => { listening.forget(); reading.forget(); return uses.forget(until) }
    return { uses, wear, listening, reading, forgetting: createForget({ keep, forget, empty: () => (at.uses ?? '[]') === '[]', now: () => at.day }) }
  }
  return { at, open }
}

test('it is gone at once with its wear, and after starting again; the places stay', async () => {
  const { at, open } = device()
  const it = open()
  it.uses.listened('a', 90000)
  it.uses.turned('comic:b', 900)
  assert.ok(it.wear.active())
  assert.equal(await it.forgetting.all(), true)
  assert.deepEqual([it.uses.of('a'), it.uses.of('comic:b'), it.wear.active(), it.wear.of('a')], [null, null, false, 0])

  const again = open()
  await again.forgetting.start()
  assert.equal(again.uses.of('a'), null)
  assert.deepEqual([...at.lasts], [['place:b', 7]], 'and nothing of it is left behind')
})

test('an app closed before the browser wrote it does not get the old count back, and keeps what is new', async () => {
  const { at, open } = device()
  const it = open()
  it.uses.listened('a', 90000)
  const old = at.uses
  at.day = 2000
  await it.forgetting.all()
  at.uses = old

  at.day = 3000
  const again = open()
  again.uses.listened('new', 20)
  await again.forgetting.start()
  assert.equal(again.uses.of('a'), null)
  assert.equal(again.wear.of('a'), 0)
  assert.deepEqual(again.uses.of('new'), { at: 3000, seconds: 20, pages: 0 })
  const third = open()
  await third.forgetting.start()
  assert.deepEqual([third.uses.of('a'), third.uses.of('new')?.seconds, at.lasts.has('uses-forgotten')], [null, 20, false])
})

test('what sounds and what is open meanwhile begin again from nothing', async () => {
  const { at, open } = device()
  const { uses, listening, reading, forgetting } = open()
  listening.hear('a')
  at.ms += 60000
  listening.hear('a')
  at.ms += (LISTENED - 1) * 1000
  reading.see('comic:b', [0])
  at.ms += DWELT + 1
  reading.see('comic:b', [1])
  at.ms += DWELT + 1
  await forgetting.all()
  reading.close()
  at.ms += (LISTENED - 1) * 1000
  listening.hear('a')
  assert.deepEqual([uses.of('a'), uses.of('comic:b')], [null, null], 'nothing from before comes in afterwards')
  at.ms += 1000
  listening.hear('a')
  assert.equal(uses.of('a')?.seconds, LISTENED)
})

test('where it could not be deleted, it says so', async () => {
  const kept = String('[["a",1,50,0]]')
  const uses = createUses({ read: () => kept, write() {} })
  const keep = { get: async () => null, put: () => Promise.reject(new Error('full')), drop: async () => {} }
  assert.equal(await createForget({ keep, forget: uses.forget, empty: () => kept === '[]' }).all(), false)
})
