import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { readFile } from 'node:fs/promises'
import { openPage } from './browser.mjs'
import { pretendCollection } from './pretend.mjs'

await mkdir('shots/menu', { recursive: true })
const { version } = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'))
for (const [width, height] of [[1366, 768], [1920, 1080]]) {
  const { page, close } = await openPage({ width, height, gpu: false, collection: pretendCollection(20), open: true })
  try {
    await page.evaluate(async () => {
      const cds = /** @type {any} */ (window).cds
      cds.freeze(false)
      while (!cds.ready()) await new Promise((resolve) => setTimeout(resolve, 50))
      cds.freeze(true)
      cds.render()
      const state = /** @type {any} */ (window)
      state.testButtons = Array.from({ length: 17 }, () => ({ pressed: false }))
      state.testPad = null
      Object.defineProperty(navigator, 'getGamepads', { value: () => state.testPad ? [state.testPad] : [] })
    })
    await page.evaluate((version) => { /** @type {any} */ (window).shelfworn = { version } }, version)
    const setPad = async (/** @type {string | null} */ id) => {
      await page.evaluate((id) => {
        const w = /** @type {any} */ (window)
        w.testPad = id === null ? null : { id, connected: true, buttons: w.testButtons }
        const event = new Event(id === null ? 'gamepaddisconnected' : 'gamepadconnected')
        Object.defineProperty(event, 'gamepad', { value: w.testPad })
        window.dispatchEvent(event)
      }, id)
      await new Promise((resolve) => setTimeout(resolve, 150))
    }
    const pad = async (/** @type {number} */ i) => {
      await page.evaluate((i) => { /** @type {any} */ (window).testButtons[i].pressed = true }, i)
      await new Promise((resolve) => setTimeout(resolve, 120))
      await page.evaluate((i) => { /** @type {any} */ (window).testButtons[i].pressed = false }, i)
      await new Promise((resolve) => setTimeout(resolve, 120))
    }
    await page.$eval('#more', (e) => /** @type {HTMLElement} */ (e).click())
    assert.equal(await page.$eval('.menu-prompts', (e) => /** @type {HTMLElement} */ (e).hidden), true)
    assert.equal(await page.$eval('.menu-help .help-intro:nth-of-type(3)', (e) => /** @type {HTMLElement} */ (e).hidden), true)
    assert.equal(await page.$eval('.section-arrow', (e) => e.textContent), '←')
    for (const [id, expected] of [['Vendor: 045e', 'LB'], ['Vendor: 054c', 'L1'], ['Unknown', 'L']]) {
      await setPad(id)
      assert.ok((await page.$eval('.section-arrow', (e) => e.textContent))?.includes(expected))
      assert.equal(await page.$eval('.menu-prompts', (e) => /** @type {HTMLElement} */ (e).hidden), false)
    }
    await setPad(null)
    assert.equal(await page.$eval('.menu-prompts', (e) => /** @type {HTMLElement} */ (e).hidden), true)
    await setPad('Wireless Controller (Vendor: 054c Product: 0ce6)')
    await pad(9)
    assert.equal(await page.$eval('#menu', (e) => /** @type {HTMLDialogElement} */ (e).open), false)
    const view = await page.evaluate(() => /** @type {any} */ (window).cds.state.view)
    await pad(5)
    assert.notEqual(await page.evaluate(() => /** @type {any} */ (window).cds.state.view), view)
    await pad(4)
    assert.equal(await page.evaluate(() => /** @type {any} */ (window).cds.state.view), view)
    await pad(9)
    assert.equal(await page.$eval('#menu', (e) => /** @type {HTMLDialogElement} */ (e).open), true)
    await pad(5)
    assert.equal(await page.$eval('#menu .section-tab[aria-current=page]', (e) => e.textContent), 'Appearance')
    await pad(4)
    assert.equal(await page.$eval('#menu .section-tab[aria-current=page]', (e) => e.textContent), 'Music')
    await pad(13)
    assert.ok(await page.evaluate(() => document.activeElement?.closest('#menu')))
    await pad(1)
    assert.equal(await page.$eval('#menu', (e) => /** @type {HTMLDialogElement} */ (e).open), false)
    for (const lang of ['en', 'es']) {
      await page.$eval('#more', (e) => /** @type {HTMLElement} */ (e).click())
      await page.$$eval('#menu .section-tab', (tabs) => /** @type {HTMLElement} */ (tabs[3]).click())
      await page.click(`#menu .menu-help .language [data-key=${lang}]`)
      assert.ok((await page.$eval('.menu-help .help-intro', (e) => e.textContent))?.includes(`Shelfworn ${version}`))
      for (const mode of ['keyboard', 'dualsense']) {
        await setPad(mode === 'dualsense' ? 'Wireless Controller (Vendor: 054c Product: 0ce6)' : null)
        for (let i = 0; i < 4; i++) {
          await page.$$eval('#menu .section-tab', (tabs, n) => /** @type {HTMLElement} */ (tabs[n]).click(), i)
          await new Promise((resolve) => setTimeout(resolve, 200))
          assert.equal(await page.$eval('.menu-prompts', (e) => /** @type {HTMLElement} */ (e).hidden), mode === 'keyboard')
          await page.evaluate(() => /** @type {any} */ (window).cds.render())
          await page.screenshot({ path: `shots/menu/${lang}-${width}x${height}-${['music', 'appearance', 'video', 'help'][i]}-${mode}.png` })
        }
        await page.$eval('#menu', (e) => /** @type {HTMLDialogElement} */ (e).close())
        await page.evaluate(() => { document.body.classList.remove('quiet'); /** @type {any} */ (window).cds.render() })
        await page.screenshot({ path: `shots/menu/${lang}-${width}x${height}-closed-${mode}.png` })
        if (mode === 'keyboard') await page.$eval('#more', (e) => /** @type {HTMLElement} */ (e).click())
      }
    }
  } finally { await close() }
}
