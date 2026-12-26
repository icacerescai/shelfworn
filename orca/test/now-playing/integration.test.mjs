// SPDX-License-Identifier: GPL-3.0-or-later
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { setTimeout as delay } from 'node:timers/promises'
import test from 'node:test'
import { createPanelTransport } from '../../panel/src/now-playing/transport.js'
import { register } from '../../worker/bridge.mjs'
import { emptyState } from '../../worker/contract.mjs'
import { connectHelper } from '../../worker/helper.mjs'

const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAIAAAABCAIAAAB7QOjdAAAAD0lEQVR4nGP4z8DA8J8BAAf/Af8Bf4mnAAAAAElFTkSuQmCC'
const first = 's11111111111111111111111111111111'
const second = 's22222222222222222222222222222222'

/** @param {string} mode */
function spawnFixture(mode) {
  const exe = process.env.SHELFWORN_FIXTURE_EXE
  const cmd = exe || process.env.SHELFWORN_TEST_DOTNET
  assert.ok(cmd)
  return spawn(cmd, exe ? [mode] : [/** @type {string} */ (process.env.SHELFWORN_FIXTURE_DLL), mode], {
    shell: false, windowsHide: true, stdio: ['pipe', 'pipe', 'ignore']
  })
}

/** @param {any} launch @param {any} t @param {{ waitMs?: number, leaseMs?: number }} [timings] */
function bind(launch, t, timings) {
  /** @type {Map<string, any>} */
  const callbacks = new Map()
  /** @type {Array<{ state: any, meta: any }>} */
  const states = []
  /** @type {any[]} */
  const art = []
  /** @type {Array<{ name: string, input: any, signal: AbortSignal | undefined }>} */
  const calls = []
  const stop = register({ panels: { handle(/** @type {string} */ name, /** @type {any} */ callback) {
    callbacks.set(name, callback)
    return { dispose: () => callbacks.delete(name) }
  } } }, launch, timings)
  /** @param {string} name @param {unknown} input @param {{ signal?: AbortSignal }} [opts] */
  const request = (name, input, { signal } = {}) => {
    calls.push({ name, input, signal })
    return callbacks.get(name)(input, { panel: { id: 'fixture-panel-instance', contributionId: 'now-playing', surface: 'panel' }, signal })
  }
  const panel = createPanelTransport({
    request,
    onState: (state, meta) => states.push({ state, meta }),
    onArtwork: frame => art.push(frame),
    backoffBaseMs: 10
  })
  t.after(async () => { panel.dispose(); await stop() })
  return { panel, request, states, art, calls, stop }
}

/** @param {() => unknown} predicate @param {string} label */
async function until(predicate, label) {
  const end = performance.now() + 4000
  while (!predicate()) {
    assert.ok(performance.now() < end, label)
    await delay(5)
  }
}

