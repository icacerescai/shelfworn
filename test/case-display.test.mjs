import assert from 'node:assert/strict'
import { test } from 'node:test'
import { showFrontSpineLabel, showSideSpineLabel } from '../src/case-display.js'

// Where the eye is as the case sees it, in centimetres: as drawn with a case in the hand of an upright telephone.
const FACING = { x: -3.7, z: 33.2 }
const OPEN = { x: -8.9, z: 38.2 } // open, it is just past the side: 3 degrees
const TURNED = { x: -14.8, z: 29.9 }
const ON_ITS_SIDE = { x: -30.6, z: 13.4 }
const AWAY = { x: 13.4, z: 30.6 }

test('the side of a spine is lettered only for an eye that sees it, or it shows as a second lettering under the front', () => {
  for (const eye of [FACING, OPEN, AWAY]) assert.equal(showSideSpineLabel(false, eye), false, `${eye.x}`)
  for (const eye of [TURNED, ON_ITS_SIDE]) assert.equal(showSideSpineLabel(false, eye), true, `${eye.x}`)
})

test('a classic case shows the label on one face, the nearer to the viewer, so it is never printed twice', () => {
  for (const eye of [FACING, OPEN, TURNED, ON_ITS_SIDE, AWAY]) {
    const sideFacing = -eye.x > Math.abs(eye.z)
    assert.equal(showFrontSpineLabel(true, sideFacing) !== showSideSpineLabel(true, eye), true, `${eye.x}`)
    // The translucent skin keeps the front, whatever the side shows.
    assert.equal(showFrontSpineLabel(false, sideFacing), true)
  }
  assert.equal(showSideSpineLabel(true, ON_ITS_SIDE), true)
  assert.equal(showSideSpineLabel(true, TURNED), false)
})
