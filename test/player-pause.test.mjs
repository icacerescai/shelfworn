import assert from 'node:assert/strict'
import test from 'node:test'
import { directPlayer } from '../src/players/direct.js'

test('directPlayer: what the reel said before a pause settled the disc, and arrives after, is not believed', async () => {
  const saved = {
    Worker: globalThis.Worker, AudioContext: globalThis.AudioContext, AudioWorkletNode: globalThis.AudioWorkletNode,
    GainNode: globalThis.GainNode, BiquadFilterNode: globalThis.BiquadFilterNode, AnalyserNode: globalThis.AnalyserNode,
    fetch: globalThis.fetch
  }
  /** @type {any} */
  let worker = null
  /** @type {any} */
  let reel = null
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
    sampleRate = 48000
    currentTime = 0
    state = 'running'
    destination = {}
    audioWorklet = { addModule: async () => {} }
    async resume() { this.state = 'running' }
    async suspend() { this.state = 'suspended' }
    async close() { this.state = 'closed' }
  }

  try {
    Object.assign(globalThis, {
      Worker: FakeWorker, AudioContext: FakeAudioContext, AudioWorkletNode: FakeReel,
      GainNode: FakeNode, BiquadFilterNode: FakeNode, AnalyserNode: FakeNode,
      fetch: async () => new Response(JSON.stringify([{ id: 't1', title: 'One', seconds: 60 }]), { status: 200 })
    })
    const wait = () => new Promise((resolve) => setTimeout(resolve, 15))
    const feeder = (/** @type {object} */ data) => worker.dispatchEvent(new MessageEvent('message', { data: { session: 1, ...data } }))
    const report = (/** @type {number} */ rate, /** @type {boolean} */ scratching) =>
      reel.port.onmessage({ data: { session: 1, played: 96000, rate, scratching, starved: false, done: false } })

    const player = directPlayer({ changed() {}, trouble() {} }, { doc: null })
    await player.play('a1')
    feeder({ rate: 48000 })
    await wait()
    feeder({ start: { at: 0, index: 0, seconds: 60 } })
    feeder({ begin: 0 })
    await wait()

    // Thrown backwards, and paused before it has turned round.
    report(-3.1, true)
    await player.pause()
    assert.ok(told.some((m) => m.settle), 'the reel is told to settle the disc')
    // Sent before the reel heard of that, and read by the page only now.
    report(-3.1, true)
    assert.equal(player.position()?.scratching, false, 'a paused disc is in no hand')

    await player.resume()
    const place = player.position()
    assert.deepEqual([place?.rate, place?.scratching], [1, false], 'it goes on as music')
    // And what the reel says from then on is heard again.
    report(-2, true)
    assert.deepEqual([player.position()?.rate, player.position()?.scratching], [-2, true])
  } finally {
    Object.assign(globalThis, saved)
  }
})
