// Comics and manga: made-up archives, built here, good ones and hostile ones.
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, open, readdir, rename, rm, stat, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { after, before, test } from 'node:test'
import { pathToFileURL, fileURLToPath } from 'node:url'
import { crc32, deflateRawSync } from 'node:zlib'
import sharp from 'sharp'
import { bundleLibrary } from '../android/web/build.mjs'
import { ComicError, LIMITS, openComic } from '../server/library/comics/pages.mjs'
import { pictureInfo } from '../server/library/comics/picture.mjs'
import { comicInfo, namesOf, openVolume } from '../server/library/comics/volume.mjs'

/** @type {string} */
let root
/** @type {Record<'jpg' | 'png' | 'webp' | 'gif' | 'avif', Buffer>} */
let art
before(async () => {
  root = await mkdtemp(join(tmpdir(), 'shelfworn-comics-'))
  const blank = () => sharp({ create: { width: 40, height: 60, channels: 3, background: '#e8e0cc' } })
  art = { jpg: await blank().jpeg().toBuffer(), png: await blank().png().toBuffer(), webp: await blank().webp().toBuffer(), gif: await blank().gif().toBuffer(), avif: await blank().avif().toBuffer() }
})
after(() => rm(root, { recursive: true, force: true }))

/** Bytes written out, for names in other encodings than UTF-8. */
const hex = (/** @type {string} */ text) => Buffer.from(text.replaceAll(' ', ''), 'hex')

/**
 * A ZIP, with what a hostile one would lie about.
 * @typedef {{ name: string | Buffer, data?: Buffer | string, method?: number, flags?: number, localFlags?: number, localName?: string | Buffer, unpacked?: number, crc?: number, packed?: Buffer }} Entry
 * @param {(Entry | [string | Buffer, Buffer | string])[]} entries @param {{ count?: number }} [end]
 */
function zip(entries, { count } = {}) {
  const local = [], central = []
  let offset = 0
  for (const entry of entries) {
    const { name, data = '', method = 8, flags = 0, localFlags = flags, localName = name, ...lie } = Array.isArray(entry) ? { name: entry[0], data: entry[1] } : entry
    const whole = Buffer.from(data), packed = lie.packed ?? (method === 8 ? deflateRawSync(whole) : whole)
    const n = Buffer.from(/** @type {string} */ (name)), own = Buffer.from(/** @type {string} */ (localName))
    const h = Buffer.alloc(30), c = Buffer.alloc(46)
    h.writeUInt32LE(0x04034b50)
    h.writeUInt16LE(localFlags, 6)
    h.writeUInt16LE(method, 8)
    h.writeUInt16LE(own.length, 26)
    c.writeUInt32LE(0x02014b50)
    c.writeUInt16LE(flags, 8)
    c.writeUInt16LE(method, 10)
    c.writeUInt32LE(lie.crc ?? crc32(whole), 16)
    c.writeUInt32LE(packed.length, 20)
    c.writeUInt32LE(lie.unpacked ?? whole.length, 24)
    c.writeUInt16LE(n.length, 28)
    c.writeUInt32LE(offset, 42)
    local.push(h, own, packed)
    central.push(c, n)
    offset += 30 + own.length + packed.length
  }
  const directory = Buffer.concat(central), e = Buffer.alloc(22)
  e.writeUInt32LE(0x06054b50)
  e.writeUInt16LE(count ?? entries.length, 8)
  e.writeUInt16LE(count ?? entries.length, 10)
  e.writeUInt32LE(directory.length, 12)
  e.writeUInt32LE(offset, 16)
  return Buffer.concat([...local, directory, e])
}
let made = 0
/** @param {Buffer | string} what */
async function book(what, name = `book${made++}.cbz`) {
  const path = join(root, name)
  await mkdir(dirname(path), { recursive: true })
  await writeFile(path, what)
  return path
}
/** Opens it and reads all of it: what a reader would come to. */
async function readAll(/** @type {string} */ path) {
  const volume = await openVolume(path, 'id')
  for (let i = 0; i < volume.volume.pages; i++) await volume.page(i)
  return volume
}

