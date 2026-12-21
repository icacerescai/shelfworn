import assert from 'node:assert/strict'
import { test } from 'node:test'
import { SECTIONS, nextSection, controllerLabels } from '../src/menu.js'
import { WORDS } from '../src/words.js'
import { KEYS } from '../src/video.js'

test('sections stay in order and wrap both ways', () => {
  assert.deepEqual(SECTIONS, ['music', 'appearance', 'video', 'help'])
  assert.equal(nextSection(0, -1), 3)
  assert.equal(nextSection(3, 1), 0)
})

test('controller vendors select the right button labels', () => {
  assert.deepEqual(controllerLabels('Wireless Controller (Vendor: 054c Product: 0ce6)'), { left: 'L1', right: 'R1', accept: '✕', back: '○', extra: '□ △', menu: 'Options' })
  assert.deepEqual(controllerLabels('Xbox (Vendor: 045e)'), { left: 'LB', right: 'RB', accept: 'A', back: 'B', extra: 'X Y', menu: 'Menu' })
  assert.deepEqual(controllerLabels('unknown'), { left: 'L', right: 'R', accept: '1', back: '2', extra: '3 4', menu: 'Menu' })
})

test('each section and video hint has words in both languages', () => {
  for (const words of Object.values(WORDS)) {
    for (const key of SECTIONS.map((name) => `section_${name}`).concat(KEYS.map((name) => `video_${name}_hint`))) {
      assert.ok(/** @type {Record<string, string>} */ (words)[key]?.trim(), key)
    }
  }
})
