// Volume kind ('comic' | 'book') contract tests: format defaults, sensible PDF & fixed-layout EPUB heuristics,
// user overrides via setKind and POST /api/comics/kind persisted without modifying original files, and Android parity.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { copyFile, mkdir, mkdtemp, open, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { after, before, test } from 'node:test'
import { fileURLToPath, pathToFileURL } from 'node:url'
import sharp from 'sharp'
import { bundleLibrary } from '../android/web/build.mjs'
import { createApp } from '../server/app.mjs'
import { openComics } from '../server/library/comics/shelf.mjs'
import { openBook } from '../server/library/comics/volume.mjs'
import { zipOf } from '../tools/reader/zip.mjs'

const HERE = fileURLToPath(new URL('.', import.meta.url))
const FIXTURES = join(HERE, 'fixtures', 'archives')

/** @type {string} */
let root
/** @type {Buffer} */
let jpg
before(async () => {
  root = await mkdtemp(join(tmpdir(), 'shelfworn-kind-'))
  jpg = await sharp({ create: { width: 48, height: 72, channels: 3, background: '#d0b898' } }).jpeg().toBuffer()
})
after(() => rm(root, { recursive: true, force: true }))

/** @param {string} rel @param {Buffer | string} bytes */
async function put(rel, bytes) {
  const p = join(root, rel)
  await mkdir(dirname(p), { recursive: true })
  await writeFile(p, bytes)
  return p
}

/** @param {string} title @param {{ r2l?: boolean, creator?: string, subject?: string }} [opts] */
function makePdf(title, { r2l = false, creator = '', subject = '' } = {}) {
  const objs = [
    `<< /Type /Catalog /Pages 2 0 R${r2l ? ' /ViewerPreferences << /Direction /R2L >>' : ''} >>`,
    '<< /Type /Pages /Kids [4 0 R] /Count 1 >>',
    `<< /Title (${title})${creator ? ` /Creator (${creator})` : ''}${subject ? ` /Subject (${subject})` : ''} >>`,
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 400 600] >>'
  ]
  const chunks = ['%PDF-1.4\n']
  const offs = [0]
  let len = chunks[0].length
  objs.forEach((b, i) => {
    offs.push(len)
    const s = `${i + 1} 0 obj\n${b}\nendobj\n`
    chunks.push(s)
    len += s.length
  })
  let xref = `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`
  for (let i = 1; i <= objs.length; i++) xref += `${String(offs[i]).padStart(10, '0')} 00000 n \n`
  xref += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R /Info 3 0 R >>\nstartxref\n${len}\n%%EOF\n`
  chunks.push(xref)
  return Buffer.from(chunks.join(''), 'latin1')
}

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

/** Minimal POSIX tar with one image. */
function makeTar() {
  const hdr = Buffer.alloc(512)
  hdr.write('01.jpg', 0, 'latin1')
  hdr.write('0000644\0', 100, 'latin1')
  hdr.write(`${jpg.length.toString(8).padStart(11, '0')}\0`, 124, 'latin1')
  hdr.write('0', 156, 'latin1')
  hdr.write('ustar\0', 257, 'latin1')
  hdr.write('00', 263, 'latin1')
  hdr.fill(0x20, 148, 156)
  let sum = 0
  for (let i = 0; i < 512; i++) sum += hdr[i]
  hdr.write(`${sum.toString(8).padStart(6, '0')}\0 `, 148, 'latin1')
  const pad = Buffer.alloc(Math.ceil(jpg.length / 512) * 512)
  jpg.copy(pad)
  return Buffer.concat([hdr, pad, Buffer.alloc(1024)])
}

test('default kind assigns comic to comic formats, book to reflowable EPUB, and sensible defaults to PDF and fixed-layout EPUB', async () => {
  const cbz = await put('a/Issue 1.cbz', zipOf([['01.jpg', jpg]]))
  const zip = await put('a/Issue 2.zip', zipOf([['01.jpg', jpg]]))
  const cbt = await put('a/Issue 3.cbt', makeTar())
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

  const pdfBook = await put('b/Manual.pdf', makePdf('Field Guide'))
  assert.equal((await openBook(pdfBook, 'id')).volume.kind, 'book')

  const pdfManga = await put('b/Manga.pdf', makePdf('Shonen', { r2l: true }))
  assert.equal((await openBook(pdfManga, 'id')).volume.kind, 'comic')

  const pdfKcc = await put('b/Kcc.pdf', makePdf('Vol 1', { creator: 'Kindle Comic Converter' }))
  assert.equal((await openBook(pdfKcc, 'id')).volume.kind, 'comic')

  const pdfInComicDir = await put('Comics/Strip.pdf', makePdf('Sunday Strip'))
  assert.equal((await openBook(pdfInComicDir, 'id')).volume.kind, 'comic')
})

test('user can change volume kind via setKind and POST /api/comics/kind without modifying original file, and choice persists', async () => {
  const lib = join(root, 'shelf-kind')
  const data = join(root, 'data-kind')
  const pdfPath = await put('shelf-kind/Hybrid.pdf', makePdf('Art Book'))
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
  await new Promise((r) => app.listen(0, '127.0.0.1', () => r(null)))
  const base = `http://127.0.0.1:${/** @type {import('node:net').AddressInfo} */ (app.address()).port}`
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
    app.close()
    app.closeAllConnections()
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
  await bundleLibrary(join(HERE, 'fixtures/comics-library.js'), outfile)
  /** @type {typeof import('./fixtures/comics-library.js')} */
  const phone = await import(pathToFileURL(outfile).href)
  await put('ph/A.cbz', zipOf([['01.jpg', jpg]]))
  await put('ph/B.epub', makeEpub('Novel'))
  await put('ph/C.pdf', makePdf('Atlas'))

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

  assert.equal((await phone.openBook('/ph/A.cbz', '1')).volume.kind, 'comic')
  assert.equal((await phone.openBook('/ph/B.epub', '2')).volume.kind, 'book')
  assert.equal((await phone.openBook('/ph/C.pdf', '3')).volume.kind, 'book')
})