test('a CBZ lists its pages in natural order, and gives each as it went in', async () => {
  const path = await book(zip([
    ['10.png', art.png], ['2.jpg', art.jpg], { name: 'ch10/1.gif', data: art.gif, method: 0 }, ['ch2/1.avif', art.avif], ['ch2\\2.webp', art.webp],
    ['.hidden.jpg', art.jpg], ['ch2/._1.jpg', 'mac'], ['__MACOSX/ch2/1.jpg', 'mac'], ['thumb.jpg', art.jpg], ['thumbnails/1.png', art.png], ['Thumbs.db', 'x'], ['ch2/', ''], ['notes.txt', 'no']
  ]))
  const comic = await openComic(path)
  assert.deepEqual(comic.pages, ['2.jpg', '10.png', 'ch2/1.avif', 'ch2/2.webp', 'ch10/1.gif'])
  const { page } = await openVolume(path, 'id')
  for (const [i, type] of /** @type {const} */ ([[0, 'jpg'], [1, 'png'], [2, 'avif'], [3, 'webp'], [4, 'gif']])) {
    const got = await page(i)
    assert.deepEqual(got.bytes, art[type], type)
    assert.deepEqual([got.type, got.width, got.height], [`image/${type === 'jpg' ? 'jpeg' : type}`, 40, 60])
  }
  await assert.rejects(page(5), { code: 'page_not_found' })
  await assert.rejects(page(-1), { code: 'page_not_found' })
})

test('a folder of pictures is one volume', async () => {
  for (const name of ['10.png', '2.png', 'extra/1.png', '.no.png', '__MACOSX/a.png', 'notes.txt']) await book(art.png, `Folder Series/Volume 3/${name}`)
  await book('<ComicInfo><Title>Night</Title></ComicInfo>', 'Folder Series/Volume 3/ComicInfo.xml')
  const path = join(root, 'Folder Series/Volume 3')
  assert.deepEqual((await openComic(path)).pages, ['2.png', '10.png', 'extra/1.png'])
  const { volume, page, trouble } = await openVolume(path, 'a', 99)
  assert.deepEqual(volume, { id: 'a', series: 'Folder Series', number: 3, title: 'Night', pages: 3, rtl: null, kind: 'comic', at: 2 })
  assert.equal(trouble, null)
  assert.deepEqual((await page(0)).bytes, art.png)
})

test('series and number out of names', () => {
  for (const [path, series, number] of /** @type {const} */ ([
    ['/b/Series v01.cbz', 'Series', 1], ['/b/Series 012.cbz', 'Series', 12], ['/b/Series/Volume 3.cbz', 'Series', 3], ['/b/Series/Vol. 0.cbz', 'Series', 0],
    ['/b/Series - 04 (2020) [someone].cbz', 'Series', 4], ['/b/Long_Series_#7.zip', 'Long Series', 7], ['/b/Series/007', 'Series', 7], ['/b/Alone.cbz', 'Alone', null], ['/b/Series v.3.cbz', 'Series', 3], ['/b/Area 51 v2.5.cbz', 'Area 51', 2.5]
  ])) assert.deepEqual(namesOf(path), { series, number }, path)
})

