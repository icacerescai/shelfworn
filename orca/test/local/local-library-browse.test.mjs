// SPDX-License-Identifier: GPL-3.0-or-later
// Automated tests for Shelfworn Local library browsing: folder configuration,
// native folder picker RPC, persistence, strict read-only path confinement,
// symlink/junction & traversal rejection, multi-album indexing, multi-disc
// track listing, empty/missing folder recovery, and sample fallback.

import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, readdir, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, relative } from 'node:path'
import { test } from 'node:test'
import { buildModel } from '../../../server/library/model.mjs'
import { registerLocal } from '../../worker/local-bridge.mjs'
import {
  CONFIG_FILE_NAME, createLocalLibrary, isWithin, validateLibraryFolder
} from '../../worker/local-library.mjs'
import { makeFixture, wavBytes } from '../../tools/make-fixture.mjs'
import { makeMultiAlbumFixture } from '../../tools/make-library-fixture.mjs'

const PANEL = { id: 'local-browse-panel', surface: 'panel', contributionId: 'local-library' }
const zero = () => new AbortController().signal
/** @param {Buffer} bytes */
const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex')

/** @param {string} root */
async function snapshotRegularFiles(root) {
  /** @type {Array<[string, number, string]>} */
  const out = []
  /** @param {string} dir */
  async function walk(dir) {
    const entries = await readdir(dir, { withFileTypes: true })
    entries.sort((a, b) => a.name.localeCompare(b.name))
    for (const entry of entries) {
      if (entry.isSymbolicLink()) continue
      const full = join(dir, entry.name)
      if (entry.isDirectory()) await walk(full)
      else if (entry.isFile()) {
        const bytes = await readFile(full)
        out.push([relative(root, full).replace(/\\/g, '/'), bytes.length, sha256(bytes)])
      }
    }
  }
  await walk(root)
  return out
}

/** @param {import('../../worker/local-bridge.mjs').LocalOptions} options */
function mountBridge(options) {
  /** @type {Map<string, any>} */
  const handlers = new Map()
  const stop = registerLocal({
    panels: {
      handle(name, handler) {
        handlers.set(name, handler)
        return { dispose: () => handlers.delete(name) }
      }
    }
  }, options)
  /** @param {string} name @param {unknown} input */
  const call = (name, input, panel = PANEL, signal = zero()) => handlers.get(name)(input, { panel, signal })
  return { handlers, call, stop }
}

