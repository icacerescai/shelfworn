// SPDX-License-Identifier: GPL-3.0-or-later
import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { EventEmitter, once } from 'node:events'
import { mkdtemp, realpath, rmdir, unlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PassThrough } from 'node:stream'
import { setTimeout as delay } from 'node:timers/promises'
import { test } from 'node:test'
import { register } from '../../worker/bridge.mjs'
import { artworkUrl, emptyState, validateState } from '../../worker/contract.mjs'
import { connectHelper, verifiedExecutable } from '../../worker/helper.mjs'

const fixture = process.env.SHELFWORN_FIXTURE_DLL
const fixtureExe = process.env.SHELFWORN_FIXTURE_EXE
const dotnet = process.env.SHELFWORN_TEST_DOTNET
const testDir = process.env.SHELFWORN_TEST_DIR || tmpdir()
const png = 'iVBORw0KGgoAAAANSUhEUgAAAAIAAAABCAIAAAB7QOjdAAAAD0lEQVR4nGP4z8DA8J8BAAf/Af8Bf4mnAAAAAElFTkSuQmCC'
const dataUrl = `data:image/png;base64,${png}`
const sourceId = 's11111111111111111111111111111111'
const missingId = 's22222222222222222222222222222222'
const controls = { selection: 'a'.repeat(32), play: false, pause: true, previous: true, next: false, seek: { minMs: 500, maxMs: 9000 } }
const expectedKeys = [...Object.keys(emptyState()).filter(key => !['rate', 'sampledAtMs'].includes(key)), 'epoch', 'sequence'].sort()
const zero = () => new AbortController().signal
/** @param {string} [revision] @param {Record<string, any>} [changes] */
const state = (revision = '1', changes = {}) => ({
  ...emptyState(), revision, status: 'playing', title: 'Fixture <title>',
  sourceId, sources: [{ id: sourceId, label: 'Synthetic player' }],
  positionMs: 1000, durationMs: 10_000, rate: 1, sampledAtMs: Date.now(), hasArt: true,
  artRevision: changes.hasArt === false ? null : '1', controls, ...changes
})

function hasNativeFixture() {
  return Boolean(fixtureExe || (dotnet && fixture))
}

function fixtureJpeg() {
  if (process.env.SHELFWORN_TEST_JPEG) return process.env.SHELFWORN_TEST_JPEG
  if (!hasNativeFixture()) return null
  const cmd = fixtureExe || dotnet
  assert.ok(cmd)
  const args = fixtureExe ? ['jpeg'] : [/** @type {string} */ (fixture), 'jpeg']
  const output = execFileSync(cmd, args, {
    encoding: 'utf8',
    windowsHide: true
  })
  return output.trim()
}

/** @param {any} launch @param {{ waitMs?: number, leaseMs?: number }} [timings] */
function host(launch, timings) {
  /** @type {Map<string, any>} */
  const handlers = new Map()
  const stop = register({ panels: { handle(/** @type {string} */ name, /** @type {any} */ handler) {
    handlers.set(name, handler)
    return { dispose: () => handlers.delete(name) }
  } } }, launch, timings)
  return { handlers, stop, call: (/** @type {string} */ method, /** @type {unknown} */ input, signal = zero(), id = 'instance-1') =>
    handlers.get(method)(input, { panel: { id, surface: 'panel', contributionId: 'now-playing' }, signal }) }
}

/** @param {() => unknown} predicate @param {string} label */
async function until(predicate, label) {
  const deadline = performance.now() + 4000
  while (!predicate()) {
    assert.ok(performance.now() < deadline, label)
    await delay(5)
  }
}

