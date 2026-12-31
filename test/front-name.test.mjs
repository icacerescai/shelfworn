import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createFrontName, saidOf } from '../src/front-name.js'

const DT = 1 / 60
/** All that is seen of the name while the shelf goes. @param {(t: number) => number} at where it is after so many seconds @param {number} seconds @param {number} [goal] */
function seen(at, seconds, goal) {
  const name = createFrontName()
  let was = at(0)
  return Array.from({ length: Math.round(seconds / DT) }, (_, i) => {
    const scroll = at((i + 1) * DT)
    const now = name.step({ scroll, goal: goal ?? scroll, moved: scroll - was, dt: DT })
    was = scroll
    return now
  })
}

test('at rest it is whole, under the one in front', () => {
  assert.deepEqual(seen(() => 7, 0.5).at(-1), { slot: 7, much: 1, aside: 0, moving: false })
})

test('slowly, it goes along with the one it names and is not seen as it becomes another', () => {
  const all = seen((t) => t * 1.2, 3)
  for (const [i, now] of all.entries()) {
    const before = all[i - 1]
    if (!before) continue
    if (now.slot !== before.slot) assert.ok(now.much < 0.02 && before.much < 0.02, `it changes with ${before.much.toFixed(2)} of it in sight`)
    else assert.ok(now.aside < before.aside, 'to the side the shelf goes to')
    assert.ok(Math.abs(now.much - before.much) < 0.2, 'and never at once')
  }
  assert.ok(all.some(({ much }) => much > 0.9))
})

test('fast, it is gone at once and does not come back until the shelf stops', () => {
  const speed = 20
  const all = seen((t) => Math.min(t, 1) * speed, 2)
  const going = all.slice(12, 58)
  assert.ok(going.every(({ much }) => much < 0.06), 'nothing flickers')
  const after = all.slice(60)
  assert.ok(after.every(({ much }, i) => !i || much >= after[i - 1].much), 'it comes back once')
  assert.ok(Number(all.at(-1)?.much) > 0.99)
})

test('on its way to one far off, it waits to be there', () => {
  const all = seen((t) => 30 * (1 - Math.exp(-t * 5)), 2.5, 30)
  assert.ok(all.filter(({ slot }) => slot < 29).slice(10).every(({ much }) => much < 0.05))
  assert.ok(Number(all.at(-1)?.much) > 0.95)
})

test('a series is not said twice', () => {
  assert.deepEqual(saidOf({ title: 'Late Garden', artist: 'Oda Brink' }), { title: 'Late Garden', by: 'Oda Brink' })
  assert.deepEqual(saidOf({ title: 'Low Tide 3', artist: 'Low Tide', volume: {} }), { title: 'Low Tide 3', by: '' })
  assert.deepEqual(saidOf({ title: 'Low Tide 3', artist: 'Low Tide', volume: { author: 'Ines Vela' } }), { title: 'Low Tide 3', by: 'Ines Vela' })
  assert.deepEqual(saidOf({ title: 'The Long Orchard', artist: 'Ines Vela', volume: { author: 'Ines Vela' } }), { title: 'The Long Orchard', by: 'Ines Vela' })
})
