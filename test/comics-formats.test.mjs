// Common reading-format contract: registry dispatch, CBZ and folder parity, and protected-file classification.
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { after, before, test } from 'node:test'
import { deflateRawSync, crc32 } from 'node:zlib'
import sharp from 'sharp'
import { ComicError, isProtectedError } from '../server/library/comics/common.mjs'
import { detectFormat, isKnownOtherPath, isSupportedPath, openSource, registeredFormats } from '../server/library/comics/formats.mjs'
import { openComics } from '../server/library/comics/shelf.mjs'
import { openBook, openVolume } from '../server/library/comics/volume.mjs'
import { zipOf } from '../tools/reader/zip.mjs'

/** @type {string} */
let root
/** @type {Buffer} */
let jpg
before(async () => {
  root = await mkdtemp(join(tmpdir(), 'shelfworn-formats-'))
  jpg = await sharp({ create: { width: 40, height: 60, channels: 3, background: '#dfd7c5' } }).jpeg().toBuffer()
})
after(() => rm(root, { recursive: true, force: true }))

/** @param {string} rel @param {Buffer | string} bytes */
async function put(rel, bytes) {
  const path = join(root, rel)
  await mkdir(dirname(path), { recursive: true })
  await writeFile(path, bytes)
  return path
}

/** Builds a minimal encrypted ZIP entry to verify protected-file reporting. */
function encryptedZip() {
  const name = Buffer.from('1.jpg'), packed = deflateRawSync(jpg)
  const h = Buffer.alloc(30), c = Buffer.alloc(46), e = Buffer.alloc(22)
  h.writeUInt32LE(0x04034b50); h.writeUInt16LE(1, 6); h.writeUInt16LE(8, 8); h.writeUInt16LE(name.length, 26)
  c.writeUInt32LE(0x02014b50); c.writeUInt16LE(1, 8); c.writeUInt16LE(8, 10); c.writeUInt32LE(crc32(jpg), 16)
  c.writeUInt32LE(packed.length, 20); c.writeUInt32LE(jpg.length, 24); c.writeUInt16LE(name.length, 28)
  const dir = Buffer.concat([c, name])
  e.writeUInt32LE(0x06054b50); e.writeUInt16LE(1, 8); e.writeUInt16LE(1, 10); e.writeUInt32LE(dir.length, 12); e.writeUInt32LE(30 + name.length + packed.length, 16)
  return Buffer.concat([h, name, packed, dir, e])
}

test('common format registry routes CBZ and folders identically through openBook and openVolume', async () => {
  assert.ok(registeredFormats().some((f) => f.id === 'cbz'))
  assert.ok(registeredFormats().some((f) => f.id === 'folder'))
  assert.equal(isSupportedPath('/a/x.cbz'), true)
  assert.equal(isSupportedPath('/a/x.zip'), true)
  assert.equal(isKnownOtherPath('/a/x.cba'), true)

  const cbz = await put('Series v01.cbz', zipOf([['1.jpg', jpg], ['2.jpg', jpg]]))
  assert.equal((await detectFormat(cbz)).handler?.id, 'cbz')
  const src = await openSource(cbz)
  assert.deepEqual([src.format, src.mode, src.pages], ['cbz', 'pages', 2])

  const a = await openBook(cbz, 'v1')
  const b = await openVolume(cbz, 'v1')
  assert.deepEqual(a.volume, b.volume)
  assert.equal(a.format, 'cbz')
  assert.equal(a.mode, 'pages')
  assert.deepEqual((await a.cover())?.bytes, jpg)
  assert.deepEqual((await a.page(1)).bytes, jpg)

  await put('Dir Series/Vol 2/01.jpg', jpg)
  const dir = join(root, 'Dir Series/Vol 2')
  assert.equal((await detectFormat(dir)).handler?.id, 'folder')
  const d = await openBook(dir, 'v2')
  assert.deepEqual([d.format, d.volume.series, d.volume.number, d.volume.pages], ['folder', 'Dir Series', 2, 1])
})

test('encrypted archives are classified as protected and never decrypted', async () => {
  assert.equal(isProtectedError(new ComicError('encrypted')), true)
  assert.equal(isProtectedError(new ComicError('drm')), true)
  assert.equal(isProtectedError(new ComicError('broken')), false)

  const folder = join(root, 'locked')
  await put('locked/Secret v1.cbz', encryptedZip())
  await put('locked/Good v1.cbz', zipOf([['1.jpg', jpg]]))
  const comics = await openComics({ data: join(root, 'data-locked') })
  await comics.setFolders([folder])
  await comics.settled()
  assert.equal(comics.volumes.length, 1)
  assert.equal(comics.status().folders[0].protected, 1)
  assert.equal(comics.status().folders[0].broken, 0)
})
