import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createTouchGestures, pullScale } from '../src/touch-gestures.js'

/** Builds a test harness around createTouchGestures with controllable state & recorded calls. */
function harness(initial = {}) {
  const state = {
    chosen: false,
    opening: false,
    open: 0,
    zoom: 1,
    normal: 1,
    busy: false,
    width: 360,
    height: 800,
    pull: /** @type {[number, number]} */ ([-0.0048, 0]),
    heavy: /** @type {[number, number]} */ ([1, 1]),
    rows: 0,
    goal: 0,
    side: 0,
    yaw: 0,
    pitch: 0,
    zoomX: 0,
    zoomY: 0,
    picked: -1,
    inList: false,
    track: -1,
    disc: -1,
    plastic: /** @type {'corner' | 'tray' | null} */ (null),
    edge: 720, // from where down the bottom edge begins
    still: false,
    speed: 0, // it was let go of at, in places a second
    ...initial
  }
  /** @type {string[]} */
  const log = []
  const gestures = createTouchGestures({
    still: () => state.still,
    view: () => ({
      chosen: state.chosen,
      turns: !state.opening,
      opening: state.opening,
      open: state.open,
      zoom: state.zoom,
      normal: state.normal,
      busy: state.busy,
      width: state.width,
      height: state.height,
      pull: state.pull,
      heavy: state.heavy,
      rows: state.rows
    }),
    pick: () => state.picked,
    onList: () => state.inList,
    trackAt: () => state.track,
    onDisc: () => state.disc,
    snapshot: () => ({ goal: state.goal, side: state.side, yaw: state.yaw, pitch: state.pitch }),
    restore: (s) => {
      const snap = /** @type {{ goal: number, side: number, yaw: number, pitch: number }} */ (s)
      Object.assign(state, snap)
      log.push('restore')
    },
    choose: (i) => void log.push(`choose:${i}`),
    playTrack: (row) => void log.push(`playTrack:${row}`),
    playDisc: (disc) => void log.push(`playDisc:${disc}`),
    plastic: () => state.plastic,
    turnTray: () => void log.push('turnTray'),
    toggleLid: () => void log.push('toggleLid'),
    hudTap: () => void log.push('hudTap'),
    onEdge: (y) => y >= state.edge,
    hudBring: () => {
      log.push('hudBring')
      const over = state.zoom > state.normal // what was over them goes back to its size
      if (over) state.zoom = state.normal
      return over
    },
    goToSounding: () => void log.push('goToSounding'),
    zoomBy: (times) => {
      const was = state.zoom
      state.zoom = Math.max(1, Math.min(4.5, state.zoom * times))
      log.push(`zoomBy:${times.toFixed(2)}`)
      return state.zoom / was
    },
    zoomNormal: () => {
      state.zoom = state.normal
      log.push('zoomNormal')
    },
    moveZoom: (dx, dy) => {
      state.zoomX += dx
      state.zoomY += dy
      log.push('moveZoom')
    },
    orbit: (dx, dy) => {
      state.yaw += dx * 0.01
      state.pitch += dy * 0.01
      log.push('orbit')
    },
    stopInertia: () => void log.push('stopInertia'),
    scroll: (amount, sideDelta) => {
      state.goal += amount
      state.side += sideDelta
      log.push('scroll')
    },
    letGo: (along) => {
      state.speed = along
      log.push('letGo')
    },
    dragging: (on) => void log.push(`dragging:${on}`),
    wake: () => {}
  })
  return { state, log, gestures }
}

test('a tap on the bottom edge brings the controls, whatever is under it: a case, a track or the disc', () => {
  for (const under of [{ picked: 3 }, { picked: 0, chosen: true }, { picked: 0, chosen: true, opening: true, open: 1, inList: true, track: 4 }, { picked: 0, chosen: true, opening: true, open: 1, disc: 0 }, {}]) {
    const { log, gestures } = harness(under)
    const did = () => log.filter((e) => /choose|toggle|play|hud/.test(e))
    gestures.down({ id: 1, x: 180, y: 760, time: 1000 })
    gestures.up({ id: 1, x: 180, y: 760, time: 1040 })
    assert.deepEqual(did(), ['hudBring'], JSON.stringify(under))
    // Right above it all is as it was.
    log.length = 0
    gestures.down({ id: 2, x: 180, y: 700, time: 3000 })
    gestures.up({ id: 2, x: 180, y: 700, time: 3040 })
    assert.equal(did().length, 1)
    assert.notDeepEqual(did(), ['hudBring'])
  }
  const { log, gestures } = harness({ picked: 3 })
  gestures.down({ id: 1, x: 180, y: 760, time: 0 })
  for (let x = 180; x > 60; x -= 20) gestures.move({ id: 1, x, y: 760, time: 200 - x })
  gestures.up({ id: 1, x: 60, y: 760, time: 160 })
  assert.ok(log.some((e) => e.startsWith('scroll')) && !log.includes('hudBring'), 'a finger that goes along the edge still moves the shelf')
})

