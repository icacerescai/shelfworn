import assert from 'node:assert/strict'
import { test } from 'node:test'
import { bindPull, closes, PULL } from '../src/pull.js'

/** A sheet 500 high from 300 down, with a head above what scrolls, and the clock and the timers by hand. */
function sheet({ shows = true, still = false } = {}) {
  const saved = { window: globalThis.window, setTimeout: globalThis.setTimeout, clearTimeout: globalThis.clearTimeout }
  /** @type {Map<number, () => void>} */
  const timers = new Map()
  let next = 0
  const later = (/** @type {() => void} */ act) => {
    timers.set(++next, act)
    return next
  }
  const clear = (/** @type {number} */ n) => void timers.delete(n)
  Object.assign(globalThis, { setTimeout: later, clearTimeout: clear, window: { setTimeout: later } })
  /** @type {Map<string, Function[]>} */
  const listeners = new Map()
  const classes = new Set()
  let closed = 0
  const panel = {
    open: true,
    style: { translate: '' },
    classList: { add: (/** @type {string[]} */ ...c) => c.forEach((x) => classes.add(x)), remove: (/** @type {string[]} */ ...c) => c.forEach((x) => classes.delete(x)) },
    getBoundingClientRect: () => ({ left: 0, right: 360, top: 300, bottom: 800, height: 500 }),
    addEventListener: (/** @type {string} */ type, /** @type {Function} */ fn) => listeners.set(type, [...(listeners.get(type) ?? []), fn]),
    close() {
      panel.open = false
      closed++
      send('close')
    }
  }
  const element = (/** @type {string} */ kind) => ({ kind, closest: (/** @type {string} */ what) => (kind === what ? {} : null) })
  const head = element('head')
  const inside = element('row')
  const slider = element('input')
  const content = { scrollTop: 0, contains: (/** @type {unknown} */ e) => e === inside || e === slider }
  /** @param {string} type @param {Record<string, unknown>} [more] */
  function send(type, more = {}) {
    const event = { type, cancelable: true, prevented: false, stopped: false, preventDefault() { event.prevented = true }, stopImmediatePropagation() { event.stopped = true }, ...more }
    for (const fn of listeners.get(type) ?? []) fn(event)
    return event
  }
  bindPull(/** @type {any} */ (panel), { bar: /** @type {any} */ ({ getClientRects: () => (shows ? [{}] : []) }), content: /** @type {any} */ (content), still: () => still })
  const finger = (/** @type {number} */ x, /** @type {number} */ y) => [{ clientX: x, clientY: y }]
  return {
    panel, head, inside, slider, content, classes, send,
    get closed() { return closed },
    run() {
      for (const [n, act] of [...timers]) {
        timers.delete(n)
        act()
      }
    },
    /** A finger down, along these points, and up unless told not to; `ms` between them. @param {object} target @param {[number, number][]} way @param {{ ms?: number, rest?: number, held?: boolean }} [how] */
    drag(target, way, { ms = 40, rest = 0, held = false } = {}) {
      const [[x, y], ...more] = way
      let time = 1000
      send('touchstart', { target, touches: finger(x, y), timeStamp: time })
      const moves = more.map(([x, y]) => send('touchmove', { target, touches: finger(x, y), timeStamp: (time += ms) }))
      if (!held) send('touchend', { timeStamp: time + ms + rest })
      return moves
    },
    restore: () => Object.assign(globalThis, saved)
  }
}
/** @param {(it: ReturnType<typeof sheet>) => void} act @param {Parameters<typeof sheet>[0]} [how] */
function withSheet(act, how) {
  const it = sheet(how)
  try {
    act(it)
  } finally {
    it.restore()
  }
}

test('it follows the finger down from its head, point by point, and never above its place', () => withSheet((it) => {
  it.drag(it.head, [[180, 320], [180, 340], [181, 420]], { held: true })
  assert.equal(it.panel.style.translate, `0 ${100 - PULL.slop}px`)
  assert.ok(it.classes.has('pulled'))
  it.send('touchmove', { target: it.head, touches: [{ clientX: 180, clientY: 200 }], timeStamp: 2000 })
  assert.equal(it.panel.style.translate, '0 0px')
}))

