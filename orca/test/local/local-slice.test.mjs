// SPDX-License-Identifier: GPL-3.0-or-later
// Offline checks for Shelfworn Local panel adapters and direct upstream src/
// integration: bounded protocol, bridge client, flow + sort order + single-click
// play/disc/seek, 6 shelf views with WORDS names & neighborRange, 0.4.0 direct.js
// paused-disc guard & lazy meter disconnect, injected player host (no global
// hijack, no mediaSession), scratch listener teardown, and media error copy.

import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { FileLoader, Matrix4, PerspectiveCamera, Vector3 } from 'three'
import { ACROSS, lensFor, only, poseBetween, REST, restIn, standBack, viewOf } from '../../../src/layouts.js'
import { ORDERS } from '../../../src/order.js'
import { PRINT, listLayout, rowAt, rowAtTouch } from '../../../src/tracklist.js'
import { VIEWS } from '../../../src/views/index.js'
import { WORDS } from '../../../src/words.js'
import { mapFolderError, mapMediaTrouble } from '../../panel/src/shared/media-errors.js'
import { createLocalBridge } from '../../panel/src/local/bridge.js'
import { localDirectPlayer } from '../../panel/src/local/direct.js'
import { createLocalFeederWorkerClass } from '../../panel/src/local/feeder-worker-client.js'
import { createLocalFlow } from '../../panel/src/local/flow.js'
import { needsLidList, openFrame, statusText } from '../../panel/src/local/main.js'
import { createLocalPlayer } from '../../panel/src/local/player.js'
import {
  decodeBase64, isAlbumId, isTrackId, MAX_FETCH_RANGE_BYTES, MAX_REQUEST_BYTES, MAX_TRANSFER_BYTES,
  parseRangeHeader, rangeOf, readRangeThrough, responseLike
} from '../../panel/src/local/protocol.js'
import { neighborRange, SIDEBAR_MAX_NEIGHBORS, sidebarShelfFrame } from '../../panel/src/local/stage-wrapper.js'

const TEST_DIR = dirname(fileURLToPath(import.meta.url))
const ORCA_DIR = resolve(TEST_DIR, '..', '..')
const REPO_ROOT = resolve(ORCA_DIR, '..')
const PANEL_DIR = join(ORCA_DIR, 'panel')
const ALBUM_ID = 'lAAAAAAAAAAAA'
const TRACK_IDS = ['tAAAAAAAAAAAA', 'tBBBBBBBBBBBB', 'tCCCCCCCCCCCC']

test('protocol: exact closed byte ranges are capped at 128 KiB and base64 is length checked', () => {
  assert.equal(MAX_TRANSFER_BYTES, 128 * 1024)
  assert.deepEqual(parseRangeHeader('bytes=0-131071'), { offset: 0, length: 131072 })
  assert.deepEqual(parseRangeHeader('bytes=131072-131075'), { offset: 131072, length: 4 })
  for (const bad of ['bytes=0-131072', 'bytes=0-', 'bytes=-5', 'bytes=5-4', 'bytes=a-b', '', undefined]) {
    assert.throws(() => parseRangeHeader(bad), (/** @type {any} */ error) => error.code === 'invalid_params')
  }
  assert.deepEqual(rangeOf({ headers: { Range: 'bytes=1-2' } }), 'bytes=1-2')
  assert.deepEqual(rangeOf({ headers: new Headers({ range: 'bytes=3-4' }) }), 'bytes=3-4')
  const bytes = Uint8Array.from([0, 1, 2, 250, 251, 252])
  assert.deepEqual(decodeBase64(Buffer.from(bytes).toString('base64'), bytes.length), bytes)
  assert.throws(() => decodeBase64(Buffer.from(bytes).toString('base64'), 5), { code: 'unavailable' })
  assert.throws(() => decodeBase64('abc', 1), { code: 'unavailable' })
  const response = responseLike({ status: 206, headers: { 'Content-Range': 'bytes 0-2/3' }, bytes })
  assert.equal(response.ok, true)
  assert.equal(response.headers.get('content-range'), 'bytes 0-2/3')
  assert.equal(response.headers.get('missing'), null)
  assert.equal(isAlbumId(ALBUM_ID), true)
  assert.equal(isAlbumId('../album'), false)
  assert.equal(isTrackId(TRACK_IDS[0]), true)
  assert.equal(isTrackId('t' + '!'.repeat(12)), false)
})

