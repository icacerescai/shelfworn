import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Vector3 } from 'three'
import { AWAY, frameIn, lensFor, only, reachOf, viewOf, windowOn } from '../src/layouts.js'
import { tallestIn } from '../src/volume/stand.js'
import { VIEWS } from '../src/views/index.js'
import { DEG } from '../src/views/pose.js'

/** The windows the rule is held to: as the pages of the app and of a computer have them. */
const WINDOWS = /** @type {const} */ ([
  ['small phone', 360, 640, true], ['phone upright', 393, 851, true], ['phone lying', 851, 393, true],
  ['tablet upright', 800, 1280, true], ['tablet lying', 1280, 800, true],
  ['laptop', 1366, 768, false], ['monitor', 1920, 1080, false], ['wide monitor', 2560, 1080, false], ['4K television', 3840, 2160, false]
])
/** What the two rows of buttons and their margin take. tools/framing.mjs measures them on the page. */
const takenIn = (/** @type {number} */ height, /** @type {boolean} */ finger) => {
  const ui = Math.min(18.4, Math.max(12.8, 0.0139 * height))
  const side = finger ? 16 : 2 * ui
  const row = 2 * side + (finger ? 48 : 3 * ui)
  return { side, top: row, bottom: row }
}
// The Shelf is being built again, and keeps the size it had until it is.
const RULED = VIEWS.filter((v) => v.id !== 'shelf')

/** The corners of a box about the middle of the case `o` places from the one in focus, as a window has them at a size, in pixels from its middle. */
function corners(/** @type {(typeof VIEWS)[number]} */ view, /** @type {number} */ width, /** @type {number} */ height, /** @type {{ size: number, y: number }} */ { size, y }, o = 0, [foot, top] = [-6.25, 6.25]) {
  const aspect = width / height
  const { wide, x, back } = windowOn(only(view.id), aspect)
  const half = Math.tan((lensFor(view.fov, aspect, wide) * DEG) / 2)
  const { position, quaternion } = view.place(o, { chance: [0.5, 0.5, 0.5], slot: 0, side: 0, wider: 1 / size })
  return [0, 1, 2, 3, 4, 5, 6, 7].flatMap((i) => {
    const p = new Vector3(i & 1 ? 7.1 : -7.1, i & 2 ? top : foot, i & 4 ? 0.63 : -0.63).applyQuaternion(quaternion).add(position)
    const far = back - p.z
    return far > 0 ? [{ x: size * (p.x / far / half / aspect + x) * width / 2, y: (size * p.y / far / half + y) * height / 2 }] : []
  })
}
/** From end to end of some corners, and how far down the middle of them is. */
const boxOf = (/** @type {{ x: number, y: number }[]} */ all) => {
  const [xs, ys] = [all.map((c) => c.x), all.map((c) => c.y)]
  return { left: Math.min(...xs), right: Math.max(...xs), low: Math.min(...ys), high: Math.max(...ys) }
}

const AS_DRAWN = { size: 1, y: 0 }

test('in every window the chosen thing is whole, between the rows and inside the margin', () => {
  const cut = []
  for (const view of RULED) for (const [name, width, height, finger] of WINDOWS) {
    const taken = takenIn(height, finger)
    // With discs alone, and with volumes among them: the tallest stands higher than a case.
    for (const volumes of [false, true]) {
      const [low, high] = volumes ? tallestIn(view.id) : [-6.25, 6.25]
      const box = boxOf(corners(view, width, height, frameIn(view, width, height, taken, volumes), 0, [Math.min(low, -6.25), Math.max(high, 6.25)]))
      const slack = 0.01
      const out = [box.left < taken.side - width / 2 - slack, box.right > width / 2 - taken.side + slack, box.high > height / 2 - taken.top + slack, box.low < taken.bottom - height / 2 - slack]
      if (out.some(Boolean)) cut.push(`${view.id}, ${name}: ${Object.values(box).map(Math.round)}`)
    }
  }
  assert.deepEqual(cut, [])
})

test('on a phone held upright the views that spread out are as the owner has them, and the crate fills the width', () => {
  for (const [name, width, height] of [WINDOWS[0], WINDOWS[1]]) for (const id of ['skewed', 'wave', 'floor']) {
    const frame = frameIn(viewOf(id), width, height, takenIn(height, true), true)
    assert.ok(Math.abs(frame.size - AWAY) < 0.08 && frame.y === 0, `${id}, ${name}: ${frame.size} ${frame.y}`)
    const { left, right } = boxOf(corners(viewOf(id), width, height, frame))
    assert.ok((right - left) / width > 0.44 && (right - left) / width < 0.62, `${id}, ${name}: ${(right - left) / width} of the width`)
  }
  for (const [name, width, height] of [WINDOWS[0], WINDOWS[1]]) {
    const { left, right } = boxOf(corners(viewOf('crate'), width, height, frameIn(viewOf('crate'), width, height, takenIn(height, true), true)))
    assert.ok((right - left) / width > 0.84, `${name}: the crate's case takes ${(right - left) / width} of the width`)
  }
})

test('the chosen thing is of one family of sizes: no view has it more than half as large again as another, but the one that shows it alone', () => {
  for (const [name, width, height, finger] of WINDOWS) {
    const wide = RULED.filter((v) => !v.alone).map((view) => {
      const { left, right } = boxOf(corners(view, width, height, frameIn(view, width, height, takenIn(height, finger))))
      return right - left
    })
    assert.ok(Math.max(...wide) < 1.5 * Math.min(...wide), `${name}: ${wide.map(Math.round)}`)
  }
})

test('farther than a view was drawn for, no row ends in the picture that did not before, and rows that end reach the sides', () => {
  const inPicture = (/** @type {Parameters<typeof corners>} */ ...at) => {
    const [, width, height] = at
    return corners(...at).some(({ x, y }) => Math.abs(x) <= width / 2 && Math.abs(y) <= height / 2)
  }
  const lost = []
  for (const view of RULED) for (const [name, width, height, finger] of WINDOWS) {
    const frame = frameIn(view, width, height, takenIn(height, finger), true)
    for (const [side, way] of /** @type {const} */ ([[0, -1], [1, 1]])) {
      const next = (/** @type {number} */ z) => way * (reachOf(view, finger, 1 / z)[side] + 1)
      if (!inPicture(view, width, height, AS_DRAWN, next(1)) && inPicture(view, width, height, frame, next(frame.size))) lost.push(`${view.id} ${name} ${way < 0 ? 'before' : 'after'}`)
    }
    // Of the seven in the row of the one in focus, how far to a side the last one comes.
    if (view.id === 'floor') {
      const reaches = Math.max(...corners(view, width, height, frame, 3).map((c) => c.x)) / (width / 2)
      assert.ok(reaches > 0.93, `${name}: the rows end at ${reaches} of the way to the side`)
    }
  }
  assert.deepEqual(lost, [])
})
