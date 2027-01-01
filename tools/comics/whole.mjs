// node tools/comics/whole.mjs [pc|phone]: what is taken out of the Shelf is whole. The Shelf goes into the page at its ends, and what is in the hand
// does not: each picture of it is the same as one drawn with no ends, on the way to the hand and there. A disc, a comic and a book, on a
// PC and on a telephone. One hidden Chrome at a time, without the graphics card.
import { Buffer } from 'node:buffer'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import process from 'node:process'
import { zipOf } from '../reader/zip.mjs'
import { openApp, settled, wait } from './app.mjs'
import { makeComics } from './made.mjs'

const books = await mkdtemp(join(tmpdir(), 'shelfworn-whole-'))
await writeFile(join(books, 'The Harbour.epub'), zipOf(Object.entries({
  mimetype: 'application/epub+zip',
  'META-INF/container.xml': '<container><rootfiles><rootfile full-path="book.opf"/></rootfiles></container>',
  'book.opf': '<package><metadata><title>The Harbour</title><language>en</language></metadata><manifest><item id="c" href="c.xhtml" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="c"/></spine></package>',
  'c.xhtml': `<html><body>${'<p>The harbour was quiet that morning, and nobody had yet counted the boats.</p>'.repeat(200)}</body></html>`
}).map(([name, body]) => /** @type {[string, Buffer]} */ ([name, Buffer.from(body)]))))
const folders = [await makeComics(), books]

let bad = 0
/** @param {boolean} good @param {string} says */
const check = (good, says) => { if (!good) bad++; console.log(`  ${good ? 'ok ' : 'BAD'} ${says}`) }

for (const place of process.argv[2] ? [process.argv[2]] : ['pc', 'phone']) {
  const mobile = place === 'phone'
  const app = await openApp({ discs: 60, width: mobile ? 360 : 960, height: mobile ? 740 : 600, mobile, folders })
  const { page } = app
  try {
    await page.waitForFunction(() => { const { cds } = /** @type {any} */ (window); return cds?.begun && cds.comics?.items.length }, { timeout: 60000 })
    await page.evaluate(() => {
      const w = /** @type {any} */ (window), { cds } = w
      cds.tutorial.dismiss?.()
      cds.showCollection('all')
      const { stage } = cds, draw = stage.draw, canvas = stage.renderer.domElement
      const small = new OffscreenCanvas(180, Math.round((180 * innerHeight) / innerWidth)), g = /** @type {OffscreenCanvasRenderingContext2D} */ (small.getContext('2d', { willReadFrequently: true }))
      const look = () => { g.drawImage(canvas, 0, 0, small.width, small.height); return g.getImageData(0, 0, small.width, small.height).data }
      w.slot = -1
      /** How many of the places it covers are not as with no ends. Both pictures are of the same moment, each drawn whole, and each after one like it. @param {any[]} all @param {any} view */
      const compare = (all, view) => {
        const thing = all[cds.slots().indexOf(w.slot)]
        // The first is not looked at: what it is drawn with changes with how far things were from there in the picture before.
        const [, whole, now] = [{ ...view, frame: null }, { ...view, frame: null }, view].map((view) => { for (let i = 0; i < 2; i++) draw(all, view); return look() })
        let [points, lost] = [0, 0]
        for (let y = 1; y < small.height; y += 2) for (let x = 1; x < small.width; x += 2) {
          if (!stage.covers(thing, ((x + 0.5) * innerWidth) / small.width, ((y + 0.5) * innerHeight) / small.height)) continue
          const i = 4 * (y * small.width + x)
          points++
          if (Math.abs(whole[i] - now[i]) + Math.abs(whole[i + 1] - now[i + 1]) + Math.abs(whole[i + 2] - now[i + 2]) > 24) lost++
        }
        return { points, lost }
      }
      stage.draw = (/** @type {any[]} */ all, /** @type {any} */ view, /** @type {any} */ only) => {
        const near = Math.max(cds.state.near, cds.comics?.away() ?? 0)
        if (w.slot >= 0 && !w.way && near > 0.4 && near < 0.95) w.way = compare(all, view)
        if (near === 0) w.ends = Boolean(view.frame)
        w.last = [all, view]
        return draw(all, view, only)
      }
      w.held = () => compare(w.last[0], w.last[1])
    })
    await settled(app)
    await page.waitForFunction(() => { const { cds } = /** @type {any} */ (window); return cds.collection === 'all' && !cds.state.then }, { timeout: 60000 })
    await page.evaluate(() => /** @type {any} */ (window).cds.show('shelf'))
    await page.waitForFunction(() => { const { cds } = /** @type {any} */ (window); cds.wake(); return cds.mixAt(Math.round(cds.state.scroll)).shelf > 0.999 }, { timeout: 60000, polling: 100 })
    for (const what of ['disc', 'comic', 'book']) {
      const slot = await page.evaluate((what) => {
        const w = /** @type {any} */ (window), { cds } = w
        const slot = cds.rows.row().findIndex((/** @type {any} */ a) => (what === 'disc' ? !a.volume : a.volume && (a.volume.mode === 'text') === (what === 'book')))
        Object.assign(w, { way: null, slot })
        if (slot < 0) return slot
        cds.state.scroll = cds.state.goal = slot
        cds.wake()
        return slot
      }, what)
      if (slot < 0) { check(false, `${place}: there is no ${what} to take`); continue }
      await settled(app)
      await wait(800)
      await page.evaluate((slot) => /** @type {any} */ (window).cds.choose(slot), slot)
      const came = await page.waitForFunction(() => { const { cds } = /** @type {any} */ (window); return Math.max(cds.state.near, cds.comics?.away() ?? 0) > 0.999 }, { timeout: 60000, polling: 100 }).then(() => true, () => false)
      check(came, `${place}, ${what}: it comes to the hand`)
      if (!came) continue
      await wait(600)
      const { way, held, ends } = await page.evaluate(() => { const w = /** @type {any} */ (window); return { way: w.way, held: w.held(), ends: w.ends } })
      check(ends, `${place}, ${what}: it is taken out of a Shelf that has its ends`)
      check(held.points > 100 && !held.lost, `${place}, ${what}, in the hand: ${held.lost} of ${held.points} places are lost to the ends of the Shelf`)
      // On the way a disc is not looked at: through its clear plastic the row behind it is seen, with its ends. A slow machine may have drawn none of the way.
      if (way && what !== 'disc') check(way.points > 100 && way.lost <= 0.01 * way.points, `${place}, ${what}, on its way: ${way.lost} of ${way.points}`)
      await page.keyboard.press('Escape')
      await page.waitForFunction(() => { const { cds } = /** @type {any} */ (window); return cds.state.near < 0.001 && !(cds.comics?.away() > 0.001) }, { timeout: 60000, polling: 100 }).catch(() => check(false, `${place}, ${what}: it goes back`))
    }
    // The book has no picture of its own for its cover, which the page asks for and then draws.
    const wrong = app.wrong.filter((/** @type {string} */ said) => !/404.*\/api\/comic\/\w+\/0$/.test(said))
    if (wrong.length) check(false, `${place}: ${wrong.join('; ')}`)
  } finally {
    await app.close()
  }
}
await rm(books, { recursive: true, force: true })
console.log(bad ? `${bad} bad` : 'all well')
process.exit(bad ? 1 : 0)
