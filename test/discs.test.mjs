import assert from 'node:assert/strict'
import { test } from 'node:test'
import { discOfTrack, discsOf, firstOfDisc, numberOnDisc } from '../src/discs.js'
import { listLayout, numbersOn, PRINT, rowAt } from '../src/tracklist.js'

const tracks = [
  ...Array.from({ length: 12 }, (_, i) => ({ id: `a${i + 1}`, disc: 1 })),
  ...Array.from({ length: 9 }, (_, i) => ({ id: `b${i + 1}`, disc: 2 }))
]

test('a double album is two discs, each with the tracks that are its own', () => {
  assert.deepEqual(discsOf(tracks), [{ number: 1, from: 0, count: 12 }, { number: 2, from: 12, count: 9 }])
  assert.deepEqual(discsOf([{ id: 'x' }, { id: 'y' }]), [{ number: 1, from: 0, count: 2 }]) // tracks that say nothing are on the first
})

test('each track is on its own disc, and a click on a disc plays that disc\'s first track', () => {
  assert.equal(discOfTrack(tracks, 'a12'), 0)
  assert.equal(discOfTrack(tracks, 'b1'), 1)
  assert.equal(discOfTrack(tracks, 'nobody'), -1)
  assert.equal(firstOfDisc(tracks, 0).id, 'a1')
  assert.equal(firstOfDisc(tracks, 1).id, 'b1')
  assert.equal(numberOnDisc(tracks, 12), 1)
  assert.equal(numberOnDisc(tracks, 20), 9)
})

test('the list of a double case gives each disc its own columns, in the album\'s order', () => {
  const layout = listLayout(21, [12, 9])
  assert.equal(layout.rows.length, 21)
  assert.equal(layout.heads.length, 2)
  const [one, two] = [layout.rows.slice(0, 12), layout.rows.slice(12)]
  assert.ok(one.every((r) => r.x === one[0].x) && two.every((r) => r.x === two[0].x))
  assert.ok(two[0].x > one[0].x + one[0].width, 'the second disc is to the right of the first')
  for (const r of layout.rows) assert.ok(r.x >= 0 && r.y >= layout.heads[0].y + layout.heads[0].height - 1e-9 && r.x + r.width <= PRINT.width && r.y + r.height <= PRINT.height + 1e-9)
  assert.deepEqual(numbersOn(21, [12, 9]), [...Array.from({ length: 12 }, (_, i) => i + 1), ...Array.from({ length: 9 }, (_, i) => i + 1)])
  // A touch on a line of the second disc is the track of that disc: the one at its place in the album.
  const at = layout.rows[14]
  assert.equal(rowAt(layout, layout.rows.map(() => 3), { x: at.x + 1, y: at.y + at.height / 2 }), 14)
})

test('a list of one disc is as it always was, and one whose discs do not add up is not split', () => {
  assert.deepEqual(listLayout(10).rows, listLayout(10, [10]).rows)
  assert.equal(listLayout(10).heads.length, 0)
  assert.deepEqual(listLayout(10, [4, 4]).rows, listLayout(10).rows)
  // a boxed set of more than two discs has a column for each
  assert.equal(listLayout(30, [10, 10, 10]).heads.length, 3)
})

test('large multi-disc boxed sets keep positive legible column widths with no overlaps', () => {
  for (const discs of [Array(10).fill(10), Array(30).fill(10), [60, 60], [4, 4, 4, 4, 4, 4]]) {
    const total = discs.reduce((a, b) => a + b, 0)
    const { rows, heads, size } = listLayout(total, discs)
    assert.equal(rows.length, total)
    assert.equal(heads.length, discs.length)
    assert.ok(size > 0, `size ${size}`)
    for (const r of [...rows, ...heads]) {
      assert.ok(r.width >= 1.5, `box of ${discs.length} discs had narrow column ${r.width}`)
      assert.ok(r.x >= 0 && r.y >= 0 && r.x + r.width <= PRINT.width + 1e-9 && r.y + r.height <= PRINT.height + 1e-9, `box of ${discs.length} discs left the lid`)
    }
    const all = [...rows, ...heads]
    for (const [i, a] of all.entries()) {
      for (const b of all.slice(i + 1)) {
        assert.ok(a.x + a.width <= b.x + 1e-9 || b.x + b.width <= a.x + 1e-9 || a.y + a.height <= b.y + 1e-9 || b.y + b.height <= a.y + 1e-9, `box of ${discs.length} discs overlapped`)
      }
    }
  }
})
