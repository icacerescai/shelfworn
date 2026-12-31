// A service that says when it can be asked again is left alone until then, by everybody, and the others go on.
import assert from 'node:assert/strict'
import { mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { openLibrary } from '../server/library/library.mjs'
import { createLrclib } from '../server/library/lrclib.mjs'
import { Away, createOnline } from '../server/library/online.mjs'
import { tidy } from '../tools/tidy.mjs'
import { createServices, rip } from './fixtures/services.mjs'

const MINUTE = 60000
const TRACK = { artist: 'Ana', title: 'Dawn', album: 'Hours', seconds: 200 }
const HOURS = { artist: 'Ana', title: 'Hours', full: false }
const pause = (ms = 5) => new Promise((resolve) => void setTimeout(resolve, ms))

/** A clock that only goes on when somebody waits, and services that say no with this `Retry-After`. @param {string | null} after @param {{ status?: number, date?: string }} [how] */
function busy(after, { status = 429, date } = {}) {
  const clock = { at: Date.UTC(2026, 0, 1) }
  const [asked, waits] = [/** @type {string[]} */ ([]), /** @type {number[]} */ ([])]
  const says = { no: /** @type {RegExp | null} */ (/./) }
  const how = {
    now: () => clock.at,
    wait: async (/** @type {number} */ ms) => { waits.push(ms); clock.at += ms },
    get: /** @type {typeof fetch} */ (async (input) => {
      asked.push(new URL(String(input)).host)
      if (says.no?.test(String(input))) return new Response(null, { status, headers: { ...(after === null ? {} : { 'retry-after': after }), ...(date ? { date } : {}) } })
      return Response.json({ syncedLyrics: '[00:01.00]la la', images: [] })
    })
  }
  return { clock, asked, waits, says, online: createOnline(how), lyrics: createLrclib(how) }
}
/** @param {Promise<any>} asking @returns {Promise<Away>} */
const refusal = (asking) => asking.then(() => assert.fail('it was taken for an answer'), (error) => (assert.ok(error instanceof Away, String(error)), error))

for (const [name, after, ms] of /** @type {const} */ ([['120 s', '120', 2 * MINUTE], ['a date', 'Thu, 01 Jan 2026 00:03:00 GMT', 3 * MINUTE], ['more than an hour', '7200', 120 * MINUTE]])) {
  test(`${name}: it is waited whole, and nobody asks that service before`, async () => {
    const { clock, asked, waits, says, online, lyrics } = busy(after)
    for (const [host, ask] of /** @type {[string, () => Promise<any>][]} */ ([['musicbrainz.org', () => online.ask('release/x')], ['lrclib.net', () => lyrics(TRACK)]])) {
      says.no = /./
      asked.length = waits.length = 0
      const from = clock.at = Date.UTC(2026, 0, 1)
      const no = await refusal(ask())
      assert.equal(no.why, 'busy')
      assert.ok(no.after >= ms && no.after <= ms + 10000, `${host} is left alone for ${no.after}`)
      says.no = null
      clock.at = from + ms - 31000
      assert.equal((await refusal(ask())).why, 'busy', 'somebody else, before its time')
      assert.deepEqual(asked, [host], 'is not even asked')
      assert.ok(Math.max(0, ...waits) <= 30000, `and nothing is held meanwhile: ${waits}`)
      clock.at = from + ms + 10000
      await ask()
      assert.deepEqual(asked, [host, host], 'once it is over, it is')
    }
  })
}

test('a date is counted from the hour the service says it is, however wrong this clock is', async () => {
  const { online } = busy('Fri, 02 Jan 2026 10:02:00 GMT', { date: 'Fri, 02 Jan 2026 10:00:00 GMT' })
  const { after } = await refusal(online.ask('release/x'))
  assert.ok(after >= 2 * MINUTE && after <= 2 * MINUTE + 10000, `${after}`)
})

test('garbage, a date that went by, or nothing at all is two seconds, and never the same to the instant', async () => {
  for (const after of ['soon', 'in 2099', '-5', '0', '', 'Wed, 31 Dec 2025 23:00:00 GMT', null]) {
    for (const which of /** @type {const} */ (['online', 'lyrics'])) {
      const { waits, says, asked, online, lyrics } = busy(after)
      const asking = which === 'online' ? online.ask('release/x') : lyrics(TRACK)
      while (!asked.length) await null
      says.no = null
      await asking
      const longest = Math.max(...waits)
      assert.ok(longest >= 2000 && longest <= 2600, `${which}, ${after}: ${waits}`)
    }
  }
  const firsts = new Set()
  for (let i = 0; i < 8; i++) {
    const { waits, online } = busy('3')
    await refusal(online.ask('release/x'))
    firsts.add(waits.find((ms) => ms >= 3000))
  }
  assert.ok(firsts.size > 1, `every copy comes back at once: ${[...firsts]}`)
})

test('a wait somebody gave up on is still kept by the next one', async () => {
  const stop = new AbortController()
  /** @type {number[]} */
  const waits = []
  let refuses = true
  const online = createOnline({
    now: () => 0,
    get: async () => (refuses ? new Response(null, { status: 503, headers: { 'retry-after': '20' } }) : Response.json({})),
    wait: (ms) => (waits.push(ms), refuses && ms >= 20000 ? new Promise(() => {}) : Promise.resolve())
  })
  const first = online.ask('release/x', stop.signal)
  while (!waits.some((ms) => ms >= 20000)) await pause()
  stop.abort()
  await refusal(first)
  refuses = false
  waits.length = 0
  await online.ask('release/y')
  assert.ok(waits.some((ms) => ms >= 20000), `the next one waits it too: ${waits}`)
})

test('429 and 503 are never taken for "it has nothing"', async () => {
  for (const status of [429, 503]) {
    for (const after of ['1', '120', null]) {
      const { online, lyrics } = busy(after, { status })
      await refusal(online.ask('release/x'))
      await refusal(online.media('6b2d2a52-2a3f-4c8e-9d1b-0a1b2c3d4e5f'))
      await refusal(online.picture(['https://coverartarchive.org/release/x/front-1200']))
      await refusal(lyrics(TRACK))
    }
  }
})

test('one server of the many that keep the pictures asks to be left alone: only what is in it waits', async () => {
  let at = 0
  /** @type {string[]} */
  const asked = []
  const PICTURE = Buffer.from('ffd8ffe000104a46494600010100000100010000ffd9', 'hex')
  const online = createOnline({
    now: () => at,
    wait: async (ms) => { at += ms },
    get: /** @type {any} */ (async (/** @type {string} */ url) => {
      const { host, pathname } = new URL(url)
      asked.push(host)
      if (host === 'coverartarchive.org') return new Response(null, { status: 307, headers: { location: `https://${pathname.slice(1)}.us.archive.org/p.jpg` } })
      return host.startsWith('ill') ? new Response(null, { status: 503, headers: { 'retry-after': '600' } }) : new Response(new Uint8Array(PICTURE))
    })
  })
  const no = await refusal(online.picture(['https://coverartarchive.org/ill']))
  assert.equal(no.why, undefined, 'the service itself is well')
  assert.ok(no.after >= 10 * MINUTE)
  assert.deepEqual(await online.picture(['https://coverartarchive.org/well']), PICTURE)
  await refusal(online.picture(['https://coverartarchive.org/ill']))
  assert.equal(asked.filter((host) => host.startsWith('ill')).length, 1, 'and it is asked once')
})

test('a server the pictures are kept in says that it is asked too much: that is about who asks, and all of the archive waits', async () => {
  /** @type {string[]} */
  const asked = []
  const online = createOnline({
    now: () => 0,
    wait: async () => {},
    get: /** @type {any} */ (async (/** @type {string} */ url) => {
      const { host } = new URL(url)
      asked.push(host)
      return host === 'coverartarchive.org' ? new Response(null, { status: 307, headers: { location: 'https://archive.org/p.jpg' } }) : new Response(null, { status: 429, headers: { 'retry-after': '120' } })
    })
  })
  const no = await refusal(online.picture(['https://coverartarchive.org/one', 'https://coverartarchive.org/two']))
  assert.deepEqual([no.service, no.why], ['archive', 'busy'])
  await refusal(online.picture(['https://coverartarchive.org/three']))
  assert.deepEqual(asked, ['coverartarchive.org', 'archive.org'])
})

for (const [service, host] of [['MusicBrainz', 'musicbrainz.org'], ['LRCLIB', 'lrclib.net'], ['the Cover Art Archive', 'coverartarchive.org']]) {
  test(`${service} asks for two minutes: the others bring what is theirs, and then it is asked again`, async (t) => {
    const dir = await mkdtemp(join(tmpdir(), 'shelfworn-after-'))
    const running = tidy(t, dir)
    // The first one is known by its files, so there is something to ask of everybody.
    const made = [{ artist: 'Dani', title: 'Mine' }, HOURS]
    for (const m of made) await rip(join(dir, 'music'), m)
    const services = createServices(made)
    services.now.refused = new RegExp(host.replace('.', '\\.'))
    services.now.after = '120'
    // Nothing goes by on its own: time is what the queue rests, and it rests only when the test lets it.
    let at = Date.now()
    let going = false
    const now = () => at
    const quick = { get: services.get, now, wait: async () => {} }
    const library = await openLibrary({ data: join(dir, 'data') })
    await library.setFolders([join(dir, 'music')])
    await library.setOnline(true)
    while (library.status().phase !== 'ready') await pause()
    library.useLyrics(createLrclib(quick))
    running(library.complete(createOnline(quick), { wait: async (ms) => {
      if (ms < 1000) return pause()
      while (!going) await pause()
      at += ms
      await pause()
    } }))
    const others = ['musicbrainz.org', 'lrclib.net', 'coverartarchive.org'].filter((h) => h !== host && !(host === 'musicbrainz.org' && h === 'coverartarchive.org'))
    const until = async (/** @type {() => boolean} */ what) => {
      for (const end = performance.now() + 60000; performance.now() < end; await pause()) if (what()) return
      assert.fail(JSON.stringify({ ...library.status(), asked: services.asked.map((url) => new URL(url).host) }))
    }
    await until(() => services.of(host).length > 0 && others.every((h) => services.of(h).length >= (h === 'lrclib.net' ? 8 : 1)))
    await pause(100)
    assert.equal(services.of(host).length, 1, 'it is asked once, and left alone')
    if (host === 'musicbrainz.org') assert.equal(library.status().lookups, 'busy')
    services.now.refused = null
    going = true
    await until(() => library.status().asking === 0 && library.albums.every((a) => a.hasDiscArt && a.hasCover))
    assert.ok(services.of(host).length > 1)
  })
}
