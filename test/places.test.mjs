// The folders of the collection as one list, over the two that are kept: what people chose up to 0.5.2 stays as it was.
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, before, test } from 'node:test'
import sharp from 'sharp'
import { changesOf, placesOf, withPlace } from '../src/places.js'
import { openComics } from '../server/library/comics/shelf.mjs'
import { openLibrary } from '../server/library/library.mjs'
import { scanFolder } from '../server/library/scan.mjs'
import { flacFile } from '../tools/made.mjs'
import { zipOf } from '../tools/reader/zip.mjs'

const [MUSIC, COMICS, BOTH, NEW] = ['D:\\Music', 'D:\\Comics', 'E:\\Both', 'F:\\New']
const KEPT = { music: [BOTH, MUSIC], comics: [COMICS, BOTH] }

test('each folder says what it was chosen for, and with nothing touched nothing is asked', () => {
  const places = placesOf(KEPT)
  assert.deepEqual(places, [
    { path: BOTH, music: true, comics: true, books: true }, { path: MUSIC, music: true, comics: false, books: false }, { path: COMICS, music: false, comics: true, books: true }
  ])
  assert.deepEqual(changesOf(KEPT, places), {})
})

test('a new folder is looked through for everything, and those that were there keep what they were for', () => {
  const places = withPlace(placesOf(KEPT), NEW)
  assert.deepEqual(changesOf(KEPT, places), { music: [BOTH, MUSIC, NEW], comics: { folders: [COMICS, BOTH, NEW], only: {} } })
})

test('a folder given to one alone asks nothing of the others, and one taken away goes from where it was', () => {
  assert.deepEqual(changesOf(KEPT, withPlace(placesOf(KEPT), NEW, { music: true })), { music: [BOTH, MUSIC, NEW] })
  assert.deepEqual(changesOf(KEPT, withPlace(placesOf(KEPT), NEW, { books: true })), { comics: { folders: [COMICS, BOTH, NEW], only: { [NEW]: 'book' } } })
  assert.deepEqual(changesOf(KEPT, placesOf(KEPT).filter((p) => p.path !== MUSIC)), { music: [BOTH] })
})

test('books inside a folder of comics are kept apart, and come back so', () => {
  const inside = `${COMICS}\\Novels`
  const kept = { music: [], comics: [COMICS], only: /** @type {const} */ ({ [COMICS]: 'comic', [inside]: 'book' }) }
  const places = placesOf(kept)
  assert.deepEqual(places.map((p) => [p.path, p.comics, p.books]), [[COMICS, true, false], [inside, false, true]])
  assert.deepEqual(changesOf(kept, places), {})
})

/** @type {string} */
let root
before(async () => { root = await mkdtemp(join(tmpdir(), 'shelfworn-places-')) })
after(() => rm(root, { recursive: true, force: true }))

/** A comic with one page, that nothing says is a book. @param {string} path */
async function comic(path) {
  const page = await sharp({ create: { width: 40, height: 60, channels: 3, background: '#e8e0cc' } }).jpeg().toBuffer()
  await mkdir(join(path, '..'), { recursive: true })
  await writeFile(path, zipOf([['1.jpg', page], ['2.jpg', page]]))
}
/** @param {string} data */
const opened = async (data) => {
  const [library, comics] = [await openLibrary({ data, find: async () => [] }), await openComics({ data })]
  const kept = () => ({ music: library.status().folders.map((f) => f.path), comics: comics.status().folders.map((f) => f.path), only: comics.status().only })
  /** As the screen does it. @param {import('../src/places.js').Place[]} places */
  const ask = async (places) => {
    const { music, comics: volumes } = changesOf(kept(), places)
    if (music) await library.setFolders(music)
    if (volumes) await comics.setFolders(volumes.folders, false, volumes.only)
    await comics.settled()
  }
  return { library, comics, kept, ask }
}

