import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Vector3 } from 'three'
import { lineUp } from '../src/shelf-line.js'
import { createShelfRows, SHELF_ROWS, shelfRowsFrom } from '../src/shelf-rows.js'
import { depthsFor } from '../src/layouts.js'
import { metricsOf } from '../src/volume/metrics.js'
import { onShelf, standing } from '../src/volume/stand.js'
import { DEEP, FOOT, footOf, riseFor, roomFor, roomNow, setRoom, shelf } from '../src/views/shelf.js'

const things = (/** @type {number} */ n) => Array.from({ length: n }, (_, i) => ({ thick: 0.6 + ((i * 7) % 11) * 0.2, tall: [12.4, 13.8, 16][i % 3] }))
const close = (/** @type {number} */ a, /** @type {number} */ b, /** @type {string} */ says) => assert.ok(Math.abs(a - b) < 1e-6, `${says}: ${a} and ${b}`)

test('on the line each touches the next, and none is inside another', () => {
  const all = things(60)
  const line = lineUp(all)
  for (let i = 1; i < 60; i++) {
    const [a, b] = [all[i - 1], all[i]]
    const air = line.at(i) - b.thick / 2 - (line.at(i - 1) + a.thick / 2)
    close(air, 0.12, `between ${i - 1} and ${i}`)
  }
})

test('volumes of any thickness stand beside each other with none inside another: what each takes of the line is what is drawn', () => {
  const all = [4, 8, 16, 32, 56, 64, 90, 200, 450].flatMap((pages) => [true, false].map((rtl) => metricsOf({ id: `${pages}${rtl}`, rtl, pages })))
  const line = lineUp(all.map(onShelf))
  const half = all.map((m) => (m.thickness * standing(m, /** @type {any} */ ({ skewed: 0, wave: 0, shelf: 1, crate: 0, floor: 0 })).scale[2]) / 2)
  for (let i = 1; i <= all.length; i++) {
    const air = line.at(i) - half[i % all.length] - (line.at(i - 1) + half[i - 1])
    close(air, 0.12, `after number ${i}, and the first after the last`)
  }
})

test('all of them stand straight, whatever their own chances are', () => {
  const straight = shelf.place(4, { chance: [0.5, 0.5, 0.5], slot: 4, side: 0 }).quaternion
  for (const luck of [0, 0.01, 0.3, 1]) for (const o of [-9, -1, 0, 2, 30]) {
    assert.ok(Math.abs(shelf.place(o, { chance: [luck, luck, luck], slot: o, side: 0 }).quaternion.dot(straight)) > 1 - 1e-9, `${o} with ${luck}`)
  }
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
  const it = createShelfRows({ row: () => items, count, aspect: () => aspect, normal: () => 1, sized: () => 0, takes: () => null, double: () => false })
  return { items, ...it }
}

test('one row until somebody says, and never more than two: who had three in a trial has two', () => {
  assert.deepEqual([null, undefined, '', '0', '4', 'many', '1', '2', '3'].map(shelfRowsFrom), [1, 1, 1, 1, 1, 1, 1, 2, 2])
  assert.deepEqual([...SHELF_ROWS], [1, 2])
})

test('in one row a case is as tall in the picture as in the other views, in any window, and the row goes to its edges', () => {
  for (const [aspect, least, most] of [[16 / 9, 30, 42], [21 / 9, 40, 56], [32 / 9, 54, 76], [4 / 3, 22, 32], [360 / 740, 7, 12], [820 / 1180, 11, 17]]) {
    const it = rowsOf(400, 1, aspect)
    const { high, long, frame } = it.room()
    assert.ok(long >= high * aspect, 'the row is as long as what is seen')
    assert.ok(frame.across === 1 && frame.soft < 0.1, 'and comes out of the page at its very end')
    const [before, after] = it.reach(100, 0, 1)
    assert.ok(before + after >= least && before + after <= most, `${before + after} in a window ${aspect.toFixed(2)} times as wide as high`)
    assert.ok(12.4 / high > 0.42 && 12.4 / high < 0.56, `a case takes ${(12.4 / high).toFixed(2)} of its height`)
    for (const tall of [12.4, 16]) assert.ok(Math.abs(roomFor(1, tall, aspect).high / high - 1) < 0.05, 'and it is as near whatever is beside it')
  }
})

test('two rows are seen as near as they fit in what the controls leave free', () => {
  const free = { over: 0.11, under: 0.18, beside: 0.04 }
  for (const [aspect, normal] of [[16 / 9, 1], [360 / 740, 0.8]]) for (const [tall, share] of [[12.4, 0.27], [16, 0.22]]) {
    const { high, frame, apart } = roomFor(2, tall, aspect, normal, free)
    assert.ok(12.4 / high > share, `a case takes ${(12.4 / high).toFixed(3)} of the height`)
    close(frame.high, 1 - 2 * free.over, 'the row over the other begins where the controls end')
    close(frame.low, 2 * free.under - 1, 'and the one under it ends where its name begins')
    assert.ok((apart - tall) / high < 0.08, 'with little between them')
    assert.equal(frame.across, 1)
  }
})

test('the one in front is whole in what the controls leave free, as tall as it comes', () => {
  for (const [aspect, normal] of [[16 / 9, 1], [360 / 740, 0.8]]) for (const tall of [12.4, 16]) {
    const free = { over: 0.11, under: 0.18, beside: 0.04 }
    const room = roomFor(1, tall, aspect, normal, free)
    setRoom(room)
    const { position } = shelf.place(0, { chance: [0.5, 0.5, 1], side: 0, slot: 0, line: { x: 0, row: 0, thick: 1.3 } })
    // Its top and its foot where the lens puts them, in half pictures of what is seen at its normal size.
    const at = (/** @type {number} */ y) => (y / -(position.z + DEEP) / Math.tan((shelf.fov / 2) * (Math.PI / 180)) + room.lift) * normal
    const [foot, top] = [position.y - FOOT, position.y - FOOT + tall].map(at)
    assert.ok(top <= 1 - 2 * free.over + 4e-3, `its top is at ${top.toFixed(3)}, and the controls end at ${(1 - 2 * free.over).toFixed(3)}`)
    assert.ok(foot >= room.frame.low - 0.03, `its foot is at ${foot.toFixed(3)}, by those of the others`)
  }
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
  const it = createShelfRows({ row: () => items, count: 2, aspect: () => 0.46, normal: () => 0.8, sized: () => 0, takes: () => null, double: () => false })
  const { long } = it.room()
  const [before, after] = it.reach(100, 0, 1 / 0.8)
  assert.ok(Math.abs((before + after) * 1.38 - 2 * long) < 3, `${before + after} things for ${2 * long} cm`)
})

test('a row down is what stands under it, and back up is where it was', () => {
  const it = rowsOf(500, 2)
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
    const { front, back, foot, apart, rise, frame } = roomNow()
    assert.equal(front, rows - 1, `of ${rows} rows the one in front is in the lowest, right over its name`)
    assert.ok(depthsFor(shelf.fov, [], frame.far)[1] > back + 2 * DEEP, `${rows} rows of ${tall} are not cut off by the far end of the picture`)
    for (let k = 0; k < rows; k++) {
      const pose = shelf.place(k === front ? 0 : 3, { chance: [0.5, 0.5, 1], slot: 0, side: 0, line: { x: 0, row: k - front, thick: 1.26 } })
      const low = pose.position.y - FOOT
      const [head, feet] = [low + tall, low].map((y) => seen(new Vector3(0, y, -back), normal))
      assert.ok(head < 0.97 && feet > -0.93, `${rows} rows of ${tall}: row ${k} goes from ${feet.toFixed(2)} to ${head.toFixed(2)}`)
      if (k === front) assert.ok(Math.abs(low - foot - rise) < 1e-9 && rise + tall < apart - 1.2, 'it does not reach what is over it')
      else assert.ok(low < 0, 'its feet are under the eye')
    }
  }
  setRoom(was)
})