test('protocol: readRangeThrough splits into at most 128 KiB requests and accepts a short final body only at EOF', async () => {
  /** @type {Array<{ id: string, offset: number, length: number }>} */
  const calls = []
  const total = 262146
  const read = await readRangeThrough(async (id, offset, length) => {
    calls.push({ id, offset, length })
    assert.equal(id, TRACK_IDS[0])
    if (offset === 262144) return { bytes: Uint8Array.from([7, 8]), total, offset, length: 2 }
    return { bytes: new Uint8Array(length).fill(offset & 255), total, offset, length }
  }, TRACK_IDS[0], 0, 300000)
  assert.deepEqual(calls.map((call) => call.length), [131072, 131072, 37856])
  assert.equal(read.bytes.length, 262146)
  assert.deepEqual([...read.bytes.slice(-2)], [7, 8])
  assert.equal(read.total, total)

  await assert.rejects(
    readRangeThrough(async () => ({ bytes: Uint8Array.from([1]), total: 10, offset: 0, length: 1 }), TRACK_IDS[0], 0, 10),
    { code: 'unavailable', message: 'short_body' }
  )
})

test('media-errors: honest Electron Ogg/Vorbis WebCodecs disclosure and folder error messages', () => {
  const vorbisMsg = mapMediaTrouble('format', 'Track 6', 'Vorbis')
  assert.match(vorbisMsg, /Ogg\/Vorbis/i)
  assert.match(vorbisMsg, /WebCodecs/i)
  assert.match(mapMediaTrouble('format', 'Track 10', 'WMA'), /WMA.*not supported/i)
  assert.match(mapFolderError({ message: 'picker_unsupported' }), /Windows/i)
  assert.match(mapFolderError({ message: 'remote_folder_unsupported' }), /UNC/i)
})

/** @param {Record<string, (input: any, options: any) => any>} [overrides] */
function fakeBridgeRequest(overrides = {}) {
  /** @type {Array<{ name: string, input: any, options: any }>} */
  const calls = []
  /** @param {string} name @param {any} input @param {any} [options] */
  const request = async (name, input, options) => {
    calls.push({ name, input, options })
    if (overrides[name]) return overrides[name](input, options)
    if (name === 'local.library') {
      return { configured: true, albums: [{ id: ALBUM_ID, title: 'Synthetic Study', artist: 'Fixture Composer', year: 2024, tracks: 3, discs: 1, hasCover: true, path: 'C:\\secret' }] }
    }
    if (name === 'local.tracks') {
      return { albumId: input.albumId, tracks: TRACK_IDS.map((id, i) => ({ id, title: `Track ${i + 1}`, seconds: 60, codec: 'WAV', disc: 1, number: i + 1, trouble: null, path: 'C:\\secret' })) }
    }
    if (name === 'local.cover') {
      return { albumId: input.albumId, dataUrl: 'data:image/png;base64,iVBORw0KGgo=', mime: 'image/png', bytes: 8 }
    }
    if (name === 'local.audio') {
      const bytes = Buffer.alloc(input.length)
      for (let i = 0; i < input.length; i++) bytes[i] = (input.offset + i) & 255
      return { trackId: input.trackId, offset: input.offset, length: input.length, requestedLength: input.length, total: 1024 * 1024, base64: bytes.toString('base64') }
    }
    if (name === 'local.pickFolder') {
      return { cancelled: true, config: { mode: 'sample', status: 'ready', folderPath: null, folderLabel: 'Bundled sample', albumCount: 1, truncated: false, error: null } }
    }
    throw Object.assign(new Error('unknown_method'), { code: 'unknown_method' })
  }
  return { calls, request }
}

test('bridge client: validates, strips extra fields, bounds outbound RPCs, supports pickFolder and splits fetches', async () => {
  const { calls, request } = fakeBridgeRequest()
  const bridge = createLocalBridge(request)
  const library = await bridge.library()
  assert.equal(library.albums.length, 1)
  assert.deepEqual(Object.keys(library.albums[0]).sort(), ['artist', 'discs', 'hasCover', 'id', 'title', 'tracks', 'year'])
  assert.equal('path' in library.albums[0], false)

  const picked = await bridge.pickFolder()
  assert.equal(picked.cancelled, true)
  assert.equal(picked.config.mode, 'sample')

  const tracks = await bridge.tracks(ALBUM_ID)
  assert.equal(tracks.length, 3)

  const controller = new AbortController()
  const audio = await bridge.audio(TRACK_IDS[0], 10, 8, { signal: controller.signal })
  assert.equal(calls.at(-1)?.options.signal, controller.signal)
  assert.deepEqual([...audio.bytes], [10, 11, 12, 13, 14, 15, 16, 17])

  const before = calls.length
  await assert.rejects(bridge.audio(TRACK_IDS[0], 0, MAX_TRANSFER_BYTES + 1), { code: 'invalid_params' })
  await assert.rejects(bridge.audio('../x', 0, 4), { code: 'invalid_params' })
  await assert.rejects(bridge.call('local.library', { big: 'x'.repeat(MAX_REQUEST_BYTES + 10) }), { code: 'invalid_params' })
  assert.equal(calls.length, before)

  const splitLength = 300 * 1024
  const beforeSplit = calls.length
  const split = await bridge.localFetch(`/api/audio/${TRACK_IDS[0]}`, { headers: { range: `bytes=0-${splitLength - 1}` } })
  assert.equal(split.status, 206)
  const splitCalls = calls.slice(beforeSplit).map((entry) => entry.input.length)
  assert.deepEqual(splitCalls, [MAX_TRANSFER_BYTES, MAX_TRANSFER_BYTES, splitLength - 2 * MAX_TRANSFER_BYTES])
  await assert.rejects(bridge.localFetch(`/api/audio/${TRACK_IDS[0]}`, { headers: { range: `bytes=0-${MAX_FETCH_RANGE_BYTES}` } }), { code: 'invalid_params' })
  await assert.rejects(bridge.localFetch('https://example.invalid/anything'), { code: 'not_permitted' })
})

