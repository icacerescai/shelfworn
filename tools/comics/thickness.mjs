// node tools/comics/thickness.mjs: captures 4, 24, 60, 200 and 450 page volumes in shots/thickness/
// across shelf, hand (front, spine, turned) and open views at 360x780 (lowest level) and desktop,
// and tests picking a thin 4-page leaflet directly in the Shelf view plus the free comics in libres.
import assert from 'node:assert/strict'
import { Buffer } from 'node:buffer'
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'
import { BOOKS, drawBooks, nameOf, pageOf } from '../reader/draw.mjs'
import { zipOf } from '../reader/zip.mjs'
import { openApp, settled, wait } from './app.mjs'

const OUT = 'shots/thickness'
const PAGES_DIR = fileURLToPath(new URL('../../dist/reader/pages', import.meta.url))
const FIXTURE_DIR = fileURLToPath(new URL('../../dist/thickness-comics', import.meta.url))
const LIBRES_DIR = 'C:/Users/isaia/AppData/Roaming/orca/chat-scratch/7dd16e78e1146b022869e5494fd45ea5/libres'
const COUNTS = [4, 24, 60, 200, 450]

/** Generates our made-up 4, 24, 60, 200 and 450 page volumes (manga + coated comic) once. */
async function makeThicknessSet() {
  if (await stat(join(FIXTURE_DIR, 'made-v1.txt')).catch(() => null)) return FIXTURE_DIR
  await drawBooks(PAGES_DIR)
  const mangaBook = /** @type {typeof BOOKS[number]} */ (BOOKS.find((b) => b.id === 'manga'))
  const comicBook = /** @type {typeof BOOKS[number]} */ (BOOKS.find((b) => b.id === 'comic'))
  const mangaPages = await Promise.all(Array.from({ length: 16 }, (_, i) => readFile(join(PAGES_DIR, nameOf('manga', i + 1)))))
  const comicPages = await Promise.all(Array.from({ length: 16 }, (_, i) => readFile(join(PAGES_DIR, nameOf('comic', i + 1)))))

  /** @param {string} folder @param {string} series @param {string} title @param {typeof BOOKS[number]} book @param {Buffer[]} pool @param {number} pages @param {number} num @param {number} hue */
  async function writeVolume(folder, series, title, book, pool, pages, num, hue) {
    const dir = join(FIXTURE_DIR, folder, series)
    await mkdir(dir, { recursive: true })
    const { svg } = pageOf({ ...book, series, title, number: num }, 0)
    const cover = await sharp(Buffer.from(svg)).modulate({ hue, brightness: 0.96 }).webp({ quality: 82 }).toBuffer()
    /** @type {[string, Buffer][]} */
    const entries = [['001.webp', cover]]
    for (let i = 1; i < pages; i++) {
      entries.push([`${String(i + 1).padStart(4, '0')}.webp`, pool[(i - 1) % pool.length]])
    }
    const xml = `<?xml version="1.0"?><ComicInfo><Series>${series}</Series><Number>${num}</Number><Title>${title}</Title><Manga>${book.rtl ? 'YesAndRightToLeft' : 'No'}</Manga></ComicInfo>`
    entries.push(['ComicInfo.xml', Buffer.from(xml)])
    await writeFile(join(dir, `${series} ${String(num).padStart(2, '0')}.cbz`), zipOf(entries))
  }

  for (const [idx, pages] of COUNTS.entries()) {
    await writeVolume('Manga', 'Paper Gauge', `${pages} Pages`, mangaBook, mangaPages, pages, idx + 1, (idx * 62) % 360)
  }
  for (const [idx, pages] of [4, 24, 60, 200].entries()) {
    await writeVolume('Comics', 'Coated Issue', `${pages} Pages`, comicBook, comicPages, pages, idx + 1, (40 + idx * 75) % 360)
  }
  await writeFile(join(FIXTURE_DIR, 'made-v1.txt'), 'thickness study fixtures')
  return FIXTURE_DIR
}

