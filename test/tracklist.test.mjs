import assert from 'node:assert/strict'
import { test } from 'node:test'
import { broken, CLEAR, foldsOf, isClear, listLayout, longOf, onItsSide, pagesOf, PRINT, rowAt, rowAtTouch } from '../src/tracklist.js'
import { clock } from '../src/parts.js'

test('every line has its own place on the lid, however many tracks there are', () => {
  for (let n = 1; n <= 99; n++) {
    const { rows, size, high } = listLayout(Array(n).fill(1))
    assert.equal(rows.length, n)
    for (const r of rows) {
      assert.ok(r.x >= 0 && r.y >= 0 && r.x + r.width <= PRINT.width && r.y + r.height <= high + 1e-9, `${n} tracks: a line leaves the list`)
      assert.ok(size < r.height, `${n} tracks: lines touch`)
    }
    for (const [i, a] of rows.entries()) for (const b of rows.slice(i + 1)) assert.ok(a.x + a.width <= b.x || b.x + b.width <= a.x || Math.abs(a.y - b.y) >= a.height - 1e-9, `${n} tracks: two lines share a place`)
  }
})

test('a touch finds the line under it, only as far as its words go', () => {
  const layout = listLayout(Array.from({ length: 45 }, (_, i) => 1 + (i % 3)), [45], true)
  const lengths = layout.rows.map(() => 3)
  layout.rows.forEach((r, i) => assert.equal(rowAt(layout, lengths, { x: r.x + 1, y: r.y + r.height / 2 }), i))
  const first = layout.rows[0]
  assert.equal(rowAt(layout, lengths, { x: first.x + 4, y: first.y + 0.1 }), -1)
  assert.equal(rowAt(layout, lengths, { x: 1, y: 0 }), -1)
  assert.equal(rowAt(layout, lengths, null), -1)
})

test('touch hit-testing covers the full column width and snaps slight vertical misses to the nearest track', () => {
  const layout = listLayout(Array(14).fill(1))
  const last = layout.rows[13]
  // Touching the empty space far to the right of a short title still selects that row.
  assert.equal(rowAtTouch(layout, { x: last.x + last.width - 0.1, y: last.y + last.height / 2 }), 13)
  // Touching slightly below the last track snaps to track 13 instead of returning -1.
  assert.equal(rowAtTouch(layout, { x: last.x + 2, y: last.y + last.height + last.height * 0.4 }), 13)
  // Far outside the list returns -1.
  assert.equal(rowAtTouch(layout, { x: 0.1, y: 0.1 }), -1)
  assert.equal(rowAtTouch(layout, null), -1)
})

test('on its side the list is read a quarter turn round, and all of it is on the lid', () => {
  const middle = { x: PRINT.width / 2, y: PRINT.height / 2 }
  const there = onItsSide(middle)
  assert.ok(Math.hypot(there.x - middle.x, there.y - middle.y) < 1e-9, 'round its middle')
  // Lying down, the lid's right is above, and its top on the left.
  assert.ok(onItsSide({ x: 12, y: 6 }).y < onItsSide({ x: 0, y: 6 }).y)
  assert.ok(onItsSide({ x: 6, y: 0 }).x < onItsSide({ x: 6, y: 12 }).x)
  const [from, to] = [onItsSide({ x: PRINT.width, y: 0 }), onItsSide({ x: 0, y: PRINT.height })]
  for (let n = 1; n <= 14; n++) for (const r of listLayout(Array(n).fill(1)).rows) assert.ok(r.x > from.x && r.y > from.y && r.x + r.width < to.x + 0.35 && r.y + r.height < to.y, `${n} tracks`)
})

test('for a finger the lines spread over the lid, up to 27 pixels each on a phone 393 wide, and the letters are as large however many there are', () => {
  const CM = 17.5 / 0.88 // pixels of such a phone for each centimetre, as measured on the page
  for (const n of [1, 5, 9, 13, 45]) {
    const { rows, size } = listLayout(Array(n).fill(1), [n], true)
    assert.ok(rows[0].height * CM >= 17 && rows[0].height * CM <= 27, `${n} songs: ${rows[0].height * CM}`)
    assert.ok(size * CM >= 12.3, `${n} songs: letters of ${size * CM}`)
  }
})

test('whether it slides is a matter of what goes in, and not of how many songs there are', () => {
  const slides = (/** @type {number[]} */ lines, touch = false) => listLayout(lines, [lines.length], touch).high > PRINT.height
  assert.deepEqual([slides(Array(14).fill(1)), slides(Array(15).fill(1))], [false, true])
  assert.deepEqual([slides(Array(9).fill(1), true), slides(Array(11).fill(1), true)], [false, true])
  assert.ok(slides(Array(9).fill(2)) && slides(Array(7).fill(2), true), 'long titles take room too')
  assert.ok(listLayout(Array(9).fill(1), [9], true, { title: 3, artist: 2 }).high > PRINT.height, 'and so does that of the album')
  for (const touch of [false, true]) for (const discs of [[9], [45], [12, 12], [60, 60], [4, 4, 4, 4, 4, 4]]) for (const over of [{ title: 1, artist: 1 }, { title: 3, artist: 2 }]) {
    const lines = Array.from({ length: discs.reduce((a, b) => a + b, 0) }, (_, i) => 1 + (i % 3))
    const { rows, heads, title, artist, high } = listLayout(lines, discs, touch, over)
    assert.equal(heads.length, discs.length > 1 ? discs.length : 0)
    const all = [...rows, ...heads].sort((a, b) => a.y - b.y)
    assert.ok(title.y > 0 && artist.y >= title.y + title.height && all[0].y > artist.y + artist.height, 'the title, the artist and then the songs')
    assert.ok(all[all.length - 1].y + all[all.length - 1].height <= high)
    for (const [i, r] of all.entries()) assert.ok(r.x > 0 && r.x + r.width < PRINT.width - 0.5 && (!i || r.y >= all[i - 1].y + all[i - 1].height - 1e-9), 'one does not lie on another')
    assert.ok(rows[1].height > rows[0].height && rows[2].height > rows[1].height, 'each is as high as its whole title')
    if (heads.length) discs.reduce((from, n, d) => (assert.ok(Math.abs(heads[d].y + heads[d].height - rows[from].y) < 1e-9, 'a name over its first song'), from + n), 0)
  }
})

