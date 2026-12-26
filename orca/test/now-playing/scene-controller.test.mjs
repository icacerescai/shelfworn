import assert from 'node:assert/strict'
import test from 'node:test'
import { computeCaseFraming, createSceneController, SPIN_WHIRL } from '../../panel/src/now-playing/scene-controller.js'

test('computeCaseFraming keeps entire jewel case inside frame at 240, 320, 400 CSS px (closed, mid-swing, open)', () => {
  const viewports = [
    { w: 240, h: 320 },
    { w: 240, h: 420 },
    { w: 320, h: 320 },
    { w: 320, h: 420 },
    { w: 400, h: 340 },
    { w: 400, h: 460 }
  ]
  const openValues = [0, 0.25, 0.5, 0.75, 1]

  for (const vp of viewports) {
    const aspect = vp.w / vp.h
    for (const open of openValues) {
      const f = computeCaseFraming({ aspect, open })
      assert.ok(f.ndcBounds.minX >= -0.9, `${vp.w}x${vp.h} open=${open}: minX ${f.ndcBounds.minX}`)
      assert.ok(f.ndcBounds.maxX <= 0.9, `${vp.w}x${vp.h} open=${open}: maxX ${f.ndcBounds.maxX}`)
      assert.ok(f.ndcBounds.minY >= -0.9, `${vp.w}x${vp.h} open=${open}: minY ${f.ndcBounds.minY}`)
      assert.ok(f.ndcBounds.maxY <= 0.9, `${vp.w}x${vp.h} open=${open}: maxY ${f.ndcBounds.maxY}`)
      assert.ok(f.position.z < -15, `${vp.w}x${vp.h} open=${open}: safe camera distance`)
    }
  }
})

test('case starts open and disc eases through play, pause and resume with an immediate reduced-motion stop', () => {
  const ctrl = createSceneController()
  assert.equal(ctrl.snapshot().open, 1)
  ctrl.setPlaybackStatus('playing')

  // Spin eases smoothly upward from 0 toward SPIN_WHIRL
  ctrl.step(0.05)
  const s1 = ctrl.snapshot()
  assert.ok(s1.whirl > 0 && s1.whirl < SPIN_WHIRL)
  assert.ok(s1.spin > 0)

  for (let i = 0; i < 60; i++) ctrl.step(0.05)
  const sPlaying = ctrl.snapshot()
  assert.ok(sPlaying.whirl > SPIN_WHIRL * 0.95)
  ctrl.setPlaybackStatus('paused')
  const stillMoving = ctrl.step(0.05)
  const sPaused = ctrl.snapshot()
  assert.equal(stillMoving, true)
  assert.ok(sPaused.whirl > 0 && sPaused.whirl < sPlaying.whirl)
  assert.notEqual(sPaused.spin, sPlaying.spin)
  for (let i = 0; i < 20; i++) ctrl.step(0.05)
  assert.equal(ctrl.snapshot().whirl, 0)
  assert.equal(ctrl.step(0.05), false)
  ctrl.setPlaybackStatus('playing')
  ctrl.step(0.05)
  assert.ok(ctrl.snapshot().whirl > 0 && ctrl.snapshot().whirl < SPIN_WHIRL)

  ctrl.setPlaybackStatus('paused')
  ctrl.toggleOpen()
  assert.equal(ctrl.snapshot().targetOpen, false)
  ctrl.step(0.05)
  assert.ok(ctrl.snapshot().open > 0 && ctrl.snapshot().open < 1)
  for (let i = 0; i < 120; i++) ctrl.step(0.03)
  assert.equal(ctrl.snapshot().open, 0)

  // Reduced motion disables continuous spin and snaps hinge immediately
  ctrl.setPlaybackStatus('playing')
  ctrl.step(0.05)
  assert.ok(ctrl.snapshot().whirl > 0)
  ctrl.setReducedMotion(true)
  assert.equal(ctrl.snapshot().whirl, 0)
  const movingReduced = ctrl.step(0.05)
  assert.equal(movingReduced, false)
  assert.equal(ctrl.snapshot().whirl, 0)

  ctrl.toggleOpen()
  assert.equal(ctrl.snapshot().open, 1)
  assert.equal(ctrl.snapshot().openSpeed, 0)
})
