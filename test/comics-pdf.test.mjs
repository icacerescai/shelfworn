// PDF support: range-based inspection (classic xref and compressed XRef/ObjStm), encryption refusal, damaged files,
// server range endpoint, and Android bundle compatibility.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, open, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { after, before, test } from 'node:test'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { deflateSync } from 'node:zlib'
import { bundleLibrary } from '../android/web/build.mjs'
import { createApp } from '../server/app.mjs'
import { openComics } from '../server/library/comics/shelf.mjs'
import { openBook } from '../server/library/comics/volume.mjs'
import { MAX_PDF_RANGE, readChunkedRange } from '../src/reader/pdf-pages.js'

const HERE = fileURLToPath(new URL('.', import.meta.url))
/** @type {string} */
let root
before(async () => { root = await mkdtemp(join(tmpdir(), 'shelfworn-pdf-')) })
after(() => rm(root, { recursive: true, force: true }))

/** @param {string} rel @param {Buffer | string} bytes */
async function put(rel, bytes) {
  const p = join(root, rel)
  await mkdir(dirname(p), { recursive: true })
  await writeFile(p, bytes)
  return p
}

/**
 * Generates a valid multi-page classic-xref PDF in pure JS with optional Info metadata, ViewerPreferences, and Encrypt flag.
 * @param {number} pageCount
 * @param {{ title?: string, author?: string, year?: number, r2l?: boolean, encrypt?: boolean, padBytes?: number }} [opts]
 */
