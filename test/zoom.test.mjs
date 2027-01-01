import assert from 'node:assert/strict'
import { test } from 'node:test'
import { FARTHEST, seenBy, settled, slack } from '../src/zoom.js'

test('a size near normal is normal', () => {
  assert.equal(settled(1.02, 1), 1)
  assert.equal(settled(0.98, 1), 1)
  assert.equal(settled(0.9, 1), 0.9)
})

test('farther than normal the picture moves only while nothing is seen that is not seen from the farthest', () => {
  assert.equal(slack(2, FARTHEST), 1)
  assert.equal(slack(1, FARTHEST), 0)
  assert.equal(slack(FARTHEST, FARTHEST), 0)
  for (let size = FARTHEST; size < 1; size += 0.01) {
    const x = slack(size, FARTHEST)
    assert.ok(seenBy({ z: size, x, y: 0 }) <= 1 / FARTHEST + 1e-9 && x <= 1 - size + 1e-9, String(size))
  }
  assert.equal(seenBy({ z: 3, x: 2, y: 2 }), 1)
})