test('flow: browse, open, lid-list hit testing, playIndex, playDisc, seekBy/seekTo and sort cycling', async () => {
  const { request } = fakeBridgeRequest()
  const bridge = createLocalBridge(request)
  /** @type {any[][]} */
  const calls = []
  let pos = { at: 20, of: 60 }
  const player = {
    play: async (/** @type {any[]} */ ...args) => calls.push(['play', ...args]),
    pause: async () => calls.push(['pause']),
    resume: async () => calls.push(['resume']),
    skip: async (/** @type {number} */ by) => calls.push(['skip', by]),
    seek: async (/** @type {number} */ at) => { pos = { ...pos, at }; calls.push(['seek', at]) },
    position: () => pos
  }
  const flow = createLocalFlow({ bridge, player, onChange: () => {} })
  const ready = await flow.browse()
  assert.equal(ready.loaded, true)
  assert.equal(ready.order, ORDERS[0])
  assert.equal(flow.cycleOrder(), 'album')
  assert.equal(flow.cycleOrder(), 'year')
  assert.equal(flow.cycleOrder(), 'recent')
  assert.equal(flow.cycleOrder(), 'artist')

  flow.openCase()
  const row = ready.layout.rows[1]
  const center = { x: row.x + row.width / 2, y: row.y + row.height / 2 }
  assert.equal(flow.selectRow(center, false), 1)
  assert.equal(await flow.playIndex(1), true)
  assert.deepEqual(calls.at(-1), ['play', ALBUM_ID, TRACK_IDS[1]])

  flow.onPlayerChanged({ playing: false, albumId: ALBUM_ID, trackId: TRACK_IDS[1] })
  // Clicking disc while paused resumes the paused disc
  assert.equal(await flow.playDisc(0), true)
  assert.deepEqual(calls.at(-1), ['resume'])

  // Seeking ±5s clamps cleanly inside [0, duration]
  assert.equal(await flow.seekBy(5), true)
  assert.deepEqual(calls.at(-1), ['seek', 25])
  assert.equal(await flow.seekBy(-100), true)
  assert.deepEqual(calls.at(-1), ['seek', 0])
  assert.equal(await flow.seekTo(120), true)
  assert.deepEqual(calls.at(-1), ['seek', 60])

  flow.setListLengths([1, 1, 1])
  const farRight = { x: row.x + row.width * 0.9, y: center.y }
  assert.equal(rowAt(ready.layout, [1, 1, 1], farRight), -1)
  assert.equal(rowAtTouch(ready.layout, farRight), 1)
  assert.deepEqual(flow.snapshot().layout.rows, listLayout(3, [3]).rows)
  assert.ok(PRINT.width > 0 && PRINT.height > 0)
})

