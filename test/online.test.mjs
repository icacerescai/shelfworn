import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, open, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { identify, plain } from '../server/library/identify.mjs'
import { openLibrary } from '../server/library/library.mjs'
import { buildModel } from '../server/library/model.mjs'
import { AGENT, Away, createOnline } from '../server/library/online.mjs'
import { flacFile, JPEG } from '../tools/made.mjs'
import { tidy } from '../tools/tidy.mjs'

/** An id as theirs, always the same for a name. @param {string} name */
const id = (name) => createHash('md5').update(name).digest('hex').replace(/^(.{8})(.{4})(.{4})(.{4})/, '$1-$2-$3-$4-')

const LENGTHS = [201, 184, 322, 95]
const TITLES = ['Dawn', 'Noon', 'Dusk', 'Night']
/** An edition as MusicBrainz tells it. @param {string} name @param {{ title?: string, artist?: string, group?: string, year?: string, songs?: [string, number][][], by?: string[], format?: string }} [how] */
const edition = (name, { title = 'Hours', artist = 'Ana', group = `g-${title}-${artist}`, year = '1981-05-02', songs = [TITLES.map((t, i) => [t, LENGTHS[i]])], by } = {}) => ({
  id: id(name), title, 'artist-credit': [{ name: artist }], 'track-count': songs.flat().length, 'cover-art-archive': { front: true },
  'release-group': { id: id(group), title, 'first-release-date': year, 'artist-credit': [{ name: artist }] },
  media: songs.map((list) => ({ format: 'CD', 'track-count': list.length, tracks: list.map(([t, s], i) => ({ title: t, length: s * 1000, 'artist-credit': [{ name: by?.[i] ?? artist }] })) }))
})
/** MusicBrainz with only these. @param {ReturnType<typeof edition>[]} editions */
function pretend(editions) {
  /** @type {string[]} */
  const asked = []
  /** @param {string} path @returns {Promise<any>} */
  const ask = async (path) => {
    asked.push(decodeURIComponent(path))
    const one = /^release\/([^?]+)\?inc/.exec(path)
    if (one) return editions.find((e) => e.id === one[1])
    const query = decodeURIComponent(path)
    const [, title] = /release(?:group)?:"([^"]+)"/.exec(query) ?? []
    const artist = /artist:"([^"]+)"/.exec(query)?.[1]
    const count = Number(/tracks:(\d+)/.exec(query)?.[1])
    const found = editions.filter((e) => e.title.toLowerCase().includes(title.toLowerCase()) && (!artist || e['artist-credit'][0].name === artist) && (!count || e['track-count'] === count || e.media.some((m) => m['track-count'] === count)))
    if (path.startsWith('release-group')) return { 'release-groups': [...new Map(found.map((e) => [e['release-group'].id, e['release-group']])).values()] }
    return { releases: found }
  }
  return { ask, asked }
}

const R = 'D:\\Music'
/** A disc out of files: name, length, tags. @param {[string, number, object?][]} files */
const disc = (files) => buildModel(files.map(([path, seconds, tags]) => ({ path: `${R}\\${path}`, root: R, size: 1, mtime: 1, kind: 'audio', tags: { durationMs: seconds * 1000, ...tags } })))[0]
/** A disc whose folder names are also written in its tags (without track titles unless given). @param {[string, number, object?][]} files */
const tagged = (files) => disc(files.map(([path, seconds, tags]) => {
  const parts = path.split('\\')
  return [path, seconds, { ...(parts.length >= 3 ? { artist: parts[0], album: parts[1] } : { album: parts[0] }), ...tags }]
}))
const titles = (/** @type {import('../server/library/identify.mjs').Found | null} */ found) => found && Object.values(found.tracks).sort((a, b) => a.place - b.place).map((t) => t.title)

test('files called “Track 01” in a folder get their names when every length agrees', async () => {
  const { ask, asked } = pretend([edition('a')])
  const files = LENGTHS.map((s, i) => /** @type {[string, number]} */ ([`Ana\\Hours\\Track 0${i + 1}.flac`, s + (i % 2 ? 1.4 : -1.1)]))
  assert.deepEqual(tagged(files).tracks.map((t) => [t.named, t.number]), [[false, 1], [false, 2], [false, 3], [false, 4]])
  const found = await identify(tagged(files), ask)
  assert.deepEqual(titles(found), TITLES)
  assert.equal(found?.year, 1981)
  assert.ok(asked.every((q) => !/flac|track 0|music\\/i.test(q)), 'no name of a file is asked about')
})

test('one length that does not agree is enough to leave the names alone', async () => {
  const { ask } = pretend([edition('a')])
  const found = await identify(tagged(LENGTHS.map((s, i) => [`Ana\\Hours\\Track 0${i + 1}.flac`, i === 2 ? s + 40 : s])), ask)
  assert.deepEqual(found?.tracks, {}, 'the only disc of that artist with that title: its cover and year, not its names')
})

