import assert from 'node:assert/strict'
import { test } from 'node:test'
import { showFrontSpineLabel, showSideSpineLabel } from '../src/case-display.js'

test('classic cases show the label on one face, whichever faces the viewer, so it is never printed twice', () => {
  for (const sideFacing of [false, true]) {
    assert.equal(showFrontSpineLabel(true, sideFacing) !== showSideSpineLabel(true, sideFacing), true)
    // The translucent skin keeps both, as it always did.
    assert.equal(showFrontSpineLabel(false, sideFacing) && showSideSpineLabel(false, sideFacing), true)
  }
  assert.equal(showFrontSpineLabel(true, false), true)
  assert.equal(showSideSpineLabel(true, true), true)
})
