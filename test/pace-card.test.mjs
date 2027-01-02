import assert from 'node:assert/strict'
import test from 'node:test'
import { discs, fakePage } from './fixtures/fake-page.mjs'

test('one pace loop runs only on rest without 400 ms polling, and /api/card is not asked while hidden, still, or steady-spinning', async () => {
  const env = fakePage({ search: '?full' })
  let cardRequests = 0
  env.serve(discs(1), {}, (url) => {
    if (url !== '/api/card') return {}
    cardRequests++
    return { free: 4000 }
  })

  /** @type {{ cases: number, fade: number, full: boolean }[]} */
  const draws = []
  Object.assign(env.stage, {
    card: 'NVIDIA GeForce RTX 4070', modest: false,
    draw(/** @type {any[]} */ cases, /** @type {any} */ view, /** @type {any} */ turned) {
      draws.push({ cases: cases.length, fade: view.fade, full: turned === undefined })
      for (const c of cases) c.seen = true
    }
  })

  let timers400 = 0
  let intervalTicks15s = 0
  env.ran = ({ delay, repeat }) => {
    if (delay === 400) timers400++
    if (delay === 15000 && repeat) intervalTicks15s++
  }
  const resetCounts = () => { timers400 = 0; intervalTicks15s = 0; env.rafsRun = 0 }
  /** Pending timers with delay in [500, 15000] ms (room-check timers), but for the look at the picture 2 s after a return. */
  const activeRoomTimers = () => [...env.timers.values()].filter((t) => t.delay >= 500 && t.delay <= 15000 && t.delay !== 2000).length

  const cds = await env.start()
  await env.advance(3000)

  // 1. Start playing (visible spinning disc, calm > 2) and trigger 3 resizes spaced 500 ms apart.
  env.emit({ playing: true, albumId: 'a1', trackId: 't1' })
  await env.advance(2000)
  resetCounts()
  cardRequests = 0
  for (let i = 0; i < 3; i++) {
    env.win.dispatchEvent(new Event('resize'))
    await env.advance(500)
  }
  // Reset cardRequests after the 3 explicit resizes to measure 60 s of steady spinning (calm > 2).
  cardRequests = 0
  resetCounts()
  await env.advance(60000)
  const steadyPaceTimers400 = timers400
  const steadyCardRequests = cardRequests

  // 2. Pause playback so the shelf rests: only ONE 13-rAF pace probe must run after the 3 resizes (not 39).
  let drawsDuringRest = 0
  const origDraw = cds.stage.draw
  cds.stage.draw = (/** @type {any[]} */ ...args) => { drawsDuringRest++; return origDraw(...args) }
  resetCounts()
  env.emit({ playing: false, albumId: 'a1', trackId: 't1' })
  await env.advance(10000) // disc winds down, rests, and runs single pace probe
  const paceRafsOnly = env.rafsRun - drawsDuringRest
  cds.stage.draw = origDraw
  assert.equal(paceRafsOnly, 13, `only one 13-rAF pace probe must run on rest after 3 resizes (got ${paceRafsOnly})`)

  // Now visible & completely still for 60 s: zero /api/card requests and zero 15 s interval wakeups.
  cardRequests = 0
  resetCounts()
  await env.advance(60000)
  const stillCardRequests = cardRequests
  const stillIntervalTicks = intervalTicks15s
  const stillPaceTimers400 = timers400

  // 3. Hidden for 60 s (even with a resize event while hidden): zero /api/card requests and zero timers.
  env.setHidden(true)
  cardRequests = 0
  resetCounts()
  env.win.dispatchEvent(new Event('resize'))
  await env.advance(60000)
  const hiddenCardRequests = cardRequests
  const hiddenIntervalTicks = intervalTicks15s
  const hiddenPaceTimers400 = timers400

  assert.deepEqual(
    {
      steadyPaceTimers400,
      steadyCardRequests,
      stillCardRequests,
      stillIntervalTicks,
      stillPaceTimers400,
      hiddenCardRequests,
      hiddenIntervalTicks,
      hiddenPaceTimers400
    },
    {
      steadyPaceTimers400: 0,
      steadyCardRequests: 0,
      stillCardRequests: 0,
      stillIntervalTicks: 0,
      stillPaceTimers400: 0,
      hiddenCardRequests: 0,
      hiddenIntervalTicks: 0,
      hiddenPaceTimers400: 0
    }
  )

  // 4. Visible active movement for 20 s still asks /api/card once at the 15 s mark.
  env.setHidden(false)
  await env.advance(500)
  cardRequests = 0
  for (let s = 0; s < 20; s++) {
    cds.state.goal += 0.5
    cds.wake()
    await env.advance(1000)
  }
  assert.ok(cardRequests >= 1, `active visible movement over 20 s must still check /api/card (${cardRequests})`)

  // 5. Hide and return in quick succession, five times (with a pending pace probe from resize):
  //    must keep one frame loop, at most one pace probe, at most one room timer, and a non-black full first picture on return.
  env.win.dispatchEvent(new Event('resize'))
  await env.advance(250) // triggers askPace() and fit()
  cds.state.scroll = cds.state.goal + 0.25
  cds.wake()
  let maxRoomTimers = 0
  const gaps = [5, 8, 20, 4, 12]
  for (const gap of gaps) {
    env.setHidden(true)
    assert.equal(env.pendingRafs, 0, 'hiding must cancel queued frame/pace rAFs')
    assert.equal(activeRoomTimers(), 0, 'hiding must clear room timer')
    await env.advance(gap)
    draws.length = 0
    resetCounts()
    env.setHidden(false)
    assert.equal(env.pendingRafs, 1, 'returning must queue exactly one frame loop')
    maxRoomTimers = Math.max(maxRoomTimers, activeRoomTimers())
    assert.ok(activeRoomTimers() <= 1, `at most one room timer on return (got ${activeRoomTimers()})`)
    if (gap !== gaps.at(-1)) await env.advance(gap)
  }
  // First frame right after the 5th return must draw a full non-black scene.
  await env.advance(20)
  assert.equal(draws.length, 1, 'exactly one frame loop runs on the first vsync after 5th return')
  assert.equal(draws[0].full, true, 'first picture on return must be a full-scene draw')
  assert.ok(draws[0].cases >= 1 && draws[0].fade > 0, `first picture on return must not be black (${JSON.stringify(draws[0])})`)
  // Let shelf settle and finish the single pace probe.
  await env.advance(3000)
  const paceRafsAfterCycles = env.rafsRun - draws.length
  assert.ok(paceRafsAfterCycles <= 13, `at most one 13-rAF pace probe after 5 rapid hide/returns (got ${paceRafsAfterCycles})`)
  assert.equal(env.pendingRafs, 0, 'all rAFs must rest once settled after 5 rapid hide/returns')
  assert.equal(activeRoomTimers(), 0, 'room timer must clear once settled after 5 rapid hide/returns')
  assert.ok(maxRoomTimers <= 1, `never more than one room timer across 5 rapid hide/returns (max ${maxRoomTimers})`)
})
