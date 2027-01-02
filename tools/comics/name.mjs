// node tools/comics/name.mjs [pc|phone]: on the Shelf the one in front has its name under it, in two lines, and the name never touches the bar
// of the views: with one and two rows, on a PC and on telephones, with a long title and with nobody's name. All of it stands in the
// middle of what the controls leave free, and nothing is under them, nor under the bar that offers to go on with what was left: in a window of any shape, from a telephone to a screen of 4K. In the other views there is none, and it goes
// as the controls do. One hidden Chrome at a time, without the graphics card, and nothing is drawn.
import process from 'node:process'
import { openApp, settled, wait } from './app.mjs'

/** What is left between the name and the bar, at least, in pixels. */
const APART = 8
/** What the one in front is called: what it has, what does not fit, and no author. */
const CALLED = [
  { what: 'its own', own: {} },
  { what: 'a long name', own: { title: 'The songs nobody asked for, recorded in a single take in the last winter of all (the whole edition)', artist: 'The Municipal Orchestra of Sundays and of All Its Friends' } },
  { what: 'no author', own: { title: 'Broken Lamps', artist: '' } }
]
let bad = 0
/** Until the view is in its place and its name in sight, or for as long as a slow machine may take. @param {import('puppeteer-core').Page} page @param {string} view @param {boolean} [named] */
async function stands(page, view, named = true) {
  await wait(400) // what is there at first is the name of the one before
  await page.waitForFunction((view, named) => {
    const { cds } = /** @type {any} */ (window)
    return cds.mixAt(Math.round(cds.state.scroll))[view] > 0.999 && Math.abs(cds.state.scroll - cds.state.goal) < 0.001 && (!named || Number(document.getElementById('front-name')?.style.getPropertyValue('--much')) > 0.99)
  }, { timeout: 20000, polling: 100 }, view, named).catch(() => {})
  await wait(named ? 200 : 1500)
  // The farthest of the row come to their feet after the one that is named.
  if (named) await page.waitForFunction(() => {
    const w = /** @type {any} */ (window), now = w.cds.placed().map((/** @type {any} */ p) => p.position.y.toFixed(3)).join()
    const same = w.stood === now && w.cds.state.since > 2 // and it has come in
    w.stood = now
    w.cds.wake()
    return same
  }, { timeout: 20000, polling: 150 }).catch(() => {})
}
/** @param {boolean} good @param {string} says */
const check = (good, says) => { if (!good) bad++; console.log(`  ${good ? 'ok ' : 'BAD'} ${says}`) }

