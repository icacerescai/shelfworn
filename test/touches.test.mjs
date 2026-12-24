import assert from 'node:assert/strict'
import test from 'node:test'
import { ACTIONS } from '../src/feedback.js'
import { createTouches, loudnessOf } from '../src/touches.js'

/** An app with an audio that writes down what it is asked to sound. */
function app({ state = 'running', wakes = 0 } = {}) {
  let time = 0
  /** @type {{ loud: number, rate: number }[]} */
  const heard = []
  class Node {
    /** @param {unknown} _ @param {any} options */
    constructor(_, options) {
      Object.assign(this, options)
      this.options = options
      this.gain = { value: options.gain, setTargetAtTime() {}, setValueAtTime() {}, linearRampToValueAtTime() {} }
    }
    /** @param {Node} to */
    connect(to) {
      this.to = to
      return to
    }
    start() {
      heard.push({ loud: /** @type {any} */ (this.to).options.gain, rate: this.options.playbackRate })
    }
    stop() {}
  }
  Object.assign(globalThis, { AudioBufferSourceNode: Node, GainNode: Node })
  const context = {
    state, currentTime: 0, sampleRate: 48000, destination: { connect() {} },
    createBuffer: () => ({ copyToChannel() {} }),
    async resume() {
      await null
      time += wakes
      context.state = 'running'
    },
    suspend: async () => (context.state = 'suspended')
  }
  const files = Object.fromEntries(Object.values(ACTIONS).map(({ sound }) => [sound, { data: new Float32Array(8), gain: 1 }]))
  const sound = { level: 1, muted: false }
  const now = { playing: false }
  const music = { loudness: /** @type {number | null} */ (null) }
  const effects = { level: 1 }
  let on = true
  const touches = createTouches({ sound, now, music: () => music.loudness, level: () => effects.level, on: () => on, rest: 50, clock: () => time, open: async () => /** @type {any} */ ({ context, files }) })
  const is = { id: /** @type {string | null} */ (null), opened: false, goal: 0, busy: false }
  return { heard, sound, now, music, effects, context, touches, later: (ms = 1000) => void (time += ms), turn: (/** @type {boolean} */ to) => (on = to), see: (change = {}) => touches.look(Object.assign(is, change)) }
}
const soon = (ms = 0) => new Promise((resolve) => setTimeout(resolve, ms))

test('movement sound volume scales only the effects, and zero silences them', async () => {
  const { heard, sound, effects, touches, later } = app()
  touches.prepare()
  await soon()
  touches.wake()
  await soon()
  touches.did('open')
  effects.level = 0.5
  later()
  touches.did('open')
  assert.equal(heard[1].loud, heard[0].loud / 2)
  assert.equal(sound.level, 1)
  effects.level = 2 // more than the slider gives is full, not louder
  later()
  touches.did('open')
  assert.equal(heard[2].loud, heard[0].loud)
  effects.level = 0
  later()
  touches.did('open')
  assert.equal(heard.length, 3)
})

test('the Sounds slider goes from silence at 0 to full at 100, and each step is heard at once and in proportion', async () => {
  const { heard, effects, touches, later } = app()
  touches.prepare()
  await soon()
  touches.wake()
  await soon()
  const steps = [1, 0.75, 0.5, 0.25, 0.01, 0, 1]
  for (const level of steps) {
    effects.level = level // the same touches, never made again
    later()
    touches.did('open')
  }
  // 0 is silence: nothing is sounded.
  assert.equal(heard.length, steps.length - 1)
  const full = heard[0].loud
  assert.equal(heard[1].loud, full * 0.75)
  assert.equal(heard[2].loud, full * 0.5)
  assert.equal(heard[3].loud, full * 0.25)
  assert.equal(heard[4].loud, full * 0.01)
  assert.equal(heard[5].loud, full)
  assert.ok(heard.every((h) => h.loud <= 1))
})

test('taking a case, opening it, closing it and coming to another are heard; a picture with nothing new is not', async () => {
  const { heard, touches, see: look, later } = app()
  const see = (change = {}) => (later(), look(change))
  see()
  touches.prepare()
  await soon()
  touches.wake()
  await soon()
  see({ id: 'a' })
  see({ opened: true })
  see({ opened: false })
  see({ id: null })
  see({ goal: 1 })
  see()
  assert.deepEqual(heard.map(({ rate }) => rate), [1, 1, 1, ACTIONS.next.rate])
})