await mkdir(OUT, { recursive: true })
const fixture = await makeThicknessSet()

for (const [place, width, height, mobile] of /** @type {[string, number, number, boolean][]} */ ([['phone', 360, 780, true], ['desktop', 1280, 800, false]])) {
  const app = await openApp({ discs: 4, width, height, mobile, gpu: 'integrated', folders: [fixture] })
  const { page } = app
  const until = async (/** @type {(s: any) => boolean} */ fn, ms = 30000) => {
    for (const end = Date.now() + ms; Date.now() < end; await wait(60)) {
      const s = await page.evaluate(() => /** @type {any} */ (window).cds.comics.state())
      if (fn(s)) return s
    }
    throw new Error(`timed out (${place}): ${JSON.stringify(await page.evaluate(() => /** @type {any} */ (window).cds.comics.state()))}`)
  }
  const shot = (/** @type {string} */ name) => page.screenshot({ path: /** @type {`${string}.png`} */ (`${OUT}/${place}-${name}.png`) })

  try {
    await page.waitForFunction(() => /** @type {any} */ (window).cds?.begun && /** @type {any} */ (window).cds.comics?.items.length >= 9, { timeout: 60000 })
    await page.evaluate((mobile) => {
      const c = /** @type {any} */ (window).cds
      c.tutorial.skip()
      c.showCollection('comics')
      c.hold(mobile ? c.levels().length - 1 : 0)
      c.wear.set(0)
    }, mobile)
    await page.waitForFunction(() => /** @type {any} */ (window).cds.collection === 'comics', { timeout: 20000 })
    await settled(app, 60000)
    await wait(800)

    const rows = await page.evaluate(() => /** @type {any} */ (window).cds.rows.row().map((/** @type {any} */ item, /** @type {number} */ i) => ({
      slot: i, series: item.volume.series, number: item.volume.number, pages: item.volume.pages, rtl: /** @type {any} */ (window).cds.comics.rtl(item)
    })))
    const gaugeSlots = COUNTS.map((pages) => {
      const found = rows.find((/** @type {any} */ r) => r.series === 'Paper Gauge' && r.pages === pages)
      assert.ok(found, `missing Paper Gauge ${pages}p`)
      return found.slot
    })

    // Skewed view showing the 5 manga thicknesses side-by-side
    await page.evaluate((slot) => { const c = /** @type {any} */ (window).cds; c.show('skewed'); c.state.goal = slot; c.wake() }, gaugeSlots[2])
    await wait(1600); await settled(app, 60000); await wait(300)
    await shot('skewed-lineup')

    // Shelf view centered on 60p (shows 4, 24, 60, 200, 450 together!) and centered on 4p
    await page.evaluate((slot) => { const c = /** @type {any} */ (window).cds; c.show('shelf'); c.state.goal = slot; c.wake() }, gaugeSlots[2])
    await wait(1600); await settled(app, 60000); await wait(300)
    const shelfInfo = await page.evaluate((mobile) => { const c = /** @type {any} */ (window).cds; c.hold(mobile ? c.levels().length - 1 : 0); c.render(); return c.stage.videoState() }, mobile)
    if (mobile) assert.equal(shelfInfo.least, true)
    await shot('shelf-lineup')

    await page.evaluate((slot) => { const c = /** @type {any} */ (window).cds; c.state.goal = slot; c.wake() }, gaugeSlots[0])
    await wait(1200); await settled(app, 60000); await wait(300)
    await shot('shelf-4p')

    // Verify 4p leaflet is easy to pick/tap in the Shelf view (measure its hit width in CSS px!)
    const tapCheck = await page.evaluate((slot) => {
      const c = /** @type {any} */ (window).cds
      const placed = c.placed()
      const idx = c.slots().indexOf(slot)
      let hits = 0
      let minX = Infinity, maxX = -Infinity
      for (let x = 0; x < innerWidth; x += 2) {
        if (c.stage.pick(placed, x, innerHeight * 0.5) === idx) {
          hits++
          minX = Math.min(minX, x)
          maxX = Math.max(maxX, x)
        }
      }
      return { hits, tapWidthPx: hits ? maxX - minX : 0 }
    }, gaugeSlots[0])
    assert.ok(tapCheck.tapWidthPx >= 48, `${place} 4p leaflet tap width in Shelf view should be >= 48px, got ${tapCheck.tapWidthPx}px`)
    console.log(`${place}: shelf=${JSON.stringify(shelfInfo)} 4pTapWidth=${tapCheck.tapWidthPx}px`)

    // Capture each page count: hand (front, spine, turned) + open (middle spread/page)
    for (let i = 0; i < COUNTS.length; i++) {
      const pages = COUNTS[i]
      const slot = gaugeSlots[i]
      await page.evaluate((n) => { const c = /** @type {any} */ (window).cds; c.state.goal = n; c.wake() }, slot)
      await wait(900); await settled(app, 60000)
      await page.evaluate((n) => /** @type {any} */ (window).cds.choose(n), slot)
      await until((s) => s.holds === 'hand' && s.out.phase === 'held' && s.out.wears)
      const handInfo = await page.evaluate((mobile) => { const c = /** @type {any} */ (window).cds; c.hold(mobile ? c.levels().length - 1 : 0); c.render(); return c.stage.videoState() }, mobile)
      if (mobile) { assert.equal(handInfo.least, true); assert.equal(handInfo.solo, true) }

      // RTL manga: spine is on +X, so yaw < 0 turns spine toward camera; yaw > 0 turns fore-edge page stack toward camera.
      for (const [poseName, yaw, pitch] of /** @type {[string, number, number][]} */ ([['front', -0.22, 0.06], ['spine', -1.42, 0.06], ['turned', 0.68, 0.16]])) {
        await page.evaluate(([y, p]) => /** @type {any} */ (window).cds.comics.hand({ yaw: y, pitch: p }), [yaw, pitch])
        await wait(350)
        await shot(`${pages}p-hand-${poseName}`)
      }
      if (pages === 4 || pages === 200) {
        // Verify wear marks work cleanly at both thin and thick volumes
        await page.evaluate(() => { const c = /** @type {any} */ (window).cds; c.wear.set(0.8); c.comics.hand({ yaw: -0.35, pitch: 0.08 }); c.render() })
        await wait(350)
        await shot(`${pages}p-hand-worn`)
        await page.evaluate(() => { const c = /** @type {any} */ (window).cds; c.wear.set(0); c.render() })
      }

      // Open the volume and turn to the middle so both stacks (or remaining stack on phone) are clear
      await page.evaluate(() => /** @type {any} */ (window).cds.comics.open())
      await until((s) => s.reader?.ready && s.reader.sharp && !s.reader.moves)
      const targetPage = pages === 200 ? 98 : Math.max(1, Math.floor(pages / 2))
      await page.evaluate((p) => /** @type {any} */ (window).cds.comics.reader().goTo(p), targetPage)
      await until((s) => s.reader?.ready && s.reader.sharp && !s.reader.moves && s.reader.page >= targetPage - 1)
      await wait(350)
      await shot(`${pages}p-open`)

      // Close reader -> hand -> shelf
      await page.evaluate(() => /** @type {any} */ (window).cds.comics.reader().close())
      await until((s) => s.holds === 'hand' && s.out.phase === 'held')
      await page.evaluate(() => /** @type {any} */ (window).cds.comics.back())
      await until((s) => !s.holds && !s.going)
    }

    // Coated comic comparison (4p and 24p stapled, 60p glued) on desktop
    if (!mobile) {
      const coatedSlots = [4, 24, 60].map((pages) => rows.find((/** @type {any} */ r) => r.series === 'Coated Issue' && r.pages === pages)?.slot)
      for (const [idx, pages] of [4, 24, 60].entries()) {
        const slot = coatedSlots[idx]
        if (slot === undefined) continue
        await page.evaluate((n) => { const c = /** @type {any} */ (window).cds; c.state.goal = n; c.wake() }, slot)
        await wait(700); await settled(app, 60000)
        await page.evaluate((n) => /** @type {any} */ (window).cds.choose(n), slot)
        await until((s) => s.holds === 'hand' && s.out.phase === 'held' && s.out.wears)
        // LTR comic: spine is on -X, so yaw > 0 turns spine toward camera
        await page.evaluate(() => /** @type {any} */ (window).cds.comics.hand({ yaw: 1.42, pitch: 0.06 }))
        await wait(350)
        await shot(`comic-${pages}p-spine`)
        await page.evaluate(() => /** @type {any} */ (window).cds.comics.back())
        await until((s) => !s.holds && !s.going)
      }
    }
    assert.deepEqual(app.wrong, [], `${place} page errors: ${app.wrong.join('; ')}`)
  } finally {
    await app.close()
  }
}

