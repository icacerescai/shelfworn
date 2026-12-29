// The hand on the open disc, with a made-up canvas: what it takes, what it leaves to others, and what it tells the player.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { NOMINAL_SPEED, TURN } from '../src/dj-feel.js'

Object.assign(globalThis, { window: new EventTarget(), document: Object.assign(new EventTarget(), { hidden: false }) })
const { bindScratch } = await import('../src/scratch.js')

const RADIUS = 150 // pixels, about what a phone gives the disc
function hand() {
  const canvas = /** @type {any} */ (Object.assign(new EventTarget(), { style: {}, classList: { add() {}, remove() {} }, setPointerCapture() {} }))
  /** @type {{ grabs: number, taps: number, others: number, stills: boolean[], rates: number[], fingers: number[] }} */
  const heard = { grabs: 0, taps: 0, others: 0, stills: [], rates: [], fingers: [] }
  /** @type {{ at: number, of: number, rate: number, scratching: boolean, session: number, tapeAt?: number }} */
  const place = { at: 1, of: 100, rate: 1, scratching: false, session: 1 }
  const player = /** @type {any} */ ({
    grab: () => Boolean(++heard.grabs), turn() {}, release: (/** @type {boolean} */ still, /** @type {number} */ rate) => void (heard.stills.push(Boolean(still)), heard.rates.push(rate)),
    pause: () => void heard.taps++, position: () => place
  })
  const scratch = bindScratch(canvas, player, /** @type {any} */ ({ playing: true, albumId: 'a' }), /** @type {any} */ ({
    open: () => ({ album: 'a' }), wake() {}, stop() {}, restful: () => true, tap: () => player.pause(),
    // The ring lies just outside the disc: see roundDisc in src/stage.js.
    project: (/** @type {any} */ _, /** @type {number} */ x, /** @type {number} */ y) => ({ turn: (Math.atan2(x, -y) / TURN + 1) % 1, radius: Math.hypot(x, y) / RADIUS, near: Math.abs(Math.hypot(x, y) / RADIUS * 5.65 - 5.745) < 0.6 }),
    fingers: { active: () => false, down: (/** @type {{ id: number }} */ { id }) => void heard.fingers.push(id) }
  }))
  canvas.addEventListener('pointerdown', () => void heard.others++)
  const send = (/** @type {string} */ type, /** @type {number} */ x, /** @type {number} */ y, /** @type {number} */ time, pointerType = 'touch', pointerId = 1) => {
    const e = Object.assign(new Event(type, { cancelable: true }), { clientX: x, clientY: y, pointerType, pointerId, isPrimary: pointerId === 1, button: 0, buttons: 1 })
    Object.defineProperty(e, 'timeStamp', { value: time })
    canvas.dispatchEvent(e)
  }
  return { heard, place, scratch, send }
}

test('a tap on the disc that plays pauses it, though a finger is never quite still', () => {
  for (const [what, pointer, strays, lasts, pauses] of /** @type {const} */ ([
    ['a thumb', 'touch', 6, 220, true], ['a finger that is still', 'touch', 0, 90, true], ['a click', 'mouse', 3, 110, true],
    ['a hand that holds it', 'touch', 2, 600, false], ['one that turns it', 'touch', 40, 200, false], ['a mouse that turns it', 'mouse', 12, 120, false]
  ])) {
    const { heard, send } = hand()
    send('pointerdown', 0, -100, 1000, pointer)
    for (let i = 1; i <= 4; i++) send('pointermove', (strays * i) / 4, -100, 1000 + (lasts * i) / 5, pointer)
    send('pointerup', strays, -100, 1000 + lasts, pointer)
    assert.equal(heard.grabs, 1, what)
    assert.equal(heard.taps, pauses ? 1 : 0, what)
  }
})