test('let go far down it leaves and closes; a little way, and at rest, it goes back', () => withSheet((it) => {
  it.drag(it.head, [[180, 320], [180, 400], [180, 520]], { ms: 300 })
  assert.equal(it.closed, 0, 'it is on its way out')
  assert.ok(it.classes.has('leaving'))
  assert.equal(it.panel.style.translate, '0 548px')
  it.run()
  assert.equal(it.closed, 1)
  assert.equal(it.panel.style.translate, '', 'and is in its place for the next time')
  it.panel.open = true
  it.drag(it.head, [[180, 320], [180, 380], [180, 400]], { ms: 300, rest: 300 })
  assert.ok(it.classes.has('returning'))
  assert.equal(it.panel.style.translate, '')
  it.run()
  assert.equal(it.closed, 1)
  assert.equal(it.classes.size, 0)
}))

test('a flick closes it from a little way down, and one thrown back up keeps it', () => withSheet((it) => {
  it.drag(it.head, [[180, 320], [180, 350], [180, 390]], { ms: 20 })
  it.run()
  assert.equal(it.closed, 1)
  it.panel.open = true
  it.drag(it.head, [[180, 320], [180, 600], [180, 560], [180, 520]], { ms: 30 })
  it.run()
  assert.equal(it.closed, 1)
  assert.ok(closes(200, 0, 500) && !closes(100, 0, 500) && !closes(200, -1, 500) && closes(30, 0.6, 500) && !closes(20, 2, 500))
}))

test('what is in it scrolls as ever: only from its top, only downwards, and never from a slider', () => withSheet((it) => {
  const free = (/** @type {{ prevented: boolean }[]} */ moves) => moves.every((m) => !m.prevented) && it.panel.style.translate === ''
  it.content.scrollTop = 120
  assert.ok(free(it.drag(it.inside, [[180, 500], [180, 560], [180, 700]])), 'scrolled down: the finger scrolls back up')
  it.content.scrollTop = 0
  assert.ok(free(it.drag(it.inside, [[180, 500], [180, 460], [180, 600]])), 'it began upwards: it is a scroll')
  assert.ok(free(it.drag(it.slider, [[100, 500], [130, 540], [180, 700]])))
  assert.ok(free(it.drag(it.head, [[100, 320], [160, 330], [200, 420]])), 'sideways is not a pull')
  assert.equal(it.closed, 0)
  const moves = it.drag(it.inside, [[180, 400], [180, 404], [180, 520], [180, 620]], { ms: 200 })
  assert.ok(moves[0].prevented, 'held from the first, before the browser scrolls')
  it.run()
  assert.equal(it.closed, 1)
}))

test('a sheet with no bar is not pulled, and with less motion it closes or stays at once', () => {
  withSheet((it) => {
    const moves = it.drag(it.head, [[180, 320], [180, 700]])
    it.run()
    assert.ok(it.closed === 0 && !moves[0].prevented && it.panel.style.translate === '')
  }, { shows: false })
  withSheet((it) => {
    it.drag(it.head, [[180, 320], [180, 380]], { ms: 300 })
    assert.equal(it.classes.size, 0)
    it.drag(it.head, [[180, 320], [180, 600]], { ms: 300 })
    assert.equal(it.closed, 1, 'no time on its way')
  }, { still: true })
})

test('the mouse pulls it from the head, and the click it ends with is not given to what is under it', () => withSheet((it) => {
  const mouse = (/** @type {string} */ type, /** @type {number} */ y, /** @type {number} */ time, /** @type {object} */ target = it.head) =>
    it.send(type, { pointerType: 'mouse', pointerId: 1, button: 0, buttons: 1, clientX: 180, clientY: y, timeStamp: time, target })
  mouse('pointerdown', 320, 0)
  mouse('pointermove', 360, 200)
  mouse('pointerup', 360, 600)
  assert.ok(mouse('click', 360, 601).stopped)
  it.run()
  assert.equal(it.closed, 0)
  mouse('pointerdown', 400, 700, it.inside)
  mouse('pointermove', 600, 900, it.inside)
  assert.equal(it.panel.style.translate, '', 'the mouse does not drag what is in it')
  mouse('pointerdown', 320, 1000)
  mouse('pointermove', 600, 1100)
  mouse('pointerup', 600, 1101)
  it.run()
  assert.equal(it.closed, 1)
}))
