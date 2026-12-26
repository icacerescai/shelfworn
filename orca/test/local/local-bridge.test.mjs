// SPDX-License-Identifier: GPL-3.0-or-later
// Verifies the bounded, read-only local library bridge: exact byte transfer,
// confinement after link resolution, JSON and rate limits, and isolation from
// the native Windows-session (SMTC) helper.

import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, readdir, readFile, realpath, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, relative } from 'node:path'
import { test } from 'node:test'
import { registerLocal, MAX_RESPONSE_BYTES } from '../../worker/local-bridge.mjs'
import { bundledSampleRoot, createLocalLibrary, isWithin, libraryConfigFromEnv, MAX_TRANSFER_BYTES } from '../../worker/local-library.mjs'
import { makeFixture, TRACKS, wavBytes } from '../../tools/make-fixture.mjs'

const PANEL = { id: 'local-panel-1', surface: 'panel', contributionId: 'local-library' }
const zero = () => new AbortController().signal
/** @param {Buffer} bytes */
const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex')

/** @param {string} prefix */
async function makeTemp(prefix) {
  return mkdtemp(join(tmpdir(), prefix))
}

/** @param {any} t @param {Record<string, any>} [extra] */
async function setup(t, extra = {}) {
  const base = await makeTemp('shelfworn-orca-bridge-')
  const sampleRoot = join(base, 'sample')
  const dataDir = join(base, 'data')
  const made = await makeFixture(sampleRoot)
  /** @type {Map<string, any>} */
  const handlers = new Map()
  const stop = registerLocal({
    panels: {
      handle(name, handler) {
        handlers.set(name, handler)
        return { dispose: () => handlers.delete(name) }
      }
    }
  }, { sampleRoot, dataDir, ...extra })
  t.after(async () => {
    await stop()
    await rm(base, { recursive: true, force: true })
  })
  /** @param {string} name @param {unknown} input */
  const call = (name, input, panel = PANEL, signal = zero()) => handlers.get(name)(input, { panel, signal })
  const library = await call('local.library', {})
  const album = library.albums[0]
  const tracksResult = await call('local.tracks', { albumId: album.id })
  return { base, sampleRoot, dataDir, made, handlers, call, library, album, tracks: tracksResult.tracks, stop }
}

/** @param {string} text */
function decode(text) {
  return Buffer.from(text, 'base64')
}

/** @param {string} directory @param {string[]} files */
function snapshotDir(directory, files) {
  return Promise.all(files.map(async (file) => {
    const bytes = await readFile(file)
    return [relative(directory, file), bytes.length, sha256(bytes)]
  }))
}

