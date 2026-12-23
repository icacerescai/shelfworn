import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Vector3 } from 'three'
import { albumAt, CLOSE_UP, lensAt, lensFor, only, poseAt as poseOf, poseBetween as between, reachOf, readIn, REST, restIn, viewOf } from '../src/layouts.js'
import { VIEWS as ALL } from '../src/views/index.js'
import { along } from '../src/views/pose.js'

/** @typedef {import('../src/layouts.js').Pose} Pose */
const VIEWS = ALL.map((v) => v.id)
const which = { chance: /** @type {[number, number, number]} */ ([0.3, 0.8, 0.6]), slot: 12, side: 0 }
const poseAt = (/** @type {string} */ view, /** @type {number} */ o, t = Infinity) => poseOf(viewOf(view), o, t, which)
const poseBetween = (/** @type {import('../src/layouts.js').Mix} */ mix, /** @type {number} */ o, /** @type {number} */ t, /** @type {number} */ fov) => between(mix, o, t, fov, which)
const near = (/** @type {number} */ a, /** @type {number} */ b, /** @type {number} */ eps, /** @type {string} */ what) => assert.ok(Math.abs(a - b) <= eps, `${what}: ${a} and ${b}`)
const samePlace = (/** @type {Pose} */ a, /** @type {Pose} */ b, /** @type {number} */ eps, /** @type {string} */ what) => {
  assert.ok(a.position.distanceTo(b.position) <= eps, `${what}: ${a.position.toArray()} and ${b.position.toArray()}`)
  near(Math.abs(a.quaternion.dot(b.quaternion)), 1, eps, what)
}

test('the shelf has no ends', () => {
  assert.deepEqual([-21, -1, 0, 19, 20, 41].map((i) => albumAt(i, 20)), [19, 19, 0, 19, 0, 1])
  assert.equal(albumAt(-3, 1), 0)
})

test('a curve passes through its points and goes on past them', () => {
  for (const [o, v] of [[-1, 4], [0, 7], [1, 5], [2, 3], [-2, 1]]) near(along([4, 7, 5], -1, o), v, 1e-9, `at ${o}`)
})

test('every view settles in its place, and scrolling never jumps', () => {
  for (const view of VIEWS) {
    samePlace(poseAt(view, 0, 99), poseAt(view, 0), 1e-3, view)
    // Where they lie in rows, the end of one goes on at the other side: outside of the widest screen.
    const outside = ({ position: p } = poseAt(view, 0)) => Math.abs(p.x) - 9 > -p.z * Math.tan((viewOf(view).fov * Math.PI) / 360) * (21 / 9)
    for (let o = -5; o < 5; o += 0.01) {
      const [a, b] = [poseAt(view, o), poseAt(view, o + 0.01)]
      if (!outside(a) || !outside(b)) samePlace(a, b, 0.4, `${view} at ${o.toFixed(2)}`)
    }
  }
})

test('where cases lie in rows, the focus changes row without anything moving, and none goes through a neighbour', () => {
  for (const view of ALL) {
    if (!view.rows) continue
    const at = (/** @type {number} */ o, /** @type {number} */ side, /** @type {number} */ slot = 12, chance = which.chance) => view.place(o, { chance, slot, side })
    for (let o = -16.3; o < 17; o += 0.7) samePlace(at(o, 0.5), at(o - view.rows, -0.5), 1e-9, `${view.id} at ${o}`)
    // Far from the focus, whatever their chances: either apart, or one above the other.
    for (const o of [1, view.rows - 1, view.rows, view.rows + 1]) {
      for (let slot = 0; slot < 10; slot++) {
        const [a, b] = [at(2, 2, slot).position, at(2 + o, 2, slot + o).position]
        assert.ok(Math.abs(a.z - b.z) > 1.25, `${view.id}: ${slot} and ${slot + o} at the same height`)
      }
    }
  }
})

test('past the reach of each view nothing can be seen, so nothing appears or goes at once', () => {
  for (const [wide, light] of /** @type {[number, boolean][]} */ ([[16 / 9, false], [16 / 9, true], [393 / 780, true]])) for (const view of ALL) {
    const top = Math.tan((lensFor(view.fov, wide, 0.7) * Math.PI) / 360)
    const [before, after] = reachOf(view, light)
    for (let o = -19; o <= 19; o++) {
      if (o >= -before - 0.5 && o <= after + 0.5) continue
      if (wide < 1 && !(view.short && o > 0)) continue // in a tall window only what the light drawing leaves out is looked at
      const { position, quaternion } = view.place(o, { chance: [0.5, 0.5, 0.5], slot: 0, side: 0, light })
      const corners = [-7.1, 7.1].flatMap((x) => [-6.25, 6.25].flatMap((y) => [-0.63, 0.63].map((z) => new Vector3(x, y, z).applyQuaternion(quaternion).add(position))))
      assert.ok(corners.every((c) => c.z < -4), `${view.id} at ${o} is behind the eye`)
      const [x, y] = [corners.map((c) => c.x / -c.z / top / wide), corners.map((c) => c.y / -c.z / top)]
      assert.ok(Math.min(...x) > 0.98 || Math.max(...x) < -0.98 || Math.min(...y) > 0.98 || Math.max(...y) < -0.98, `${view.id} at ${o} can be seen in a window ${wide.toFixed(2)} wide: ${y.map((v) => v.toFixed(2))}`)
    }
  }
})

