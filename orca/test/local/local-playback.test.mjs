// SPDX-License-Identifier: GPL-3.0-or-later
// Exercises the upstream Shelfworn decoder/PCM path and Reel AudioWorklet
// against bytes read only through the bounded local bridge.
// No browser or audio device is used: deterministic 128-frame render quanta.

import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { openSound } from '../../../src/sounds/open.js'
import { blocks } from '../../../src/players/decode.js'
import { MAX_TRANSFER_BYTES } from '../../worker/local-library.mjs'
import { registerLocal } from '../../worker/local-bridge.mjs'
import { makeFixture, TRACKS, fixturePcm16, TRACK_RATE } from '../../tools/make-fixture.mjs'

const hz = TRACK_RATE
const block = 128
const PANEL = { id: 'local-playback-panel', surface: 'panel', contributionId: 'local-library' }
const zero = () => new AbortController().signal

Object.assign(globalThis, {
  sampleRate: hz,
  registerProcessor() {},
  AudioWorkletProcessor: class {
    port = { postMessage() {} }
  }
})
const { Reel } = await import('../../../src/players/reel.js')

/** @param {any} t */
async function openSample(t) {
  const base = await mkdtemp(join(tmpdir(), 'shelfworn-orca-play-'))
  const sampleRoot = join(base, 'sample')
  const dataDir = join(base, 'data')
  await makeFixture(sampleRoot)
  /** @type {Map<string, any>} */
  const handlers = new Map()
  const stop = registerLocal({
    panels: { handle(name, handler) { handlers.set(name, handler); return { dispose: () => {} } } }
  }, { sampleRoot, dataDir })
  t.after(async () => {
    await stop()
    await rm(base, { recursive: true, force: true })
  })
  /** @param {string} name @param {unknown} input */
  const call = (name, input) => handlers.get(name)(input, { panel: PANEL, signal: zero() })
  const album = (await call('local.library', {})).albums[0]
  const tracks = (await call('local.tracks', { albumId: album.id })).tracks
  return { base, sampleRoot, dataDir, call, album, tracks }
}

/** @param {(name: string, input: unknown) => Promise<any>} call @param {string} trackId @param {number} total @param {Array<{ from: number, length: number }>} log */
function makeFile(call, trackId, total, log) {
  return {
    total,
    read: async (/** @type {number} */ from, size = MAX_TRANSFER_BYTES) => {
      if (from >= total) return new Uint8Array(0)
      const length = Math.min(size, MAX_TRANSFER_BYTES, total - from)
      const answer = await call('local.audio', { trackId, offset: from, length })
      log.push({ from, length })
      return Uint8Array.from(Buffer.from(answer.base64, 'base64'))
    }
  }
}

/** @param {(name: string, input: unknown) => Promise<any>} call @param {string} trackId @param {Buffer} fileBytes */
async function decodeThroughBridge(call, trackId, fileBytes) {
  /** @type {Array<{ from: number, length: number }>} */
  const log = []
  const file = makeFile(call, trackId, fileBytes.length, log)
  const sound = await openSound(file)
  assert.equal(sound.rate, hz)
  assert.equal(sound.channels, 2)
  /** @type {Float32Array[]} */
  const left = []
  /** @type {Float32Array[]} */
  const right = []
  for await (const part of blocks(sound, 0, sound.samples, () => true)) {
    left.push(part[0])
    right.push(part[1] ?? part[0])
  }
  /** @param {Float32Array[]} parts */
  const concat = (parts) => {
    const out = new Float32Array(parts.reduce((n, p) => n + p.length, 0))
    let at = 0
    for (const part of parts) { out.set(part, at); at += part.length }
    return out
  }
  return { sound, log, left: concat(left), right: concat(right) }
}

/** @param {Float32Array} pcm @param {number} position */
function interp(pcm, position) {
  const i = Math.floor(position)
  const f = position - i
  if (i < 0 || i + 1 >= pcm.length) return pcm[Math.max(0, Math.min(pcm.length - 1, i))]
  return pcm[i] * (1 - f) + pcm[i + 1] * f
}

function createReel() {
  const reel = new Reel()
  /** @param {Record<string, unknown>} data */
  const send = (data) => reel.port.onmessage?.(new MessageEvent('message', {
    data: { session: 1, ...('sound' in data ? { at: reel.written } : {}), ...data }
  }))
  send({ start: 1, ahead: 2 })
  const out = [new Float32Array(block), new Float32Array(block)]
  function render(count = 1) {
    for (let i = 0; i < count; i++) {
      out[0].fill(0)
      out[1].fill(0)
      reel.process([], [out])
    }
    return out
  }
  return { reel, send, render }
}

