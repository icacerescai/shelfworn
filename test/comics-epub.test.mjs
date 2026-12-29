// EPUB (fixed layout and reflowable) tests: metadata, cover, TOC, sanitization against XSS/XXE,
// DRM refusal vs benign font obfuscation, server endpoints, text pagination math, and Android bundle.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, open, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { after, before, test } from 'node:test'
import { fileURLToPath, pathToFileURL } from 'node:url'
import sharp from 'sharp'
import { bundleLibrary } from '../android/web/build.mjs'
import { createApp } from '../server/app.mjs'
import { sanitizeBookHtml } from '../server/library/comics/html-safe.mjs'
import { openComics } from '../server/library/comics/shelf.mjs'
import { openBook } from '../server/library/comics/volume.mjs'
import { textPageMetrics } from '../src/reader/text-reader.js'
import { zipOf } from '../tools/reader/zip.mjs'

const HERE = fileURLToPath(new URL('.', import.meta.url))
/** @type {string} */
let root
/** @type {Buffer} */
let coverJpg
/** @type {Buffer} */
let pagePng
before(async () => {
  root = await mkdtemp(join(tmpdir(), 'shelfworn-epub-'))
  coverJpg = await sharp({ create: { width: 60, height: 90, channels: 3, background: '#c9a679' } }).jpeg().toBuffer()
  pagePng = await sharp({ create: { width: 60, height: 90, channels: 3, background: '#d7e2ec' } }).png().toBuffer()
})
after(() => rm(root, { recursive: true, force: true }))

/** @param {string} rel @param {Buffer | string} bytes */
async function put(rel, bytes) {
  const p = join(root, rel)
  await mkdir(dirname(p), { recursive: true })
  await writeFile(p, bytes)
  return p
}

/** Builds a valid EPUB 3 zip (stored mimetype first). @param {[string, Buffer | string][]} files */
function makeEpub(files) {
  /** @type {[string, Buffer][]} */
  const all = [
    ['mimetype', Buffer.from('application/epub+zip')],
    ['META-INF/container.xml', Buffer.from('<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>')],
    ...files.map(([k, v]) => /** @type {[string, Buffer]} */ ([k, Buffer.from(v)]))
  ]
  return zipOf(all)
}

test('fixed-layout image EPUB opens directly in page-image mode with RTL and metadata', async () => {
  const opf = `<?xml version="1.0" encoding="utf-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
    <dc:title>Manga FXL</dc:title><dc:creator>K. Sato</dc:creator><dc:date>2025</dc:date>
    <meta property="rendition:layout">pre-paginated</meta>
  </metadata>
  <manifest>
    <item id="p1" href="p1.xhtml" media-type="application/xhtml+xml"/>
    <item id="p2" href="p2.xhtml" media-type="application/xhtml+xml"/>
    <item id="i1" href="img/1.jpg" media-type="image/jpeg" properties="cover-image"/>
    <item id="i2" href="img/2.png" media-type="image/png"/>
  </manifest>
  <spine page-progression-direction="rtl">
    <itemref idref="p1"/><itemref idref="p2"/>
  </spine>
</package>`
  const fxl = await put('fxl.epub', makeEpub([
    ['OEBPS/content.opf', opf],
    ['OEBPS/p1.xhtml', '<html><body><img src="img/1.jpg"/></body></html>'],
    ['OEBPS/p2.xhtml', '<html><body><svg viewBox="0 0 60 90"><image xlink:href="img/2.png"/></svg></body></html>'],
    ['OEBPS/img/1.jpg', coverJpg],
    ['OEBPS/img/2.png', pagePng]
  ]))
  const hashBefore = createHash('sha256').update(await readFile(fxl)).digest('hex')
  const b = await openBook(fxl, 'fxl1')
  assert.deepEqual([b.format, b.mode, b.volume.pages, b.volume.title, b.volume.author, b.volume.year, b.volume.rtl], ['epub', 'pages', 2, 'Manga FXL', 'K. Sato', 2025, true])
  assert.deepEqual((await b.page(0)).bytes, coverJpg)
  assert.deepEqual((await b.page(1)).bytes, pagePng)
  assert.equal(createHash('sha256').update(await readFile(fxl)).digest('hex'), hashBefore)
})