test('of two discs with one title, the one with these lengths; with neither, none', async () => {
  const other = edition('b', { group: 'other', year: '1999', songs: [[['Red', 100], ['Blue', 110], ['Green', 120], ['Grey', 130]]] })
  const { ask } = pretend([other, edition('a', { group: 'first' })])
  const named = (/** @type {number[]} */ lengths) => tagged(lengths.map((s, i) => [`Ana\\Hours\\0${i + 1} - Song ${'abcd'[i]}.flac`, s]))
  assert.equal((await identify(named(LENGTHS), ask))?.group, id('first'))
  assert.equal((await identify(named([100, 110, 120, 130]), ask))?.group, id('other'))
  assert.equal(await identify(named([50, 60, 70, 80]), ask), null)
})

test('with no artist the lengths have to say it all, and few are too few', async () => {
  const { ask } = pretend([edition('x', { artist: 'Beto', songs: [[['A', 10], ['B', 20], ['C', 30], ['D', 40]]] }), edition('a')])
  assert.equal((await identify(tagged(LENGTHS.map((s, i) => [`Hours\\Track ${i + 1}.flac`, s])), ask))?.artist, 'Ana')
  const two = pretend([edition('a', { songs: [[['Dawn', 201], ['Noon', 184]]] })])
  assert.equal(await identify(tagged([['Hours\\Track 1.flac', 201], ['Hours\\Track 2.flac', 184]]), two.ask), null)
})

test('files that do not say their order are put in it, by name and by length', async () => {
  const { ask } = pretend([edition('a')])
  const found = await identify(tagged([['Ana\\Hours\\Dusk.flac', 322], ['Ana\\Hours\\audio track.flac', 201], ['Ana\\Hours\\Noon.flac', 184], ['Ana\\Hours\\Untitled.flac', 95]]), ask)
  assert.deepEqual(titles(found), TITLES)
  // Two of the same length and no name: anybody's guess, so nobody's.
  const twins = pretend([edition('a', { songs: [[['One', 200], ['Two', 200.5], ['Three', 300]]] })])
  assert.deepEqual((await identify(tagged([['Ana\\Hours\\audio.flac', 300], ['Ana\\Hours\\untitled.flac', 200], ['Ana\\Hours\\unknown.flac', 200]]), twins.ask))?.tracks, {})
})

test('disc 1 and 2, one disc of a box, a disc with some tracks missing, and one by several', async () => {
  const box = edition('a', { songs: [[['A', 100], ['B', 210]], [['C', 320], ['D', 80]]] })
  const { ask } = pretend([box])
  assert.deepEqual(titles(await identify(tagged([['Ana\\Hours\\CD1\\01.flac', 100], ['Ana\\Hours\\CD1\\02.flac', 210], ['Ana\\Hours\\CD2\\01.flac', 320], ['Ana\\Hours\\CD2\\02.flac', 80]]), ask)), ['A', 'B', 'C', 'D'])
  assert.deepEqual(titles(await identify(tagged([['Ana\\Hours\\01.flac', 320], ['Ana\\Hours\\02.flac', 80]]), ask)), ['C', 'D'])
  assert.deepEqual(titles(await identify(tagged([['Ana\\Hours\\Track 1.flac', 201], ['Ana\\Hours\\Track 3.flac', 322], ['Ana\\Hours\\Track 4.flac', 95]]), pretend([edition('a')]).ask)), ['Dawn', 'Dusk', 'Night'])
  const several = pretend([edition('v', { artist: 'Various Artists', by: ['Ana', 'Beto', 'Caro', 'Dani'] })])
  assert.deepEqual(titles(await identify(tagged(LENGTHS.map((s, i) => [`Hours\\Track ${i + 1}.flac`, s])), several.ask)), ['Ana – Dawn', 'Beto – Noon', 'Caro – Dusk', 'Dani – Night'])
})

test('an edition is not part of a title', () => {
  assert.equal(plain('Hours (Remastered 2011)'), 'Hours')
  assert.equal(plain('Hours (Deluxe Edition) [24-96]'), 'Hours')
  assert.equal(plain('Hours - 2009 Remaster'), 'Hours')
  assert.equal(plain('Hours (Live at Home)'), 'Hours (Live at Home)')
  assert.equal(plain('(What’s the Story) Morning Glory?'), '(What’s the Story) Morning Glory?')
})

test('it is asked at their pace, saying who asks; silence and refusals are not answers', async () => {
  /** @type {number[]} */
  const waits = []
  /** @type {any[]} */
  const calls = []
  let status = 200
  const { ask, picture } = createOnline({
    wait: async (ms) => void waits.push(ms),
    get: /** @type {any} */ (async (/** @type {string} */ url, /** @type {any} */ how) => (calls.push([url, how.headers['user-agent']]), url.includes('broken') ? Promise.reject(new Error('no internet')) : new Response(url.includes('page') ? 'not a picture' : url.includes('front') ? JPEG : '{"a":1}', { status })))
  })
  assert.deepEqual(await ask('release/?query=x'), { a: 1 })
  await ask('release/y')
  assert.deepEqual(calls.map((c) => c[0]), ['https://musicbrainz.org/ws/2/release/?query=x&fmt=json', 'https://musicbrainz.org/ws/2/release/y?fmt=json'])
  assert.match(AGENT, /^Shelfworn\/\d+\.\d+\.\d+ \( https:\/\/shelfworn\.dev \)$/)
  assert.ok(calls.every((c) => c[1] === AGENT))
  assert.ok(waits[1] > 1000)
  assert.deepEqual(await picture(['https://coverartarchive.org/page', 'https://coverartarchive.org/front-1200']), JPEG)
  status = 503
  await assert.rejects(ask('release/y'), Away)
  await assert.rejects(ask('broken'), Away)
  status = 404
  assert.equal(await picture(['https://coverartarchive.org/front']), null)
})

