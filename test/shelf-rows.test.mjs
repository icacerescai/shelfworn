import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Vector3 } from 'three'
import { lineUp } from '../src/shelf-line.js'
import { createShelfRows, SHELF_ROWS, shelfRowsFrom } from '../src/shelf-rows.js'
import { FOOT, roomFor, roomNow, setRoom, shelf } from '../src/views/shelf.js'

const things = (/** @type {number} */ n) => Array.from({ length: n }, (_, i) => ({ thick: 0.6 + ((i * 7) % 11) * 0.2, tall: [12.4, 17.5, 26][i % 3], lean: i % 9 === 4 ? 0.1 : 0 }))
const close = (/** @type {number} */ a, /** @type {number} */ b, /** @type {string} */ says) => assert.ok(Math.abs(a - b) < 1e-6, `${says}: ${a} and ${b}`)

test('on the line each touches the next, and none is inside another', () => {
  const all = things(60)
  const line = lineUp(all)
  for (let i = 1; i < 60; i++) {
    const [a, b] = [all[i - 1], all[i]]
    const lean = line.lean(i)
    const air = line.at(i) - (b.thick / 2) * Math.cos(lean) - b.tall * Math.sin(lean) - (line.at(i - 1) + (a.thick / 2) * Math.cos(line.lean(i - 1)))
    assert.ok(air > 0.05 && air < 0.2, `between ${i - 1} and ${i} there are ${air.toFixed(2)} cm`)
  }
})

test('one leans only on another that can hold it', () => {
  const [low, high] = [{ thick: 1, tall: 12.4 }, { thick: 1, tall: 26, lean: 0.1 }]
  assert.equal(lineUp([low, high]).lean(1), 0, 'a case does not hold a comic')
  assert.equal(lineUp([{ ...high, lean: 0 }, high]).lean(1), 0.1)
  assert.equal(lineUp([high, low]).lean(0), 0, 'before the first there is nothing')
})

test('the line goes round, and a place and its centimetres are the same thing said twice', () => {
  const line = lineUp(things(37), 90)
  assert.ok(line.long >= 90)
  close(line.at(37) - line.at(0), line.long, 'a whole round')
  close(line.at(-3), line.at(34) - line.long, 'and backwards')
  for (let slot = -80; slot < 80; slot += 0.37) close(line.slotAt(line.at(slot)), slot, 'there and back')
  assert.equal(lineUp([]).slotAt(5), 0, 'with nothing it does not break')
})

const rowsOf = (/** @type {number} */ n, /** @type {number} */ count, aspect = 16 / 9) => {
  const items = Array.from({ length: n }, (_, i) => ({ id: String(i) }))
  const it = createShelfRows({ row: () => items, count, aspect: () => aspect, normal: () => 1, sized: () => 0, chance: () => 1, takes: () => null, double: () => false })
  return { items, ...it }
}

test('two rows until somebody says, and never more than three', () => {
  assert.deepEqual([null, undefined, '', '0', '4', 'many', '1', '2', '3'].map(shelfRowsFrom), [2, 2, 2, 2, 2, 2, 1, 2, 3])
  assert.deepEqual([...SHELF_ROWS], [1, 2, 3])
})

test('few things take as many rows as they fill, and nothing is seen twice', () => {
  for (const n of [1, 5, 40, 90, 400]) for (const count of SHELF_ROWS) for (const aspect of [16 / 9, 0.46]) {
    const it = rowsOf(n, count, aspect)
    const { rows, long } = it.room()
    assert.ok(rows <= count)
    if (n < 6) assert.equal(rows, 1)
    if (n === 400) assert.equal(rows, count)
    const [before, after] = it.reach(0, 0, 1)
    assert.ok(before + after <= n + 1e-6, `${n} things in ${rows} rows: ${before + after} are drawn`)
    assert.ok(it.between(0, it.down(0, 1)) === 1 && long > 0)
  }
})

test('on a telephone, whose normal size is under 1, no row is drawn out of the picture', () => {
  const items = Array.from({ length: 400 }, (_, i) => ({ id: String(i) }))
  const it = createShelfRows({ row: () => items, count: 2, aspect: () => 0.46, normal: () => 0.8, sized: () => 0, chance: () => 1, takes: () => null, double: () => false })
  const { long } = it.room()
  const [before, after] = it.reach(100, 0, 1 / 0.8)
  assert.ok(Math.abs((before + after) * 1.38 - 2 * long) < 3, `${before + after} things for ${2 * long} cm`)
})

test('a row down is what stands under it, and back up is where it was', () => {
  const it = rowsOf(500, 3)
  const under = it.down(120, 1)
  assert.ok(under > 121)
  close(it.down(under, -1), 120, 'up again')
  const { x, row } = it.stands(it.items, Math.round(under), Math.round(under), Math.round(under) - 120, (r) => r)
  assert.equal(row, 1)
  assert.ok(Math.abs(x) < 0.8, `it is ${x} cm aside`)
})

test('a throw goes one on at least, and no farther than a shelf', () => {
  const it = rowsOf(500, 2)
  assert.equal(it.thrown(10, 0), 10)
  assert.equal(it.thrown(10.2, 1.5), 11)
  assert.equal(it.thrown(10.2, -1.5), 10)
  assert.ok(it.thrown(10, 1e6) - 10 < 60)
  assert.ok(it.thrown(10, 100) > 25)
})

/** Where a point is seen, in half pictures, up and down. @param {Vector3} p @param {number} normal */
const seen = (p, normal) => normal * (p.y / -p.z / Math.tan((shelf.fov * Math.PI) / 360) + roomNow().lift)
test('all the rows are in the picture whole, and the one that rises is inside too and under the row over it', () => {
  const was = roomNow()
  for (const rows of SHELF_ROWS) for (const tall of [12.4, 17.5, 26]) for (const [aspect, normal] of [[16 / 9, 1], [0.46, 0.8]]) {
    setRoom(roomFor(rows, tall, aspect, normal))
    const { front, back, foot, apart, rise } = roomNow()
    for (let k = 0; k < rows; k++) {
      const pose = shelf.place(k === front ? 0 : 3, { chance: [0.5, 0.5, 1], slot: 0, side: 0, line: { x: 0, row: k - front, lean: 0, thick: 1.26 } })
      const low = pose.position.y - FOOT
      const [head, feet] = [low + tall, low].map((y) => seen(new Vector3(0, y, -back), normal))
      assert.ok(head < 0.97 && feet > -0.93, `${rows} rows of ${tall}: row ${k} goes from ${feet.toFixed(2)} to ${head.toFixed(2)}`)
      if (k === front) assert.ok(Math.abs(low - foot - rise) < 1e-9 && rise + tall < apart - 1.5, 'it does not reach what is over it')
      else assert.ok(low < 0, 'its feet are under the eye')
    }
  }
  setRoom(was)
})