test('upstream 0.4.0 views, WORDS human names, poseBetween transitions and sidebar neighbor capping', () => {
  assert.deepEqual(VIEWS.map((view) => view.id), ['skewed', 'wave', 'shelf', 'arc', 'crate', 'floor'])
  assert.deepEqual(VIEWS.map((view) => WORDS.en[/** @type {keyof typeof WORDS.en} */ (view.id)]), ['Cascade', 'Wave', 'Shelf', 'Arc', 'Crate', 'Floor'])
  assert.equal(viewOf('').id, 'skewed')
  for (const view of VIEWS) {
    const pose = poseBetween(only(view.id), 0, 1, view.fov, { chance: [0.5, 0.5, 0.5], slot: 0, side: 0, light: false, wider: 1 })
    assert.ok(Number.isFinite(pose.position.x) && Number.isFinite(pose.position.y) && Number.isFinite(pose.position.z))
    assert.ok(Number.isFinite(pose.quaternion.w))
    assert.ok(Number.isFinite(lensFor(view.fov, 0.6, ACROSS)))

    // Neighbor range caps at SIDEBAR_MAX_NEIGHBORS and never duplicates single-album collections.
    assert.deepEqual(neighborRange(view, false, 1), [0, 0])
    const [bSmall, aSmall] = neighborRange(view, false, 3)
    assert.ok(bSmall + aSmall + 1 <= 3)
    const [bLarge, aLarge] = neighborRange(view, false, 100)
    assert.ok(bLarge <= SIDEBAR_MAX_NEIGHBORS && aLarge <= SIDEBAR_MAX_NEIGHBORS)
    assert.ok(bLarge + aLarge >= 2, `${view.id} shows multi-case neighbors for larger libraries`)
  }
  for (const aspect of [0.5, 0.8, 1.5, 3]) {
    const rest = restIn(aspect, false)
    assert.ok(Number.isFinite(rest.lens) && Number.isFinite(rest.roll))
    const open = openFrame(aspect, 1)
    assert.ok(open.wide >= rest.wide)
    assert.equal(open.fov, lensFor(rest.lens, aspect, open.wide))
  }
  assert.ok(Number.isFinite(REST.shut.z) && Number.isFinite(REST.open.z) && REST.open.x > REST.shut.x)
  assert.equal(needsLidList({ opened: true }, {}, null), true)
  assert.equal(statusText({ loaded: true, album: { title: 'A' }, tracks: [{ id: 't1', title: 'One' }], selectedIndex: 0, opened: true, playing: false, notice: '' }, { scanning: true }), 'Scanning folder…')
})

class FakeWorkerImpl {
  /** @type {FakeWorkerImpl[]} */
  static created = []
  /** @param {string | URL} url @param {any} [options] */
  constructor(url, options) {
    this.url = url
    this.options = options
    /** @type {Map<string, Set<Function>>} */
    this.listeners = new Map()
    /** @type {Array<{ data: any, transfer: any }>} */
    this.posted = []
    this.terminated = false
    FakeWorkerImpl.created.push(this)
  }
  /** @param {string} type @param {Function} listener */
  addEventListener(type, listener) {
    let set = this.listeners.get(type)
    if (!set) {
      set = new Set()
      this.listeners.set(type, set)
    }
    set.add(listener)
  }
  /** @param {string} type @param {Function} listener */
  removeEventListener(type, listener) { this.listeners.get(type)?.delete(listener) }
  /** @param {string} type @param {any} event */
  emit(type, event) { for (const listener of [...(this.listeners.get(type) ?? [])]) listener(event) }
  /** @param {any} data @param {any} [transfer] */
  postMessage(data, transfer) { this.posted.push({ data, transfer }) }
  terminate() { this.terminated = true }
}

test('direct.js 0.4.0 sync: paused-disc guard ignores late reel scratch reports and restMeter disconnects on pause/hidden', async (t) => {
  const g = /** @type {any} */ (globalThis)
  /** @type {Record<string, any>} */
  const prev = {
    AudioContext: g.AudioContext,
    AudioWorkletNode: g.AudioWorkletNode,
    GainNode: g.GainNode,
    BiquadFilterNode: g.BiquadFilterNode,
    AnalyserNode: g.AnalyserNode
  }
  /** @type {any} */
  let createdNode = null
  let disconnects = 0
  let connects = 0
  g.GainNode = class {
    constructor(/** @type {any} */ _ctx, { gain = 1 } = {}) { this.gain = { value: gain, cancelScheduledValues() {}, setTargetAtTime() {} } }
    /** @param {any} target */
    connect(target) { connects++; return target }
    disconnect() { disconnects++ }
  }
  g.BiquadFilterNode = class {
    /** @param {any} target */
    connect(target) { return target }
  }
  g.AnalyserNode = class { getFloatTimeDomainData() {} }
  g.AudioWorkletNode = class {
    constructor() {
      /** @type {{ onmessage: any, posted: any[], postMessage: (m: any) => void }} */
      this.port = { onmessage: null, posted: [], postMessage(m) { this.posted.push(m) } }
      createdNode = this
    }
    /** @param {any} target */
    connect(target) { return target }
  }
  g.AudioContext = class {
    constructor(/** @type {{ sampleRate: number }} */ { sampleRate }) {
      this.sampleRate = sampleRate
      this.currentTime = 0
      this.state = 'running'
      this.destination = {}
      this.audioWorklet = { addModule: async () => {} }
    }
    async resume() { this.state = 'running' }
    async suspend() { this.state = 'suspended' }
    async close() { this.state = 'closed' }
  }
  t.after(() => {
    for (const [k, v] of Object.entries(prev)) {
      if (v === undefined) delete g[k]
      else g[k] = v
    }
  })

  /** @type {Map<string, Function>} */
  const docListeners = new Map()
  const doc = {
    hidden: false,
    addEventListener(/** @type {string} */ type, /** @type {any} */ fn) { docListeners.set(type, fn) },
    removeEventListener(/** @type {string} */ type) { docListeners.delete(type) }
  }
  const fakeFeeder = new FakeWorkerImpl('/src/players/feeder.js', { type: 'module' })
  const track = { id: TRACK_IDS[0], title: 'Track 1', seconds: 60, codec: 'WAV', disc: 1, number: 1, trouble: null }
  const player = localDirectPlayer(
    { changed() {}, trouble() {}, heard() {} },
    {
      createFeeder: () => fakeFeeder,
      localFetch: async () => responseLike({ status: 200, headers: { 'content-type': 'application/json' }, json: [track] }),
      reelUrl: './reel-worklet.js',
      doc
    }
  )

  await player.play(ALBUM_ID, TRACK_IDS[0])
  fakeFeeder.emit('message', { data: { session: 1, rate: 48000 } })
  await new Promise((r) => setTimeout(r, 15))
  fakeFeeder.emit('message', { data: { session: 1, begin: 0 } })
  fakeFeeder.emit('message', { data: { session: 1, start: { at: 0, index: 0, seconds: 60 } } })
  assert.ok(createdNode, 'AudioWorkletNode created')
  assert.ok(connects >= 1)

  // Playing report arrives
  createdNode.port.onmessage({ data: { session: 1, played: 4800, rate: 1, scratching: false, done: false, starved: false } })
  assert.equal(player.position()?.scratching, false)

  // Pause disconnects meter (restMeter) and freezes scratching=false
  await player.pause()
  assert.equal(disconnects, 1, 'pause disconnects meter via restMeter()')
  // Late reel report from before pause arrives with scratching: true, rate: -2 -> MUST be ignored!
  createdNode.port.onmessage({ data: { session: 1, played: 4900, rate: -2, scratching: true, done: false, starved: false } })
  assert.equal(player.position()?.scratching, false, 'paused-disc guard ignores late scratching report')
  assert.equal(player.position()?.rate, 0, 'paused-disc guard keeps rate 0')

  // Resume reconnects meter; hiding tab disconnects it again
  await player.resume()
  doc.hidden = true
  docListeners.get('visibilitychange')?.()
  assert.equal(disconnects, 2, 'visibilitychange hidden disconnects meter via restMeter()')

  await player.dispose()
  assert.equal(docListeners.size, 0, 'dispose removes visibilitychange listener')
})

