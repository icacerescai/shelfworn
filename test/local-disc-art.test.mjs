import assert from 'node:assert/strict'
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { buildModel } from '../server/library/model.mjs'
import { openLibrary } from '../server/library/library.mjs'
import { findDiscArt } from '../server/library/identify.mjs'
import { flacFile, JPEG } from '../tools/made.mjs'

test('a tagged release remains a fallback when release metadata is unavailable', async () => {
  const [album] = buildModel([{ path: 'C:\\Music\\Album\\1.flac', root: 'C:\\Music', size: 1, mtime: 1, kind: 'audio' }])
  let fetched = false
  const result = await findDiscArt(album, { tagged: '01234567-89ab-cdef-0123-456789abcdef' }, async () => ({}), async () => { fetched = true; return [JPEG] })
  assert.equal(fetched, true)
  assert.deepEqual(result.media, [JPEG])
})

test('local disc names are separate from covers and mapped to their own disc', () => {
  const root = 'C:\\Music'
  /** @param {string} path @param {'audio' | 'image'} kind @param {Partial<import('../server/library/tags.mjs').Tags>} [tags] @returns {import('../server/library/model.mjs').FileRecord} */
  const file = (path, kind, tags) => ({ path: `${root}\\Artist\\Album\\${path}`, root, size: 1, mtime: 1, kind, ...(tags ? { tags } : {}) })
  const tracks = [file('CD1\\1.flac', 'audio', { disc: 1 }), file('CD2\\1.flac', 'audio', { disc: 2 })]
  const img = (/** @type {string} */ path) => file(path, 'image')
  let [album] = buildModel([...tracks, img('Scans\\disc1.jpg'), img('CD2\\Artwork\\cdart.png'), img('front.jpg')])
  assert.match(album.cover?.file.path ?? '', /front.jpg$/)
  assert.match(album.discPictures?.[0]?.file.path ?? '', /disc1.jpg$/)
  assert.match(album.discPictures?.[1]?.file.path ?? '', /cdart.png$/)
  ;[album] = buildModel([...tracks, img('disc.jpg')])
  assert.equal(album.cover, null)
  assert.deepEqual(album.discPictures, [null, null])
  ;[album] = buildModel([tracks[0], img('label.jpg')])
  assert.equal(album.cover, null)
  assert.match(album.discPictures?.[0]?.file.path ?? '', /label.jpg$/)
})

test('own disc art works offline and takes precedence for each disc', async () => {
  const root = await mkdtemp(join(tmpdir(), 'shelfworn-own-art-'))
  try {
    const album = join(root, 'music', 'Artist', 'Album')
    for (const n of [1, 2]) {
      await mkdir(join(album, `CD${n}`), { recursive: true })
      await writeFile(join(album, `CD${n}`, '1.flac'), flacFile({ artist: 'Artist', album: 'Album', title: `Track ${n}`, number: 1, more: { DISCNUMBER: String(n) } }))
    }
    const cover = Buffer.concat([JPEG, Buffer.from('cover')])
    const first = Buffer.concat([JPEG, Buffer.from('first')])
    const second = Buffer.concat([JPEG, Buffer.from('second')])
    await writeFile(join(album, 'cover.jpg'), cover)
    await writeFile(join(album, 'CD1', 'disc.jpg'), first)
    await writeFile(join(album, 'CD2', 'disc.jpg'), second)
    const library = await openLibrary({ data: join(root, 'data') })
    await library.setFolders([join(root, 'music')])
    while (library.status().phase !== 'ready') await new Promise((r) => setTimeout(r, 20))
    const [entry] = library.albums
    assert.equal(entry.hasDiscArt, true)
    assert.deepEqual((await library.cover(entry.id))?.bytes, cover)
    assert.deepEqual((await library.discArt(entry.id, 1))?.bytes, first)
    assert.deepEqual((await library.discArt(entry.id, 2))?.bytes, second)
    await library.setOnline(true)
    assert.deepEqual((await library.discArt(entry.id, 2))?.bytes, second)
    const online = Buffer.concat([JPEG, Buffer.from('online')])
    await mkdir(join(root, 'data', 'media'), { recursive: true })
    await writeFile(join(root, 'data', 'media', entry.id), online)
    await writeFile(join(root, 'data', 'media', `${entry.id}.2`), online)
    await writeFile(join(root, 'data', 'found.json'), JSON.stringify({ discs: { [entry.id]: { asked: Date.now(), about: '', found: null, cover: false, medium: true, mediumChecked: true, mediumVersion: 4 } } }))
    const reopened = await openLibrary({ data: join(root, 'data') })
    assert.deepEqual((await reopened.discArt(entry.id, 1))?.bytes, first, 'local disc 1 wins over saved online art')
    assert.deepEqual((await reopened.discArt(entry.id, 2))?.bytes, second, 'local disc 2 wins over saved online art')
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
