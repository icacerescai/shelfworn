import assert from 'node:assert/strict'
import { test } from 'node:test'
import { LOUD, makePaper } from '../src/reader/paper.js'

const RATE = 48000
const paper = makePaper(RATE)
const loud = (/** @type {Float32Array} */ d, from = 0, to = d.length) => Math.sqrt(d.slice(from, to).reduce((sum, v) => sum + v * v, 0) / (to - from))
/** How high a sound is: the middle of what it has, by how often it crosses zero. @param {Float32Array} d */
function height(d) {
  let times = 0
  for (let i = 1; i < d.length; i++) if (d[i - 1] < 0 !== d[i] < 0) times++
  return (times / d.length) * RATE / 2
}
const all = [...paper.turns, ...paper.flicks, paper.rustle, paper.open, paper.close]

test('every sound is a sound: it has no broken numbers, does not saturate and has nothing below hearing', () => {
  for (const d of all) {
    assert.ok(d.every(Number.isFinite))
    assert.ok(d.reduce((most, v) => Math.max(most, Math.abs(v)), 0) < 0.95)
    assert.ok(Math.abs(d.reduce((sum, v) => sum + v, 0) / d.length) < 0.004)
    assert.ok(loud(d) > 0.01)
  }
})

test('they begin and end in silence, so that none clicks', () => {
  for (const d of [...paper.turns, ...paper.flicks, paper.open, paper.close]) {
    assert.ok(Math.abs(d[0]) < 0.02, `it begins at ${d[0]}`)
    assert.ok(loud(d, d.length - 48) < 0.012, `it ends at ${loud(d, d.length - 48)}`)
  }
})

test('the one that goes on for ever has no seam', () => {
  const d = paper.rustle
  const step = Math.abs(d[0] - d[d.length - 1])
  const usual = d.reduce((sum, v, i) => sum + (i ? Math.abs(v - d[i - 1]) : 0), 0) / d.length
  assert.ok(step < usual * 8)
})

test('paper is high and dry, and a cover is lower than a page', () => {
  for (const d of paper.turns) assert.ok(height(d) > 1200 && height(d) < 7000, `${height(d)}`)
  for (const d of paper.flicks) assert.ok(height(d) > 1200 && height(d) < 7000, `${height(d)}`)
  assert.ok(height(paper.close) < height(paper.turns[0]))
})

test('no two pages sound the same', () => {
  assert.equal(new Set(paper.flicks.map((d) => d.join())).size, paper.flicks.length)
  assert.equal(new Set(paper.turns.map((d) => d.join())).size, paper.turns.length)
})

test('it is quieter than music, which is at about -14 dB', () => {
  // The loudest stretch of a turn, at the loudest it is played and the volume it comes with.
  const most = 0.2 * 0.58 * LOUD * 0.6 ** 2
  assert.ok(20 * Math.log10(most) < -30, `${20 * Math.log10(most)} dB`)
})
