import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { promisify } from 'node:util'
import { openLibrary } from '../server/library/library.mjs'
import { buildModel } from '../server/library/model.mjs'
import { createOnline } from '../server/library/online.mjs'
import { readTags } from '../server/library/tags.mjs'
import { flacFile, JPEG } from '../tools/made.mjs'

const release = '01234567-89ab-cdef-0123-456789abcdef'
const pause = () => new Promise((resolve) => setTimeout(resolve, 5))

test('nested selections, tagged discs, symbols, lyrics, and cached medium art', async () => {
  const root = await mkdtemp(join(tmpdir(), 'shelfworn-collection-'))
  try {
    const music = join(root, 'music')
    const album = join(music, 'FLAC', '東京 & Café', 'Album')
    await mkdir(album, { recursive: true })
    for (const [disc, track, title] of /** @type {[number, number, string][]} */ ([[2, 1, '二'], [1, 2, 'B & C'], [1, 1, 'A #1']])) {
      await writeFile(join(album, `${disc}-${track}.flac`), flacFile({ artist: '東京 & Café', album: '¿Qué?', title, number: track, more: { DISCNUMBER: `${disc}/2`, MUSICBRAINZ_ALBUMID: release, LYRICS: disc === 1 ? '[00:01.00]hello' : 'untimed' } }))
    }
    await writeFile(join(album, '1-1.lrc'), 'sidecar wins')
    const library = await openLibrary({ data: join(root, 'data') })
    await library.setFolders([join(music, 'FLAC'), music])
    while (library.status().phase !== 'ready') await pause()
    assert.equal(library.status().folders.length, 1)
    assert.equal(library.albums.length, 1)
    const id = library.albums[0].id
    const tracks = library.tracks(id)
    assert.deepEqual(tracks.map((t) => [t.disc, t.number, t.title]), [[1, 1, 'A #1'], [1, 2, 'B & C'], [2, 1, '二']])
    assert.deepEqual(await library.lyrics(tracks[0].id), { lines: ['sidecar wins'], times: null })
    assert.deepEqual(await library.lyrics(tracks[1].id), { lines: ['hello'], times: [1] })
    assert.deepEqual(await library.lyrics(tracks[2].id), { lines: ['untimed'], times: null })
    let asked = ''
    const stop = library.complete({ ask: async () => ({}), picture: async () => null, medium: async (id) => (asked = id, JPEG) }, { wait: pause })
    for (let i = 0; i < 300 && (!(await library.discArt(id)) || library.status().asking); i++) await pause()
    await pause()
    stop()
    assert.equal(asked, release)
    assert.deepEqual((await library.discArt(id))?.bytes, JPEG)
    const again = await openLibrary({ data: join(root, 'data') })
    assert.deepEqual((await again.discArt(id))?.bytes, JPEG)
    await again.setOnline(false)
    assert.equal(await again.discArt(id), null)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('a scan of 2000 generated albums keeps them all', async () => {
  const { stdout } = await promisify(execFile)(process.execPath, ['tools/bench-library.mjs'])
  assert.match(stdout, /2000 albums: \d+ ms/)
})

test('a large boxed set remains one album', () => {
  const root = 'D:\\Music'
  const files = Array.from({ length: 120 }, (_, i) => ({ path: `${root}\\Artist\\Box\\${i}.flac`, root, size: 100, mtime: 0, kind: /** @type {const} */ ('audio'), tags: { artist: 'Artist', album: 'Box', title: `Song ${i}`, disc: i < 60 ? 1 : 2, number: i % 60 + 1 } }))
  const albums = buildModel(files)
  assert.equal(albums.length, 1)
  assert.equal(albums[0].tracks.length, 120)
  assert.deepEqual([albums[0].tracks[0].disc, albums[0].tracks[119].disc], [1, 2])
})

test('MusicBrainz release identifiers in ID3 and MP4 tags', async () => {
  const root = await mkdtemp(join(tmpdir(), 'shelfworn-ids-'))
  try {
    const be = (/** @type {number} */ n) => { const b = Buffer.alloc(4); b.writeUInt32BE(n); return b }
    /** @param {string} kind @param {...Buffer} parts */
    const box = (kind, ...parts) => Buffer.concat([be(8 + parts.reduce((n, p) => n + p.length, 0)), Buffer.from(kind, 'latin1'), ...parts])
    const text = Buffer.from('\x03MusicBrainz Album Id\0' + release)
    const frame = Buffer.concat([Buffer.from('TXXX'), be(text.length), Buffer.alloc(2), text])
    const size = frame.length
    const mp3 = Buffer.concat([Buffer.from('ID3\x03\0\0'), Buffer.from([size >> 21 & 127, size >> 14 & 127, size >> 7 & 127, size & 127]), frame, Buffer.alloc(32)])
    const mp4 = Buffer.concat([box('ftyp', Buffer.from('M4A ')), box('moov', box('udta', box('meta', be(0), box('ilst', box('----', box('mean', be(0), Buffer.from('com.apple.iTunes')), box('name', be(0), Buffer.from('MusicBrainz Album Id')), box('data', be(1), be(0), Buffer.from(release)))))))])
    for (const [name, bytes] of /** @type {[string, Buffer][]} */ ([['one.mp3', mp3], ['two.m4a', mp4]])) {
      const path = join(root, name)
      await writeFile(path, bytes)
      assert.equal((await readTags(path)).releaseId, release, name)
    }
  } finally { await rm(root, { recursive: true, force: true }) }
})

test('only Medium artwork from the archive is accepted', async () => {
  /** @type {string[]} */
  const requests = []
  const online = createOnline({ wait: async () => {}, get: async (url, options) => {
    assert.ok(options?.headers)
    requests.push(String(url))
    if (String(url).endsWith(release)) return Response.json({ images: [{ types: ['Front'], image: 'https://archive.org/front' }, { types: ['Medium'], image: 'http://archive.org/medium' }] })
    return new Response(JPEG)
  } })
  assert.deepEqual(await online.medium(release), JPEG)
  assert.equal(requests.length, 2)
  assert.equal(requests[1], 'https://archive.org/medium')
  assert.equal(await online.medium('bad/id'), null)
  const noArt = createOnline({ wait: async () => {}, get: async () => Response.json({ images: [{ types: ['Front'], image: 'https://archive.org/front' }] }) })
  assert.equal(await noArt.medium(release), null)
})
