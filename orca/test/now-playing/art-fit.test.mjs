import assert from 'node:assert/strict'
import test from 'node:test'
import { computeContainRect, sleeveLines } from '../../panel/src/now-playing/art-fit.js'

test('computeContainRect preserves 100% of square, wide 16:9, 4:3, and tall 2:3 images with zero cropping', () => {
  const cases = [
    { name: 'square 1:1', w: 512, h: 512, box: 1024 },
    { name: 'landscape 16:9', w: 1280, h: 720, box: 1024 },
    { name: 'landscape 4:3', w: 800, h: 600, box: 1024 },
    { name: 'portrait 2:3', w: 400, h: 600, box: 1024 },
    { name: 'panoramic 21:9', w: 1050, h: 450, box: 512 },
    { name: 'small non-square', w: 120, h: 90, box: 512 }
  ]

  for (const c of cases) {
    const r = computeContainRect(c.w, c.h, c.box)
    assert.ok(r.x >= 0, `${c.name}: x >= 0`)
    assert.ok(r.y >= 0, `${c.name}: y >= 0`)
    assert.ok(r.x + r.width <= c.box, `${c.name}: right <= box`)
    assert.ok(r.y + r.height <= c.box, `${c.name}: bottom <= box`)
    assert.ok(r.width === c.box || r.height === c.box, `${c.name}: touches limiting axis`)

    const srcRatio = c.w / c.h
    const dstRatio = r.width / r.height
    assert.ok(Math.abs(srcRatio - dstRatio) / srcRatio < 0.01, `${c.name}: aspect ratio preserved (${srcRatio} vs ${dstRatio})`)

    // Centered padding within 1px rounding
    const padLeft = r.x
    const padRight = c.box - (r.x + r.width)
    const padTop = r.y
    const padBottom = c.box - (r.y + r.height)
    assert.ok(Math.abs(padLeft - padRight) <= 1, `${c.name}: horizontally centered`)
    assert.ok(Math.abs(padTop - padBottom) <= 1, `${c.name}: vertically centered`)
  }
})

test('computeContainRect handles degenerate zero/negative sizes safely', () => {
  assert.deepEqual(computeContainRect(0, 100, 512), { x: 0, y: 0, width: 0, height: 0, scale: 0 })
  assert.deepEqual(computeContainRect(100, -5, 512), { x: 0, y: 0, width: 0, height: 0, scale: 0 })
})

test('typographic sleeves fit bounded lines and keep emoji clusters intact', () => {
  const segmenter = new Intl.Segmenter()
  /** @param {string} text */
  const measure = text => Array.from(segmenter.segment(text)).length
  assert.deepEqual(sleeveLines('Night Station', measure, 8, 3), ['Night', 'Station'])
  assert.deepEqual(sleeveLines('Track Without Cover', measure, 10, 3), ['Track', 'Without', 'Cover'])
  assert.deepEqual(sleeveLines('👩‍🚀👩‍🚀👩‍🚀👩‍🚀', measure, 3, 1), ['👩‍🚀👩‍🚀…'])
  const lines = sleeveLines('LongUnbrokenTitleWithNoSpaces', measure, 6, 2)
  assert.equal(lines.length, 2)
  assert.ok(lines.every(line => measure(line) <= 6))
  assert.ok(lines.at(-1)?.endsWith('…'))
  assert.deepEqual(sleeveLines('', measure, 8, 2), [])
})
