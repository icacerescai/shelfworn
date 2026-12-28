// The pages of a PDF, drawn by the real pdf.js here in Node, when a part of the file does not come: the page says so, and
// it is there once the parts come again.
import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import { afterEach, before, test } from 'node:test'
import { createCanvas } from '@napi-rs/canvas'
import { createPdfSession, renderSinglePdfPage } from '../src/reader/pdf-pages.js'

registerHooks({
  resolve: (what, context, next) => next(what.startsWith('/vendor/pdfjs/') ? what.replace('/vendor/pdfjs/', 'pdfjs-dist/legacy/') : what, context)
})

const PAGES = 300
/** The page whose drawing is far from everything else in the file: opening it, or drawing another, does not bring it. */
const FAR = 200
/** @param {number} [wrong] from this page on, and for thirty, the table of objects says each is 512 bytes before where it is: pdf.js looks at the last page by itself, and not at these */
function madeUpPdf(wrong = Infinity) {
  let text = '%PDF-1.4\n'
  /** @type {number[]} */
  const at = []
  const add = (/** @type {string} */ body) => { text += `${at.push(text.length)} 0 obj\n${body}\nendobj\n` }
  add('<< /Type /Catalog /Pages 2 0 R >>')
  add(`<< /Type /Pages /Kids [${Array.from({ length: PAGES }, (_, i) => `${i + 3} 0 R`).join(' ')}] /Count ${PAGES} >>`)
  for (let i = 0; i < PAGES; i++) add(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 60 80]${i === FAR ? ` /Contents ${PAGES + 4} 0 R` : ''} >>`)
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
/** What comes of it, or that nothing does. @param {Promise<unknown>} asked */
const comes = (asked) => Promise.race([asked.then(() => 'a page', () => 'no page'), new Promise((resolve) => setTimeout(resolve, 5000, 'nothing, ever'))])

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
