import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { openPage } from './browser.mjs'
import { pretendCollection } from './pretend.mjs'

await mkdir('shots/joined', { recursive: true })
for (const [name, width, height] of /** @type {[string, number, number][]} */ ([['phone', 360, 780], ['desktop', 1280, 800]])) {
  const { page, close } = await openPage({ width, height, gpu: 'integrated', collection: pretendCollection(4), open: true })
  try {
    await page.evaluate(async () => {
      const cds = /** @type {any} */ (window).cds
      cds.tutorial.skip?.()
      cds.freeze(false)
      while (!cds.ready()) await new Promise((resolve) => setTimeout(resolve, 50))
      cds.freeze(true)
      cds.hold(0)
      cds.render()
    })
    const id = await page.evaluate(() => /** @type {any} */ (window).cds.albums[0].id)
    assert.equal(await page.evaluate((id) => /** @type {any} */ (window).cds.wear.get(id), id), 0)
    await page.evaluate((id) => { const cds = /** @type {any} */ (window).cds; cds.uses.listened(id, 360000); cds.render() }, id)
    assert.ok(await page.evaluate((id) => /** @type {any} */ (window).cds.wear.get(id), id) > 0)
    await page.$eval('#more', (e) => /** @type {HTMLElement} */ (e).click())
    await page.waitForSelector('.worn-block:not([hidden])')
    await page.$eval('.worn-block', (e) => e.scrollIntoView())
    await page.screenshot({ path: `shots/joined/${name}-row.png` })
    await page.$eval('.worn-switch', (e) => /** @type {HTMLElement} */ (e).click())
    assert.equal(await page.evaluate((id) => /** @type {any} */ (window).cds.wear.get(id), id), 0)
    await page.$eval('.worn-switch', (e) => /** @type {HTMLElement} */ (e).click())
    await page.$eval('.worn-block input', (e) => { const el = /** @type {HTMLInputElement} */ (e); el.value = '0'; el.dispatchEvent(new Event('input', { bubbles: true })) })
    assert.equal(await page.evaluate((id) => /** @type {any} */ (window).cds.wear.get(id), id), 0)
    await page.$eval('#menu', (e) => /** @type {HTMLDialogElement} */ (e).close())
    await page.evaluate(async () => { const cds = /** @type {any} */ (window).cds; await cds.bringClose(cds.albums[0], { yaw: -0.2 }); for (let i = 0; i < 120; i++) cds.step(0.05); cds.render() })
    await page.screenshot({ path: `shots/joined/${name}-before.png` })
    await page.$eval('#more', (e) => /** @type {HTMLElement} */ (e).click())
    await page.$eval('.worn-block input', (e) => { const el = /** @type {HTMLInputElement} */ (e); el.value = '1'; el.dispatchEvent(new Event('input', { bubbles: true })) })
    const worn = await page.evaluate((id) => /** @type {any} */ (window).cds.wear.get(id), id)
    assert.ok(worn > 0)
    await page.$eval('#menu', (e) => /** @type {HTMLDialogElement} */ (e).close())
    await page.evaluate(async () => { const cds = /** @type {any} */ (window).cds; await cds.stage.prepareWear(); cds.render() })
    await page.screenshot({ path: `shots/joined/${name}-after.png` })
    await page.reload({ waitUntil: 'load' })
    await page.waitForFunction(() => /** @type {any} */ (window).cds?.begun, { timeout: 60000 })
    assert.equal(await page.evaluate((id) => /** @type {any} */ (window).cds.wear.get(id), id), worn)
    console.log(`${name}: on, off, level, recorded use and restart passed`)
  } finally { await close() }
}