test('at rest, a view is exactly its own layout', () => {
  for (const view of VIEWS) {
    near(lensAt(only(view)), viewOf(view).fov, 1e-9, view)
    for (const o of [-3, 0, 2.4]) samePlace(poseBetween(only(view), o, 99, viewOf(view).fov), poseAt(view, o), 1e-6, view)
  }
})

test('between two views nothing jumps, and no case leaves the space in front of the camera', () => {
  for (const a of VIEWS) {
    for (const b of VIEWS) {
      if (a === b) continue
      for (const o of [-4, -1, 0, 1, 5]) {
        const at = (/** @type {number} */ k) => {
          const mix = { ...only(a), [a]: 1 - k, [b]: k }
          const fov = lensAt(mix)
          return { pose: poseBetween(mix, o, 99, fov), tan: Math.tan((fov * Math.PI) / 360) }
        }
        let last = at(0)
        for (let k = 0.01; k <= 1.0001; k += 0.01) {
          const now = at(Math.min(1, k))
          assert.ok(now.pose.position.z < -8, `${a} to ${b}: ${now.pose.position.z}`)
          // What the eye sees move, in half picture heights.
          const seen = (/** @type {{ pose: Pose, tan: number }} */ { pose: { position: p }, tan }) => [p.x / -p.z / tan, p.y / -p.z / tan]
          const [p, q] = [seen(last), seen(now)]
          assert.ok(Math.hypot(p[0] - q[0], p[1] - q[1]) < 0.2, `${a} to ${b} at ${k.toFixed(2)}, case ${o}`)
          assert.ok(Math.abs(last.pose.quaternion.dot(now.pose.quaternion)) > 0.97, `${a} to ${b} turns at once at ${k.toFixed(2)}`)
          last = now
        }
      }
    }
  }
})

test('in a narrow window the lens opens until as much fits from side to side', () => {
  assert.equal(lensFor(42.7, 1.78, 0.97), 42.7, 'a wide one stays as it was')
  const wide = (/** @type {number} */ fov, /** @type {number} */ aspect) => Math.tan((fov * Math.PI) / 360) * aspect
  near(wide(lensFor(42.7, 0.5, 0.97), 0.5), wide(42.7, 0.97), 1e-9, 'as much as one just wide enough')
})

test('lyrics framing stacks vertically in portrait windows and stays side-by-side in wide windows', () => {
  const portrait = readIn(360 / 800)
  assert.equal(portrait.stacked, true)
  assert.ok(portrait.y > 0 && portrait.pivot === 0)
  const landscape = readIn(800 / 360)
  assert.equal(landscape.stacked, false)
  assert.equal(landscape.y, 0)
  assert.ok(landscape.pivot > 0)
})

test('on a phone held upright the cascade is whole from side to side and stays under the bar, and elsewhere it is as it was', () => {
  const view = viewOf('skewed')
  const across = 15.5 * 0.7 // centimetres from the middle to the side of the narrowest picture
  const corners = [-7.1, 7.1].flatMap((x) => [-6.2, 6.2].map((y) => new Vector3(x, y, 0)))
  for (let slot = -4; slot <= 8; slot += 0.5) {
    const { position, quaternion } = view.place(slot, { chance: [0, 0, 0], slot, side: 0, upright: true })
    for (const corner of corners) {
      const at = corner.clone().applyQuaternion(quaternion).add(position)
      const nearer = 158.5 / -at.z
      assert.ok(Math.abs(at.x * nearer) < across + 0.4, `${slot} goes out by the side: ${at.x * nearer}`)
      assert.ok(at.y * nearer < (across / (360 / 800)) * 0.84, `${slot} goes under the bar: ${at.y * nearer}`)
    }
  }
  assert.deepEqual(view.place(2, { chance: [0, 0, 0], slot: 2, side: 0 }).position.toArray().map((n) => Number(n.toFixed(2))), [5.57, 7.36, -166.86])
})

test('on a phone on its side the case takes most of the height, clear of the menu\'s button, and a window of the PC keeps its lens', () => {
  for (const aspect of [16 / 9, 2, 20 / 9, 21 / 9]) {
    const { lens, wide, y } = restIn(aspect, true)
    const high = Math.tan((lensFor(lens, aspect, wide) * Math.PI) / 360) // of half the picture, a centimetre away
    const open = 6.2 / (high * -REST.open.z)
    assert.ok(open > 0.65 && open + y / (high * -REST.open.z) < 0.86, `open it takes ${open} of the height at ${aspect}`)
    assert.ok(6.2 / (Math.tan((lensFor(lens, aspect, 0.55) * Math.PI) / 360) * -REST.shut.z) < 0.86, 'shut it is whole')
    assert.ok(13.4 / (high * aspect * -REST.open.z) < 0.88, `open it goes under the button at ${aspect}`)
  }
  for (const aspect of [0.5, 1, 16 / 9, 21 / 9]) assert.equal(restIn(aspect).lens, CLOSE_UP)
})