test('createLocalPlayer leaves globals untouched, keeps FileLoader working and never touches navigator.mediaSession', async (t) => {
  const g = /** @type {any} */ (globalThis)
  const caseBytes = new Uint8Array(await readFile(join(REPO_ROOT, 'public', 'models', 'case.glb')))
  /** @type {Record<string, any>} */
  const original = { fetch: g.fetch, Worker: g.Worker, AudioWorklet: g.AudioWorklet }
  /** @type {string[]} */
  const assetCalls = []
  const caseUrl = 'https://local.invalid/panel/assets/case.glb'
  /** @param {string | URL | Request} input */
  const fakeFetch = async (input) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    assetCalls.push(url)
    return url === caseUrl ? new Response(caseBytes) : new Response('', { status: 404 })
  }
  class FakeAudioWorklet {
    async addModule() {}
  }
  const originalAddModule = async function () {}
  FakeAudioWorklet.prototype.addModule = originalAddModule
  FakeWorkerImpl.created.length = 0
  g.fetch = fakeFetch
  g.Worker = FakeWorkerImpl
  g.AudioWorklet = FakeAudioWorklet
  t.after(() => {
    for (const [key, value] of Object.entries(original)) {
      if (value === undefined) delete g[key]
      else g[key] = value
    }
  })

  let mediaSessionReads = 0
  const hadMediaSession = Object.getOwnPropertyDescriptor(navigator, 'mediaSession')
  Object.defineProperty(navigator, 'mediaSession', {
    configurable: true,
    get() {
      mediaSessionReads++
      return {
        set metadata(/** @type {unknown} */ _) { throw new Error('local mode must not publish mediaSession metadata') },
        set playbackState(/** @type {unknown} */ _) { throw new Error('local mode must not publish mediaSession playbackState') }
      }
    }
  })
  t.after(() => {
    if (hadMediaSession) Object.defineProperty(navigator, 'mediaSession', hadMediaSession)
    else delete (/** @type {any} */ (navigator)).mediaSession
  })

  const track = { id: TRACK_IDS[0], title: 'Track 1', seconds: 2, codec: 'WAV', disc: 1, number: 1, trouble: null }
  /** @type {string[]} */
  const localCalls = []
  const bridge = {
    library: async () => ({ configured: true, albums: [{ id: ALBUM_ID, title: 'Synthetic Study', artist: 'Fixture Composer', year: null, tracks: 1, discs: 1, hasCover: false }] }),
    tracks: async () => [track],
    audio: async () => { throw new Error('not used here') },
    localFetch: async (/** @type {string} */ url) => {
      localCalls.push(String(url))
      return responseLike({ status: 200, headers: { 'content-type': 'application/json' }, json: [track] })
    }
  }
  const player = createLocalPlayer({
    bridge,
    workerUrl: 'orca-plugin-frame://local.shelfworn/panel/feeder-worker.js',
    reelUrl: 'orca-plugin-frame://local.shelfworn/panel/reel-worklet.js',
    listener: { changed() {}, trouble() {}, heard() {} }
  })

  assert.equal(g.fetch, fakeFetch)
  assert.equal(g.Worker, FakeWorkerImpl)
  assert.equal(FakeAudioWorklet.prototype.addModule, originalAddModule)
  assert.equal(typeof (/** @type {any} */ (player.player)).ear, 'undefined')

  const hadProgressEvent = 'ProgressEvent' in g
  if (!hadProgressEvent) {
    g.ProgressEvent = class ProgressEvent extends Event {
      /** @param {string} type @param {Record<string, any>} [init] */
      constructor(type, init = {}) { super(type); Object.assign(this, init) }
    }
  }
  try {
    const loader = new FileLoader()
    loader.setResponseType('arraybuffer')
    const loaded = await loader.loadAsync(caseUrl)
    assert.deepEqual(new Uint8Array(/** @type {ArrayBuffer} */ (loaded)), caseBytes)
  } finally {
    if (!hadProgressEvent) delete g.ProgressEvent
  }
  assert.deepEqual(assetCalls, [caseUrl])
  assert.equal(localCalls.length, 0)

  await player.player.play(ALBUM_ID, TRACK_IDS[0])
  await new Promise((resolveTick) => setImmediate(resolveTick))
  assert.deepEqual(localCalls, [`/api/tracks/${ALBUM_ID}`])
  assert.equal(mediaSessionReads, 0)
  await player.dispose()
  assert.equal(FakeWorkerImpl.created[0].terminated, true)
})

