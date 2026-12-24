import assert from 'node:assert/strict'
import test from 'node:test'
import { aimpPlayer } from '../src/players/aimp.js'
import { directPlayer } from '../src/players/direct.js'
import { createEar } from '../src/players/ear.js'

test('directPlayer keeps loudness exact while visible, disconnects the analyser while hidden, and reads only fresh samples on return', async () => {
  const saved = {
    Worker: globalThis.Worker, AudioContext: globalThis.AudioContext, AudioWorkletNode: globalThis.AudioWorkletNode,
    GainNode: globalThis.GainNode, BiquadFilterNode: globalThis.BiquadFilterNode, AnalyserNode: globalThis.AnalyserNode,
    fetch: globalThis.fetch
  }
  let analysers = 0
  let filters = 0
  /** @type {any} */
  let workerInstance = null
  /** @type {any} */
  let lastContext = null
  /** @type {any} */
  let loudNode = null
  /** @type {(out: Float32Array) => void} */
  let fillSamples = (out) => { out.fill(0.01) } // quiet passage: -40 dB

  class FakeWorker extends EventTarget {
    constructor() { super(); workerInstance = this }
    postMessage() {}
  }
  class FakeNode {
    constructor(/** @type {any} */ ctx, /** @type {any} */ opts = {}) {
      this.ctx = ctx
      this.opts = opts
      this.outputs = new Set()
      this.gain = { value: opts.gain ?? 1, cancelScheduledValues() {}, setTargetAtTime() {} }
      this.port = { onmessage: null, postMessage() {} }
    }
    connect(/** @type {any} */ to) { this.outputs.add(to); return to }
    disconnect(/** @type {any} */ to) { if (to) this.outputs.delete(to); else this.outputs.clear() }
  }
  class FakeGain extends FakeNode {
    constructor(/** @type {any} */ ctx, /** @type {any} */ opts) {
      super(ctx, opts)
      if (opts?.gain !== 0) loudNode = this
    }
  }
  class FakeBiquad extends FakeNode {
    constructor(/** @type {any} */ ctx, /** @type {any} */ opts) { super(ctx, opts); filters++ }
  }
  class FakeAnalyser extends FakeNode {
    constructor(/** @type {any} */ ctx, /** @type {any} */ opts) { super(ctx, opts); analysers++ }
    getFloatTimeDomainData(/** @type {Float32Array} */ out) { fillSamples(out) }
  }
  class FakeAudioContext {
    constructor(/** @type {any} */ opts) {
      this.sampleRate = opts?.sampleRate ?? 48000
      this.currentTime = 0
      this.state = 'running'
      this.destination = { kind: 'destination' }
      this.audioWorklet = { addModule: async () => {} }
      lastContext = this
    }
    async resume() { this.state = 'running' }
    async suspend() { this.state = 'suspended' }
    async close() { this.state = 'closed' }
  }

  try {
    Object.assign(globalThis, {
      Worker: FakeWorker, AudioContext: FakeAudioContext, AudioWorkletNode: FakeNode,
      GainNode: FakeGain, BiquadFilterNode: FakeBiquad, AnalyserNode: FakeAnalyser,
      fetch: async () => new Response(JSON.stringify([{ id: 't1', title: 'One', seconds: 60 }]), { status: 200 })
    })
    const doc = Object.assign(new EventTarget(), { hidden: false })
    const player = directPlayer({ changed() {}, trouble() {} }, { doc })
    await player.play('a1')
    workerInstance.dispatchEvent(new MessageEvent('message', { data: { session: 1, rate: 48000 } }))
    await new Promise((r) => setTimeout(r, 15))

    // Visible and still for 20 s: first touch follows the quiet passage exactly (-40 dB, 0 dB diff from main).
    assert.ok(loudNode && loudNode.outputs.has(lastContext.destination), 'speaker output is connected')
    assert.equal(loudNode.outputs.size, 2, 'analyser stays connected while visible and playing')
    lastContext.currentTime = 20
    assert.ok(Math.abs((player.loudness?.() ?? 0) - (-40)) < 0.01, 'first touch after stillness matches quiet passage')

    // Hiding disconnects only the analyser branch; speaker output stays connected.
    doc.hidden = true
    doc.dispatchEvent(new Event('visibilitychange'))
    assert.equal(loudNode.outputs.size, 1, 'hiding disconnects analyser immediately')
    assert.ok(loudNode.outputs.has(lastContext.destination), 'speaker output stays connected while hidden')
    assert.equal(player.loudness?.(), null)

    // Returning from hidden reconnects immediately; after 100 ms only the fresh tail is read
    // (stale loud samples in the older part of the ring buffer are ignored).
    lastContext.currentTime = 40
    doc.hidden = false
    doc.dispatchEvent(new Event('visibilitychange'))
    assert.equal(loudNode.outputs.size, 2, 'returning to visibility reconnects analyser immediately')
    lastContext.currentTime = 40.1 // 4800 fresh samples at 48 kHz
    fillSamples = (out) => {
      out.fill(0.5) // stale pre-hide loud samples at the start
      out.fill(0.01, out.length - 4800) // fresh quiet passage in the tail
    }
    assert.ok(Math.abs((player.loudness?.() ?? 0) - (-40)) < 0.01, 'reads only fresh post-restore samples')

    // Starting a new output while already hidden creates no analyser/filter until visible.
    doc.hidden = true
    doc.dispatchEvent(new Event('visibilitychange'))
    const [beforeA, beforeF] = [analysers, filters]
    workerInstance.dispatchEvent(new MessageEvent('message', { data: { session: 1, rate: 44100 } }))
    await new Promise((r) => setTimeout(r, 15))
    assert.equal(analysers, beforeA, 'no analyser created while hidden')
    assert.equal(filters, beforeF, 'no filter created while hidden')
    assert.equal(loudNode.outputs.size, 1)
    assert.ok(loudNode.outputs.has(lastContext.destination))
  } finally {
    Object.assign(globalThis, saved)
  }
})