test('the one in front is seen to rise, in one row and in two', () => {
  const was = roomNow()
  for (const rows of SHELF_ROWS) for (const tall of [12.4, 16]) for (const [aspect, normal] of [[16 / 9, 1], [360 / 740, 0.8]]) {
    setRoom(roomFor(rows, tall, aspect, normal))
    const { back, foot } = roomNow()
    const { position } = shelf.place(0, { chance: [0.5, 0.5, 1], slot: 0, side: 0, line: { x: 0, row: 0, thick: 1.26 } })
    const [feet, head] = [0, tall].map((y) => seen(new Vector3(0, position.y - FOOT + y, position.z + DEEP), normal) - seen(new Vector3(0, foot + y, -back), normal))
    assert.ok(feet > 0 && head > 0.035, `of ${rows} rows of ${tall}, its feet are ${feet.toFixed(3)} over the others', and its head ${head.toFixed(3)}`)
  }
  setRoom(was)
})

test('the one in front rises as much of the picture with any rows, and the ones beside it make it room', () => {
  const was = roomNow()
  for (const tall of [12.4, 26]) {
    const shares = SHELF_ROWS.map((rows) => riseFor(rows, tall) / roomFor(rows, tall, 16 / 9).high)
    for (const share of shares) assert.ok(share > 0.02 && share < 0.035, `${tall} cm: ${share.toFixed(3)} of the picture`)
  }
  setRoom(roomFor(2, 26, 16 / 9))
  const chance = /** @type {[number, number, number]} */ ([0.5, 0.5, 0.5])
  const at = (/** @type {number} */ o, side = 0, row = 0) => ({ chance, slot: o, side, line: { x: 1.4 * o, row, thick: 1.3 } })
  const x = (/** @type {number} */ o, side = 0, row = 0) => shelf.place(o, at(o, side, row)).position.x
  close(x(0), 0, 'it stays where it is')
  assert.ok(x(1) > 1.4 && x(-1) < -1.4, 'the ones beside it do not')
  close(x(2) - x(1), 1.4, 'and the rest touch as they did')
  close(x(1, 0, 1), 1.4, 'nor do those of another row move')
  for (const o of [-3, -0.4, 0, 0.7, 2]) close(footOf(o, at(o)).x, x(o), 'its shade goes with it')
  setRoom(was)
})
