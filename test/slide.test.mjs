import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createSlide } from '../src/slide.js'
import { createTouchGestures } from '../src/touch-gestures.js'

/** @param {ReturnType<typeof createSlide>} slide @returns {number} pictures until it is still */
function rest(slide) {
  for (let n = 0; n < 1000; n++) if (!slide.step(1 / 60)) return n
  throw new Error('it never rests')
}

test('a finger takes the list along and throws it, and it stops at its ends', () => {
  const slide = createSlide(50, 12)
  assert.equal(slide.most, 38)
  slide.hold()
  slide.drag(5)
  assert.equal(slide.at, 5)
  slide.letGo(30, false)
  assert.ok(rest(slide) > 20)
  assert.ok(Math.abs(slide.at - 11) < 0.01, 'as far as its speed takes it')
  slide.letGo(500, false)
  rest(slide)
  assert.equal(slide.at, 38)
  slide.hold()
  slide.drag(20)
  assert.ok(slide.at > 38 && slide.at <= 40.5, 'past an end it gives a little')
  slide.letGo(0, false)
  rest(slide)
  assert.equal(slide.at, 38)
})

test('a touch stops one that goes, and says so', () => {
  const slide = createSlide(50, 12)
  slide.letGo(60, false)
  slide.step(0.05)
  assert.equal(slide.hold(), true)
  const { at } = slide
  assert.equal(slide.step(1), false)
  assert.equal(slide.at, at)
  assert.equal(slide.hold(), false)
})

test('with less motion a throw goes nowhere, and a key is there at once', () => {
  const slide = createSlide(50, 12)
  slide.drag(5)
  slide.letGo(60, true)
  assert.equal(slide.at, 5)
  assert.equal(slide.step(1), false)
  slide.by(10, true)
  assert.equal(slide.at, 15)
})

test('a song is brought clear of the ends, no farther than it takes', () => {
  const slide = createSlide(50, 12)
  slide.show({ y: 20, height: 1 }, true)
  assert.ok(Math.abs(slide.at - 10.5) < 1e-9)
  slide.show({ y: 15, height: 1 }, true)
  assert.ok(Math.abs(slide.at - 10.5) < 1e-9, 'it was in view')
  slide.show({ y: 0.3, height: 1 }, true)
  assert.equal(slide.at, 0)
  slide.to(slide.middle({ y: 30, height: 2 }), true)
  assert.equal(slide.at, 25)
  assert.equal(createSlide(12, 12).most, 0)
})

/** @param {{ slides?: boolean, caught?: boolean }} how */
function hand({ slides = true, caught = false } = {}) {
  /** @type {string[]} */
  const did = []
  const said = (/** @type {string} */ what) => () => void did.push(what)
  const fingers = createTouchGestures(/** @type {any} */ ({
    view: () => ({ chosen: true, opening: true, open: 1, zoom: 1, normal: 1, busy: caught, width: 393, height: 873, pull: [1, 1], heavy: [1, 1], rows: 0 }),
    slides: () => slides, slideStart: said('start'), slideMove: said('slide'), slideEnd: (/** @type {number} */ v) => void did.push(v < -200 ? 'thrown' : 'left'),
    onList: () => true, trackAt: () => 7, playTrack: (/** @type {number} */ row) => void did.push(`play ${row}`), orbit: said('turn'),
    onRing: () => true, ringStart: said('ring'), ringMove: said('ring'), ringEnd: () => {}, onDisc: () => -1, onEdge: () => false, pick: () => 0, toggleLid: said('lid'),
    snapshot: () => 1, restore: said('restore'), stopInertia() {}, dragging() {}, wake() {}
  }))
  return {
    did,
    /** @param {number} dx @param {number} dy @param {string} [end] */
    go(dx, dy, end = 'up') {
      fingers.down({ id: 1, x: 200, y: 600, time: 0 })
      for (let n = 1; n <= 10; n++) fingers.move({ id: 1, x: 200 + (dx * n) / 10, y: 600 + (dy * n) / 10, time: n * 10 })
      if (end === 'cancel') fingers.cancel({ id: 1 })
      else fingers.up({ id: 1, x: 200 + dx, y: 600 + dy, time: 102 })
      return [...new Set(did)]
    }
  }
}

test('up and down a long list the finger slides it: the case does not turn and no song plays', () => {
  assert.deepEqual(hand().go(20, -150), ['start', 'slide', 'thrown'])
  assert.deepEqual(hand().go(0, -150, 'cancel'), ['start', 'slide', 'left'])
})
test('sideways on it the case turns, as it does wherever the list is short', () => {
  assert.deepEqual(hand().go(150, 20), ['turn'])
  assert.ok(!hand({ slides: false }).go(20, -150).includes('slide'))
})
test('a tap on it plays its song, but not the tap that stops it', () => {
  assert.deepEqual(hand().go(2, 1), ['play 7'])
  assert.deepEqual(hand({ caught: true }).go(2, 1), [])
})

test('with the first song in view, the title over it is too', () => {
  const slide = createSlide(50, 12, 2.6)
  slide.to(20, true)
  slide.show({ y: 3.4, height: 0.8 }, true)
  assert.ok(Math.abs(slide.at - 2.3) < 1e-9)
  slide.show({ y: 2.6, height: 0.8 }, true)
  assert.equal(slide.at, 0)
})