test('createEar detaches the Serpent listen worklet while hidden and reattaches on return', async () => {
  const saved = globalThis.AudioWorkletNode
  /** @type {any[]} */
  const taps = []
  let adds = 0
  class FakeWorklet {
    constructor() {
      this.stopped = false
      this.port = { onmessage: null, postMessage: (/** @type {any} */ m) => { if (m === 'stop') this.stopped = true } }
      taps.push(this)
    }
  }
  const connected = new Set()
  const source = { connect: (/** @type {any} */ to) => connected.add(to), disconnect: (/** @type {any} */ to) => connected.delete(to) }
  const context = { state: 'running', currentTime: 0, outputLatency: 0, audioWorklet: { addModule: async () => { adds++ } } }
  const doc = Object.assign(new EventTarget(), { hidden: false })

  try {
    Object.assign(globalThis, { AudioWorkletNode: FakeWorklet })
    const ear = createEar(/** @type {any} */ (context), /** @type {any} */ (source), 12, doc)
    await new Promise((r) => setTimeout(r, 10))
    assert.equal(adds, 1)
    assert.equal(connected.size, 1)
    assert.equal(taps[0].stopped, false)

    // Hide: disconnects and stops worklet.
    doc.hidden = true
    doc.dispatchEvent(new Event('visibilitychange'))
    assert.equal(connected.size, 0, 'listen worklet disconnected while hidden')
    assert.equal(taps[0].stopped, true, 'listen worklet told to stop while hidden')

    // Visible again: reattaches without reloading module.
    doc.hidden = false
    doc.dispatchEvent(new Event('visibilitychange'))
    assert.equal(adds, 1, 'worklet module is not reloaded')
    assert.equal(connected.size, 1, 'listen worklet reconnected on visibility return')
    assert.equal(taps.length, 2)

    ear.stop()
    assert.equal(connected.size, 0)
    assert.equal(taps[1].stopped, true)
  } finally {
    globalThis.AudioWorkletNode = saved
  }
})

test('aimpPlayer stops its polling interval while hidden and polls once immediately on return', async () => {
  const saved = { fetch: globalThis.fetch, setInterval: globalThis.setInterval, clearInterval: globalThis.clearInterval, document: globalThis.document }
  /** @type {Map<number, () => void>} */
  const intervals = new Map()
  let nextId = 0
  let asks = 0
  const doc = Object.assign(new EventTarget(), { hidden: false })
  try {
    Object.assign(globalThis, {
      document: doc,
      fetch: async () => { asks++; return new Response(JSON.stringify({ data: { state: 'stopped' } }), { status: 200 }) },
      setInterval: (/** @type {() => void} */ fn) => { const id = ++nextId; intervals.set(id, fn); return id },
      clearInterval: (/** @type {number} */ id) => void intervals.delete(id)
    })
    aimpPlayer({ changed() {}, trouble() {} }, { doc, every: 1000 })
    await new Promise((r) => setTimeout(r, 10))
    assert.equal(intervals.size, 1)
    assert.equal(asks, 1)

    doc.hidden = true
    doc.dispatchEvent(new Event('visibilitychange'))
    assert.equal(intervals.size, 0, 'polling interval cleared while hidden')

    doc.hidden = false
    doc.dispatchEvent(new Event('visibilitychange'))
    await new Promise((r) => setTimeout(r, 10))
    assert.equal(intervals.size, 1, 'polling interval restored when visible')
    assert.equal(asks, 2, 'polled once immediately on return')
    for (const id of [...intervals.keys()]) globalThis.clearInterval(id)
  } finally {
    Object.assign(globalThis, saved)
  }
})