test('one gesture is one sound, whatever it moves', async () => {
  const { heard, touches, see, later } = app()
  see()
  touches.prepare()
  await soon()
  touches.wake()
  await soon()
  const rates = () => heard.splice(0).map(({ rate }) => rate)
  // A button of the menu that changes the order, and with it the place of the disc in front.
  touches.did('order')
  touches.did('button')
  later(100)
  see({ goal: 7 })
  assert.deepEqual(rates(), [ACTIONS.order.rate])
  later(1000)
  touches.did('button')
  assert.deepEqual(rates(), [ACTIONS.button.rate], 'a button with nothing of its own')
  later(1000)
  touches.did('next')
  later(80)
  touches.did('open')
  assert.equal(rates().length, 2, 'two gestures, one soon after the other')
})

test('each gesture has a recording, and a level of its own in silence and over a disc', () => {
  const level = { level: 0.8, muted: false }
  for (const [name, action] of Object.entries(ACTIONS)) {
    const [alone, usual] = [loudnessOf(action, level, false), loudnessOf(action, level, true, -30.4)]
    assert.ok(Math.abs(alone - action.loud * 0.64) < 1e-9, `${name}: as on the page of Shelfworn`)
    assert.ok(Math.abs(usual - action.over) < 1e-9, name)
    // It follows the music, and neither disappears in a quiet passage nor competes in a loud one.
    const at = (/** @type {number} */ music) => 20 * Math.log10(loudnessOf(action, level, true, music) / usual)
    assert.deepEqual([-120, -42.4, -33.4, -27.4, -24.4, 0].map((music) => Math.round(at(music))), [-12, -12, -3, 3, 6, 6], name)
  }
  assert.equal(loudnessOf(ACTIONS.open, { level: 0.8, muted: false }, true), ACTIONS.open.over, 'a music nobody can measure is taken as usual')
  assert.ok(loudnessOf(ACTIONS.open, { level: 0.4, muted: false }, true) < ACTIONS.open.over / 3, 'and goes down with the volume')
})

test('quieter while a disc sounds, and none when it is muted or turned off', async () => {
  const { heard, sound, now, touches, turn, later } = app()
  sound.level = 0.8
  touches.prepare()
  await soon()
  touches.wake()
  await soon()
  touches.did('open')
  now.playing = true
  later()
  touches.did('open')
  assert.ok(heard[1].loud < heard[0].loud / 2 && heard[1].loud > 0, 'under the music')
  sound.muted = true
  later()
  touches.did('open')
  sound.muted = false
  turn(false)
  later()
  touches.did('open')
  assert.equal(heard.length, 2)
  assert.equal(loudnessOf(ACTIONS.open, { level: 0, muted: false }, false), 0)
})

test('until something is touched the audio sleeps, and bringing it sounds nothing', async () => {
  const { heard, context, touches } = app()
  touches.prepare()
  await soon()
  assert.deepEqual([context.state, heard.length], ['suspended', 0])
})

test('asleep, it wakes for the next touch, and what would be heard late is not heard', async () => {
  const quick = app({ state: 'suspended', wakes: 20 })
  quick.touches.prepare()
  await soon()
  quick.touches.did('open')
  await soon()
  assert.equal(quick.heard.length, 1)
  await soon(120)
  assert.equal(quick.context.state, 'suspended', 'nobody touches anything: it goes back to sleep')

  const slow = app({ state: 'suspended', wakes: 180 })
  slow.touches.prepare()
  await soon()
  slow.touches.did('open')
  await soon()
  assert.equal(slow.heard.length, 0)
})

test('hiding the page puts the touch audio to sleep at once and ignores hidden touches', async () => {
  const doc = Object.assign(new EventTarget(), { hidden: false })
  const base = app({ state: 'running' })
  const files = Object.fromEntries(Object.values(ACTIONS).map(({ sound }) => [sound, { data: new Float32Array(8), gain: 1 }]))
  const touches = createTouches({
    sound: base.sound, now: base.now, on: () => true, rest: 400, doc,
    open: async () => /** @type {any} */ ({ context: base.context, files })
  })
  touches.prepare()
  await soon()
  touches.wake()
  await soon()
  assert.equal(base.context.state, 'running')
  doc.hidden = true
  doc.dispatchEvent(new Event('visibilitychange'))
  assert.equal(base.context.state, 'suspended', 'hiding suspends immediately instead of waiting for rest')
  touches.wake()
  touches.did('open')
  await soon()
  assert.equal(base.context.state, 'suspended', 'hidden wake/did do not resume audio')
  assert.equal(base.heard.length, 0)
})
