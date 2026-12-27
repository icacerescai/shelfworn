import assert from 'node:assert/strict'
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { openLibrary } from '../server/library/library.mjs'
import { readPicture, readTags } from '../server/library/tags.mjs'
import { flacFile, JPEG } from '../tools/made.mjs'

const cover = Buffer.concat([JPEG, Buffer.from('cover')])
const disc = Buffer.concat([JPEG, Buffer.from('disc')])
const another = Buffer.concat([JPEG, Buffer.from('another')])
const imageOf = (/** @type {number} */ type) => (type === 6 ? disc : type === 3 || type === 0 ? cover : another)
const be = (/** @type {number} */ n) => { const b = Buffer.alloc(4); b.writeUInt32BE(n); return b }
const le = (/** @type {number} */ n) => { const b = Buffer.alloc(4); b.writeUInt32LE(n); return b }
const pic = (/** @type {number} */ type, /** @type {Buffer} */ image) => Buffer.concat([be(type), be(10), Buffer.from('image/jpeg'), be(0), Buffer.alloc(16), be(image.length), image])
const block = (/** @type {Buffer} */ b) => Buffer.concat([Buffer.from([6, b.length >> 16, (b.length >> 8) & 255, b.length & 255]), b])
const flac = (/** @type {number[]} */ types) => { const base = flacFile({ artist: 'A', album: 'B', title: 'C' }); return Buffer.concat([base.subarray(0, 42), ...types.map((n) => block(pic(n, imageOf(n)))), base.subarray(42)]) }
const id3 = (/** @type {number[]} */ types) => {
  const frames = types.map((n) => { const body = Buffer.concat([Buffer.from('00696d6167652f6a70656700', 'hex'), Buffer.from([n, 0]), imageOf(n)]); return Buffer.concat([Buffer.from('APIC'), be(body.length), Buffer.alloc(2), body]) })
  const body = Buffer.concat(frames)
  return Buffer.concat([Buffer.from('ID3\x03\0\0', 'latin1'), Buffer.from([21, 14, 7, 0].map((s) => (body.length >> s) & 127)), body, Buffer.alloc(64)])
}
const ogg = (/** @type {number[]} */ types) => {
  const first = Buffer.concat([Buffer.from('\x01vorbis', 'latin1'), be(0), Buffer.from([2]), le(44100), Buffer.alloc(14)])
  const lines = types.map((n) => Buffer.from(`METADATA_BLOCK_PICTURE=${pic(n, imageOf(n)).toString('base64')}`))
  const second = Buffer.concat([Buffer.from('\x03vorbis', 'latin1'), le(0), le(lines.length), ...lines.flatMap((b) => [le(b.length), b])])
  const page = (/** @type {Buffer} */ b) => { const sizes = Array(Math.floor(b.length / 255)).fill(255).concat(b.length % 255); const h = Buffer.alloc(27); h.write('OggS'); h[26] = sizes.length; return Buffer.concat([h, Buffer.from(sizes), b]) }
  return Buffer.concat([page(first), page(second)])
}
/** @param {string} name @param {...Buffer} parts */
const box = (name, ...parts) => { const b = Buffer.concat(parts); return Buffer.concat([be(b.length + 8), Buffer.from(name, 'latin1'), b]) }
const mp4 = () => Buffer.concat([box('ftyp', Buffer.from('M4A ')), box('moov', box('udta', box('meta', be(0), box('ilst', box('covr', box('data', be(13), be(0), cover))))))])

test('FLAC, ID3 and Ogg keep front and disc pictures separate, one of any other kind is a cover when there is no front, and MP4 is a cover', async () => {
  const root = await mkdtemp(join(tmpdir(), 'shelfworn-embedded-'))
  try {
    for (const [ext, make] of /** @type {[string, (types: number[]) => Buffer][]} */ ([['flac', flac], ['mp3', id3], ['ogg', ogg]])) {
      for (const types of [[6, 3], [6], [0, 6], [4, 6], [6, 4], [4, 3], [4, 0, 6], [1], [2], [4], [5], [8], [18]]) {
        const path = join(root, `song.${ext}`); await writeFile(path, make(types))
        const tags = await readTags(path)
        assert.deepEqual(tags.picture ? await readPicture(path, tags.picture) : null, types.includes(3) || types.includes(0) ? cover : types.some((n) => n !== 6) ? another : null, `${ext} cover ${types}`)
        assert.deepEqual(tags.discPicture ? await readPicture(path, tags.discPicture) : null, types.includes(6) ? disc : null, `${ext} disc ${types}`)
      }
    }
    const path = join(root, 'song.m4a'); await writeFile(path, mp4())
    const tags = await readTags(path)
    assert.deepEqual(tags.picture && await readPicture(path, tags.picture), cover)
    assert.equal(tags.discPicture, undefined)
  } finally { await rm(root, { recursive: true, force: true }) }
})

test('an old index upgrades embedded art on demand without rescanning the collection', async () => {
  const root = await mkdtemp(join(tmpdir(), 'shelfworn-old-art-'))
  try {
    const music = join(root, 'music'); const data = join(root, 'data')
    await mkdir(join(music, 'A', 'B'), { recursive: true })
    await writeFile(join(music, 'A', 'B', '1.flac'), flac([6]))
    const first = await openLibrary({ data }); await first.setFolders([music])
    while (first.status().phase !== 'ready') await new Promise((r) => setTimeout(r, 10))
    const saved = JSON.parse(await readFile(join(data, 'library.json'), 'utf8'))
    const file = saved.files.find((/** @type {any} */ f) => f.kind === 'audio')
    file.tags.picture = file.tags.discPicture; delete file.tags.discPicture; delete file.artRead
    await writeFile(join(data, 'library.json'), JSON.stringify(saved))
    let scans = 0
    const again = await openLibrary({ data, scan: async () => { scans++; throw new Error('no scan expected') } })
    const id = again.albums[0].id
    assert.equal(await again.cover(id), null)
    assert.deepEqual((await again.discArt(id))?.bytes, disc)
    assert.equal(again.albums[0].hasDiscArt, true)
    assert.equal(scans, 0)
  } finally { await rm(root, { recursive: true, force: true }) }
})

test('embedded art is available offline for each disc while the front stays on the case', async () => {
  const root = await mkdtemp(join(tmpdir(), 'shelfworn-embedded-double-'))
  try {
    const album = join(root, 'music', 'A', 'B')
    for (const n of [1, 2]) {
      await mkdir(join(album, `CD${n}`), { recursive: true })
      await writeFile(join(album, `CD${n}`, '1.flac'), flac([3, 6]))
    }
    const library = await openLibrary({ data: join(root, 'data') })
    await library.setFolders([join(root, 'music')])
    while (library.status().phase !== 'ready') await new Promise((r) => setTimeout(r, 10))
    const entry = library.albums[0]
    assert.equal(entry.discs, 2)
    assert.deepEqual((await library.cover(entry.id))?.bytes, cover)
    assert.deepEqual((await library.discArt(entry.id, 1))?.bytes, disc)
    assert.deepEqual((await library.discArt(entry.id, 2))?.bytes, disc)
  } finally { await rm(root, { recursive: true, force: true }) }
})