test('a finger takes the ring from its inner side too, and a mouse has the whole disc', () => {
  for (const [pointer, radius, takes] of /** @type {const} */ ([['touch', 0.96, false], ['touch', 0.88, true], ['mouse', 0.96, true], ['mouse', 1.02, false], ['touch', 1.02, false], ['touch', 0.1, false]])) {
    const { heard, send } = hand()
    send('pointerdown', 0, -RADIUS * radius, 1000, pointer)
    assert.deepEqual([heard.grabs, heard.others], takes ? [1, 0] : [0, 1], `${pointer} at ${radius}`)
  }
})

test('only a hand that lifts throws the disc: a second finger, or the system, leaves it still', () => {
  for (const [how, still] of /** @type {const} */ ([['pointerup', false], ['pointercancel', true], ['pointerdown', true], ['blur', true]])) {
    const { heard, send } = hand()
    send('pointerdown', 0, -100, 1000)
    for (let i = 1; i <= 5; i++) send('pointermove', -20 * i, -100, 1000 + 8 * i)
    if (how === 'blur') window.dispatchEvent(new Event('blur'))
    else send(how, -100, -100, 1044, 'touch', how === 'pointerdown' ? 2 : 1)
    assert.deepEqual(heard.stills, [still], how)
    assert.deepEqual(heard.fingers, how === 'pointerdown' ? [1] : [])
  }
})

test('the player is told how fast the hand went as it lifted, also by a page that hears of it late', () => {
  for (const rate of [1, 2, -1]) for (const [late, rests, thrown] of [[0, 8, rate], [400, 8, rate], [0, 80, 0]]) {
    const { heard, send } = hand()
    const from = performance.now() - 300 - late
    const at = (/** @type {number} */ ms) => /** @type {const} */ ([100 * Math.sin((NOMINAL_SPEED * rate * ms) / 1000), -100 * Math.cos((NOMINAL_SPEED * rate * ms) / 1000)])
    send('pointerdown', ...at(0), from)
    // As Android says them: the time of the first of the places it puts together, and the last place.
    for (let ms = 32; ms <= 256; ms += 32) send('pointermove', ...at(ms + 24), from + ms)
    send('pointerup', ...at(280), from + 280 + rests)
    assert.equal(heard.rates.length, 1)
    assert.ok(Math.abs(heard.rates[0] - thrown) < 0.05, `at ${rate}, ${late} ms late, after ${rests} ms at rest: ${heard.rates[0]}`)
  }
})

test('the disc takes its time to turn as fast as a record when the case opens', () => {
  const { scratch } = hand()
  const disc = { spin: 0, whirl: 1.25 }
  for (let i = 0, was = disc.whirl; i < 90; i++, was = disc.whirl) {
    const { spin } = disc
    assert.equal(scratch.follow(disc, 1 / 60), true)
    assert.ok(disc.whirl >= was && disc.whirl - was < 0.3, `from ${was} to ${disc.whirl} radians a second at once`)
    assert.ok(Math.abs((disc.spin - spin + TURN) % TURN - disc.whirl / 60) < 1e-9)
  }
  assert.ok(Math.abs(disc.whirl - NOMINAL_SPEED) < 0.02)
})

test('the picture stays still from the touch until Android says where the disc stopped, and does not jump then', () => {
  const { place, scratch, send } = hand()
  const disc = { spin: 1, whirl: NOMINAL_SPEED }
  scratch.follow(disc, 1 / 60)
  const { spin } = disc
  send('pointerdown', 0, -100, 1000)
  // First what the page supposes, with no place on the tape, and then what Android measured, 100 ms from there.
  Object.assign(place, { scratching: true, rate: 0, tapeAt: NaN })
  for (let i = 0; i < 5; i++) scratch.follow(disc, 1 / 60)
  assert.equal(disc.spin, spin)
  Object.assign(place, { at: 0.9, tapeAt: 40.9 })
  for (let i = 0; i < 5; i++) scratch.follow(disc, 1 / 60)
  assert.equal(disc.spin, spin)
  // From there on it goes with the hand.
  place.tapeAt = 41.8
  scratch.follow(disc, 1 / 60)
  assert.ok(Math.abs(disc.spin - (spin + TURN / 2) % TURN) < 1e-9)
})
