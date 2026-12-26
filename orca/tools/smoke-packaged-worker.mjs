// Smoke-test a staged Orca plugin worker (plugin/worker/main.mjs) using only
// its staged synthetic sample album, with no fixture environment overrides set.
// Read-only except for the worker's own temporary data root, verified clean on exit.
// SPDX-License-Identifier: GPL-3.0-or-later
// Usage: node orca/tools/smoke-packaged-worker.mjs <staged/plugin>

import assert from 'node:assert/strict'
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const pluginDir = resolve(process.argv[2] ?? '')
if (!process.argv[2]) throw new Error('usage: node orca/tools/smoke-packaged-worker.mjs <staged/plugin>')
const fixtureDir = join(pluginDir, 'fixtures', 'synthetic-album')
const isolatedConfigDir = await mkdtemp(join(tmpdir(), 'shelfworn-orca-smoke-cfg-'))

const savedEnv = {
  fixture: process.env.SHELFWORN_LOCAL_FIXTURE,
  data: process.env.SHELFWORN_LOCAL_DATA,
  config: process.env.SHELFWORN_LOCAL_CONFIG_DIR
}
delete process.env.SHELFWORN_LOCAL_FIXTURE
delete process.env.SHELFWORN_LOCAL_DATA
process.env.SHELFWORN_LOCAL_CONFIG_DIR = isolatedConfigDir

const ownedBefore = new Set((await readdir(tmpdir())).filter((name) => name.startsWith('shelfworn-orca-local-')))
const { default: activate, deactivate } = await import(pathToFileURL(join(pluginDir, 'worker', 'main.mjs')).href)

/** @type {Map<string, (input: any, ctx: any) => Promise<any>>} */
const handlers = new Map()
/** @type {string[]} */
const called = []
const orca = {
  panels: {
    /** @param {string} name @param {(input: any, ctx: any) => Promise<any>} handler */
    handle(name, handler) {
      handlers.set(name, handler)
      return { dispose: () => handlers.delete(name) }
    }
  }
}
activate(orca)
const panel = { id: 'smoke-panel', surface: 'panel', contributionId: 'local-library' }
/** @param {string} name @param {any} input */
const call = (name, input) => {
  called.push(name)
  const handler = handlers.get(name)
  assert.ok(handler, `missing handler ${name}`)
  return handler(input, { panel, signal: new AbortController().signal })
}
try {
  const cfg = await call('local.config', {})
  assert.equal(cfg.mode, 'sample')
  assert.equal(cfg.status, 'ready')
  const library = await call('local.library', {})
  assert.equal(library.configured, true)
  assert.equal(library.albums.length, 1)
  const album = library.albums[0]
  const tracks = (await call('local.tracks', { albumId: album.id })).tracks
  assert.equal(tracks.length, 3)
  const first = tracks[0]
  const original = await readFile(join(fixtureDir, 'Fixture Composer', 'Synthetic Study', '01 - Asymmetric Sweep.wav'))
  const offset = 131072
  const length = Math.min(4096, original.length - offset)
  const answer = await call('local.audio', { trackId: first.id, offset, length })
  const bytes = Buffer.from(answer.base64, 'base64')
  assert.deepEqual(bytes, original.subarray(offset, offset + length))
  assert.equal(answer.total, original.length)
  const cover = await call('local.cover', { albumId: album.id })
  assert.ok(cover.dataUrl.startsWith('data:image/png;base64,'))
  assert.equal(called.some((name) => ['snapshot', 'wait', 'artwork', 'select', 'control'].includes(name)), false)
  const ownedNow = (await readdir(tmpdir())).filter((name) => name.startsWith('shelfworn-orca-local-') && !ownedBefore.has(name))
  console.log(JSON.stringify({
    pluginDir,
    bundledSampleDir: fixtureDir,
    configMode: cfg.mode,
    album: { id: album.id, title: album.title, artist: album.artist, tracks: album.tracks, hasCover: album.hasCover },
    trackIds: tracks.map((/** @type {{ id: string }} */ track) => track.id),
    boundedRead: { offset, length, total: answer.total, exact: true },
    coverBytes: cover.bytes,
    handlersCalled: called,
    nativeWindowsSessionHandlersCalled: 0,
    ownedDataDirsCreatedOutsideSample: ownedNow.length
  }, null, 2))
} finally {
  await deactivate()
  await rm(isolatedConfigDir, { recursive: true, force: true })
  if (savedEnv.fixture !== undefined) process.env.SHELFWORN_LOCAL_FIXTURE = savedEnv.fixture
  if (savedEnv.data !== undefined) process.env.SHELFWORN_LOCAL_DATA = savedEnv.data
  if (savedEnv.config !== undefined) process.env.SHELFWORN_LOCAL_CONFIG_DIR = savedEnv.config
  else delete process.env.SHELFWORN_LOCAL_CONFIG_DIR
}
const ownedAfter = (await readdir(tmpdir())).filter((name) => name.startsWith('shelfworn-orca-local-') && !ownedBefore.has(name))
assert.equal(ownedAfter.length, 0, 'the owned temporary data root is removed on deactivate')
console.log(JSON.stringify({ ownedDataDirsRemainingAfterDeactivate: ownedAfter.length }))