test('multi-album & multi-disc indexing, cover/no-cover handling, symlink-escape rejection and read-only guarantee', async (t) => {
  const base = await mkdtemp(join(tmpdir(), 'shelfworn-orca-multi-'))
  t.after(() => rm(base, { recursive: true, force: true }))

  const sampleRoot = join(base, 'sample')
  await makeFixture(sampleRoot)
  const fixture = await makeMultiAlbumFixture(join(base, 'fixture'))
  const configDir = join(base, 'plugin-data')
  const beforeFiles = await snapshotRegularFiles(fixture.libraryRoot)

  const { call, stop } = mountBridge({ sampleRoot, configDir })
  t.after(stop)

  const initialCfg = await call('local.config', {})
  assert.equal(initialCfg.mode, 'sample')
  assert.equal(initialCfg.status, 'ready')
  assert.equal(initialCfg.folderPath, null)
  assert.equal(initialCfg.folderLabel, 'Bundled sample')
  const initialLib = await call('local.library', {})
  assert.equal(initialLib.configured, true)
  assert.equal(initialLib.albums.length, 1)
  assert.equal(initialLib.albums[0].title, 'Synthetic Study')

  const setCfg = await call('local.setFolder', { path: fixture.libraryRoot })
  assert.equal(setCfg.mode, 'folder')
  assert.equal(setCfg.status, 'ready')
  assert.equal(setCfg.folderPath, await realpath(fixture.libraryRoot))
  assert.equal(setCfg.folderLabel, 'library')
  assert.equal(setCfg.albumCount, 3)
  assert.equal(setCfg.error, null)

  const lib = await call('local.library', {})
  assert.equal(lib.configured, true)
  assert.equal(lib.albums.length, 3)
  assert.deepEqual(
    lib.albums.map((/** @type {any} */ a) => [a.artist, a.title, a.year, a.tracks, a.discs, a.hasCover]),
    [
      ['Aurelia Quartet', 'Glass Harbor', 2021, 2, 1, true],
      ['Kestrel Ensemble', 'Twin Horizons', 2023, 5, 2, true],
      ['Solstice Trio', 'Bare Sleeve', 2024, 2, 1, false]
    ]
  )
  assert.equal(JSON.stringify(lib).includes('Forbidden'), false)
  assert.equal(JSON.stringify(lib).includes('Escaped'), false)

  const multiDiscAlbum = lib.albums[1]
  assert.deepEqual(multiDiscAlbum.discTracks, [2, 3])
  const multiTracks = (await call('local.tracks', { albumId: multiDiscAlbum.id })).tracks
  assert.deepEqual(
    multiTracks.map((/** @type {any} */ tr) => [tr.disc, tr.number, tr.title, tr.codec, tr.trouble]),
    [
      [1, 1, 'First Crossing', 'WAV', null],
      [1, 2, 'Ridge Signal', 'WAV', null],
      [2, 1, 'Return Echo', 'WAV', null],
      [2, 2, 'Night Beacon', 'WAV', null],
      [2, 3, 'Harbour Bell', 'WAV', null]
    ]
  )

  const cover1 = await call('local.cover', { albumId: lib.albums[0].id })
  assert.equal(cover1.mime, 'image/png')
  assert.ok(cover1.dataUrl.startsWith('data:image/png;base64,'))
  const cover2 = await call('local.cover', { albumId: multiDiscAlbum.id })
  assert.equal(cover2.mime, 'image/png')
  assert.ok(cover2.dataUrl.startsWith('data:image/png;base64,'))
  const cover3 = await call('local.cover', { albumId: lib.albums[2].id })
  assert.deepEqual(cover3, { albumId: lib.albums[2].id, dataUrl: null, mime: null, bytes: 0 })

  const cd2Track = multiTracks[3]
  const cd2Disk = await readFile(join(fixture.libraryRoot, 'Kestrel Ensemble', '2023 - Twin Horizons', 'CD 2', '02 - Night Beacon.wav'))
  const audioChunk = await call('local.audio', { trackId: cd2Track.id, offset: 0, length: 4096 })
  assert.equal(audioChunk.total, cd2Disk.length)
  assert.deepEqual(Buffer.from(audioChunk.base64, 'base64'), cd2Disk.subarray(0, 4096))

  const savedJson = JSON.parse(await readFile(join(configDir, CONFIG_FILE_NAME), 'utf8'))
  assert.equal(savedJson.version, 1)
  assert.equal(savedJson.folderPath, await realpath(fixture.libraryRoot))
  assert.equal(isWithin(await realpath(fixture.libraryRoot), await realpath(configDir)), false)
  assert.deepEqual(await snapshotRegularFiles(fixture.libraryRoot), beforeFiles)
})