test('reflowable EPUB extracts metadata, cover, TOC, chapters, and sanitizes hostile XSS/external URLs', async () => {
  const opf = `<?xml version="1.0" encoding="utf-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
    <dc:title>Reflowable Novel</dc:title><dc:creator>Clara Paz</dc:creator><dc:date>2023-08-12</dc:date><dc:language>es</dc:language>
  </metadata>
  <manifest>
    <item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>
    <item id="cov" href="images/cover.jpg" media-type="image/jpeg" properties="cover-image"/>
    <item id="c1" href="text/ch1.xhtml" media-type="application/xhtml+xml"/>
    <item id="c2" href="text/ch2.xhtml" media-type="application/xhtml+xml"/>
  </manifest>
  <spine><itemref idref="c1"/><itemref idref="c2"/></spine>
</package>`
  const nav = '<html><body><nav epub:type="toc"><ol><li><a href="text/ch1.xhtml">Capítulo 1</a></li><li><a href="text/ch2.xhtml">Capítulo 2</a></li></ol></nav></body></html>'
  const ch1 = `<html><head><style>@import url("https://evil.example/a.css");</style><script>alert(1)</script></head><body>
    <h1>Capítulo 1</h1>
    <p onclick="steal()">Hola mundo.</p>
    <img src="../images/cover.jpg" onerror="alert(2)" alt="Ilustración"/>
    <img src="https://evil.example/tracker.png"/>
    <iframe src="https://evil.example"></iframe>
    <a href="javascript:alert(3)">mal</a>
    <a href="ch2.xhtml">siguiente</a>
  </body></html>`
  const ch2 = '<html><body><h1>Capítulo 2</h1><p>Fin.</p></body></html>'
  const epub = await put('Novel.epub', makeEpub([
    ['OEBPS/content.opf', opf],
    ['OEBPS/nav.xhtml', nav],
    ['OEBPS/images/cover.jpg', coverJpg],
    ['OEBPS/text/ch1.xhtml', ch1],
    ['OEBPS/text/ch2.xhtml', ch2]
  ]))

  const b = await openBook(epub, 'ref1')
  assert.deepEqual([b.format, b.mode, b.book, b.chapters, b.volume.title, b.volume.author, b.volume.year, b.volume.rtl], ['epub', 'text', true, 2, 'Reflowable Novel', 'Clara Paz', 2023, false])
  assert.deepEqual((await b.cover())?.bytes, coverJpg)
  const toc = await b.toc?.()
  assert.deepEqual(toc?.map((t) => [t.title, t.chapter]), [['Capítulo 1', 0], ['Capítulo 2', 1]])

  const got = await b.chapter?.(0)
  assert.ok(got)
  assert.match(got.html, /<h1>Capítulo 1<\/h1>/)
  assert.match(got.html, /<img src="OEBPS\/images\/cover\.jpg" alt="Ilustración" \/>/)
  assert.match(got.html, /data-book-href="chapter:1"/)
  assert.doesNotMatch(got.html, /<script|<iframe|<style|onclick|onerror|javascript:|evil\.example/i)

  const img = await b.resource?.('OEBPS/images/cover.jpg')
  assert.deepEqual(img?.bytes, coverJpg)
  assert.equal(img?.type, 'image/jpeg')
})

test('the pictures of a chapter are found however the book names them, and served at the address the page is given', async () => {
  const inSvg = (/** @type {string} */ name) => `<image width="60" height="90" xlink:href="../Images/${name}"/>`
  /** What the chapter says, and the files it means. @type {[string, string[]][]} */
  const said = [
    [`<svg viewBox="0 0 60 90">${inSvg('in-svg.jpg')}</svg>`, ['in-svg.jpg']],
    [`<svg>${inSvg('first.jpg')}${inSvg('second.jpg')}</svg>`, ['first.jpg', 'second.jpg']],
    ['<svg:svg><svg:image xlink:href="../Images/prefixed.jpg"/></svg:svg>', ['prefixed.jpg']],
    ['<img src="../Images/salt%20&amp;%20sea.jpg"/>', ['salt & sea.jpg']],
    ['<img src="../Images/written%20so.jpg"/>', ['written%20so.jpg']],
    ['<img src="../Images/ilustraci%C3%B3n.jpg"/>', ['ilustración.jpg']],
    ['<img src="../Images/old.jfif"/>', ['old.jfif']],
    [`<svg><image href="https://evil.example/a.jpg"/><image href="../../../out.jpg"/></svg>`, []]
  ]
  const files = said.flatMap(([, names]) => names)
  await put('pictures/Pictures.epub', makeEpub([
    ['OEBPS/content.opf', '<package version="3.0"><metadata><title>Pictures</title></metadata><manifest><item id="c1" href="Text/c1.xhtml" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="c1"/></spine></package>'],
    ['OEBPS/Text/c1.xhtml', `<html><body>${said.map(([text]) => text).join('<p>Words.</p>')}</body></html>`],
    ...files.map((name) => /** @type {[string, Buffer]} */ ([`OEBPS/Images/${name}`, coverJpg]))
  ]))
  const comics = await openComics({ data: join(root, 'data-pictures') })
  await comics.setFolders([join(root, 'pictures')])
  await comics.settled()
  const { id } = comics.volumes[0]
  const { html = '' } = await comics.bookChapter(id, 0) ?? {}
  const sources = [...html.matchAll(/<img [^>]*src="([^"]*)"/g)].map((m) => m[1])
  assert.deepEqual(sources, files.map((name) => `/api/book/${id}/res/${encodeURIComponent(`OEBPS/Images/${name}`)}`))
  for (const src of sources) assert.deepEqual((await comics.bookResource(id, decodeURIComponent(src.split('/res/')[1])))?.bytes, coverJpg, src)
})

