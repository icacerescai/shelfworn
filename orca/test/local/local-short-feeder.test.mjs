// SPDX-License-Identifier: GPL-3.0-or-later
// Regression: a short WAV (under 128 KiB) and a final chunk crossing EOF through
// the built feeder worker, bounded bridge and upstream Reel.

import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { createLocalBridge } from '../../panel/src/local/bridge.js'
import { registerLocal } from '../../worker/local-bridge.mjs'
import { wavBytes } from '../../tools/make-fixture.mjs'
import { BLOCK, createBuiltFeederHarness, HZ, startTrack, wait } from '../helpers/built-feeder-harness.mjs'

const PANEL = { id: 'short-feeder-panel', surface: 'panel', contributionId: 'local-library' }
const zero = () => new AbortController().signal

test('built feeder-worker.js plays a short WAV under 128 KiB with an EOF-clamped body', { timeout: 30_000 }, async (t) => {
  const base = await mkdtemp(join(tmpdir(), 'shelfworn-orca-short-feeder-'))
  const sampleRoot = join(base, 'sample')
  const albumDir = join(sampleRoot, 'Fixture Composer', 'Short Study')
  await mkdir(albumDir, { recursive: true })
  const shortBytes = wavBytes(0.3, 5)
  assert.ok(shortBytes.length < 128 * 1024)
  await writeFile(join(albumDir, '01 - Short Tone.wav'), shortBytes)

  /** @type {Map<string, any>} */
  const handlers = new Map()
  const stop = registerLocal({
    panels: { handle(name, handler) { handlers.set(name, handler); return { dispose: () => {} } } }
  }, { sampleRoot, dataDir: join(base, 'data') })
  t.after(async () => {
    await stop()
    await rm(base, { recursive: true, force: true })
  })
  /** @param {string} name @param {unknown} input */
  const handler = (name, input) => handlers.get(name)(input, { panel: PANEL, signal: zero() })
  const bridge = createLocalBridge((name, input) => handler(name, input))
  const album = (await bridge.library()).albums[0]
  const track = (await bridge.tracks(album.id))[0]
  assert.equal(track.title, 'Short Tone')

  const env = await createBuiltFeederHarness(t)
  const run = await startTrack(env, { bridge, trackId: track.id })
  const frames = Math.round(0.3 * HZ)
  await run.waitForFrames(frames)

  assert.equal(run.audioRequests.length, 1)
  assert.equal(run.audioRequests[0].offset, 0)
  assert.equal(run.audioRequests[0].length, 128 * 1024)
  assert.ok(run.audioRequests.every((entry) => entry.length <= 128 * 1024))

  const out = [new Float32Array(BLOCK), new Float32Array(BLOCK)]
  for (let i = 0; i < 100; i++) {
    out[0].fill(0)
    out[1].fill(0)
    run.reel.process([], [out])
  }
  assert.equal(run.reel.played, 100 * BLOCK)
  assert.ok(run.receivedByReel.some((message) => message.at === 0 && message.sound))

  run.quit()
  await wait(50)
  run.close()
})