test('browse: only the explicit library root is scanned and scoped IDs carry no paths', async (t) => {
  const base = await makeTemp('shelfworn-orca-decoy-')
  t.after(() => rm(base, { recursive: true, force: true }))
  const sampleRoot = join(base, 'sample')
  const outside = join(base, 'outside', 'Other', 'Album')
  await mkdir(outside, { recursive: true })
  await writeFile(join(outside, '01 - Decoy.wav'), wavBytes(1, 9))
  await makeFixture(sampleRoot)
  const dataDir = join(base, 'data')
  /** @type {Map<string, any>} */
  const handlers = new Map()
  const stop = registerLocal({
    panels: { handle(name, handler) { handlers.set(name, handler); return { dispose: () => {} } } }
  }, { sampleRoot, dataDir })
  t.after(stop)
  /** @param {string} name @param {unknown} input */
  const call = (name, input) => handlers.get(name)(input, { panel: PANEL, signal: zero() })

  const albumDir = join(sampleRoot, 'Fixture Composer', 'Synthetic Study')
  const before = await snapshotDir(sampleRoot, (await readdir(albumDir)).map((name) => join(albumDir, name)))
  const listed = await call('local.library', {})
  assert.equal(listed.configured, true)
  assert.equal(listed.albums.length, 1)
  const album = listed.albums[0]
  assert.deepEqual(Object.keys(album).sort(), ['artist', 'discs', 'hasCover', 'id', 'title', 'tracks', 'year'])
  assert.equal(album.title, 'Synthetic Study')
  assert.equal(album.artist, 'Fixture Composer')
  assert.equal(album.tracks, 3)
  assert.equal(album.hasCover, true)
  assert.match(album.id, /^l[A-Za-z0-9_-]{12}$/u)
  const serializedLibrary = JSON.stringify(listed)
  assert.equal(serializedLibrary.includes(sampleRoot), false, 'no library path in library answer')
  assert.equal(serializedLibrary.includes('Decoy'), false, 'outside folder was not scanned')

  const listedTracks = await call('local.tracks', { albumId: album.id })
  assert.equal(listedTracks.albumId, album.id)
  assert.deepEqual(listedTracks.tracks.map((/** @type {any} */ track) => [track.number, track.title, track.codec, track.trouble]), [
    [1, 'Asymmetric Sweep', 'WAV', null],
    [2, 'Reverse Counter', 'WAV', null],
    [3, 'Hold Tone', 'WAV', null]
  ])
  for (const track of listedTracks.tracks) {
    assert.match(track.id, /^t[A-Za-z0-9_-]{12}$/u)
    assert.equal(Object.hasOwn(track, 'file'), false)
    assert.equal(Object.hasOwn(track, 'path'), false)
  }
  assert.equal(JSON.stringify(listedTracks).includes(sampleRoot), false)

  // The library index lives in the separate data root, never in the music folder.
  const dataFiles = await readdir(dataDir)
  assert.ok(dataFiles.includes('library.json'))
  assert.ok(dataFiles.includes('settings.json'))
  assert.deepEqual(await snapshotDir(sampleRoot, (await readdir(albumDir)).map((name) => join(albumDir, name))), before)
  assert.equal(isWithin(await realpath(sampleRoot), await realpath(dataDir)), false)
})

test('cover: original cover bytes are returned as a bounded PNG data URL and missing art stays null', async (t) => {
  const { call, album, sampleRoot } = await setup(t)
  const cover = await call('local.cover', { albumId: album.id })
  assert.equal(cover.albumId, album.id)
  assert.equal(cover.mime, 'image/png')
  assert.ok(cover.dataUrl.startsWith('data:image/png;base64,'))
  const expected = await readFile(join(sampleRoot, 'Fixture Composer', 'Synthetic Study', 'cover.png'))
  assert.deepEqual(decode(cover.dataUrl.split(',')[1]), expected)
  assert.equal(cover.bytes, expected.length)
  assert.ok(cover.dataUrl.length < 512 * 1024)
  await assert.rejects(call('local.cover', { albumId: 'lAAAAAAAAAAAA' }), { code: 'invalid_params', message: 'unknown_album' })
  await assert.rejects(call('local.cover', { albumId: '../cover.png' }), { code: 'invalid_params' })

  const base = await makeTemp('shelfworn-orca-nocover-')
  t.after(() => rm(base, { recursive: true, force: true }))
  const noCoverRoot = join(base, 'sample')
  const albumDir = join(noCoverRoot, 'Fixture Composer', 'No Cover Study')
  await mkdir(albumDir, { recursive: true })
  await writeFile(join(albumDir, '01 - Plain.wav'), wavBytes(1, 4))
  /** @type {Map<string, any>} */
  const handlers = new Map()
  const stop = registerLocal({
    panels: { handle(name, handler) { handlers.set(name, handler); return { dispose: () => {} } } }
  }, { sampleRoot: noCoverRoot, dataDir: join(base, 'data') })
  t.after(stop)
  /** @param {string} name @param {unknown} input */
  const plainCall = (name, input) => handlers.get(name)(input, { panel: PANEL, signal: zero() })
  const listed = await plainCall('local.library', {})
  assert.equal(listed.albums.length, 1)
  assert.equal(listed.albums[0].hasCover, false)
  assert.deepEqual(await plainCall('local.cover', { albumId: listed.albums[0].id }), {
    albumId: listed.albums[0].id, dataUrl: null, mime: null, bytes: 0
  })
})

