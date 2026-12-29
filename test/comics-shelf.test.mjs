// The person's comics folder: what is found in it, what is left out and said, and that nothing there is ever written.
import assert from 'node:assert/strict'
import { cp, mkdir, mkdtemp, readdir, readFile, rm, stat, utimes, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { after, before, test } from 'node:test'
import sharp from 'sharp'
import { createApp } from '../server/app.mjs'
import { openComics } from '../server/library/comics/shelf.mjs'
import { scanFolder } from '../server/library/scan.mjs'
import { folderSays } from '../server/library/comics/volume.mjs'
import { zipOf } from '../tools/reader/zip.mjs'

/** @type {string} */
let root
/** @type {Buffer} */
let page
before(async () => {
  root = await mkdtemp(join(tmpdir(), 'shelfworn-shelf-'))
  page = await sharp({ create: { width: 40, height: 60, channels: 3, background: '#e8e0cc' } }).jpeg().toBuffer()
})
after(() => rm(root, { recursive: true, force: true }))

/** @param {string} path @param {Buffer | string} bytes */
async function put(path, bytes) {
  const to = join(root, path)
  await mkdir(dirname(to), { recursive: true })
  await writeFile(to, bytes)
  return to
}
const says = (/** @type {string} */ manga) => /** @type {[string, Buffer]} */ (['ComicInfo.xml', Buffer.from(`<ComicInfo><Manga>${manga}</Manga></ComicInfo>`)])
const book = (/** @type {string} */ path, /** @type {[string, Buffer][]} */ more = []) => put(path, zipOf([['1.jpg', page], ['2.jpg', page], ...more]))

test('a folder that is named Manga or Comics says which way, the nearest first, and one that names both says nothing', () => {
  for (const [path, rtl] of /** @type {const} */ ([
    ['/a/Manga/S/1.cbz', true], ['/a/manga/1.cbz', true], ['/a/Comics/S/1.cbz', false], ['/a/Cómics/S/1.cbz', false], ['/a/Co\u0301mics/1.cbz', false], ['/Comics/Manga/S/1.cbz', true], ['/Manga/Comics/S/1.cbz', false],
    ['/a/Comic Manga/S/1.cbz', null], ['/Manga/Comics y Manga/S/1.cbz', null], ['/Comics/Manga & Cómics/1.cbz', null], ['/a/S/1.cbz', null], ['/a/Mangal/1.cbz', null], ['/a/Manga.cbz', null]
  ])) assert.equal(folderSays(path), rtl, path)
})

test('a folder with audio is music: its covers, booklets and archives never become comics', async () => {
  const at = join(root, 'one')
  const picture = (/** @type {string} */ path) => put(`one/${path}`, page)
  await Promise.all([
    put('one/Music/Artist/Album/01.flac', 'x'), picture('Music/Artist/Album/cover.jpg'), picture('Music/Artist/Album/back.jpg'),
    picture('Music/Artist/Album/Scans/1.jpg'), picture('Music/Artist/Album/Scans/2.jpg'), put('one/Music/Artist/Album/booklet.pdf', '%PDF-1.4'),
    put('one/Music/Artist/Album/art.zip', zipOf([['1.jpg', page]])), picture('Music/Artist/artist.jpg'), picture('Music/Artist/fanart.jpg'),
    put('one/Music/Artist/Double/CD1/01.mp3', 'x'), put('one/Music/Artist/Double/Disc 2/01.mp3', 'x'), picture('Music/Artist/Double/Booklet pages/1.jpg'),
    picture('Music/Artist/Photos/1.jpg'), picture('Music/Artist/Photos/2.jpg'),
    put('one/loose song.mp3', 'x'),
    book('one/Comic/Lamp/Lamp 1.cbz'), picture('Comic/Folder of pages/1.jpg'), picture('Comic/Folder of pages/2.jpg'),
    // A theme song beside a series does not take away the pages beside it.
    put('one/Comic/Sung/theme.mp3', 'x'), book('one/Comic/Sung/Sung 1.cbz'), picture('Comic/Sung/Extra/1.jpg'), picture('Comic/Sung/Extra/2.jpg')
  ])
  const comics = await openComics({ data: join(root, 'data-one') })
  await comics.setFolders([at])
  await comics.settled()
  assert.deepEqual(comics.volumes.map((v) => v.series).sort(), ['Extra', 'Folder of pages', 'Lamp', 'Sung'])
  assert.deepEqual(comics.status().folders, [{ path: at, trouble: null, volumes: 4, others: 0, broken: 0, cloud: 0 }])
  await comics.setFolders([join(at, 'Music')])
  await comics.settled()
  assert.deepEqual([comics.volumes, comics.status().folders.map((f) => f.trouble)], [[], [null]], 'a folder of music alone has nothing wrong with it')
})

test('comics beside loose songs are comics, and what a disc has of its own is not', async () => {
  const at = join(root, 'mixed')
  const picture = (/** @type {string} */ path) => put(`mixed/${path}`, page)
  await Promise.all([
    // Loose in the folder chosen: a one-shot, and a disc somebody downloaded.
    put('mixed/loose.mp3', 'x'), book('mixed/Night Tram.zip'), book('mixed/Album (320).zip', [['01.mp3', Buffer.from('x')]]), book('mixed/Booklet.zip'), picture('cover.jpg'),
    // A folder of everything inside it.
    put('mixed/Downloads/song.mp3', 'x'), book('mixed/Downloads/Lamp v01.zip'), book('mixed/Downloads/Lamp 002.zip'), picture('Downloads/Bolt Vol. 3/1.jpg'), picture('Downloads/Bolt Vol. 3/2.jpg'),
    book('mixed/Downloads/Artist - Album 320.zip', [['01.mp3', Buffer.from('x')]]), picture('Downloads/folder.jpg'),
    // A theme song in the folder of a series.
    put('mixed/Sung/theme.mp3', 'x'), book('mixed/Sung/Sung 1.cbz'), book('mixed/Sung/Sung Special.zip'),
    // A disc, with all that is its own.
    put('mixed/Artist/Album/01.flac', 'x'), book('mixed/Artist/Album/Scans 2.zip'), book('mixed/Artist/Album/Album.zip'), put('mixed/Artist/Album/Digital Booklet 1.pdf', '%PDF-1.4'), put('mixed/Artist/Album/lyrics.pdf', '%PDF-1.4'),
    picture('Artist/Album/CD 1/1.jpg'), picture('Artist/Album/Booklet vol 1/1.jpg'), picture('Artist/Album/Live 98/1.jpg')
  ])
  const comics = await openComics({ data: join(root, 'data-mixed') })
  await comics.setFolders([at])
  await comics.settled()
  assert.deepEqual(comics.volumes.map((v) => [v.series, v.number]), [['Bolt', 3], ['Lamp', 1], ['Lamp', 2], ['Night Tram', null], ['Sung', 1], ['Sung Special', null]])
  assert.deepEqual(comics.status().folders, [{ path: at, trouble: null, volumes: 6, others: 0, broken: 0, cloud: 0 }], 'the downloaded discs are neither comics nor files that could not be opened')
})

test('of the files that could not be read, the discs beside songs are not named, and the comics are', async () => {
  const at = join(root, 'named')
  const disc = /** @type {[string, Buffer][]} */ ([['01.mp3', Buffer.from('x')]])
  await Promise.all([
    put('named/Downloads/song.mp3', 'x'), book('named/Downloads/Lamp 1.cbz'), book('named/Downloads/Artist - Album.zip', disc), put('named/Downloads/Torn 1.cbz', 'nothing at all, but long enough'),
    // The same file where there are no songs is somebody's comic that is not one.
    book('named/Comics/Bolt 1.cbz'), book('named/Comics/Artist - Album.zip', disc)
  ])
  const says = { path: at, trouble: null, volumes: 2, others: 1, broken: 1, cloud: 0, left: [{ name: 'Comics/Artist - Album.zip', why: 'others' }, { name: 'Downloads/Torn 1.cbz', why: 'broken' }] }
  const told = (/** @type {Awaited<ReturnType<typeof openComics>>} */ comics) => comics.status().folders.map((f) => ({ ...f, left: f.left?.toSorted((a, b) => a.name.localeCompare(b.name)) }))
  const comics = await openComics({ data: join(root, 'data-named') })
  await comics.setFolders([at])
  await comics.settled()
  assert.deepEqual(told(comics), [says])
  // Read already, and not opened again.
  const again = await openComics({ data: join(root, 'data-named') })
  await again.refresh()
  assert.deepEqual(told(again), [says])
  // Nobody is let into the folder: its songs are not seen, and what was known of it is.
  const shut = await openComics({ data: join(root, 'data-named'), scan: async () => ({ files: [], closed: [at], away: false }) })
  await shut.refresh()
  assert.deepEqual(told(shut), [{ ...says, trouble: 'closed', closed: 1 }])
})

test('after an update that reads the files anew, those that cannot be reached stay on the shelf until they can', async () => {
  const at = join(root, 'updated'), data = join(root, 'data-updated')
  await Promise.all([book('updated/Lamp 1.cbz'), book('updated/Lamp 2.cbz')])
  const old = await openComics({ data })
  await old.setFolders([at])
  await old.settled()
  const index = join(data, 'comics-index.json')
  const kept = JSON.parse(await readFile(index, 'utf8'))
  for (const it of Object.values(kept.files)) it.series = 'As it was read before'
  await writeFile(index, JSON.stringify({ ...kept, reader: kept.reader - 1 }))
  const series = (/** @type {Awaited<ReturnType<typeof openComics>>} */ comics) => comics.volumes.map((v) => v.series)

  // The update came with the permission of the folder lost, and it was started twice like that.
  for (let start = 0; start < 2; start++) {
    const shut = await openComics({ data, scan: async () => ({ files: [], closed: [at], away: false }) })
    await shut.refresh()
    assert.deepEqual([series(shut), shut.status().folders[0].trouble], [['As it was read before', 'As it was read before'], 'closed'])
  }
  const again = await openComics({ data })
  await again.refresh()
  assert.deepEqual([series(again), again.status().read], [['Lamp', 'Lamp'], 2], 'and then they are read anew')
  await again.refresh()
  assert.equal(again.status().read, 0, 'once')
})

test('volumes in order, each with its direction, and what is not opened is counted', async () => {
  const at = join(root, 'all')
  await Promise.all([
    book('all/Manga/Lamp/Lamp v10.cbz'), book('all/Manga/Lamp/Lamp v2.cbz'), book('all/Manga/Flip/Flip 1.cbz', [says('No')]), book('all/Comics/Bolt/Bolt 1.cbz'), book('all/Comics/Bolt/Bolt 2.cbz', [says('YesAndRightToLeft')]),
    book('all/Comic Manga/Mixed/Mixed 1.cbz'), book('all/Comic Manga/Mixed/Mixed 2.zip'), book('all/Comic Manga/Mixed/other.zip', [['program.exe', Buffer.from('x')]]),
    put('all/Comics/Old/Old 1.cba', '**ACE**'), put('all/Comics/Old/Old 2.djvu', 'AT&TFORM'), put('all/Comics/Old/really.cbz', 'Rar!\x1a\x07 and more than twenty-two bytes'), put('all/Comics/Old/broken.cbz', 'nothing at all, but long enough'), put('all/song.flac', 'x'), put('all/notes.txt', 'x')
  ])
  const before = await Promise.all((await readdir(at, { recursive: true })).sort().map(async (name) => [name, (await stat(join(at, name))).mtimeMs]))
  const comics = await openComics({ data: join(root, 'data') })
  assert.equal(comics.status().phase, 'new')
  await comics.setFolders([at])
  await comics.settled()
  assert.deepEqual(comics.volumes.map((v) => [v.series, v.number, v.rtl, v.pages]), [['Bolt', 1, false, 2], ['Bolt', 2, true, 2], ['Flip', 1, false, 2], ['Lamp', 2, true, 2], ['Lamp', 10, true, 2], ['Mixed', 1, null, 2], ['Mixed', 2, null, 2]])
  const [{ left = [], ...counted }] = comics.status().folders
  assert.deepEqual(counted, { path: at, trouble: null, volumes: 7, others: 4, broken: 1, cloud: 0 })
  assert.deepEqual(left.map(({ name, why }) => `${why} ${name}`).sort(), ['broken Comics/Old/broken.cbz', 'others Comic Manga/Mixed/other.zip', 'others Comics/Old/Old 1.cba', 'others Comics/Old/Old 2.djvu', 'others Comics/Old/really.cbz'])
  assert.equal(comics.status().phase, 'ready')
  assert.deepEqual((await comics.page(comics.volumes[0].id, 1))?.bytes, page)
  assert.deepEqual([await comics.page(comics.volumes[0].id, 2), await comics.page('nobody', 0)], [null, null])
  assert.deepEqual(await Promise.all((await readdir(at, { recursive: true })).sort().map(async (name) => [name, (await stat(join(at, name))).mtimeMs])), before)

  // The next day it knows them without opening them, and a file that changed is read again.
  const again = await openComics({ data: join(root, 'data') })
  assert.deepEqual(again.status().folders.map((f) => f.path), [at])
  await again.refresh()
  assert.deepEqual([again.status().total, again.volumes], [0, comics.volumes])
  await book('all/Manga/Lamp/Lamp v2.cbz', [says('No')])
  await utimes(join(at, 'Manga/Lamp/Lamp v2.cbz'), 1, 1)
  await again.refresh()
  assert.equal(again.status().total, 1)
  assert.equal(again.volumes.find((v) => v.number === 2 && v.series === 'Lamp')?.rtl, false)
})

test('a folder containing only a damaged comic reports it as unreadable', async () => {
  const at = join(root, 'damaged-only')
  await put('damaged-only/broken.cbz', 'nothing at all, but long enough')
  const comics = await openComics({ data: join(root, 'data-damaged') })
  await comics.setFolders([at])
  await comics.settled()
  assert.deepEqual(comics.volumes, [])
  assert.deepEqual(comics.status().folders, [{ path: at, trouble: null, others: 0, broken: 1, cloud: 0, left: [{ name: 'broken.cbz', why: 'broken' }] }])
})

test('closed while it reads them, it goes on from there the next day', async () => {
  const many = 400 // enough that a fast computer does not read them all before the first is kept
  await Promise.all(Array.from({ length: many }, (_, i) => book(`many/Manga/Long/Long ${i + 1}.cbz`)))
  const [data, left] = [join(root, 'data3'), join(root, 'data3-left')]
  const comics = await openComics({ data, every: 5 })
  await comics.setFolders([join(root, 'many')])
  // What is on the disk half way is what the app would find if it was closed now.
  for (let has = false; !has; await new Promise((resolve) => setTimeout(resolve, 1))) {
    assert.notEqual(comics.status().phase, 'ready', 'nothing was kept until all was read')
    has = await stat(join(data, 'comics-index.json')).then(() => true, () => false)
  }
  await cp(data, left, { recursive: true, filter: (path) => !path.endsWith('.new') }) // one that is being written now
  await comics.settled()
  const again = await openComics({ data: left })
  await again.refresh()
  assert.ok(again.status().total < many, `it read ${again.status().total} of ${many} again`)
  assert.deepEqual(again.volumes, comics.volumes)
})

test('a folder that went away, and one with nothing in it, say so', async () => {
  const comics = await openComics({ data: join(root, 'data2') })
  await mkdir(join(root, 'bare'))
  await comics.setFolders([join(root, 'gone'), join(root, 'bare')])
  await comics.settled()
  assert.deepEqual(comics.status().folders.map((f) => f.trouble), ['away', 'empty'])
})

test('the server gives them only to its own page, and never outside', async () => {
  await book('some/Manga/A 1.cbz')
  const comics = await openComics({ data: join(root, 'data3') })
  await comics.setFolders([join(root, 'some')])
  await comics.settled()
  const collection = { albums: [], cover: async () => null, tracks: () => [], audio: async () => null }
  const app = createApp(collection, { comics }), away = createApp(collection, { comics, outside: 'pc.example.ts.net' })
  await Promise.all([app, away].map((a) => new Promise((done) => a.listen(0, '127.0.0.1', () => done(null)))))
  const at = `http://127.0.0.1:${/** @type {import('node:net').AddressInfo} */ (app.address()).port}`
  try {
    const post = (/** @type {string} */ path, /** @type {unknown} */ body, headers = /** @type {Record<string, string>} */ ({ origin: at })) => fetch(`${at}${path}`, { method: 'POST', body: JSON.stringify(body), headers })
    const said = await (await post('/api/comics', {})).json()
    assert.deepEqual([said.phase, said.volumes, said.shelf.length], ['ready', 1, 1])
    assert.equal((await (await post('/api/comics', { version: said.version })).json()).shelf, undefined)
    assert.equal((await post('/api/comics', {}, {})).status, 403)
    assert.equal((await fetch(`${at}/api/comics`, { headers: { origin: at } })).status, 405)
    const got = await fetch(`${at}/api/comic/${said.shelf[0].id}/0`)
    assert.deepEqual([got.status, got.headers.get('content-type'), Buffer.from(await got.arrayBuffer())], [200, 'image/jpeg', page])
    for (const path of ['x/0', `${said.shelf[0].id}/2`, `${said.shelf[0].id}/..%2f1`, said.shelf[0].id]) assert.equal((await fetch(`${at}/api/comic/${path}`)).status, 404, path)
    assert.equal((await (await fetch(`${at}/api/config`)).json()).comics, true)
    const { request } = await import('node:http')
    const status = await new Promise((done) => request({ port: /** @type {import('node:net').AddressInfo} */ (away.address()).port, host: '127.0.0.1', path: `/api/comic/${said.shelf[0].id}/0`, headers: { host: 'pc.example.ts.net' } }, (res) => { res.resume(); done(res.statusCode) }).end())
    assert.equal(status, 403)
  } finally {
    for (const a of [app, away]) { a.close(); a.closeAllConnections() }
  }
})

test('a page is waited for while its volume is being unpacked, and dropped once that stops', async () => {
  const progress = { busy: true, done: 0, total: 9, fraction: 0, steps: 0 }
  /** @type {any} */
  const comics = {
    volumes: [], status: () => ({}), progress: () => ({ ...progress }),
    async page(/** @type {string} */ id) {
      for (let i = 0; i < 8; i++) {
        await new Promise((done) => setTimeout(done, 60))
        if (id === 'slow') progress.steps++
      }
      return { bytes: page, type: 'image/jpeg' }
    }
  }
  const app = createApp({ albums: [], cover: async () => null, tracks: () => [], audio: async () => null }, { comics, pageTimeout: 150 })
  await new Promise((done) => app.listen(0, '127.0.0.1', () => done(null)))
  const at = `http://127.0.0.1:${/** @type {import('node:net').AddressInfo} */ (app.address()).port}`
  try {
    const got = await fetch(`${at}/api/comic/slow/0`)
    assert.deepEqual([got.status, Buffer.from(await got.arrayBuffer())], [200, page])
    await assert.rejects(fetch(`${at}/api/comic/stuck/0`), 'it was waited for with nothing going on')
  } finally {
    app.close()
    app.closeAllConnections()
  }
})

test('damaged comics settings are saved aside and folders can be chosen again', async () => {
  const data = join(root, 'data-settings-unreadable')
  await mkdir(data, { recursive: true })
  const settings = join(data, 'comics.json')
  await writeFile(settings, '{')
  const index = join(data, 'comics-index.json')
  const originalIndex = JSON.stringify({ reader: 8, files: { [join(root, 'old.cbz')]: { size: 1, mtime: 1, pages: 1 } } })
  await writeFile(index, originalIndex)
  const comics = await openComics({ data })
  assert.equal(comics.status().recovering, true)
  const backup = (await readdir(data)).find((name) => /^comics\.json\..*\.backup$/.test(name))
  assert.ok(backup)
  assert.equal(await readFile(join(data, backup), 'utf8'), '{')
  assert.equal((await openComics({ data })).status().recovering, true, 'the choice survives a restart')
  await comics.setFolders([join(root, 'chosen-again')])
  await comics.settled()
  assert.equal(await readFile(index, 'utf8'), originalIndex, 'an automatic folder addition cannot prune the old index')
  await comics.setFolders([join(root, 'chosen-again')], true)
  assert.equal(comics.status().recovering, undefined)
})

test('a damaged comics index is saved aside and rebuilt', async () => {
  const data = join(root, 'data-index-damaged'), at = join(root, 'index-damaged')
  await book('index-damaged/Lamp 1.cbz')
  const first = await openComics({ data })
  await first.setFolders([at])
  await first.settled()
  const index = join(data, 'comics-index.json')
  await writeFile(index, '{')
  const comics = await openComics({ data })
  await comics.refresh()
  assert.equal(comics.volumes.length, 1)
  const backup = (await readdir(data)).find((name) => /^comics-index\.json\..*\.backup$/.test(name))
  assert.ok(backup)
  assert.equal(await readFile(join(data, backup), 'utf8'), '{')
  await writeFile(index, '{"reader":8,"files":{"bad":null}}')
  const malformed = await openComics({ data })
  await malformed.refresh()
  assert.equal(malformed.volumes.length, 1)
})

test('temporarily unreadable comics state is not replaced and is retried', async () => {
  const data = join(root, 'data-settings-busy'), settings = join(data, 'comics.json')
  await mkdir(data, { recursive: true })
  const original = JSON.stringify({ folders: [join(root, 'busy-folder')] })
  await writeFile(settings, original)
  let busy = true
  const comics = await openComics({ data, stateRead: (path) => busy && path === settings ? Promise.reject(Object.assign(new Error('busy'), { code: 'EBUSY' })) : readFile(path) })
  assert.equal(comics.status().settingsUnavailable, true)
  await assert.rejects(comics.setFolders([]))
  assert.equal(await readFile(settings, 'utf8'), original)
  busy = false
  await comics.refresh()
  assert.equal(comics.status().settingsUnavailable, undefined)
  assert.equal(comics.status().folders[0].path, join(root, 'busy-folder'))

  const index = join(data, 'comics-index.json')
  const originalIndex = '{"reader":8,"files":{}}'
  await writeFile(index, originalIndex)
  let indexBusy = true
  const withBusyIndex = await openComics({ data, stateRead: (path) => indexBusy && path === index ? Promise.reject(Object.assign(new Error('busy'), { code: 'EBUSY' })) : readFile(path) })
  assert.equal(withBusyIndex.status().settingsUnavailable, true)
  assert.equal(withBusyIndex.status().phase, 'ready')
  await withBusyIndex.refresh()
  assert.equal(withBusyIndex.status().phase, 'ready')
  assert.equal(await readFile(index, 'utf8'), originalIndex)
  indexBusy = false
  await withBusyIndex.refresh()
  assert.equal(withBusyIndex.status().settingsUnavailable, undefined)
})

test('a closed subfolder keeps its volumes, reports the trouble, and reads old entries once access returns', async () => {
  const at = join(root, 'partial'), data = join(root, 'data-partial'), blocked = join(at, 'Closed')
  await book('partial/Closed/Lamp 1.cbz')
  await book('partial/Open/Bolt 1.cbz')
  const first = await openComics({ data })
  await first.setFolders([at])
  await first.settled()
  const volumes = first.volumes
  const index = join(data, 'comics-index.json')
  const kept = JSON.parse(await readFile(index, 'utf8'))
  await writeFile(index, JSON.stringify({ ...kept, reader: kept.reader - 1 }))
  const closed = await openComics({ data, scan: async (path, how) => {
    const got = await scanFolder(path, how)
    return { ...got, files: got.files.filter((f) => !f.path.startsWith(blocked)), closed: [blocked] }
  } })
  await closed.refresh()
  assert.deepEqual(closed.volumes, volumes)
  assert.equal(closed.status().folders[0].trouble, null)
  assert.equal(closed.status().folders[0].closed, 1)
  const reopened = await openComics({ data })
  await reopened.refresh()
  assert.deepEqual(reopened.volumes, volumes)
  assert.equal(reopened.status().read, 1)
})