function makeClassicPdf(pageCount, { title = '', author = '', year, r2l = false, encrypt = false, padBytes = 0 } = {}) {
  /** @type {string[]} */
  const chunks = ['%PDF-1.4\n%\xff\xff\xff\xff\n']
  /** @type {number[]} */
  const offsets = [0]
  let len = Buffer.byteLength(chunks[0], 'latin1')
  const addObj = (/** @type {string} */ body) => {
    const id = offsets.length
    offsets.push(len)
    const str = `${id} 0 obj\n${body}\nendobj\n`
    chunks.push(str)
    len += Buffer.byteLength(str, 'latin1')
    return id
  }
  const vp = r2l ? ' /ViewerPreferences << /Direction /R2L >>' : ''
  addObj(`<< /Type /Catalog /Pages 2 0 R${vp} >>`) // 1
  const kids = Array.from({ length: pageCount }, (_, i) => `${i + 4} 0 R`).join(' ')
  addObj(`<< /Type /Pages /Kids [${kids}] /Count ${pageCount} >>`) // 2
  const infoParts = [
    title ? `/Title (${title})` : '',
    author ? `/Author (${author})` : '',
    year ? `/CreationDate (D:${year}0101000000Z)` : ''
  ].filter(Boolean).join(' ')
  addObj(`<< ${infoParts} >>`) // 3
  for (let i = 0; i < pageCount; i++) {
    addObj(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] >>`)
  }
  if (padBytes > 0) {
    const pad = `%${'x'.repeat(padBytes)}\n`
    chunks.push(pad)
    len += pad.length
  }
  const xrefOff = len
  const lines = [`xref\n0 ${offsets.length}\n0000000000 65535 f \n`]
  for (let i = 1; i < offsets.length; i++) lines.push(`${String(offsets[i]).padStart(10, '0')} 00000 n \n`)
  const enc = encrypt ? ' /Encrypt << /Filter /Standard /V 2 /R 3 >>' : ''
  lines.push(`trailer\n<< /Size ${offsets.length} /Root 1 0 R /Info 3 0 R${enc} >>\nstartxref\n${xrefOff}\n%%EOF\n`)
  chunks.push(lines.join(''))
  return Buffer.from(chunks.join(''), 'latin1')
}

/** Generates a PDF 1.5 compressed /XRef + /ObjStm file in pure JS (exercises FlateDecode + object stream parsing). */
function makeCompressedXrefPdf(pageCount = 120) {
  const parts = [Buffer.from('%PDF-1.5\n%\xe2\xe3\xcf\xd3\n', 'latin1')]
  let pos = parts[0].length
  // Object 1: /ObjStm containing objects 2 (Catalog), 3 (Pages), 4 (Info)
  const o2 = '<< /Type /Catalog /Pages 3 0 R /ViewerPreferences << /Direction /L2R >> >>'
  const o3 = `<< /Type /Pages /Count ${pageCount} /Kids [] >>`
  const o4 = '<< /Title <FEFF005300680065006C006600200042006F006F006B> /Author (Ana Ruiz) /CreationDate (D:20240501) >>'
  const header = `2 0 3 ${o2.length + 1} 4 ${o2.length + o3.length + 2} `
  const payload = Buffer.from(`${header}${o2} ${o3} ${o4}`, 'latin1')
  const compressed = deflateSync(payload)
  const obj1Off = pos
  const obj1Head = Buffer.from(`1 0 obj\n<< /Type /ObjStm /N 3 /First ${header.length} /Filter /FlateDecode /Length ${compressed.length} >>\nstream\n`, 'latin1')
  const obj1Tail = Buffer.from('\nendstream\nendobj\n', 'latin1')
  parts.push(obj1Head, compressed, obj1Tail)
  pos += obj1Head.length + compressed.length + obj1Tail.length

  // Object 5: /XRef stream with W [1 4 1]
  const xrefOff = pos
  const rows = Buffer.alloc(6 * 6)
  const writeRow = (/** @type {number} */ idx, /** @type {number} */ t, /** @type {number} */ f2, /** @type {number} */ f3) => {
    rows[idx * 6] = t
    rows.writeUInt32BE(f2, idx * 6 + 1)
    rows[idx * 6 + 5] = f3
  }
  writeRow(0, 0, 0, 255)
  writeRow(1, 1, obj1Off, 0)
  writeRow(2, 2, 1, 0)
  writeRow(3, 2, 1, 1)
  writeRow(4, 2, 1, 2)
  writeRow(5, 1, xrefOff, 0)
  const xrefPacked = deflateSync(rows)
  const obj5 = Buffer.concat([
    Buffer.from(`5 0 obj\n<< /Type /XRef /Size 6 /W [1 4 1] /Root 2 0 R /Info 4 0 R /Filter /FlateDecode /Length ${xrefPacked.length} >>\nstream\n`, 'latin1'),
    xrefPacked,
    Buffer.from(`\nendstream\nendobj\nstartxref\n${xrefOff}\n%%EOF\n`, 'latin1')
  ])
  parts.push(obj5)
  return Buffer.concat(parts)
}

test('PDF inspector reads classic xref and PDF 1.5 compressed XRef/ObjStm metadata, pages, and direction', async () => {
  const classic = await put('Novel.pdf', makeClassicPdf(250, { title: 'The Long Walk', author: 'J. Doe', year: 2021, r2l: true }))
  const hashBefore = createHash('sha256').update(await readFile(classic)).digest('hex')
  const b1 = await openBook(classic, 'p1')
  assert.deepEqual([b1.format, b1.mode, b1.kind, b1.book, b1.volume.pages, b1.volume.title, b1.volume.author, b1.volume.year, b1.volume.rtl], ['pdf', 'pdf', 'comic', false, 250, 'The Long Walk', 'J. Doe', 2021, true])
  assert.equal(createHash('sha256').update(await readFile(classic)).digest('hex'), hashBefore, 'original PDF is untouched')

  const modern = await put('Modern.pdf', makeCompressedXrefPdf(120))
  const b2 = await openBook(modern, 'p2')
  assert.deepEqual([b2.format, b2.mode, b2.kind, b2.book, b2.volume.pages, b2.volume.title, b2.volume.author, b2.volume.year, b2.volume.rtl], ['pdf', 'pdf', 'book', true, 120, 'Shelf Book', 'Ana Ruiz', 2024, false])
})

test('encrypted and damaged PDFs are refused cleanly without decrypting', async () => {
  const enc = await put('Locked.pdf', makeClassicPdf(10, { encrypt: true }))
  await assert.rejects(openBook(enc, 'e'), { name: 'ComicError', code: 'encrypted' })

  const empty = await put('Zero.pdf', makeClassicPdf(0))
  await assert.rejects(openBook(empty, 'z'), { name: 'ComicError', code: 'no_pages' })

  const corrupt = await put('Broken.pdf', '%PDF-1.4\nnot a valid pdf at all')
  await assert.rejects(openBook(corrupt, 'c'), { name: 'ComicError', code: 'invalid_pdf' })

  const huge = await put('TooMany.pdf', makeCompressedXrefPdf(25000))
  await assert.rejects(openBook(huge, 'h'), { name: 'ComicError', code: 'too_many_entries' })
})

/**
 * Its table of objects as an old Acrobat wrote it, whose lines before the objects end in a carriage return alone, and which
 * from the object `from` on says each is 512 bytes before where it is. @param {Buffer} file @param {number} from
 */
function damaged(file, from) {
  const text = file.toString('latin1')
  const table = text.lastIndexOf('\nxref\n') + 1
  let n = 0
  return Buffer.from(text.slice(0, table) + text.slice(table)
    .replace(/^xref\n(\d+ \d+)\n(.*)\n/, 'xref\r$1 \r$2\r\n')
    .replace(/^(\d{10})(?= \d{5} n)/gm, (at) => (++n < from ? at : String(Math.max(0, Number(at) - 512)).padStart(10, '0'))), 'latin1')
}

test('a PDF whose table of objects ends its lines in a carriage return, and is wrong for some of its pages, has all its pages', async () => {
  const file = await put('Damaged.pdf', damaged(makeClassicPdf(40, { title: 'Old Patterns', author: 'Nobody' }), 30))
  const { volume } = await openBook(file, 'd')
  assert.deepEqual([volume.pages, volume.title, volume.author], [40, 'Old Patterns', 'Nobody'])
})

/** The same PDF once more after itself, as a program that adds to the end leaves it: all its objects anew, and what the last trailer says is what counts. @param {Buffer} was @param {Buffer} now */
function revised(was, now) {
  const text = now.toString('latin1')
  const moved = text.slice(0, text.lastIndexOf('startxref'))
    .replace(/^(\d{10}) (\d{5} n)/gm, (_, at, rest) => `${String(Number(at) + was.length).padStart(10, '0')} ${rest}`)
    .replace(/trailer\s*<</, (all) => `${all} /Prev ${/startxref\s+(\d+)\s+%%EOF\s*$/.exec(was.toString('latin1'))?.[1]}`)
  return Buffer.concat([was, Buffer.from(`${moved}startxref\n${Number(/startxref\s+(\d+)\s+%%EOF\s*$/.exec(text)?.[1]) + was.length}\n%%EOF\n`, 'latin1')])
}

test('a PDF that was locked in an earlier revision and is not in its last one opens, and the other way it does not', async () => {
  const [open, locked] = [makeClassicPdf(3, { title: 'Free now' }), makeClassicPdf(3, { encrypt: true })]
  const free = await openBook(await put('Freed.pdf', revised(locked, open)), 'f')
  assert.deepEqual([free.volume.pages, free.volume.title], [3, 'Free now'])
  await assert.rejects(openBook(await put('Relocked.pdf', revised(open, locked)), 'r'), { code: 'encrypted' })
})

test('shelf indexes PDFs, counts encrypted PDFs as protected, and server serves bounded byte ranges', async () => {
  const dir = join(root, 'lib')
  const pdfBytes = makeClassicPdf(40, { title: 'Pocket Atlas', author: 'M. Silva', year: 2025 })
  await put('lib/Pocket Atlas.pdf', pdfBytes)
  await put('lib/Protected.pdf', makeClassicPdf(5, { encrypt: true }))

  const comics = await openComics({ data: join(root, 'data') })
  await comics.setFolders([dir])
  await comics.settled()
  assert.equal(comics.volumes.length, 1)
  assert.deepEqual([comics.volumes[0].mode, comics.volumes[0].book, comics.volumes[0].pages, comics.volumes[0].title], ['pdf', true, 40, 'Pocket Atlas'])
  assert.equal(comics.status().folders[0].protected, 1)

  const collection = { albums: [], cover: async () => null, tracks: () => [], audio: async () => null }
  const app = createApp(collection, { comics })
  await new Promise((done) => app.listen(0, '127.0.0.1', () => done(null)))
  const base = `http://127.0.0.1:${/** @type {import('node:net').AddressInfo} */ (app.address()).port}`
  try {
    const id = comics.volumes[0].id
    const res = await fetch(`${base}/api/comic-range/${id}?from=0&length=64`)
    assert.equal(res.status, 200)
    assert.equal(Number(res.headers.get('x-size')), pdfBytes.length)
    assert.deepEqual(Buffer.from(await res.arrayBuffer()), pdfBytes.subarray(0, 64))
    assert.equal((await fetch(`${base}/api/comic-range/${id}?from=0&length=${3 << 20}`)).status, 404)
    assert.equal((await fetch(`${base}/api/comic-range/unknown?from=0&length=16`)).status, 404)
  } finally {
    app.close()
    app.closeAllConnections()
  }
})