test('state and raster inputs are bounded, typed and canonical', () => {
  assert.ok(validateState(state()))
  assert.ok(validateState(emptyState('denied')))
  for (const change of [
    { sources: [{ id: sourceId, label: '' }, { id: sourceId, label: '' }] },
    { title: 'a'.repeat(385) }, { title: 'x\u0000' }, { sourceId: missingId },
    { rate: Infinity }, { durationMs: -1 }, { status: 'denied' }, { url: 'file://example' },
    { controls: { ...controls, play: true } }, { controls: { ...controls, selection: 'stale' } },
    { controls: { ...controls, seek: { minMs: 2, maxMs: 12_000 } } }
  ]) assert.equal(validateState(state('2', change)), false)
  assert.equal(artworkUrl({ mime: 'image/png', bytes: png }), dataUrl)
  const jpeg = fixtureJpeg()
  assert.ok(jpeg, 'native fixture JPEG is available via SHELFWORN_FIXTURE_EXE or SHELFWORN_TEST_JPEG')
  assert.equal(artworkUrl({ mime: 'image/jpeg', bytes: jpeg }), `data:image/jpeg;base64,${jpeg}`)
  assert.equal(artworkUrl({ mime: 'image/jpeg', bytes: jpeg.slice(0, -8) }), null)
  for (const art of [
    { mime: 'image/svg+xml', bytes: png }, { mime: 'image/jpeg', bytes: png },
    { mime: 'image/png', bytes: png.slice(0, -8) }, { mime: 'image/png', bytes: 'A'.repeat(512 * 1024) },
    { mime: 'image/png', bytes: png.replace('AAAB', 'A AAB') }
  ]) assert.equal(artworkUrl(art), null)
  const oversized = Buffer.from(png, 'base64')
  oversized.writeUInt32BE(2049, 16)
  assert.equal(artworkUrl({ mime: 'image/png', bytes: oversized.toString('base64') }), null)
})

test('control is confined to leased selection, blocks overlap across panels and returns only an acknowledgement', async t => {
  /** @type {any} */
  let events
  /** @type {(v: unknown) => void} */
  let finish = () => {}
  /** @type {Array<{ method: string, input: any, signal: AbortSignal }>} */
  const requests = []
  const h = host(async (/** @type {AbortSignal} */ _signal, /** @type {any} */ listeners) => {
    events = listeners
    events.state(state())
    return { close() {}, request(/** @type {string} */ method, /** @type {any} */ input, /** @type {AbortSignal} */ signal) {
      requests.push({ method, input, signal })
      return new Promise(resolve => { finish = resolve })
    } }
  })
  t.after(h.stop)
  const wrong = { sourceId, selection: 'invalid', action: 'next', positionMs: null }
  await assert.rejects(h.call('control', wrong), { code: 'not_permitted' })
  const initial = await h.call('snapshot', {})
  await h.call('snapshot', {}, zero(), 'other-panel')
  const input = { sourceId, selection: initial.controls.selection, action: 'previous', positionMs: null }
  assert.deepEqual(await h.call('control', { ...input, sourceId: missingId }), { result: 'stale' })
  assert.deepEqual(await h.call('control', { ...input, action: 'next' }), { result: 'unsupported' })
  assert.deepEqual(await h.call('control', { ...input, action: 'seek', positionMs: 499 }), { result: 'invalid' })
  await assert.rejects(h.call('control', { ...input, positionMs: 10 }), { code: 'invalid_params' })
  assert.equal(requests.length, 0)
  const caller = new AbortController()
  const pending = h.call('control', input, caller.signal)
  const cancelled = assert.rejects(pending, { code: 'cancelled' })
  await until(() => requests.length === 1, 'one exact control submitted')
  caller.abort()
  assert.deepEqual(await h.call('control', input, zero(), 'other-panel'), { result: 'busy' })
  assert.equal(requests[0].signal.aborted, false)
  assert.deepEqual(requests[0].input, { ...input, selection: controls.selection })
  finish('rejected')
  await cancelled
  assert.equal((await h.call('snapshot', {})).revision, initial.revision)
  events.state(state('2', { controls: { ...controls, selection: 'b'.repeat(32) } }))
  assert.deepEqual(await h.call('control', input), { result: 'stale' })
  const fresh = await h.call('snapshot', {})
  const seek = h.call('control', { ...input, selection: fresh.controls.selection, action: 'seek', positionMs: 9000 })
  await until(() => requests.length === 2, 'new valid seek')
  finish('accepted')
  assert.deepEqual(await seek, { result: 'accepted' })
  assert.equal((await h.call('snapshot', {})).revision, fresh.revision)
})