test('audio: exact byte transfer in bounded ranges, at most 128 KiB of binary per answer', async (t) => {
  const { call, tracks, sampleRoot } = await setup(t)
  const dir = join(sampleRoot, 'Fixture Composer', 'Synthetic Study')
  let sawFullTransfer = false
  for (const [index, track] of tracks.entries()) {
    const original = await readFile(join(dir, TRACKS[index].name))
    const assembled = []
    let offset = 0
    while (offset < original.length) {
      const length = Math.min(MAX_TRANSFER_BYTES, original.length - offset)
      const answer = await call('local.audio', { trackId: track.id, offset, length })
      assert.equal(answer.trackId, track.id)
      assert.equal(answer.offset, offset)
      assert.equal(answer.length, length)
      assert.equal(answer.total, original.length)
      assert.ok(answer.base64.length <= 4 * Math.ceil(MAX_TRANSFER_BYTES / 3))
      assert.ok(Buffer.byteLength(JSON.stringify(answer), 'utf8') <= MAX_RESPONSE_BYTES)
      if (length === MAX_TRANSFER_BYTES) sawFullTransfer = true
      const bytes = decode(answer.base64)
      assert.deepEqual(bytes, original.subarray(offset, offset + length))
      assembled.push(bytes)
      offset += length
    }
    assert.deepEqual(Buffer.concat(assembled), original)
  }
  assert.ok(sawFullTransfer, 'sample is large enough to exercise a full 128 KiB transfer')

  const original = await readFile(join(dir, TRACKS[0].name))
  const mid = await call('local.audio', { trackId: tracks[0].id, offset: 12345, length: 777 })
  assert.deepEqual(decode(mid.base64), original.subarray(12345, 12345 + 777))
  const tailOffset = original.length - 9
  const tail = await call('local.audio', { trackId: tracks[0].id, offset: tailOffset, length: 9 })
  assert.deepEqual(decode(tail.base64), original.subarray(tailOffset))
  assert.equal(tail.length, 9)
  assert.equal(tail.requestedLength, 9)
})

test('audio: final chunk crossing EOF is clamped to a safe short body; invalid start and oversized request still reject', async (t) => {
  const { call, tracks, sampleRoot } = await setup(t)
  const dir = join(sampleRoot, 'Fixture Composer', 'Synthetic Study')
  const original = await readFile(join(dir, TRACKS[0].name))
  const trackId = tracks[0].id

  const offset = original.length - 1000
  const crossing = await call('local.audio', { trackId, offset, length: 4096 })
  assert.equal(crossing.offset, offset)
  assert.equal(crossing.requestedLength, 4096)
  assert.equal(crossing.length, 1000)
  assert.equal(crossing.total, original.length)
  assert.deepEqual(decode(crossing.base64), original.subarray(offset))

  const last = await call('local.audio', { trackId, offset: original.length - 1, length: MAX_TRANSFER_BYTES })
  assert.equal(last.length, 1)
  assert.deepEqual(decode(last.base64), original.subarray(original.length - 1))

  await assert.rejects(call('local.audio', { trackId, offset: original.length, length: 1 }), { code: 'invalid_params', message: 'range_out_of_bounds' })
  await assert.rejects(call('local.audio', { trackId, offset: original.length + 10, length: 1 }), { code: 'invalid_params', message: 'range_out_of_bounds' })
  await assert.rejects(call('local.audio', { trackId, offset: 0, length: MAX_TRANSFER_BYTES + 1 }), { code: 'invalid_params', message: 'range_too_large' })
})