test('feeder worker client rejects unsupported worker URLs and non-track/audio methods', async () => {
  const { request } = fakeBridgeRequest()
  const bridge = createLocalBridge(request)
  const LocalFeederWorker = createLocalFeederWorkerClass({
    bridge, workerUrl: 'orca-plugin-frame://local.shelfworn/panel/feeder-worker.js', WorkerImpl: /** @type {any} */ (FakeWorkerImpl)
  })
  const worker = new LocalFeederWorker('/src/players/feeder.js', { type: 'module' })
  assert.throws(() => new LocalFeederWorker('/src/painter.js', { type: 'module' }), { code: 'not_permitted' })

  /** @type {{ posted: any[], onmessage?: (e: any) => void, postMessage: (payload: any) => void }} */
  const port = { posted: [], postMessage(payload) { this.posted.push(payload) } }
  FakeWorkerImpl.created.at(-1)?.emit('message', { data: { __shelfwornLocalBridge: true, port } })
  port.onmessage?.({ data: { type: 'local-request', id: 1, method: 'local.audio', input: { trackId: TRACK_IDS[0], offset: 0, length: 4 } } })
  port.onmessage?.({ data: { type: 'local-request', id: 2, method: 'local.cover', input: { albumId: ALBUM_ID } } })
  await new Promise((resolveTick) => setImmediate(resolveTick))
  const r1 = port.posted.find((p) => p.id === 1)
  const r2 = port.posted.find((p) => p.id === 2)
  assert.equal(r1?.ok, true)
  assert.equal(r2?.ok, false)
  assert.equal(r2?.error?.code, 'invalid_params')
  worker.terminate()
})