test('what 0.5.2 kept is the same after opening it, and after one folder more', async () => {
  const data = join(root, 'old'), [music, volumes, more] = ['music', 'volumes', 'more'].map((name) => join(root, name))
  await Promise.all([mkdir(data, { recursive: true }), mkdir(music, { recursive: true }), comic(join(volumes, 'Lamp', 'Lamp 1.cbz')), comic(join(more, 'Bolt', 'Bolt 1.cbz'))])
  // As 0.5.2 writes them.
  const was = { library: JSON.stringify({ folders: [music], online: false, lookupConsent: 'answered' }), comics: JSON.stringify({ folders: [volumes], kinds: { '0123456789abcdef': 'book' } }) }
  await Promise.all([writeFile(join(data, 'settings.json'), was.library), writeFile(join(data, 'comics.json'), was.comics)])
  const it = await opened(data)
  await it.comics.refresh()
  await it.ask(placesOf(it.kept()))
  assert.equal(await readFile(join(data, 'settings.json'), 'utf8'), was.library)
  assert.equal(await readFile(join(data, 'comics.json'), 'utf8'), was.comics)

  await it.ask(withPlace(placesOf(it.kept()), more))
  const again = await opened(data)
  assert.deepEqual(placesOf(again.kept()), [
    { path: music, music: true, comics: false, books: false }, { path: more, music: true, comics: true, books: true }, { path: volumes, music: false, comics: true, books: true }
  ])
  assert.deepEqual(JSON.parse(await readFile(join(data, 'comics.json'), 'utf8')), { folders: [volumes, more], kinds: { '0123456789abcdef': 'book' } })
})

test('what is in a folder given to the books is a book, the nearest folder says it, and the person has the last word', async () => {
  const data = join(root, 'given'), shelf = join(root, 'shelf'), novels = join(shelf, 'Novels')
  await Promise.all([comic(join(shelf, 'Lamp', 'Lamp 1.cbz')), comic(join(novels, 'Bolt', 'Bolt 1.cbz'))])
  const it = await opened(data)
  const kinds = (/** @type {typeof it} */ of) => Object.fromEntries(of.comics.volumes.map((v) => [v.series, v.kind]))
  await it.ask(withPlace(withPlace([], shelf, { comics: true }), novels, { books: true }))
  assert.deepEqual(kinds(it), { Bolt: 'book', Lamp: 'comic' })
  const [folder] = it.comics.status().folders
  assert.deepEqual([folder.path, folder.volumes, folder.books], [shelf, 2, 1])

  const again = await opened(data)
  await again.comics.refresh()
  assert.deepEqual(kinds(again), { Bolt: 'book', Lamp: 'comic' })
  assert.deepEqual(changesOf(again.kept(), placesOf(again.kept())), {})
  await again.comics.setKind(again.comics.volumes.find((v) => v.series === 'Bolt')?.id ?? '', 'comic')
  assert.deepEqual(kinds(again), { Bolt: 'comic', Lamp: 'comic' })

  // A page that knows nothing of it, as that of 0.5.2, leaves it as it was.
  await again.comics.setFolders([shelf])
  assert.deepEqual(again.comics.status().only, { [shelf]: 'comic' })
})

/** A song of an album of its own. @param {string} path @param {string} album */
async function song(path, album) {
  await mkdir(join(path, '..'), { recursive: true })
  await writeFile(path, flacFile({ artist: 'Made up', album, title: 'One', number: 1 }))
}
/** @param {Awaited<ReturnType<typeof opened>>} it */
const read = async ({ library, comics }) => {
  while (library.status().phase !== 'ready') await new Promise((resolve) => setTimeout(resolve, 5))
  await comics.settled()
}