test('audio: a short WAV under 128 KiB is listed and served in one short final body', async (t) => {
  const base = await makeTemp('shelfworn-orca-short-')
  t.after(() => rm(base, { recursive: true, force: true }))
  const sampleRoot = join(base, 'sample')
  const albumDir = join(sampleRoot, 'Fixture Composer', 'Short Study')
  await mkdir(albumDir, { recursive: true })
  const shortBytes = wavBytes(0.3, 5)
  assert.ok(shortBytes.length < MAX_TRANSFER_BYTES)
  await writeFile(join(albumDir, '01 - Short Tone.wav'), shortBytes)
  /** @type {Map<string, any>} */
  const handlers = new Map()
  const stop = registerLocal({
    panels: { handle(name, handler) { handlers.set(name, handler); return { dispose: () => {} } } }
  }, { sampleRoot, dataDir: join(base, 'data') })
  t.after(stop)
  /** @param {string} name @param {unknown} input */
  const call = (name, input) => handlers.get(name)(input, { panel: PANEL, signal: zero() })
  const library = await call('local.library', {})
  const album = library.albums[0]
  assert.equal(album.title, 'Short Study')
  const track = (await call('local.tracks', { albumId: album.id })).tracks[0]
  const answer = await call('local.audio', { trackId: track.id, offset: 0, length: MAX_TRANSFER_BYTES })
  assert.equal(answer.total, shortBytes.length)
  assert.equal(answer.requestedLength, MAX_TRANSFER_BYTES)
  assert.equal(answer.length, shortBytes.length)
  assert.deepEqual(decode(answer.base64), shortBytes)
  const second = await call('local.audio', { trackId: track.id, offset: 57000, length: 4096 })
  assert.equal(second.length, shortBytes.length - 57000)
  assert.deepEqual(decode(second.base64), shortBytes.subarray(57000))
})

test('audio: unknown IDs, malformed input, oversized JSON and out-of-range requests are rejected', async (t) => {
  const { call, tracks } = await setup(t)
  const trackId = tracks[0].id
  /** @param {unknown} input */
  const reject = (input, expected = 'invalid_params', panel = PANEL) => assert.rejects(call('local.audio', input, panel), { code: expected })

  await reject({ trackId: 'tAAAAAAAAAAAA', offset: 0, length: 10 })
  await reject({ trackId: '../secret.wav', offset: 0, length: 10 })
  await reject({ trackId: trackId.toUpperCase(), offset: 0, length: 10 })
  await reject({ trackId, offset: 0, length: 0 })
  await reject({ trackId, offset: 0, length: MAX_TRANSFER_BYTES + 1 })
  await reject({ trackId, offset: -1, length: 10 })
  await reject({ trackId, offset: 1.5, length: 10 })
  await reject({ trackId, offset: 0, length: 10.5 })
  await reject({ trackId, offset: 0 })
  await reject({ trackId, offset: 0, length: 10, extra: true })
  await reject({ trackId: 't'.repeat(70_000), offset: 0, length: 10 })
  const total = (await call('local.audio', { trackId, offset: 0, length: 4 })).total
  await reject({ trackId, offset: total, length: 1 })

  await assert.rejects(call('local.tracks', { albumId: 'lAAAAAAAAAAAA' }), { code: 'invalid_params', message: 'unknown_album' })
  await assert.rejects(call('local.tracks', { albumId: 'C:\\Windows\\win.ini' }), { code: 'invalid_params' })
  await assert.rejects(call('local.library', { path: 'C:\\' }), { code: 'invalid_params' })

  await reject({ trackId, offset: 0, length: 4 }, 'not_permitted', { id: 'x', surface: 'panel', contributionId: 'now-playing' })
  await reject({ trackId, offset: 0, length: 4 }, 'not_permitted', { id: 'x', surface: 'worker', contributionId: 'local-library' })
  await reject({ trackId, offset: 0, length: 4 }, 'not_permitted', { id: '', surface: 'panel', contributionId: 'local-library' })
})