test('Android bundle inspects a large padded PDF strictly by range without reading the middle', async () => {
  const outfile = join(root, 'pdf-phone.mjs')
  await bundleLibrary(join(HERE, 'fixtures/comics-library.js'), outfile)
  /** @type {typeof import('./fixtures/comics-library.js')} */
  const phone = await import(pathToFileURL(outfile).href)

  await put('p/padded.pdf', makeClassicPdf(30, { title: 'Range Only', padBytes: 600 * 1024 }))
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
  const b = await phone.openBook('/p/padded.pdf', 'id')
  assert.deepEqual([b.format, b.mode, b.volume.pages, b.volume.title], ['pdf', 'pdf', 30, 'Range Only'])
  assert.ok(asked < 220000, `PDF range scan should skip 600KB body, read ${asked} bytes`)
})

test('on Android a file that is read in pieces is not read from its start again for each', async () => {
  const outfile = join(root, 'pieces-phone.mjs')
  await bundleLibrary(join(HERE, 'fixtures/comics-library.js'), outfile)
  /** @type {typeof import('./fixtures/comics-library.js')} */
  const phone = await import(pathToFileURL(outfile).href)
  const files = /** @type {Record<string, Uint8Array>} */ ({ '/m/large.pdf': new Uint8Array(1 << 20).map((_, i) => i % 251), '/m/small.pdf': new Uint8Array(100).fill(7) })
  /** @type {string[]} */
  let asked = []
  const none = async () => { throw new Error('not asked for here') }
  phone.use({ store: { get: none, put: none, move: none, remove: none }, music: { stat: none, list: none, async read(at, from, length) {
    asked.push(`${at} ${from}`)
    if (!files[at]) throw phone.trouble('ENOENT', at)
    return { bytes: files[at].slice(from, from + length), size: files[at].length }
  } } })
  /** As the shelf reads a piece of a PDF. @param {string} at @param {number} from @param {number} length */
  const piece = async (at, from, length) => {
    const file = await phone.open(at)
    const { size } = await file.stat()
    const into = new Uint8Array(length)
    const { bytesRead } = await file.read(into, 0, length, from)
    await file.close()
    return { size, bytes: into.subarray(0, bytesRead) }
  }
  for (const from of [900000, 400000, 100000, 10, (1 << 20) - 5]) assert.deepEqual(await piece('/m/large.pdf', from, 1000), { size: 1 << 20, bytes: files['/m/large.pdf'].slice(from, from + 1000) })
  assert.deepEqual(asked, ['/m/large.pdf 0', '/m/large.pdf 900000', '/m/large.pdf 400000', '/m/large.pdf 100000', '/m/large.pdf 0', `/m/large.pdf ${(1 << 20) - 5}`])
  // Another file is another one, however soon.
  assert.deepEqual(await piece('/m/small.pdf', 0, 1000), { size: 100, bytes: files['/m/small.pdf'] })
  assert.equal((await piece('/m/large.pdf', 0, 10)).size, 1 << 20)
  asked = []
  await assert.rejects(piece('/m/gone.pdf', 0, 10), { code: 'ENOENT' })
})