test('fixed identity refuses tampered and unlisted files', async () => {
  const folder = await realpath(await mkdtemp(join(testDir, 'identity-')))
  const exe = join(folder, 'Shelfworn.Media.exe')
  const extra = join(folder, 'extra.dll')
  const good = 'inert content'
  const digests = { 'Shelfworn.Media.exe': createHash('sha256').update(good).digest('hex') }
  try {
    await writeFile(exe, good)
    assert.equal(await verifiedExecutable(folder, digests), exe)
    await writeFile(extra, 'inert extra')
    await assert.rejects(verifiedExecutable(folder, digests), { code: 'unavailable' })
    await unlink(extra)
    await writeFile(exe, 'changed inert content')
    await assert.rejects(verifiedExecutable(folder, digests), { code: 'unavailable' })
  } finally {
    await unlink(exe).catch(() => {})
    await unlink(extra).catch(() => {})
    await rmdir(folder)
  }
})

test('an oversized stdio frame closes the helper connection without forwarding data', async () => {
  const child = Object.assign(new EventEmitter(), { stdin: new PassThrough(), stdout: new PassThrough() })
  child.stdin.once('finish', () => {
    child.stdout.end()
    child.emit('close', 0, null)
  })
  let states = 0
  let losses = 0
  const connection = connectHelper(child, { state: () => states++, lost: () => losses++ })
  child.stdout.write(Buffer.alloc(600 * 1024, 65))
  child.stdout.write(Buffer.from('A'))
  assert.equal(losses, 1)
  assert.equal(states, 0)
  await connection.close()
  assert.equal(child.stdout.listenerCount('data'), 0)
})

test('exact panel requests reject invalid input and discard late art on the new revision', async t => {
  /** @type {(s: any) => void} */
  let receive = () => {}
  /** @type {((v: unknown) => void) | undefined} */
  let completeArt
  let artworkCalls = 0
  let closed = 0
  const app = host(async (/** @type {AbortSignal} */ _, /** @type {any} */ listeners) => {
    receive = listeners.state
    queueMicrotask(() => receive(state()))
    return {
      close: async () => { closed++ },
      request: async (/** @type {string} */ method, /** @type {any} */ input) => {
        if (method === 'artwork') {
          artworkCalls++
          assert.equal(input.revision, '1')
          return new Promise(resolve => { completeArt = resolve })
        }
        receive(state('3', { manual: input.sourceId !== null }))
      }
    }
  }, { waitMs: 50, leaseMs: 500 })
  t.after(app.stop)
  assert.deepEqual([...app.handlers.keys()], ['snapshot', 'wait', 'artwork', 'select', 'control'])
  await assert.rejects(app.call('snapshot', { path: 'irrelevant' }), { code: 'invalid_params' })
  await assert.rejects(app.call('wait', { revision: 123 }), { code: 'invalid_params' })
  assert.deepEqual(await app.call('artwork', { revision: 'stale' }), { revision: 'stale', dataUrl: null })
  const initial = await app.call('snapshot', {})
  assert.deepEqual(Object.keys(initial).sort(), expectedKeys)
  assert.equal(initial.title, 'Fixture <title>')
  const wait = app.call('wait', { revision: initial.revision })
  await assert.rejects(app.call('wait', { revision: initial.revision }), { code: 'conflict' })
  await assert.rejects(app.call('select', { sourceId: missingId, intent: 1 }), { code: 'conflict' })
  const art = app.call('artwork', { revision: initial.artRevision })
  await until(() => completeArt, 'artwork call reached helper')
  receive(state('2', { status: 'paused', rate: 0, title: 'New title', hasArt: false }))
  const updated = await wait
  assert.notEqual(updated.revision, initial.revision)
  assert.equal(updated.status, 'paused')
  assert.ok(completeArt)
  completeArt(dataUrl)
  assert.deepEqual(await art, { revision: initial.artRevision, dataUrl: null })
  assert.deepEqual(await app.call('artwork', { revision: initial.artRevision }), { revision: initial.artRevision, dataUrl: null })
  assert.equal(artworkCalls, 1)
  assert.equal((await app.call('select', { sourceId, intent: 2 })).manual, true)
  await assert.rejects(app.call('select', { sourceId: null, intent: 1 }), { code: 'conflict' })
  await app.stop()
  assert.equal(closed, 1)
})

