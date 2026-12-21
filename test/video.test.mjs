import assert from 'node:assert/strict'
import { test } from 'node:test'
import { isModest, LEVELS, LIGHT } from '../src/quality.js'
import { budget, cadence, change, choose, CHOICES, COST, every, FIRST, KEYS, ladder, NAMES, pick, PRESETS, presetOf, qualityMode, read, valuesOf, write } from '../src/video.js'

/** What a browser keeps: only text, by name. */
const storage = () => {
  const kept = new Map()
  return { get: (/** @type {string} */ k) => kept.get(k) ?? null, set: (/** @type {string} */ k, /** @type {string} */ v) => kept.set(k, v) }
}
const INTEL = 'ANGLE (Intel, Intel(R) UHD Graphics (0x00009A60) Direct3D11 vs_5_0 ps_5_0, D3D11)'
const RTX = 'ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 Laptop GPU (0x00002520) Direct3D11 vs_5_0 ps_5_0, D3D11)'

test('every preset is made of choices the menu has, and each is a different thing', () => {
  for (const name of NAMES) for (const key of KEYS) assert.ok(/** @type {any[]} */ (CHOICES[key]).includes(PRESETS[name][key]), `${name} ${key}`)
  assert.equal(new Set(NAMES.map((n) => JSON.stringify(PRESETS[n]))).size, NAMES.length)
})

test('each preset moves along the levels the page always had: High is how it drew before', () => {
  assert.deepEqual(ladder(PRESETS.high), LEVELS)
  assert.deepEqual(ladder(PRESETS.medium), LEVELS.slice(2))
  assert.deepEqual(ladder(PRESETS.low), LIGHT)
  assert.deepEqual(ladder(PRESETS.ultra).slice(1), LEVELS)
  assert.ok(ladder(PRESETS.ultra)[0].sharp > LEVELS[0].sharp)
})

test('a ladder only goes down, whatever the settings are', () => {
  for (const scale of CHOICES.scale) for (const aa of CHOICES.aa) for (const glass of /** @type {const} */ (['full', 'simple'])) {
    const steps = ladder({ ...PRESETS.high, scale, aa, glass })
    assert.ok(steps.length >= 1)
    assert.equal(steps[0].sharp, scale)
    assert.equal(steps[0].samples, aa)
    steps.slice(1).forEach((s, i) => assert.ok(s.sharp < steps[i].sharp || s.samples < steps[i].samples, `${scale} ${aa} ${glass}`))
    for (const s of steps) assert.ok(s.samples <= aa && s.sharp <= scale)
  }
})

test('what is written down comes back, and what is not a choice is not taken', () => {
  const kept = storage()
  const wrote = change(FIRST, PRESETS.high, 'aa', 4)
  kept.set('video', write(wrote))
  assert.deepEqual(read(kept.get('video')), wrote)
  assert.equal(wrote.preset, 'custom')
  assert.equal(wrote.values.aa, 4)
  assert.equal(wrote.values.scale, PRESETS.high.scale, 'the rest stays')
  assert.deepEqual(read(write(choose(FIRST, 'ultra'))).values, PRESETS.ultra)
  assert.equal(read(write(choose(FIRST, 'ultra'))).preset, 'ultra')
  // Nothing written, damaged, or from some other version of the page: the first time again.
  for (const text of [null, undefined, '', 'nope', '{', '[]', 'null', '7']) assert.deepEqual(read(text), FIRST, String(text))
  const odd = read(JSON.stringify({ preset: 'turbo', picked: 'turbo', card: 7, values: { scale: 99, aa: 'a lot', shine: 'full', cap: 60 } }))
  assert.equal(odd.preset, 'auto')
  assert.equal(odd.picked, null)
  assert.equal(odd.card, '')
  assert.deepEqual(odd.values, PRESETS.high)
  const custom = read(JSON.stringify({ preset: 'custom', values: { scale: 99, aa: 2, shine: 'off', cap: 30 } }))
  assert.deepEqual([custom.values.scale, custom.values.aa, custom.values.shine, custom.values.cap], [PRESETS.high.scale, 2, 'off', 30])
})

test('a setting that is not one of the choices changes nothing; manual changes stay custom', () => {
  assert.equal(change(FIRST, PRESETS.high, 'cap', 144), FIRST)
  assert.equal(change(FIRST, PRESETS.high, 'shine', /** @type {any} */ ('loud')), FIRST)
  const medium = change(choose(FIRST, 'high'), PRESETS.high, 'aa', 4)
  assert.equal(medium.preset, 'custom')
  const back = change(medium, medium.values, 'aa', 8)
  assert.equal(back.preset, 'custom', 'manual choices remain custom')
  assert.equal(presetOf({ ...PRESETS.low, cap: 30 }), null)
})

