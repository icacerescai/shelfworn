import assert from 'node:assert/strict'
import { test } from 'node:test'
import { frameIn, pullOf, spotOf, strideOf } from '../src/layouts.js'
import { VIEWS } from '../src/views/index.js'
import { bringing, FARTHEST, farthestIn, heavier, seenBy, settled, slack } from '../src/zoom.js'

/** Telephones upright and on their side, a tablet, and the PC's windows. */
const WINDOWS = [[360, 740], [393, 851], [851, 393], [820, 1180], [960, 540], [1440, 900]]
const framed = (/** @type {(typeof VIEWS)[number]} */ view, /** @type {number} */ width, /** @type {number} */ height) => frameIn(view, width, height, { side: 16, top: 80, bottom: 80 }).size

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

test('every view can be brought farther than it is framed, but the Shelf, whose rows end where the window does', () => {
  for (const [width, height] of WINDOWS) for (const view of VIEWS) {
    const size = framed(view, width, height)
    const far = farthestIn(view, width / height, size)
    assert.ok(view.ends ? far === size : far <= size * 0.9 && far > 0.3, `${view.id} in ${width}x${height}: from ${size} to ${far}`)
  }
})

test('rows that end go no farther than where they still reach the sides', () => {
  const floor = VIEWS.find((v) => v.id === 'floor')
  assert.ok(floor)
  for (const [width, height] of WINDOWS) {
    const far = farthestIn(floor, width / height, framed(floor, width, height))
    // The middle of the last of the seven, and what is left of it.
    assert.ok(far * spotOf(floor, width / height, 3)[0] * (3.5 / 3) > 0.93, `${width}x${height}: the rows end in sight`)
  }
})

test('closer, a disc follows the hand as it does when the view is framed, or better, and never takes a longer way than that', () => {
  for (const [width, height] of WINDOWS) for (const view of VIEWS) {
    const stride = strideOf(view, width / height)
    const pixels = [(stride[0] * width) / 2, (stride[1] * height) / 2]
    pullOf(view, width / height, width, height).forEach((pull, way) => {
      if (!pull) return
      /** What the disc goes on the screen for each pixel of the hand. */
      const follows = (/** @type {number} */ size) => (size * pixels[way] * Math.abs(pull)) / heavier(size, pixels[way], pull)
      for (let size = 1; size <= 4.5; size += 0.25) {
        const what = `${view.id} at ${size}, ${width}x${height}, ${way ? 'down' : 'across'}`
        assert.ok(follows(size) >= follows(1) - 1e-9, `${what}: it falls behind`)
        assert.ok(follows(size) <= Math.max(1, follows(1)) + 1e-9, `${what}: it runs before the hand`)
      }
    })
  }
  assert.equal(heavier(0.6, 100, 0.005), 1, 'farther has its own way')
})

test('the disc in front is brought near the middle of a closer picture, and one that is there is left alone', () => {
  for (const at of [-0.4, 0, 0.3]) for (const size of [1.2, 2, 3.5]) for (const moved of [-2, 0, 2]) {
    const to = bringing(at, size, moved)
    assert.ok(Math.abs(at * size + to) <= 0.25 + 1e-9)
    assert.equal(bringing(at, size, to), to)
  }
  assert.equal(bringing(0.05, 2, 0), 0)
})