test('a second tap on the bottom edge, after the first put back what was over the controls, does not go to what sounds', () => {
  const { state, log, gestures } = harness({ picked: 0, chosen: true, opening: true, open: 1, zoom: 2 })
  for (const time of [1000, 1180]) {
    gestures.down({ id: 1, x: 180, y: 760, time })
    gestures.up({ id: 1, x: 180, y: 760, time: time + 40 })
  }
  assert.equal(state.zoom, 1)
  assert.deepEqual(log.filter((e) => /choose|toggle|play|hud|goTo|zoomNormal/.test(e)), ['hudBring', 'hudBring'])
})

test('tap on shelf case chooses it; tap on empty toggles HUD; double-tap jumps to sounding or resets zoom', () => {
  const { state, log, gestures } = harness({ picked: 3 })
  gestures.down({ id: 1, x: 180, y: 400, time: 0 })
  gestures.move({ id: 1, x: 184, y: 403, time: 20 }) // within 12dp tap slop
  gestures.up({ id: 1, x: 184, y: 403, time: 40 })
  assert.ok(log.includes('choose:3'))
  assert.equal(gestures.active(), false)

  // Empty space single tap -> hudTap; quick second tap nearby -> goToSounding
  state.picked = -1
  log.length = 0
  gestures.down({ id: 2, x: 180, y: 100, time: 100 })
  gestures.up({ id: 2, x: 180, y: 100, time: 120 })
  assert.deepEqual(log.filter((e) => e === 'hudTap' || e === 'goToSounding'), ['hudTap'])
  gestures.down({ id: 3, x: 185, y: 105, time: 250 })
  gestures.up({ id: 3, x: 185, y: 105, time: 270 })
  assert.ok(log.includes('goToSounding'))

  // Double-tap empty space while zoomed -> normal size
  state.zoom = 2.2
  log.length = 0
  gestures.down({ id: 4, x: 180, y: 100, time: 1000 })
  gestures.up({ id: 4, x: 180, y: 100, time: 1020 })
  gestures.down({ id: 5, x: 182, y: 102, time: 1120 })
  gestures.up({ id: 5, x: 182, y: 102, time: 1140 })
  assert.ok(log.includes('zoomNormal'))
  assert.equal(state.zoom, 1)
})

test('shelf swipe scales for 360dp width, flings even on slow phones, and does not fling when finger rests', () => {
  assert.equal(pullScale(360), 2)
  assert.equal(pullScale(1280), 1)

  // Slow phone: only two move samples 100 ms apart (> 80 ms window) still flings cleanly.
  const { state, log, gestures } = harness({ width: 360, pull: [-0.0048, 0] })
  gestures.down({ id: 1, x: 280, y: 400, time: 0 })
  gestures.move({ id: 1, x: 200, y: 400, time: 100 })
  gestures.move({ id: 1, x: 120, y: 400, time: 200 })
  gestures.up({ id: 1, x: 120, y: 400, time: 220 })
  assert.ok(state.goal > 1.4, `dragged goal ${state.goal}`)
  assert.equal(log.at(-1), 'letGo')
  // 80 pixels in 100 ms, at 0.0096 discs a pixel: the shelf goes on as fast as the finger went.
  assert.ok(Math.abs(state.speed - 7.68) < 0.01, `it was let go of at ${state.speed} discs a second`)

  // Finger that rests > 90 ms before lifting settles without extra fling.
  const rest = harness({ width: 360, pull: [-0.0048, 0] })
  rest.gestures.down({ id: 1, x: 280, y: 400, time: 0 })
  rest.gestures.move({ id: 1, x: 180, y: 400, time: 50 })
  rest.gestures.up({ id: 1, x: 180, y: 400, time: 250 })
  assert.equal(Math.abs(rest.state.speed), 0)

  // With the system's less motion a quick flick goes no farther than the finger did.
  const less = harness({ width: 360, pull: [-0.0048, 0], still: true })
  less.gestures.down({ id: 1, x: 280, y: 400, time: 0 })
  less.gestures.move({ id: 1, x: 200, y: 400, time: 100 })
  less.gestures.move({ id: 1, x: 120, y: 400, time: 200 })
  less.gestures.up({ id: 1, x: 120, y: 400, time: 220 })
  assert.equal(Math.abs(less.state.speed), 0)
  assert.equal(less.log.at(-1), 'letGo')
})