test('a volume that says its chapters, a chapter and a number before a title are of their series', () => {
  for (const [path, series, number] of /** @type {const} */ ([
    ['/b/Wander/Wander - Vol. #01 - Cap. 001 - 010.cbz', 'Wander', 1], ['/b/Wander - Vol. #29 - Cap. 252 - 260.cbr', 'Wander', 29], ['/b/Wander v02 ch. 11-20.cbz', 'Wander', 2],
    ['/b/Lamp/Chapter 7.cbz', 'Lamp', 7], ['/b/Lamp/Ch.7.5.cbz', 'Lamp', 7.5], ['/b/Lamp/Capítulo 12.cbz', 'Lamp', 12], ['/b/Lamp Tomo 3.cbz', 'Lamp', 3],
    ['/b/Lamp 002 - The Oil.cbz', 'Lamp', 2], ['/b/Lamp #2 - The Oil (2012) (Digital).cbz', 'Lamp', 2], ['/b/Lamp/Chapter 2 - The Oil.cbz', 'Lamp', 2], ['/b/Lamp 2 of 12.cbz', 'Lamp', 2],
    ['/b/Runner 2049 - The Cut.cbz', 'Runner 2049 - The Cut', null], ['/b/02 - The Oil.cbz', '02 - The Oil', null], ['/b/Arch 7.cbz', 'Arch', 7], ['/b/Tomorrow 7.cbz', 'Tomorrow', 7]
  ])) assert.deepEqual(namesOf(path), { series, number }, path)
})

test('of a file that says its series and not its number, the name says it', async () => {
  const info = xml('<Series>Lamp</Series><Title>The Oil</Title>')
  for (const [name, number] of /** @type {const} */ ([['Lamp 02 - The Oil', 2], ['Lamp Vol.1 Ch.6', 6], ['03. The Oil', 3], ['Lamp.4', 4], ['The Oil', null], ['Lamp 1999 5 Oil', 5]])) {
    const { volume } = await openVolume(await book(zip([['1.png', art.png], ['ComicInfo.xml', info]]), `Says/${name}.cbz`), 'a')
    assert.deepEqual([volume.series, volume.number], ['Lamp', number], name)
  }
})

const xml = (/** @type {string} */ inside) => Buffer.from(`<?xml version="1.0" encoding="utf-8"?>\r\n<ComicInfo xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">${inside}</ComicInfo>\r\n`)

test('ComicInfo.xml says what the volume is, over its names', async () => {
  const inside = '<!-- <Series>not this</Series> --><Series>A &amp; B &#233;&#x1F4D6;</Series><Number>2</Number><Title><![CDATA[<Three> & so]]></Title><Manga>YesAndRightToLeft</Manga><Summary/><Pages><Page Image="0" Title="x>y" /></Pages>'
  const { volume } = await openVolume(await book(zip([['1.png', art.png], ['in/ComicInfo.xml', xml(inside)]]), 'Other v09.cbz'), 'b')
  assert.deepEqual(volume, { id: 'b', series: 'A & B é📖', number: 2, title: '<Three> & so', pages: 1, rtl: true, kind: 'comic', at: 0 })
  assert.equal(comicInfo(Buffer.from('\uFEFF<ComicInfo><Series>ñ</Series></ComicInfo>', 'utf16le')).series, 'ñ')
  for (const [says, rtl] of /** @type {const} */ ([['Yes', null], ['Unknown', null], ['No', false], ['YesAndRightToLeft', true]])) assert.equal(comicInfo(xml(`<Manga>${says}</Manga>`)).rtl, rtl, says)
  assert.equal(comicInfo(xml('')).rtl, null)
  assert.equal(comicInfo(xml('<Number>Annual 1</Number>')).number, null)
  assert.deepEqual([comicInfo(xml('<Writer> Ana Ruiz </Writer><Year>1998</Year>')).author, comicInfo(xml('<Year>1998</Year>')).year], ['Ana Ruiz', 1998])
  assert.deepEqual([comicInfo(xml('<Year>-1</Year>')).year, comicInfo(xml('<Year>98</Year>')).year, comicInfo(xml('')).author], [null, null, null])
})