test('confinement: links out of the library are not indexed or served, and the bridge rechecks the resolved path', async (t) => {
  const base = await makeTemp('shelfworn-orca-links-')
  t.after(() => rm(base, { recursive: true, force: true }))
  const sampleRoot = join(base, 'sample')
  const outside = join(base, 'outside')
  await makeFixture(sampleRoot)
  await mkdir(join(outside, 'Secret Album'), { recursive: true })
  const secret = wavBytes(1, 7)
  await writeFile(join(outside, 'Secret Album', '01 - Secret.wav'), secret)
  await symlink(outside, join(sampleRoot, 'linked-out'), process.platform === 'win32' ? 'junction' : 'dir')
  let fileLinkMade = false
  try {
    await symlink(join(outside, 'Secret Album', '01 - Secret.wav'), join(sampleRoot, 'Fixture Composer', 'Synthetic Study', '99 - Linked.wav'))
    fileLinkMade = true
  } catch {
    // Creating file symlinks can require a Windows privilege; the junction test still applies.
  }
  /** @type {Map<string, any>} */
  const handlers = new Map()
  const stop = registerLocal({
    panels: { handle(name, handler) { handlers.set(name, handler); return { dispose: () => {} } } }
  }, { sampleRoot, dataDir: join(base, 'data') })
  t.after(stop)
  /** @param {string} name @param {unknown} input */
  const call = (name, input) => handlers.get(name)(input, { panel: PANEL, signal: zero() })
  const listed = await call('local.library', {})
  assert.deepEqual(listed.albums.map((/** @type {any} */ album) => album.title), ['Synthetic Study'])
  const tracks = (await call('local.tracks', { albumId: listed.albums[0].id })).tracks
  assert.equal(tracks.length, 3, fileLinkMade ? 'a linked file outside the root is skipped' : 'only library files are indexed')
  assert.equal(JSON.stringify(listed).includes('Secret'), false)

  const realRoot = await realpath(sampleRoot)
  const realOutside = await realpath(outside)
  assert.equal(isWithin(realRoot, realOutside), false)
  assert.equal(isWithin(realRoot, join(realRoot, 'Fixture Composer')), true)
  for (const track of tracks) {
    const answer = await call('local.audio', { trackId: track.id, offset: 0, length: Math.min(4096, 512) })
    assert.equal(decode(answer.base64).equals(secret), false)
  }
})

test('a library whose record resolves outside the root is refused at read time', async (t) => {
  const base = await makeTemp('shelfworn-orca-escape-')
  t.after(() => rm(base, { recursive: true, force: true }))
  const sampleRoot = join(base, 'sample')
  await makeFixture(sampleRoot)
  const outsideFile = join(base, 'outside.wav')
  await writeFile(outsideFile, wavBytes(1, 3))
  const fakeOpenLibrary = /** @type {any} */ (async () => ({
    albums: [{ id: 'lAAAAAAAAAAAA', title: 'Fake', artist: 'Fake', year: null, tracks: 1, discs: 1, hasCover: false }],
    setFolders: async () => {}, setOnline: async () => {}, refresh: async () => {},
    status: () => ({ phase: 'ready' }),
    tracks: () => [{ id: 'tAAAAAAAAAAAA', title: 'Escape', seconds: 1, codec: 'WAV', disc: 1, number: 1, trouble: null }],
    cover: async () => null,
    audio: async () => ({ path: outsideFile, size: 1, type: 'audio/wav', missing: null })
  }))
  const lib = await createLocalLibrary({ sampleRoot, dataDir: join(base, 'data'), openLibrary: fakeOpenLibrary })
  await assert.rejects(lib.readRange('tAAAAAAAAAAAA', 0, 4), { code: 'invalid_params', message: 'path_escape' })
  await assert.rejects(lib.audio('tAAAAAAAAAAAA'), { code: 'invalid_params', message: 'path_escape' })
})

