// A case that is turned while it is open must not go under the buttons below it.
//   node tools/clearance.mjs [--size 1366x768]
import assert from 'node:assert/strict'
import { parseArgs } from 'node:util'
import { openPage } from './browser.mjs'
import { pretendCollection } from './pretend.mjs'

const { values } = parseArgs({ options: { size: { type: 'string', default: '1366x768' }, gpu: { type: 'boolean' } } })
const [width, height] = values.size.split('x').map(Number)
/** Waits until the case is drawn twice in the same place: nothing takes it anywhere else after that. */
const settled = () => page.evaluate(async () => {
  const c = /** @type {any} */ (window).cds
  const drawn = () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
  c.wake()
  for (let was = '', same = 0, end = performance.now() + 20000; same < 2;) {
    await drawn()
    const is = c.stage.extent(c.placed().slice(0, 1)).join()
    same = is === was && c.state.chosen.open === 1 ? same + 1 : 0
    was = is
    if (performance.now() > end) throw new Error('the case does not come to rest')
  }
})
const { page, close } = await openPage({ width, height, gpu: Boolean(values.gpu), collection: /** @type {any} */ (pretendCollection(12, { doubleEvery: 4, art: true })), query: 'auto', open: true })
try {
  await page.waitForFunction(() => /** @type {any} */ (window).cds.shown(), { timeout: 90000 })
  await page.evaluate(() => /** @type {any} */ (window).cds.freeze(false))
  const rows = []
  for (const skin of ['classic', 'translucent']) for (const double of [true, false]) {
    await page.evaluate((s) => /** @type {any} */ (window).cds.skin.set(s), skin)
    await page.evaluate((d) => { const c = /** @type {any} */ (window).cds; return c.choose(c.albums.findIndex((/** @type {any} */ a) => (a.discs === 2) === d)) }, double)
    await page.waitForFunction(() => /** @type {any} */ (window).cds.state.chosen?.list, { timeout: 60000 })
    await page.keyboard.press('Enter')
    await settled()
    for (const [yaw, pitch] of [[0, 0], [0.5, 0], [1, 0], [1.57, 0], [-0.8, 0], [-1.57, 0], [0.5, 0.5], [0.5, -0.5], [0.9, 0.3], [1.2, 0.4], [1.2, 0.8], [0.5, 0.8], [1.2, -0.8], [0, 1.3], [0, -1.3], [-1.2, 0.8]]) {
      await page.evaluate((y, p) => { const c = /** @type {any} */ (window).cds; Object.assign(c.state.chosen, { yaw: y, pitch: p, dyaw: 0, dpitch: 0 }); c.wake() }, yaw, pitch)
      await settled()
      const r = await page.evaluate(() => {
        const c = /** @type {any} */ (window).cds
        const [x0, y0, x1, y1] = c.stage.extent(c.placed().slice(0, 1))
        const px = (/** @type {number} */ x, /** @type {number} */ y) => [(x + 1) / 2 * innerWidth, (1 - y) / 2 * innerHeight]
        const [left, top] = px(x0, y1), [right, bottom] = px(x1, y0)
        const buttons = ['#back', '#play'].map((id) => document.querySelector(id)?.getBoundingClientRect()).filter((b) => b && b.width > 0)
        return { box: [left, top, right, bottom].map(Math.round), hits: buttons.filter((b) => b && !(right < b.left || left > b.right || bottom < b.top || top > b.bottom)).length, bar: Math.round(Math.min(...buttons.map((b) => b?.top ?? 1e9))) }
      })
      rows.push({ skin, double, yaw, pitch, ...r })
    }
    await page.keyboard.press('Escape'); await page.keyboard.press('Escape')
    await page.waitForFunction(() => !/** @type {any} */ (window).cds.state.chosen, { timeout: 20000 })
  }
  for (const r of rows.filter((r) => r.hits)) console.log('under the buttons:', JSON.stringify(r))
  assert.equal(rows.filter((r) => r.hits).length, 0, 'a case that turns open stays clear of the buttons')
  console.log(`${rows.length} turned and open views clear of the buttons at ${width}x${height}`)
} finally { await close() }