test('hostile XML is named, evaluates nothing, and does not keep anyone from reading', async () => {
  const bomb = '<?xml version="1.0"?><!DOCTYPE z [<!ENTITY a "aaaaaaaaaa"><!ENTITY b "&a;&a;&a;&a;&a;">]><ComicInfo><Series>&b;</Series></ComicInfo>'
  for (const [what, code] of /** @type {const} */ ([
    [bomb, 'xml_entities'], ['<!DOCTYPE x SYSTEM "file:///etc/passwd"><ComicInfo/>', 'xml_entities'], [xml('<Series>&secret;</Series>'), 'xml_entities'], [xml('<Series>a & b</Series>'), 'xml_entities'],
    [xml('<Series>a'), 'invalid_xml'], [xml('<A></B>'), 'invalid_xml'], [xml('<Series>a</Series><Series>b</Series>'), 'invalid_xml'], ['<Other/>', 'invalid_xml'], ['<ComicInfo/><ComicInfo/>', 'invalid_xml'],
    ['text', 'invalid_xml'], ['', 'invalid_xml'], [Buffer.from([0x3c, 0xc3, 0x28]), 'invalid_xml'], [xml('<!-- '.repeat(40000)), 'invalid_xml']
  ])) assert.throws(() => comicInfo(Buffer.from(what)), { code }, String(what).slice(0, 80))
  // Long runs of what begins and never ends are read once, not once for each of them.
  const started = performance.now()
  for (const what of ['<!--', '<![CDATA[', '<?', '<a ', '<a b="', '&', ' ']) assert.throws(() => comicInfo(Buffer.from(`<ComicInfo>${what.repeat(LIMITS.xml / what.length)}`)), ComicError)
  assert.ok(performance.now() - started < 3000)

  for (const [inside, code] of /** @type {const} */ ([[bomb, 'xml_entities'], [' '.repeat(LIMITS.xml + 1), 'metadata_too_large']])) {
    const { volume, trouble, page } = await openVolume(await book(zip([['1.png', art.png], { name: 'ComicInfo.xml', data: inside, method: 0 }]), 'Kept v2.cbz'), 'c')
    assert.deepEqual([trouble, volume.series, volume.number], [code, 'Kept', 2])
    assert.deepEqual((await page(0)).bytes, art.png)
  }
})

