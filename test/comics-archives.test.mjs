// CBT, CB7, CBR (RAR4 & RAR5, normal & solid), and image folders: good, damaged, hostile, encrypted, and Android bundle.
import assert from 'node:assert/strict'
import { createHash, randomBytes } from 'node:crypto'
import { closeSync, openSync, readSync } from 'node:fs'
import { copyFile, mkdir, mkdtemp, open, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { after, before, test } from 'node:test'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { crc32, gzipSync } from 'node:zlib'
import sharp from 'sharp'
import { bundleLibrary } from '../android/web/build.mjs'
import { openComics } from '../server/library/comics/shelf.mjs'
import { clearUnpackCache, readUnpacked } from '../server/library/comics/unpack-cache.mjs'
import { openBook } from '../server/library/comics/volume.mjs'
import { archiveVersion } from '../server/library/comics/wasm-archive.mjs'
import { zipOf } from '../tools/reader/zip.mjs'

const HERE = fileURLToPath(new URL('.', import.meta.url))
const FIXTURES = join(HERE, 'fixtures', 'archives')
const WASM_FILE = join(HERE, '../server/library/comics/vendor/shelfworn-archive.wasm')

/** @type {string} */
let root
/** @type {Buffer} */
let jpg1
/** @type {Buffer} */
let jpg2
/** @type {Buffer} */
let png1
before(async () => {
  root = await mkdtemp(join(tmpdir(), 'shelfworn-archives-'))
  jpg1 = await sharp({ create: { width: 40, height: 60, channels: 3, background: '#e0c8a8' } }).jpeg().toBuffer()
  jpg2 = await sharp({ create: { width: 40, height: 60, channels: 3, background: '#a8c8e0' } }).jpeg().toBuffer()
  png1 = await sharp({ create: { width: 40, height: 60, channels: 3, background: '#b8d8b0' } }).png().toBuffer()
})
after(() => rm(root, { recursive: true, force: true }))

/** @param {string} rel @param {Buffer | string} bytes */
async function put(rel, bytes) {
  const p = join(root, rel)
  await mkdir(dirname(p), { recursive: true })
  await writeFile(p, bytes)
  return p
}

const sha256 = async (/** @type {string} */ p) => createHash('sha256').update(await readFile(p)).digest('hex')

/** Builds a POSIX USTAR tar buffer from `[name, data]` entries. @param {[string, Buffer | string][]} items @param {{ corruptChecksum?: boolean }} [opts] */
function makeTar(items, { corruptChecksum = false } = {}) {
  /** @type {Buffer[]} */
  const parts = []
  for (const [name, raw] of items) {
    const data = Buffer.from(raw)
    const hdr = Buffer.alloc(512)
    const nameBytes = Buffer.from(name, 'utf8')
    if (nameBytes.length > 100) {
      // GNU LongName ('L') block
      const lHdr = Buffer.alloc(512)
      lHdr.write('././@LongLink', 0, 'latin1')
      lHdr.write('0000644\0', 100, 'latin1')
      lHdr.write(`${(nameBytes.length + 1).toString(8).padStart(11, '0')}\0`, 124, 'latin1')
      lHdr.write('L', 156, 'latin1')
      lHdr.write('ustar\0', 257, 'latin1')
      lHdr.write('00', 263, 'latin1')
      lHdr.fill(0x20, 148, 156)
      let lSum = 0
      for (let i = 0; i < 512; i++) lSum += lHdr[i]
      lHdr.write(`${lSum.toString(8).padStart(6, '0')}\0 `, 148, 'latin1')
      const lPad = Math.ceil((nameBytes.length + 1) / 512) * 512
      const lData = Buffer.alloc(lPad)
      nameBytes.copy(lData)
      parts.push(lHdr, lData)
      nameBytes.subarray(0, 100).copy(hdr, 0)
    } else {
      nameBytes.copy(hdr, 0)
    }
    hdr.write('0000644\0', 100, 'latin1')
    hdr.write(`${data.length.toString(8).padStart(11, '0')}\0`, 124, 'latin1')
    hdr.write('0', 156, 'latin1')
    hdr.write('ustar\0', 257, 'latin1')
    hdr.write('00', 263, 'latin1')
    hdr.fill(0x20, 148, 156)
    let sum = 0
    for (let i = 0; i < 512; i++) sum += hdr[i]
    if (corruptChecksum) sum ^= 0x55
    hdr.write(`${sum.toString(8).padStart(6, '0')}\0 `, 148, 'latin1')
    parts.push(hdr)
    if (data.length) {
      const padded = Buffer.alloc(Math.ceil(data.length / 512) * 512)
      data.copy(padded)
      parts.push(padded)
    }
  }
  parts.push(Buffer.alloc(1024))
  return Buffer.concat(parts)
}

/** Builds a valid RAR4 (store) archive in pure JS, with optional flags to test encrypted/hostile cases. @param {[string, Buffer | string][]} items @param {{ archiveFlags?: number, fileFlags?: number, fakeUnpacked?: number }} [opts] */
function makeRar4(items, { archiveFlags = 0, fileFlags = 0, fakeUnpacked } = {}) {
  /** @param {number} type @param {number} flags @param {Buffer} body @param {number | null} [addSize] */
  const block = (type, flags, body, addSize = null) => {
    const extra = addSize !== null ? Buffer.alloc(4) : Buffer.alloc(0)
    if (addSize !== null) extra.writeUInt32LE(addSize, 0)
    const size = 7 + extra.length + body.length
    const core = Buffer.alloc(5 + extra.length + body.length)
    core[0] = type
    core.writeUInt16LE(flags, 1)
    core.writeUInt16LE(size, 3)
    extra.copy(core, 5)
    body.copy(core, 5 + extra.length)
    const out = Buffer.alloc(2 + core.length)
    out.writeUInt16LE(crc32(core) & 0xffff, 0)
    core.copy(out, 2)
    return out
  }
  const parts = [Buffer.from([0x52, 0x61, 0x72, 0x21, 0x1a, 0x07, 0x00]), block(0x73, archiveFlags, Buffer.alloc(6))]
  for (const [name, raw] of items) {
    const data = Buffer.from(raw)
    const nameBuf = Buffer.from(name, 'utf8')
    const body = Buffer.alloc(21 + nameBuf.length)
    body.writeUInt32LE(fakeUnpacked ?? data.length, 0)
    body[4] = 2 // Unix
    body.writeUInt32LE(crc32(data) >>> 0, 5)
    body.writeUInt32LE(0, 9)
    body[13] = 29 // UNP_VER
    body[14] = 0x30 // Store
    body.writeUInt16LE(nameBuf.length, 15)
    body.writeUInt32LE(0, 17)
    nameBuf.copy(body, 21)
    parts.push(block(0x74, 0x8000 | fileFlags, body, data.length), data)
  }
  parts.push(block(0x7b, 0x4000, Buffer.alloc(0)))
  return Buffer.concat(parts)
}

test('CBT (TAR and gzipped TAR) opens pages, metadata, GNU long names, and rejects hostile files', async () => {
  const longName = `${'chapter-long-folder-name/'.repeat(5)}02.jpg`
  const cbt = await put('Tar Series v1.cbt', makeTar([
    ['10.png', png1],
    ['01.jpg', jpg1],
    [longName, jpg2],
    ['.hidden.jpg', jpg1],
    ['ComicInfo.xml', '<ComicInfo><Series>Tar Tale</Series><Number>2</Number><Manga>No</Manga></ComicInfo>']
  ]))
  const hashBefore = await sha256(cbt)
  const book = await openBook(cbt, 'tar1')
  assert.deepEqual([book.format, book.volume.series, book.volume.number, book.volume.rtl, book.volume.pages], ['cbt', 'Tar Tale', 2, false, 3])
  assert.deepEqual((await book.page(0)).bytes, jpg1)
  assert.deepEqual((await book.page(1)).bytes, png1)
  assert.deepEqual((await book.page(2)).bytes, jpg2)
  assert.equal(await sha256(cbt), hashBefore, 'original CBT is never modified')

  // Compressed CBT (.tar.gz renamed .cbt)
  const gz = await put('Compressed.cbt', gzipSync(makeTar([['01.jpg', jpg1], ['02.jpg', jpg2]])))
  const gzBook = await openBook(gz, 'tar2')
  assert.equal(gzBook.volume.pages, 2)
  assert.deepEqual((await gzBook.page(1)).bytes, jpg2)

  // Damaged & hostile CBTs
  const badCsum = await put('bad.cbt', makeTar([['01.jpg', jpg1]], { corruptChecksum: true }))
  await assert.rejects(openBook(badCsum, 'x'), { name: 'ComicError', code: 'invalid_tar' })
  const trav = await put('trav.cbt', makeTar([['../escape.jpg', jpg1]]))
  await assert.rejects(openBook(trav, 'x'), { name: 'ComicError', code: 'unsafe_path' })
  const trunc = await put('trunc.cbt', makeTar([['01.jpg', jpg1]]).subarray(0, 600))
  await assert.rejects(openBook(trunc, 'x'), { name: 'ComicError', code: 'truncated' })
})

test('CBR (RAR4, RAR5 non-solid, RAR5 solid) opens pages and metadata without modifying originals', async () => {
  // Pure-JS RAR4 store
  const rar4 = await put('RarFour v3.cbr', makeRar4([
    ['02.jpg', jpg2],
    ['01.jpg', jpg1],
    ['ComicInfo.xml', '<ComicInfo><Series>Old Rar</Series><Number>3</Number><Manga>YesAndRightToLeft</Manga></ComicInfo>']
  ]))
  const h4 = await sha256(rar4)
  const b4 = await openBook(rar4, 'r4')
  assert.deepEqual([b4.format, b4.volume.series, b4.volume.number, b4.volume.rtl, b4.volume.pages], ['cbr', 'Old Rar', 3, true, 2])
  assert.deepEqual((await b4.page(0)).bytes, jpg1)
  assert.deepEqual((await b4.page(1)).bytes, jpg2)
  assert.equal(await sha256(rar4), h4)

  // Real compressed RAR5 non-solid and solid fixtures
  for (const name of ['rar5-comp.cbr', 'rar5-solid.cbr']) {
    const file = join(FIXTURES, name)
    const beforeHash = await sha256(file)
    const b = await openBook(file, name)
    assert.deepEqual([b.format, b.volume.series, b.volume.number, b.volume.rtl, b.volume.pages], ['cbr', 'Fixture', 1, true, 3], name)
    for (let i = 0; i < 3; i++) {
      const p = await b.page(i)
      assert.deepEqual([p.type, p.width, p.height], ['image/jpeg', 48, 72], `${name} page ${i}`)
    }
    assert.equal(await sha256(file), beforeHash, `${name} untouched`)
  }
})

test('CBR rejects encrypted, split, path-traversal, bomb, and damaged files cleanly', async () => {
  const encHdr = await put('enc-hdr.cbr', makeRar4([['01.jpg', jpg1]], { archiveFlags: 0x0080 }))
  await assert.rejects(openBook(encHdr, 'x'), { name: 'ComicError', code: 'encrypted' })

  const encFile = await put('enc-file.cbr', makeRar4([['01.jpg', jpg1]], { fileFlags: 0x0004 }))
  await assert.rejects(openBook(encFile, 'x'), { name: 'ComicError', code: 'encrypted' })

  await assert.rejects(openBook(join(FIXTURES, 'rar5-enc.cbr'), 'x'), { name: 'ComicError', code: 'encrypted' })

  const split = await put('split.cbr', makeRar4([['01.jpg', jpg1]], { archiveFlags: 0x0001 }))
  await assert.rejects(openBook(split, 'x'), { name: 'ComicError', code: 'unsupported_archive' })

  const trav = await put('trav.cbr', makeRar4([['../../evil.jpg', jpg1]]))
  await assert.rejects(openBook(trav, 'x'), { name: 'ComicError', code: 'unsafe_path' })

  const bomb = await put('bomb.cbr', makeRar4([['01.jpg', jpg1]], { fakeUnpacked: 60 << 20 }))
  await assert.rejects(openBook(bomb, 'x'), { name: 'ComicError', code: 'zip_bomb' })

  const trunc = await put('trunc.cbr', makeRar4([['01.jpg', jpg1]]).subarray(0, 80))
  await assert.rejects(openBook(trunc, 'x'), { name: 'ComicError', code: 'truncated' })
})

test('CB7 (7-Zip) opens compressed pages and metadata, and rejects damaged files', async () => {
  const cb7 = join(FIXTURES, 'cb7-lzma.cb7')
  const h = await sha256(cb7)
  const b = await openBook(cb7, 'cb7')
  assert.deepEqual([b.format, b.volume.series, b.volume.number, b.volume.rtl, b.volume.pages], ['cb7', 'Fixture', 1, true, 3])
  const p0 = await b.page(0)
  assert.deepEqual([p0.type, p0.width, p0.height], ['image/jpeg', 48, 72])
  assert.equal(await sha256(cb7), h)

  // Corrupt 7z start-header CRC
  const raw = Buffer.from(await readFile(cb7))
  raw[8] ^= 0xff
  const badCrc = await put('bad-crc.cb7', raw)
  await assert.rejects(openBook(badCrc, 'x'), { name: 'ComicError', code: 'bad_crc' })

  const trunc = await put('trunc.cb7', (await readFile(cb7)).subarray(0, 40))
  await assert.rejects(openBook(trunc, 'x'), { name: 'ComicError', code: 'truncated' })
})

test('shelf scans CBZ, CBR, CB7, CBT, image folders, skips stray cover.jpg, and counts protected files', async () => {
  const lib = join(root, 'shelf-all')
  await put('shelf-all/SeriesA/Vol 1/01.jpg', jpg1)
  await put('shelf-all/SeriesA/Vol 1/02.jpg', jpg2)
  await put('shelf-all/SeriesA/cover.jpg', jpg1) // stray cover in parent folder: must NOT become a volume
  await put('shelf-all/Mixed/Book 1.cbz', zipOf([['01.jpg', jpg1]]))
  await put('shelf-all/Mixed/cover.jpg', jpg1) // stray cover beside CBZ: must NOT become a volume
  await put('shelf-all/Mixed/Book 2.cbt', makeTar([['01.jpg', jpg1], ['02.jpg', jpg2]]))
  await mkdir(join(lib, 'Mixed'), { recursive: true })
  await copyFile(join(FIXTURES, 'rar5-comp.cbr'), join(lib, 'Mixed/Book 3.cbr'))
  await copyFile(join(FIXTURES, 'cb7-lzma.cb7'), join(lib, 'Mixed/Book 4.cb7'))
  await copyFile(join(FIXTURES, 'rar5-enc.cbr'), join(lib, 'Mixed/Locked.cbr'))

  const comics = await openComics({ data: join(root, 'shelf-data') })
  await comics.setFolders([lib])
  await comics.settled()
  // Expected volumes: SeriesA/Vol 1 (folder), Book 1 (cbz), Book 2 (cbt), Fixture 1 (cbr), Fixture 1 (cb7)
  assert.equal(comics.volumes.length, 5)
  assert.equal(comics.status().folders[0].protected, 1)
  assert.equal(comics.status().folders[0].broken, 0)
  for (const v of comics.volumes) {
    const first = await comics.page(v.id, 0)
    assert.ok(first && first.bytes.length > 50, v.series)
  }
})

test('Android bundle opens CBT, RAR4, RAR5 and CB7 using streaming range reads', async () => {
  const outfile = join(root, 'phone-bundle.mjs')
  await bundleLibrary(join(HERE, 'fixtures/comics-library.js'), outfile)
  /** @type {typeof import('./fixtures/comics-library.js')} */
  const phone = await import(pathToFileURL(outfile).href)
  const wasmBytes = new Uint8Array(await readFile(WASM_FILE))
  phone.setWasmBinaryLoader(async () => wasmBytes)
  phone.setSyncFileReader((at, from, length) => {
    const fd = openSync(join(root, at), 'r')
    try {
      const buf = Buffer.allocUnsafe(length)
      const got = readSync(fd, buf, 0, length, from)
      return buf.subarray(0, got)
    } finally {
      closeSync(fd)
    }
  })
  /** @type {Map<string, Map<string, Buffer>>} */
  const opfsMock = new Map()
  phone.setCacheBackend({
    hasReady: async (key) => opfsMock.has(key),
    touchReady: async () => {},
    async readSlot(key, slot) {
      const data = opfsMock.get(key)?.get(slot)
      if (!data) throw new Error('missing slot')
      return data
    },
    async stage(key) {
      /** @type {Map<string, Buffer>} */
      const tmp = new Map()
      return {
        write: async (slot, bytes) => void tmp.set(slot, Buffer.from(bytes)),
        commit: async () => void opfsMock.set(key, tmp),
        abort: async () => void tmp.clear()
      }
    },
    trim: async () => {},
    clear: async () => void opfsMock.clear()
  })

  assert.match(await phone.archiveVersion(), /libarchive 3\.8\.12.*liblzma\/5\.8\.5/)

  const big = Buffer.alloc(600 * 1024, 0xaa)
  await put('p/large-rar4.cbr', makeRar4([['01.jpg', jpg1], ['02.bin', big], ['03.jpg', jpg2]]))
  await put('p/book.cbt', makeTar([['01.jpg', jpg1], ['02.jpg', jpg2]]))
  await copyFile(join(FIXTURES, 'rar5-comp.cbr'), join(root, 'p/rar5.cbr'))
  await copyFile(join(FIXTURES, 'rar5-solid.cbr'), join(root, 'p/rar5-solid.cbr'))
  await copyFile(join(FIXTURES, 'cb7-lzma.cb7'), join(root, 'p/cb7.cb7'))

  let asked = 0
  const says = async (/** @type {string} */ at) => {
    const s = await stat(join(root, at))
    return { dir: s.isDirectory(), size: s.isDirectory() ? 0 : s.size, mtime: Math.round(s.mtimeMs) }
  }
  phone.use({
    store: { get: async () => undefined, put: async () => {}, move: async () => {}, remove: async () => {} },
    music: {
      stat: says,
      list: async (at) => Promise.all((await readdir(join(root, at))).map(async (name) => ({ name, ...await says(`${at}/${name}`) }))),
      async read(at, from, length) {
        const file = await open(join(root, at))
        try {
          const { bytesRead, buffer } = await file.read(new Uint8Array(length), 0, length, from)
          asked += bytesRead
          return { bytes: buffer.subarray(0, bytesRead), size: (await file.stat()).size }
        } finally {
          await file.close()
        }
      }
    }
  })

  for (const p of ['/p/book.cbt', '/p/rar5.cbr', '/p/rar5-solid.cbr', '/p/cb7.cb7']) {
    const b = await phone.openBook(p, 'id')
    assert.ok(b.volume.pages >= 2, p)
    const pg = await b.page(0)
    assert.equal(pg.type, 'image/jpeg', p)
  }

  // Verify RAR4 non-solid range slicing skips the 600 KB middle entry completely when opening & reading page 1 (03.jpg)!
  asked = 0
  const rar = await phone.openBook('/p/large-rar4.cbr', 'r')
  const p1 = await rar.page(1)
  assert.deepEqual(Buffer.from(p1.bytes), jpg2)
  assert.ok(asked < 250000, `RAR4 range slicing should skip 600KB middle entry, read ${asked} bytes`)
})

test('custom streaming WASM reports libarchive 3.8.12 + liblzma 5.8.5 and unpacks safely into bounded cache', async () => {
  const ver = await archiveVersion()
  assert.match(ver, /libarchive 3\.8\.12/)
  assert.match(ver, /liblzma\/5\.8\.5/)
  assert.match(ver, /zlib\/1\.4/)
  assert.match(ver, /bz2lib\/1\.0\.6/)

  const solid = join(FIXTURES, 'rar5-solid.cbr')
  const info = await stat(solid)
  const wanted = new Map([
    ['01.jpg', { slot: 'p0', most: 64 << 20 }],
    ['02.jpg', { slot: 'p1', most: 64 << 20 }],
    ['03.jpg', { slot: 'p2', most: 64 << 20 }],
    ['ComicInfo.xml', { slot: 'meta', most: 256 << 10 }]
  ])
  await clearUnpackCache()
  try {
    const volume = { path: solid, size: info.size, mtime: info.mtimeMs, wanted, total: 100000 }
    const p2 = await readUnpacked(volume, 'p2', 64 << 20)
    assert.ok(p2.length > 100 && p2[0] === 0xff && p2[1] === 0xd8)
    const xml = (await readUnpacked(volume, 'meta', 256 << 10)).toString('utf8')
    assert.match(xml, /Fixture/)
  } finally {
    await clearUnpackCache()
  }
})

test('an archive made to take long is refused soon, and nothing else waits for it', async () => {
  /** The longest that everything else waited, and how it ended. @param {string} path */
  const tried = async (path) => {
    let [last, longest] = [performance.now(), 0]
    const tick = setInterval(() => { longest = Math.max(longest, performance.now() - last); last = performance.now() }, 1)
    const began = performance.now()
    const code = await openBook(path, 'x').then(() => 'opened', (error) => error.code)
    await new Promise((done) => setTimeout(done, 5))
    clearInterval(tick)
    return { code, took: performance.now() - began, longest }
  }
  // Blocks that are nothing, one after another.
  const four = Buffer.from([0, 0, 0x7a, 0, 0, 7, 0]) // RAR4: its type, no flags, and seven bytes long
  const five = Buffer.from([0, 0, 0, 0, 2, 3, 0]) // RAR5: a service header with nothing in it
  const rar4 = makeRar4([['01.jpg', jpg1]])
  const rar5 = await readFile(join(FIXTURES, 'rar5-comp.cbr'))
  const main = 8 + 4 + 1 + rar5[12]
  for (const [name, bytes] of /** @type {const} */ ([
    ['blocks4.cbr', Buffer.concat([rar4.subarray(0, 20), Buffer.alloc(80000 * 7, four), rar4.subarray(20)])],
    ['blocks5.cbr', Buffer.concat([rar5.subarray(0, main), Buffer.alloc(80000 * 7, five), rar5.subarray(main)])]
  ])) assert.equal((await tried(await put(name, bytes))).code, 'too_many_entries', name)

  // Much of nothing, in little: 768 MB in a file, before the page and as one of 60 MB after another.
  const none = gzipSync(Buffer.alloc(1 << 20))
  const head = (/** @type {string} */ name, /** @type {number} */ size) => {
    const block = makeTar([[name, '']]).subarray(0, 512)
    block.write(`${size.toString(8).padStart(11, '0')}\0`, 124)
    block.fill(0x20, 148, 156)
    block.write(`${block.reduce((sum, b) => sum + b, 0).toString(8).padStart(6, '0')}\0 `, 148)
    return gzipSync(block)
  }
  const page = gzipSync(makeTar([['01.jpg', jpg1]]))
  for (const [name, parts] of /** @type {const} */ ([
    ['one.cbt', [head('a.bin', 768 << 20), ...Array(768).fill(none), page]],
    ['many.cbt', [...Array.from({ length: 12 }, (_, i) => [head(`${i}.bin`, 64 << 20), ...Array(64).fill(none)]).flat(), page]]
  ])) {
    const { code, longest } = await tried(await put(name, Buffer.concat(parts)))
    assert.equal(code, 'zip_bomb', name)
    assert.ok(longest < 250, `${name}: everything else waited ${Math.round(longest)} ms`)
  }
  // More than a volume may take, with nothing that is packed too much.
  const noise = gzipSync(randomBytes(3 << 20), { level: 0 })
  const large = await tried(await put('large.cbt', Buffer.concat([head('a.bin', 600 << 20), ...Array(3).fill(noise), ...Array(591).fill(none), page])))
  assert.equal(large.code, 'archive_too_large')
})
