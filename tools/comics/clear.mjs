// node tools/comics/clear.mjs: Android draws its three buttons, or the line of the gestures, over the page, and takes the finger
// there. The bar of each reader stays clear of them, upright and on its side. A pretend telephone in one hidden Chrome; with
// Android's own bars it is `tools/android-qa.mjs --part bars`.
import assert from 'node:assert/strict'
import { Buffer } from 'node:buffer'
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'
import { zipOf } from '../reader/zip.mjs'
import { openApp, wait } from './app.mjs'

const SHOTS = fileURLToPath(new URL('../../shots/clear/', import.meta.url))
const root = await mkdtemp(join(tmpdir(), 'shelfworn-clear-'))
const entry = (/** @type {string} */ name, /** @type {string | Buffer} */ body) => /** @type {[string, Buffer]} */ ([name, Buffer.from(body)])
const COVERS = fileURLToPath(new URL('../../web/discs/covers/', import.meta.url))
const cover = await readFile(join(COVERS, (await readdir(COVERS))[0]))
await mkdir(join(root, 'Comics')) // where nobody asks which way it is read
await writeFile(join(root, 'Comics', 'Drawn.cbz'), zipOf(['1.webp', '2.webp', '3.webp', '4.webp'].map((name) => entry(name, cover))))
await writeFile(join(root, 'Written.epub'), zipOf([
  entry('mimetype', 'application/epub+zip'),
  entry('META-INF/container.xml', '<container><rootfiles><rootfile full-path="book.opf"/></rootfiles></container>'),
  entry('book.opf', '<package><metadata><title>Written</title></metadata><manifest><item id="one" href="one.xhtml" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="one"/></spine></package>'),
  entry('one.xhtml', `<html><body>${'<p>Written for this, and long enough to go over the end of a line.</p>'.repeat(80)}</body></html>`)
]))
/** What Android takes of the screen, as it tells the page. A narrow one on its side has its buttons at the right. */
const SCREENS = [
  { name: 'three buttons, upright', width: 360, height: 800, insets: { top: 24, right: 0, bottom: 48, left: 0 } },
  { name: 'gestures, upright', width: 360, height: 800, insets: { top: 24, right: 0, bottom: 24, left: 0 } },
  { name: 'three buttons, sideways', width: 592, height: 360, insets: { top: 24, right: 48, bottom: 0, left: 0 } },
  { name: 'gestures, sideways', width: 800, height: 360, insets: { top: 24, right: 0, bottom: 24, left: 0 } }
]
await mkdir(SHOTS, { recursive: true })
const app = await openApp({ phone: true, discs: 3, folders: [root] })
/** @type {string[]} */
const wrong = []
try {
  const { page } = app
  const until = (/** @type {string} */ what) => page.waitForFunction(`(() => { const comics = window.cds?.comics, s = comics?.state(); return ${what} })()`, { timeout: 30000, polling: 50 })
  await page.evaluate(() => { const { cds } = /** @type {any} */ (window); cds.freeze(false); cds.tutorial?.skip() })
  await page.evaluate(() => /** @type {any} */ (window).cds.settings.open('general'))
  await wait(250)
  for (const what of ['[data-set=comicFolders]', '#comics[open] .choose:not([disabled])', '#comics[open]:has(.folders li:nth-child(2)) > .row .main']) {
    await page.waitForSelector(what, { timeout: 15000 })
    await page.click(what)
  }
  await until('comics?.items.length === 2')
  await page.evaluate(() => { for (const d of document.querySelectorAll('dialog')) d.close() })
  for (const kind of ['Drawn', 'Written']) {
    await page.evaluate(() => /** @type {any} */ (window).cds.showCollection('all'))
    await until('window.cds.shown() && s.ready && !s.coming')
    await page.evaluate((/** @type {string} */ kind) => { const { comics } = /** @type {any} */ (window).cds; comics.take(comics.items.find((/** @type {any} */ i) => i.title.includes(kind)), 0) }, kind)
    await until("s.out?.phase === 'held'")
    await page.evaluate(() => void /** @type {any} */ (window).cds.comics.open())
    await until("s.holds === 'reading'")
    for (const { name, width, height, insets } of SCREENS) {
      await page.setViewport({ width, height, deviceScaleFactor: 1, isMobile: true, hasTouch: true })
      await /** @type {any} */ (app).tellPage({ event: 'insets', ...insets })
      await wait(600)
      /** @type {{ left: number, right: number, top: number, bottom: number, out: boolean, ground: string } | null} */
      let r = null
      // It goes by itself: it is measured while it is there, and at rest.
      while (!r) {
        if (!(await page.evaluate(() => /** @type {any} */ (window).cds.comics.state().reader.bar))) await page.touchscreen.tap(width / 2, height / 2)
        await wait(400)
        r = await page.evaluate(() => {
          const bar = /** @type {HTMLElement} */ (document.querySelector('.reader-bar, .text-reader-bar'))
          const all = [bar, ...bar.querySelectorAll('button, input')].map((e) => e.getBoundingClientRect()).filter((r) => r.width)
          const [left, top] = [Math.min(...all.map((r) => r.left)), Math.min(...all.map((r) => r.top))]
          const [right, bottom] = [Math.max(...all.map((r) => r.right)), Math.max(...all.map((r) => r.bottom))]
          const out = right > bar.getBoundingClientRect().right + 1
          return bar.matches('.shown') && !bar.getAnimations().length ? { left, right, top, bottom, out, ground: getComputedStyle(bar).backgroundColor } : null
        })
      }
      if (r.out) wrong.push(`${kind}, ${name}: a button is out of its bar`)
      if (!/^rgb\([^/]*\)$/.test(r.ground)) wrong.push(`${kind}, ${name}: the page is seen through the bar`)
      const clear = r.left >= insets.left && r.right <= width - insets.right && r.top >= insets.top && r.bottom <= height - insets.bottom
      await page.screenshot({ path: join(SHOTS, `${kind}, ${name}.png`.toLowerCase().replace(/,? /g, '-')) })
      console.log(`  ${clear ? 'ok   ' : 'WRONG'} ${kind}, ${name}: ${Math.round(height - r.bottom)} px from the bottom and ${Math.round(width - r.right)} from the right, where Android takes ${insets.bottom} and ${insets.right}`)
      if (!clear) wrong.push(`${kind}, ${name}`)
    }
    await page.evaluate(() => /** @type {any} */ (window).cds.comics.reader().close())
    await until("s.out?.phase === 'held'")
    await page.evaluate(() => /** @type {any} */ (window).cds.comics.back())
    await until('!s.holds && !s.going')
  }
  assert.deepEqual(wrong, [], 'the bar of a reader and what it has are clear of Android\'s own')
  assert.deepEqual(app.wrong, [])
} finally {
  await app.close()
  await rm(root, { recursive: true, force: true }).catch(() => {})
}
process.exit()
