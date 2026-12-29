// With something out of the shelf, what is over it is only what it is used with. The die, which is for choosing from the
// shelf, fades out as a disc, a comic or a book is taken out and comes back as it is put back, also when it is read; and on
// the screens of telephones no button lies over the case, shut or open.
//
//   node tools/over-case.mjs [--gpu] [--shots folder]
import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import { openPage } from './browser.mjs'
import { openApp, settled } from './comics/app.mjs'
import { pretendCollection } from './pretend.mjs'

const { values } = parseArgs({ options: { gpu: { type: 'boolean' }, shots: { type: 'string' } } })
const gpu = Boolean(values.gpu)
const step = (/** @type {string} */ text) => console.log(`ok  ${text}`)
if (values.shots) await mkdir(values.shots, { recursive: true })
/** Telephones held upright and lying down, from the smallest. */
const SIZES = /** @type {const} */ ([[320, 568], [360, 640], [393, 851], [412, 915], [568, 320], [800, 360], [851, 393]])
const [WIDTH, HEIGHT] = SIZES[2]
/** Pixels that a round button can lie over the edge of a case. */
const EDGE = 6
/** @type {string[]} */
const bad = []

/** @param {import('puppeteer-core').Page} page */
function eyes(page) {
  const until = (/** @type {string} */ what, ms = 60000) => page.waitForFunction(what, { timeout: ms }).catch((error) => { throw new Error(`${what}: ${error.message}`) })
  /** Whether the die is seen, and whether a finger would find it, once it has come or gone. */
  const die = () => page.evaluate(async () => {
    const e = /** @type {HTMLElement} */ (document.getElementById('surprise'))
    await Promise.all(e.getAnimations().map((a) => a.finished.catch(() => {})))
    const { left, top, width, height } = e.getBoundingClientRect()
    return { seen: e.checkVisibility({ opacityProperty: true, visibilityProperty: true }), found: width > 0 && document.elementFromPoint(left + width / 2, top + height / 2)?.closest('#surprise') === e }
  })
  return {
    until,
    /** @param {string} when @param {boolean} there */
    async die(when, there) {
      await page.evaluate(() => /** @type {any} */ (window).cds.hud.come(60000))
      await new Promise((resolve) => setTimeout(resolve, 400)) // the touch that brings the controls is not for them
      const is = await die()
      if (is.seen !== there || is.found !== there) bad.push(`${when}: the die ${there ? 'is not there' : 'is there'}: ${JSON.stringify(is)}`)
      if (values.shots) await page.screenshot({ path: join(values.shots, `${when.replaceAll(/[^a-z0-9]+/g, '-')}.png`) })
    },
    /** That it goes little by little, and not at once: what the browser ran on it since the last time. @param {string} when */
    async fades(when) {
      const ran = await page.evaluate(() => /** @type {any} */ (window).ran.splice(0))
      if (!ran.includes('opacity')) bad.push(`${when}: the die was cut, and did not fade`)
    },
    listen: () => page.evaluate(() => {
      const ran = Object.assign(window, { ran: /** @type {string[]} */ ([]) }).ran
      document.getElementById('surprise')?.addEventListener('transitionrun', (e) => ran.push(e.propertyName))
    }),
    /**
     * Which buttons are over the case: touching its edge is not that, being over what is looked at and touched in it is. Open,
     * that is its discs and its list; shut, all of it. @param {string} when @param {boolean} [open]
     */
    async over(when, open = false) {
      const hits = await page.evaluate((open, edge) => {
        const { cds } = /** @type {any} */ (window)
        const placed = cds.placed()
        const out = Math.max(0, cds.slots().findIndex((/** @type {number} */ s) => cds.comics?.isOut(s)))
        const on = (/** @type {number} */ x, /** @type {number} */ y) => (open ? cds.stage.onDisc(placed[out], x, y) || cds.stage.onList(placed[out], x, y) !== null : cds.stage.pick(placed, x, y) === out)
        const parts = [.../** @type {NodeListOf<HTMLElement>} */ (document.querySelectorAll('#views, #media, #close-up button, #fresh, #more, #help-button, #surprise'))]
        return parts.filter((e) => e.checkVisibility({ opacityProperty: true, visibilityProperty: true })).flatMap((e) => {
          const { left, top, width, height } = e.getBoundingClientRect()
          let deep = 0
          for (let x = 0; x <= width; x += 2) for (let y = 0; y <= height; y += 2) if (on(left + x, top + y)) deep = Math.max(deep, top + height / 2 < innerHeight / 2 ? height - y : y)
          return deep > edge ? [`${e.id} by ${deep}`] : []
        })
      }, open, EDGE)
      if (hits.length && values.shots) await page.screenshot({ path: join(values.shots, `${when.replaceAll(/[^a-z0-9]+/g, '-')}.png`) })
      if (hits.length) bad.push(`${when}: ${hits.join(', ')} over the case`)
    },
    /** @param {number} width @param {number} height */
    async size(width, height) {
      await page.setViewport({ width, height, deviceScaleFactor: 1, isMobile: true, hasTouch: true })
      await page.waitForFunction((width) => innerWidth === width, {}, width)
      await page.evaluate(() => { const { cds } = /** @type {any} */ (window); cds.wake(); cds.hud.come(60000) })
      await rests()
    }
  }
  /** Until the case is drawn twice in the same place. */
  function rests() {
    return page.evaluate(async () => {
      const { cds } = /** @type {any} */ (window)
      const from = performance.now()
      for (let was = '', same = 0; (same < 3 || cds.glass.changing()) && performance.now() - from < 20000;) {
        await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
        const is = cds.stage.extent(cds.placed().slice(0, 1)).join()
        same = is === was ? same + 1 : 0
        was = is
      }
    })
  }
}

