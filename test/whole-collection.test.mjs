import assert from 'node:assert/strict'
import { mkdtemp, readdir, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { createApp } from '../server/app.mjs'
import { openLibrary } from '../server/library/library.mjs'
import { createLrclib } from '../server/library/lrclib.mjs'
import { createOnline } from '../server/library/online.mjs'
import { JPEG } from '../tools/made.mjs'
import { tidy } from '../tools/tidy.mjs'
import { createTurns } from '../server/library/turns.mjs'
import { createServices, idOf, pictureOf, rip } from './fixtures/services.mjs'

const pause = (ms = 5) => new Promise((resolve) => setTimeout(resolve, ms))
const COLLECTION = [{ artist: '10cc', title: 'The Original Soundtrack' }, { artist: 'Ana', title: 'Hours' }, { artist: 'Beto', title: 'Mine' }, { artist: 'Caro', title: 'Half' }]

/**
 * A collection, made-up services, and the lookups going on. `wait` is what the rests are made of: a moment, unless it is said.
 * @param {import('node:test').TestContext} t @param {import('./fixtures/services.mjs').Made[]} made
 * @param {{ prepare?: (services: ReturnType<typeof createServices>) => void, wait?: (ms: number) => Promise<any> }} [how]
 */
async function started(t, made, { prepare, wait = () => pause() } = {}) {
  const dir = await mkdtemp(join(tmpdir(), 'shelfworn-whole-'))
  const running = tidy(t, dir)
  const [music, data] = [join(dir, 'music'), join(dir, 'data')]
  for (const m of made) await rip(music, m)
  const services = createServices(made)
  prepare?.(services)
  const quick = { get: services.get, wait: async () => {} }
  const open = async () => {
    const library = await openLibrary({ data })
    if (!library.status().folders.length) await library.setFolders([music])
    else await library.refresh()
    await library.setOnline(true)
    while (library.status().phase !== 'ready') await pause()
    library.useLyrics(createLrclib(quick))
    const stop = running(library.complete(createOnline(quick), { wait }))
    return { library, stop, of: (/** @type {string} */ title) => /** @type {import('../server/library/library.mjs').Album} */ (library.albums.find((a) => a.title === title)) }
  }
  return { ...(await open()), open, services, music, data }
}
/** All there is to find has been found. @param {import('../server/library/library.mjs').Library} library */
const finished = (library) => until(() => library.status().asking === 0 && library.albums.every((a) => a.hasDiscArt))
/** The limit only ends a run in which it never happens: it says nothing of how fast it does, however busy the PC is. @param {() => unknown} what */
async function until(what, ms = 120000) {
  for (const end = performance.now() + ms; performance.now() < end; await pause()) if (await what()) return true
  return false
}

test('a disc whose picture never arrives does not hold the others', async (t) => {
  // No rest ends by itself: what the others get, they get without waiting for anything to pass, however busy the PC is.
  const { library, of } = await started(t, COLLECTION, { prepare: (s) => { s.now.stuck = new RegExp(`${idOf('The Original Soundtrack')}/1`) }, wait: () => new Promise(() => {}) })
  for (const a of library.albums) await library.discArt(a.id)
  assert.equal(library.albums[0].title, 'The Original Soundtrack', 'it is the first')
  await until(() => ['Hours', 'Mine', 'Half'].every((title) => of(title).hasDiscArt))
  assert.deepEqual(['Hours', 'Mine', 'Half'].map((title) => of(title).hasDiscArt), [true, true, true])
  assert.equal(of('The Original Soundtrack').hasDiscArt, false)
})

test('with nobody looking, every disc gets its names, its cover, what is printed on it and its lyrics, once', async (t) => {
  const made = [...COLLECTION.slice(0, 2), { artist: 'Dani', title: 'Two', discs: 2 }, { artist: 'Eva', title: 'Bare', full: false }]
  const { library, stop, of, services, open } = await started(t, made)
  assert.ok(await finished(library), JSON.stringify(library.status()))
  assert.deepEqual([of('Bare').hasCover, of('Bare').year], [true, 1975])
  assert.deepEqual((await library.discArt(of('Two').id, 1))?.bytes, pictureOf('1-1200.jpg'))
  assert.deepEqual((await library.discArt(of('Two').id, 2))?.bytes, pictureOf('2-1200.jpg'), 'both discs of a double')
  assert.equal(new Set(services.of('lrclib.net')).size, 4 * 5, 'the lyrics of every song')
  assert.equal(new Set(services.asked).size, services.asked.length, 'and nothing twice')
  const asked = services.asked.length
  for (const { id } of library.tracks(of('Hours').id)) assert.deepEqual((await library.lyrics(id))?.times, [1])
  await stop()
  const again = await open()
  await pause(80)
  assert.equal(again.library.status().asking, 0)
  assert.equal(services.asked.length, asked, 'nor the next time it is opened')
})

test('the disc is asked for at 1200 pixels, at 500 when there is no such one, and whole only when there is neither', async () => {
  const release = idOf('Hours')
  /** @param {RegExp | null} missing @param {RegExp | null} [stuck] @param {number} [times] */
  const asked = async (missing, stuck = null, times = 1) => {
    const services = createServices([{ artist: 'Ana', title: 'Hours' }])
    Object.assign(services.now, { missing, stuck })
    const online = createOnline({ get: services.get, wait: async () => {} })
    let got = null
    for (let i = 0; i < times; i++) {
      services.asked.length = 0
      got = await online.media(release, 1, undefined, { discs: 1 }).catch(() => null)
    }
    return [services.asked.slice(1).map((url) => url.split('/').pop()), got ? got[0]?.subarray(JPEG.length).toString() : 'later']
  }
  assert.deepEqual(await asked(null), [['1-1200.jpg'], '1-1200.jpg'])
  assert.deepEqual(await asked(/-1200/), [['1-1200.jpg', '1-500.jpg'], '1-500.jpg'])
  assert.deepEqual(await asked(/-\d+\.jpg/), [['1-1200.jpg', '1-500.jpg', '1.jpg'], '1.jpg'])
  assert.deepEqual(await asked(null, /-1200/), [['1-1200.jpg'], 'later'], 'one that fails is asked for again another time')
  assert.deepEqual(await asked(null, /-1200/, 2), [['1-1200.jpg', '1-500.jpg'], '1-500.jpg'], 'and one that fails again is taken smaller')
  assert.deepEqual(await asked(null, /-\d+\.jpg/, 2), [['1-1200.jpg', '1-500.jpg'], 'later'], 'never larger')
})

test('with no connection it says that it waits, and goes on as soon as there is one', async (t) => {
  // These rests never end by themselves.
  const { library, services } = await started(t, COLLECTION, { prepare: (s) => { s.now.connected = false }, wait: () => new Promise(() => {}) })
  assert.ok(await until(() => library.status().lookups === 'waiting'), JSON.stringify(library.status()))
  const tried = services.asked.length
  assert.ok(tried <= 3, `each service is tried once and not each disc: ${tried}`)
  await pause(60)
  assert.equal(services.asked.length, tried)
  services.now.connected = true
  library.connected()
  assert.ok(await finished(library), JSON.stringify(library.status()))
  assert.equal(library.status().lookups, 'going')
})

test('with nobody to say that the connection is back, it is found within a minute', async () => {
  let at = 0
  const turns = createTurns(() => at)
  const owed = [{ id: 'a', kinds: /** @type {import('../server/library/turns.mjs').Kind[]} */ (['lyrics']) }]
  const rests = []
  for (let i = 0; i < 9; i++) {
    const job = turns.next(owed, ['lyrics'], () => false)
    assert.ok(job)
    turns.lost(job, { service: 'lrclib', why: 'away' })
    rests.push(turns.soonest(owed, () => false))
    at += rests[i]
  }
  assert.deepEqual(rests, [5000, 10000, 20000, 40000, 60000, 60000, 60000, 60000, 60000])
})

test('what fails goes after the rest, with a wait of its own that grows; what is looked at goes first, and then names, art and lyrics', () => {
  let at = 0
  const turns = createTurns(() => at)
  /** @type {import('../server/library/turns.mjs').Owed[]} */
  let owed = [{ id: 'a', kinds: ['art', 'lyrics'] }, { id: 'b', kinds: ['names'] }, { id: 'c', kinds: ['art'] }]
  const all = /** @type {import('../server/library/turns.mjs').Kind[]} */ (['names', 'cover', 'art', 'lyrics'])
  const next = () => {
    const job = turns.next(owed, all, () => false)
    return job && `${job.kind} ${job.id}`
  }
  assert.equal(next(), 'names b')
  turns.look(['c'])
  assert.equal(next(), 'art c')
  /** @type {number[]} */
  const waits = []
  for (let i = 0; i < 8; i++) {
    turns.lost({ id: 'c', kind: 'art' })
    const alone = [{ id: 'c', kinds: /** @type {typeof all} */ (['art']) }]
    waits.push(turns.soonest(alone, () => false))
    assert.equal(next(), 'names b', 'and the others do not wait for it')
    at += waits[i]
  }
  assert.deepEqual(waits.map((ms) => ms / 60000), [0.5, 1, 2, 4, 8, 16, 30, 30])
  owed = owed.slice(2)
  assert.equal(turns.state(owed), 'later')
  assert.equal(next(), 'art c')
})

test('what somebody is looking at goes before the others once its wait is over, also when it failed', () => {
  let at = 0
  const turns = createTurns(() => at)
  /** @type {import('../server/library/turns.mjs').Owed[]} */
  const owed = [{ id: 'a', kinds: ['art'] }, { id: 'b', kinds: ['art'] }, { id: 'c', kinds: ['art'] }]
  const next = () => turns.next(owed, ['art'], () => false)?.id
  turns.lost({ id: 'c', kind: 'art' })
  turns.look(['c'])
  assert.equal(next(), 'a', 'while it waits the others go on')
  at += turns.soonest([owed[2]], () => false)
  assert.equal(next(), 'c')
  turns.look([])
  assert.equal(next(), 'a', 'with nobody looking at it, it goes after the rest')
})

test('what MusicBrainz answered is not asked again when the picture fails, or when it refuses half way', async (t) => {
  for (const [what, breaks] of /** @type {const} */ ([['the picture', { stuck: /1-1200/ }], ['the next question', { refused: /release\/\?query/ }]])) {
    const { library, services, stop } = await started(t, [COLLECTION[1]], { prepare: (s) => void Object.assign(s.now, breaks) })
    const failing = Object.values(breaks)[0]
    assert.ok(await until(() => services.asked.filter((url) => failing.test(url)).length > 7 || (what === 'the picture' && services.asked.some((url) => failing.test(url)))), what)
    Object.assign(services.now, { stuck: null, refused: null })
    assert.ok(await finished(library), JSON.stringify(library.status()))
    await stop()
    const answered = services.of('musicbrainz.org').filter((url) => !('refused' in breaks) || !failing.test(url))
    assert.equal(new Set(answered).size, answered.length, `${what}: ${answered.join('\n')}`)
  }
})

test('while MusicBrainz refuses it says so, and no longer once it answers', async (t) => {
  const { library, services } = await started(t, COLLECTION.slice(0, 2), { prepare: (s) => { s.now.refused = /musicbrainz/ } })
  assert.ok(await until(() => library.status().lookups === 'busy', 10000), JSON.stringify(library.status()))
  services.now.refused = null
  assert.ok(await finished(library), JSON.stringify(library.status()))
  assert.equal(library.status().lookups, 'going')

  let at = 0
  const turns = createTurns(() => at)
  /** @type {import('../server/library/turns.mjs').Owed[][]} */
  const [art, lyrics] = [[{ id: 'a', kinds: ['art'] }], [{ id: 'a', kinds: ['lyrics'] }]]
  turns.refused('musicbrainz')
  assert.deepEqual([turns.state(art), turns.state(lyrics)], ['busy', 'going'], 'a single no is enough, and only for what it is asked for')
  at += 30000
  assert.equal(turns.state(art), 'going', 'and it is forgotten when there is no other')
  turns.lost({ id: 'a', kind: 'art' }, { service: 'musicbrainz', why: 'busy' })
  turns.lost({ id: 'a', kind: 'art' }, { service: 'musicbrainz', why: 'busy' })
  at += 45000
  assert.equal(turns.state(art), 'busy', 'for as long as it is left alone')
})

test('closed half way, it goes on where it was', async (t) => {
  const { library, stop, services, open } = await started(t, COLLECTION, { prepare: (s) => { s.now.stuck = /lrclib/ } })
  assert.ok(await until(() => library.albums.every((a) => a.hasDiscArt)))
  await stop()
  const before = services.asked.length
  services.now.stuck = null
  const again = await open()
  assert.ok(await finished(again.library))
  assert.ok(services.asked.slice(before).every((url) => url.includes('lrclib.net')), 'only what was left is asked')
})

test('a disc added while it is open, or before it is opened again, gets everything by itself', async (t) => {
  const { library, stop, of, services, open, music } = await started(t, [COLLECTION[0]], {
    prepare: (s) => void s.all.push({ artist: 'Eva', title: 'New', full: false }, { artist: 'Fito', title: 'Newer', full: false })
  })
  assert.ok(await finished(library))
  await rip(music, { artist: 'Eva', title: 'New', full: false })
  await library.refresh()
  assert.ok(await finished(library))
  assert.deepEqual([of('New').hasCover, of('New').hasDiscArt, of('New').year], [true, true, 1975])
  await stop()
  await rip(music, { artist: 'Fito', title: 'Newer', full: false })
  const again = await open()
  assert.ok(await finished(again.library))
  assert.deepEqual([again.of('Newer').hasCover, again.of('Newer').hasDiscArt], [true, true])
  assert.equal(new Set(services.asked).size, services.asked.length)
})

test('each service gets one question at a time and at its pace, and none waits for the others', async () => {
  const services = createServices(COLLECTION)
  /** @type {Record<string, number[]>} */
  const times = {}
  services.now.delay = () => pause(300)
  const get = (/** @type {any} */ url, /** @type {any} */ how) => ((times[new URL(url).host] ??= []).push(performance.now()), services.get(url, how))
  const [online, words] = [createOnline({ get }), createLrclib({ get })]
  const from = performance.now()
  await Promise.all([1, 2].flatMap((n) => [online.ask(`release/${idOf('Hours')}?n=${n}`), online.picture([`https://coverartarchive.org/release/${idOf('Hours')}/${n}.jpg`]), words({ artist: 'Ana', title: `${n}`, album: 'Hours', seconds: 100 })]))
  for (const [host, least] of /** @type {const} */ ([['musicbrainz.org', 1100], ['coverartarchive.org', 1100], ['lrclib.net', 700]])) {
    const [first, second] = times[host]
    assert.ok(first - from < 200, `${host} is asked at once`)
    assert.ok(second - first >= least + 280, `${host}: ${second - first}`)
    assert.equal(services.now.open[host].most, 1)
  }
})

test('what is on screen or playing is looked up before the others', async (t) => {
  const { library, of, services } = await started(t, COLLECTION, { prepare: (s) => { s.now.connected = false }, wait: () => new Promise(() => {}) })
  await until(() => library.status().lookups === 'waiting')
  const before = services.of('musicbrainz.org').length
  services.now.connected = true
  library.first([of('Half').id, 7, 'nobody'])
  library.connected()
  assert.ok(await finished(library))
  assert.match(services.of('musicbrainz.org')[before], /Half/)
})

test('pictures come one at a time, and the shelf is not made again for each', async (t) => {
  const many = Array.from({ length: 25 }, (_, i) => ({ artist: `Band ${i}`, title: `Record ${String.fromCharCode(65 + i)}`, full: false }))
  const { library, services } = await started(t, many, { prepare: (s) => { s.now.delay = () => pause(2) } })
  const from = performance.now()
  assert.ok(await until(() => library.status().asking === 0 && library.albums.every((a) => a.hasCover && a.hasDiscArt), 600000))
  const { art } = library.status()
  assert.ok(art <= (performance.now() - from) / 3000 + 2, `shown ${art} times for 50 pictures`)
  for (const [host, { most }] of Object.entries(services.now.open)) assert.equal(most, 1, host)
})

test('what an earlier version found stays, and is not asked for again', async (t) => {
  const { library, stop, of, data, services, open } = await started(t, [COLLECTION[1], { artist: 'Eva', title: 'Bare', full: false }])
  assert.ok(await finished(library))
  const { id } = of('Bare')
  await stop()
  // As 0.4.0 wrote it: nothing said of the lyrics, nor of when each picture was asked for.
  const file = join(data, 'found.json')
  const { discs } = JSON.parse(await readFile(file, 'utf8'))
  for (const one of Object.values(discs)) for (const key of ['coverOwed', 'coverAsked', 'mediumAsked']) delete one[key]
  await writeFile(file, JSON.stringify({ discs }))
  await writeFile(join(data, 'media', id), pictureOf('an original'))
  const [asked, kept] = [services.asked.length, (await readdir(join(data, 'lyrics'))).length]
  const again = await open()
  assert.ok(await until(() => again.library.status().asking === 0))
  assert.equal(services.asked.length, asked)
  assert.equal((await readdir(join(data, 'lyrics'))).length, kept)
  assert.deepEqual((await again.library.discArt(id))?.bytes, pictureOf('an original'))
  assert.deepEqual([again.of('Bare').hasCover, again.of('Bare').year], [true, 1975])
})

test('words that come later for the song that sounds are told of', async (t) => {
  const { library, of, services } = await started(t, [COLLECTION[1]], { prepare: (s) => { s.now.connected = false }, wait: () => new Promise(() => {}) })
  const [song] = library.tracks(of('Hours').id)
  assert.equal(await library.lyrics(song.id), null)
  const { songs } = library.status()
  services.now.connected = true
  library.connected()
  assert.ok(await until(() => library.status().songs !== songs))
  assert.deepEqual((await library.lyrics(song.id))?.lines, ['Dawn of Hours'])
})

test('the page says what is looked at and that there is a connection, and only this PC’s page', async (t) => {
  /** @type {any[]} */
  const said = []
  const library = /** @type {any} */ ({ status: () => ({ phase: 'ready' }), first: (/** @type {unknown} */ ids) => said.push(ids), connected: () => said.push('connected') })
  const app = createApp(/** @type {any} */ ({ albums: [] }), { library })
  await new Promise((resolve) => app.listen(0, '127.0.0.1', () => resolve(undefined)))
  t.after(() => app.close())
  const here = `http://127.0.0.1:${/** @type {import('node:net').AddressInfo} */ (app.address()).port}`
  const post = (/** @type {string} */ path, /** @type {object} */ body, origin = here) => fetch(here + path, { method: 'POST', headers: { origin }, body: JSON.stringify(body) }).then((res) => res.status)
  assert.equal(await post('/api/library', { first: ['a', 'b'] }), 200)
  assert.equal(await post('/api/library/connected', {}), 200)
  assert.equal(await post('/api/library/connected', {}, 'https://elsewhere.example'), 403)
  assert.deepEqual(said, [['a', 'b'], 'connected', undefined])
})
