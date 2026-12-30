// Exercise the actual worklet with deterministic 128-frame callbacks, no sound device.
import assert from 'node:assert/strict'
import test from 'node:test'
import { freeSpinStep, TAU_UP, TAU_COAST } from '../src/dj-feel.js'

const hz = 48000
const block = 128
const period = 240 // 200 Hz. Quadrature on the right distinguishes forward from reverse.
Object.assign(globalThis, {
  sampleRate: hz,
  currentTime: 0,
  registerProcessor() {},
  AudioWorkletProcessor: class {
    port = { postMessage() {} }
  }
})
const { Reel } = await import('../src/players/reel.js')

function player() {
  const reel = new Reel()
  const send = (/** @type {object} */ data) => reel.port.onmessage?.(new MessageEvent('message', { data: { session: 1, ...('sound' in data ? { at: reel.written } : {}), ...data } }))
  send({ start: 1, ahead: 2 })
  const out = [new Float32Array(block), new Float32Array(block)]
  function render(n = 1) {
    for (let i = 0; i < n; i++) {
      out[0].fill(0)
      out[1].fill(0)
      reel.process([], [out])
      Object.assign(globalThis, { currentTime: currentTime + block / hz })
    }
    return out
  }
  function move(/** @type {number} */ rate) {
    send({ deltaSeconds: rate * 0.008, atMilliseconds: currentTime * 1000 })
    return render(3)
  }
  return { reel, send, move, render }
}

function tone() {
  const p = player()
  p.send({ sound: [0, 1].map((c) => Float32Array.from({ length: hz * 3 }, (_, i) => Math.sin(i * 2 * Math.PI / period + c * Math.PI / 2))) })
  p.render(hz / block)
  return p
}

test('untouched PCM is bit-exact across track marks, decoder bursts and ring wrap', () => {
  const { reel, send, render } = player()
  const all = Float32Array.from({ length: hz * 28 }, (_, i) => Math.sin(i * 314.159))
  for (const [a, b] of [[0, 137], [137, hz * 23 + 31]]) {
    send({ sound: [all.subarray(a, b)] })
  }
  for (let i = 0; i < all.length; i += block) {
    if (i === hz * 12) {
      send({ sound: [all.subarray(hz * 23 + 31)] })
      send({ end: true })
    }
    for (const side of render()) assert.deepEqual(side, all.subarray(i, i + block))
  }
  assert.equal(reel.played, all.length)
  assert.equal(reel.ending, false)
  assert.ok(reel.oldest > 0)
  send({ start: 2 })
  send({ sound: [all] }) // stale session
  assert.equal(reel.written, 0)
  assert.ok(render()[0].every((v) => v === 0))
})

test('pitch, direction and hand travel follow signed event time, including silence', () => {
  const { reel, send, move, render } = tone()
  send({ grab: true })
  let position = reel.played
  for (const rate of [1, 2, 0.5, 0, -1]) {
    for (let i = 0; i < 30; i++) move(rate)
    const [l, r] = move(rate)
    position += 31 * 0.008 * hz * rate
    if (!rate) {
      assert.ok(l.every((v) => v === 0) && r.every((v) => v === 0))
    } else {
      const end = block - 1
      const phase = Math.atan2(l[end] * r[0] - r[end] * l[0], l[end] * l[0] + r[end] * r[0])
      const expected = end * rate * 2 * Math.PI / period
      assert.ok(Math.abs(Math.sin(phase - expected)) < 0.001 && Math.cos(phase - expected) > 0)
    }
    assert.ok(Math.abs(reel.rate - rate) < 0.001)
    render(24)
    assert.ok(Math.abs(reel.played - position) < 0.01)
  }
})

test('grab, reversal and release are continuous and resume at the new position', () => {
  const { reel, send, render } = tone()
  let previous = Math.sin((reel.played - 1) * 2 * Math.PI / period)
  let peak = 0
  function run(/** @type {number} */ n) {
    for (let k = 0; k < n; k++) for (const v of render()[0]) {
      peak = Math.max(peak, Math.abs(v - previous))
      previous = v
    }
  }
  send({ grab: true })
  run(12)
  let stamp = 0
  for (const rate of [2, -1]) for (let n = 0; n < 30; n++) {
    send({ deltaSeconds: rate * 0.008, atMilliseconds: stamp += 8 })
    run(3)
  }
  const at = reel.played
  send({ release: true, rate: -1 })
  run(375)
  const expected = freeSpinStep(-1, 1, 1, { tauUp: TAU_UP, tauCoast: TAU_COAST, nominalSpeed: 1 })
  assert.ok(Math.abs(reel.played - at - expected.delta * hz) < 4)
  assert.equal(reel.rate, 1)
  assert.ok(peak < 0.06, `200 Hz at 2x, maximum sample step ${peak}`)
  const first = reel.played
  assert.equal(render()[0][0], Math.fround(Math.sin(first * 2 * Math.PI / period)))
})

