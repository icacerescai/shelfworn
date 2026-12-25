import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createHand, pagesFor } from '../src/reader/hand.js'
import { createCloser } from '../src/reader/closer.js'

/** @param {{ ahead?: number, closer?: boolean }} [how] */
function make({ ahead = 1, closer = false } = {}) {
  /** @type {string[]} */
  const log = []
  /** @type {(() => void)[]} */
  const waiting = []
  let time = 0
  const say = (/** @type {string} */ what) => (/** @type {number[]} */ ...values) => void log.push([what, ...values.map((v) => Math.round(v * 100) / 100)].join(' '))
  const hand = createHand({
    width: () => 400, closer: () => closer, ahead: () => ahead, take: (way) => (log.push(`take ${way}`), true), pull: () => {}, release: (v) => void log.push(v ? `throw ${Math.sign(v)}` : 'release'),
    edge: say('edge'), slide: () => {}, leaveEdge: say('leaveEdge'), pinch: () => void (log.at(-1) === 'pinch' || log.push('pinch')), drag: () => void (log.at(-1) === 'drag' || log.push('drag')), leave: () => void log.push('leave'),
    turn: say('turn'), twice: say('twice'), bar: say('bar')
  }, { later: (act) => waiting.push(act), forget: (i) => { waiting[i - 1] = () => {} } })
  const at = (/** @type {number} */ x, /** @type {number} */ y, id = 1) => ({ id, x, y, time })
  return {
    hand, log,
    down: (/** @type {number} */ x, /** @type {number} */ y, id = 1) => hand.down(at(x, y, id)),
    move(/** @type {number} */ x, /** @type {number} */ y, id = 1, ms = 16) {
      time += ms
      hand.move(at(x, y, id))
    },
    up(/** @type {number} */ x, /** @type {number} */ y, id = 1, ms = 5) {
      time += ms
      hand.up(at(x, y, id))
    },
    pass: () => waiting.splice(0).forEach((act) => act()),
    skip: (/** @type {number} */ ms) => { time += ms }
  }
}

for (const ahead of [1, -1]) {
  const said = ahead > 0 ? 'left to right' : 'right to left'
  const x = (/** @type {number} */ v) => (ahead > 0 ? v : 400 - v)
  test(`${said}: a tap on the side of the next page turns to it, with no wait`, () => {
    const t = make({ ahead })
    t.down(x(380), 300)
    t.up(x(380), 300)
    assert.deepEqual(t.log, ['turn 1'])
    t.down(x(20), 300)
    t.up(x(20), 300)
    assert.deepEqual(t.log, ['turn 1', 'turn -1'])
  })
  test(`${said}: across takes the page of that side; the last movement throws it`, () => {
    const t = make({ ahead })
    t.down(x(300), 300)
    for (const v of [280, 240, 200]) t.move(x(v), 305)
    t.up(x(200), 305)
    assert.deepEqual(t.log, ['take 1', `throw ${-ahead}`])
    t.down(x(100), 300)
    t.move(x(180), 300)
    t.up(x(180), 300, 1, 300)
    assert.deepEqual(t.log.slice(2), ['take -1', 'release'], 'a hand that had stopped threw it')
  })
}

test('up or down on a side is the fore-edge, and in the middle nothing', () => {
  const t = make()
  t.down(390, 300)
  t.move(388, 340)
  t.up(388, 340)
  t.down(12, 300)
  t.move(12, 260)
  t.up(12, 260)
  t.down(200, 300)
  t.move(202, 340)
  t.up(202, 340)
  assert.deepEqual(t.log, ['edge', 'leaveEdge', 'edge', 'leaveEdge'])
})

test('in the middle one tap brings the bar, and two go closer without it', () => {
  const t = make()
  t.down(200, 300)
  t.up(200, 300)
  assert.deepEqual(t.log, [])
  t.pass()
  assert.deepEqual(t.log, ['bar'])
  t.skip(900)
  t.down(200, 300)
  t.up(200, 300)
  t.skip(100)
  t.down(204, 300)
  t.up(204, 300)
  t.pass()
  assert.deepEqual(t.log, ['bar', 'twice 204 300'])
})

test('closer, nothing that a finger does turns a page', () => {
  const t = make({ closer: true })
  t.down(390, 300)
  t.move(200, 300)
  t.up(200, 300)
  t.down(390, 300)
  t.up(390, 300)
  t.pass()
  t.down(390, 200)
  t.move(390, 400)
  t.up(390, 400)
  assert.ok(!t.log.some((what) => /turn|take|edge/.test(what)), t.log.join(', '))
})

test('a second finger lets go of the page, and the one that stays turns nothing', () => {
  const t = make()
  t.down(300, 300)
  t.move(250, 300)
  t.down(100, 300, 2)
  t.move(80, 300, 2)
  t.up(80, 300, 2)
  t.move(100, 300)
  t.up(100, 300)
  assert.deepEqual(t.log, ['take 1', 'release', 'pinch', 'leave'])
})

test('a finger the system takes away turns nothing', () => {
  const t = make()
  t.down(300, 300)
  t.move(200, 300)
  t.hand.cancel(1)
  assert.deepEqual(t.log, ['take 1', 'release'])
})

test('slowly along the edge finds a page, and fast goes through the book', () => {
  const book = { height: 800, count: 200, most: 110 }
  assert.ok(pagesFor(100, 60, book) < 5)
  assert.ok(pagesFor(100, 1500, { ...book, most: 1e9 }) > 15)
  assert.equal(pagesFor(-100, 60, book), -pagesFor(100, 60, book))
  // Never more in a second than can go by.
  assert.ok(pagesFor(5000, 5000, book) <= 110.001)
})

test('going closer keeps what is between the fingers there, and never shows past the page', () => {
  const page = { left: 0, top: 100, right: 400, bottom: 700 }
  const closer = createCloser(() => ({ width: 400, height: 800, page }))
  const where = (/** @type {number} */ x) => (x - 200) * closer.now.size + 200 + closer.now.x
  closer.pinch(2, 100, 300, 0, 0)
  assert.ok(Math.abs(where(100) - 100) < 1e-9)
  closer.leave()
  closer.drag(5000, 5000)
  assert.ok(Math.abs(where(0)) < 1e-9, 'there is a gap at the left')
  closer.drag(-5000, 0)
  assert.ok(Math.abs(where(400) - 400) < 1e-9, 'there is a gap at the right')
  closer.leave()
  closer.twice(200, 400)
  for (let i = 0; i < 100; i++) closer.step(1 / 60)
  assert.deepEqual(closer.now, { size: 1, x: 0, y: 0 })
})