test('wait timeout preserves the revision, renews the lease, and expiry closes it', async t => {
  let closed = 0
  const app = host(async (/** @type {AbortSignal} */ _, /** @type {any} */ listeners) => {
    listeners.state(state())
    return { close: async () => { closed++ } }
  }, { waitMs: 25, leaseMs: 125 })
  t.after(app.stop)
  const first = await app.call('snapshot', {})
  const second = await app.call('wait', { revision: first.revision })
  assert.equal(second.revision, first.revision)
  assert.ok(second.positionMs > first.positionMs)
  assert.equal(closed, 0)
  await until(() => closed === 1, 'lease expiry closed the last reader')
})

test('production wait returns the same revision after fifteen seconds', { timeout: 20_000 }, async t => {
  const app = host(async (/** @type {AbortSignal} */ _, /** @type {any} */ listeners) => {
    listeners.state(state())
    return { close: async () => {} }
  })
  t.after(app.stop)
  const first = await app.call('snapshot', {})
  const start = performance.now()
  const waited = await app.call('wait', { revision: first.revision })
  assert.equal(waited.revision, first.revision)
  assert.ok(performance.now() - start >= 14_900)
})

test('panel instances keep independent waits and release the helper after the last close', async t => {
  let closed = 0
  let started = 0
  const app = host(async (/** @type {AbortSignal} */ _, /** @type {any} */ listeners) => {
    started++
    listeners.state(state())
    return { close: async () => { closed++ } }
  })
  t.after(app.stop)
  const first = new AbortController()
  const second = new AbortController()
  const one = await app.call('snapshot', {}, first.signal, 'window-one')
  const two = await app.call('snapshot', {}, second.signal, 'window-two')
  assert.equal(started, 1)
  const waitOne = app.call('wait', { revision: one.revision }, first.signal, 'window-one')
  const waitTwo = app.call('wait', { revision: two.revision }, second.signal, 'window-two')
  first.abort()
  await assert.rejects(waitOne, { code: 'cancelled' })
  assert.equal(closed, 0)
  second.abort()
  await assert.rejects(waitTwo, { code: 'cancelled' })
  await app.stop()
  assert.equal(closed, 1)
  assert.equal(app.handlers.size, 0)
})

function startFixture(mode = 'pipe') {
  const cmd = fixtureExe || dotnet
  assert.ok(cmd)
  return spawn(cmd, fixtureExe ? [mode] : [/** @type {string} */ (fixture), mode], {
    shell: false, windowsHide: true, stdio: ['pipe', 'pipe', 'ignore']
  })
}

