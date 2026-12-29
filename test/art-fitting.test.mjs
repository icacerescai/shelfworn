import assert from 'node:assert/strict'
import { test } from 'node:test'
import * as art from '../src/art.js'

test('long text fits with bounded measurements and preserves a useful suffix', () => {
  assert.equal(typeof art.fitted, 'function')
  let calls = 0
  const title = '😀'.repeat(2048) + ' (live)'
  const result = art.fitted(title, (s) => { calls++; return [...s].length <= 30 })
  assert.ok([...result].length <= 30)
  assert.ok(result.endsWith('… (live)'))
  assert.ok(!result.includes('\ufffd'))
  assert.ok(calls < 30, `measurements: ${calls}`)
})

test('vivid ink remains distinct from pastel paper', () => {
  const pixels = new Uint8ClampedArray([...Array(90).fill([180, 165, 200, 255]).flat(), ...Array(10).fill([255, 85, 180, 255]).flat()])
  const { paper, ink } = art.spineColours(pixels)
  assert.ok(Math.abs(art.luma(paper) - art.luma(ink)) >= 0.3)
})

test('a book just printed has the colour of its cover on its spine, with letters that read, and a disc keeps its faded paper', () => {
  for (const most of [[216, 35, 42], [16, 20, 32], [247, 246, 242], [245, 184, 97], [128, 128, 128]]) {
    const pixels = new Uint8ClampedArray([...Array(90).fill([...most, 255]).flat(), ...Array(10).fill([255, 210, 31, 255]).flat()])
    const { paper, ink, second } = art.spineColours(pixels, true)
    assert.deepEqual(paper.map(Math.round), most)
    for (const c of [ink, second]) assert.ok(art.contrast(c, paper) >= 4.5, `${most}: ${c}`)
    assert.notDeepEqual(art.spineColours(pixels).paper.map(Math.round), most)
  }
})
