import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { openPage } from './browser.mjs'
import { pretendCollection } from './pretend.mjs'

await mkdir('shots/menu', { recursive: true })
for (const [width, height] of [[1366, 768], [1920, 1080]]) {
  const { page, close } = await openPage({ width, height, gpu: false, collection: pretendCollection(20), open: true })
  try {
    await page.evaluate(async () => {
      const cds = /** @type {any} */ (window).cds
      cds.freeze(false)
      while (!cds.ready()) await new Promise((resolve) => setTimeout(resolve, 50))
      cds.freeze(true)
      cds.render()
    })
    await page.evaluate(() => {
      const state = /** @type {any} */ (window)
      state.testButtons = Array.from({ length: 17 }, () => ({ pressed: false }))
      Object.defineProperty(navigator, 'getGamepads', { value: () => [{ connected: true, buttons: state.testButtons }] })
    })
    await page.$eval('#more', (e) => /** @type {HTMLElement} */ (e).click())
    assert.deepEqual(await page.$$eval('#menu .section-tab', (tabs) => tabs.map((e) => e.textContent)), ['Music', 'Appearance', 'Video', 'Help'])
    await page.keyboard.press('ArrowLeft')
    assert.equal(await page.$eval('#menu .section-tab[aria-current=page]', (e) => e.textContent), 'Help')
    await page.keyboard.press('e')
    assert.equal(await page.$eval('#menu .section-tab[aria-current=page]', (e) => e.textContent), 'Music')
    const pad = async (/** @type {number} */ index) => {
      await page.evaluate((i) => { /** @type {any} */ (window).testButtons[i].pressed = true }, index)
      await new Promise((resolve) => setTimeout(resolve, 100))
      await page.evaluate((i) => { /** @type {any} */ (window).testButtons[i].pressed = false }, index)
      await new Promise((resolve) => setTimeout(resolve, 100))
    }
    await pad(5)
    assert.equal(await page.$eval('#menu .section-tab[aria-current=page]', (e) => e.textContent), 'Appearance')
    await pad(4)
    assert.equal(await page.$eval('#menu .section-tab[aria-current=page]', (e) => e.textContent), 'Music')
    await pad(13)
    assert.ok(await page.evaluate(() => document.activeElement?.closest('#menu')))
    await pad(1)
    assert.equal(await page.$eval('#menu', (e) => /** @type {HTMLDialogElement} */ (e).open), false)
    await pad(9)
    assert.equal(await page.$eval('#menu', (e) => /** @type {HTMLDialogElement} */ (e).open), true)
    for (const lang of ['en', 'es']) {
      await page.$$eval('#menu .section-tab', (tabs) => /** @type {HTMLElement} */ (tabs[0]).click())
      await page.click(`#menu .ends [data-key=${lang}]`)
      for (let i = 0; i < 4; i++) {
        await page.$$eval('#menu .section-tab', (tabs, n) => /** @type {HTMLElement} */ (tabs[n]).click(), i)
        await new Promise((resolve) => setTimeout(resolve, 250))
        await page.screenshot({ path: `shots/menu/${lang}-${width}x${height}-${['music', 'appearance', 'video', 'help'][i]}.png` })
      }
    }
    await page.$$eval('#menu .section-tab', (tabs) => /** @type {HTMLElement} */ (tabs[2]).click())
    await page.click('#menu .setting:last-of-type [data-key="30"]')
    assert.equal(await page.evaluate(() => /** @type {any} */ (window).cds.video.cap), 30)
    assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('video') ?? '{}').preset), 'custom')
    await page.reload()
    assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('video') ?? '{}').values.cap), 30)
  } finally { await close() }
}
