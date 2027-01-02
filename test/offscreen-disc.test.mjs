import assert from 'node:assert/strict'
import test from 'node:test'
import { discs, fakePage } from './fixtures/fake-page.mjs'

test('an off-screen playing disc does not keep drawing, while an on-screen playing disc keeps spinning', async (t) => {
  const env = fakePage()
  env.serve(discs(30), {}, (url) => (url.startsWith('/api/tracks/') ? [{ id: 't1', title: 'Track 1', seconds: 200 }] : { free: 4000 }))
  // The case that comes out wants its booklet painted too.
  const line = { x: 0, y: 0, width: 1, height: 1 }
  env.painted = {
    ink: { data: new Uint8ClampedArray(4), width: 1, height: 1 }, lengths: [],
    inks: { paper: [20, 20, 20], ink: [180, 180, 180], on: [220, 220, 220], soft: [140, 140, 140] },
    layout: { rows: [], heads: [], title: line, artist: { ...line, y: 1 }, size: 0.5, first: 0.7, more: 0.6, high: 12.1 },
    folds: { n: 1, tall: 12.1, pad: 0, width: 1, height: 1 }
  }

  let stageDraws = 0
  let forceSeen = false
  let forceUnseen = false
  let pick = -1

  // Simulated Reel audio engine (runs independently of rAF, like src/players/reel.js AudioWorklet).
  const reel = {
    session: 1,
    held: false,
    gliding: false,
    rate: 1,
    at: 10,
    grabs: 0,
    releases: 0,
    timer: /** @type {number} */ (0),
    startAudioClock() {
      if (this.timer) return
      this.timer = env.win.setInterval(() => {
        if (this.held) {
          this.rate = 0
        } else if (this.gliding) {
          this.rate += (1 - this.rate) * 0.25
          this.at += 0.02 * this.rate
          if (Math.abs(1 - this.rate) < 0.005) {
            this.rate = 1
            this.gliding = false
          }
        } else {
          this.at += 0.02
        }
      }, 20)
    },
    grab() {
      if (this.held) return false
      this.held = true
      this.gliding = false
      this.rate = 0
      this.grabs++
      return true
    },
    turn(/** @type {number} */ deltaSeconds) {
      if (this.held) this.at += deltaSeconds
    },
    release(/** @type {boolean} */ still = false) {
      if (!this.held) return
      this.held = false
      this.gliding = true
      this.rate = still ? 0 : 0.25
      this.releases++
    },
    position() {
      return { at: this.at, of: 200, rate: this.rate, scratching: this.held || this.gliding, tapeAt: this.at, session: this.session }
    }
  }

  Object.assign(env.player, { position: () => reel.position(), grab: () => reel.grab(), turn: (/** @type {number} */ d) => reel.turn(d), release: (/** @type {boolean} */ s) => reel.release(s) })
  env.glass.isClear = () => true
  Object.assign(env.stage, {
    pick: () => pick,
    onList: () => null,
    extent: () => ({ left: 100, right: 1180, top: 80, bottom: 640 }),
    roundDisc: () => ({ turn: 0.25, radius: 0.6 }),
    printsLast: () => false,
    draw(/** @type {any[]} */ cases) {
      stageDraws++
      const scroll = env.win.cds?.state.scroll ?? 0
      const slots = env.win.cds?.slots() ?? []
      for (let i = 0; i < cases.length; i++) {
        // Simulates a viewport seeing only the 5 cases around the scroll focus (or all if viewport widened, or none if panned off).
        const slot = slots[i]
        cases[i].seen = !forceUnseen && (forceSeen || (typeof slot === 'number' && Math.abs(slot - scroll) <= 2.5))
      }
    }
  })

  const cds = await env.start()
  await env.advance(3000)

  // 1. Play album 0 while it is in sight: it must keep spinning and drawing steadily.
  const firstId = cds.rows.album(0).id
  env.emit({ playing: true, albumId: firstId, trackId: 't1' })
  await env.advance(2000)
  stageDraws = 0
  const spinBefore = cds.discOf(firstId).spin
  await env.advance(1000)
  const onScreenDraws = stageDraws
  assert.ok(onScreenDraws >= 50, `visible playing disc must keep spinning (${onScreenDraws} draws/s)`)
  assert.notEqual(cds.discOf(firstId).spin, spinBefore, 'visible playing disc angle must advance')

  // 2. Scroll 15 cases away (completely out of reach), let scroll settle, then measure 10 s.
  cds.state.goal = 15
  cds.wake()
  await env.advance(3000)
  stageDraws = 0
  await env.advance(10000)
  const offScreenDraws = stageDraws
  assert.equal(offScreenDraws, 0, 'off-screen playing disc must do zero stage.draw calls over 10 s')

  // 3. Scroll near enough to be in reach (slot 4) yet still off-screen (> 2.5 away): still zero draws.
  cds.state.goal = 4
  cds.wake()
  await env.advance(3000)
  stageDraws = 0
  await env.advance(5000)
  assert.equal(stageDraws, 0, 'in-reach but off-screen playing disc must also do zero stage.draw calls')

  // 4. Even if the playing disc re-enters sight without scrolling (e.g. window widened), it resumes spinning.
  forceSeen = true
  cds.wake()
  await env.advance(500)
  const resumedSpinBefore = cds.discOf(firstId).spin
  stageDraws = 0
  await env.advance(1000)
  assert.ok(stageDraws >= 50, `disc back in sight must resume spinning (${stageDraws} draws/s)`)
  assert.notEqual(cds.discOf(firstId).spin, resumedSpinBefore, 'disc back in sight must advance spin')

  // 5. Scratched disc leaving view in the middle of a hold: must release hold, let music return to normal speed, and rest.
  forceSeen = false
  cds.state.goal = 0
  cds.state.scroll = 0
  reel.startAudioClock()
  cds.choose(0)
  await env.advance(1500)
  cds.toggleLid()
  await env.advance(1500)
  const downHold = Object.assign(new Event('pointerdown'), { isPrimary: true, button: 0, ctrlKey: false, pointerId: 1, pointerType: 'mouse', clientX: 640, clientY: 360 })
  env.stageEl.dispatchEvent(downHold)
  await env.advance(100)
  assert.equal(reel.held, true, 'pointerdown on open playing disc must grab it')
  assert.equal(reel.position().rate, 0, 'held disc must hold music at rate 0')
  // Move open disc out of sight mid-hold (e.g., panned/zoomed off-screen).
  forceUnseen = true
  await env.advance(1500)
  assert.equal(reel.held, false, 'leaving view mid-hold must release the scratch hold')
  assert.equal(reel.position().scratching, false, 'scratch must end after leaving view mid-hold')
  assert.equal(reel.position().rate, 1, 'music must return to normal speed after leaving view mid-hold')
  stageDraws = 0
  await env.advance(2000)
  assert.equal(stageDraws, 0, 'page must rest once out-of-sight scratch has released')

  // 6. Scratched disc leaving view in the middle of a glide (both panned off-screen and via leave()): glide finishes to normal speed and page rests.
  forceUnseen = false
  cds.wake()
  await env.advance(500)
  const downGlide = Object.assign(new Event('pointerdown'), { isPrimary: true, button: 0, ctrlKey: false, pointerId: 2, pointerType: 'mouse', clientX: 640, clientY: 360 })
  env.stageEl.dispatchEvent(downGlide)
  await env.advance(40)
  env.stageEl.dispatchEvent(Object.assign(new Event('pointermove'), { isPrimary: true, button: 0, buttons: 1, ctrlKey: false, pointerId: 2, pointerType: 'mouse', clientX: 680, clientY: 360 }))
  await env.advance(40)
  const upGlide = Object.assign(new Event('pointerup'), { isPrimary: true, button: 0, ctrlKey: false, pointerId: 2, pointerType: 'mouse', clientX: 680, clientY: 360 })
  env.stageEl.dispatchEvent(upGlide)
  await env.advance(40)
  assert.equal(reel.held, false)
  assert.equal(reel.position().scratching, true, 'disc must be mid-glide right after pointerup')
  // First test panning out of sight mid-glide:
  forceUnseen = true
  await env.advance(1500)
  assert.equal(reel.position().scratching, false, 'glide must finish to end of scratch when panned out of sight')
  assert.equal(reel.position().rate, 1, 'music must return to normal speed when panned out of sight mid-glide')
  stageDraws = 0
  await env.advance(1000)
  assert.equal(stageDraws, 0, 'page must rest once off-screen after glide')
  // Then test leaving close-up mid-glide (keyboard/wheel/gamepad/touch):
  forceUnseen = false
  cds.wake()
  await env.advance(500)
  env.stageEl.dispatchEvent(Object.assign(new Event('pointerdown'), { isPrimary: true, button: 0, ctrlKey: false, pointerId: 3, pointerType: 'mouse', clientX: 640, clientY: 360 }))
  await env.advance(40)
  env.stageEl.dispatchEvent(Object.assign(new Event('pointermove'), { isPrimary: true, button: 0, buttons: 1, ctrlKey: false, pointerId: 3, pointerType: 'mouse', clientX: 680, clientY: 360 }))
  await env.advance(40)
  env.stageEl.dispatchEvent(Object.assign(new Event('pointerup'), { isPrimary: true, button: 0, ctrlKey: false, pointerId: 3, pointerType: 'mouse', clientX: 680, clientY: 360 }))
  await env.advance(40)
  assert.equal(reel.position().scratching, true)
  cds.leave()
  await env.advance(1500)
  cds.state.goal = 15
  cds.wake()
  await env.advance(3000)
  assert.equal(reel.position().scratching, false, 'glide must finish to end of scratch after leaving close-up')
  assert.equal(reel.position().rate, 1, 'music must return to normal speed after leaving close-up mid-glide')
  stageDraws = 0
  await env.advance(2000)
  assert.equal(stageDraws, 0, 'page must rest once off-screen after leaving close-up')

  // 7. Paused disc still slowing down when it leaves the view must be at rest and at the right angle when it comes back.
  cds.state.goal = 0
  cds.wake()
  await env.advance(3000)
  // Pause while visible and spinning, then scroll away while still slowing down (whirl > 0, out > 0).
  env.emit({ playing: false, albumId: firstId, trackId: 't1' })
  await env.advance(150)
  assert.ok(cds.discOf(firstId).whirl > 0 && cds.discOf(firstId).out > 0, 'paused disc is still slowing down before leaving view')
  cds.state.goal = 15
  cds.wake()
  await env.advance(3000)
  const angleWhileAway = cds.discOf(firstId).spin
  assert.equal(cds.discOf(firstId).whirl, 0, 'paused disc off-screen must settle whirl to 0')
  assert.equal(cds.discOf(firstId).out, 0, 'paused disc off-screen must settle out to 0')
  // Scroll back to the paused disc: must already be at rest at its paused angle, with zero further draws after settling.
  cds.state.goal = 0
  cds.wake()
  await env.advance(3000)
  assert.equal(cds.discOf(firstId).whirl, 0, 'returning paused disc must be at rest (whirl 0)')
  assert.equal(cds.discOf(firstId).out, 0, 'returning paused disc must be at rest (out 0)')
  assert.equal(cds.discOf(firstId).spin, angleWhileAway, 'returning paused disc must keep its paused angle')
  stageDraws = 0
  await env.advance(2000)
  assert.equal(stageDraws, 0, 'returning to paused disc must stay at rest')

  // And when another disc plays while a slowing disc leaves view, returning to the old disc finds it at rest and straight (angle 0).
  env.emit({ playing: true, albumId: firstId, trackId: 't1' })
  await env.advance(1500)
  const otherId = cds.rows.album(15).id
  env.emit({ playing: true, albumId: otherId, trackId: 't2' })
  await env.advance(150) // firstId is now homing back to straight
  cds.state.goal = 15
  cds.wake()
  await env.advance(3000)
  assert.equal(cds.discOf(firstId).whirl, 0)
  assert.equal(cds.discOf(firstId).out, 0)
  assert.equal(cds.discOf(firstId).spin, 0, 'stopped disc that left view while homing must be straight (angle 0) on return')

  for (const pointerType of ['touch', 'mouse']) {
    await t.test(`a shelf stopped by ${pointerType} leaves the case that comes out by itself answering taps`, async () => {
      const tap = async () => {
        for (const what of ['pointerdown', 'pointerup']) {
          env.stageEl.dispatchEvent(Object.assign(new Event(what), { isPrimary: true, button: 0, ctrlKey: false, pointerId: 9, pointerType, clientX: 640, clientY: 360 }))
          await env.advance(50)
        }
      }
      env.emit({ playing: false, albumId: firstId, trackId: 't1' })
      cds.state.goal = 15
      await env.advance(3000)
      cds.state.goal = 0
      cds.wake()
      await env.advance(150)
      assert.ok(Math.abs(cds.state.speed) > 2, 'the shelf is going by')
      await tap()
      await env.advance(2000)
      assert.equal(cds.state.chosen, null, 'the touch that stops the shelf takes nothing out')

      cds.choose(Math.round(cds.state.goal)) // as Random and the keys do, with no hand on the shelf
      await env.advance(1500)
      pick = 0
      await tap()
      assert.equal(cds.state.chosen.opening, true, 'a tap opens the case')
      await env.advance(1500)
      await tap()
      assert.equal(cds.state.chosen.opening, false, 'and another shuts it')
      pick = -1
      cds.leave()
      await env.advance(3000)
    })
  }
})
