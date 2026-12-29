import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Vector3 } from 'three'
import { lensFor, normalIn, only, reachOf, spotOf, pullOf, strideOf, UPRIGHT, windowOn } from '../src/layouts.js'
import { VIEWS } from '../src/views/index.js'
import { DEG } from '../src/views/pose.js'
import { bringing, FARTHEST, farthestIn, heavier, remembered, seenBy, settled, slack } from '../src/zoom.js'

/** A telephone upright, both sizes, and on its side, and the PC's window. */
const WINDOWS = [{ name: '360x800', aspect: 360 / 800, phone: true }, { name: '412x915', aspect: 412 / 915, phone: true }, { name: '915x412', aspect: 915 / 412, phone: true }, { name: '1280x720', aspect: 1280 / 720, phone: false }]

/**
 * The corners of the case `o` places from the one in focus that are before the eye, as the picture has them at a size:
 * from -1 to 1 each way is inside it. @param {(typeof VIEWS)[number]} view @param {(typeof WINDOWS)[number]} window @param {number} o @param {number} size
 */
function corners(view, { aspect, phone }, o, size) {
  const { wide, x, back } = windowOn(only(view.id), aspect, phone)
  const half = Math.tan((lensFor(view.fov, aspect, wide) * DEG) / 2)
  const { position, quaternion } = view.place(o, { chance: [0.5, 0.5, 0.5], slot: 0, side: 0, light: phone, wider: 1 / size })
  return [0, 1, 2, 3, 4, 5, 6, 7].flatMap((i) => {
    const p = new Vector3(i & 1 ? 7.1 : -7.1, i & 2 ? 6.25 : -6.25, i & 4 ? 0.63 : -0.63).applyQuaternion(quaternion).add(position)
    const far = back - p.z
    return far > 0 ? [{ x: size * (p.x / far / half / aspect + x), y: (size * p.y) / far / half }] : []
  })
}
const inPicture = (/** @type {Parameters<typeof corners>} */ ...at) => corners(...at).some(({ x, y }) => Math.abs(x) <= 1 && Math.abs(y) <= 1)

test('farther than normal no row ends in the picture that did not at normal size', () => {
  const lost = []
  for (const view of VIEWS) for (const window of WINDOWS) for (const [side, way] of /** @type {const} */ ([[0, -1], [1, 1]])) {
    const next = (/** @type {number} */ size) => way * (reachOf(view, window.phone, 1 / size)[side] + 1)
    const far = farthestIn(view, window.aspect)
    if (!inPicture(view, window, next(1), 1) && inPicture(view, window, next(far), far)) lost.push(`${view.id} ${window.name} ${way < 0 ? 'before' : 'after'}`)
  }
  assert.deepEqual(lost, [])
})

test('rows that end go no farther than where they still reach the sides', () => {
  const floor = VIEWS.find((v) => v.id === 'floor')
  assert.ok(floor)
  // Of the seven in the row of the one in focus, how far to a side the last one comes.
  const reaches = (/** @type {(typeof WINDOWS)[number]} */ window, /** @type {number} */ size) => Math.max(...corners(floor, window, 3, size).map((c) => c.x))
  for (const window of WINDOWS) {
    const far = farthestIn(floor, window.aspect)
    assert.ok(far >= FARTHEST && far < 0.8, `${window.name}: ${far} is not much farther than normal`)
    assert.ok(reaches(window, far) > 0.93, `${window.name}: the rows end at ${reaches(window, far)} of the way to the side`)
  }
  const onItsSide = WINDOWS[2]
  assert.ok(reaches(onItsSide, FARTHEST) < 0.85, 'without its own stop a phone on its side would see the rows end')
})

test('the collection starts farther on a phone held upright, and at 1 everywhere else', () => {
  assert.deepEqual(WINDOWS.map(({ aspect, phone }) => normalIn(aspect, phone)), [UPRIGHT, UPRIGHT, 1, 1])
  assert.equal(normalIn(9 / 16, false), 1, 'a narrow window on the PC')
})

test('a size near normal is normal, and a size up to 1 is remembered, 1 among them', () => {
  for (const normal of [1, UPRIGHT]) {
    assert.equal(settled(normal + 0.02, normal), normal)
    assert.equal(settled(normal - 0.02, normal), normal)
  }
  assert.equal(settled(0.9, 1), 0.9)
  assert.equal(settled(1, UPRIGHT), 1)
  assert.equal(remembered('0.7'), 0.7)
  assert.equal(remembered('1'), 1)
  assert.equal(remembered(String(FARTHEST)), FARTHEST)
  for (const text of [null, '', 'no', '0', '0.1', '3', 'Infinity']) assert.equal(remembered(text), null, String(text))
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

test('closer, a disc follows the hand as it does at normal size, or better, and never takes a longer way than that', () => {
  for (const { name, aspect, phone } of WINDOWS) {
    const [width, height] = name.split('x').map(Number)
    for (const view of VIEWS) {
      const stride = strideOf(view, aspect, phone)
      const pixels = [(stride[0] * width) / 2, (stride[1] * height) / 2]
      pullOf(view, aspect, phone, width, height).forEach((pull, way) => {
        if (!pull) return
        /** What the disc goes on the screen for each pixel of the hand. */
        const follows = (/** @type {number} */ size) => (size * pixels[way] * Math.abs(pull)) / heavier(size, pixels[way], pull)
        for (let size = 1; size <= 4.5; size += 0.25) {
          const what = `${view.id} at ${size}, ${name}, ${way ? 'down' : 'across'}`
          assert.ok(follows(size) >= follows(1) - 1e-9, `${what}: it falls behind`)
          assert.ok(follows(size) <= Math.max(1, follows(1)) + 1e-9, `${what}: it runs before the hand`)
        }
      })
    }
  }
  assert.equal(heavier(0.6, 100, 0.005), 1, 'farther than normal has its own way')
})

test('the disc in front is brought near the middle of a closer picture, and one that is there is left alone', () => {
  for (const { aspect, phone } of WINDOWS) for (const view of VIEWS) for (const at of spotOf(view, aspect, phone)) for (const size of [1.2, 2, 3.5]) {
    for (const moved of [-2, 0, 2]) {
      const to = bringing(at, size, moved)
      assert.ok(Math.abs(at * size + to) <= 0.25 + 1e-9)
      assert.equal(bringing(at, size, to), to)
    }
  }
  assert.equal(bringing(0.05, 2, 0), 0)
})
