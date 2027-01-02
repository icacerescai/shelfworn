import assert from 'node:assert/strict'
import test from 'node:test'
import { discs, fakePage } from './fixtures/fake-page.mjs'

test('hiding the page rests rendering and defers lyrics lookups until visible again, then redraws full frame and catches up lyrics', async () => {
  // test/view-start.test.mjs runs this file once for each way the last view can be found.
  const scenario = process.env.SHELFWORN_VIEW_CASE ?? 'kept'
  const privateWindow = scenario === 'private'
  const savedView = scenario === 'unknown' ? 'removed-view' : scenario === 'first' || privateWindow ? null : 'wave'
  const saved = new Map(savedView ? [['view', savedView]] : [])
  const open = () => { if (privateWindow) throw new Error('storage unavailable') }
  const env = fakePage({
    search: scenario === 'query' ? '?view=crate&light' : scenario === 'empty-query' ? '?view=&light' : '?light',
    storage: {
      getItem: (/** @type {string} */ key) => { open(); return saved.get(key) ?? null },
      setItem: (/** @type {string} */ key, /** @type {string} */ value) => { open(); saved.set(key, value) }
    }
  })

  /** @type {string[]} */
  const lyricsFetches = []
  env.serve(discs(1), { lyrics: true }, (url) => {
    if (!url.startsWith('/api/lyrics/')) return { free: 4000 }
    const id = url.slice('/api/lyrics/'.length)
    lyricsFetches.push(id)
    return { lines: [`words for ${id}`], times: [0] }
  })

  /** @type {{ full: boolean }[]} */
  const draws = []
  env.stage.draw = (/** @type {any[]} */ cases, /** @type {any} */ _view, /** @type {any} */ turned) => {
    draws.push({ full: turned === undefined })
    for (const c of cases) c.seen = true
  }
  env.glass.isClear = () => true
  env.player.position = () => ({ at: 1, of: 100 })

  const cds = await env.start()
  await env.advance(2000)
    assert.equal(cds.state.view, scenario === 'query' ? 'crate' : scenario === 'kept' ? 'wave' : 'skewed')
  cds.show('shelf')
  assert.equal(cds.state.view, 'shelf')
  if (scenario !== 'private') assert.equal(env.win.localStorage.getItem('view'), 'shelf')

  // 1. Play track t1 while visible: follows lyrics immediately and spins.
  env.emit({ playing: true, albumId: 'a1', trackId: 't1' })
  await env.advance(500)
  assert.deepEqual(lyricsFetches, ['t1'])
  assert.deepEqual(cds.lyrics.now()?.lines, ['words for t1'])

  // 2. Hide page while spinning, then advance and switch tracks twice while hidden (t2 -> t3).
  env.rafsAsked = 0
  draws.length = 0
  lyricsFetches.length = 0
  env.setHidden(true)
  const pendingAfterHide = env.pendingRafs
  await env.advance(1000)
  env.emit({ playing: true, albumId: 'a1', trackId: 't2' })
  await env.advance(1000)
  env.emit({ playing: true, albumId: 'a1', trackId: 't3' })
  await env.advance(3000)

  assert.deepEqual(
    { pendingAfterHide, hiddenRafs: env.rafsAsked, hiddenDraws: draws.length, hiddenLyricsFetches: lyricsFetches.length },
    { pendingAfterHide: 0, hiddenRafs: 0, hiddenDraws: 0, hiddenLyricsFetches: 0 }
  )

  // 3. Return to visible: immediately draws a full frame (never black) and follows current track t3 only.
  draws.length = 0
  lyricsFetches.length = 0
  env.setHidden(false)
  await env.advance(100)
  assert.ok(draws.length >= 1 && draws[0].full, 'returning from hidden must draw a full frame right away')
  assert.deepEqual(lyricsFetches, ['t3'], 'returning from hidden must follow only the current track')
  assert.deepEqual(cds.lyrics.now()?.lines, ['words for t3'])

  // 4. Hide and return again with the same track t3: redraws full frame with zero redundant lyrics fetches.
  env.setHidden(true)
  await env.advance(500)
  draws.length = 0
  lyricsFetches.length = 0
  env.setHidden(false)
  await env.advance(100)
  assert.ok(draws.length >= 1 && draws[0].full, 'returning with same track must still draw a full frame')
  assert.equal(lyricsFetches.length, 0, 'returning with unchanged track must not refetch lyrics')
})