test('a cover whose path cannot be pre-checked fails closed to null', async (t) => {
  const base = await makeTemp('shelfworn-orca-cover-fail-')
  t.after(() => rm(base, { recursive: true, force: true }))
  const sampleRoot = join(base, 'sample')
  await makeFixture(sampleRoot)
  let coverReads = 0
  const fakeOpenLibrary = /** @type {any} */ (async () => ({
    albums: [{ id: 'lAAAAAAAAAAAA', title: 'Fake', artist: 'Fake', year: null, tracks: 1, discs: 1, hasCover: true }],
    setFolders: async () => {}, setOnline: async () => {}, refresh: async () => {},
    status: () => ({ phase: 'ready' }),
    tracks: () => [{ id: 'tAAAAAAAAAAAA', title: 'Track', seconds: 1, codec: 'WAV', disc: 1, number: 1, trouble: null }],
    cover: async () => { coverReads++; return { bytes: Buffer.from([1]), type: 'image/png' } },
    audio: async () => null
  }))
  const lib = await createLocalLibrary({ sampleRoot, dataDir: join(base, 'data'), openLibrary: fakeOpenLibrary })
  const listed = await lib.albums()
  assert.equal(listed[0].hasCover, true)
  assert.equal(await lib.cover('lAAAAAAAAAAAA'), null)
  assert.equal(coverReads, 0)
})

test('library configuration separates the data root from the library root and cleans owned temp dirs', async (t) => {
  const base = await makeTemp('shelfworn-orca-config-')
  t.after(() => rm(base, { recursive: true, force: true }))
  const fallback = libraryConfigFromEnv({})
  assert.equal(fallback.sampleRoot, bundledSampleRoot())
  assert.equal(fallback.dataDir, null)
  assert.equal(fallback.ownsDataDir, true)

  const sampleRoot = join(base, 'sample')
  await makeFixture(sampleRoot)
  await assert.rejects(createLocalLibrary({ sampleRoot, dataDir: join(sampleRoot, 'nested-index') }), { code: 'unavailable', message: 'data_dir_inside_library' })
  const computed = libraryConfigFromEnv({ SHELFWORN_LOCAL_FIXTURE: sampleRoot, SHELFWORN_LOCAL_DATA: join(base, 'data') })
  assert.equal(computed.sampleRoot, sampleRoot)
  assert.equal(computed.dataDir, join(base, 'data'))
  assert.equal(computed.ownsDataDir, false)

  const owned = await createLocalLibrary({ sampleRoot })
  assert.ok(owned.dataDir.startsWith(tmpdir()))
  assert.equal(isWithin(await realpath(sampleRoot), await realpath(owned.dataDir)), false)
  await writeFile(join(owned.dataDir, 'owned-sentinel.txt'), 'x')
  await owned.dispose()
  await assert.rejects(readFile(join(owned.dataDir, 'owned-sentinel.txt')), { code: 'ENOENT' })

  const keptDir = join(base, 'kept-data')
  const kept = await createLocalLibrary({ sampleRoot, dataDir: keptDir })
  await writeFile(join(kept.dataDir, 'kept-sentinel.txt'), 'x')
  await kept.dispose()
  assert.equal(await readFile(join(keptDir, 'kept-sentinel.txt'), 'utf8'), 'x')
})