test('an answer is fetched where they send for it, and nowhere else', async () => {
  /** @type {string[]} */
  const went = []
  /** @type {Record<string, string>} */
  const moved = {
    'https://coverartarchive.org/good': 'https://archive.org/download/good', 'https://archive.org/download/good': '//dn7.ca.archive.org/0/good.jpg',
    'https://coverartarchive.org/plain': 'http://archive.org/x', 'https://coverartarchive.org/here': 'http://127.0.0.1:47800/api/card', 'https://coverartarchive.org/port': 'https://archive.org:8443/x',
    'https://coverartarchive.org/like': 'https://notarchive.org/x', 'https://coverartarchive.org/name': 'https://archive.org@evil.example/x', 'https://coverartarchive.org/round': 'https://coverartarchive.org/round'
  }
  const { picture } = createOnline({ wait: async () => {}, get: /** @type {any} */ (async (/** @type {string} */ url, /** @type {RequestInit} */ { redirect }) => {
    went.push(url)
    assert.equal(redirect, 'manual')
    return moved[url] ? new Response(null, { status: 307, headers: { location: moved[url] } }) : new Response(JPEG)
  }) })
  assert.deepEqual(await picture(['https://coverartarchive.org/good']), JPEG)
  assert.equal(went.pop(), 'https://dn7.ca.archive.org/0/good.jpg')
  went.length = 0
  assert.equal(await picture(['plain', 'here', 'port', 'like', 'name', 'round'].map((name) => `https://coverartarchive.org/${name}`)), null)
  assert.ok(went.length < 15 && went.every((url) => url.startsWith('https://coverartarchive.org/')), went.join(' '))
  // Initial picture URLs must also be validated before any fetch is attempted.
  went.length = 0
  assert.equal(await picture(['https://evil.example/cover.jpg', 'http://127.0.0.1:47810/api/albums', 'http://coverartarchive.org/plain', 'not a url']), null)
  assert.deepEqual(went, [], 'untrusted initial picture URLs must never be fetched')
})

test('what is no id of theirs goes into no address, and a name has an end', async () => {
  const files = tagged(LENGTHS.map((s, i) => [`Ana\\Hours\\Track 0${i + 1}.flac`, s]))
  for (const wrong of [{ id: '../../ws/2/x?y=' }, { 'release-group': { ...edition('a')['release-group'], id: 'x/../y' } }]) {
    const { ask, asked } = pretend([/** @type {any} */ ({ ...edition('a'), ...wrong })])
    const found = await identify(files, ask)
    assert.ok(![...asked, ...(found?.art ?? [])].some((address) => /\.\./.test(address)), asked.join(' '))
    assert.deepEqual(found?.tracks ?? {}, {})
  }
  const long = await identify(files, pretend([edition('a', { songs: [TITLES.map((t, i) => [t + 'x'.repeat(1e5), LENGTHS[i]])] })]).ask)
  assert.ok(Object.values(long?.tracks ?? {}).length === 4 && Object.values(long?.tracks ?? {}).every((t) => t.title.length < 5000))
})

test('an answer that is too long, or that never ends, is left half way', async (t) => {
  const server = createServer((req, res) => {
    // Never says how long it is.
    res.writeHead(200, { 'content-type': 'image/jpeg' })
    if (req.url?.includes('slow')) return void res.write(JPEG)
    if (!req.url?.includes('huge')) return void res.end(req.url?.includes('release') ? '{"a":1}' : JPEG)
    res.write(JPEG)
    const piece = Buffer.alloc(1 << 20, 32)
    for (let i = 0; i < 200; i++) res.write(piece)
    res.end()
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(undefined)))
  t.after(() => (server.close(), server.closeAllConnections()))
  const here = `http://127.0.0.1:${/** @type {import('node:net').AddressInfo} */ (server.address()).port}`
  // Counted as it is read: what the server has sent says only how much the connection holds.
  let taken = 0
  const get = async (/** @type {any} */ url, /** @type {any} */ how) => {
    const res = await fetch(String(url).replace(/^https:\/\/(musicbrainz|coverartarchive)\.org/, here), how)
    return new Response(res.body?.pipeThrough(new TransformStream({ transform: (part, to) => ((taken += part.length), to.enqueue(part)) })), res)
  }
  const { ask, picture } = createOnline({ wait: async () => {}, get })
  assert.deepEqual(await picture(['https://coverartarchive.org/huge', 'https://coverartarchive.org/front']), JPEG, 'the next one is tried')
  assert.ok(taken < 14 << 20, `a cover: ${taken >> 20} MB were taken`)
  taken = 0
  assert.deepEqual(await ask('huge/x'), {})
  assert.ok(taken < 14 << 20, `an answer: ${taken >> 20} MB were taken`)
  assert.deepEqual(await ask('release/x'), { a: 1 })

  const whole = AbortSignal.timeout
  t.mock.method(AbortSignal, 'timeout', (/** @type {number} */ ms) => (assert.ok(ms <= 60000), whole.call(AbortSignal, 200)))
  await assert.rejects(picture(['https://coverartarchive.org/slow']), Away)
  await assert.rejects(ask('slow/x'), Away)
})

