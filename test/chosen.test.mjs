// In each view the one in front is told from the others at a glance, and by little: it is not where it would be if it were one of them.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { DEG } from '../src/views/pose.js'
import { VIEWS } from '../src/views/index.js'
import { SHELF_ROWS } from '../src/shelf-rows.js'
import { roomFor, roomNow, setRoom } from '../src/views/shelf.js'

const chance = /** @type {[number, number, number]} */ ([0.5, 0.5, 0.5])
/** @param {import('../src/views/pose.js').View} view @param {number} o */
const at = (view, o) => view.place(o, { chance, slot: 100, side: 0, row: 0, line: { x: 1.4 * o, row: 0, thick: 1.26 } })
/** How far it is from where the two at each side of it say, as a part of half the picture's height. @param {import('../src/views/pose.js').View} view */
function apart(view) {
  const [a, b, c, d] = [-2, -1, 1, 2].map((o) => at(view, o).position)
  const own = at(view, 0).position
  const guess = b.clone().add(c).multiplyScalar(4).sub(a).sub(d).divideScalar(6)
  return own.distanceTo(guess) / (Math.tan((view.fov / 2) * DEG) * -own.z)
}

for (const view of VIEWS) test(`${view.id}: the one in front is not as the others`, () => {
  const was = roomNow()
  for (const rows of view.id === 'shelf' ? SHELF_ROWS : [0]) {
    if (rows) setRoom(roomFor(rows, 26, 16 / 9))
    const much = apart(view)
    assert.ok(much > 0.15 && much < 1.2, `${view.id}${rows ? `, ${rows} rows` : ''}: it is ${much.toFixed(2)} of half a picture from its place among the others`)
  }
  setRoom(was)
})
