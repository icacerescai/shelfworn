import assert from 'node:assert/strict'
import test from 'node:test'
import { createPanelTransport, WAIT_TIMEOUT_MS } from '../../panel/src/now-playing/transport.js'

const VALID_PNG_URL = `data:image/png;base64,${Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
  0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52
]).toString('base64')}`

function deferred() {
  /** @type {(v: unknown) => void} */
  let resolve = () => {}
  /** @type {(e: unknown) => void} */
  let reject = () => {}
  const promise = new Promise((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

/** @param {Record<string, any>} [overrides] */
function makeState(overrides = {}) {
  return {
    revision: 'rev-1',
    sequence: Number((overrides.revision ?? 'rev-1').match(/\d+$/)?.[0] ?? 0),
    epoch: 'fixture-worker',
    status: 'playing',
    sourceId: 's1',
    manual: false,
    sources: [
      { id: 's1', label: 'Player One' },
      { id: 's2', label: 'Player Two' }
    ],
    title: 'Track One',
    artist: 'Artist One',
    album: 'Album One',
    positionMs: 1000,
    durationMs: 60000,
    hasArt: true,
    artRevision: 'art-1',
    ...overrides
  }
}

test('transport executes snapshot -> single serialized wait with 18s timeout -> artwork and discards stale art on revision change', async () => {
  /** @type {Array<{ name: string, input: any, opts: any, d: ReturnType<typeof deferred> }>} */
  const calls = []
  let activeWaits = 0
  let maxActiveWaits = 0

  /** @type {import('../../panel/src/now-playing/transport.js').RequestFn} */
  const request = (name, input, opts) => {
    const d = deferred()
    if (name === 'wait') {
      activeWaits++
      maxActiveWaits = Math.max(maxActiveWaits, activeWaits)
      d.promise.finally(() => { activeWaits-- }).catch(() => {})
    }
    opts?.signal?.addEventListener('abort', () => {
      d.reject(new Error('aborted'))
    }, { once: true })
    calls.push({ name, input, opts, d })
    return d.promise
  }

  /** @type {any[]} */
  const states = []
  /** @type {any[]} */
  const arts = []

  const transport = createPanelTransport({
    request,
    onState: (s, meta) => states.push({ s, meta }),
    onArtwork: (a) => arts.push(a),
    backoffBaseMs: 20,
    backoffMaxMs: 80
  })

  transport.start()
  assert.equal(calls.length, 1)
  assert.equal(calls[0].name, 'snapshot')
  assert.deepEqual(calls[0].input, {})

  // Resolve initial snapshot with rev-1
  calls[0].d.resolve(makeState({ revision: 'rev-1', hasArt: true }))
  await new Promise((r) => setTimeout(r, 10))

  // Expect artwork(rev-1) and one wait(rev-1) with timeoutMs === 18000
  const art1 = calls.find((c) => c.name === 'artwork' && c.input.revision === 'art-1')
  const wait1 = calls.find((c) => c.name === 'wait' && c.input.revision === 'rev-1')
  assert.ok(art1)
  assert.ok(wait1)
  assert.equal(wait1.opts.timeoutMs, WAIT_TIMEOUT_MS)
  assert.equal(WAIT_TIMEOUT_MS, 18_000)
  assert.equal(maxActiveWaits, 1)

  // Before art1 returns, rev-2 arrives on wait1 -> art1 MUST be aborted and never applied
  wait1.d.resolve(makeState({ revision: 'rev-2', title: 'Track Two', artRevision: 'art-2' }))
  await new Promise((r) => setTimeout(r, 10))
  assert.equal(art1.opts.signal.aborted, true)

  // Even if art1 tries to resolve late, rev-2 art request is the only active one
  const art2 = calls.find((c) => c.name === 'artwork' && c.input.revision === 'art-2')
  assert.ok(art2)
  art2.d.resolve({ revision: 'art-2', dataUrl: VALID_PNG_URL })
  await new Promise((r) => setTimeout(r, 10))

  const latestArt = arts[arts.length - 1]
  assert.equal(latestArt.revision, 'art-2')
  assert.equal(latestArt.status, 'ready')
  assert.equal(latestArt.dataUrl, VALID_PNG_URL)

  // Dispose aborts active wait cleanly
  const wait2 = calls.find((c) => c.name === 'wait' && c.input.revision === 'rev-2')
  assert.ok(wait2)
  transport.dispose()
  assert.equal(wait2.opts.signal.aborted, true)
  assert.equal(maxActiveWaits, 1)
})

test('transport select preserves the active lease and supports null automatic mode', async () => {
  /** @type {Array<{ name: string, input: any, opts: any, d: ReturnType<typeof deferred> }>} */
  const calls = []
  /** @type {import('../../panel/src/now-playing/transport.js').RequestFn} */
  const request = (name, input, opts) => {
    const d = deferred()
    opts?.signal?.addEventListener('abort', () => d.reject(new Error('aborted')), { once: true })
    calls.push({ name, input, opts, d })
    return d.promise
  }

  const transport = createPanelTransport({
    request,
    onState: () => {},
    onArtwork: () => {}
  })

  transport.start()
  calls[0].d.resolve(makeState({ revision: 'r1', hasArt: false }))
  await new Promise((r) => setTimeout(r, 10))

  // Unknown source ID rejected locally without sending select
  const rejected = await transport.selectSource('non-existent-id')
  assert.equal(rejected, false)
  assert.equal(calls.some((c) => c.name === 'select'), false)

  // Valid opaque source ID stays leased during selection.
  const activeWait = calls.find((c) => c.name === 'wait')
  assert.ok(activeWait)
  const selectPromise = transport.selectSource('s2')
  assert.equal(activeWait.opts.signal.aborted, false)

  const selectCall = calls.find((c) => c.name === 'select')
  assert.ok(selectCall)
  assert.deepEqual(selectCall.input, { sourceId: 's2', intent: 1 })
  selectCall.d.resolve(makeState({ revision: 'r2', sourceId: 's2', manual: true, hasArt: false }))
  assert.equal(await selectPromise, true)
  assert.equal(calls.filter((c) => c.name === 'wait').length, 1)

  // Automatic mode (null) works too
  const autoPromise = transport.selectSource(null)
  const autoCall = calls.filter((c) => c.name === 'select')[1]
  assert.deepEqual(autoCall.input, { sourceId: null, intent: 2 })
  autoCall.d.resolve(makeState({ revision: 'r3', sourceId: 's1', manual: false, hasArt: false }))
  assert.equal(await autoPromise, true)
  activeWait.d.resolve(makeState({ revision: 'r1', hasArt: false }))
  await new Promise((r) => setImmediate(r))
  assert.equal(transport.getState()?.revision, 'r3')
  assert.deepEqual(calls.filter((c) => c.name === 'wait').at(-1)?.input, { revision: 'r3' })

  transport.dispose()
})

test('pending selections keep consuming waits, fence old replies and refresh conflicts in the existing lease', async t => {
  /** @type {Array<{ name: string, input: any, signal: AbortSignal | undefined, d: ReturnType<typeof deferred> }>} */
  const calls = []
  /** @type {any[]} */
  const states = []
  /** @type {any[]} */
  const art = []
  let waits = 0
  let peak = 0
  const transport = createPanelTransport({
    request(name, input, opts) {
      const signal = opts?.signal
      const d = deferred()
      calls.push({ name, input, signal, d })
      if (name === 'wait') {
        peak = Math.max(peak, ++waits)
        signal?.addEventListener('abort', () => d.reject(new Error('closed')), { once: true })
        return d.promise.finally(() => waits--)
      }
      return d.promise
    },
    onState: state => states.push(state),
    onArtwork: frame => art.push(frame)
  })
  t.after(() => transport.dispose())
  const flush = () => new Promise(resolve => setImmediate(resolve))
  /** @param {string} name */
  const last = name => {
    const found = calls.findLast(call => call.name === name)
    assert.ok(found, `missing ${name}`)
    return found
  }
  transport.start()
  last('snapshot').d.resolve(makeState())
  await flush()
  const initialArt = last('artwork')
  const firstSelect = transport.selectSource('s2')
  const oldReply = last('select')
  const newerSelect = transport.selectSource(null)
  const newestReply = last('select')
  assert.equal(oldReply.signal?.aborted, true)
  assert.deepEqual(newestReply.input, { sourceId: null, intent: 2 })

  const authoritative = makeState({ revision: 'rev-4', title: 'Current Track', artRevision: 'art-4' })
  last('wait').d.resolve(authoritative)
  await flush()
  assert.equal(transport.getState()?.title, 'Current Track')
  assert.equal(initialArt.signal?.aborted, true)
  assert.equal(last('wait').input.revision, 'rev-4')
  initialArt.d.resolve({ revision: 'art-1', dataUrl: VALID_PNG_URL })
  last('artwork').d.resolve({ revision: 'art-4', dataUrl: VALID_PNG_URL })
  oldReply.d.resolve(makeState({ revision: 'rev-3', title: 'Obsolete Manual Track', manual: true }))
  newestReply.d.resolve(makeState({ revision: 'rev-2', title: 'Obsolete Auto Track' }))
  assert.equal(await firstSelect, false)
  assert.equal(await newerSelect, true)
  assert.equal(transport.getState()?.revision, 'rev-4')
  assert.equal(art.at(-1).revision, 'art-4')
  assert.equal(art.at(-1).status, 'ready')

  const conflict = transport.selectSource('s2')
  const standingWait = last('wait')
  last('select').d.reject(Object.assign(new Error('gone'), { code: 'conflict' }))
  await flush()
  assert.deepEqual(last('snapshot').input, { refresh: true })
  assert.equal(standingWait.signal?.aborted, false)
  assert.equal(transport.getState()?.title, 'Current Track')
  const refresh = last('snapshot')
  const remaining = makeState({ revision: 'rev-6', title: 'Current Track', artRevision: 'art-4',
    sources: [{ id: 's1', label: 'Player One' }] })
  standingWait.d.resolve(remaining)
  await flush()
  refresh.d.resolve({ ...authoritative, revision: 'rev-5', sequence: 5 })
  assert.equal(await conflict, false)
  assert.deepEqual(transport.getState()?.sources.map(source => source.id), ['s1'])
  assert.equal(transport.getState()?.title, 'Current Track')
  assert.equal(art.at(-1).revision, 'art-4')
  assert.ok(states.every(state => !state.title.startsWith('Obsolete') && state.status !== 'unavailable'))
  const finalWait = last('wait')
  transport.dispose()
  await flush()
  assert.equal(finalWait.signal?.aborted, true)
  assert.equal(waits, 0)
  assert.equal(peak, 1)
})

test('transport clears stale data on error and reconnects via snapshot with backoff', async () => {
  let snapshotCount = 0
  /** @type {any[]} */
  const received = []
  /** @type {any[]} */
  const arts = []

  /** @type {import('../../panel/src/now-playing/transport.js').RequestFn} */
  const request = async (name) => {
    if (name === 'snapshot') {
      snapshotCount++
      if (snapshotCount === 1) return makeState({ revision: 'r1', hasArt: false })
      return makeState({ revision: 'r2', title: 'Recovered Track', hasArt: false })
    }
    if (name === 'wait') {
      if (snapshotCount === 1) throw Object.assign(new Error('pipe closed'), { code: 'unavailable' })
      return new Promise(() => {})
    }
    return { revision: 'r1', dataUrl: null }
  }

  const transport = createPanelTransport({
    request,
    onState: (s, meta) => received.push({ s, meta }),
    onArtwork: (a) => arts.push(a),
    backoffBaseMs: 25,
    backoffMaxMs: 50
  })

  transport.start()
  await new Promise((r) => setTimeout(r, 80))

  // Must have observed a cleared unavailable state in between, then recovered via snapshot #2
  const disconnected = received.find((x) => x.s.status === 'unavailable' && x.meta.reconnecting === true)
  assert.ok(disconnected)
  assert.equal(disconnected.s.title, '')
  assert.equal(disconnected.s.hasArt, false)
  assert.ok(snapshotCount >= 2)
  assert.equal(received[received.length - 1].s.title, 'Recovered Track')

  transport.dispose()
})

test('a restarted worker can deliver a lower sequence without reviving the previous epoch', async t => {
  /** @type {any[]} */
  const observed = []
  let snapshots = 0
  let waits = 0
  const transport = createPanelTransport({
    request: async (name, _, opts) => {
      if (name === 'snapshot') {
        snapshots++
        return snapshots === 1
          ? makeState({ revision: 'rev-8', hasArt: false })
          : makeState({ revision: 'rev-1', epoch: 'replacement', title: 'New worker track', hasArt: false })
      }
      waits++
      if (waits === 1) return makeState({ revision: 'rev-1', epoch: 'replacement', title: 'Not yet snapshotted', hasArt: false })
      return new Promise((_, reject) => opts?.signal?.addEventListener('abort', () => reject(new Error('closed')), { once: true }))
    },
    onState: state => observed.push(state),
    onArtwork: () => {},
    backoffBaseMs: 5
  })
  t.after(() => transport.dispose())
  transport.start()
  await new Promise(resolve => setTimeout(resolve, 40))
  assert.equal(snapshots, 2)
  assert.ok(observed.some(state => state.status === 'unavailable'))
  assert.ok(observed.every(state => state.title !== 'Not yet snapshotted'))
  assert.equal(transport.getState()?.title, 'New worker track')
})