test('PDF with a page stream over 2 MiB is read cleanly in bounded chunks through /api/comic-range', async () => {
  // Build a valid PDF containing a single page whose content stream exceeds 2 MiB (2.5 MiB),
  // matching the real-world large-stream PDF case where pdf.js asks RangeTransport for > 2 MiB at once.
  const streamLen = (2 << 20) + (512 << 10) // 2.5 MiB
  const payload = `%${'A'.repeat(streamLen - 2)}\n`
  const objs = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 400 600] /Contents 4 0 R >>',
    `<< /Length ${payload.length} >>\nstream\n${payload}endstream`
  ]
  const parts = [Buffer.from('%PDF-1.4\n', 'latin1')]
  const offsets = [0]
  let pos = parts[0].length
  objs.forEach((body, i) => {
    offsets.push(pos)
    const buf = Buffer.from(`${i + 1} 0 obj\n${body}\nendobj\n`, 'latin1')
    parts.push(buf)
    pos += buf.length
  })
  const streamObjStart = offsets[4]
  const streamObjEnd = pos
  let xref = `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`
  for (let i = 1; i <= objs.length; i++) xref += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`
  xref += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${pos}\n%%EOF\n`
  parts.push(Buffer.from(xref, 'latin1'))
  const pdfBytes = Buffer.concat(parts)

  const dir = join(root, 'big-stream-pdf')
  await put('big-stream-pdf/BigStream.pdf', pdfBytes)
  const comics = await openComics({ data: join(root, 'big-stream-data') })
  await comics.setFolders([dir])
  await comics.settled()
  assert.equal(comics.volumes.length, 1)
  const id = comics.volumes[0].id

  const app = createApp({ albums: [], cover: async () => null, tracks: () => [], audio: async () => null }, { comics })
  await new Promise((done) => app.listen(0, '127.0.0.1', () => done(null)))
  const base = `http://127.0.0.1:${/** @type {import('node:net').AddressInfo} */ (app.address()).port}`
  try {
    const reqLen = streamObjEnd - streamObjStart
    assert.ok(reqLen > (2 << 20), 'page stream object must exceed the 2 MiB single-request cap')

    // Without chunking, a single > 2 MiB range request is rejected by /api/comic-range/:id.
    const unchunked = await fetch(`${base}/api/comic-range/${id}?from=${streamObjStart}&length=${reqLen}`)
    assert.equal(unchunked.status, 404)

    // With readChunkedRange (used by RangeTransport), the > 2 MiB stream succeeds in <= 1 MiB sub-requests.
    let subReqs = 0
    let maxAsked = 0
    const got = await readChunkedRange(async (from, length) => {
      subReqs++
      maxAsked = Math.max(maxAsked, length)
      const res = await fetch(`${base}/api/comic-range/${id}?from=${from}&length=${length}`)
      assert.equal(res.status, 200)
      return { bytes: new Uint8Array(await res.arrayBuffer()) }
    }, pdfBytes.length, streamObjStart, streamObjEnd)

    assert.equal(got.length, reqLen)
    assert.ok(subReqs >= 3 && maxAsked <= MAX_PDF_RANGE, `expected >=3 bounded sub-requests, got ${subReqs} (max ${maxAsked})`)
    assert.deepEqual(Buffer.from(got), pdfBytes.subarray(streamObjStart, streamObjEnd))
  } finally {
    app.close()
    app.closeAllConnections()
  }
})
