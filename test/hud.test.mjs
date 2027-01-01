import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createHud, FIRST, LEAVES, placeOf, TOUCH_STAY } from '../src/hud.js'

/** A clock by hand. */
function made() {
  let t = 0
  /** @type {{ at: number, act: () => void } | null} */
  let next = null
  const is = { held: false, told: /** @type {boolean[]} */ ([]) }
  const hud = createHud({
    changed: (shown) => void is.told.push(shown), held: () => is.held, now: () => t,
    later: (act, ms) => (next = { at: t + ms, act }), forget: (timer) => void (next === timer && (next = null))
  })
  const pass = (/** @type {number} */ ms) => {
    const end = t + ms
    while (next && next.at <= end) {
      const { at, act } = next
      ;[t, next] = [Math.max(t, at), null]
      act()
    }
    t = end
  }
  return { hud, is, pass }
}

test('the mouse brings them, and some seconds of rest take them away', () => {
  const { hud, is, pass } = made()
  hud.moved(100, 100)
  assert.equal(hud.shown(), false)
  hud.moved(112, 100)
  assert.equal(hud.shown(), true)
  for (let x = 120; x < 400; x += 20) {
    pass(500)
    hud.moved(x, 100)
  }
  assert.deepEqual(is.told, [true])
  pass(2500)
  assert.equal(hud.shown(), true)
  pass(200)
  assert.deepEqual(is.told, [true, false])
})

test('a shake of the table does not', () => {
  const { hud, pass } = made()
  for (let i = 0; i < 400; i++) {
    hud.moved(100 + (i % 3) * 2, 100 - (i % 2) * 3)
    pass(60)
  }
  // Nor a pointer that drifts a pixel now and then.
  for (let i = 0; i < 60; i++) {
    hud.moved(100 + i, 100)
    pass(900)
  }
  assert.equal(hud.shown(), false)
})

test('one jump of the mouse is enough, also after they left', () => {
  const { hud, pass } = made()
  hud.moved(100, 100)
  pass(5000)
  hud.moved(500, 100)
  assert.equal(hud.shown(), true)
  pass(5000)
  assert.equal(hud.shown(), false)
  hud.moved(502, 101)
  assert.equal(hud.shown(), false)
  pass(5000)
  hud.moved(700, 400)
  assert.equal(hud.shown(), true)
})

test('out of the window they go at once', () => {
  const { hud } = made()
  hud.come()
  hud.left()
  assert.equal(hud.shown(), false)
})

test('a finger on nothing shows them and hides them, and left alone they go', () => {
  const { hud, pass } = made()
  hud.tapped()
  assert.equal(hud.shown(), true)
  hud.tapped()
  assert.equal(hud.shown(), false)
  hud.tapped()
  pass(3000)
  assert.equal(hud.shown(), false)
  hud.tapped(TOUCH_STAY)
  pass(3000)
  assert.equal(hud.shown(), true)
  pass(2000)
  assert.equal(hud.shown(), false)
})

test('they do not leave while they are held, and stay as long as ever afterwards', () => {
  const { hud, is, pass } = made()
  hud.come()
  is.held = true
  pass(60000)
  assert.equal(hud.shown(), true)
  hud.left()
  hud.tapped()
  assert.equal(hud.shown(), true)
  is.held = false
  pass(1000)
  assert.equal(hud.shown(), true)
  pass(5000)
  assert.equal(hud.shown(), false)
})

test('the first time they stay longer, and moving the mouse does not shorten it', () => {
  const { hud, pass } = made()
  hud.come(FIRST)
  hud.moved(0, 0)
  hud.moved(50, 0)
  pass(FIRST - 100)
  assert.equal(hud.shown(), true)
  pass(200)
  assert.equal(hud.shown(), false)
})

test('a held or hidden page schedules no repeating timers, and resumes on release or return', () => {
  let t = 0
  let timers = 0
  /** @type {{ at: number, act: () => void } | null} */
  let next = null
  const doc = Object.assign(new EventTarget(), { hidden: false })
  const is = { held: false }
  const hud = createHud({
    changed() {}, held: () => is.held, now: () => t, doc,
    later: (act, ms) => (timers++, next = { at: t + ms, act }),
    forget: (timer) => void (next === timer && (next = null))
  })
  const pass = (/** @type {number} */ ms) => {
    const end = t + ms
    while (next && next.at <= end) {
      const { at, act } = next
      ;[t, next] = [Math.max(t, at), null]
      act()
    }
    t = end
  }

  // Open dialog holds controls: only the initial timer runs, then zero wakeups for a minute.
  hud.come()
  is.held = true
  pass(60000)
  assert.equal(hud.shown(), true)
  assert.equal(timers, 1, 'no repeating 2.6 s hold timer while a dialog is open')
  is.held = false
  doc.dispatchEvent(new Event('close'))
  pass(2500)
  assert.equal(hud.shown(), true)
  pass(200)
  assert.equal(hud.shown(), false)

  // Hidden page cancels the pending timer and schedules none while hidden.
  timers = 0
  hud.come()
  assert.equal(timers, 1)
  doc.hidden = true
  doc.dispatchEvent(new Event('visibilitychange'))
  assert.equal(next, null)
  pass(60000)
  assert.equal(timers, 1, 'no timers scheduled while hidden')
  doc.hidden = false
  doc.dispatchEvent(new Event('visibilitychange'))
  pass(2700)
  assert.equal(hud.shown(), false)
})

test('they leave everywhere but with the case open, and every place has its line in the one table', () => {
  const nothing = { out: false, open: false, reads: false, lyrics: false }
  const at = (/** @type {Partial<typeof nothing>} */ is) => placeOf({ ...nothing, ...is })
  assert.deepEqual([at({}), at({ out: true }), at({ out: true, open: true }), at({ out: true, lyrics: true }), at({ out: true, reads: true })], ['explore', 'inspect', 'play', 'lyrics', 'read'])
  assert.deepEqual(LEAVES, { explore: true, inspect: true, play: false, read: true, lyrics: true })
})

test('where they stay neither the time nor a hand takes them away, and as it is left they have as long as ever', () => {
  const { hud, is, pass } = made()
  is.held = true // the case is open: src/main.js asks the table
  hud.come()
  pass(60000)
  hud.left()
  hud.tapped()
  pass(60000)
  assert.deepEqual(is.told, [true])
  is.held = false
  hud.come()
  pass(2500)
  assert.equal(hud.shown(), true)
  pass(5000)
  assert.equal(hud.shown(), false)
})
