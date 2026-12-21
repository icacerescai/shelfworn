// A case of two discs, seen as a person turns it: closed and open, in each skin, with a track sounding.
//   node tools/double-views.mjs [--gpu] [--out shots/double-views]
import { mkdir } from 'node:fs/promises'
import { parseArgs } from 'node:util'
import { openPage } from './browser.mjs'
import { pretendCollection } from './pretend.mjs'

const { values } = parseArgs({ options: { gpu: { type: 'boolean' }, out: { type: 'string', default: 'shots/double-views' }, size: { type: 'string', default: '1366x768' } } })
const [width, height] = values.size.split('x').map(Number)
await mkdir(values.out, { recursive: true })
const { page, close } = await openPage({ width, height, gpu: Boolean(values.gpu), collection: /** @type {any} */ (pretendCollection(12, { doubleEvery: 4, art: true })), query: 'auto', open: true })
const wait = (/** @type {number} */ ms) => new Promise((resolve) => setTimeout(resolve, ms))
try {
  await page.waitForFunction(() => /** @type {any} */ (window).cds.shown(), { timeout: 90000 })
  await page.evaluate(() => {
    const w = /** @type {any} */ (window)
    w.cds.freeze(false)
    w.cds.player.position = () => ({ at: 70, of: 200 })
    w.fakePad = { id: 'Wireless Controller (Vendor: 054c)', connected: true, index: 0, mapping: 'standard', buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })), axes: [0, 0, 0, 0] }
    Object.defineProperty(navigator, 'getGamepads', { value: () => [w.fakePad] })
    window.dispatchEvent(Object.assign(new Event('gamepadconnected'), { gamepad: w.fakePad }))
  })
  const slot = await page.evaluate(() => /** @type {any} */ (window).cds.albums.findIndex((/** @type {any} */ a) => a.discs === 2))
  for (const skin of ['classic', 'translucent']) {
    await page.evaluate((s) => /** @type {any} */ (window).cds.skin.set(s), skin)
    await page.evaluate((i) => { const c = /** @type {any} */ (window).cds; Object.assign(c.now, { playing: true, albumId: c.albums[i].id, trackId: c.albums[i].id + '-0' }); return c.choose(i) }, slot)
    await page.waitForFunction(() => /** @type {any} */ (window).cds.state.chosen?.list, { timeout: 60000 })
    await wait(1500)
    for (const yaw of [0, 0.8, 1.57, 2.4, 3.14, 3.9, 4.71, 5.5]) {
      await page.evaluate((y) => { const c = /** @type {any} */ (window).cds; c.state.chosen.yaw = y; c.state.chosen.pitch = 0.1; c.wake() }, yaw)
      await wait(700)
      await page.screenshot({ path: `${values.out}/${skin}-closed-${yaw}.png` })
    }
    await page.evaluate(() => { const c = /** @type {any} */ (window).cds; Object.assign(c.state.chosen, { yaw: 0, pitch: 0 }) })
    await page.keyboard.press('Enter')
    await wait(2500)
    await page.screenshot({ path: `${values.out}/${skin}-open-cd1.png` })
    for (const yaw of [0.5, 1.0, 1.57, -0.8]) {
      await page.evaluate((y) => { const c = /** @type {any} */ (window).cds; c.state.chosen.yaw = y; c.wake() }, yaw)
      await wait(900)
      await page.screenshot({ path: `${values.out}/${skin}-open-turned-${yaw}.png` })
    }
    await page.evaluate(() => { const c = /** @type {any} */ (window).cds; c.state.chosen.yaw = 0 })
    await page.evaluate(() => { const c = /** @type {any} */ (window).cds; const t = c.state.chosen.list.tracks; return c.player.play(c.state.chosen.album.id, t[t.length - 1].id) }).catch(() => {})
    await wait(2200)
    await page.screenshot({ path: `${values.out}/${skin}-open-cd2.png` })
    await page.keyboard.press('Escape'); await page.keyboard.press('Escape')
    await page.waitForFunction(() => !/** @type {any} */ (window).cds.state.chosen, { timeout: 20000 })
  }
  console.log('pictures in', values.out)
} finally { await close() }