test('a hostile or broken CBZ gives a named error', async () => {
  const good = zip([['1.png', art.png], ['2.png', art.png]])
  const huge = Buffer.alloc(4 << 20)
  /** The last record of a good one, with one number changed. @param {number} at @param {number} value */
  const patched = (at, value) => {
    const bytes = Buffer.from(good)
    bytes.writeUInt32LE(value, bytes.length - 22 + at)
    return bytes
  }
  /** @type {[string, Buffer, string][]} */
  const cases = [
    ['a directory too large', patched(12, LIMITS.directory + 1), 'directory_too_large'],
    ['a ZIP64 offset', patched(16, 0xffffffff), 'unsupported_zip'],
    ['a path that goes up', zip([['a/../../out.png', art.png]]), 'unsafe_path'],
    ['one with backslashes', zip([['..\\out.png', art.png]]), 'unsafe_path'],
    ['one from the root', zip([['/etc/x.png', art.png]]), 'unsafe_path'],
    ['one with a drive', zip([['C:/x.png', art.png]]), 'unsafe_path'],
    ['a drive with backslashes', zip([['C:\\Windows\\x.png', art.png]]), 'unsafe_path'],
    // 95 5C is one letter of CP932, and its second byte is that of `\`: the backslashes around it are still backslashes.
    ['up and out, around a CP932 name', zip([[hex('95 5c 5c 2e2e 5c 2e2e 5c 6f7574 2e706e67'), art.png]]), 'unsafe_path'],
    ['up and out, after a CP932 name', zip([[hex('955c 2f 2e2e 2f 2e2e 2f 6f7574 2e706e67'), art.png]]), 'unsafe_path'],
    ['from the root, to a CP932 name', zip([[hex('5c 955c 2e706e67'), art.png]]), 'unsafe_path'],
    ['only a ZIP inside', zip([['inner.zip', good]]), 'no_pages'],
    ['only an SVG', zip([['1.svg', '<svg xmlns="http://www.w3.org/2000/svg"/>']]), 'no_pages'],
    ['an SVG named as a picture', zip([['1.png', '<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"/>']]), 'invalid_image'],
    ['encrypted', zip([{ name: '1.png', data: art.png, flags: 1 }]), 'encrypted'],
    ['encrypted only by its own header', zip([{ name: '1.png', data: art.png, localFlags: 1 }]), 'encrypted'],
    ['a zip bomb', zip([['1.png', huge]]), 'zip_bomb'],
    ['one that says less than it unpacks to', zip([{ name: '1.png', data: huge, unpacked: 1000 }]), 'zip_bomb'],
    ['a page too large', zip([{ name: '1.png', data: art.png, unpacked: LIMITS.page + 1 }]), 'page_too_large'],
    ['less than it says', zip([{ name: '1.png', data: art.png, unpacked: art.png.length + 1 }]), 'truncated'],
    ['too many entries', zip([['1.png', art.png]], { count: LIMITS.entries + 1 }), 'too_many_entries'],
    ['a million, in ZIP64', zip([['1.png', art.png]], { count: 0xffff }), 'too_many_entries'],
    ['more entries than it counts', zip([['1.png', art.png], ['2.png', art.png]], { count: 1 }), 'invalid_zip'],
    ['other bytes than were packed', zip([{ name: '1.png', data: art.png, crc: 1 }]), 'bad_crc'],
    ['another name in its own header', zip([{ name: '1.png', data: art.png, localName: '2.png' }]), 'invalid_zip'],
    ['a compression nobody reads here', zip([{ name: '1.png', data: art.png, method: 12 }]), 'unsupported_compression'],
    ['what is not deflate', zip([{ name: '1.png', data: art.png, packed: Buffer.alloc(40, 0xff) }]), 'invalid_compression'],
    ['cut short at its end', good.subarray(0, good.length - 30), 'truncated'],
    ['cut short in the middle', Buffer.concat([good.subarray(0, 60), good.subarray(-22)]), 'truncated'],
    ['a RAR stub with another name', Buffer.from('Rar!\x1a\x07\x01\x00 and the rest'), 'truncated'],
    ['an unsupported ACE archive', Buffer.from('**ACE**' + 'x'.repeat(30)), 'invalid_zip'],
    ['not a ZIP', Buffer.from('broken'), 'invalid_zip'],
    ['empty', Buffer.alloc(0), 'invalid_zip'],
    ['no pictures', zip([['a.txt', 'x']]), 'no_pages'],
    ['a picture that is something else', zip([['1.jpg', 'MZ this is a program']]), 'invalid_image'],
    ['a picture of too many pixels', zip([['1.png', Buffer.from(art.png).fill(0xff, 16, 20)]]), 'invalid_image']
  ]
  for (const [what, bytes, code] of cases) await assert.rejects(readAll(await book(bytes)), { name: 'ComicError', code }, what)
})

test('names that are not UTF-8 are read as written, and no page is left out for them', async () => {
  const names = async (/** @type {Parameters<typeof zip>[0]} */ entries) => {
    const comic = await openComic(await book(zip(entries)))
    assert.equal(comic.strangers, 0)
    for (let i = 0; i < comic.pages.length; i++) assert.deepEqual(await comic.page(i), art.png)
    return comic.pages
  }
  // 表 is 95 5C in CP932, and 5C is also `\`; 能 is 94 5C.
  assert.deepEqual(await names([[hex('955c 2e706e67'), art.png], [hex('945c 5c 32 2e706e67'), art.png], [hex('945c 2f 31 2e706e67'), art.png]]), ['能/1.png', '能/2.png', '表.png'])
  // UTF-8, whether or not the entry says so.
  assert.deepEqual(await names([['表/1.png', art.png], { name: '表/2.png', data: art.png, flags: 0x800 }]), ['表/1.png', '表/2.png'])
  // Neither: each byte is a letter, and `\` divides.
  assert.deepEqual(await names([[hex('825c 31 2e706e67'), art.png]]), ['\u0082/1.png'])
  // It says UTF-8 and is not: it is taken at its word, and what cannot be read is marked.
  assert.deepEqual(await names([{ name: hex('955c 31 2e706e67'), data: art.png, flags: 0x800 }]), ['\ufffd/1.png'])
})

