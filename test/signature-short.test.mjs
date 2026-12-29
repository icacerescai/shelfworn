import assert from 'node:assert/strict'
import test from 'node:test'
import { duration, leavesAt, pose } from '../public/brand/shelfworn-intro.js'

const LANDED = 2.02
const STEP = 1 / 120 // between two pictures of a quick screen

/** How far a piece goes at most from one picture to the next. @param {number} a @param {number} b @param {number | null} from */
function furthest(a, b, from) {
  let most = 0
  for (let t = a + STEP; t <= b; t += STEP) {
    const [was, is] = [pose('stack', t - STEP, from).bars, pose('stack', t, from).bars]
    for (const [i, bar] of is.entries()) most = Math.max(most, Math.hypot(bar.x - was[i].x, bar.y - was[i].y))
  }
  return most
}

test('it never leaves before the pile has landed, nor once its name is coming out', () => {
  assert.equal(leavesAt('stack', 0), LANDED)
  assert.equal(leavesAt('stack', 1.9), LANDED)
  assert.equal(leavesAt('stack', 3.3), 3.3)
  assert.equal(leavesAt('stack', 4.6), 4.6)
  assert.equal(leavesAt('stack', 4.7), null)
  assert.equal(leavesAt('stack', 6), null)
  assert.ok(Math.abs(duration('stack', leavesAt('stack', 0)) - 2.82) < 0.001)
  assert.equal(duration('stack', leavesAt('stack', 4.7)), 6)
})

test('the versions without a pile go on to their end', () => {
  for (const version of /** @type {const} */ (['still', 'short'])) assert.equal(leavesAt(version, 0.5), null)
})

for (const from of [LANDED, 2.6, 3.3, 3.9, 4.6]) {
  test(`leaving at ${from} it goes on from where it was to its last picture, without a jump`, () => {
    const end = duration('stack', from)
    assert.deepEqual(pose('stack', from, from), pose('stack', from))
    assert.deepEqual(pose('stack', from - 0.5, from), pose('stack', from - 0.5), 'before, it is as it always was')
    const [last, whole] = [pose('stack', end, from), pose('stack', 6)]
    for (const [i, bar] of last.bars.entries()) for (const k of /** @type {const} */ (['x', 'y', 'r', 'o'])) assert.ok(Math.abs(bar[k] - whole.bars[i][k]) < 0.01, `piece ${i}, ${k}`)
    assert.ok(last.word.every((/** @type {number} */ x) => Math.abs(x) < 0.01) && last.tag.to > 0.999 && Math.abs(last.tag.x) < 0.01 && last.tint === 1)
    assert.ok(furthest(from, end, from) < furthest(0, LANDED, null), 'nothing goes quicker than the pieces do as they fall')
  })
}