test('local.pickFolder validates chosen paths, preserves state on cancel, rejects concurrent/non-Windows/unsafe picks', async (t) => {
  const base = await mkdtemp(join(tmpdir(), 'shelfworn-orca-pick-'))
  t.after(() => rm(base, { recursive: true, force: true }))

  const sampleRoot = join(base, 'sample')
  await makeFixture(sampleRoot)
  const fixture = await makeMultiAlbumFixture(join(base, 'fixture'))
  const configDir = join(base, 'plugin-data')

  /** @type {string | null} */
  let pickerResult = null
  /** @type {string[]} */
  const pickerTitles = []
  /** @type {{ resolve: ((value: string | null) => void) | null }} */
  const pendingPicker = { resolve: null }
  const { call, stop } = mountBridge({
    sampleRoot,
    configDir,
    platform: 'win32',
    chooseFolder: async (title) => {
      pickerTitles.push(title)
      if (pickerResult === 'HOLD') {
        return new Promise((resolve) => { pendingPicker.resolve = resolve })
      }
      return pickerResult
    }
  })
  t.after(stop)

  // Cancel leaves current sample library intact.
  pickerResult = null
  const cancelled = await call('local.pickFolder', {})
  assert.equal(cancelled.cancelled, true)
  assert.equal(cancelled.config.mode, 'sample')
  assert.equal(pickerTitles.at(-1), 'Choose your music folder')

  // Unsafe pick (UNC path or overlapping configDir) is rejected by validateLibraryFolder.
  pickerResult = '\\\\fileserver\\music'
  await assert.rejects(call('local.pickFolder', {}), { code: 'invalid_params', message: 'remote_folder_unsupported' })
  assert.equal((await call('local.config', {})).mode, 'sample')

  await mkdir(configDir, { recursive: true })
  pickerResult = configDir
  await assert.rejects(call('local.pickFolder', {}), { code: 'invalid_params', message: 'folder_overlaps_data_dir' })

  // Concurrent pickFolder while dialog is open returns conflict / picker_busy.
  pickerResult = 'HOLD'
  const firstPick = call('local.pickFolder', {})
  await new Promise((r) => setImmediate(r))
  await assert.rejects(call('local.pickFolder', {}), { code: 'conflict', message: 'picker_busy' })
  assert.ok(pendingPicker.resolve)
  pendingPicker.resolve(fixture.libraryRoot)
  const chosen = await firstPick
  assert.equal(chosen.cancelled, false)
  assert.equal(chosen.config.mode, 'folder')
  assert.equal(chosen.config.folderPath, await realpath(fixture.libraryRoot))
  assert.equal(chosen.config.albumCount, 3)

  // Non-local-library panel cannot trigger picker.
  await assert.rejects(
    call('local.pickFolder', {}, { id: 'p2', surface: 'panel', contributionId: 'now-playing' }),
    { code: 'not_permitted' }
  )

  // Non-Windows platform reports picker_unsupported honestly.
  const nonWin = mountBridge({ sampleRoot, configDir, platform: 'linux', chooseFolder: async () => fixture.libraryRoot })
  t.after(nonWin.stop)
  await assert.rejects(nonWin.call('local.pickFolder', {}), { code: 'unavailable', message: 'picker_unsupported' })
})

test('folder configuration persists across worker restarts and resets cleanly back to the sample', async (t) => {
  const base = await mkdtemp(join(tmpdir(), 'shelfworn-orca-persist-'))
  t.after(() => rm(base, { recursive: true, force: true }))

  const sampleRoot = join(base, 'sample')
  await makeFixture(sampleRoot)
  const fixture = await makeMultiAlbumFixture(join(base, 'fixture'))
  const configDir = join(base, 'plugin-data')

  {
    const { call, stop } = mountBridge({ sampleRoot, configDir })
    const cfg = await call('local.setFolder', { path: fixture.libraryRoot })
    assert.equal(cfg.mode, 'folder')
    assert.equal(cfg.albumCount, 3)
    await stop()
  }

  {
    const { call, stop } = mountBridge({ sampleRoot, configDir })
    t.after(stop)
    const cfg = await call('local.config', {})
    assert.equal(cfg.mode, 'folder')
    assert.equal(cfg.status, 'ready')
    assert.equal(cfg.folderPath, await realpath(fixture.libraryRoot))
    const lib = await call('local.library', {})
    assert.equal(lib.configured, true)
    assert.equal(lib.albums.length, 3)

    const resetCfg = await call('local.resetFolder', {})
    assert.equal(resetCfg.mode, 'sample')
    assert.equal(resetCfg.status, 'ready')
    assert.equal(resetCfg.folderPath, null)
    assert.equal(resetCfg.folderLabel, 'Bundled sample')
    const afterResetLib = await call('local.library', {})
    assert.equal(afterResetLib.albums.length, 1)
    assert.equal(afterResetLib.albums[0].title, 'Synthetic Study')
    await stop()
  }

  {
    const { call, stop } = mountBridge({ sampleRoot, configDir })
    t.after(stop)
    const cfg = await call('local.config', {})
    assert.equal(cfg.mode, 'sample')
    assert.equal(cfg.folderPath, null)
    assert.equal((await call('local.library', {})).albums[0].title, 'Synthetic Study')
  }
})

