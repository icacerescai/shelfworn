// Edge in full screen with F11: what hangs from the top is at the top, and goes under Edge's bar only while that is out, which
// is as long as the mouse is up there. A hidden browser, whose window fills the screen by itself.
//
//   node tools/full-screen.mjs [--shots folder]
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import { openPage } from './browser.mjs'
import { pretendCollection } from './pretend.mjs'

const { values } = parseArgs({ options: { shots: { type: 'string' } } })
const wait = (/** @type {number} */ ms) => new Promise((resolve) => setTimeout(resolve, ms))
const { page, close } = await openPage({ width: 1280, height: 720, gpu: false, collection: /** @type {any} */ (pretendCollection(30)), query: 'light' })
const picture = async (/** @type {string} */ name) => void (values.shots && (await page.screenshot({ path: join(values.shots, `${name}.png`) })))
try {
  await page.evaluate(() => /** @type {any} */ (window).cds.freeze(false))
  await page.waitForFunction(() => /** @type {any} */ (window).cds.shown(), { timeout: 60000 })
  // As Edge is with F11: the window fills the screen and the page did not ask.
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'userAgent', { value: `${navigator.userAgent} Edg/159.0.0.0` })
  })
  const top = (/** @type {string} */ at) => page.$eval(at, (e) => e.getBoundingClientRect().top)
  const usual = await top('#more')
  const devtools = await page.createCDPSession()
  const { windowId } = await devtools.send('Browser.getWindowForTarget')
  // The window itself, as F11 does: Chrome takes no notice when told to pretend this.
  const fills = async (/** @type {'fullscreen' | 'normal'} */ windowState) => {
    await devtools.send('Browser.setWindowBounds', { windowId, bounds: { windowState } })
    await wait(500)
  }
  await fills('fullscreen')
  assert.ok(await page.evaluate(() => matchMedia('(display-mode: fullscreen)').matches), 'the window fills the screen')
  await page.evaluate(() => /** @type {any} */ (window).cds.hud.come(60000))
  // Each thing that hangs from the top, open or not: the tutorial is put there, as on a first day.
  const HANG = ['#more', '#help-button', '#surprise', '#menu', '#tutorial']
  const tops = () => page.evaluate((all) => all.map((at) => {
    const e = document.querySelector(at) ?? document.body.appendChild(Object.assign(document.createElement('div'), { id: at.slice(1), className: 'put' }))
    return parseFloat(getComputedStyle(e).getPropertyValue('top'))
  }), HANG)
  await page.mouse.move(600, 500)
  for (const [i, y] of (await tops()).entries()) assert.ok(y < 40, `${HANG[i]} keeps a place for a bar that is not there: ${y}`)
  await picture('5-full-screen')
  await page.mouse.move(600, 0)
  for (const [i, y] of (await tops()).entries()) assert.ok(y > 80, `${HANG[i]} is not under Edge's bar: ${y}`)
  await page.evaluate(() => document.querySelectorAll('.put').forEach((e) => e.remove()))
  const under = await page.$eval('#more', (e) => { const r = e.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 } })
  await page.mouse.click(under.x, under.y)
  await page.waitForFunction(() => document.querySelector('#menu[open]'), { timeout: 8000 })
  await wait(400)
  await picture('5-under-the-bar')
  assert.ok(await top('#menu') > 80, "the menu is under Edge's bar")
  assert.ok(await page.$eval('#menu', (e) => e.getBoundingClientRect().bottom <= innerHeight), 'and the whole of it is on the screen')
  await page.mouse.move(600, 600)
  assert.ok(await top('#menu') > 80, 'the menu does not move under the hand')
  await page.evaluate(() => document.querySelectorAll('dialog').forEach((d) => d.close()))
  await page.mouse.move(600, 610)
  assert.ok(await top('#more') < 40, 'with the mouse away the bubble goes back to the top')
  await fills('normal')
  assert.equal(await top('#more'), usual)
  console.log('ok  ' + "in full screen with F11 what hangs from the top is at the top, and under Edge's bar only while that is out")
} finally {
  await close()
}
process.exit()
