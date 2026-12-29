import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createListening, createReading, createUses, DWELT, LISTENED, MOST, STRETCH, wornFrom, PAGE } from '../src/uses.js'
import { createWear } from '../src/worn.js'
import { ordered } from '../src/order.js'

/** A device that keeps what it is told, and a clock moved by hand. */
function device() {
  const at = { kept: /** @type {string | null} */ (null), day: 1000, ms: 0 }
  const open = () => createUses({ read: () => at.kept, write: (all) => void (at.kept = all), now: () => at.day })
  return { at, open, clock: () => at.ms, pass: (/** @type {number} */ seconds) => { at.ms += seconds * 1000 } }
}

test('what was used is there after starting again, and a library read again finds it by its id', () => {
  const it = device()
  const uses = it.open()
  uses.listened('album-a', 42)
  it.at.day = 2000
  uses.turned('comic:b', 3)
  uses.listened('album-a', 8)
  const again = it.open()
  assert.deepEqual(again.of('album-a'), { at: 2000, seconds: 50, pages: 0 })
  assert.deepEqual(again.of('comic:b'), { at: 2000, seconds: 0, pages: 3 })
  assert.equal(again.of('never'), null)
  assert.equal(again.at('never'), 0)
})

test('it is never of more than so many, and what was used longest ago goes first', () => {
  const it = device()
  const uses = it.open()
  for (let i = 0; i < MOST + 20; i++) {
    it.at.day = i + 1
    uses.listened(`a${i}`, 20)
    if (i === 100) uses.listened('a0', 1) // used again: no longer the oldest
  }
  const again = it.open()
  assert.equal(JSON.parse(String(it.at.kept)).length, MOST)
  assert.equal(again.of('a1'), null)
  assert.ok(again.of('a0'))
  assert.ok(again.of(`a${MOST + 19}`))
})

test('what cannot be read of it is left out, and nothing breaks', () => {
  for (const kept of ['not json', '{"a":1}', 'null', '[["a",1,2],[5,1,1,1],["b",1,1,1]]']) {
    const uses = createUses({ read: () => kept, write() {} })
    assert.equal(uses.of('a'), null)
  }
  assert.ok(createUses({ read: () => '[["b",1,1,1]]', write() {} }).of('b'))
})

test('putting an album on is not listening to it: it counts once it has sounded a while, and from then all of it', () => {
  const it = device()
  const uses = it.open()
  const ears = createListening(uses, it.clock)
  ears.hear('a')
  it.pass(LISTENED - 1)
  ears.hear('b') // skipped before it counted
  it.pass(2)
  ears.hear(null)
  assert.equal(uses.of('a'), null)
  assert.equal(uses.of('b'), null)
  ears.hear('b')
  it.pass(LISTENED)
  ears.hear('b') // two seconds before the pause, and these
  assert.equal(uses.of('b')?.seconds, LISTENED + 2)
  it.pass(3)
  ears.hear('b')
  assert.equal(uses.of('b')?.seconds, LISTENED + 2, 'a few seconds wait to be written together')
  ears.hear('b', true) // unless the page is going
  assert.equal(uses.of('b')?.seconds, LISTENED + 5)
  ears.hear(null)
  it.pass(1000) // paused: nothing sounds
  ears.hear('b')
  assert.equal(uses.of('b')?.seconds, LISTENED + 5)
  it.pass(5000) // the PC slept
  ears.hear('b')
  assert.equal(uses.of('b')?.seconds, LISTENED + 5 + STRETCH)
})

test('pages count when they stayed in front and a page was turned: opening a volume is not reading it', () => {
  const it = device()
  const uses = it.open()
  const eyes = createReading(uses, it.clock)
  const dwell = DWELT / 1000 + 1
  eyes.see('v', [4])
  it.pass(60)
  eyes.close()
  assert.equal(uses.of('v'), null, 'opened and left open, and closed')
  eyes.see('v', [4])
  it.pass(dwell)
  eyes.see('v', [5, 6])
  assert.equal(uses.of('v')?.pages, 1)
  it.pass(1)
  eyes.see('v', [7, 8]) // gone past
  it.pass(dwell)
  eyes.see('v', [5, 6])
  it.pass(1)
  assert.equal(uses.of('v')?.pages, 3)
  eyes.see('v', [7, 8]) // counted a moment ago: not twice
  it.pass(dwell)
  eyes.close()
  assert.equal(uses.of('v')?.pages, 3)
})

test('the time the page is out of sight is not time reading', () => {
  const it = device()
  const uses = it.open()
  const eyes = createReading(uses, it.clock)
  eyes.see('v', [0])
  it.pass(10)
  eyes.see('v', [1])
  it.pass(1)
  eyes.away()
  it.pass(3600)
  eyes.see('v', [1])
  it.pass(1)
  eyes.close()
  assert.equal(uses.of('v')?.pages, 1)
})

test('the shelf shows its use, as it would be, until the person says otherwise, and what they said is kept', () => {
  assert.deepEqual(wornFrom(null), { on: true, level: 0.5 })
  assert.deepEqual(wornFrom('not the setting'), { on: true, level: 0.5 })
  assert.deepEqual(wornFrom(JSON.stringify({ on: false, level: 1 })), { on: false, level: 1 })
  assert.deepEqual(wornFrom(JSON.stringify({ on: true, level: 0 })), { on: true, level: 0 })
  assert.deepEqual(wornFrom(JSON.stringify({ level: 7 })), { on: true, level: 0.5 })
})


test('turning real pages updates the last-read order and wear, including after restart', () => {
  let kept = ''
  let clock = 0
  let wall = 1000
  const wear = createWear({ level: 0.5 })
  const uses = createUses({ read: () => kept, write: (v) => { kept = v }, now: () => wall, changed: (id, use) => wear.use(id, use) })
  const eyes = createReading(uses, () => clock)
  eyes.see('comic:a', [0])
  clock += DWELT + 1
  eyes.close()
  assert.equal(uses.of('comic:a'), null, 'looking without turning is not reading')
  for (const id of ['comic:a', 'comic:b']) {
    eyes.see(id, [0])
    clock += DWELT + 1
    eyes.see(id, [1])
    clock += DWELT + 1
    eyes.close()
    assert.equal(uses.of(id)?.pages, 2)
    assert.ok(wear.of(id) > 0)
    wall += 1000
  }
  const titles = ['a', 'b'].map((id) => ({ id: `comic:${id}`, title: id, artist: id, year: null }))
  assert.equal(ordered(titles, 'recent', uses.at)[0].id, 'comic:b')
  wear.level(0)
  assert.equal(wear.of('comic:b'), 0)
  const again = createUses({ read: () => kept, write() {} })
  const restored = createWear({ level: 0.5 })
  restored.use('comic:b', again.of('comic:b'))
  assert.ok(restored.of('comic:b') > 0)
  assert.equal(ordered(titles, 'recent', again.at)[0].id, 'comic:b')
})

test('how much something was used adds what was listened and what was read, and is kept', () => {
  let kept = /** @type {string | null} */ (null)
  const uses = createUses({ read: () => kept, write: (all) => void (kept = all) })
  assert.equal(uses.much('disc'), 0)
  uses.listened('disc', 100)
  uses.listened('disc', 50)
  uses.turned('comic:a', 6)
  assert.equal(uses.much('disc'), 150)
  assert.equal(uses.much('comic:a'), 6 * PAGE)
  assert.equal(createUses({ read: () => kept, write() {} }).much('disc'), 150)
})