test('openSound/PCM reads audio only through bounded 128 KiB bridge ranges and decodes exactly', async (t) => {
  const { call, tracks, sampleRoot } = await openSample(t)
  const fileBytes = await readFile(join(sampleRoot, 'Fixture Composer', 'Synthetic Study', TRACKS[0].name))
  const { sound, log, left, right } = await decodeThroughBridge(call, tracks[0].id, fileBytes)
  assert.equal(sound.samples, TRACKS[0].seconds * hz)
  assert.equal(left.length, TRACKS[0].seconds * hz)
  assert.equal(log.length > 0, true)
  assert.ok(log.every((entry) => entry.length >= 1 && entry.length <= MAX_TRANSFER_BYTES))
  assert.ok(log.some((entry) => entry.length === MAX_TRANSFER_BYTES), 'full 128 KiB transfers were used')
  const totalAsked = new Set(log.map((entry) => entry.from + entry.length))
  assert.ok(totalAsked.has(fileBytes.length), 'the whole file was read')
  for (let i = 0; i < left.length; i++) {
    assert.equal(left[i], fixturePcm16(i, 1, 0) / 32768, `left sample ${i}`)
    assert.equal(right[i], fixturePcm16(i, 1, 1) / 32768, `right sample ${i}`)
  }
})

test('Reel: plays, scratches both ways on the asymmetric sample, holds silent, releases from the new position', async (t) => {
  const { call, tracks, sampleRoot } = await openSample(t)
  const fileBytes = await readFile(join(sampleRoot, 'Fixture Composer', 'Synthetic Study', TRACKS[0].name))
  const { left: pcmL, right: pcmR } = await decodeThroughBridge(call, tracks[0].id, fileBytes)
  const N = pcmL.length

  let maxPositive = -Infinity
  let minNegative = Infinity
  for (let i = 0; i < N; i++) {
    maxPositive = Math.max(maxPositive, pcmL[i])
    minNegative = Math.min(minNegative, pcmL[i])
  }
  assert.ok(maxPositive > 0.5, `positive peak ${maxPositive}`)
  assert.ok(minNegative > -0.45 && Math.abs(minNegative) < maxPositive * 0.75, `negative peak ${minNegative}`)

  const { reel, send, render } = createReel()
  send({ sound: [pcmL, pcmR] })
  let out = render(100)
  assert.deepEqual(out[0], pcmL.subarray(99 * block, 100 * block))
  assert.deepEqual(out[1], pcmR.subarray(99 * block, 100 * block))
  const playStart = reel.played

  let stamp = 0
  /** @param {number} rate */
  const move = (rate) => {
    stamp += 8
    send({ deltaSeconds: rate * 0.008, atMilliseconds: stamp })
    return render(3)
  }
  send({ grab: true })

  let forwardPosition = 0
  for (const rate of [1, -1]) {
    for (let i = 0; i < 30; i++) move(rate)
    const before = reel.played
    out = move(rate)
    if (rate > 0) {
      assert.ok(reel.played > before, 'forward scratch moves forward')
      forwardPosition = reel.played
      assert.ok(forwardPosition > playStart + 2000)
    } else {
      assert.ok(reel.played < before, 'reverse scratch moves backward')
      assert.ok(reel.played < forwardPosition - 2000)
    }
    assert.ok(Math.abs(reel.rate - rate) < 0.01, `rate ${reel.rate} follows ${rate}`)
    for (let j = 0; j < block; j++) {
      const position = reel.played - (block - j) * reel.rate
      if (position < 1 || position >= N - 2) continue
      assert.ok(Math.abs(out[0][j] - interp(pcmL, position)) < 0.02)
      assert.ok(Math.abs(out[1][j] - interp(pcmR, position)) < 0.02)
    }
  }

  for (let i = 0; i < 30; i++) move(1)
  assert.ok(reel.played > playStart + 4000)

  send({ deltaSeconds: 1 * 0.008, atMilliseconds: stamp += 8 })
  render(3)
  let silentBlocks = 0
  let firstSilent = -1
  for (let i = 0; i < 60; i++) {
    const [l, r] = render()
    const silent = l.every((v) => v === 0) && r.every((v) => v === 0)
    if (silent) {
      if (firstSilent < 0) firstSilent = i
      silentBlocks++
    } else if (firstSilent >= 0) {
      silentBlocks = 0
    }
  }
  assert.ok(firstSilent >= 0 && firstSilent < 20)
  assert.ok(silentBlocks >= 40)
  assert.equal(reel.rate, 0)
  assert.equal(reel.played, reel.cursor)
  const holdPosition = reel.played

  send({ release: true })
  render(800)
  assert.equal(reel.rate, 1)
  const resumeAt = reel.played
  assert.ok(resumeAt > holdPosition)
  assert.ok(Math.abs(resumeAt - holdPosition) > hz * 0.5)
  out = render()
  assert.equal(reel.played, resumeAt + block)
  assert.deepEqual(out[0], pcmL.subarray(resumeAt, resumeAt + block))
  assert.deepEqual(out[1], pcmR.subarray(resumeAt, resumeAt + block))
})