test('an even hand is heard even, though its movements come late by turns, and goes on at its speed when it lifts', () => {
  // As a browser with a mouse gave them: when each was, in milliseconds, and in which block of sound it came.
  const came = [[0, 0], [7.9, 3], [15.9, 7], [23.9, 7], [32.3, 11], [40, 18], [48.1, 18], [56, 22], [64, 26], [72.2, 26], [80, 30], [88, 33], [96.1, 37], [104, 41], [112.1, 45], [120, 45], [128, 48], [135.9, 52], [143.9, 52], [152.1, 60], [159.9, 60], [168, 63], [175.9, 67], [183.9, 71], [192, 71], [200.3, 78], [207.9, 78], [215.9, 82], [223.9, 86], [232, 86], [240, 90], [247.9, 93], [256, 97], [264, 101]]
  for (const rate of [1, 2, -1]) for (let last = 20; last < came.length; last++) {
    const { reel, send, render } = tone()
    send({ grab: true })
    let before = -8
    let at = 0
    for (const [ms, late] of came.slice(0, last)) {
      for (; at < late; at++) {
        render()
        if (at > 20) assert.ok(Math.abs(reel.rate / rate - 1) < 0.3, `turned at ${rate}, block ${at}: ${reel.rate}`)
      }
      send({ deltaSeconds: rate * (ms - before) / 1000, atMilliseconds: ms })
      before = ms
    }
    send({ release: true, rate })
    for (let n = 0; n < 8; n++) {
      render()
      assert.ok(rate < 0 ? reel.rate > 1.15 * rate : reel.rate < 1.15 * rate, `let go at ${rate} after ${last}: ${reel.rate}`)
    }
  }
})

test('the disc stays as near the hand however often its movements come', () => {
  for (const apart of [1, 2, 4, 8, 16]) {
    const { reel, send, render } = tone()
    send({ grab: true })
    const from = reel.played
    const began = currentTime * 1000
    for (let ms = apart; ms <= 960; ms += apart) {
      while (currentTime * 1000 < began + ms) render()
      send({ deltaSeconds: apart / 1000, atMilliseconds: ms })
    }
    const behind = 960 - (reel.played - from) * 1000 / hz
    assert.ok(behind < 45, `a movement every ${apart} ms: ${behind} ms behind`)
  }
})

test('a hard backspin crosses two seams, then releases right on the start of a song', () => {
  const { reel, send, move, render } = player()
  const tone = (/** @type {number} */ at, /** @type {number} */ n) => Float32Array.from({ length: n }, (_, i) => 0.4 * Math.sin(2 * Math.PI * (at + i) / period))
  send({ sound: [tone(0, hz)] })
  send({ at: -hz, sound: [tone(-hz, hz)] })
  send({ at: -2 * hz, sound: [tone(-2 * hz, hz)] })
  render(120)
  send({ grab: true })
  for (let n = 0; n < 25; n++) {
    const [output] = move(-8)
    if (n < 5) continue
    assert.ok(Math.abs(output[block - 1] - 0.4 * Math.sin(2 * Math.PI * (reel.played + 8) / period)) < 0.01)
    assert.ok(Math.abs(reel.rate + 8) < 0.01)
  }
  render(24)
  assert.ok(Math.abs(reel.played + 1.28 * hz) < 0.01)
  for (let n = 0; n < 40; n++) move(4)
  render(24)
  assert.equal(reel.played, 0)
  send({ release: true })
  render(300)
  assert.equal(reel.rate, 1)
  assert.ok(Math.abs(reel.played - 0.725 * hz) < 5)
  assert.deepEqual(render()[0], tone(reel.played - block, block))
})

test('a final move and a lift in the same callback still impart momentum', () => {
  const { reel, send, render } = tone()
  send({ grab: true })
  render(16)
  send({ deltaSeconds: -0.02, atMilliseconds: 150 })
  send({ release: true, rate: -2.5 })
  render(10)
  assert.ok(reel.played < hz - 0.02 * hz && reel.rate < -1)
})