test('panel and worker share selection, superseded artwork, pause and lost-pipe recovery', async t => {
  let launchCount = 0
  let closeCount = 0
  /** @type {(s: any) => void} */
  let publish = () => {}
  /** @type {() => void} */
  let lose = () => {}
  /** @type {((v: unknown) => void) | undefined} */
  let answerArt
  /** @type {AbortSignal | undefined} */
  let signalForArt
  let revision = 0
  /** @param {Record<string, any>} [overrides] */
  function update(overrides = {}) {
    publish({
      ...emptyState(), revision: String(++revision), status: 'playing', sourceId: first,
      sources: [{ id: first, label: 'Synthetic A' }, { id: second, label: 'Synthetic B' }],
      title: 'Synthetic initial', artRevision: overrides.hasArt ? String(revision) : null, ...overrides
    })
  }
  const { panel, request, states, art, calls, stop } = bind(async (/** @type {AbortSignal} */ _, /** @type {any} */ listeners) => {
    launchCount++
    publish = listeners.state
    lose = listeners.lost
    update({ title: launchCount === 1 ? 'Synthetic initial' : 'Synthetic recovered', hasArt: launchCount === 1 })
    return {
      close: async () => { closeCount++ },
      async request(/** @type {string} */ method, /** @type {any} */ input, /** @type {AbortSignal} */ signal) {
        if (method === 'artwork') {
          signalForArt = signal
          return new Promise(resolve => { answerArt = resolve })
        }
        update({ sourceId: input.sourceId ?? first, manual: input.sourceId !== null, title: 'Synthetic selection' })
      }
    }
  }, t)
  panel.start()
  await until(() => Boolean(answerArt) && calls.some(call => call.name === 'wait'), 'initial snapshot, artwork and wait')
  const retiredRevision = panel.getState()?.artRevision
  const visibility = calls.find(call => call.name === 'wait')?.signal
  assert.equal(await panel.selectSource(second), true)
  assert.equal(visibility?.aborted, false)
  assert.equal(panel.getState()?.sourceId, second)
  assert.equal(panel.getState()?.manual, true)
  assert.equal(signalForArt?.aborted, true)
  assert.ok(answerArt)
  answerArt(png)
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(art.some(value => value.revision === retiredRevision && value.dataUrl), false)
  assert.equal(art.at(-1).dataUrl, null)
  assert.deepEqual(await request('artwork', { revision: retiredRevision }), { revision: retiredRevision, dataUrl: null })
  assert.equal(await panel.selectSource(null), true)
  assert.equal(panel.getState()?.manual, false)
  update({ title: 'Synthetic paused', status: 'paused', positionMs: 1000, durationMs: 5000, sampledAtMs: Date.now(), rate: 0 })
  await until(() => panel.getState()?.status === 'paused', 'paused state')
  assert.equal(panel.getState()?.positionMs, 1000)
  await assert.rejects(request('wait', { revision: 'x'.repeat(129) }), { code: 'invalid_params' })
  await assert.rejects(request('snapshot', { unexpected: true }), { code: 'invalid_params' })
  assert.equal(launchCount, 1)
  lose()
  await until(() => panel.getState()?.title === 'Synthetic recovered', 'automatic snapshot reconnect')
  assert.ok(states.some(entry => entry.state.status === 'unavailable' && entry.state.title === '' && entry.meta.reconnecting))
  assert.equal(launchCount, 2)
  panel.dispose()
  await stop()
  assert.equal(closeCount, 2)
})

test('panel transports real private stdio to an inert native fixture', { timeout: 10_000 }, async t => {
  /** @type {Promise<any[]> | undefined} */
  let exited
  const { panel, art, stop } = bind(async (/** @type {AbortSignal} */ _, /** @type {any} */ listeners) => {
    const child = spawnFixture('pipe')
    exited = once(child, 'close')
    return connectHelper(child, listeners)
  }, t)
  panel.start()
  await until(() => art.at(-1)?.dataUrl === png, 'artwork through native fixture, worker and panel')
  const state = panel.getState()
  assert.ok(state)
  assert.equal(state.title, 'Synthetic Track')
  assert.equal(await panel.selectSource(state.sourceId), true)
  assert.equal(panel.getState()?.manual, true)
  assert.equal(await panel.selectSource(null), true)
  assert.equal(panel.getState()?.manual, false)
  panel.dispose()
  await stop()
  assert.deepEqual(await exited, [0, null])
})

test('panel keeps visible artwork through pause, resume and a position-only update', async t => {
  /** @type {(s: any) => void} */
  let publish = () => {}
  let requests = 0
  const fixture = {
    ...emptyState(), sourceId: first, sources: [{ id: first, label: 'Synthetic A' }],
    title: 'Same track', durationMs: 10_000, artRevision: '1', hasArt: true
  }
  /** @param {string} revision @param {string} status @param {number} positionMs @param {string} [artRevision] */
  function update(revision, status, positionMs, artRevision = '1') {
    publish({ ...fixture, revision, status, positionMs, rate: status === 'playing' ? 1 : 0,
      sampledAtMs: Date.now(), artRevision })
  }
  const { panel, art } = bind(async (/** @type {AbortSignal} */ _, /** @type {any} */ listeners) => {
    publish = listeners.state
    update('1', 'playing', 1000)
    return { close: async () => {}, async request() { requests++; return png } }
  }, t)
  panel.start()
  await until(() => art.at(-1)?.dataUrl === png, 'initial visible art')
  const previousArt = art.at(-1)
  const eventCount = art.length
  /** @type {Array<[string, string, number]>} */
  const steps = [['2', 'paused', 1400], ['3', 'playing', 1400], ['4', 'playing', 3400]]
  for (const [revision, status, ms] of steps) {
    update(revision, status, ms)
    await until(() => panel.getState()?.status === status && (panel.getState()?.positionMs ?? -1) >= ms, revision)
    assert.equal(panel.getState()?.artRevision, previousArt.revision)
    assert.equal(art.length, eventCount)
    assert.equal(art.at(-1), previousArt)
  }
  assert.equal(requests, 1)
  update('5', 'playing', 3550, '2')
  await until(() => art.at(-1)?.dataUrl === png && art.at(-1).revision !== previousArt.revision, 'same-track replacement')
  assert.equal(art[eventCount].status, 'loading')
  assert.equal(art[eventCount].dataUrl, null)
  assert.equal(requests, 2)
})