test('a touch on the title or the artist plays nothing', () => {
  const layout = listLayout(Array(9).fill(1), [9], true)
  for (const { y, height } of [layout.title, layout.artist]) assert.equal(rowAtTouch(layout, { x: 3, y: y + height * 0.95 }), -1)
  assert.equal(rowAtTouch(layout, { x: 3, y: layout.rows[0].y + 0.1 }), 0)
})

test('no word of a title is lost: it goes on in the next line, and the lines come out even', () => {
  const wide = (/** @type {string} */ t) => [...t].length
  assert.deepEqual(broken('Harbour', wide, 10), ['Harbour'])
  assert.deepEqual(broken('', wide, 10), [''])
  assert.deepEqual(broken('What The Neighbours Heard', wide, 10), ['What The', 'Neighbours', 'Heard'])
  assert.deepEqual(broken('Turn On The Lights Before You Leave Tonight', wide, 36), ['Turn On The Lights', 'Before You Leave Tonight'])
  assert.deepEqual(broken('Nobody Told The Weather (Slow Version)', wide, 34), ['Nobody Told The', 'Weather (Slow Version)'])
  for (const title of ['A Donaudampfschifffahrt In June', '夜のドライブと長い長い帰り道の歌です', 'Everything Is Closed On Sundays (feat. Bea Marlow)']) for (const room of [7, 10, 17]) {
    const lines = broken(title, wide, room)
    assert.ok(lines.every((l) => l && wide(l) <= room), lines.join('|'))
    assert.equal(lines.join('').replaceAll(' ', ''), title.replaceAll(' ', ''))
  }
  assert.deepEqual(broken('夜のドライブと長い帰り道の歌', wide, 12).map(wide), [7, 7], 'and with no spaces')
})

test('a list as long as may be goes in a picture that any card takes', () => {
  for (const touch of [true, false]) for (const high of [13, 48, 120, 400, 900]) for (const wide of [1024, 2816]) {
    const { n, tall, pad, width, height } = foldsOf(high, wide, touch)
    assert.ok(n * width <= 4096 && height <= 4096 && n * tall >= high - 1e-6 && pad > 0, `${high} cm: ${n} of ${width} x ${height}`)
    assert.ok(n * width * height <= (touch ? 6e6 : 12e6) * 1.15, `${high} cm: ${n * width * height} pixels`)
  }
})

test('how long a song is takes the mouse to its line, and where nobody knows there is only plastic', () => {
  const layout = { ...listLayout([2, 1, 1]), times: [0.9, 0, 1.4] }
  const lengths = [9, 2, 2]
  const at = (/** @type {number} */ i, /** @type {number} */ inside) => { const r = layout.rows[i]; return rowAt(layout, lengths, { x: r.x + r.width - inside, y: r.y + 0.2 }) }
  assert.deepEqual([at(0, 0.5), at(1, 0.5), at(2, 0.5)], [0, -1, 2])
  assert.equal(at(2, 3), -1, 'between the title and its length')
})

test('a time is read in minutes, and in hours from one on', () => {
  assert.deepEqual([5, 225.9, 599, 3599.9, 3600, 3753, 36061].map(clock), ['0:05', '3:45', '9:59', '59:59', '1:00:00', '1:02:33', '10:01:01'])
})

test('the list of a case of two opens at each CD: its name is at the top, and the last song of the one before is not touched there', () => {
  const layout = listLayout(Array(20).fill(1), [10, 10])
  const [first, second] = pagesOf(layout)
  assert.equal(first, 0)
  const over = layout.rows[9].y + layout.rows[9].height - second
  assert.ok(over > 0 && over < CLEAR, `the tenth song reaches in under the edge of the lid, and nothing of it is drawn: ${over}`)
  assert.ok(isClear(layout, 1, second, over / 2))
  assert.ok(layout.heads[1].y - second > CLEAR, 'the name of the CD is under that')
  assert.ok(!isClear(layout, 1, second, layout.heads[1].y - second) && !isClear(layout, 1, second - 3, 0.1) && !isClear(layout, 0, 0, 0.1), 'and where the list has slid, or begins, it is all touched')
  assert.ok(longOf(layout) >= second + PRINT.height - 1e-9, 'the second CD begins at the top however few songs it has')
})
