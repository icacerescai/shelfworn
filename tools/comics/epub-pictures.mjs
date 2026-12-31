// node tools/comics/epub-pictures.mjs: the pictures of a book of words are seen, in the page of the PC and in that of the
// telephone, where no server answers what the page asks for by itself. One hidden Chrome after the other.
import assert from 'node:assert/strict'
import { Buffer } from 'node:buffer'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import process from 'node:process'
import sharp from 'sharp'
import { zipOf } from '../reader/zip.mjs'
import { openApp, settled, wait } from './app.mjs'
import { addFolder } from '../folders.mjs'

const root = await mkdtemp(join(tmpdir(), 'shelfworn-epub-pictures-'))
const entry = (/** @type {string} */ name, /** @type {string | Buffer} */ body) => /** @type {[string, Buffer]} */ ([name, Buffer.from(body)])
/** One colour each, to be told apart. @type {{ name: string, says: string, colour: [number, number, number], format: 'png' | 'webp' | 'jpeg' }[]} */
const PICTURES = [
  { name: 'plain.png', says: '<img src="../Images/plain.png" alt="plain"/>', colour: [200, 40, 40], format: 'png' },
  { name: 'light.webp', says: '<img src="../Images/light.webp" alt="light"/>', colour: [40, 160, 60], format: 'webp' },
  { name: 'cover.jpg', says: '<svg xmlns:xlink="http://www.w3.org/1999/xlink"><image width="300" height="200" xlink:href="../Images/cover.jpg"/></svg>', colour: [40, 60, 200], format: 'jpeg' },
  { name: 'salt & sea.png', says: '<img src="../Images/salt%20&amp;%20sea.png" alt="salt"/>', colour: [190, 170, 30], format: 'png' }
]
const chapter = (/** @type {string} */ body) => `<html><body>${body}</body></html>`
await writeFile(join(root, 'Illustrated.epub'), zipOf([
  entry('mimetype', 'application/epub+zip'),
  entry('META-INF/container.xml', '<container><rootfiles><rootfile full-path="OEBPS/book.opf"/></rootfiles></container>'),
  entry('OEBPS/book.opf', '<package><metadata><title>Illustrated</title></metadata><manifest><item id="one" href="Text/one.xhtml" media-type="application/xhtml+xml"/><item id="two" href="Text/two.xhtml" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="one"/><itemref idref="two"/></spine></package>'),
  entry('OEBPS/Text/one.xhtml', chapter(PICTURES.map(({ says }) => `<p>Before it.</p>${says}`).join(''))),
  entry('OEBPS/Text/two.xhtml', chapter('<p>Only words.</p>')),
  ...await Promise.all(PICTURES.map(async ({ name, colour: [r, g, b], format }) => entry(`OEBPS/Images/${name}`, await sharp({ create: { width: 300, height: 200, channels: 3, background: { r, g, b } } }).toFormat(format, { quality: 95 }).toBuffer())))
]))

