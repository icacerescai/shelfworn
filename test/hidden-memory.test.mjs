import assert from 'node:assert/strict'
import test from 'node:test'
import { discs, fakePage } from './fixtures/fake-page.mjs'

test('hidden eviction waits 60 s, keeps visible + neighbor + sounding skins, drops far skins/near/quick, survives 5 hides with 1 timer and context loss', async () => {
  const env = fakePage({ search: '?full' })
  env.serve(discs(80))

  let shedCalls = 0
  /** @type {any[]} */
  let lastDrawnCases = []
  Object.assign(env.stage, {
    card: 'NVIDIA GeForce RTX 4070', modest: false, anisotropy: 1,
    shed() { shedCalls++ },
    discAt: () => ({ x: 0, y: 0 }),
    extent: () => ({ left: 100, right: 1180, top: 80, bottom: 640 }),
    draw(/** @type {any[]} */ cases) {
      lastDrawnCases = cases
      const scroll = env.win.cds?.state.scroll ?? 0
      const slots = env.win.cds?.slots() ?? []
      for (let i = 0; i < cases.length; i++) {
        const slot = slots[i]
        // Visible window shows 7 cases centered on scroll (slots scroll-3 .. scroll+3).
        cases[i].seen = typeof slot === 'number' && Math.abs(slot - scroll) <= 3
      }
    }
  })
  const shedTimers = () => [...env.timers.values()].filter((timer) => timer.delay === 60000).length

  const cds = await env.start()
  // Let all KEEP=72 skins finish painting.
  await env.advance(5000)
  assert.equal(cds.skins.size, 72, 'baseline desktop shelf fills KEEP=72 skins')

  // Put album at slot 25 (already painted in KEEP=72, yet far off-screen) as the playing disc, and seed a zoomed `near` texture.
  const playingFarId = cds.rows.album(25).id
  assert.ok(cds.skins.has(playingFarId), 'slot 25 must be painted in baseline KEEP=72')
  env.emit({ playing: true, albumId: playingFarId, trackId: 't1' })
  await env.advance(500)
  cds.near.set(cds.rows.album(0).id, { skin: { print: { dispose() { env.disposed++ } }, label: { dispose() { env.disposed++ } }, native: 2048 } })
  assert.equal(cds.near.size, 1)

  // Snapshot skin objects for visible + neighbor slots before hiding.
  const beforeVisibleSkins = new Map()
  for (let slot = -7; slot <= 7; slot++) {
    const id = cds.rows.album(slot).id
    beforeVisibleSkins.set(id, cds.skins.get(id)?.skin)
  }

  // 1. Coming back before 60 s (at 55 s) changes nothing and cancels the timer.
  env.setHidden(true)
  assert.equal(shedTimers(), 1, 'hiding schedules one 60 s shed timer')
  await env.advance(55000)
  env.setHidden(false)
  assert.equal(shedTimers(), 0, 'returning before 60 s cancels shed timer')
  await env.advance(10000)
  assert.equal(cds.skins.size, 72, 'returning before 60 s must evict zero skins')
  assert.equal(cds.near.size, 1, 'returning before 60 s must keep near')
  assert.equal(shedCalls, 0, 'returning before 60 s must not shed quick buffer')

  // 2. Five hides in a row leave exactly one 60 s timer.
  for (let i = 0; i < 5; i++) {
    env.setHidden(true)
    await env.advance(1000)
    if (i < 4) {
      env.setHidden(false)
      await env.advance(100)
    }
  }
  assert.equal(shedTimers(), 1, 'five hides in a row must leave exactly one shed timer')

  // 3. After 60 s hidden, far skins + near + quick are shed; visible + neighbors + playing disc stay.
  env.disposed = 0
  env.painterJobs = 0
  await env.advance(60000)
  const skinsAfterShed = cds.skins.size
  assert.ok(skinsAfterShed <= 22 && skinsAfterShed >= 15, `expected ~17-18 kept skins after shedding 72 (got ${skinsAfterShed})`)
  assert.equal(cds.near.size, 0, 'near must be dropped after 60 s hidden')
  assert.equal(shedCalls, 1, 'stage.shed() must be called once after 60 s hidden')
  assert.ok(env.disposed > 50, `far skin textures must be disposed (${env.disposed})`)
  assert.ok(cds.skins.has(playingFarId), 'off-screen sounding disc skin must stay')
  for (const [id, skin] of beforeVisibleSkins) {
    assert.equal(cds.skins.get(id)?.skin, skin, `visible/neighbor skin ${id} must stay intact`)
  }

  // Extra 30 s hidden: must not repaint evicted skins while still hidden.
  await env.advance(30000)
  assert.equal(cds.skins.size, skinsAfterShed, 'must not refill evicted skins while still hidden')
  assert.equal(env.painterJobs, 0, 'must spawn zero painter jobs while hidden')

  // 4. Graphics context lost while hidden after shedding, then restored, then return: shelf comes back with exact kept skins.
  env.context.taken()
  await env.advance(500)
  env.context.given()
  await env.advance(500)
  lastDrawnCases = []
  env.setHidden(false)
  await env.advance(50)
  assert.ok(lastDrawnCases.length >= 7, 'first picture on return draws all visible cases')
  for (const c of lastDrawnCases) {
    if (c.seen) {
      assert.equal(c.skin, beforeVisibleSkins.get(c.album), `first picture on return uses exact same kept skin for ${c.album}`)
      assert.ok(c.skin.print.image.data, 'kept skin still has CPU pixels for Three.js context restore')
    }
  }

  // 5. First swipe (3 discs) right after return uses already-kept skins with zero missing covers.
  cds.state.goal = 3
  cds.wake()
  await env.advance(50)
  for (let slot = 0; slot <= 6; slot++) {
    const id = cds.rows.album(slot).id
    assert.equal(cds.skins.get(id)?.skin, beforeVisibleSkins.get(id), `first swipe slot ${slot} must already be ready`)
  }

  // 6. Empty shelf / unavailable row (rows.album returns undefined) hidden for 60 s: must neither throw nor skip shedding.
  const origAlbum = cds.rows.album
  cds.rows.album = () => undefined
  cds.near.set('temp', { skin: { print: { dispose() { env.disposed++ } }, label: { dispose() { env.disposed++ } }, native: 2048 } })
  const shedsBeforeEmpty = shedCalls
  env.setHidden(true)
  await env.advance(60000)
  cds.rows.album = origAlbum
  assert.equal(cds.near.size, 0, 'empty shelf after 60 s hidden must still drop near')
  assert.equal(shedCalls, shedsBeforeEmpty + 1, 'empty shelf after 60 s hidden must still call stage.shed()')
})