test('bad library configuration is reported as empty without crashing activation', async (t) => {
  let unhandled = 0
  const onUnhandled = () => { unhandled++ }
  process.on('unhandledRejection', onUnhandled)
  t.after(() => process.off('unhandledRejection', onUnhandled))
  /** @type {Map<string, any>} */
  const handlers = new Map()
  const stop = registerLocal({
    panels: { handle(name, handler) { handlers.set(name, handler); return { dispose: () => {} } } }
  }, { sampleRoot: join(tmpdir(), 'shelfworn-orca-does-not-exist-' + Date.now()), dataDir: null })
  t.after(stop)
  assert.deepEqual([...handlers.keys()].sort(), [
    'local.audio', 'local.config', 'local.cover', 'local.library',
    'local.pickFolder', 'local.resetFolder', 'local.setFolder', 'local.tracks'
  ])
  /** @param {string} name @param {unknown} input */
  const call = (name, input) => handlers.get(name)(input, { panel: PANEL, signal: zero() })
  await new Promise((resolveTick) => setTimeout(resolveTick, 30))
  assert.deepEqual(await call('local.library', {}), { configured: false, albums: [] })
  await assert.rejects(call('local.tracks', { albumId: 'lAAAAAAAAAAAA' }), { code: 'unavailable' })
  await assert.rejects(call('local.cover', { albumId: 'lAAAAAAAAAAAA' }), { code: 'unavailable' })
  await assert.rejects(call('local.audio', { trackId: 'tAAAAAAAAAAAA', offset: 0, length: 4 }), { code: 'unavailable' })
  assert.equal(unhandled, 0)
})

test('rate limits bound repeated requests and recover after the window', async (t) => {
  let clock = 1000
  const base = await makeTemp('shelfworn-orca-rate-')
  t.after(() => rm(base, { recursive: true, force: true }))
  const sampleRoot = join(base, 'sample')
  await makeFixture(sampleRoot)
  /** @type {Map<string, any>} */
  const handlers = new Map()
  const stop = registerLocal({
    panels: { handle(name, handler) { handlers.set(name, handler); return { dispose: () => {} } } }
  }, { sampleRoot, dataDir: join(base, 'data'), maxRequests: 3, windowMs: 100, now: () => clock })
  t.after(stop)
  /** @param {string} name @param {unknown} input */
  const call = (name, input, panel = PANEL) => handlers.get(name)(input, { panel, signal: zero() })
  const library = await call('local.library', {})
  const trackId = (await call('local.tracks', { albumId: library.albums[0].id })).tracks[0].id
  await call('local.audio', { trackId, offset: 0, length: 4 })
  await assert.rejects(call('local.audio', { trackId, offset: 0, length: 4 }), { code: 'rate_limited' })
  clock += 101
  const answer = await call('local.audio', { trackId, offset: 0, length: 4 })
  assert.equal(answer.length, 4)
  const otherPanel = { id: 'local-panel-2', surface: 'panel', contributionId: 'local-library' }
  assert.equal((await call('local.audio', { trackId, offset: 0, length: 4 }, otherPanel)).length, 4)
})

test('in-flight limit rejects overlapping reads without weakening byte checks', async (t) => {
  /** @type {() => void} */
  let release = () => {}
  const gate = new Promise((/** @type {(value?: void) => void} */ resolve) => { release = resolve })
  const fakeLibrary = {
    configured: true,
    albums: async () => [{ id: 'lAAAAAAAAAAAA', title: 'Fake', artist: 'Fake', year: null, tracks: 1, discs: 1, hasCover: false }],
    tracks: async () => [{ id: 'tAAAAAAAAAAAA', title: 'Fake', seconds: 1, codec: 'WAV', disc: 1, number: 1, trouble: null }],
    cover: async () => null,
    readRange: async () => { await gate; return { bytes: Buffer.alloc(4), total: 10, offset: 0, length: 4, requestedLength: 4 } }
  }
  /** @type {Map<string, any>} */
  const handlers = new Map()
  const stop = registerLocal({
    panels: { handle(name, handler) { handlers.set(name, handler); return { dispose: () => {} } } }
  }, { library: fakeLibrary, maxInFlight: 1 })
  t.after(stop)
  /** @param {unknown} input */
  const call = (input) => handlers.get('local.audio')(input, { panel: PANEL, signal: zero() })
  const first = call({ trackId: 'tAAAAAAAAAAAA', offset: 0, length: 4 })
  await assert.rejects(call({ trackId: 'tAAAAAAAAAAAA', offset: 0, length: 4 }), { code: 'rate_limited' })
  release()
  assert.equal((await first).length, 4)
})

