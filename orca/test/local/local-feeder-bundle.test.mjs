// SPDX-License-Identifier: GPL-3.0-or-later
// End-to-end offline harness for the built orca/panel/feeder-worker.js bundle
// against the deterministic synthetic sample album.

import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { createLocalBridge } from '../../panel/src/local/bridge.js'
import { registerLocal } from '../../worker/local-bridge.mjs'
import { makeFixture, TRACKS, fixturePcm16 } from '../../tools/make-fixture.mjs'
import { BLOCK, createBuiltFeederHarness, HZ, startTrack, wait } from '../helpers/built-feeder-harness.mjs'

const PANEL = { id: 'built-feeder-panel', surface: 'panel', contributionId: 'local-library' }
const zero = () => new AbortController().signal

test('built feeder-worker.js pulls bounded ranges through the local bridge and feeds upstream Reel', { timeout: 30_000 }, async (t) => {
  const base = await mkdtemp(join(tmpdir(), 'shelfworn-orca-feeder-'))
  const sampleRoot = join(base, 'sample')
  await makeFixture(sampleRoot)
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
  const fileBytes = await readFile(join(sampleRoot, 'Fixture Composer', 'Synthetic Study', TRACKS[0].name))

  const env = await createBuiltFeederHarness(t)
  const run = await startTrack(env, { bridge, trackId: track.id })
  await run.waitForFrames(HZ)

  assert.ok(run.audioRequests.length > 0)
  assert.ok(run.audioRequests.every((entry) => entry.length >= 1 && entry.length <= 128 * 1024))
  assert.ok(run.audioRequests.some((entry) => entry.length === 128 * 1024))
  assert.ok(run.audioRequests.every((entry) => entry.offset >= 0 && entry.offset + entry.length <= fileBytes.length))

  const out = [new Float32Array(BLOCK), new Float32Array(BLOCK)]
  for (let i = 0; i < 100; i++) {
    out[0].fill(0)
    out[1].fill(0)
    run.reel.process([], [out])
  }
  for (let i = 0; i < BLOCK; i++) {
    const at = 99 * BLOCK + i
    assert.equal(out[0][i], fixturePcm16(at, 1, 0) / 32768, `left sample ${at}`)
    assert.equal(out[1][i], fixturePcm16(at, 1, 1) / 32768, `right sample ${at}`)
  }
  assert.ok(run.receivedByReel.some((message) => message.at === 0 && message.sound))

  run.quit()
  await wait(50)
  run.close()
})
