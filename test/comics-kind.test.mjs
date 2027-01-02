// Volume kind ('comic' | 'book') contract tests: format defaults, sensible PDF & fixed-layout EPUB heuristics,
// user overrides via setKind and POST /api/comics/kind persisted without modifying original files, and Android parity.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { copyFile, mkdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { before, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'
import { createApp } from '../server/app.mjs'
import { openComics } from '../server/library/comics/shelf.mjs'
import { openBook } from '../server/library/comics/volume.mjs'
import { zipOf } from '../tools/reader/zip.mjs'
import { listening, lookAt, makeClassicPdf, phoneBundle, tar, tempRoot } from './fixtures/comics-kit.mjs'

const HERE = fileURLToPath(new URL('.', import.meta.url))
const FIXTURES = join(HERE, 'fixtures', 'archives')

const { root, put } = await tempRoot('kind')

/** @type {Buffer} */
let jpg
before(async () => {
  jpg = await sharp({ create: { width: 48, height: 72, channels: 3, background: '#d0b898' } }).jpeg().toBuffer()
})

/** @param {string} title @param {{ fxl?: boolean, rtl?: boolean, subject?: string }} [opts] */
function makeEpub(title, { fxl = false, rtl = false, subject = '' } = {}) {
  const meta = `<dc:title>${title}</dc:title>${subject ? `<dc:subject>${subject}</dc:subject>` : ''}${fxl ? '<meta property="rendition:layout">pre-paginated</meta>' : ''}`
  const opf = `<?xml version="1.0" encoding="utf-8"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/">${meta}</metadata><manifest><item id="c1" href="c1.xhtml" media-type="application/xhtml+xml"/><item id="i1" href="1.jpg" media-type="image/jpeg" properties="cover-image"/></manifest><spine${rtl ? ' page-progression-direction="rtl"' : ''}><itemref idref="c1"/></spine></package>`
  const body = fxl ? '<html><body><img src="1.jpg"/></body></html>' : '<html><body><h1>Chapter 1</h1><p>Long prose text.</p></body></html>'
  return zipOf([
    ['mimetype', Buffer.from('application/epub+zip')],
    ['META-INF/container.xml', Buffer.from('<?xml version="1.0"?><container version="1.0"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>')],
    ['OEBPS/content.opf', Buffer.from(opf)],
    ['OEBPS/c1.xhtml', Buffer.from(body)],
    ['OEBPS/1.jpg', jpg]
  ])
}

test('default kind assigns comic to comic formats, book to reflowable EPUB, and sensible defaults to PDF and fixed-layout EPUB', async () => {
  const cbz = await put('a/Issue 1.cbz', zipOf([['01.jpg', jpg]]))
  const zip = await put('a/Issue 2.zip', zipOf([['01.jpg', jpg]]))
  const cbt = await put('a/Issue 3.cbt', tar([['01.jpg', jpg]]))
  await put('a/FolderVol/01.jpg', jpg)
  const dirVol = join(root, 'a/FolderVol')
  const cbr = join(FIXTURES, 'rar5-comp.cbr')
  const cb7 = join(FIXTURES, 'cb7-lzma.cb7')

  for (const p of [cbz, zip, cbt, dirVol, cbr, cb7]) {
    const b = await openBook(p, 'id')
    assert.equal(b.volume.kind, 'comic', p)
    assert.equal(b.volume.book, undefined, p)
  }

  const epubText = await put('b/Novel.epub', makeEpub('Novel'))
  assert.equal((await openBook(epubText, 'id')).volume.kind, 'book')

  const fxlManga = await put('b/Manga.epub', makeEpub('Manga Vol 1', { fxl: true, rtl: true }))
  assert.equal((await openBook(fxlManga, 'id')).volume.kind, 'comic')

  const fxlBook = await put('b/Children.epub', makeEpub('Atlas', { fxl: true, subject: 'Children picture book' }))
  assert.equal((await openBook(fxlBook, 'id')).volume.kind, 'book')

  const pdfBook = await put('b/Manual.pdf', makeClassicPdf(1, { title: 'Field Guide' }))
  assert.equal((await openBook(pdfBook, 'id')).volume.kind, 'book')

  const pdfManga = await put('b/Manga.pdf', makeClassicPdf(1, { title: 'Shonen', r2l: true }))
  assert.equal((await openBook(pdfManga, 'id')).volume.kind, 'comic')

  const pdfKcc = await put('b/Kcc.pdf', makeClassicPdf(1, { title: 'Vol 1', creator: 'Kindle Comic Converter' }))
  assert.equal((await openBook(pdfKcc, 'id')).volume.kind, 'comic')

  const pdfInComicDir = await put('Comics/Strip.pdf', makeClassicPdf(1, { title: 'Sunday Strip' }))
  assert.equal((await openBook(pdfInComicDir, 'id')).volume.kind, 'comic')
})

