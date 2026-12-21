import assert from 'node:assert/strict'
import { openPage } from './browser.mjs'
import { pretendCollection } from './pretend.mjs'

const wait = (/** @type {number} */ ms) => new Promise((resolve) => setTimeout(resolve, ms))
const lines = Array.from({ length: 60 }, (_, i) => `A long plain lyric line ${i}`)
const collection = { ...pretendCollection(12), lyrics: async () => ({ lines, times: null }) }
const { page, close } = await openPage({ width: 1366, height: 768, gpu: false, collection, query: 'auto', open: true })
try {
  await page.waitForFunction(() => /** @type {any} */ (window).cds.shown(), { timeout: 60000 })
  await page.evaluate(async () => {
    const w = /** @type {any} */ (window), c = w.cds
    c.freeze(false)
    w.fakePad = { id: 'Vendor: 054c', connected: true, index: 0, mapping: 'standard', buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })), axes: [0, 0, 0, 0] }
    Object.defineProperty(navigator, 'getGamepads', { value: () => [w.fakePad] })
    const e = new Event('gamepadconnected'); Object.defineProperty(e, 'gamepad', { value: w.fakePad }); window.dispatchEvent(e)
    Object.assign(c.now, { playing: true, albumId: c.albums[3].id, trackId: 'plain' })
    await c.choose(3)
    await c.lyrics.follow('plain')
    c.wake()
  })
  await page.waitForFunction(() => /** @type {any} */ (window).cds.state.chosen?.list, { timeout: 30000 })
  const press = async (/** @type {number} */ n) => {
    await page.evaluate((i) => { /** @type {any} */ (window).fakePad.buttons[i].pressed = true }, n); await wait(150)
    await page.evaluate((i) => { /** @type {any} */ (window).fakePad.buttons[i].pressed = false }, n); await wait(150)
  }
  await press(3)
  await page.waitForFunction(() => document.querySelector('#lyrics')?.classList.contains('on'), { timeout: 15000 })
  await wait(500)
  const before = await page.$eval('#lyrics > div', e => e.style.translate)
  const volume = await page.evaluate(() => /** @type {any} */ (window).cds.sound.level)
  await press(13)
  const after = await page.$eval('#lyrics > div', e => e.style.translate)
  assert.notEqual(after, before, 'D-pad down scrolls plain lyrics')
  assert.equal(await page.evaluate(() => /** @type {any} */ (window).cds.sound.level), volume, 'scrolling does not change volume')
  await press(9)
  await press(4)
  const scrollBefore = await page.$eval('#menu .menu-pages', e => e.scrollTop)
  await page.evaluate(() => { /** @type {any} */ (window).fakePad.axes[3] = 0.9 }); await wait(700)
  await page.evaluate(() => { /** @type {any} */ (window).fakePad.axes[3] = 0 }); await wait(150)
  const scrollAfter = await page.$eval('#menu .menu-pages', e => e.scrollTop)
  assert.ok(scrollAfter > scrollBefore, 'right stick scrolls menu help')
  await press(5)
  await page.evaluate(() => { /** @type {any} */ (window).cds.player.position = () => ({ at: 20, of: 200 }); /** @type {any} */ (window).cds.player.seek = async (/** @type {number} */ at) => { /** @type {any} */ (window).seeked = at } })
  await wait(400)
  await page.$eval('#menu .main input[type=range]', e => e.focus())
  await press(15)
  assert.ok(await page.evaluate(() => /** @type {any} */ (window).seeked >= 24), 'seek advances by several seconds')
  await page.evaluate(() => { const e = /** @type {HTMLElement} */ (document.getElementById('fresh')); e.hidden = false; e.textContent = 'Collection changed' })
  await wait(400)
  assert.equal(await page.$eval('#menu .ends > button', e => e.textContent), 'Collection changed')
  assert.equal(await page.$eval('#choose', e => getComputedStyle(e).display), 'none', 'native picker is not reachable by controller')
  await press(1)
  await press(3)
  await press(0)
  await page.waitForFunction(() => /** @type {any} */ (window).cds.state.chosen?.opening, { timeout: 10000 })
  await press(13)
  await press(1)
  assert.equal(await page.evaluate(() => Boolean(/** @type {any} */ (window).cds.state.chosen && !/** @type {any} */ (window).cds.state.chosen.opening)), true, 'back shuts the lid and keeps the case')
  console.log('ok  controller scrolls plain lyrics and help, seeks, closes lid and reaches refresh')
} finally { await close() }