test('whatever byte is wrong, the answer is the comic or a named error', async () => {
  let seed = 7
  const next = (/** @type {number} */ n) => (seed = (seed * 48271) % 2147483647) % n
  const goods = [zip([['1.png', art.png], { name: '2.gif', data: art.gif, method: 0 }, ['ComicInfo.xml', xml('<Series>S</Series>')]]), art.avif, art.jpg, art.webp]
  for (let i = 0; i < 1200; i++) {
    const which = i % goods.length, bytes = Buffer.from(goods[which])
    for (let k = next(3); k >= 0; k--) bytes[next(bytes.length)] = [0, 1, 0x7f, 0xff, next(256)][next(5)]
    const cut = next(5) ? bytes : bytes.subarray(0, next(bytes.length))
    try {
      if (which) pictureInfo(cut)
      else await readAll(await book(cut, 'fuzz.cbz'))
    } catch (error) {
      assert.ok(error instanceof ComicError, `${i}: ${/** @type {Error} */ (error).stack}`)
    }
  }
})

test('links in a folder are not followed, nor one put there after it was listed', async () => {
  await book(art.png, 'outside/1.png')
  await book(art.png, 'linked/own/1.png')
  await symlink(join(root, 'outside'), join(root, 'linked/away'), 'junction')
  const comic = await openComic(join(root, 'linked'))
  assert.deepEqual(comic.pages, ['own/1.png'])
  await rename(join(root, 'linked/own'), join(root, 'linked-was'))
  await symlink(join(root, 'outside'), join(root, 'linked/own'), 'junction')
  await assert.rejects(comic.page(0), { code: 'changed' })
})

test('a folder too deep or too full is refused', async () => {
  await book(art.png, `deep/${'a/'.repeat(LIMITS.depth + 1)}1.png`)
  await assert.rejects(openComic(join(root, 'deep')), { code: 'too_deep' })
  await mkdir(join(root, 'full'))
  for (let i = 0; i <= LIMITS.entries; i += 500) await Promise.all(Array.from({ length: Math.min(500, LIMITS.entries + 1 - i) }, (_, k) => writeFile(join(root, 'full', `${i + k}.png`), '')))
  await assert.rejects(openComic(join(root, 'full')), { code: 'too_many_entries' })
})

test('inside the telephone’s bundle it reads the same, and only what is asked for', async () => {
  const outfile = join(root, 'bundle.mjs')
  await bundleLibrary(join(fileURLToPath(new URL('.', import.meta.url)), 'fixtures/comics-library.js'), outfile)
  /** @type {typeof import('./fixtures/comics-library.js')} */
  const phone = await import(pathToFileURL(outfile).href)

  // A second page far larger than what is read of a file as it is opened.
  const noise = Buffer.alloc(600 * 400 * 3).map((_, i) => (i * 7919 + (i >> 8) * 104729) % 251)
  const large = await sharp(noise, { raw: { width: 600, height: 400, channels: 3 } }).png({ compressionLevel: 0 }).toBuffer()
  await book(zip([['1.png', art.png], ['2.png', large], ['3.jpg', art.jpg], ['ComicInfo.xml', xml('<Manga>YesAndRightToLeft</Manga>')]]), 'phone/Manga v1.cbz')
  await book(art.webp, 'phone/Folder/1.webp')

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
  for (const path of ['/phone/Manga v1.cbz', '/phone/Folder']) {
    const [there, here] = await Promise.all([openVolume(join(root, path), 'd'), phone.openVolume(path, 'd')])
    assert.deepEqual(here.volume, there.volume)
    for (let i = 0; i < here.volume.pages; i++) {
      const [a, b] = await Promise.all([here.page(i), there.page(i)])
      assert.deepEqual([a.type, a.width, a.height, Buffer.from(a.bytes).equals(b.bytes)], [b.type, b.width, b.height, true])
    }
  }
  const comic = await phone.openVolume('/phone/Manga v1.cbz', 'd')
  asked = 0
  await comic.page(2)
  assert.ok(asked < 140000, `${asked} bytes for a small page`)
})