test('user can change volume kind via setKind and POST /api/comics/kind without modifying original file, and choice persists', async () => {
  const lib = join(root, 'shelf-kind')
  const data = join(root, 'data-kind')
  const pdfPath = await put('shelf-kind/Hybrid.pdf', makeClassicPdf(1, { title: 'Art Book' }))
  await put('shelf-kind/Story.epub', makeEpub('Story'))
  await mkdir(lib, { recursive: true })
  await copyFile(join(FIXTURES, 'rar5-comp.cbr'), join(lib, 'Vol 1.cbr'))
  const pdfHash = createHash('sha256').update(await readFile(pdfPath)).digest('hex')

  const comics = await openComics({ data })
  await comics.setFolders([lib])
  await comics.settled()
  const pdfVol = comics.volumes.find((v) => v.title === 'Art Book')
  const cbrVol = comics.volumes.find((v) => v.series === 'Fixture')
  assert.ok(pdfVol && cbrVol)
  assert.equal(pdfVol.kind, 'book')
  assert.equal(pdfVol.book, true)
  assert.equal(cbrVol.kind, 'comic')

  // Change PDF from book -> comic over HTTP API
  const app = createApp({ albums: [], cover: async () => null, tracks: () => [], audio: async () => null }, { comics })
  const { base, close } = await listening(app)
  try {
    const res = await fetch(`${base}/api/comics/kind`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: base },
      body: JSON.stringify({ id: pdfVol.id, kind: 'comic' })
    })
    assert.equal(res.status, 200)
    const body = await res.json()
    const updated = body.shelf.find((/** @type {any} */ v) => v.id === pdfVol.id)
    assert.equal(updated.kind, 'comic')
    assert.equal(updated.book, undefined)

    // Invalid kind rejected cleanly with 400
    const bad = await fetch(`${base}/api/comics/kind`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: base },
      body: JSON.stringify({ id: pdfVol.id, kind: 'magazine' })
    })
    assert.equal(bad.status, 400)
  } finally {
    close()
  }

  // Original file was NEVER touched
  assert.equal(createHash('sha256').update(await readFile(pdfPath)).digest('hex'), pdfHash)

  // Reopen shelf from disk: override persists across restarts and refreshes!
  const reopened = await openComics({ data })
  await reopened.refresh()
  await reopened.settled()
  const afterRestart = reopened.volumes.find((v) => v.id === pdfVol.id)
  assert.equal(afterRestart?.kind, 'comic')

  // Resetting with null restores the file's detected default ('book')
  assert.equal(await reopened.setKind(pdfVol.id, null), true)
  assert.equal(reopened.volumes.find((v) => v.id === pdfVol.id)?.kind, 'book')
})

test('Android bundle exposes volume kind defaults cleanly', async () => {
  const outfile = join(root, 'kind-phone.mjs')
  const phone = await phoneBundle(outfile)
  await put('ph/A.cbz', zipOf([['01.jpg', jpg]]))
  await put('ph/B.epub', makeEpub('Novel'))
  await put('ph/C.pdf', makeClassicPdf(1, { title: 'Atlas' }))

  lookAt(phone, root)

  assert.equal((await phone.openBook('/ph/A.cbz', '1')).volume.kind, 'comic')
  assert.equal((await phone.openBook('/ph/B.epub', '2')).volume.kind, 'book')
  assert.equal((await phone.openBook('/ph/C.pdf', '3')).volume.kind, 'book')
})