test('path validation rejects traversal, relative paths, UNC paths, missing/file paths, and overlapping data dirs', async (t) => {
  const base = await mkdtemp(join(tmpdir(), 'shelfworn-orca-validate-'))
  t.after(() => rm(base, { recursive: true, force: true }))

  const sampleRoot = join(base, 'sample')
  await makeFixture(sampleRoot)
  const fixture = await makeMultiAlbumFixture(join(base, 'fixture'))
  const configDir = join(base, 'plugin-data')
  await mkdir(configDir, { recursive: true })
  const plainFile = join(base, 'not-a-dir.wav')
  await writeFile(plainFile, wavBytes(0.2, 1))

  const { call, stop } = mountBridge({ sampleRoot, configDir })
  t.after(stop)

  const badCases = [
    ['', 'folder_invalid'],
    ['   ', 'folder_invalid'],
    ['relative/music', 'folder_not_absolute'],
    ['..\\outside', 'folder_not_absolute'],
    [`${fixture.libraryRoot}\\..\\outside-secret`, 'path_traversal'],
    [`${fixture.libraryRoot}/./Aurelia Quartet`, 'path_traversal'],
    ['\\\\fileserver\\music', 'remote_folder_unsupported'],
    ['//fileserver/music', 'remote_folder_unsupported'],
    [join(base, 'does-not-exist'), 'folder_missing'],
    [plainFile, 'folder_not_directory'],
    [`${fixture.libraryRoot}\0bad`, 'folder_invalid'],
    [configDir, 'folder_overlaps_data_dir'],
    [base, 'folder_overlaps_data_dir']
  ]
  for (const [badPath, expectedReason] of badCases) {
    await assert.rejects(
      call('local.setFolder', { path: badPath }),
      (/** @type {any} */ err) => err.code === 'invalid_params' && err.message === expectedReason,
      `expected ${badPath} to fail with ${expectedReason}`
    )
  }

  const cfg = await call('local.config', {})
  assert.equal(cfg.mode, 'sample')
  assert.equal(cfg.status, 'ready')
  assert.equal((await call('local.library', {})).albums.length, 1)

  await assert.rejects(
    call('local.setFolder', { path: fixture.libraryRoot }, { id: 'p2', surface: 'panel', contributionId: 'now-playing' }),
    { code: 'not_permitted' }
  )

  const ok = await validateLibraryFolder(fixture.libraryRoot, { protectedDirs: [configDir] })
  assert.equal(ok.root, await realpath(fixture.libraryRoot))
})