test('nothing is looked for on the internet until the person turns it on', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'shelfworn-default-'))
  const running = tidy(t, dir)
  await mkdir(join(dir, 'music/Ana/Hours'), { recursive: true })
  await writeFile(join(dir, 'music/Ana/Hours/Track 01.flac'), flacFile({}, { seconds: 90 }))
  const asked = /** @type {string[]} */ ([])
  const out = { ask: async (/** @type {string} */ path) => (asked.push(path), {}), picture: async (/** @type {string[]} */ urls) => (asked.push(...urls), null) }
  const wait = (/** @type {number} */ ms) => new Promise((resolve) => setTimeout(resolve, ms))
  const library = await openLibrary({ data: join(dir, 'data') })
  assert.equal(library.status().online, false, 'new, it is off')
  await library.setFolders([join(dir, 'music')])
  while (library.status().phase !== 'ready') await wait(5)
  const stop = running(library.complete(out, { wait: () => wait(5) }))
  await wait(60)
  assert.deepEqual(asked, [], 'and nothing leaves')
  assert.equal(JSON.parse(await readFile(join(dir, 'data/settings.json'), 'utf8')).online, false)
  assert.equal((await openLibrary({ data: join(dir, 'data') })).status().online, false, 'it stays off the next time')
  await library.setOnline(true)
  assert.equal((await openLibrary({ data: join(dir, 'data') })).status().online, true, 'and what the person chose, stays')
  await stop()
})

test('the collection is filled in on its own, its files untouched, and it can be switched off', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'shelfworn-online-'))
  const running = tidy(t, dir)
  const put = async (/** @type {string} */ name, /** @type {Buffer} */ body) => {
    await mkdir(dirname(join(dir, name)), { recursive: true })
    await writeFile(join(dir, name), body)
  }
  for (const [i, seconds] of LENGTHS.entries()) {
    await put(`music/Ana/Hours/Track 0${i + 1}.flac`, flacFile({ artist: 'Ana', album: 'Hours' }, { seconds }))
    await put(`music/Beto/Mine/${i + 1}.flac`, flacFile({ title: `My ${i}`, artist: 'Beto', album: 'Mine', number: i + 1, year: 2001, picture: JPEG }, { seconds }))
    await put(`music/Caro/Half/${i + 1}.flac`, flacFile({ ...(i ? { title: `Own ${i}` } : {}), artist: 'Caro', album: 'Half', number: i + 1 }, { seconds }))
  }
  const was = await stat(join(dir, 'music/Ana/Hours/Track 01.flac'))
  const mb = pretend([edition('a'), edition('c', { title: 'Half', artist: 'Caro', year: '1970' }), edition('m', { title: 'Mine', artist: 'Beto' })])
  let reachable = false
  let pictures = 0
  /** @type {string[]} */
  const mediaAsked = []
  const out = {
    ask: (/** @type {string} */ path) => (reachable ? mb.ask(path) : Promise.reject(new Away('no internet'))),
    picture: async (/** @type {string[]} */ urls) => (pictures++, urls[0].includes(id('g-Half-Caro')) ? null : JPEG),
    medium: async (/** @type {string} */ release) => (mediaAsked.push(release), JPEG),
    media: async (/** @type {string} */ release) => (mediaAsked.push(release), [JPEG])
  }
  const wait = (/** @type {number} */ ms) => new Promise((resolve) => setTimeout(resolve, ms))
  const quick = { wait: () => wait(5) }
  const library = await openLibrary({ data: join(dir, 'data') })
  await library.setFolders([join(dir, 'music')])
  await library.setOnline(true)
  while (library.status().phase !== 'ready') await wait(5)
  const of = (/** @type {string} */ title, from = library) => {
    const album = from.albums.find((a) => a.title === title)
    assert.ok(album)
    return { ...album, names: from.tracks(album.id).map((t) => t.title) }
  }
  const before = library.albums
  const stop = running(library.complete(out, quick))
  await wait(60)
  assert.deepEqual(library.albums, before, 'without internet it is as it was')
  reachable = true
  while (library.status().asking || !of('Hours').hasCover) await wait(5)
  assert.deepEqual([of('Hours').names, of('Hours').year, of('Hours').hasCover], [TITLES, 1981, true])
  assert.deepEqual((await library.cover(of('Hours').id))?.bytes, JPEG)
  assert.deepEqual([of('Half').names, of('Half').year, of('Half').hasCover], [['Dawn', 'Own 1', 'Own 2', 'Own 3'], 1970, false], 'its own names stay')
  assert.deepEqual([of('Mine').names[0], of('Mine').year], ['My 0', 2001])
  assert.ok(!mb.asked.some((q) => /Mine/.test(q)), 'a disc that lacks nothing is not asked about')
  assert.deepEqual(mediaAsked, [], 'disc media is not fetched until classic skin asks for it')
  assert.equal(of('Mine').hasDiscArt, false)
  // Once the classic skin asks for disc art, only that disc's medium art is fetched.
  assert.equal(await library.discArt(of('Mine').id), null)
  while (library.status().asking || !(await library.discArt(of('Mine').id))) await wait(5)
  assert.deepEqual((await library.discArt(of('Mine').id))?.bytes, JPEG)
  assert.equal(of('Mine').hasDiscArt, true)
  assert.equal(mediaAsked.length, 1)
  assert.deepEqual(library.albums.map((a) => a.id).sort(), before.map((a) => a.id).sort(), 'the ids are the same')
  const saved = join(dir, 'data/covers', of('Hours').id)
  const grown = await open(saved, 'r+')
  await grown.truncate((64 << 20) + 1)
  await grown.close()
  assert.equal((await library.cover(of('Hours').id))?.bytes.length, undefined, 'one that was saved has the same limit as any other')
  await writeFile(saved, JPEG)
  const asked = mb.asked.length
  await wait(40)
  assert.equal(mb.asked.length, asked, 'nothing is asked twice')
  await stop()

  const again = await openLibrary({ data: join(dir, 'data') })
  assert.deepEqual(of('Hours', again).names, TITLES, 'it is there the next time, with no internet')
  const stopAgain = running(again.complete(out, quick))
  await wait(40)
  assert.equal(mb.asked.length, asked)
  await again.setOnline(false)
  assert.deepEqual([of('Hours', again).names[0], of('Hours', again).hasCover], ['Dawn', true], 'cached names and covers remain available offline')
  await put('music/Dani/Hours/Track 1.flac', flacFile({ artist: 'Dani', album: 'Hours' }, { seconds: 90 }))
  await again.refresh()
  await wait(40)
  assert.equal(mb.asked.length, asked, 'switched off, nothing leaves')
  assert.equal((await openLibrary({ data: join(dir, 'data') })).status().online, false)
  await stopAgain()
  assert.equal((await stat(join(dir, 'music/Ana/Hours/Track 01.flac'))).mtimeMs, was.mtimeMs)
  assert.deepEqual(await readdir(join(dir, 'music/Ana/Hours')), ['Track 01.flac', 'Track 02.flac', 'Track 03.flac', 'Track 04.flac'])
  assert.equal(pictures, 2)
})