test('a swipe whose moves never came is still a swipe, not a tap on the case under it', () => {
  const { state, log, gestures } = harness({ picked: 3 })
  gestures.down({ id: 1, x: 320, y: 400, time: 0 })
  gestures.up({ id: 1, x: 40, y: 400, time: 100 })
  assert.deepEqual(log.filter((e) => e.startsWith('choose')), [])
  assert.ok(state.goal > 2.6, `it went ${state.goal}`)
  assert.equal(gestures.active(), false)

  // A finger that slips a little as it leaves still taps.
  gestures.down({ id: 2, x: 180, y: 400, time: 1000 })
  gestures.up({ id: 2, x: 185, y: 404, time: 1060 })
  assert.ok(log.includes('choose:3'))
})

test('a swipe that lost its last moves goes as far as the finger went', () => {
  const swipe = (/** @type {number[]} */ ...xs) => {
    const { state, gestures } = harness()
    gestures.down({ id: 1, x: 324, y: 400, time: 0 })
    xs.forEach((x, i) => gestures.move({ id: 1, x, y: 400, time: 20 + i * 35 }))
    gestures.up({ id: 1, x: 72, y: 400, time: 250 })
    return state.goal
  }
  const whole = swipe(290, 250, 210, 170, 130, 90, 72)
  const cut = swipe(300)
  assert.ok(cut > whole * 0.8, `${cut} of ${whole}`)

  // The end a hair from the last move takes nothing from its impulse.
  const flung = (/** @type {number} */ end) => {
    const { state, gestures } = harness()
    gestures.down({ id: 1, x: 324, y: 400, time: 0 })
    gestures.move({ id: 1, x: 310, y: 400, time: 9 })
    gestures.move({ id: 1, x: 72, y: 400, time: 242 })
    gestures.up({ id: 1, x: end, y: 400, time: 258 })
    return state.goal
  }
  assert.equal(flung(73), flung(72))
})

test('a case that the finger held still does not turn on when the finger slips a little as it leaves', () => {
  const { log, gestures } = harness({ chosen: true })
  gestures.down({ id: 1, x: 100, y: 400, time: 0 })
  gestures.move({ id: 1, x: 200, y: 400, time: 50 })
  const before = log.filter((e) => e === 'stopInertia').length
  gestures.up({ id: 1, x: 201, y: 400, time: 400 })
  assert.equal(log.filter((e) => e === 'stopInertia').length, before + 1)
})

test('pinch-to-zoom rolls back brief 1-finger move, pans zoomed case with 2 fingers, and ignores remaining finger on lift', () => {
  const { state, log, gestures } = harness({ chosen: true })
  // Finger 1 moves slightly, then finger 2 lands within 120 ms -> rolls back tentative orbit.
  gestures.down({ id: 1, x: 140, y: 400, time: 0 })
  gestures.move({ id: 1, x: 155, y: 400, time: 30 })
  assert.ok(state.yaw !== 0)
  gestures.down({ id: 2, x: 220, y: 400, time: 50 })
  assert.equal(state.yaw, 0, 'tentative single-finger orbit rolled back')
  assert.equal(gestures.pinching(), true)

  // Spread fingers apart -> zooms in and pans midpoint simultaneously.
  gestures.move({ id: 1, x: 100, y: 380, time: 70 })
  gestures.move({ id: 2, x: 260, y: 380, time: 72 })
  assert.ok(state.zoom > 1.5, `zoomed to ${state.zoom}`)
  assert.ok(state.zoomY !== 0, 'midpoint drag panned zoomed case')

  // Lift finger 2, move finger 1 -> must NOT spin the case until all fingers lift.
  const yawAfterPinch = state.yaw
  gestures.up({ id: 2, x: 260, y: 380, time: 100 })
  gestures.move({ id: 1, x: 160, y: 380, time: 120 })
  assert.equal(state.yaw, yawAfterPinch, 'no accidental spin after lifting one pinch finger')
  gestures.up({ id: 1, x: 160, y: 380, time: 140 })
  assert.equal(gestures.active(), false)
  assert.ok(!log.includes('toggleLid'))
})

