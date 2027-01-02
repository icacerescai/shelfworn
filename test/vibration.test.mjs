import assert from 'node:assert/strict'
import test from 'node:test'
import { ACTIONS } from '../src/feedback.js'
import { createTouches } from '../src/touches.js'
import { createVibration, levelFrom, pulse, USUAL } from '../src/vibration.js'

/** A telephone that writes down what its motor is asked for. */
function phone({ strength = true, level = USUAL, still = false } = {}) {
  let time = 0
  const felt = /** @type {[number, number | null][]} */ ([])
  const back = /** @type {boolean[]} */ ([])
  const kept = /** @type {number[]} */ ([])
  const vibration = createVibration({ strength, vibrate: (...how) => felt.push(how), off: (off) => back.push(off) }, { level, still: () => still, keep: (to) => kept.push(to), now: () => time })
  return { vibration, felt, back, kept, later: (ms = 1000) => void (time += ms) }
}

test('who never chose has it as it was: at the usual level with the sounds on, and off with them off', () => {
  assert.equal(levelFrom(null, true), USUAL)
  assert.equal(levelFrom(null, false), 0)
  assert.equal(levelFrom('', true), USUAL)
  assert.equal(levelFrom('loud', true), USUAL)
  assert.deepEqual([levelFrom('0', true), levelFrom('0.8', false)], [0, 0.8], 'what was chosen does not go by the sounds')
})

test('at the level it starts at, every vibration is the one there was before there was a choice', () => {
  for (const strength of [true, false]) for (const { feel } of Object.values(ACTIONS)) assert.deepEqual(pulse(feel, USUAL, strength), { ms: feel, strength: null })
})

test('each level is felt more than the one before, and off is nothing', () => {
  for (const strength of [true, false]) {
    assert.equal(pulse(12, 0, strength), null)
    let [ms, strong] = [0, 0]
    for (let level = 0.05; level <= 1.0001; level += 0.05) {
      const at = pulse(40, Math.round(level * 20) / 20, strength)
      assert.ok(at)
      // The telephone's own strength is most often all there is.
      assert.ok(at.ms >= ms && (at.strength ?? 255) >= strong && (at.ms > ms || (at.strength ?? 255) > strong), `${level}: ${JSON.stringify(at)}`)
      ;[ms, strong] = [at.ms, at.strength ?? 255]
    }
  }
})

test('where how strong cannot be said, it is never said, and stronger is a little longer', () => {
  for (const level of [0.05, 0.3, 0.7, 1]) assert.equal(pulse(12, level, false)?.strength, null)
  assert.ok(Number(pulse(12, 1, false)?.ms) > 12)
  assert.ok(Object.values(ACTIONS).every(({ feel }) => Number(pulse(feel, 1, true)?.ms) <= 40), 'a touch, not a buzz')
})

test('it is felt as it is dragged, without becoming a buzz, and is kept', () => {
  const { vibration, felt, kept, later } = phone()
  assert.deepEqual(kept, [USUAL], 'from the first day: the sounds do not move it later')
  for (const level of [0.55, 0.6, 0.65]) vibration.set(level)
  assert.equal(felt.length, 1)
  later()
  vibration.set(1)
  assert.deepEqual(felt.at(-1), [30, 255])
  assert.equal(vibration.level(), 1)
  assert.equal(kept.at(-1), 1)
  later()
  vibration.set(0)
  later()
  vibration.feel(12)
  assert.equal(felt.length, 2, 'off is off')
})

test('off takes the vibration of Back with it, and with less movement asked for there is none', () => {
  const off = phone({ level: 0 })
  assert.deepEqual(off.back, [true])
  off.vibration.set(0.3)
  off.vibration.set(0.4)
  off.vibration.set(0)
  assert.deepEqual(off.back, [true, false, true], 'told of a change only')
  assert.deepEqual(phone().back, [], 'on, Android is told nothing')
  const still = phone({ still: true })
  still.vibration.feel(12)
  assert.deepEqual(still.felt, [])
})

test('on a telephone that has its own level, what the hand does is felt with the sounds off too', () => {
  let [time, on] = [0, false]
  const felt = /** @type {number[]} */ ([])
  const how = { sound: { level: 1, muted: false }, now: { playing: false }, on: () => on, clock: () => time, doc: null, open: () => new Promise(() => {}) }
  const touches = createTouches({ ...how, feel: (ms) => void felt.push(ms) })
  touches.did('open')
  on = true
  time += 1000
  touches.did('button')
  assert.deepEqual(felt, [ACTIONS.open.feel, ACTIONS.button.feel])
  const browser = createTouches({ ...how, on: () => false, vibrate: (ms) => felt.push(ms) })
  time += 1000
  browser.did('open')
  assert.equal(felt.length, 2, 'in a browser it goes with the sounds')
})