test('ten fixture process cycles close stdin, exit normally and detach all bridge listeners', { timeout: 30_000 }, async t => {
  /** @type {Array<{ child: import('node:child_process').ChildProcess, result: Promise<any[]> }>} */
  const children = []
  const app = host(async (/** @type {AbortSignal} */ _, /** @type {any} */ listeners) => {
    const child = startFixture()
    const result = once(child, 'close')
    children.push({ child, result })
    return connectHelper(child, listeners)
  })
  t.after(app.stop)
  /** @type {string | undefined} */
  let previousRevision
  /** @type {string | undefined} */
  let previousId
  for (let index = 0; index < 10; index++) {
    const controller = new AbortController()
    let snapshot = await app.call('snapshot', {}, controller.signal)
    while (!snapshot.hasArt) snapshot = await app.call('wait', { revision: snapshot.revision }, controller.signal)
    assert.equal(snapshot.title, 'Synthetic Track')
    assert.notEqual(snapshot.revision, previousRevision)
    assert.notEqual(snapshot.sourceId, previousId)
    previousRevision = snapshot.revision
    previousId = snapshot.sourceId
    assert.deepEqual(await app.call('artwork', { revision: snapshot.artRevision }), { revision: snapshot.artRevision, dataUrl })
    if (index === 0) {
      const target = { sourceId: snapshot.sourceId, selection: snapshot.controls.selection }
      assert.deepEqual(await app.call('control', { ...target, action: 'pause', positionMs: null }), { result: 'rejected' })
      assert.deepEqual(await app.call('control', { ...target, action: 'seek', positionMs: 9500 }), { result: 'rejected' })
      assert.equal((await app.call('snapshot', {})).revision, snapshot.revision)
      snapshot = await app.call('select', { sourceId: snapshot.sourceId, intent: 1 })
      assert.equal(snapshot.manual, true)
      assert.deepEqual(await app.call('control', { ...target, action: 'previous', positionMs: null }), { result: 'stale' })
      snapshot = await app.call('select', { sourceId: null, intent: 2 })
      assert.equal(snapshot.manual, false)
    }
    const outstanding = app.call('wait', { revision: snapshot.revision }, controller.signal)
    controller.abort()
    await assert.rejects(outstanding, { code: 'cancelled' })
    const entry = children.at(-1)
    assert.ok(entry)
    const { child, result } = entry
    assert.deepEqual(await result, [0, null])
    assert.equal(child.stdout?.listenerCount('data'), 0)
    assert.equal(child.stdout?.listenerCount('error'), 0)
    assert.equal(child.stdin?.listenerCount('error'), 0)
    assert.equal(child.listenerCount('error'), 0)
  }
  assert.equal(children.length, 10)
})

test('denied startup is sanitized and cleanly terminates', async t => {
  /** @type {Promise<any[]> | undefined} */
  let exited
  const app = host(async (/** @type {AbortSignal} */ _, /** @type {any} */ listeners) => {
    const child = startFixture('denied')
    exited = once(child, 'close')
    return connectHelper(child, listeners)
  })
  t.after(app.stop)
  const denied = await app.call('snapshot', {})
  assert.equal(denied.status, 'denied')
  assert.equal(denied.sourceId, null)
  assert.equal(denied.title, '')
  assert.deepEqual(denied.sources, [])
  assert.equal(denied.hasArt, false)
  await app.stop()
  assert.deepEqual(await exited, [0, null])
})

test('unexpected helper loss clears existing details and snapshot reconnects', async t => {
  /** @type {() => void} */
  let lost = () => {}
  let starts = 0
  const app = host(async (/** @type {AbortSignal} */ _, /** @type {any} */ listeners) => {
    starts++
    lost = listeners.lost
    listeners.state(state(String(starts)))
    return { close: async () => {} }
  }, { waitMs: 40, leaseMs: 500 })
  t.after(app.stop)
  const before = await app.call('snapshot', {})
  const waiting = app.call('wait', { revision: before.revision })
  lost()
  await assert.rejects(waiting, { code: 'unavailable' })
  assert.deepEqual(await app.call('artwork', { revision: before.revision }), { revision: before.revision, dataUrl: null })
  const resumed = await app.call('snapshot', {})
  assert.equal(resumed.status, 'playing')
  assert.notEqual(resumed.revision, before.revision)
  assert.equal(starts, 2)
})

test('malformed native command exits with input still open', { timeout: 10_000 }, async t => {
  const child = startFixture()
  t.after(() => { if (child.exitCode === null && child.signalCode === null) child.kill() })
  const exited = once(child, 'close')
  child.stdout.resume()
  child.stdin.write('{"id":1,"method":"unexpected","sourceId":null}\n')
  assert.deepEqual(await exited, [2, null])
})
