import assert from 'node:assert/strict'
import { test } from 'node:test'
import { discIn } from '../src/art.js'

/** A picture of paper with a disc of some size in a place, as a scan has it. @param {number} side @param {number} cx @param {number} cy @param {number} r */
function scan(side, cx, cy, r) {
  const data = new Uint8ClampedArray(side * side * 4)
  for (let y = 0; y < side; y++) {
    for (let x = 0; x < side; x++) {
      const i = (y * side + x) * 4
      const on = Math.hypot(x - cx, y - cy) < r
      data.set(on ? [40, 90, 200, 255] : [240, 238, 232, 255], i)
    }
  }
  return { data, width: side, height: side }
}

test('the disc is found in a scan with paper round it, and cut to its own square', () => {
  const found = discIn(scan(200, 100, 100, 70))
  assert.ok(Math.abs(found.side - 141) <= 2, `side ${found.side}`)
  assert.ok(Math.abs(found.x - 30) <= 2 && Math.abs(found.y - 30) <= 2)
})

test('a disc that is not in the middle is found where it is', () => {
  const found = discIn(scan(200, 70, 120, 60))
  assert.ok(Math.abs(found.x - 10) <= 2 && Math.abs(found.y - 60) <= 2)
})

test('a disc at the edge of a wide scan is found despite its scanner border', () => {
  const width = 300, height = 220
  const data = new Uint8ClampedArray(width * height * 4)
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const edge = x === 0 || y === 0 || x === width - 1 || y === height - 1
    const disc = Math.hypot(x - 238, y - 62) < 60
    data.set(edge ? [100, 100, 100, 255] : disc ? [40, 20, 80, 255] : [250, 250, 250, 255], (y * width + x) * 4)
  }
  const found = discIn({ data, width, height })
  assert.ok(Math.abs(found.x - 178) < 6, `x ${found.x}`)
  assert.ok(Math.abs(found.y - 2) < 6, `y ${found.y}`)
  assert.ok(Math.abs(found.side - 120) < 6, `side ${found.side}`)
})

test('a picture with no disc on it, or a speck, is taken whole', () => {
  assert.deepEqual(discIn(scan(100, 50, 50, 0)), { x: 0, y: 0, side: 100 })
  assert.deepEqual(discIn(scan(100, 50, 50, 5)), { x: 0, y: 0, side: 100 })
})

test('a disc that fills the picture is the whole of it', () => {
  const found = discIn(scan(100, 50, 50, 80))
  assert.deepEqual(found, { x: 0, y: 0, side: 100 })
})
