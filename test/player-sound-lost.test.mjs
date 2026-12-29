import assert from 'node:assert/strict'
import test from 'node:test'
import { directPlayer } from '../src/players/direct.js'

test('directPlayer: when the sound output fails, the music is paused where it was, that is said, and Play goes on', async () => {
  const saved = {
    Worker: globalThis.Worker, AudioContext: globalThis.AudioContext, AudioWorkletNode: globalThis.AudioWorkletNode,
    GainNode: globalThis.GainNode, BiquadFilterNode: globalThis.BiquadFilterNode, AnalyserNode: globalThis.AnalyserNode,
    fetch: globalThis.fetch
  }
  /** @type {any} */
  let worker = null
  /** @type {any} */
  let reel = null
  /** @type {any} */
  let context = null
  /** @type {any[]} */
  const told = []

  class FakeWorker extends EventTarget {
    constructor() { super(); worker = this }
    postMessage() {}
  }
  class FakeNode {
    gain = { value: 1, cancelScheduledValues() {}, setTargetAtTime() {} }
    port = { onmessage: null, postMessage: (/** @type {any} */ m) => void told.push(m) }
    connect(/** @type {any} */ to) { return to }
    disconnect() {}
  }
  class FakeReel extends FakeNode {
    constructor() { super(); reel = this }
  }
  class FakeAudioContext {
    constructor() { context = this }
    sampleRate = 48000
    currentTime = 0
    state = 'running'
    /** @type {((why: Event) => void) | null} */
    onerror = null
    destination = {}
    audioWorklet = { addModule: async () => {} }
    async resume() { this.state = 'running' }
    async suspend() { this.state = 'suspended' }
    async close() { this.state = 'closed' }
    /** What Chrome does when the audio device or its own renderer fails. */
    fail() {
      this.state = 'suspended'
      this.onerror?.(new Event('error'))
    }
  }

  try {
    Object.assign(globalThis, {
      Worker: FakeWorker, AudioContext: FakeAudioContext, AudioWorkletNode: FakeReel,
      GainNode: FakeNode, BiquadFilterNode: FakeNode, AnalyserNode: FakeNode,
      fetch: async () => new Response(JSON.stringify([{ id: 't1', title: 'One', seconds: 60 }]), { status: 200 })
    })
    const wait = (ms = 15) => new Promise((resolve) => setTimeout(resolve, ms))
    const feeder = (/** @type {object} */ data) => worker.dispatchEvent(new MessageEvent('message', { data: { session: 1, ...data } }))
    const plays = (/** @type {number} */ played) =>
      reel.port.onmessage({ data: { session: 1, played, rate: 1, scratching: false, starved: false, done: false } })

    let playing = false
    /** @type {string[]} */
    const troubles = []
    const player = directPlayer({ changed: (now) => { playing = now.playing }, trouble: (what) => void troubles.push(what) }, { doc: null })
    await player.play('a1')
    feeder({ rate: 48000 })
    await wait()
    feeder({ begin: 0 })
    feeder({ start: { at: 0, index: 0, seconds: 60 } })
    await wait()
    plays(96000)
    assert.equal(playing, true)

    // While it sounds, with the disc in a hand.
    assert.equal(player.grab?.(), true)
    context.fail()
    await wait(80)
    assert.equal(playing, false, 'the page does not go on saying that it plays')
    assert.deepEqual(troubles, ['sound_lost'], 'and says why, once')
    assert.equal(player.position()?.at, 2, 'the place is kept')
    assert.ok(told.some((m) => m.settle), 'the hand lets the disc go')

    await player.resume()
    assert.deepEqual([playing, context.state], [true, 'running'], 'Play goes on')

    // Paused by the person: nothing was sounding, so there is nothing to say.
    await player.pause()
    context.fail()
    await wait(80)
    assert.deepEqual(troubles, ['sound_lost'])
    await player.resume()
    assert.deepEqual([playing, context.state], [true, 'running'])

    // It fails again as Play is pressed: what was asked for before does not say that it plays.
    await player.pause()
    const asked = player.resume()
    context.fail()
    await asked
    await wait(80)
    assert.equal(playing, false)
    assert.deepEqual(troubles, ['sound_lost', 'sound_lost'])
  } finally {
    Object.assign(globalThis, saved)
  }
})
