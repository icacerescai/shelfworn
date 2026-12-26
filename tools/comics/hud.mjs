// node tools/comics/hud.mjs: the temporary controls, on a touchscreen after they have faded.
import assert from 'node:assert/strict'
import { openApp, settled, wait } from './app.mjs'

const app = await openApp({ mobile: true, width: 393, height: 851, discs: 4 })
const { page } = app
/** @param {string} selector */
const opacity = (selector) => page.$eval(selector, (e) => Number(getComputedStyle(e).opacity))
/** @param {string} selector */
const center = (selector) => page.$eval(selector, (e) => { const r = e.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 } })
async function fade() {
  await page.waitForFunction(() => document.body.classList.contains('quiet'), { timeout: 20000 })
  await wait(400)
}
async function take() {
  const at = await page.evaluate(() => {
    const c = /** @type {any} */ (window).cds
    const p = c.placed()[c.slots().indexOf(Math.round(c.state.goal))]
    const point = c.stage.discAt(p)
    return { x: (point.x / 2 + 0.5) * innerWidth, y: (0.5 - point.y / 2) * innerHeight }
  })
  await page.touchscreen.tap(at.x, at.y)
}
try {
  await page.waitForFunction(() => /** @type {any} */ (window).cds?.comics?.items.length, { timeout: 30000 })
  await page.evaluate(() => { const c = /** @type {any} */ (window).cds; c.tutorial.skip(); c.showCollection('comics') })
  await page.waitForFunction(() => /** @type {any} */ (window).cds.collection === 'comics', { timeout: 15000 })
  await settled(app)
  for (const motion of ['no-preference', 'reduce']) {
    await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: motion }])
    await fade()
    await take()
    await page.waitForFunction(() => /** @type {any} */ (window).cds.comics.state().out?.phase === 'held', { timeout: 15000 })
    await wait(6000)
    const seen = await opacity('#close-up')
    console.log(`${motion}: close-up opacity 6s after arrival: ${seen}`)
    assert.ok(seen > 0.95, 'the controls should be visible six seconds after a volume arrives')
    await fade()
    const read = await center('#read')
    await page.touchscreen.tap(read.x, read.y)
    await wait(400)
    assert.ok(await opacity('#close-up') > 0.95, 'a touch on the faded bar should show it')
    assert.equal(await page.evaluate(() => /** @type {any} */ (window).cds.comics.state().holds), 'hand', 'the first touch should not read')
    await page.touchscreen.tap(read.x, read.y)
    await page.waitForFunction(() => /** @type {any} */ (window).cds.comics.state().holds === 'reading', { timeout: 15000 })
    await page.keyboard.press('Escape')
    await page.waitForFunction(() => /** @type {any} */ (window).cds.comics.state().holds === 'hand', { timeout: 15000 })
    await page.keyboard.press('Escape')
    await page.waitForFunction(() => !/** @type {any} */ (window).cds.comics.state().holds, { timeout: 15000 })
    await settled(app)
    console.log(`${motion}: faded bar wakes on the first touch and reads on the second`)
  }
  await page.evaluate(() => /** @type {any} */ (window).cds.showCollection('music'))
  await page.waitForFunction(() => /** @type {any} */ (window).cds.collection === 'music', { timeout: 15000 })
  await settled(app)
  await fade()
  await take()
  await page.waitForFunction(() => Boolean(/** @type {any} */ (window).cds.state.chosen), { timeout: 15000 })
  await wait(6000)
  assert.ok(await opacity('#close-up') > 0.95, 'the controls should be visible after a disc arrives')
  console.log('reduce: disc close-up controls remain visible at 6s')
} finally {
  await app.close()
}