test('unconfigured local mode lists nothing and serves nothing', async (t) => {
  /** @type {Map<string, any>} */
  const handlers = new Map()
  const stop = registerLocal({
    panels: { handle(name, handler) { handlers.set(name, handler); return { dispose: () => {} } } }
  }, {})
  t.after(stop)
  /** @param {string} name @param {unknown} input */
  const call = (name, input) => handlers.get(name)(input, { panel: PANEL, signal: zero() })
  assert.deepEqual(await call('local.library', {}), { configured: false, albums: [] })
  await assert.rejects(call('local.tracks', { albumId: 'lAAAAAAAAAAAA' }), { code: 'unavailable', message: 'unconfigured' })
  await assert.rejects(call('local.audio', { trackId: 'tAAAAAAAAAAAA', offset: 0, length: 1 }), { code: 'unavailable', message: 'unconfigured' })
})

test('worker activates local handlers without launching the native Windows-session helper', async (t) => {
  const base = await makeTemp('shelfworn-orca-activate-')
  const sampleRoot = join(base, 'sample')
  const configDir = join(base, 'config')
  await makeFixture(sampleRoot)
  /** @type {Record<string, string | undefined>} */
  const saved = {
    fixture: process.env.SHELFWORN_LOCAL_FIXTURE,
    config: process.env.SHELFWORN_LOCAL_CONFIG_DIR,
    data: process.env.SHELFWORN_LOCAL_DATA
  }
  process.env.SHELFWORN_LOCAL_FIXTURE = sampleRoot
  process.env.SHELFWORN_LOCAL_CONFIG_DIR = configDir
  delete process.env.SHELFWORN_LOCAL_DATA
  t.after(async () => {
    for (const [key, envKey] of [['fixture', 'SHELFWORN_LOCAL_FIXTURE'], ['config', 'SHELFWORN_LOCAL_CONFIG_DIR'], ['data', 'SHELFWORN_LOCAL_DATA']]) {
      if (saved[key] === undefined) delete process.env[envKey]
      else process.env[envKey] = saved[key]
    }
    await rm(base, { recursive: true, force: true })
  })

  const { default: activate, deactivate } = await import('../../worker/main.mjs')
  /** @type {Map<string, any>} */
  const handlers = new Map()
  /** @type {string[]} */
  const calls = []
  const orca = {
    panels: {
      /** @param {string} name @param {any} handler */
      handle(name, handler) {
        handlers.set(name, handler)
        return { dispose: () => handlers.delete(name) }
      }
    }
  }
  activate(orca)
  t.after(deactivate)
  const panel = { id: 'local-panel-1', surface: 'panel', contributionId: 'local-library' }
  /** @param {string} name @param {unknown} input */
  const call = (name, input) => {
    calls.push(name)
    return handlers.get(name)(input, { panel, signal: zero() })
  }
  const listed = await call('local.library', {})
  assert.equal(listed.configured, true)
  assert.equal(listed.albums.length, 1)
  assert.equal(listed.albums[0].title, 'Synthetic Study')
  assert.deepEqual([...handlers.keys()].sort(), [
    'artwork', 'control', 'local.audio', 'local.config', 'local.cover',
    'local.library', 'local.pickFolder', 'local.resetFolder', 'local.setFolder',
    'local.tracks', 'select', 'snapshot', 'wait'
  ])
  const tracks = await call('local.tracks', { albumId: listed.albums[0].id })
  assert.equal(tracks.tracks.length, 3)
  const first = await call('local.audio', { trackId: tracks.tracks[0].id, offset: 0, length: 4 })
  assert.equal(first.length, 4)
  assert.equal(calls.some((name) => ['snapshot', 'wait', 'artwork', 'select', 'control'].includes(name)), false)
  await deactivate()
})