test('scratch.js binds on sounding disc, releases still on blur and removes every listener on destroy', async (t) => {
  const g = /** @type {any} */ (globalThis)
  const prevWin = g.window
  const prevDoc = g.document
  const makeTarget = () => {
    /** @type {Map<string, Array<{ listener: Function, capture: unknown }>>} */
    const listeners = new Map()
    let count = 0
    return {
      get count() { return count },
      addEventListener(/** @type {string} */ type, /** @type {Function} */ listener, /** @type {unknown} */ capture) {
        let list = listeners.get(type)
        if (!list) {
          list = []
          listeners.set(type, list)
        }
        list.push({ listener, capture })
        count++
      },
      removeEventListener(/** @type {string} */ type, /** @type {Function} */ listener, /** @type {unknown} */ capture) {
        const list = listeners.get(type)
        if (!list) return
        const idx = list.findIndex((e) => e.listener === listener && e.capture === capture)
        if (idx >= 0) { list.splice(idx, 1); count-- }
      },
      dispatchEvent(/** @type {any} */ event) {
        for (const entry of [...(listeners.get(event.type) ?? [])]) entry.listener.call(this, event)
        return true
      }
    }
  }
  const win = makeTarget()
  const doc = Object.assign(makeTarget(), { hidden: false })
  g.window = win
  g.document = doc
  t.after(() => {
    if (prevWin === undefined) delete g.window
    else g.window = prevWin
    if (prevDoc === undefined) delete g.document
    else g.document = prevDoc
  })

  const { bindLocalScratch } = await import('../../panel/src/local/scratch.js')
  const { TURN } = await import('../../../src/dj-feel.js')
  const canvas = Object.assign(makeTarget(), { style: {}, classList: { add() {}, remove() {} }, setPointerCapture() {} })
  /** @type {{ grabs: number, turns: any[], releases: boolean[] }} */
  const heard = { grabs: 0, turns: [], releases: [] }
  const place = { at: 1, of: 100, rate: 1, scratching: false, session: 1, tapeAt: 1 }
  const player = {
    grab: () => Boolean(++heard.grabs),
    turn: (/** @type {number} */ seconds, /** @type {number} */ atMs) => heard.turns.push({ seconds, atMs }),
    release: (/** @type {boolean} */ still) => heard.releases.push(still === undefined ? false : Boolean(still)),
    position: () => place
  }
  const scratch = bindLocalScratch(/** @type {any} */ (canvas), /** @type {any} */ (player), { playing: true, albumId: 'a', trackId: 't' }, {
    open: () => ({ album: 'a' }),
    wake() {}, stop() {}, restful: () => true, tap() {},
    project: (_, x, y) => ({ turn: (Math.atan2(x, -y) / TURN + 1) % TURN, radius: Math.hypot(x, y) / 150, near: false }),
    fingers: { active: () => false, down() {} }
  })
  /** @param {string} type @param {number} x @param {number} y @param {number} time */
  const send = (type, x, y, time) => {
    const event = Object.assign(new Event(type, { cancelable: true }), {
      clientX: x, clientY: y, pointerType: 'touch', pointerId: 1, isPrimary: true, button: 0, buttons: 1
    })
    Object.defineProperty(event, 'timeStamp', { value: time })
    canvas.dispatchEvent(event)
  }
  send('pointerdown', 0, -100, 1000)
  for (let i = 1; i <= 4; i++) send('pointermove', 20 * i, -100, 1000 + 8 * i)
  win.dispatchEvent(new Event('blur'))
  assert.deepEqual(heard.releases, [true])
  scratch.destroy()
  assert.equal(canvas.count, 0)
  assert.equal(win.count, 0)
  assert.equal(doc.count, 0)
})