test('names that come only from folder names are not sent to MusicBrainz', async () => {
  const { ask, asked } = pretend([edition('a')])
  // Neither artist nor album in tags: only folder names.
  const folderOnly = disc(LENGTHS.map((s, i) => [`PrivateFolder\\SecretAlbum\\Track 0${i + 1}.flac`, s]))
  assert.equal(await identify(folderOnly, ask), null)
  assert.deepEqual(asked, [], 'folder-only artist and album must not be sent')

  // Album in tags, artist only in folder name: album may be queried, folder artist must not be sent.
  const albumTaggedOnly = disc(LENGTHS.map((s, i) => [`PrivateArtistFolder\\Hours\\Track 0${i + 1}.flac`, s, { album: 'Hours' }]))
  const found = await identify(albumTaggedOnly, ask)
  assert.equal(found?.artist, 'Ana')
  assert.ok(asked.length > 0 && asked.every((q) => !/PrivateArtistFolder/i.test(q)), `folder artist leaked: ${asked.join(' | ')}`)
})

test('turning lookups off aborts in-flight requests and stops queued cover/redirect downloads', async (t) => {
  // 1. Direct online.mjs cancellation: aborting during a redirect hop or retry wait prevents any further fetch.
  const controller = new AbortController()
  /** @type {string[]} */
  const fetched = []
  /** @type {AbortSignal[]} */
  const signals = []
  const onlineClient = createOnline({
    wait: async () => {},
    get: /** @type {any} */ (async (/** @type {string} */ url, /** @type {RequestInit} */ init) => {
      fetched.push(url)
      if (init.signal) signals.push(init.signal)
      controller.abort()
      return new Response(null, { status: 307, headers: { location: 'https://dn710405.ca.archive.org/0/cover.jpg' } })
    })
  })
  await assert.rejects(
    /** @type {any} */ (onlineClient.picture)(['https://coverartarchive.org/release/abc/front-1200', 'https://coverartarchive.org/release/def/front-1200'], controller.signal),
    Away
  )
  assert.deepEqual(fetched, ['https://coverartarchive.org/release/abc/front-1200'], 'redirect hop and fallback URL must not fire once aborted')
  assert.equal(signals[0]?.aborted, true, 'in-flight fetch signal is aborted')

  // 2. End-to-end library.setOnline(false): if lookups are turned off while identify() is in-flight,
  // no Cover Art Archive picture download may start afterwards.
  const dir = await mkdtemp(join(tmpdir(), 'shelfworn-cancel-'))
  const running = tidy(t, dir)
  await mkdir(join(dir, 'music/Ana/Hours'), { recursive: true })
  for (const [i, seconds] of LENGTHS.entries()) {
    await writeFile(join(dir, `music/Ana/Hours/Track 0${i + 1}.flac`), flacFile({ artist: 'Ana', album: 'Hours' }, { seconds }))
  }
  const mb = pretend([edition('a')])
  let releaseAsk = () => {}
  let askStarted = () => {}
  const started = new Promise((resolve) => { askStarted = () => resolve(undefined) })
  const gate = new Promise((resolve) => { releaseAsk = () => resolve(undefined) })
  /** @type {string[]} */
  const pictureCalls = []
  /** @type {boolean[]} */
  const askAborted = []
  const out = {
    ask: async (/** @type {string} */ path, /** @type {AbortSignal | undefined} */ signal) => {
      askStarted()
      await gate
      askAborted.push(Boolean(signal?.aborted))
      return mb.ask(path)
    },
    picture: async (/** @type {string[]} */ urls) => (pictureCalls.push(...urls), JPEG)
  }
  const wait = (/** @type {number} */ ms) => new Promise((resolve) => setTimeout(resolve, ms))
  const library = await openLibrary({ data: join(dir, 'data') })
  await library.setFolders([join(dir, 'music')])
  await library.setOnline(true)
  while (library.status().phase !== 'ready') await wait(5)
  running(library.complete(out, { wait: () => wait(5) }))
  await started
  await library.setOnline(false)
  releaseAsk()
  await wait(80)
  assert.deepEqual(pictureCalls, [], 'Cover Art Archive picture download must never start after setOnline(false)')
  assert.equal(askAborted[0], true, 'in-flight ask receives an aborted signal when setOnline(false) runs')
  assert.deepEqual(await readdir(join(dir, 'data/covers')).catch(() => []), [], 'no cover cached after turning lookups off')
})

