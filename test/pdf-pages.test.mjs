// The pages of a PDF, drawn by the real pdf.js here in Node, when a part of the file does not come: the page says so, and
// it is there once the parts come again.
import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import { afterEach, before, test } from 'node:test'
import { promises as disk } from 'node:fs'
import { createCanvas } from '@napi-rs/canvas'
import { createPdfSession, renderSinglePdfPage } from '../src/reader/pdf-pages.js'

registerHooks({
  resolve: (what, context, next) => next(what.startsWith('/src/') ? new URL(`..${what}`, import.meta.url).href : what.replace(/^\/vendor\/pdfjs\//, 'pdfjs-dist/legacy/'), context)
})

const PAGES = 300
/** The page whose drawing is far from everything else in the file: opening it, or drawing another, does not bring it. */
const FAR = 200
/** @param {number} [wrong] from this page on, and for thirty, the table of objects says each is 512 bytes before where it is: pdf.js looks at the last page by itself, and not at these @param {number} [pages] @param {number} [between] bytes from each page to the next */
function madeUpPdf(wrong = Infinity, pages = PAGES, between = 0) {
  let text = '%PDF-1.4\n'
  /** @type {number[]} */
  const at = []
  const add = (/** @type {string} */ body) => { text += `${at.push(text.length)} 0 obj\n${body}\nendobj\n` }
  add('<< /Type /Catalog /Pages 2 0 R >>')
  add(`<< /Type /Pages /Kids [${Array.from({ length: pages }, (_, i) => `${i + 3} 0 R`).join(' ')}] /Count ${pages} >>`)
  for (let i = 0; i < pages; i++) {
    add(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 60 80]${i === FAR ? ` /Contents ${pages + 4} 0 R` : ''} >>`)
    if (between) text += `%${'x'.repeat(between)}\n`
  }
  // What is read is read in pieces of 64 KiB.
  const apart = ' '.repeat(200000)
  for (let i = 0; i < 3; i++) add(`<< /Length ${apart.length} >>\nstream\n${apart}\nendstream`)
  const table = text.length
  text += `xref\n0 ${at.length + 1}\n0000000000 65535 f \n${at.map((n, i) => `${String(i >= wrong + 2 && i < wrong + 32 ? n - 512 : n).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${at.length + 1} /Root 1 0 R >>\nstartxref\n${table}\n%%EOF\n`
  return Buffer.from(text, 'latin1')
}
const SOUND = madeUpPdf()
let file = SOUND

/** What becomes of a request for a part of the file. @type {(from: number, length: number) => Response} */
let answer
const whole = (/** @type {number} */ from, /** @type {number} */ length) => new Response(file.subarray(from, from + length), { headers: { 'x-size': String(file.length) } })
const busy = () => new Response('', { status: 503 })
const short = (/** @type {number} */ from, /** @type {number} */ length) => whole(from, length >> 1)
/** Only the parts past the first one are lost. @param {typeof answer} lost @returns {typeof answer} */
const later = (lost) => (from, length) => (from ? lost : whole)(from, length)

before(() => {
  // Here its worker is in this same thread, and what it was at when it is told to stop is nobody's. Of an object that is not
  // where the table says it tells who asked, and once more nobody.
  const told = process.listeners('unhandledRejection')
  process.removeAllListeners('unhandledRejection')
  process.on('unhandledRejection', (error, of) => {
    if (!(error instanceof Error && (error.message === 'Worker was terminated' || error.name === 'XRefEntryException'))) for (const tell of told) tell(error, of)
  })
  Object.assign(globalThis, {
    fetch: async (/** @type {string} */ url) => {
      const asked = new URL(url, 'http://here').searchParams
      if (asked.get('from') === '0') openings++
      return answer(Number(asked.get('from')), Number(asked.get('length')))
    },
    OffscreenCanvas: function (/** @type {number} */ width, /** @type {number} */ height) {
      const canvas = createCanvas(width, height)
      return { width, height, getContext: () => canvas.getContext('2d'), convertToBlob: async () => new Blob([new Uint8Array(await canvas.encode('png'))]) }
    }
  })
})
/** @type {ReturnType<typeof createPdfSession> | null} */
let session = null
afterEach(async () => {
  await session?.close()
  session = null
  file = SOUND
})
const open = () => (session = createPdfSession({ id: 'made-up', pages: PAGES }, true))
/** How many times it was opened: each begins at the start of the file. */
let openings = 0
/** What comes of it, or that nothing does. @param {Promise<unknown>} asked @param {number} [ms] */
const comes = (asked, ms = 5000) => {
  /** @type {NodeJS.Timeout | undefined} */
  let late
  // The timer that is left would keep the process for as long as it still has to run.
  return Promise.race([asked.then(() => 'a page', () => 'no page'), new Promise((resolve) => { late = setTimeout(resolve, ms, 'nothing, ever') })]).finally(() => clearTimeout(late))
}

for (const [what, lost] of /** @type {const} */ ([['does not come', busy], ['comes cut short', short]])) {
  test(`a page of a PDF fails when a part of it ${what}, and is there when asked for again`, { timeout: 60000 }, async () => {
    answer = whole
    const pdf = open()
    assert.equal(await comes(pdf.picture(0)), 'a page')
    answer = lost
    assert.equal(await comes(pdf.picture(FAR)), 'no page')
    answer = whole
    assert.equal(await comes(pdf.picture(FAR)), 'a page')
    const before = openings
    assert.equal(await comes(pdf.picture(1)), 'a page', 'and those after it')
    assert.equal(await comes(pdf.picture(PAGES)), 'no page', 'there is no such page')
    assert.equal(await comes(pdf.picture(2)), 'a page')
    assert.equal(openings, before, 'what is wrong with a page is no reason to open the file again')
  })
  test(`a PDF can be opened again after a part of it ${what}`, { timeout: 60000 }, async () => {
    for (const how of [lost, later(lost)]) {
      const pdf = open()
      answer = how
      assert.equal(await comes(pdf.picture(0)), 'no page')
      answer = whole
      assert.equal(await comes(pdf.picture(0)), 'a page')
      await pdf.close()
    }
  })
  test(`a cover of a PDF fails when a part of it ${what}`, { timeout: 60000 }, async () => {
    answer = later(lost)
    assert.equal(await comes(renderSinglePdfPage('made-up', 0)), 'no page')
    answer = whole
    assert.equal(await comes(renderSinglePdfPage('made-up', 0)), 'a page')
  })
}

test('the letters of a Japanese PDF that only names its font are drawn, from what the program carries', { timeout: 60000 }, async () => {
  const text = (/** @type {string} */ encoding, /** @type {string} */ hex) => {
    const drawn = `BT /F 24 Tf 20 100 Td <${hex}> Tj ET`
    return Buffer.from(['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>', '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] /Contents 4 0 R /Resources << /Font << /F 5 0 R >> >> >>',
      `<< /Length ${drawn.length} >>\nstream\n${drawn}\nendstream`, `<< /Type /Font /Subtype /Type0 /BaseFont /Made-Up /Encoding /${encoding} /DescendantFonts [6 0 R] >>`,
      '<< /Type /Font /Subtype /CIDFontType0 /BaseFont /Made-Up /CIDSystemInfo << /Registry (Adobe) /Ordering (Japan1) /Supplement 2 >> /FontDescriptor 7 0 R >>',
      '<< /Type /FontDescriptor /FontName /Made-Up /Flags 4 /FontBBox [0 0 1000 1000] /ItalicAngle 0 /Ascent 880 /Descent -120 /CapHeight 700 /StemV 80 >>'
    ].reduce((all, body, i) => `${all}${i + 1} 0 obj\n${body}\nendobj\n`, '%PDF-1.4\n') + 'trailer\n<< /Size 8 /Root 1 0 R >>\n%%EOF', 'latin1')
  }
  /** Here pdf.js reads its tables from the disk. Only those the installer carries are there. */
  const left = new RegExp(`^(${(await disk.readFile('electron-builder.yml', 'utf8')).match(/cmaps\/\{(.+)\}\*/)?.[1].replaceAll(',', '|')})`)
  const { readFile } = disk
  const { OffscreenCanvas: canvas } = globalThis
  let said = ''
  disk.readFile = /** @type {any} */ (async (/** @type {any} */ path, /** @type {any} */ how) => {
    const table = String(path).match(/^\/vendor\/pdfjs\/cmaps\/(.+)$/)?.[1]
    if (table && left.test(table)) throw new Error(`${table} is not carried`)
    return readFile(table ? `node_modules/pdfjs-dist/cmaps/${table}` : path, how)
  })
  globalThis.OffscreenCanvas = /** @type {any} */ (function (/** @type {number} */ width, /** @type {number} */ height) {
    const made = new canvas(width, height)
    const g = /** @type {any} */ (made.getContext('2d'))
    const fill = g.fillText.bind(g)
    g.fillText = (/** @type {string} */ letter, /** @type {number[]} */ ...at) => { said += letter; fill(letter, ...at) }
    return Object.assign(made, { getContext: () => g })
  })
  try {
    answer = whole
    for (const [encoding, hex] of [['90ms-RKSJ-H', '96e982cc918b'], ['90msp-RKSJ-V', '96e982cc918b'], ['UniJIS-UCS2-H', '591c306e7a93'], ['UniJIS-UTF16-V', '591c306e7a93']]) {
      file = text(encoding, hex)
      said = ''
      await renderSinglePdfPage('made-up', 0)
      assert.equal(said, '夜の窓', encoding)
    }
  } finally {
    disk.readFile = readFile
    globalThis.OffscreenCanvas = canvas
  }
})

test('a page of a PDF comes when nothing on the screen moves, and no picture is asked for after it', { timeout: 60000 }, async () => {
  // As a phone does it: what is on a canvas becomes a file only while pictures of the screen are being made.
  const { OffscreenCanvas: canvas } = globalThis
  let frames = 0
  /** @type {(() => void) | null} */
  let shown = null
  Object.assign(globalThis, {
    requestAnimationFrame: (/** @type {(time: number) => void} */ then) => setTimeout(() => { frames++; shown?.(); then(performance.now()) }, 5),
    OffscreenCanvas: function (/** @type {number} */ width, /** @type {number} */ height) {
      const made = new canvas(width, height)
      return Object.assign(made, { convertToBlob: () => new Promise((done) => { shown = () => done(new Blob(['a file'])) }) })
    }
  })
  try {
    answer = whole
    assert.equal(await comes(open().picture(0), 2000), 'a page')
    await new Promise((done) => setTimeout(done, 30))
    const before = frames
    await new Promise((done) => setTimeout(done, 60))
    assert.equal(frames, before, 'at rest it asks for no more')
  } finally {
    Object.assign(globalThis, { OffscreenCanvas: canvas })
    Reflect.deleteProperty(globalThis, 'requestAnimationFrame')
  }
})

test('the pages that a damaged table of objects lost are found, and the file is opened again for it only once', { timeout: 60000 }, async () => {
  answer = whole
  file = madeUpPdf(250)
  const pdf = open()
  assert.equal(await comes(pdf.picture(0)), 'a page')
  assert.equal(await comes(pdf.picture(260)), 'a page', 'one that the table lost')
  const before = openings
  for (const n of [250, 279, PAGES - 1, 1, FAR]) assert.equal(await comes(pdf.picture(n)), 'a page')
  assert.equal(openings, before)
})

test('a page of a PDF that cannot be drawn is the only one that fails', { timeout: 60000 }, async () => {
  answer = whole
  const drawing = `\n${PAGES + 4} 0 obj\n<<`
  file = Buffer.from(SOUND.toString('latin1').replace(drawing, drawing.replace('<<', ')<')), 'latin1')
  const pdf = open()
  assert.equal(await comes(pdf.picture(0)), 'a page')
  assert.equal(await comes(pdf.picture(FAR)), 'no page')
  for (const n of [FAR - 1, FAR + 1, PAGES - 1]) assert.equal(await comes(pdf.picture(n)), 'a page')
  const before = openings
  assert.equal(await comes(pdf.picture(FAR)), 'no page')
  assert.equal(await comes(pdf.picture(1)), 'a page')
  assert.equal(openings, before, 'what it lacks is looked for once')
})

test('a PDF whose pages are all broken has none to show, and not a blank one', { timeout: 60000 }, async () => {
  answer = whole
  file = Buffer.from(SOUND.toString('latin1').replace(/<< \/Type \/Page \/Parent[^\n]*/g, (page) => 'x'.repeat(page.length)), 'latin1')
  const pdf = open()
  for (const n of [0, 1, FAR]) assert.equal(await comes(pdf.picture(n)), 'no page', `page ${n + 1}`)
  assert.equal(await comes(renderSinglePdfPage('made-up', 0)), 'no page', 'the cover')
})

test('a PDF is opened once for its cover, for the page it opens at and for its reader, and that page is drawn once', { timeout: 60000 }, async () => {
  answer = whole
  const before = openings
  const pdf = open()
  const [page, cover] = await Promise.all([pdf.picture(FAR), pdf.picture(0)])
  assert.equal(await pdf.picture(FAR), page)
  assert.equal(await pdf.picture(0), cover)
  assert.equal(openings, before + 1)
  // Of those that were read since it keeps only the last few.
  for (const n of [1, 2, 3]) await pdf.picture(n)
  assert.notEqual(await pdf.picture(FAR), page)
  assert.equal(openings, before + 1)
})

// Its first page takes about 6 s, and has taken more than 40 on a runner where the other tests took up to eight times as
// long as they do. The wait is there to tell a page that never comes, so it is far above that.
const LONG = 150000
test('a PDF of more than a thousand pages in one list is read a few parts at a time, and no more of it once it is shut', { timeout: 2 * LONG + 60000 }, async () => {
  // Each page is in a piece of its own, and pdf.js asks for all of them before it gives any. Android refuses what comes after a thousand.
  file = madeUpPdf(Infinity, 1200, 66000)
  let [now, most, asked] = [0, 0, 0]
  /** @type {() => void} */
  let enough = () => {}
  const some = new Promise((resolve) => { enough = () => resolve(null) })
  const { fetch } = globalThis
  globalThis.fetch = async (url) => {
    most = Math.max(most, ++now)
    if (++asked === 40) enough()
    await new Promise((resolve) => setImmediate(resolve))
    now--
    return fetch(url)
  }
  answer = whole
  const waited = (/** @type {unknown} */ came) => `${came}, waiting for its first page: ${asked} parts asked for, of more than 1200, and ${now} of them not yet come`
  try {
    const pdf = open()
    const first = await comes(pdf.picture(0), LONG)
    assert.equal(first, 'a page', waited(first))
    assert.ok(asked > 1200, `${asked} parts`)
    assert.ok(most <= 6, `${most} at once`)
    await pdf.close()
    asked = 0
    const other = open()
    const page = comes(other.picture(0), LONG)
    await some
    const then = asked
    await other.close()
    const shut = await page
    assert.equal(shut, 'no page', waited(shut))
    await new Promise((resolve) => setTimeout(resolve, 100))
    assert.ok(asked <= then + 6, `${asked - then} parts more once it was to be shut`)
  } finally {
    globalThis.fetch = fetch
  }
})

test('the chapters of a PDF are those its file lists that lead to a page of it, with those inside each after it', async () => {
  const body = [
    '<< /Type /Catalog /Pages 2 0 R /Outlines 6 0 R /Dests << /named [4 0 R /Fit] >> >>', '<< /Type /Pages /Kids [3 0 R 4 0 R 5 0 R] /Count 3 >>',
    ...Array(3).fill('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 60 80] >>'),
    '<< /Type /Outlines /First 7 0 R /Last 11 0 R /Count 4 >>',
    '<< /Title (One) /Parent 6 0 R /Next 9 0 R /First 8 0 R /Last 8 0 R /Count 1 /Dest [3 0 R /Fit] >>', '<< /Title (  Inside\n one ) /Parent 7 0 R /Dest /named >>',
    '<< /Title (Nowhere) /Parent 6 0 R /Prev 7 0 R /Next 10 0 R /Dest (lost) >>', '<< /Title (Too far) /Parent 6 0 R /Prev 9 0 R /Next 11 0 R /Dest [70 /Fit] >>', '<< /Title (Last) /Parent 6 0 R /Prev 10 0 R /Dest [2 /Fit] >>'
  ]
  const all = async () => {
    let text = '%PDF-1.4\n'
    const at = body.map((one, i) => { const from = text.length; text += `${i + 1} 0 obj\n${one}\nendobj\n`; return from })
    const table = text.length
    file = Buffer.from(`${text}xref\n0 ${at.length + 1}\n0000000000 65535 f \n${at.map((n) => `${String(n).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${at.length + 1} /Root 1 0 R >>\nstartxref\n${table}\n%%EOF\n`, 'latin1')
    answer = whole
    const session = createPdfSession(/** @type {any} */ ({ id: 'listed' }), false)
    try { return await session.chapters() } finally { await session.close() }
  }
  try {
    assert.deepEqual(await all(), [{ title: 'One', page: 0 }, { title: 'Inside one', page: 1 }, { title: 'Last', page: 2 }])
    body[0] = '<< /Type /Catalog /Pages 2 0 R >>'
    assert.deepEqual(await all(), [], 'one that lists none')
  } finally { file = SOUND }
})