test('a wrapped reel stops on retained audio, then resumes without stale samples', () => {
  const { reel, send, render, move } = player()
  const music = new Float32Array(hz * 28).fill(0.4)
  music.fill(-0.9, 0, hz * 2)
  send({ sound: [music.subarray(0, 22 * hz)] })
  render(20 * hz / block)
  send({ sound: [music.subarray(22 * hz)] })
  send({ end: true })
  render(2 * hz / block)
  send({ grab: true })
  send({ deltaSeconds: -30, atMilliseconds: 0 })
  render(3 * hz / block)
  assert.ok(Math.abs(reel.played - reel.oldest) < 0.01)
  assert.ok(render()[0].every((v) => v === 0))
  move(1)
  assert.ok(move(1)[0].every((v) => v > 0.39 && v < 0.41))
  send({ deltaSeconds: 30, atMilliseconds: 12 })
  render(4 * hz / block)
  assert.ok(Math.abs(reel.played - (music.length - 1)) < 0.01)
  assert.ok(render()[0].every((v) => v === 0))
  assert.equal(reel.ending, true)
  send({ release: true })
  render(10)
  assert.equal(reel.ending, false)
})

test('outrunning a late refill fades to silence, then resumes from adjacent PCM', () => {
  const { reel, send, move, render } = player()
  send({ sound: [new Float32Array(hz).fill(0.5)] })
  render(40)
  send({ grab: true })
  send({ deltaSeconds: -0.2, atMilliseconds: 0 })
  let v = 0.5
  for (let n = 0; n < 32; n++) for (const x of render()[0]) {
    assert.ok(Math.abs(v - x) < 0.01)
    v = x
  }
  assert.equal(v, 0)
  assert.ok(Math.abs(reel.played) < 0.01)
  send({ at: -hz, sound: [new Float32Array(hz).fill(-0.5)] })
  move(-4)
  assert.ok(move(-4)[0].every((v) => v < -0.49))
  assert.ok(reel.played < 0)
})

test('worklet CPU benchmark at 48 kHz stereo', (t) => {
  const { move, send, render } = tone()
  send({ grab: true })
  for (let n = 0; n < 100; n++) move(n % 100 < 50 ? 2 : -2)
  const start = process.cpuUsage()
  for (let n = 0; n < 500; n++) move(n % 100 < 50 ? 2 : -2)
  const cpu = process.cpuUsage(start)
  t.diagnostic(`4 s scratching took ${(cpu.user + cpu.system) / 1000} ms CPU, ${((cpu.user + cpu.system) / 40000).toFixed(2)}% of one core`)
  send({ release: true })
  render(375)
  const normal = performance.now()
  render(hz / block)
  t.diagnostic(`1 s ordinary playback took ${(performance.now() - normal).toFixed(2)} ms wall time`)
})

test('a pause under a hand leaves nothing of it: afterwards the music goes on forwards, as it is', () => {
  for (const rate of [0, -4]) {
    const { reel, send, move, render } = tone()
    send({ grab: true })
    for (let i = 0; i < 12; i++) move(rate)
    send({ settle: true })
    const first = Math.round(reel.played)
    const [left] = render()
    assert.equal(reel.rate, 1)
    assert.equal(reel.held, false)
    for (let i = 0; i < block; i++) assert.equal(left[i], Math.fround(Math.sin((first + i) * 2 * Math.PI / period)), `${rate}: sample ${i}`)
  }
})

test('a disc that is let go still is not thrown, however fast it went', () => {
  for (const rate of [-4, 5]) {
    const { reel, send, move, render } = tone()
    send({ grab: true })
    let previous = 0
    let peak = 0
    const listen = (/** @type {Float32Array[]} */ [left]) => { for (const v of left) { peak = Math.max(peak, Math.abs(v - previous)); previous = v } }
    for (let i = 0; i < 12; i++) listen(move(rate))
    peak = 0
    send({ release: true, still: true })
    const at = reel.played
    for (let i = 0; i < hz / block; i++) listen(render())
    assert.equal(reel.rate, 1)
    // From standstill to normal speed it falls 75 ms behind.
    assert.ok(Math.abs((reel.played - at) / hz - 1 + 0.075) < 0.05, `it went ${(reel.played - at) / hz} s in a second`)
    assert.ok(peak < 0.15, `it clicks: ${peak}`)
  }
})

test('a disc thrown to where there is no more music yet does not go on flying when there is', () => {
  const { reel, send, move, render } = tone()
  send({ grab: true })
  while (reel.written - reel.played > hz * 0.3) move(6)
  send({ release: true })
  render(200)
  assert.ok(reel.rate <= 1, `it still goes at ${reel.rate}`)
  send({ sound: [new Float32Array(hz)] })
  render(80)
  assert.ok(reel.rate <= 1)
})