test('each folder says how much it has of everything, and an empty one that it has nothing', async () => {
  const [mixed, more, empty] = ['mixed', 'discs', 'empty'].map((name) => join(root, 'much', name))
  await Promise.all([
    song(join(mixed, 'Rain', '1.flac'), 'Rain'), song(join(mixed, 'Snow', '1.flac'), 'Snow'), comic(join(mixed, 'Lamp', 'Lamp 1.cbz')),
    song(join(more, 'Hail', '1.flac'), 'Hail'), mkdir(empty, { recursive: true })
  ])
  const it = await opened(join(root, 'much-data'))
  await it.ask([mixed, more, empty].reduce((all, path) => withPlace(all, path), placesOf(it.kept())))
  await read(it)
  assert.deepEqual(it.library.status().folders.map((f) => [f.path, f.discs, f.trouble]), [[mixed, 2, null], [more, 1, null], [empty, 0, 'empty']])
  assert.deepEqual(it.comics.status().folders.map((f) => [f.path, f.volumes ?? 0]), [[mixed, 1], [more, 0], [empty, 0]])

  // One more folder does not take away what is said of the others while it is read.
  const last = join(root, 'much', 'last')
  await comic(join(last, 'Bolt', 'Bolt 1.cbz'))
  const asked = it.comics.setFolders([mixed, last])
  await asked
  assert.equal(it.comics.status().folders[0].volumes, 1)
  await read(it)
})

test('while it is read, each folder says how far it is', async () => {
  const folder = join(root, 'far', 'many')
  await Promise.all(Array.from({ length: 60 }, (_, i) => song(join(folder, String(i), '1.flac'), `Album ${i}`)))
  const it = await opened(join(root, 'far-data'))
  await it.library.setFolders([folder])
  const said = new Set()
  while (it.library.status().phase !== 'ready') {
    const [{ reading }] = it.library.status().folders
    if (reading) said.add(`${reading.read <= reading.total} ${reading.total}`)
    await new Promise((resolve) => setImmediate(resolve))
  }
  assert.deepEqual([...said], ['true 60'])
  assert.equal(it.library.status().folders[0].reading, undefined)
})

test('asked twice to read them again, it reads them once', async () => {
  const folder = join(root, 'twice')
  await Promise.all([song(join(folder, 'Rain', '1.flac'), 'Rain'), comic(join(folder, 'Lamp', 'Lamp 1.cbz'))])
  const [data, scans] = [join(root, 'twice-data'), { library: 0, comics: 0 }]
  const counted = (/** @type {'library' | 'comics'} */ of) => /** @type {typeof scanFolder} */ ((path, how) => (scans[of]++, scanFolder(path, how)))
  const [library, comics] = [await openLibrary({ data, find: async () => [], scan: counted('library') }), await openComics({ data, scan: counted('comics') })]
  await library.setFolders([folder])
  await comics.setFolders([folder])
  const done = async () => { while (library.status().phase !== 'ready') await new Promise((resolve) => setTimeout(resolve, 5)); await comics.settled() }
  await done()
  Object.assign(scans, { library: 0, comics: 0 })
  for (let n = 0; n < 2; n++) { library.again(); comics.again() }
  await done()
  assert.deepEqual(scans, { library: 1, comics: 1 })
  library.again()
  await done()
  assert.equal(scans.library, 2, 'and once more when that one is over')
})

test('going back to 0.5.2 and forth again, what each folder was for is not lost', async () => {
  const data = join(root, 'back'), [novels, other] = ['back-novels', 'back-other'].map((name) => join(root, name))
  await Promise.all([comic(join(novels, 'Bolt', 'Bolt 1.cbz')), comic(join(other, 'Lamp', 'Lamp 1.cbz'))])
  const it = await opened(data)
  await it.ask(withPlace([], novels, { books: true }))
  // 0.5.2 writes this file whole, and only with what it knows of.
  const kept = JSON.parse(await readFile(join(data, 'comics.json'), 'utf8'))
  assert.deepEqual(kept, { folders: [novels] })
  await writeFile(join(data, 'comics.json'), JSON.stringify({ folders: [...kept.folders, other], kinds: { '0123456789abcdef': 'book' } }))
  const again = await opened(data)
  assert.deepEqual(placesOf(again.kept()).map((p) => [p.path, p.music, p.comics, p.books]), [[novels, false, false, true], [other, false, true, true]])
})