for (const failure of ['denied', 'unavailable']) {
  test(`explicit Retry recovers a terminal ${failure} fixture without restarting on ordinary snapshots`, { timeout: 10_000 }, async t => {
    /** @type {Array<Promise<any[]>>} */
    const children = []
    const { panel, request, calls, stop } = bind(async (/** @type {AbortSignal} */ _, /** @type {any} */ listeners) => {
      const child = spawnFixture(children.length ? 'pipe' : failure)
      children.push(once(child, 'close'))
      return connectHelper(child, listeners)
    }, t, { waitMs: 20 })
    panel.start()
    await until(() => panel.getState()?.status === failure && calls.some(call => call.name === 'wait'), 'terminal state and wait')
    assert.deepEqual(await children[0], [0, null])
    assert.equal((await request('snapshot', {})).status, failure)
    assert.equal(children.length, 1)
    panel.retryNow()
    const overlap = request('snapshot', { retry: true })
    assert.equal((await overlap).status, 'playing')
    await until(() => panel.getState()?.title === 'Synthetic Track', 'recovered from terminal state')
    assert.equal(calls.filter(call => call.name === 'snapshot' && call.input.retry).length, 2)
    assert.equal(children.length, 2)
    panel.dispose()
    await stop()
    assert.deepEqual(await children[1], [0, null])
  })
}

test('pending worker selections deliver authoritative art and track updates, and a source conflict keeps the lease', async t => {
  /** @type {(patch?: Record<string, any>) => void} */
  let update = () => {}
  let revision = 0
  let closes = 0
  /** @type {Array<{ sourceId: string | null, resolve: (v?: unknown) => void, reject: (e: unknown) => void }>} */
  const pending = []
  const sources = [{ id: first, label: 'Synthetic A' }, { id: second, label: 'Synthetic B' }]
  const fixture = bind(async (/** @type {AbortSignal} */ _, /** @type {any} */ listeners) => {
    update = (patch = {}) => listeners.state({
      ...emptyState(), revision: String(++revision), status: 'playing',
      sourceId: first, sources, title: 'Initial track', ...patch
    })
    update()
    return { close: async () => { closes++ }, request(/** @type {string} */ method, /** @type {any} */ input) {
      if (method === 'artwork') return Promise.resolve(png)
      return new Promise((resolve, reject) => pending.push({ sourceId: input.sourceId, resolve, reject }))
    } }
  }, t)
  const { panel, art, calls, stop } = fixture
  panel.start()
  await until(() => panel.getState()?.title === 'Initial track', 'initial track')
  const selectOld = panel.selectSource(second)
  await until(() => pending.length === 1, 'first selection sent')
  update({ title: 'Updated track', hasArt: true, artRevision: '1' })
  await until(() => panel.getState()?.title === 'Updated track' && art.at(-1)?.dataUrl === png, 'updates during selection')
  const selectNew = panel.selectSource(null)
  await until(() => pending.length === 2, 'latest selection sent')
  assert.equal(pending[1].sourceId, null)
  pending[1].resolve()
  assert.equal(await selectNew, true)
  pending[0].resolve()
  assert.equal(await selectOld, false)
  assert.equal(panel.getState()?.title, 'Updated track')
  const conflict = panel.selectSource(second)
  await until(() => pending.length === 3, 'conflicting selection sent')
  const wait = calls.findLast(call => call.name === 'wait')
  update({ title: 'Updated track', hasArt: true, artRevision: '1', sources: [sources[0]] })
  pending[2].reject(Object.assign(new Error('gone'), { code: 'unknown_source' }))
  assert.equal(await conflict, false)
  assert.equal(wait?.signal?.aborted, false)
  assert.ok(calls.some(call => call.name === 'snapshot' && call.input.refresh))
  assert.equal(panel.getState()?.sources.length, 1)
  assert.equal(panel.getState()?.title, 'Updated track')
  assert.equal(art.at(-1).dataUrl, png)
  assert.equal(closes, 0)
  panel.dispose()
  await stop()
  assert.equal(closes, 1)
})
