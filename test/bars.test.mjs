import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createBars } from '../src/bars.js'

const FRAME = 1 / 60
/** Runs for some seconds, and says how high each bar was at each picture. @param {ReturnType<typeof createBars>} bars @param {number} seconds @param {(at: number) => number[] | null} heard */
const run = (bars, seconds, heard, still = false) => Array.from({ length: seconds * 60 }, (_, i) => (bars.step(FRAME, heard(i * FRAME), still), [...bars.high]))

test('each bar goes with its own notes: a drum moves the first, and a cymbal the last', () => {
  const bars = createBars()
  const drum = run(bars, 4, (at) => [at % 0.5 < 0.1 ? -12 : -50, -60, -70]).slice(120)
  const of = (/** @type {number[][]} */ seen, /** @type {number} */ i) => seen.map((h) => h[i])
  const swing = (/** @type {number[]} */ l) => Math.max(...l) - Math.min(...l)
  assert.ok(swing(of(drum, 0)) > 0.6 && swing(of(drum, 1)) < 0.1 && swing(of(drum, 2)) < 0.1)
  // It is up while the drum sounds, and not at any other time.
  const [on, off] = [of(drum, 0).filter((_, i) => (i * FRAME) % 0.5 > 0.06 && (i * FRAME) % 0.5 < 0.1), of(drum, 0).filter((_, i) => (i * FRAME) % 0.5 > 0.4)]
  assert.ok(Math.min(...on) > Math.max(...off) + 0.4)
  const cymbal = run(bars, 4, (at) => [-60, -60, at % 0.5 < 0.1 ? -30 : -70]).slice(180)
  assert.ok(swing(of(cymbal, 2)) > 0.6 && swing(of(cymbal, 0)) < 0.35)
})

test('a quiet song moves them as a loud one, and silence lays them down', () => {
  const swings = [-10, -34].map((loud) => { const seen = run(createBars(), 12, (at) => (at % 1 < 0.3 ? [loud, loud - 7, loud - 16] : [-80, -80, -80])).slice(600).map((h) => h[0]); return Math.max(...seen) - Math.min(...seen) })
  assert.ok(Math.abs(swings[0] - swings[1]) < 0.1 && swings[0] > 0.6, String(swings))
  const bars = createBars()
  run(bars, 12, () => [-120, -120, -120])
  assert.ok(bars.high.every((h) => h < 0.05))
})

test('where nobody hears they move calmly by themselves, each its own way, and with less motion they stand', () => {
  const bars = createBars()
  const seen = run(bars, 6, () => null).slice(60)
  for (const i of [0, 1, 2]) {
    const l = seen.map((h) => h[i])
    assert.ok(Math.max(...l) - Math.min(...l) > 0.4)
    assert.ok(l.every((h, n) => !n || Math.abs(h - l[n - 1]) < 0.03), 'calmly')
  }
  assert.ok(seen.some(([a, b]) => Math.abs(a - b) > 0.3))
  const still = run(bars, 1, (at) => [-10 * at, -20, -30], true)
  assert.ok(still.every((h) => h.join() === still[0].join()) && new Set(still[0]).size === 3)
})
