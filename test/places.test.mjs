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