test('sidebar 3D framing centers active closed case across all 6 views and open case without clipping', () => {
  const HINGE_X = -6.35
  const HALF_X = 7.1
  const HALF_Y = 6.25
  const HALF_Z = 0.63
  const viewports = [
    [240, 600],
    [300, 700],
    [360, 700],
    [465, 989]
  ]

  /** @param {Matrix4[]} matrices @param {number} fov @param {number} aspect @param {number} wide */
  function projectMatrices(matrices, fov, aspect, wide, slide = 0, zoomY = 0) {
    const away = standBack(fov)
    const cam = new PerspectiveCamera(lensFor(fov, aspect, wide), aspect, Math.max(4, away - 98), away + 175)
    cam.updateProjectionMatrix()
    const step = new Matrix4().set(1, 0, 0, slide, 0, 1, 0, zoomY, 0, 0, 1, 0, 0, 0, 0, 1)
    cam.projectionMatrix.premultiply(step)
    let minX = Infinity
    let maxX = -Infinity
    let minY = Infinity
    let maxY = -Infinity
    for (const mat of matrices) {
      for (let i = 0; i < 8; i++) {
        const p = new Vector3(
          i & 1 ? HALF_X : -HALF_X,
          i & 2 ? HALF_Y : -HALF_Y,
          i & 4 ? HALF_Z : -HALF_Z
        ).applyMatrix4(mat).applyMatrix4(cam.projectionMatrix)
        if (p.x < minX) minX = p.x
        if (p.x > maxX) maxX = p.x
        if (p.y < minY) minY = p.y
        if (p.y > maxY) maxY = p.y
      }
    }
    return { minX, maxX, cx: (minX + maxX) / 2, minY, maxY, cy: (minY + maxY) / 2 }
  }

  for (const [w, h] of viewports) {
    const aspect = w / h

    // 1. Every closed shelf view stays dead-center horizontally & vertically and unclipped.
    for (const view of VIEWS) {
      const mix = only(view.id)
      const framing = sidebarShelfFrame(mix, aspect)
      const pose = poseBetween(mix, 0, 10, framing.fov, { chance: [0.5, 0.5, 0.5], slot: 0, side: 0, light: false, wider: 1 })
      const mat = new Matrix4().compose(pose.position, pose.quaternion, new Vector3(1, 1, 1))
      const ndc = projectMatrices([mat], framing.fov, aspect, framing.wide, framing.slide, framing.zoomY)
      assert.ok(Math.abs(ndc.cx) < 0.02, `${view.id} @ ${w}x${h}: cx=${ndc.cx.toFixed(4)}`)
      assert.ok(Math.abs(ndc.cy) < 0.02, `${view.id} @ ${w}x${h}: cy=${ndc.cy.toFixed(4)}`)
      assert.ok(ndc.minX >= -0.95 && ndc.maxX <= 0.95, `${view.id} @ ${w}x${h}: X [${ndc.minX.toFixed(3)}, ${ndc.maxX.toFixed(3)}]`)
      assert.ok(ndc.minY >= -0.95 && ndc.maxY <= 0.95, `${view.id} @ ${w}x${h}: Y [${ndc.minY.toFixed(3)}, ${ndc.maxY.toFixed(3)}]`)

      // Multi-album neighbor at offset +1 remains cleanly separated from focus.
      const nextPose = poseBetween(mix, 1, 10, framing.fov, { chance: [0.5, 0.5, 0.5], slot: 1, side: 0, light: false, wider: 1 })
      assert.ok(nextPose.position.distanceTo(pose.position) > 1, `${view.id}: neighbor separates cleanly`)
    }

    // 2. Opened case (body + swung lid) stays centered and unclipped across portrait widths.
    const open = openFrame(aspect, 1)
    const caseMatrix = new Matrix4().compose(open.position, open.quaternion, new Vector3(1, 1, 1))
    if (open.pivot) caseMatrix.multiply(new Matrix4().makeTranslation(open.pivot, 0, 0))
    const lidMatrix = caseMatrix.clone()
      .multiply(new Matrix4().makeTranslation(HINGE_X, 0, 0))
      .multiply(new Matrix4().makeRotationY(-Math.PI))
      .multiply(new Matrix4().makeTranslation(-HINGE_X, 0, 0))
    const openNdc = projectMatrices([caseMatrix, lidMatrix], open.lens, aspect, open.wide, 0, 0)
    assert.ok(Math.abs(openNdc.cx) < 0.05, `open @ ${w}x${h}: cx=${openNdc.cx.toFixed(4)}`)
    assert.ok(Math.abs(openNdc.cy) < 0.05, `open @ ${w}x${h}: cy=${openNdc.cy.toFixed(4)}`)
    assert.ok(openNdc.minX >= -0.95 && openNdc.maxX <= 0.95, `open @ ${w}x${h}: X [${openNdc.minX.toFixed(3)}, ${openNdc.maxX.toFixed(3)}]`)
    assert.ok(openNdc.minY >= -0.95 && openNdc.maxY <= 0.95, `open @ ${w}x${h}: Y [${openNdc.minY.toFixed(3)}, ${openNdc.maxY.toFixed(3)}]`)
  }
})

test('local panel source hygiene: zero innerHTML, localStorage, external URLs, SMTC references, or global hijacks', async () => {
  const localSources = [
    'src/local/protocol.js', 'src/local/bridge.js', 'src/local/flow.js', 'src/local/player.js',
    'src/local/direct.js', 'src/local/scratch.js', 'src/local/stage-wrapper.js',
    'src/local/artwork.js', 'src/local/feeder-worker.js', 'src/local/feeder-worker-client.js', 'src/local/main.js'
  ]
  for (const rel of localSources) {
    const code = await readFile(join(PANEL_DIR, rel), 'utf8')
    assert.equal(/\binnerHTML\b|\bouterHTML\b|\binsertAdjacentHTML\b|\bdocument\.write\b/.test(code), false, `${rel}: no HTML interpolation`)
    assert.equal(/\blocalStorage\b|\bsessionStorage\b/.test(code), false, `${rel}: no session persistence`)
    const withoutSvgNs = code.replaceAll('http://www.w3.org/2000/svg', '')
    assert.equal(/https?:\/\//i.test(withoutSvgNs), false, `${rel}: no network URL`)
    assert.equal(/Shelfworn\.Media|WindowsSessions|GlobalSystemMediaTransportControls|SystemMediaTransportControls/.test(code), false, `${rel}: no SMTC path`)
    assert.equal(/globalThis\.fetch\s*=|globalThis\.Worker\s*=|prototype\.addModule\s*=/.test(code), false, `${rel}: no global replacement`)
  }
  const css = await readFile(join(PANEL_DIR, 'local.css'), 'utf8')
  for (const fontFile of [
    'schibsted-grotesk.woff2',
    'atkinson-hyperlegible-latin.woff2',
    'atkinson-hyperlegible-latin-ext.woff2',
    'literata-latin.woff2',
    'literata-latin-ext.woff2',
    'literata-cyrillic.woff2',
    'inter-cyrillic.woff2'
  ]) {
    assert.ok(css.includes(`./assets/font/${fontFile}`), `local.css loads ${fontFile}`)
  }
})