// Verify free comics in libres (includes the 4-page manga Go Go! Encyclopedia Girls + Pepper&Carrot issues)
if (await stat(LIBRES_DIR).catch(() => null)) {
  const app = await openApp({ discs: 4, width: 1280, height: 800, mobile: false, gpu: 'integrated', folders: [LIBRES_DIR] })
  const { page } = app
  const until = async (/** @type {(s: any) => boolean} */ fn, ms = 30000) => {
    for (const end = Date.now() + ms; Date.now() < end; await wait(60)) {
      const s = await page.evaluate(() => /** @type {any} */ (window).cds.comics.state())
      if (fn(s)) return s
    }
    throw new Error('libres timed out')
  }
  try {
    await page.waitForFunction(() => /** @type {any} */ (window).cds?.begun && /** @type {any} */ (window).cds.comics?.items.length > 0, { timeout: 60000 })
    await page.evaluate(() => { const c = /** @type {any} */ (window).cds; c.tutorial.skip(); c.showCollection('comics') })
    await page.waitForFunction(() => /** @type {any} */ (window).cds.collection === 'comics', { timeout: 20000 })
    await page.evaluate(() => /** @type {any} */ (window).cds.show('shelf'))
    await wait(1800); await settled(app, 60000); await wait(300)
    await page.screenshot({ path: `${OUT}/desktop-libres-shelf.png` })
    const gogo = await page.evaluate(() => {
      const c = /** @type {any} */ (window).cds
      const i = c.rows.row().findIndex((/** @type {any} */ item) => item.volume.pages <= 6)
      return i
    })
    if (gogo >= 0) {
      await page.evaluate((n) => { const c = /** @type {any} */ (window).cds; c.state.goal = n; c.wake() }, gogo)
      await wait(900); await settled(app, 60000)
      await page.evaluate((n) => /** @type {any} */ (window).cds.choose(n), gogo)
      await until((s) => s.holds === 'hand' && s.out.phase === 'held' && s.out.wears)
      await page.evaluate(() => /** @type {any} */ (window).cds.comics.hand({ yaw: -1.35, pitch: 0.08 }))
      await wait(350)
      await page.screenshot({ path: `${OUT}/desktop-libres-4p-spine.png` })
      await page.evaluate(() => /** @type {any} */ (window).cds.comics.hand({ yaw: 0.65, pitch: 0.16 }))
      await wait(350)
      await page.screenshot({ path: `${OUT}/desktop-libres-4p-turned.png` })
      await page.evaluate(() => /** @type {any} */ (window).cds.comics.back())
      await until((s) => !s.holds && !s.going)
    }
    assert.deepEqual(app.wrong, [])
    console.log('libres check passed')
  } finally {
    await app.close()
  }
}

process.exit(0)