test('one finger goes along the discs at any size, and lets go of them as fast as they went under it; two move the picture', () => {
  const swipe = (/** @type {object} */ how) => {
    const { state, gestures } = harness(how)
    gestures.down({ id: 1, x: 300, y: 400, time: 0 })
    for (let i = 1; i <= 5; i++) gestures.move({ id: 1, x: 300 - i * 40, y: 400, time: i * 12 })
    gestures.up({ id: 1, x: 100, y: 400, time: 70 })
    return { dragged: state.goal, speed: state.speed, state }
  }
  const normal = swipe({})
  const closer = swipe({ zoom: 2, heavy: [2, 1] })
  assert.equal(closer.state.zoomX, 0, 'one finger moved the picture')
  assert.ok(Math.abs(closer.dragged - normal.dragged / 2) < 1e-9, `the finger took ${closer.dragged} discs, and ${normal.dragged} at normal size`)
  // Twice as close a disc is twice as wide: at half as many a second it goes as fast on the screen as the finger did.
  assert.ok(normal.speed > 5 && Math.abs(closer.speed - normal.speed / 2) < 1e-9, `they went on at ${closer.speed} discs a second, and at ${normal.speed} at normal size`)

  const two = harness({ zoom: 2 })
  two.gestures.down({ id: 1, x: 140, y: 400, time: 0 })
  two.gestures.down({ id: 2, x: 220, y: 400, time: 10 })
  for (const id of [1, 2]) two.gestures.move({ id, x: id * 80 + 100, y: 440, time: 30 })
  assert.ok(two.state.zoomX > 0 && two.state.zoomY < 0, 'two fingers did not move the picture')
  assert.equal(two.state.goal, 0, 'two fingers moved the shelf')

  // At the closest there is, whichever finger the page hears of first.
  for (const order of [[1, 2], [2, 1]]) {
    const { state, gestures } = harness({ zoom: 4.5 })
    gestures.down({ id: 1, x: 140, y: 400, time: 0 })
    gestures.down({ id: 2, x: 220, y: 400, time: 10 })
    for (let k = 1; k <= 3; k++) for (const id of order) gestures.move({ id, x: 60 + id * 80 + k * 20, y: 400, time: 10 + k * 16 })
    assert.ok(Math.abs(state.zoom - 4.5) < 1e-9, `the picture they took along went from 4.5 to ${state.zoom}`)
  }

  const disc = harness({ chosen: true, zoom: 2 })
  disc.gestures.down({ id: 1, x: 180, y: 400, time: 0 })
  disc.gestures.move({ id: 1, x: 220, y: 400, time: 20 })
  assert.ok(disc.state.yaw > 0)
  assert.equal(disc.state.zoomX, 0)
})

test('near-miss on the open tracklist plays a hit row and NEVER closes the lid on empty lid margin', () => {
  // Miss inside lid (inList: true, track: -1, picked: 0) must NOT call toggleLid.
  const miss = harness({ chosen: true, opening: true, open: 1, picked: 0, inList: true, track: -1 })
  miss.gestures.down({ id: 1, x: 260, y: 600, time: 0 })
  miss.gestures.up({ id: 1, x: 260, y: 600, time: 40 })
  assert.ok(!miss.log.includes('toggleLid'), 'near-miss inside open lid must not close lid')
  assert.ok(!miss.log.some((e) => e.startsWith('playTrack')))

  // Hit inside lid plays track and never toggles lid.
  const hit = harness({ chosen: true, opening: true, open: 1, picked: 0, inList: true, track: 13 })
  hit.gestures.down({ id: 1, x: 260, y: 660, time: 0 })
  hit.gestures.up({ id: 1, x: 260, y: 660, time: 40 })
  assert.ok(hit.log.includes('playTrack:13'))
  assert.ok(!hit.log.includes('toggleLid'))

  // Tap on open disc plays disc; tap on spine/bezel outside list & disc closes lid.
  const bezel = harness({ chosen: true, opening: true, open: 1, picked: 0, inList: false, disc: -1 })
  bezel.gestures.down({ id: 1, x: 180, y: 380, time: 0 })
  bezel.gestures.up({ id: 1, x: 180, y: 380, time: 40 })
  assert.ok(bezel.log.includes('toggleLid'))
})