test('a legacy answer survives an unsuccessful new lookup', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'shelfworn-legacy-answer-'))
  const running = tidy(t, dir)
  const music = join(dir, 'music')
  const data = join(dir, 'data')
  await mkdir(join(music, 'Ana', 'Hours'), { recursive: true })
  for (const [i, seconds] of LENGTHS.entries()) await writeFile(join(music, 'Ana', 'Hours', `Track 0${i + 1}.flac`), flacFile({ artist: 'Ana', album: 'Hours' }, { seconds }))
  const pause = () => new Promise((resolve) => setTimeout(resolve, 10))
  const first = await openLibrary({ data })
  await first.setFolders([music])
  await first.setOnline(true)
  while (first.status().phase !== 'ready') await pause()
  const id = first.albums[0].id
  const good = pretend([edition('a')])
  const stop = running(first.complete({ ask: good.ask, picture: async () => JPEG }, { wait: pause }))
  while (!first.albums[0].hasCover) await pause()
  await stop()
  const foundPath = join(data, 'found.json')
  let saved
  for (let i = 0; i < 100; i++) {
    saved = await readFile(foundPath, 'utf8').then(JSON.parse).catch(() => null)
    if (saved?.discs?.[id]?.found) break
    await pause()
  }
  assert.ok(saved?.discs?.[id]?.found)
  saved.discs[id].about = '0.1.0 legacy lookup key'
  await writeFile(foundPath, JSON.stringify(saved))
  const next = await openLibrary({ data })
  await next.refresh()
  const requests = []
  running(next.complete({ ask: async (path) => (requests.push(path), { releases: [] }), picture: async () => null }, { wait: pause }))
  for (let i = 0; i < 100 && !requests.length; i++) await pause()
  assert.ok(requests.length, 'the changed lookup key triggered a new lookup')
  for (let i = 0; i < 100; i++) {
    const current = JSON.parse(await readFile(foundPath, 'utf8'))
    if (current.discs[id].about !== '0.1.0 legacy lookup key') break
    await pause()
  }
  assert.equal(next.albums[0].year, 1981)
  assert.deepEqual(next.tracks(id).map((track) => track.title), TITLES)
  assert.equal(next.albums[0].hasCover, true)
  assert.deepEqual((await next.cover(id))?.bytes, JPEG)
  assert.ok(JSON.parse(await readFile(foundPath, 'utf8')).discs[id].found)
})

test('0.1.0 libraries wait for an online decision and remember either answer', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'shelfworn-consent-'))
  const running = tidy(t, root)
  for (const oldOnline of [true, false]) {
    const data = join(root, String(oldOnline))
    const music = join(root, `music-${oldOnline}`)
    await mkdir(music, { recursive: true })
    await writeFile(join(music, 'song.flac'), flacFile({ artist: 'Ana', album: 'Hours', title: 'Dawn' }))
    const seed = await openLibrary({ data })
    await seed.setFolders([music])
    while (seed.status().phase !== 'ready') await new Promise((resolve) => setTimeout(resolve, 10))
    const oldIndex = JSON.parse(await readFile(join(data, 'library.json'), 'utf8'))
    oldIndex.reader = 2
    await writeFile(join(data, 'library.json'), JSON.stringify(oldIndex))
    await writeFile(join(data, 'settings.json'), JSON.stringify({ folders: [music], online: oldOnline }))
    const library = await openLibrary({ data })
    assert.equal(library.status().online, false)
    assert.equal(library.status().needsOnlineConsent, true)
    const requests = /** @type {string[]} */ ([])
    const stop = running(library.complete({ ask: async (path) => (requests.push(path), {}), picture: async () => null }, { wait: () => new Promise((resolve) => setTimeout(resolve, 5)) }))
    library.useLyrics(async (track) => (requests.push(track.title), null))
    await library.lyrics(library.tracks(library.albums[0].id)[0].id)
    await new Promise((resolve) => setTimeout(resolve, 60))
    assert.deepEqual(requests, [], 'metadata, artwork and lyrics do not leave before a decision')
    await stop()
    const reopened = await openLibrary({ data })
    assert.equal(reopened.status().needsOnlineConsent, true, 'closing without a decision asks again')
    await reopened.setOnline(oldOnline)
    const answered = await openLibrary({ data })
    assert.equal(answered.status().online, oldOnline)
    assert.equal(answered.status().needsOnlineConsent, false)
  }
  const fresh = await openLibrary({ data: join(root, 'fresh') })
  assert.equal(fresh.status().online, false)
  assert.equal(fresh.status().needsOnlineConsent, false)
})