/** @param {boolean} phone */
async function look(phone) {
  const app = await openApp({ phone, discs: 3, folders: [root] })
  try {
    const { page } = app
    const until = (/** @type {string} */ what) => page.waitForFunction(`(() => { const comics = window.cds?.comics, s = comics?.state(); return ${what} })()`, { timeout: 30000, polling: 50 })
    if (phone) {
      await page.evaluate(() => { const { cds } = /** @type {any} */ (window); cds.freeze(false); cds.tutorial?.skip(); cds.settings.open('general') })
      await wait(250)
      await addFolder(page)
    } else await settled(app)
    await until('comics?.items.length === 1')
    await page.evaluate(() => { for (const d of document.querySelectorAll('dialog')) d.close(); const { cds } = /** @type {any} */ (window); cds.freeze(false); cds.showCollection('all') })
    await until('window.cds.shown() && s.ready && !s.coming')
    await page.evaluate(() => { const { comics } = /** @type {any} */ (window).cds; comics.take(comics.items[0], 0) })
    await until("s.out?.phase === 'held'")
    // One of them does not open the first time, and on the PC another is refused once, as by a server that is busy: they are asked for again.
    await page.evaluate(() => {
      const w = /** @type {any} */ (window), src = /** @type {PropertyDescriptor} */ (Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'src')), asked = window.fetch
      Object.assign(w, { spoilt: 0, refused: 0 })
      Object.defineProperty(HTMLImageElement.prototype, 'src', { ...src, set(/** @type {string} */ url) { src.set?.call(this, this.dataset.bookSrc?.endsWith('plain.png') && !w.spoilt++ ? 'data:image/png,no' : url) } })
      window.fetch = (what, how) => (String(what).endsWith('light.webp') && !w.refused++ ? Promise.resolve(new Response('', { status: 503 })) : asked(what, how))
    })
    await page.evaluate(() => void /** @type {any} */ (window).cds.comics.open())
    await until("s.holds === 'reading'")
    await page.waitForFunction(() => document.querySelector('.text-reader-flow')?.textContent?.includes('Before it'), { timeout: 15000 })
    // As long as they take, up to five seconds; what is missing by then is said below.
    await page.waitForFunction((/** @type {number} */ n) => [...document.querySelectorAll('.text-reader-flow img')].filter((img) => /** @type {HTMLImageElement} */ (img).naturalWidth).length === n, { timeout: 5000 }, PICTURES.length).catch(() => {})
    const seen = await page.evaluate(() => [...document.querySelectorAll('.text-reader-flow img')].map((it) => {
      const img = /** @type {HTMLImageElement} */ (it)
      if (!img.naturalWidth) return null
      const ctx = /** @type {CanvasRenderingContext2D} */ (Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d'))
      ctx.drawImage(img, 0, 0, 1, 1)
      return [...ctx.getImageData(0, 0, 1, 1).data].slice(0, 3)
    }))
    const near = (/** @type {number[]} */ a, /** @type {number[]} */ b) => a.every((v, i) => Math.abs(v - b[i]) < 12)
    const where = phone ? 'telephone' : 'PC'
    const missing = PICTURES.filter(({ colour }) => !seen.some((it) => it && near(it, colour))).map(({ name }) => name)
    console.log(`  ${missing.length ? 'WRONG' : 'ok   '} ${where}: ${PICTURES.length - missing.length} of ${PICTURES.length} pictures are seen${missing.length ? `; missing: ${missing.join(', ')}` : ''}`)
    if (missing.length) return [`${where}: ${missing.join(', ')}`]
    // Left at a page with one of them, the volume opens at it with the picture on, and not only with its words. The other page here has no volume that opens before it.
    if (phone) {
      await page.evaluate(() => /** @type {any} */ (window).cds.comics.reader().turn(1))
      await until('comics.reader().state().page === 1')
      await page.evaluate(() => {
        const w = /** @type {any} */ (window)
        w.cds.comics.reader().back()
        w.worn = 0
        const { drawImage } = CanvasRenderingContext2D.prototype
        CanvasRenderingContext2D.prototype.drawImage = function (/** @type {any[]} */ ...how) {
          if (this.canvas.width > 16 && how[0] instanceof HTMLImageElement && how[0].closest('.text-reader:not(.open)')) w.worn++
          return drawImage.apply(this, /** @type {any} */ (how))
        }
      })
      await until("s.holds === 'hand' && s.out?.phase === 'held'")
      // The volume waits almost shut until they are there: on a slow machine they may come after it is open, and then it is right that it has none.
      await page.evaluate(async (n) => {
        const { cds } = /** @type {any} */ (window)
        const until = async (/** @type {() => boolean} */ is, meanwhile = () => {}) => {
          while (!is()) {
            meanwhile()
            await new Promise((done) => setTimeout(done, 10))
          }
        }
        const reader = () => document.querySelector('.text-reader')
        const all = () => [.../** @type {NodeListOf<HTMLImageElement>} */ (document.querySelectorAll('.text-reader-flow img'))]
        cds.freeze(true)
        void cds.comics.open()
        await until(() => Boolean(reader()), () => cds.advance(0.001))
        await until(() => all().length === n && all().every((img) => img.naturalWidth))
        for (let i = 0; i < 4; i++) await new Promise(requestAnimationFrame)
        if (reader()?.classList.contains('open')) throw new Error('the volume was open before its pictures came: this says nothing')
        cds.freeze(false)
      }, PICTURES.length)
      await page.waitForFunction(() => document.querySelector('.text-reader.open'), { timeout: 15000 })
      const { worn, at } = await page.evaluate(() => { const w = /** @type {any} */ (window); return { worn: w.worn, at: w.cds.comics.reader().state().page } })
      console.log(`  ${worn ? 'ok   ' : 'WRONG'} ${where}: the volume opens at page ${at} with ${worn} of its pictures on`)
      if (!worn) return [`${where}: the volume opens with words alone`]
      await page.waitForFunction((/** @type {number} */ n) => [...document.querySelectorAll('.text-reader-flow img')].filter((img) => /** @type {HTMLImageElement} */ (img).naturalWidth).length === n, { timeout: 5000 }, PICTURES.length)
    }
    // What was made to show them goes with the chapter.
    const urls = await page.evaluate(() => [...document.querySelectorAll('.text-reader-flow img')].map((img) => /** @type {HTMLImageElement} */ (img).src))
    await page.evaluate(() => { const reader = /** @type {any} */ (window).cds.comics.reader(); for (let i = 0; i < 12 && !document.querySelector('.text-reader-flow')?.textContent?.includes('Only words'); i++) reader.turn(1) })
    await page.waitForFunction(() => document.querySelector('.text-reader-flow')?.textContent?.includes('Only words'), { timeout: 15000 })
    const left = await page.evaluate(async (urls) => (await Promise.all(urls.filter((url) => url.startsWith('blob:')).map((url) => new Promise((done) => {
      const img = new Image()
      img.onload = () => done(true)
      img.onerror = () => done(false)
      img.src = url
    })))).filter(Boolean).length, urls)
    return left ? [`${where}: ${left} pictures of the chapter that was left are still kept`] : []
  } finally {
    await app.close()
  }
}

try {
  const wrong = [...await look(true), ...await look(false)]
  assert.deepEqual(wrong, [], 'the pictures of a book of words are seen')
} finally {
  await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(() => {})
}
process.exit()