test('nothing round the disc moves the song or the open case: a drag from its rim does nothing, and a tap there plays the disc', () => {
  const drag = harness({ chosen: true, opening: true, open: 1, picked: 0, disc: 0 })
  drag.gestures.down({ id: 1, x: 250, y: 200, time: 0 })
  drag.gestures.move({ id: 1, x: 270, y: 220, time: 25 })
  drag.gestures.up({ id: 1, x: 270, y: 220, time: 50 })
  assert.deepEqual(drag.log.filter((l) => l !== 'dragging:false' && l !== 'stopInertia' && l !== 'wake'), [], 'neither turned, nor shut, nor played')
  const near = harness({ chosen: true, opening: true, open: 1, picked: 0, zoom: 2 })
  near.gestures.down({ id: 1, x: 200, y: 200, time: 0 })
  near.gestures.move({ id: 1, x: 236, y: 180, time: 25 })
  near.gestures.up({ id: 1, x: 236, y: 180, time: 50 })
  assert.deepEqual([near.state.zoomX, near.state.zoomY], [72 / near.state.width, 40 / near.state.height], 'made bigger, its picture goes with the finger')
  assert.ok(!near.log.some((l) => /orbit|toggleLid|play/.test(l)))
  const shut = harness({ chosen: true, picked: 0 })
  shut.gestures.down({ id: 1, x: 250, y: 200, time: 0 })
  shut.gestures.move({ id: 1, x: 270, y: 220, time: 25 })
  assert.ok(shut.log.includes('orbit'), 'shut, it goes round with the finger')

  const tap = harness({ chosen: true, opening: true, open: 1, picked: 0, disc: 0 })
  tap.gestures.down({ id: 1, x: 250, y: 200, time: 0 })
  tap.gestures.up({ id: 1, x: 252, y: 201, time: 30 })
  assert.ok(tap.log.includes('playDisc:0'))
})

test('cancelled touches and Android edge-back swipes revert cleanly with zero inertia or slot jump', () => {
  // Start inside left 24dp edge gutter -> deferred -> OS cancels pointer.
  const edge = harness({ width: 360, pull: [-0.0048, 0] })
  edge.gestures.down({ id: 1, x: 8, y: 400, time: 0 })
  edge.gestures.move({ id: 1, x: 28, y: 400, time: 20 }) // 20dp < 28dp commit threshold
  assert.equal(edge.state.goal, 0, 'edge drag stays deferred while OS may claim Back')
  edge.gestures.cancel({ id: 1 })
  assert.equal(edge.state.goal, 0)
  assert.equal(edge.gestures.active(), false)
  assert.ok(edge.log.includes('stopInertia'))

  // Edge drag that already moved past threshold and then gets cancelled still restores snapshot.
  const edgeLate = harness({ width: 360, pull: [-0.0048, 0] })
  edgeLate.gestures.down({ id: 1, x: 6, y: 400, time: 0 })
  edgeLate.gestures.move({ id: 1, x: 46, y: 400, time: 30 })
  assert.ok(edgeLate.state.goal !== 0)
  edgeLate.gestures.cancel({ id: 1 })
  assert.equal(edgeLate.state.goal, 0, 'cancelled edge swipe reverts shelf')
})

test('a double tap on empty space goes back to the normal size there, which need not be 1', () => {
  const { gestures, log, state } = harness({ zoom: 0.8, normal: 0.8 })
  const twice = (/** @type {number} */ time) => {
    for (const [id, at] of [[1, time], [2, time + 120]]) {
      gestures.down({ id, x: 180, y: 100, time: at })
      gestures.up({ id, x: 180, y: 100, time: at + 20 })
    }
  }
  twice(100)
  assert.ok(log.includes('goToSounding') && !log.includes('zoomNormal'), 'at normal size already')
  state.zoom = 1
  log.length = 0
  twice(1000)
  assert.ok(log.includes('zoomNormal'))
  assert.equal(state.zoom, 0.8)
})

test('in an open case of two a finger on the tray turns it, on a corner of the case closes it, and on a song or a disc plays it', () => {
  const open = { chosen: true, opening: true, open: 1, picked: 0 }
  const tap = (/** @type {object} */ what) => {
    const { log, gestures } = harness({ ...open, ...what })
    gestures.down({ id: 1, x: 180, y: 300, time: 0 })
    gestures.up({ id: 1, x: 180, y: 300, time: 60 })
    return log.filter((did) => /turnTray|toggleLid|play/.test(did))
  }
  assert.deepEqual(tap({ plastic: 'tray' }), ['turnTray'])
  assert.deepEqual(tap({ plastic: 'corner' }), ['toggleLid'])
  assert.deepEqual(tap({ plastic: 'tray', inList: true }), ['turnTray'], 'the back of the tray, where no song is')
  assert.deepEqual(tap({ plastic: 'tray', inList: true, track: 12 }), ['playTrack:12'])
  assert.deepEqual(tap({ plastic: 'corner', inList: true }), ['toggleLid'])
  assert.deepEqual(tap({ disc: 1 }), ['playDisc:1'])
})
