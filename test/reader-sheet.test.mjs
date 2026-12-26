import assert from 'node:assert/strict'
import { test } from 'node:test'
import { fromFor, pointAt, reach } from '../src/reader/sheet.js'

test('paper bends and does not stretch: between two near points there is as much of it as when it lies flat', () => {
  for (const along of [0.3, 0.42, 1.05]) for (const edge of [0.9, 0.4, 0, -0.5, -0.95]) {
    const from = fromFor(edge, along)
    let long = 0
    for (let i = 0; i < 2000; i++) {
      const [a, b] = [pointAt(i / 2000, from, along), pointAt((i + 1) / 2000, from, along)]
      long += Math.hypot(b.x - a.x, b.z - a.z)
    }
    assert.ok(Math.abs(long - 1) < 1e-3, `it is ${long} long with its edge at ${edge}`)
  }
})

test('its free edge is where it was asked for, all the way over', () => {
  for (const along of [0.3, 0.42, 1.05]) for (let edge = 1; edge >= -1; edge -= 0.05) assert.ok(Math.abs(pointAt(1, fromFor(edge, along), along).x - edge) < 1e-4)
})

test('it never lets go of the spine nor goes under the table', () => {
  for (const edge of [1, 0.5, 0, -0.5, -1]) {
    const from = fromFor(edge, 0.42)
    assert.deepEqual([Math.abs(pointAt(0, from, 0.42).x), Math.abs(pointAt(0, from, 0.42).z)], [0, 0])
    for (let s = 0; s <= 1; s += 0.01) assert.ok(pointAt(s, from, 0.42).z > -1e-9)
  }
})

test('it lies flat on both sides', () => {
  for (const [edge, way] of [[1, 1], [-1, -1]]) for (const s of [0.2, 0.7, 1]) {
    const { x, z } = pointAt(s, fromFor(edge, 1.05), 1.05)
    assert.ok(Math.abs(x - way * s) < 1e-9 && Math.abs(z) < 1e-9)
  }
})

test('past its fold what is under it is seen', () => {
  const from = fromFor(0.2, 0.42)
  const out = Math.max(...Array.from({ length: 1001 }, (_, i) => pointAt(i / 1000, from, 0.42).x))
  assert.ok(Math.abs(reach(from, 0.42) - out) < 1e-3)
})