test('EPUB DRM is refused as protected, while benign font obfuscation still opens', async () => {
  const baseFiles = /** @type {[string, Buffer | string][]} */ ([
    ['OEBPS/content.opf', '<package version="3.0"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>Book</dc:title></metadata><manifest><item id="c1" href="c1.xhtml" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="c1"/></spine></package>'],
    ['OEBPS/c1.xhtml', '<html><body><p>Hello</p></body></html>']
  ])
  const adeptXml = `<encryption xmlns="urn:oasis:names:tc:opendocument:xmlns:container" xmlns:enc="http://www.w3.org/2001/04/xmlenc#">
    <enc:EncryptedData><enc:EncryptionMethod Algorithm="http://www.w3.org/2001/04/xmlenc#aes128-cbc"/><enc:CipherData><enc:CipherReference URI="OEBPS/c1.xhtml"/></enc:CipherData></enc:EncryptedData>
  </encryption>`
  const drmEpub = await put('drm.epub', makeEpub([...baseFiles, ['META-INF/encryption.xml', adeptXml]]))
  await assert.rejects(openBook(drmEpub, 'd'), { name: 'ComicError', code: 'drm' })

  const fontObfXml = `<encryption xmlns="urn:oasis:names:tc:opendocument:xmlns:container" xmlns:enc="http://www.w3.org/2001/04/xmlenc#">
    <enc:EncryptedData><enc:EncryptionMethod Algorithm="http://www.idpf.org/2008/embedding"/><enc:CipherData><enc:CipherReference URI="OEBPS/fonts/book.otf"/></enc:CipherData></enc:EncryptedData>
  </encryption>`
  const okEpub = await put('font-obf.epub', makeEpub([...baseFiles, ['META-INF/encryption.xml', fontObfXml]]))
  const ok = await openBook(okEpub, 'ok')
  assert.equal(ok.mode, 'text')

  // Hostile XXE inside container.xml
  const xxeEpub = await put('xxe.epub', zipOf([
    ['mimetype', Buffer.from('application/epub+zip')],
    ['META-INF/container.xml', Buffer.from('<!DOCTYPE a [<!ENTITY xxe SYSTEM "file:///etc/passwd">]><container><rootfiles><rootfile full-path="OEBPS/content.opf"/></rootfiles></container>')]
  ]))
  await assert.rejects(openBook(xxeEpub, 'xxe'), { name: 'ComicError', code: 'xml_entities' })
})

