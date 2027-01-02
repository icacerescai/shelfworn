// How a case is turned. Shut, a hand turns it as it likes, and it does not go under the buttons below it. Opened from any angle it
// comes to its front with its lid; open, neither the mouse nor the keys move it; and shut again it is straight, and turns.
//   node tools/clearance.mjs [--size 1366x768]
import assert from 'node:assert/strict'
import { parseArgs } from 'node:util'
import { openPage } from './browser.mjs'
import { pretendCollection } from './pretend.mjs'

const { values } = parseArgs({ options: { size: { type: 'string', default: '1366x768' }, gpu: { type: 'boolean' } } })
const [width, height] = values.size.split('x').map(Number)
/** Waits until the case is drawn twice in the same place: nothing takes it anywhere else after that. */
const settled = (open = 0) => page.evaluate(async (open) => {
  const c = /** @type {any} */ (window).cds
  const drawn = () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
  c.wake()
  for (let was = '', same = 0, end = performance.now() + 20000; same < 2;) {
    await drawn()
    const is = c.stage.extent(c.placed().slice(0, 1)).join()
    same = is === was && c.state.chosen.open === open ? same + 1 : 0
    was = is
    if (performance.now() > end) throw new Error('the case does not come to rest')
  }
}, open)
const { page, close } = await openPage({ width, height, gpu: Boolean(values.gpu), collection: /** @type {any} */ (pretendCollection(12, { doubleEvery: 4, art: true })), query: 'auto', open: true })
try {
  await page.waitForFunction(() => /** @type {any} */ (window).cds.shown(), { timeout: 90000 })
  await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'no-preference' }]) // GitHub's machines ask for less, and then nothing is on its way
  await page.evaluate(() => /** @type {any} */ (window).cds.freeze(false))
  const now = () => page.evaluate(() => { const { yaw, pitch, open, opening } = /** @type {any} */ (window).cds.state.chosen; return { yaw, pitch, open, opening } })
  const front = { yaw: 0, pitch: 0, open: 1, opening: true }
  /** A drag, on the case and off its disc. @param {number} dx @param {number} dy */
  const drag = async (dx, dy) => {
    const { x, y } = await page.evaluate(() => {
      const { stage, placed } = /** @type {any} */ (window).cds
      for (let y = innerHeight * 0.35; y < innerHeight * 0.8; y += 6) for (let x = innerWidth * 0.25; x < innerWidth * 0.75; x += 6) if (stage.pick(placed(), x, y) === 0 && !stage.onDisc(placed()[0], x, y)) return { x, y }
      throw new Error('no case under the mouse')
    })
    await page.mouse.move(x, y)
    await page.mouse.down()
    await page.mouse.move(x + dx, y + dy, { steps: 8 })
    await page.mouse.up()
  }
  const rows = []
  for (const skin of ['classic', 'translucent']) for (const double of [true, false]) {
    await page.evaluate((s) => /** @type {any} */ (window).cds.skin.set(s), skin)
    await page.evaluate((d) => { const c = /** @type {any} */ (window).cds; return c.choose(c.albums.findIndex((/** @type {any} */ a) => (a.discs === 2) === d)) }, double)
    await page.waitForFunction(() => /** @type {any} */ (window).cds.state.chosen?.list, { timeout: 60000 })
    await settled()
    for (const [yaw, pitch] of [[0, 0], [0.5, 0], [1, 0], [1.57, 0], [-0.8, 0], [-1.57, 0], [0.5, 0.5], [0.5, -0.5], [0.9, 0.3], [1.2, 0.4], [1.2, 0.8], [0.5, 0.8], [1.2, -0.8], [0, 1.3], [0, -1.3], [-1.2, 0.8]]) {
      await page.evaluate((y, p) => { const c = /** @type {any} */ (window).cds; Object.assign(c.state.chosen, { yaw: y, pitch: p, dyaw: 0, dpitch: 0 }); c.wake() }, yaw, pitch)
      await settled()
      const r = await page.evaluate(() => {
        const c = /** @type {any} */ (window).cds
        const [x0, y0, x1, y1] = c.stage.extent(c.placed().slice(0, 1))
        const px = (/** @type {number} */ x, /** @type {number} */ y) => [(x + 1) / 2 * innerWidth, (1 - y) / 2 * innerHeight]
        const [left, top] = px(x0, y1), [right, bottom] = px(x1, y0)
        const buttons = ['#close-up'].map((id) => document.querySelector(id)?.getBoundingClientRect()).filter((b) => b && b.width > 0)
        return { box: [left, top, right, bottom].map(Math.round), hits: buttons.filter((b) => b && !(right < b.left || left > b.right || bottom < b.top || top > b.bottom)).length, bar: Math.round(Math.min(...buttons.map((b) => b?.top ?? 1e9))) }
      })
      rows.push({ skin, double, yaw, pitch, ...r })
    }
    // Opened from its side, from its back, and from more than a whole turn away.
    for (const [yaw, pitch] of double ? [[-1.2, 0.6]] : [[2.6, -0.5], [9, 0.3]]) {
      await page.evaluate((y, p) => { const c = /** @type {any} */ (window).cds; Object.assign(c.state.chosen, { yaw: y, pitch: p, dyaw: 0, dpitch: 0, kept: null }); c.wake() }, yaw, pitch)
      await page.keyboard.press('Enter')
      await settled(1)
      assert.deepEqual(await now(), front, `opened from ${yaw} ${pitch}`)
      await drag(160, 40)
      await settled(1)
      assert.deepEqual(await now(), front, 'a drag on the open case moved it, or shut it')
      await page.keyboard.down('Shift')
      for (const key of /** @type {const} */ (['ArrowLeft', 'ArrowUp'])) await page.keyboard.press(key)
      await page.keyboard.up('Shift')
      await settled(1)
      assert.deepEqual(await now(), front, 'the keys turned the open case')
      await page.keyboard.press('Escape')
      await settled()
      assert.deepEqual(await now(), { yaw: 0, pitch: 0, open: 0, opening: false }, 'it is not straight when it is shut')
    }
    await drag(120, 0)
    assert.ok((await now()).yaw > 0.2, 'shut, a drag does not turn it')
    await page.keyboard.press('Escape')
    await page.waitForFunction(() => !/** @type {any} */ (window).cds.state.chosen, { timeout: 20000 })
  }
  for (const r of rows.filter((r) => r.hits)) console.log('under the buttons:', JSON.stringify(r))
  assert.equal(rows.filter((r) => r.hits).length, 0, 'a case that is turned stays clear of the buttons')
  console.log(`${rows.length} turned views clear of the buttons at ${width}x${height}; open, nothing turns it`)
} finally { await close() }