test('missing or damaged legacy indexes cannot enable lookups without a 0.2.0 decision', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'shelfworn-consent-broken-'))
  const running = tidy(t, root)
  for (const index of ['damaged', 'missing', 'current']) for (const oldOnline of [true, false]) {
    const data = join(root, `${index}-${oldOnline}`)
    const music = join(root, `music-${index}-${oldOnline}`)
    await mkdir(data, { recursive: true })
    await mkdir(music, { recursive: true })
    await writeFile(join(music, 'track.flac'), flacFile({ artist: 'Ana', album: 'Hours', title: 'Dawn' }))
    await writeFile(join(data, 'settings.json'), JSON.stringify({ folders: [music], online: oldOnline }))
    if (index === 'damaged') await writeFile(join(data, 'library.json'), '{invalid')
    if (index === 'current') await writeFile(join(data, 'library.json'), JSON.stringify({ reader: 3, files: [] }))
    const library = await openLibrary({ data })
    assert.equal(library.status().online, false, `${index}, online ${oldOnline}`)
    assert.equal(library.status().needsOnlineConsent, true, `${index}, online ${oldOnline}`)
    await library.refresh()
    const sent = /** @type {string[]} */ ([])
    const stop = running(library.complete({ ask: async (path) => (sent.push(path), {}), picture: async () => null }, { wait: () => new Promise((resolve) => setTimeout(resolve, 5)) }))
    library.useLyrics(async (track) => (sent.push(track.title), null))
    await library.lyrics(library.tracks(library.albums[0].id)[0].id)
    await new Promise((resolve) => setTimeout(resolve, 60))
    assert.deepEqual(sent, [], 'no metadata or lyric requests before a decision')
    await stop()
    await library.setOnline(oldOnline)
    await rm(join(data, 'library.json'), { force: true })
    const answered = await openLibrary({ data })
    assert.equal(answered.status().needsOnlineConsent, false, 'the saved answer survives another missing index')
    assert.equal(answered.status().online, oldOnline)
  }
  const data = join(root, 'new')
  const fresh = await openLibrary({ data })
  assert.equal(fresh.status().needsOnlineConsent, false)
  await fresh.setFolders([])
  await rm(join(data, 'library.json'), { force: true })
  const again = await openLibrary({ data })
  assert.equal(again.status().needsOnlineConsent, false, 'a fresh installation stays fresh when its index is missing')
  assert.equal(again.status().online, false)
  await again.setOnline(true)
  const enabled = await openLibrary({ data })
  assert.equal(enabled.status().needsOnlineConsent, false, 'a fresh installation remembers its own setting')
  assert.equal(enabled.status().online, true)
})

test('complete sleeps when idle, wakes for new discs, and schedules 30-day retries without 3 s polling', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'shelfworn-complete-idle-'))
  const running = tidy(t, dir)
  const music = join(dir, 'music')
  const data = join(dir, 'data')
  await mkdir(join(music, 'Ana', 'Hours'), { recursive: true })
  for (const [i, seconds] of LENGTHS.entries()) await writeFile(join(music, 'Ana', 'Hours', `Track 0${i + 1}.flac`), flacFile({ artist: 'Ana', album: 'Hours' }, { seconds }))

  const pause = (ms = 10) => new Promise((resolve) => setTimeout(resolve, ms))
  /** @type {number[]} */
  const waits = []
  const out = {
    ask: pretend([edition('a')]).ask,
    picture: async () => JPEG
  }
  const library = await openLibrary({ data })
  await library.setFolders([music])
  while (library.status().phase !== 'ready') await pause(5)

  // 1. Offline: zero timers scheduled while sleeping.
  const stopOffline = running(library.complete(out, { wait: async (ms) => { waits.push(ms); await pause(5) } }))
  await pause(60)
  assert.equal(waits.length, 0, 'offline complete schedules zero waits')

  // 2. Online: completes the disc, then sleeps with zero waits once complete.
  await library.setOnline(true)
  for (let i = 0; i < 100 && !library.albums[0].hasCover; i++) await pause(5)
  assert.equal(library.albums[0].hasCover, true)
  const waitsAfterDone = waits.length
  await pause(60)
  assert.equal(waits.length, waitsAfterDone, 'finished complete schedules zero 3 s polling waits')

  // 3. New disc added while sleeping: refresh() wakes complete immediately.
  const secondDir = join(music, 'Beto', 'Nights')
  await mkdir(secondDir, { recursive: true })
  for (const [i, seconds] of LENGTHS.entries()) await writeFile(join(secondDir, `Track 0${i + 1}.flac`), flacFile({ artist: 'Beto', album: 'Nights' }, { seconds }))
  let secondAsked = 0
  await stopOffline()
  const stopNew = running(library.complete({
    ask: async () => { secondAsked++; return { releases: [] } },
    picture: async () => null
  }, {
    wait: async (ms) => { waits.push(ms); await new Promise(() => {}) }
  }))
  await library.refresh()
  for (let i = 0; i < 100 && secondAsked === 0; i++) await pause(5)
  assert.ok(secondAsked > 0, 'new disc from refresh wakes complete')
  for (let i = 0; i < 100 && waits.length === waitsAfterDone; i++) await pause(5)
  assert.ok((waits.at(-1) ?? 0) > 24 * 3600 * 1000, `30-day retry wait is long, not 3 s: ${waits.at(-1)}`)
  await stopNew()

  // 4. A negative answer that becomes due at 30 days is retried automatically.
  const foundPath = join(data, 'found.json')
  const saved = JSON.parse(await readFile(foundPath, 'utf8'))
  const beto = library.albums.find((a) => a.title === 'Nights')
  assert.ok(beto)
  saved.discs[beto.id].asked = Date.now() - 30 * 86400000 + 50
  await writeFile(foundPath, JSON.stringify(saved))
  const reopened = await openLibrary({ data })
  await reopened.refresh()
  let retried = 0
  const stopDue = running(reopened.complete({
    ask: async () => { retried++; return { releases: [] } },
    picture: async () => null
  }))
  for (let i = 0; i < 100 && retried === 0; i++) await pause(10)
  assert.ok(retried > 0, 'disc due after 30 days is retried on schedule')
  await stopDue()
})