test('cover confinement rejects a forged index entry or escaping cover symlink at read time', async (t) => {
  const base = await mkdtemp(join(tmpdir(), 'shelfworn-orca-cover-escape-'))
  t.after(() => rm(base, { recursive: true, force: true }))

  const fixture = await makeMultiAlbumFixture(join(base, 'fixture'))
  const dataDir = join(base, 'data')
  await mkdir(dataDir, { recursive: true })

  const album3Dir = join(fixture.libraryRoot, 'Solstice Trio', '2024 - Bare Sleeve')
  const forgedAudio = {
    path: join(album3Dir, '01 - Dry Wood.wav'),
    root: fixture.libraryRoot,
    size: 1000,
    mtime: 1,
    kind: /** @type {const} */ ('audio')
  }
  const escapingCoverPath = fixture.fileSymlinkCreated
    ? join(album3Dir, 'cover.png')
    : join(fixture.escapeJunction, 'Forbidden Artist', 'Escaped Album', 'cover.png')
  const forgedCover = {
    path: escapingCoverPath,
    root: fixture.libraryRoot,
    size: 100,
    mtime: 1,
    kind: /** @type {const} */ ('image')
  }
  const files = [forgedAudio, forgedCover]
  const [modeled] = buildModel(files)
  assert.ok(modeled?.id, 'buildModel generated album ID')
  await writeFile(join(dataDir, 'library.json'), JSON.stringify({ reader: 3, files }))

  let rawCoverReads = 0
  const lib = await createLocalLibrary({
    sampleRoot: fixture.libraryRoot,
    dataDir,
    openLibrary: /** @type {any} */ (async () => ({
      albums: [{ id: modeled.id, title: modeled.title, artist: modeled.artist, year: modeled.year, tracks: 1, discs: 1, hasCover: true }],
      setFolders: async () => {},
      setOnline: async () => {},
      refresh: async () => {},
      status: () => ({ phase: 'ready', folders: [{ path: fixture.libraryRoot, trouble: null, closed: 0 }] }),
      tracks: () => [{ id: 'tAAAAAAAAAAAA', title: 'Dry Wood', seconds: 1, codec: 'WAV', disc: 1, number: 1, trouble: null }],
      cover: async () => { rawCoverReads++; return { bytes: await readFile(fixture.secretCover), type: 'image/png' } },
      audio: async () => ({ path: fixture.secretWav, size: 100, type: 'audio/wav', missing: null })
    }))
  })
  t.after(() => lib.dispose())

  if (fixture.fileSymlinkCreated) {
    await assert.rejects(lib.cover(modeled.id), { code: 'invalid_params', message: 'path_escape' })
  } else {
    assert.equal(await lib.cover(modeled.id), null)
  }
  assert.equal(rawCoverReads, 0, 'escaping cover bytes were never read')
  await assert.rejects(lib.audio('tAAAAAAAAAAAA'), { code: 'invalid_params', message: 'path_escape' })
})

test('empty configured folder and later-deleted persisted folder report clear actionable states without crashing', async (t) => {
  let unhandled = 0
  const onUnhandled = () => { unhandled++ }
  process.on('unhandledRejection', onUnhandled)
  t.after(() => process.off('unhandledRejection', onUnhandled))

  const base = await mkdtemp(join(tmpdir(), 'shelfworn-orca-states-'))
  t.after(() => rm(base, { recursive: true, force: true }))

  const sampleRoot = join(base, 'sample')
  await makeFixture(sampleRoot)
  const fixture = await makeMultiAlbumFixture(join(base, 'fixture'))
  const configDir = join(base, 'plugin-data')

  {
    const { call, stop } = mountBridge({ sampleRoot, configDir })
    const cfg = await call('local.setFolder', { path: fixture.emptyRoot })
    assert.equal(cfg.mode, 'folder')
    assert.equal(cfg.status, 'empty')
    assert.equal(cfg.albumCount, 0)
    assert.equal(cfg.error, 'folder_empty')
    const lib = await call('local.library', {})
    assert.deepEqual(lib, { configured: true, albums: [] })
    await stop()
  }

  await rm(fixture.emptyRoot, { recursive: true, force: true })
  {
    const { call, stop } = mountBridge({ sampleRoot, configDir })
    t.after(stop)
    const cfg = await call('local.config', {})
    assert.equal(cfg.mode, 'folder')
    assert.equal(cfg.status, 'missing')
    assert.equal(cfg.error, 'folder_missing')
    assert.equal(cfg.albumCount, 0)
    assert.deepEqual(await call('local.library', {}), { configured: false, albums: [] })

    const recovered = await call('local.resetFolder', {})
    assert.equal(recovered.mode, 'sample')
    assert.equal(recovered.status, 'ready')
    assert.equal((await call('local.library', {})).albums.length, 1)
  }

  assert.equal(unhandled, 0)
})