test('Automatic keeps what it measured for this card, and measures again on another', () => {
  const measured = { ...FIRST, picked: /** @type {const} */ ('medium'), card: RTX }
  assert.deepEqual(valuesOf(measured, RTX, isModest), PRESETS.medium)
  assert.deepEqual(valuesOf(measured, INTEL, isModest), PRESETS.low, 'another card, unmeasured: what its kind is given')
  assert.deepEqual(valuesOf(FIRST, RTX, isModest), PRESETS.high, 'before it measures, a card of its own draws as before')
  assert.deepEqual(valuesOf(FIRST, INTEL, isModest), PRESETS.low, 'the processor\'s own graphics start light')
  assert.deepEqual(valuesOf(choose(measured, 'auto'), RTX, isModest), PRESETS.high, 'asking for Automatic again forgets it')
  assert.deepEqual(valuesOf(choose(measured, 'ultra'), INTEL, isModest), PRESETS.ultra, 'what was chosen is not Automatic\'s to change')
  const mine = change(FIRST, PRESETS.high, 'cap', 30)
  assert.deepEqual(valuesOf(mine, INTEL, isModest), mine.values)
})

test('Automatic picks the finest preset that comes in time on a screen of 60, and falls when the card is slow', () => {
  const screen = 1000 / 60
  assert.equal(pick({ ms: 3, screen, modest: false }), 'ultra')
  assert.equal(pick({ ms: 10, screen, modest: false }), 'high')
  assert.equal(pick({ ms: 14, screen, modest: false }), 'medium')
  assert.equal(pick({ ms: 20, screen, modest: false }), 'low')
  assert.equal(pick({ ms: 85, screen, modest: false }), 'low', 'an integrated card, measured at 85 ms')
  assert.equal(pick({ ms: 1, screen, modest: true }), 'low', 'a card that is the processor\'s is never asked')
  // Slower is never finer.
  let last = 4
  for (let ms = 0.5; ms < 120; ms += 0.5) {
    const at = NAMES.indexOf(pick({ ms, screen, modest: false }))
    const rank = ['low', 'medium', 'high', 'ultra'].indexOf(NAMES[at])
    assert.ok(rank <= last, `${ms}`)
    last = rank
  }
})

test('a faster screen asks for more of the card, a slower one for less', () => {
  assert.ok(budget(1000 / 144) < budget(1000 / 60))
  assert.equal(budget(1000 / 20), budget(1000 / 30), 'a screen of 20 is no reason to draw for less than 30')
  assert.ok(budget(1000 / 144) >= 8)
  for (const name of NAMES) assert.ok(COST[name] > 0)
  assert.ok(COST.low < COST.medium && COST.medium < COST.high && COST.high < COST.ultra)
})

test('a cap leaves out the pictures the screen has more of, and none when there is none', () => {
  assert.ok(Math.abs(every(30) - 33.33) < 0.01)
  assert.equal(every(0), 0)
  /** How many of a screen's pictures are drawn in a second. @param {number} hz @param {number} cap @param {(t: number) => number} [jitter] */
  const drawn = (hz, cap, jitter = (t) => t) => {
    const skip = cadence(cap)
    let n = 0
    for (let i = 1; i <= hz * 4; i++) if (!skip(jitter((i * 1000) / hz))) n++
    return n / 4
  }
  assert.ok(Math.abs(drawn(60, 30) - 30) <= 1, `${drawn(60, 30)}`)
  assert.ok(Math.abs(drawn(144, 60) - 60) <= 2, `${drawn(144, 60)}`)
  assert.ok(Math.abs(drawn(144, 30) - 30) <= 1, `${drawn(144, 30)}`)
  assert.ok(Math.abs(drawn(60, 120) - 60) <= 1, 'a cap above the screen is nothing')
  assert.equal(drawn(60, 0), 60)
  assert.equal(drawn(165, 0), 165)
  // A screen that is not exact does not make it uneven for long.
  assert.ok(Math.abs(drawn(60, 30, (t) => t + 2 * Math.sin(t)) - 30) <= 2)
  // After a rest the first picture is drawn at once, and the cap is not owed what was not drawn.
  const skip = cadence(30)
  assert.equal(skip(10), false)
  assert.equal(skip(5000), false)
  assert.equal(skip(5016.7), true)
  assert.equal(skip(5033.4), false)
})

test('qualityMode follows current glass setting rather than startup light mode', () => {
  // Starting in Low and switching to Automatic (which picks Ultra/High with glass: full) starts at level 0, not modest level 3.
  assert.deepEqual(qualityMode({ values: PRESETS.ultra, preset: 'auto', away: false, levels: ladder(PRESETS.ultra).length }), { modest: false, start: 0 })
  assert.deepEqual(qualityMode({ values: PRESETS.high, preset: 'auto', away: false, levels: ladder(PRESETS.high).length }), { modest: false, start: 0 })
  // Low (glass: simple) on desktop keeps modest stepping and starts conservatively under Automatic.
  assert.deepEqual(qualityMode({ values: PRESETS.low, preset: 'auto', away: false, levels: ladder(PRESETS.low).length }), { modest: true, start: 3 })
  assert.deepEqual(qualityMode({ values: PRESETS.low, preset: 'low', away: false, levels: ladder(PRESETS.low).length }), { modest: true, start: 0 })
  // Phone mode stays light without desktop modest flag.
  assert.deepEqual(qualityMode({ values: PRESETS.low, preset: 'auto', away: true, levels: LIGHT.length }), { modest: false, start: 2 })
})