test('release converges back to 1x from a fast backspin and from forward speeds', async (t) => {
  const { call, tracks, sampleRoot } = await openSample(t)
  const fileBytes = await readFile(join(sampleRoot, 'Fixture Composer', 'Synthetic Study', TRACKS[0].name))
  const { left: pcmL, right: pcmR } = await decodeThroughBridge(call, tracks[0].id, fileBytes)
  for (const rate of [-4, 3]) {
    const { reel, send, render } = createReel()
    send({ sound: [pcmL, pcmR] })
    render(10)
    send({ grab: true })
    let stamp = 0
    for (let i = 0; i < 30; i++) {
      send({ deltaSeconds: rate * 0.008, atMilliseconds: stamp += 8 })
      render(3)
    }
    const atRelease = reel.played
    send({ release: true })
    let blocksToCatch = 0
    while (reel.rate !== 1 && blocksToCatch < 1000) {
      render()
      blocksToCatch++
    }
    assert.equal(reel.rate, 1)
    assert.ok(blocksToCatch < 1000)
    const at = reel.played
    const out = render()
    assert.deepEqual(out[0], pcmL.subarray(at, at + block))
    assert.deepEqual(out[1], pcmR.subarray(at, at + block))
    assert.ok(Math.abs(reel.played - atRelease) > 0)
    assert.ok(at > 0 && at < pcmL.length - block)
  }
})

test('cancel, blur (still release), pause settle and a new session leave no stale audio', async (t) => {
  const { call, tracks, sampleRoot } = await openSample(t)
  const fileBytes = await readFile(join(sampleRoot, 'Fixture Composer', 'Synthetic Study', TRACKS[0].name))
  const { left: pcmL, right: pcmR } = await decodeThroughBridge(call, tracks[0].id, fileBytes)

  {
    const { reel, send, render } = createReel()
    send({ sound: [pcmL, pcmR] })
    render(100)
    send({ grab: true })
    let stamp = 0
    for (let i = 0; i < 20; i++) {
      send({ deltaSeconds: -2 * 0.008, atMilliseconds: stamp += 8 })
      render(3)
    }
    const cursorAtBlur = reel.cursor
    const playedAtBlur = reel.played
    send({ release: true, still: true })
    for (let i = 0; i < 30; i++) {
      render()
      if (i < 6) assert.ok(reel.played <= playedAtBlur + 1e-6)
      if (i < 7) assert.ok(reel.played >= cursorAtBlur - 1)
    }
    assert.ok(reel.played > cursorAtBlur)
    render(800)
    assert.equal(reel.rate, 1)
    const at = reel.played
    const out = render()
    assert.deepEqual(out[0], pcmL.subarray(at, at + block))
    assert.deepEqual(out[1], pcmR.subarray(at, at + block))
  }

  {
    const { reel, send, render } = createReel()
    send({ sound: [pcmL, pcmR] })
    render(100)
    send({ grab: true })
    let stamp = 0
    for (let i = 0; i < 16; i++) {
      send({ deltaSeconds: -3 * 0.008, atMilliseconds: stamp += 8 })
      render(3)
    }
    send({ settle: true })
    assert.equal(reel.rate, 1)
    assert.equal(reel.held, false)
    const at = Math.round(reel.played)
    const out = render()
    assert.deepEqual(out[0], pcmL.subarray(at, at + block))
    assert.deepEqual(out[1], pcmR.subarray(at, at + block))
  }

  {
    const { reel, send, render } = createReel()
    send({ sound: [pcmL, pcmR] })
    render(40)
    send({ start: 2, ahead: 2 })
    send({ session: 1, at: 0, sound: [new Float32Array(hz).fill(0.9), new Float32Array(hz).fill(0.9)] })
    const empty = render(4)
    assert.ok(empty[0].every((v) => v === 0) && empty[1].every((v) => v === 0))
    assert.equal(reel.written, 0)
    const fresh = new Float32Array(hz).fill(0.25)
    send({ session: 2, at: 0, sound: [fresh, fresh] })
    const out = render()
    assert.ok(out[0].every((v) => v === 0.25))
  }
})
