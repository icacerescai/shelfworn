import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Vector3 } from 'three'
import { albumAt, CLOSE_UP, lensAt, lensFor, only, pacedTo, plasticTrip, poseAt as poseOf, poseBetween as between, reachOf, readIn, REST, restIn, restTurn, viewOf, windowOn } from '../src/layouts.js'
import { VIEWS as ALL } from '../src/views/index.js'
import { along, evenWay } from '../src/views/pose.js'
import { WORDS } from '../src/words.js'
import { TURNED } from '../src/tray.js'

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

test('only Floor and Cascade save plastic until the last cases arrive', () => {
  for (const view of VIEWS) {
    const dense = view === 'floor' || view === 'skewed'
    assert.equal(plasticTrip(view, only(view), []), false)
    assert.equal(plasticTrip(view, only('wave'), []), dense)
    assert.equal(plasticTrip(view, only(view), [{ mix: only('wave') }]), dense)
    assert.equal(plasticTrip(view, only(view), [{ mix: only(view) }]), false)
  }
})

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
    if (!view.rows || view.id === 'shelf') continue // the shelf's depend on how thick each thing is: test/shelf-rows.test.mjs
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
  for (const [wide, light] of /** @type {[number, boolean][]} */ ([[16 / 9, false], [16 / 9, true], [393 / 780, true]])) for (const view of ALL.filter((v) => v.id !== 'shelf')) { // how many of the shelf's are in sight depends on how thick they are: test/shelf-rows.test.mjs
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

/** Where a point of the case in focus is seen, in half pictures, as the stage has it. @param {string} id @param {number} aspect @param {boolean} phone @param {number} [o] */
function seenAt(id, aspect, phone, o = 0) {
  const view = viewOf(id)
  const { wide, x, back } = windowOn(only(id), aspect, phone)
  const high = Math.tan((lensFor(view.fov, aspect, wide) * Math.PI) / 360)
  const { position, quaternion } = view.place(o, { chance: [0.5, 0.5, 0.5], slot: o, side: 0 })
  return [-7.1, 7.1].flatMap((cx) => [-6.2, 6.2].map((cy) => {
    const p = new Vector3(cx, cy, 0).applyQuaternion(quaternion).add(position)
    const far = back - p.z
    return [p.x / far / high / aspect + x, p.y / far / high]
  }))
}

test('there are five views, in their order, and who had the one that left opens in the first', () => {
  assert.deepEqual(VIEWS.map((v) => /** @type {Record<string, string>} */ (WORDS.en)[v]), ['Cascade', 'Wave', 'Shelf', 'Crate', 'Floor'])
  assert.deepEqual(VIEWS.map((v) => /** @type {Record<string, string>} */ (WORDS.es)[v]), ['Cascada', 'Ola', 'Estante', 'Cajón', 'Suelto'])
  assert.equal(viewOf('arc').id, 'skewed')
})

test('the PC sees each view as ever: the same places, lens and window at any width', () => {
  const places = {
    skewed: [3.58, -1.18, -156.6, 5.57, 7.36, -166.86],
    wave: [4.63, 3.09, -44.02, 7.4, -6.9, -54],
    crate: [0, 0.15, -33.33, 0, 3.09, -40.98],
    floor: [0, 0, -33, 30.6, 0, -44.4]
  }
  for (const [id, seen] of Object.entries(places)) {
    assert.deepEqual([0, 2].flatMap((o) => viewOf(id).place(o, { chance: [0.5, 0.5, 0.5], slot: o, side: 0 }).position.toArray().map((n) => Number(n.toFixed(2)))), seen, id)
    for (const aspect of [0.45, 0.69, 1, 16 / 9, 21 / 9]) assert.deepEqual(windowOn(only(id), aspect, false), { wide: 0.7, x: 0, back: 0 })
  }
  assert.deepEqual(windowOn(only('crate'), 20 / 9, true), { wide: 0.7, x: 0, back: 0 }, 'and a phone on its side too')
})

test('a phone held upright is a tall window on the PC\'s own picture, before the case in focus', () => {
  for (const id of VIEWS) for (const aspect of [360 / 800, 393 / 851, 412 / 915]) {
    const { back } = windowOn(only(id), aspect, true)
    assert.ok(['crate', 'floor'].includes(id) || back === 0, `${id} goes back`)
    const xs = seenAt(id, aspect, true).map(([x]) => x)
    const [left, right] = [Math.min(...xs), Math.max(...xs)]
    assert.ok(Math.abs(left + right) < 0.06, `${id} is not in the middle: ${left} to ${right}`)
    if (viewOf(id).whole) assert.ok(right - left > 1.6 && right - left < 1.82, `${id} takes ${(right - left) / 2} of the width`)
    if (back) continue
    // As large and as far from each other as in the PC's window of the same height.
    const ofHeight = (/** @type {number[][]} */ all, /** @type {number} */ wide) => all.map(([x, y]) => [x * wide, y])
    for (const o of [0, 1, 2]) {
      const [phone, pc] = [ofHeight(seenAt(id, aspect, true, o), aspect), ofHeight(seenAt(id, 16 / 9, false, o), 16 / 9)]
      const aside = phone[0][0] - pc[0][0]
      phone.forEach(([x, y], i) => {
        near(y, pc[i][1], 1e-9, `${id}, case ${o}`)
        near(x - aside, pc[i][0], 1e-9, `${id}, case ${o}`)
      })
    }
  }
})

test('the whole case fits a portrait phone, with room for the lid to turn above the controls', () => {
  for (const [width, height] of [[360, 800], [393, 851], [412, 915], [360, 740]]) {
    const aspect = width / height
    const { lens, wide, shut, y } = restIn(aspect, true)
    const half = (/** @type {number} */ needs) => Math.tan(lensFor(lens, aspect, needs) * Math.PI / 360)
    const across = 7.1 / (aspect * half(shut) * -REST.shut.z)
    assert.ok(across > 0.8 && across < 0.9, `shut, takes ${across} of the width`)
    // In portrait the lid is below the hinge. At a quarter turn its nearest edge
    // comes half a case height closer to the eye.
    const down = (19.8 - REST.open.x - y) / (half(wide) * (-REST.open.z - 6.3))
    assert.ok((1 + down) * height / 2 < height - 24 - 6 - 48 - 6, `lid stalls at ${width}x${height}`)
  }
})

test('on a phone on its side the case takes most of the height, clear of the menu\'s button, and a window of the PC keeps its lens', () => {
  for (const aspect of [16 / 9, 2, 20 / 9, 21 / 9]) {
    const { lens, wide, y, shut } = restIn(aspect, true)
    const high = Math.tan((lensFor(lens, aspect, wide) * Math.PI) / 360) // of half the picture, a centimetre away
    const open = 6.2 / (high * -REST.open.z)
    assert.ok(open > 0.65 && open + y / (high * -REST.open.z) < 0.86, `open it takes ${open} of the height at ${aspect}`)
    assert.ok(6.2 / (Math.tan((lensFor(lens, aspect, shut) * Math.PI) / 360) * -REST.shut.z) < 0.82, 'shut it is whole')
    assert.ok(13.4 / (high * aspect * -REST.open.z) < 0.88, `open it goes under the button at ${aspect}`)
  }
  for (const aspect of [0.5, 1, 16 / 9, 21 / 9]) assert.equal(restIn(aspect).lens, CLOSE_UP)
})

/** Where the open pair is in the window, in shares of it. @param {number} aspect @param {boolean} phone @param {import('../src/views/pose.js').Free} [free] */
function pairIn(aspect, phone, free) {
  const { lens, wide, roll, y } = restIn(aspect, phone, free)
  const half = Math.tan((lensFor(lens, aspect, wide) * Math.PI) / 360)
  const seen = [-19.8, 7.1].flatMap((a) => [-6.25, 6.25].flatMap((b) => [-0.63, 0.63].map((c) => new Vector3(a + REST.open.x, b, c).applyQuaternion(restTurn(1, roll)).add(new Vector3(REST.shut.x, y, REST.open.z)))))
  const [xs, ys] = [seen.map((p) => (1 + p.x / -p.z / half / aspect) / 2), seen.map((p) => (1 - p.y / -p.z / half) / 2)]
  return { left: Math.min(...xs), right: Math.max(...xs), top: Math.min(...ys), bottom: Math.max(...ys) }
}

test('an open case is as large as the buttons let it on a phone held upright, and larger when some of them leave', () => {
  const free = (/** @type {number} */ height, /** @type {number} */ top) => ({ top: top / height, bottom: (height - 78) / height, across: 0.9, air: 8 / height })
  for (const [width, height] of [[360, 640], [360, 800], [393, 873], [412, 915], [360, 880], [800, 1280]]) {
    const [now, less, was] = [pairIn(width / height, true, free(height, 84)), pairIn(width / height, true, free(height, 32)), pairIn(width / height, true)]
    for (const [at, top] of /** @type {const} */ ([[now, 84], [less, 32]])) {
      assert.ok(at.top * height > top + 7.5 && at.bottom * height < height - 85.5, `${width}x${height}: from ${at.top * height} to ${at.bottom * height}`)
      assert.ok(at.right - at.left <= 0.9 + 1e-6 && at.left > 0.04 && at.right < 0.96, 'with air at its sides')
    }
    assert.ok(now.right - now.left > was.right - was.left && less.right - less.left >= now.right - now.left - 1e-9, `${width}x${height}: it grows`)
  }
  const wide = (/** @type {number} */ top) => { const at = pairIn(393 / 873, true, free(873, top)); return (at.right - at.left) * 900 }
  assert.ok(Math.abs(wide(84) - 735) < 12, `of 900 pixels it takes ${wide(84)}`)
  assert.ok(Math.abs(wide(32) - 788) < 12, `and ${wide(32)} without help and menu`)
})

test('with little room an open case is never smaller than it was, and in a wide window it keeps a table round it', () => {
  const open = (/** @type {ReturnType<typeof restIn>} */ { lens, wide, y, roll, tall }) => ({ lens, wide, y, roll, tall })
  for (const aspect of [16 / 9, 20 / 9]) assert.deepEqual(open(restIn(aspect, true, { top: 0.21, bottom: 0.8, across: 0.9, air: 0.02 })), open(restIn(aspect, true)))
  // Nor larger than a low telephone's buttons, which do not get smaller with it, let it be.
  const low = restIn(20 / 9, true, { top: 0.26, bottom: 0.76, across: 0.9, air: 0.025 }, false, 320)
  assert.deepEqual(open(low), open(restIn(20 / 9, true, undefined, false, 320)))
  assert.ok(low.lens > restIn(20 / 9, true).lens)
  for (const aspect of [4 / 3, 16 / 9, 21 / 9]) {
    const [at, was] = [pairIn(aspect, false, { top: 0.1, bottom: 0.9, across: 0.72, air: 0.04 }), pairIn(aspect, false)]
    assert.ok(at.right - at.left > was.right - was.left && at.right - at.left <= 0.7201 && at.top > 0.139 && at.bottom < 0.861, JSON.stringify(at))
    // The lid opens without the case in the hand having changed.
    const [a, b] = [restIn(aspect, false, { top: 0.1, bottom: 0.9, across: 0.72, air: 0.04 }), restIn(aspect)]
    near(lensFor(a.lens, aspect, a.shut), lensFor(b.lens, aspect, b.shut), 1e-9, 'shut it is as large as it was')
  }
})

test('on a PC a shut case rests over the bar, in a small window too, and where it was in a large one', () => {
  // The bar's top, in pixels: in a small window it is as high as the case reaches.
  for (const [width, height, bar] of [[640, 360, 264], [480, 360, 262], [800, 450, 354], [1280, 720, 624]]) {
    const aspect = width / height
    const free = { top: 42 / height, bottom: bar / height, across: 0.72, air: 0.04 }
    const { lens, shut, up } = restIn(aspect, false, free, false, height)
    const half = Math.tan((lensFor(lens, aspect, shut) * Math.PI) / 360)
    const seen = [-7.1, 7.1].flatMap((a) => [-6.25, 6.25].flatMap((b) => [-0.63, 0.63].map((c) => new Vector3(a, b, c).applyQuaternion(restTurn(0, 0)).add(new Vector3(REST.shut.x, up, REST.shut.z)))))
    const low = Math.max(...seen.map((p) => (1 - p.y / -p.z / half) / 2)) * height
    assert.ok(low <= bar - 6, `at ${width}x${height} it ends at ${low}, and the bar begins at ${bar}`)
    if (height >= 450) assert.equal(up, 0, `at ${width}x${height} it is not moved`)
  }
})

test('on a phone on its side a shut case has the air of an open one over the bar, and is in the middle of what is free', () => {
  for (const [width, height, bar] of [[800, 360, 74], [851, 393, 60], [568, 320, 60], [915, 412, 60]]) {
    const aspect = width / height
    const { lens, shut, up } = restIn(aspect, true, { top: 0, bottom: (height - bar) / height, across: 0.9, air: 16 / height }, false, height)
    const half = Math.tan((lensFor(lens, aspect, shut) * Math.PI) / 360)
    const ys = [-7.1, 7.1].flatMap((a) => [-6.25, 6.25].flatMap((b) => [-0.63, 0.63].map((c) => new Vector3(a, b, c).applyQuaternion(restTurn(0, 0)).add(new Vector3(REST.shut.x, up, REST.shut.z))))).map((p) => ((1 - p.y / -p.z / half) / 2) * height)
    const [over, under] = [Math.min(...ys), height - bar - Math.max(...ys)]
    assert.ok(over > 15.5 && Math.abs(over - under) < 0.5, `${width}x${height}: ${over} over it and ${under} under it`)
  }
})

test('the disc on the tray that swings out of a case of two is whole on a phone, whatever is free', () => {
  for (const [width, height] of [[360, 800], [393, 873], [412, 915]]) {
    for (const top of [84, 32]) {
      const { lens, wide, roll, y } = restIn(width / height, true, { top: top / height, bottom: (height - 78) / height, across: 0.9, air: 8 / height }, true)
      const half = Math.tan((lensFor(lens, width / height, wide) * Math.PI) / 360) * (width / height)
      for (const swing of [TURNED[0], 0.5]) for (let a = 0; a < 6.28; a += 0.1) {
        const away = 7.08 + 5.65 * Math.cos(a)
        const p = new Vector3(-6.35 + away * Math.cos(swing * Math.PI) + REST.open.x, 5.65 * Math.sin(a), away * Math.sin(swing * Math.PI)).applyQuaternion(restTurn(1, roll)).add(new Vector3(REST.shut.x, y, REST.open.z))
        assert.ok(Math.abs(p.x / p.z / half) < 0.91, `${width}x${height}: at ${p.x / -p.z / half}`)
      }
      for (const across of [-6.04, 6.04]) {
        const p = new Vector3(-6.35 + 13.3 * Math.cos(TURNED[0] * Math.PI) + REST.open.x, across, 13.3 * Math.sin(TURNED[0] * Math.PI)).applyQuaternion(restTurn(1, roll)).add(new Vector3(REST.shut.x, y, REST.open.z))
        const off = ((1 - Math.abs(p.x / p.z / half)) * width) / 2
        assert.ok(off > 7.9, `${width}x${height}: the corner of the tray is ${off} pixels from the side`)
      }
    }
  }
})

test('a change with the Shelf, which is seen from farther, goes at an even pace in the picture', () => {
  const far = 2.5
  /** Where something that is 10 up in the other view and 10 down on the shelf is seen. */
  const seen = (/** @type {number} */ part) => {
    const { shelf } = pacedTo({ ...only(), wave: 1 - part, shelf: part }, 'shelf', far)
    return ((1 - shelf) * 10 - shelf * 10 * far) / (1 - shelf + shelf * far)
  }
  for (let part = 0; part <= 1; part += 0.05) near(seen(part), 10 - 20 * part, 1e-9, `${part} of the way`)
  const mix = pacedTo({ ...only(), wave: 0.3, crate: 0.2, shelf: 0.5 }, 'shelf', far)
  near(Object.values(mix).reduce((a, b) => a + b), 1, 1e-9, 'all of them')
  near(mix.wave / mix.crate, 1.5, 1e-9, 'the others among themselves')
  assert.deepEqual(pacedTo({ ...only(), wave: 0.6, crate: 0.4 }, 'shelf', far), { ...only(), wave: 0.6, crate: 0.4 })
})

test('what comes from the Shelf to the hand, and goes back, goes at an even pace in the picture', () => {
  for (let k = 0; k <= 1; k += 0.05) {
    const way = evenWay(k, 170, 34)
    near(((1 - way) * 10 - way * 10) / ((1 - way) * 170 + way * 34), (1 - k) * (10 / 170) - k * (10 / 34), 1e-9, `${k} of the way`)
  }
  assert.equal(evenWay(0.3, 34, 34), 0.3)
  assert.equal(evenWay(0.3, 30, 34), 0.3)
})