test('stopping the lookups says when they have ended: their last save is made, and nothing is written after', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'shelfworn-stopped-'))
  const running = tidy(t, dir)
  await mkdir(join(dir, 'music/Ana/Hours'), { recursive: true })
  for (const [i, seconds] of LENGTHS.entries()) await writeFile(join(dir, `music/Ana/Hours/Track 0${i + 1}.flac`), flacFile({ artist: 'Ana', album: 'Hours' }, { seconds }))
  const wait = (/** @type {number} */ ms) => new Promise((resolve) => setTimeout(resolve, ms))
  let answer = () => {}
  let asked = () => {}
  const out = {
    ask: () => new Promise((resolve) => { asked(); answer = () => resolve({ releases: [] }) }),
    picture: async () => null
  }
  const library = await openLibrary({ data: join(dir, 'data') })
  await library.setFolders([join(dir, 'music')])
  await library.setOnline(true)
  while (library.status().phase !== 'ready') await wait(5)
  const question = new Promise((resolve) => { asked = () => resolve(undefined) })
  const stop = running(library.complete(out, { wait: () => wait(5) }))
  await question
  let ended = false
  const stopped = stop().then(() => { ended = true })
  await wait(20)
  assert.equal(ended, false, 'a question is still out, and what follows it may be saved')
  answer()
  await stopped
  const written = await readdir(join(dir, 'data'))
  assert.ok(written.includes('found.json'), 'the last save is made by then')
  assert.deepEqual(written.filter((name) => name.endsWith('.new')), [])
})

test('a refused save does not end the lookups: it is tried again after a growing rest, and nothing found is lost', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'shelfworn-refused-save-'))
  const running = tidy(t, dir)
  const music = join(dir, 'music')
  const data = join(dir, 'data')
  const rip = async (/** @type {string} */ artist, /** @type {string} */ album) => {
    await mkdir(join(music, artist, album), { recursive: true })
    for (const [i, seconds] of LENGTHS.entries()) await writeFile(join(music, artist, album, `Track 0${i + 1}.flac`), flacFile({ artist, album }, { seconds }))
  }
  await rip('Ana', 'Hours')
  const pause = () => new Promise((resolve) => setTimeout(resolve, 10))
  const library = await openLibrary({ data })
  await library.setFolders([music])
  await library.setOnline(true)
  while (library.status().phase !== 'ready') await pause()

  const foundPath = join(data, 'found.json')
  await mkdir(foundPath) // as while Windows holds it: nothing can be put in its place
  const { ask, asked } = pretend([edition('a'), edition('b', { title: 'Nights', artist: 'Beto' })])
  /** @type {number[]} */
  const rests = []
  running(library.complete({ ask, picture: async () => JPEG }, { wait: async (ms) => {
    if (ms > 24 * 3600000) return new Promise(() => {}) // nothing left to ask
    rests.push(ms)
    if (rests.length === 2) await rm(foundPath, { recursive: true })
  } }))
  const saved = async (/** @type {number} */ discs) => {
    for (let i = 0; i < 1000; i++) {
      const now = await readFile(foundPath, 'utf8').then(JSON.parse, () => null)
      if (Object.keys(now?.discs ?? {}).length === discs) return now.discs
      await pause()
    }
  }
  const first = await saved(1)
  assert.deepEqual(rests, [30000, 60000])
  assert.ok(first?.[library.albums[0].id].found, 'what was found is saved as soon as it can be')
  const before = asked.length

  await rip('Beto', 'Nights')
  await library.refresh()
  const both = await saved(2)
  assert.ok(both && Object.values(both).every((answer) => answer.found), 'and the lookups carry on')
  assert.ok(asked.slice(before).every((path) => !path.includes('Hours')), 'without asking again for what it had')
})