// --- Discs -----------------------------------------------------------------------------------------------------------
{
  const { page, close } = await openPage({ width: WIDTH, height: HEIGHT, gpu, mobile: true, collection: /** @type {any} */ (pretendCollection(12, { doubleEvery: 4, art: true })), query: 'auto' })
  const at = eyes(page)
  try {
    await at.until('window.cds?.begun && cds.shown()', 90000)
    await page.evaluate(() => { const { cds } = /** @type {any} */ (window); cds.freeze(false); cds.tutorial.skip() })
    await at.listen()
    await at.die('over the shelf', true)
    for (const double of [false, true]) {
      const what = double ? 'two discs' : 'a disc'
      await page.evaluate(() => /** @type {any} */ (window).ran.splice(0))
      await page.evaluate((double) => { const { cds } = /** @type {any} */ (window); cds.choose(cds.albums.findIndex((/** @type {any} */ a) => (a.discs === 2) === double)) }, double)
      await at.until('cds.state.chosen?.list && cds.state.chosen.out > 0.99')
      await at.die(`${what} out`, false)
      await at.fades(`${what} out`)
      for (const open of [false, true]) {
        if (open) {
          await page.evaluate(() => /** @type {any} */ (window).cds.toggleLid())
          await at.until('cds.state.chosen.open === 1')
        }
        for (const [width, height] of SIZES) {
          await at.size(width, height)
          await at.over(`${what}, ${open ? 'open' : 'shut'}, ${width}x${height}`, open)
        }
        await at.size(WIDTH, HEIGHT)
      }
      await at.die(`${what} open`, false)
      await page.evaluate(() => { const w = /** @type {any} */ (window); w.ran.splice(0); w.cds.leave() })
      await at.until('!cds.state.chosen && cds.state.near < 0.01')
      await at.die(`${what} put back`, true)
      await at.fades(`${what} put back`)
    }
  } finally {
    await close()
  }
}
// --- Comics and books -----------------------------------------------------------------------------------------------
{
  const app = await openApp({ mobile: true, width: WIDTH, height: HEIGHT, discs: 4, gpu })
  const { page } = app
  const at = eyes(page)
  try {
    await settled(app)
    await at.until('cds.comics?.state().volumes > 0')
    await page.evaluate(() => { const { cds } = /** @type {any} */ (window); cds.freeze(false); cds.tutorial.skip(); cds.showCollection('comics') })
    await at.until('cds.collection === "comics" && cds.comics.state().ready && cds.shown()')
    await at.listen()
    await at.die('over the comics', true)
    await page.evaluate(() => { const w = /** @type {any} */ (window); w.ran.splice(0); w.cds.choose(Math.round(w.cds.state.goal)) })
    await at.until('cds.comics.holds() === "hand" && cds.comics.state().out?.phase === "held"')
    await at.die('a comic in the hand', false)
    await at.fades('a comic in the hand')
    for (const [width, height] of SIZES) {
      await at.size(width, height)
      await at.over(`a comic, ${width}x${height}`)
    }
    await at.size(WIDTH, HEIGHT)
    await page.evaluate(() => void /** @type {any} */ (window).cds.comics.open())
    await at.until('document.querySelector("dialog.comic-ask[open]") || cds.comics.holds() === "reading"')
    await page.evaluate(() => /** @type {HTMLElement | null} */ (document.querySelector('.comic-ask .ways button:last-child'))?.click())
    await at.until('cds.comics.holds() === "reading" && cds.comics.reader()?.state().ready')
    await at.die('a comic being read', false)
    await page.evaluate(() => { /** @type {any} */ (window).ran.splice(0); void /** @type {any} */ (window).cds.comics.back() })
    for (const end = Date.now() + 30000; await page.evaluate(() => /** @type {any} */ (window).cds.comics.holds()); ) {
      assert.ok(Date.now() < end, 'the comic does not go back')
      await new Promise((resolve) => setTimeout(resolve, 300))
      await page.evaluate(() => { const { comics } = /** @type {any} */ (window).cds; if (comics.holds() === 'hand') void comics.back() })
    }
    await at.die('the comic put back', true)
    await at.fades('the comic put back')
    assert.deepEqual(app.wrong, [])
  } finally {
    await app.close()
  }
}
assert.deepEqual(bad, [])
step('the die goes as a disc or a comic is taken out, is not over an open one, and comes back as it is put back')
step(`no button lies over a case on ${SIZES.length} screens of telephones, shut or open, with one disc and with two`)
process.exit()
