// node web/tools/quijote.mjs <book.epub>: sets the six sample pages of Don Quijote, which are the engraving Doré made for
// the first chapter and the beginning of that chapter, one page going on from the other. The book is an EPUB with the
// text of 1605 and that engraving as images/dore-01.jpg. Without a graphics card, in the installed Chrome.
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import puppeteer from 'puppeteer-core'
import sharp from 'sharp'
import { openZipContainer } from '../../server/library/comics/zip-raw.mjs'

const [book] = process.argv.slice(2)
if (!book) throw new Error('which EPUB?')
const TO = fileURLToPath(new URL('../comics/pages/', import.meta.url))
const [WIDTH, HEIGHT, PAGES] = [1620, 2430, 6]
const [SIDE, TOP, TALL] = [165, 240, 1938]

const zip = await openZipContainer(book)
const engraving = await zip.read('OEBPS/images/dore-01.jpg')
assert.ok(engraving, 'the engraving of the first chapter')
let paragraphs = /** @type {string[]} */ ([])
for (const { name } of zip.entries.filter((e) => e.name.endsWith('.xhtml'))) {
  const text = (await zip.read(name))?.toString('utf8') ?? ''
  const from = text.indexOf('<p>En un lugar de la Mancha')
  if (from < 0) continue
  paragraphs = [...text.slice(from, text.indexOf('<h3', from)).matchAll(/<p>([^]*?)<\/p>/g)].map(([, p]) => p.replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').replace(/ —(?=\S)/g, ' —\u2060').trim())
}
assert.ok(paragraphs.length > 5, 'the first chapter')

const [first, ...others] = paragraphs
const html = `<!doctype html><html lang="es"><meta charset="utf-8"><style>
* { box-sizing: border-box; margin: 0 }
body { width: ${WIDTH}px; height: ${HEIGHT}px; overflow: hidden; background: #f8f5ec; color: #211d19; font: 50px/72px Georgia, serif }
#over, #under { position: absolute; left: 0; width: 100%; text-align: center; color: #6d655a }
#over { top: 128px; font-size: 34px; font-style: italic }
#under { bottom: 104px; font-size: 38px }
#text { position: absolute; left: ${SIDE}px; top: ${TOP}px; width: ${WIDTH - SIDE * 2}px; height: ${TALL}px; overflow: hidden }
#flow { height: 100%; columns: ${WIDTH - SIDE * 2}px 1; column-gap: ${SIDE * 2}px; column-fill: auto; orphans: 2; widows: 2 }
h1 { font-size: 40px; font-weight: normal; letter-spacing: .16em; line-height: 72px; text-align: center; text-transform: uppercase; padding-top: 72px }
h2 { font-size: 46px; font-weight: normal; font-style: italic; line-height: 72px; text-align: center; padding: 36px 60px 108px }
p { text-align: justify; hyphens: auto; text-indent: 1.4em }
p.first { text-indent: 0 }
p.first::first-letter { float: left; font-size: 194px; line-height: 144px; padding: 14px 14px 0 0; color: #8a3427 }
</style><div id="over"></div><div id="text"><div id="flow"><h1>Capítulo primero</h1><h2>Que trata de la condición y ejercicio del famoso hidalgo don Quijote de la Mancha</h2><p class="first">${first}</p>${others.map((p) => `<p>${p}</p>`).join('')}</div></div><div id="under"></div></html>`

const save = (/** @type {number} */ n, /** @type {import("sharp").Sharp} */ picture) => picture.webp({ quality: 82, effort: 6 }).toFile(join(TO, `book-don-quijote-${n}.webp`))
// The engraving, on the same paper, over the line that says whose it is.
const plate = await sharp(engraving).greyscale().normalise().resize({ width: 1380 }).tint('#e9e2d2').toBuffer({ resolveWithObject: true })
const caption = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="80"><text x="50%" y="50" text-anchor="middle" font-family="Georgia" font-style="italic" font-size="38" fill="#6d655a">Grabado de Gustave Doré, 1863</text></svg>`)
const at = Math.round((HEIGHT - plate.info.height) / 2) - 50
await save(1, sharp({ create: { width: WIDTH, height: HEIGHT, channels: 3, background: '#f8f5ec' } }).composite([{ input: plate.data, left: (WIDTH - plate.info.width) / 2, top: at }, { input: caption, left: 0, top: at + plate.info.height + 34 }]))

const browser = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: ['--disable-gpu'], defaultViewport: { width: WIDTH, height: HEIGHT } })
try {
  const page = await browser.newPage()
  await page.setContent(html)
  for (let n = 2; n <= PAGES; n++) {
    await page.evaluate((column, step, folio) => {
      const its = (/** @type {string} */ id) => /** @type {HTMLElement} */ (document.getElementById(id))
      its('flow').style.transform = `translateX(${-column * step}px)`
      its('over').textContent = column ? (folio % 2 ? 'Capítulo primero' : 'Don Quijote de la Mancha') : ''
      its('under').textContent = String(folio)
    }, n - 2, WIDTH, n)
    await save(n, sharp(await page.screenshot({ type: 'png' })))
  }
} finally {
  await browser.close()
}
console.log(`ok  ${PAGES} pages in ${TO}`)