const PLACES = [
  { place: 'pc', sizes: [[1920, 1080, 1], [1920, 1080, 2], [1366, 768, 2], [1000, 640, 1], [3440, 1440, 1], [3840, 2160, 1]] },
  { place: 'phone', sizes: [[360, 740, 1], [360, 740, 2], [360, 640, 1], [360, 640, 2], [740, 360, 1], [820, 1180, 1], [1180, 820, 1]] }
]
for (const { place, sizes } of PLACES.filter(({ place }) => !process.argv[2] || place === process.argv[2])) {
  const [width, height] = sizes[0]
  const app = await openApp({ discs: 320, width, height, mobile: place === 'phone' })
  const { page } = app
  try {
    await page.waitForFunction(() => { const { cds } = /** @type {any} */ (window); return cds?.begun && cds.comics?.items.length }, { timeout: 60000 })
    await page.evaluate(() => {
      const { cds } = /** @type {any} */ (window)
      cds.tutorial.dismiss?.()
      // Nothing is drawn: without a card each picture takes seconds, and all that is asked here is where things are.
      cds.stage.draw = (/** @type {any[]} */ all, /** @type {any} */ view) => { cds.stage.lookFrom(view, all); for (const one of all) one.seen = true }
      cds.showCollection('all')
    })
    await page.waitForFunction(() => { const { cds } = /** @type {any} */ (window); return cds.collection === 'all' && !cds.state.then && cds.state.since > 1.5 }, { timeout: 60000 })
    for (const [w, h, rows] of sizes) {
      await page.setViewport({ width: w, height: h, deviceScaleFactor: 1, isMobile: place === 'phone', hasTouch: place === 'phone' })
      await page.evaluate((rows) => { const { cds } = /** @type {any} */ (window); cds.show('shelf'); cds.askShelfRows(rows) }, rows)
      await settled(app)
      const fills = await page.evaluate(() => /** @type {any} */ (window).cds.shelfRoom().rows)
      check(fills === rows, `${place} ${w}x${h}: ${fills} rows, of ${rows}`)
      for (const [k, { what, own }] of CALLED.entries()) {
        const slot = 14 + 3 * k
        await page.evaluate((slot, own) => {
          const { cds } = /** @type {any} */ (window)
          Object.assign(cds.rows.album(slot), own)
          cds.state.scroll = cds.state.goal = slot
          cds.hud.come(60000)
          cds.wake()
        }, slot, own)
        await stands(page, 'shelf')
        const at = await page.evaluate((slot) => {
          const { cds } = /** @type {any} */ (window)
          const name = /** @type {HTMLElement} */ (document.getElementById('front-name'))
          const [title, by] = [...name.children].map((e) => ({ says: e.textContent, high: e.getBoundingClientRect().height, font: parseFloat(getComputedStyle(e).fontSize), box: e.getBoundingClientRect().toJSON() }))
          const i = cds.slots().indexOf(slot)
          let foot = 0
          for (let y = innerHeight >> 1; y < innerHeight; y++) if (cds.stage.pick(cds.placed(), innerWidth / 2, y) === i) foot = y
          const { title: called, artist } = cds.rows.album(slot)
          // What is free, and what stands in it, from its highest to the name.
          const { frame } = cds.shelfRoom(), at = (/** @type {number} */ y) => ((1 - y) / 2) * innerHeight
          const boxes = ['media', 'more', 'search-button', 'foot'].flatMap((id) => { const e = document.getElementById(id), box = e?.getBoundingClientRect(); return box?.height ? [{ id, box }] : [] })
          const covered = boxes.filter(({ box }) => { for (let x = box.left; x <= box.right; x += 12) for (let y = box.top; y <= box.bottom; y += 12) if (cds.stage.pick(cds.placed(), x, y) >= 0) return true; return false }).map(({ id }) => id)
          const more = /** @type {HTMLElement} */ (document.getElementById('more')).getBoundingClientRect()
          return { covered, margin: innerWidth - more.right, over: at(frame.high) - more.bottom, under: /** @type {HTMLElement} */ (document.getElementById('foot')).getBoundingClientRect().top - name.getBoundingClientRect().bottom, much: Number(name.style.getPropertyValue('--much')), title, by, foot, called, artist, bar: /** @type {HTMLElement} */ (document.getElementById('foot')).getBoundingClientRect().top, wide: innerWidth }
        }, slot)
        const where = `${place} ${w}x${h}, ${rows} rows, ${what}`
        const ends = at.by.says ? at.by.box.bottom : at.title.box.bottom
        const low = h <= 480
        check(!at.covered.length, `${where}: nothing of the Shelf is under the controls ${at.covered.join(', ')}`)
        check(at.over >= at.margin - 1 && at.under >= at.margin / (low ? 2 : 1) - 1 && (low || Math.abs(at.over - at.under) < 2), `${where}: in the middle of what they leave free, ${at.over.toFixed(0)} from those at the top and ${at.under.toFixed(0)} from those at the foot, which are ${at.margin.toFixed(0)} from the edge`)
        check(at.much > 0.99 && at.title.says === at.called, `${where}: «${at.title.says.slice(0, 30)}» is under the one in front (${at.much})`)
        check(at.foot > 0 && at.title.box.top > at.foot && at.title.box.top - at.foot < 60, `${where}: right under it, ${(at.title.box.top - at.foot).toFixed(0)} below its feet`)
        check(at.bar - ends >= APART, `${where}: ${(at.bar - ends).toFixed(0)} over the bar`)
        check([at.title, at.by].every((line) => line.high < line.font * 1.6) && at.title.box.left >= 0 && at.title.box.right <= at.wide, `${where}: a line each, inside the page`)
        if (what === 'no author') check(at.by.high === 0, `${where}: and nothing where the author would be`)
      }
      // The bar that offers to go on with what was left stands over the views: the rows and the name make it room, and take it back.
      const stood = []
      for (const offers of [false, true, false]) {
        await page.evaluate((offers) => {
          const { cds } = /** @type {any} */ (window)
          cds.offers(offers ? { item: cds.comics.items.find((/** @type {any} */ i) => i.volume.mode !== 'text'), at: 4 } : null)
          cds.hud.come(60000)
        }, offers)
        await stands(page, 'shelf')
        stood.push(await page.evaluate(() => {
          const { cds } = /** @type {any} */ (window), { frame } = cds.shelfRoom(), at = (/** @type {number} */ y) => ((1 - y) / 2) * innerHeight
          const box = (/** @type {string} */ id) => /** @type {HTMLElement} */ (document.getElementById(id)).getBoundingClientRect()
          const [name, bar, more] = ['front-name', 'close-up', 'more'].map(box)
          let covered = false
          for (let x = bar.left; x <= bar.right; x += 12) for (let y = bar.top; y <= bar.bottom; y += 6) if (bar.height && cds.stage.pick(cds.placed(), x, y) >= 0) covered = true
          const much = Number(document.getElementById('front-name')?.style.getPropertyValue('--much'))
          return { bar: bar.height, covered, much, gap: bar.top - name.bottom, name: name.top - at(frame.low), over: at(frame.high) - more.bottom, margin: innerWidth - more.right, high: at(frame.high), low: at(frame.low) }
        }))
      }
      const [without, offered, again] = stood, here = `${place} ${w}x${h}, ${rows} rows, with something to go on with`
      check(offered.bar > 0 && !offered.covered && offered.much > 0.99, `${here}: its bar is over no spine, and the name is there (${offered.much})`)
      check(offered.name > 0 && offered.gap >= offered.margin / (h <= 480 ? 2 : 1) - 1 && offered.over >= offered.margin - 1, `${here}: ${offered.name.toFixed(0)} from the feet to the name, ${offered.gap.toFixed(0)} from there to the bar, ${offered.over.toFixed(0)} under those at the top`)
      check(!again.bar && Math.abs(again.high - without.high) < 0.5 && Math.abs(again.low - without.low) < 0.5, `${here}: once it is put away all is where it was`)
    }
    // Only the window changes, as when a telephone's browser brings its bar: it is seen at the size that it was.
    await page.evaluate(() => { const { cds } = /** @type {any} */ (window); cds.show('shelf'); cds.askShelfRows(1) })
    await settled(app)
    for (const [w, h] of [[...sizes[0]], [sizes[0][0], sizes[0][1] - 100], [...sizes[0]], [sizes[0][0], sizes[0][1] - 140]]) {
      await wait(1000)
      await page.setViewport({ width: w, height: h, deviceScaleFactor: 1, isMobile: place === 'phone', hasTouch: place === 'phone' })
      await wait(1000)
      const size = await page.evaluate(() => /** @type {any} */ (window).cds.zoom.z)
      check(Math.abs(size - (place === 'phone' ? 0.8 : 1)) < 0.001, `${place}, only the window changes, to ${w}x${h}: seen at ${size.toFixed(3)}`)
    }
    const [w, h] = sizes[0]
    await page.setViewport({ width: w, height: h, deviceScaleFactor: 1, isMobile: place === 'phone', hasTouch: place === 'phone' })
    await wait(1000)
    for (const view of ['skewed', 'wave', 'crate', 'floor', 'shelf']) {
      await page.evaluate((view) => { const { cds } = /** @type {any} */ (window); cds.show(view); cds.hud.come(60000) }, view)
      await settled(app)
      await stands(page, view, view === 'shelf')
      const much = await page.evaluate(() => Number(document.getElementById('front-name')?.style.getPropertyValue('--much')))
      check(view === 'shelf' ? much > 0.99 : much === 0, `${place}, ${view}: ${much ? 'it is there' : 'there is none'}`)
    }
    const gone = await page.evaluate(async () => {
      document.body.classList.add('quiet')
      await new Promise((then) => setTimeout(then, 1200))
      return ['front-name', 'views'].map((id) => getComputedStyle(/** @type {HTMLElement} */ (document.getElementById(id))).opacity)
    })
    check(gone.every((v) => v === '0'), `${place}: it goes with the controls`)
    if (app.wrong.length) check(false, `${place}: ${app.wrong.join('; ')}`)
  } finally {
    await app.close()
  }
}
console.log(bad ? `${bad} bad` : 'all well')
process.exit(bad ? 1 : 0)