test('server exposes /api/book endpoints, shelf counts DRM EPUB as protected, and Android bundle reads EPUB', async () => {
  const dir = join(root, 'shelf')
  const opf = '<package version="3.0"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>Pocket Book</dc:title><dc:creator>L. Borges</dc:creator></metadata><manifest><item id="c1" href="c1.xhtml" media-type="application/xhtml+xml"/><item id="cov" href="cov.jpg" media-type="image/jpeg" properties="cover-image"/></manifest><spine><itemref idref="c1"/></spine></package>'
  await put('shelf/Pocket.epub', makeEpub([['OEBPS/content.opf', opf], ['OEBPS/c1.xhtml', '<html><body><p>Texto</p><img src="cov.jpg"/></body></html>'], ['OEBPS/cov.jpg', coverJpg]]))
  await put('shelf/Locked.epub', makeEpub([['OEBPS/content.opf', opf], ['OEBPS/c1.xhtml', '<html><body><p>X</p></body></html>'], ['META-INF/encryption.xml', '<encryption><EncryptedData><EncryptionMethod Algorithm="http://www.w3.org/2001/04/xmlenc#aes256-cbc"/><CipherData><CipherReference URI="OEBPS/c1.xhtml"/></CipherData></EncryptedData></encryption>']]))

  const comics = await openComics({ data: join(root, 'data') })
  await comics.setFolders([dir])
  await comics.settled()
  assert.equal(comics.volumes.length, 1)
  assert.equal(comics.status().folders[0].protected, 1)

  const collection = { albums: [], cover: async () => null, tracks: () => [], audio: async () => null }
  const app = createApp(collection, { comics })
  await new Promise((done) => app.listen(0, '127.0.0.1', () => done(null)))
  const base = `http://127.0.0.1:${/** @type {import('node:net').AddressInfo} */ (app.address()).port}`
  try {
    const id = comics.volumes[0].id
    const meta = await (await fetch(`${base}/api/book/${id}/meta`)).json()
    assert.deepEqual([meta.format, meta.chapters, meta.title, meta.author], ['epub', 1, 'Pocket Book', 'L. Borges'])
    const ch = await (await fetch(`${base}/api/book/${id}/chapter/0`)).json()
    assert.match(ch.html, new RegExp(`/api/book/${id}/res/OEBPS%2Fcov\\.jpg`))
    const img = await fetch(`${base}/api/book/${id}/res/OEBPS%2Fcov.jpg`)
    assert.equal(img.status, 200)
    assert.deepEqual(Buffer.from(await img.arrayBuffer()), coverJpg)
    // Cover endpoint (/api/comic/:id/0) also returns embedded cover for the 3D shelf
    const shelfCover = await fetch(`${base}/api/comic/${id}/0`)
    assert.equal(shelfCover.status, 200)
    assert.deepEqual(Buffer.from(await shelfCover.arrayBuffer()), coverJpg)
  } finally {
    app.close()
    app.closeAllConnections()
  }

  // Android bundle parity
  const outfile = join(root, 'epub-phone.mjs')
  await bundleLibrary(join(HERE, 'fixtures/comics-library.js'), outfile)
  /** @type {typeof import('./fixtures/comics-library.js')} */
  const phone = await import(pathToFileURL(outfile).href)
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
          return { bytes: buffer.subarray(0, bytesRead), size: (await file.stat()).size }
        } finally {
          await file.close()
        }
      }
    }
  })
  const bPhone = await phone.openBook('/shelf/Pocket.epub', 'ep')
  assert.deepEqual([bPhone.format, bPhone.mode, bPhone.chapters, bPhone.volume.title], ['epub', 'text', 1, 'Pocket Book'])
  assert.match((await bPhone.chapter?.(0))?.html ?? '', /Texto/)

  // Text reader pagination & sanitizer sanity
  assert.deepEqual(textPageMetrics(800, 2480, 40), { stride: 840, total: 3 })
  assert.doesNotMatch(sanitizeBookHtml('<p>ok</p><script>x()</script><img src="javascript:alert(1)"/>'), /script|javascript/i)
})

test('pictures in text books meet the same dimensions and type limits as pages', async () => {
  const huge = Buffer.from(pagePng)
  huge.writeUInt32BE(20000, 16)
  const opf = '<package><metadata><title>Pictures</title></metadata><manifest><item id="c" href="c.xhtml" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="c"/></spine></package>'
  const epub = await put('pictures.epub', makeEpub([
    ['OEBPS/content.opf', opf], ['OEBPS/c.xhtml', '<html><body><p>Pictures</p><img src="ok.png"/></body></html>'],
    ['OEBPS/ok.png', pagePng], ['OEBPS/huge.png', huge], ['OEBPS/wrong.png', 'not an image']
  ]))
  const book = await openBook(epub, 'pictures')
  assert.deepEqual((await book.resource?.('OEBPS/ok.png'))?.bytes, pagePng)
  await assert.rejects(book.resource?.('OEBPS/huge.png'))
  await assert.rejects(book.resource?.('OEBPS/wrong.png'))
})
