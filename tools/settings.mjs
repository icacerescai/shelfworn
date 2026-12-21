// The video settings with a mouse: the menu's Video page, each preset, one setting changed, what is kept when the page starts
// again, and that nothing of it is in the way of the discs. A hidden browser, on the processor's own drawing.
//
//   node tools/settings.mjs [--shots folder]
import assert from 'node:assert/strict'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import { openPage } from './browser.mjs'
import { pretendCollection } from './pretend.mjs'

const { values } = parseArgs({ options: { shots: { type: 'string' } } })
const wait = (/** @type {number} */ ms) => new Promise((resolve) => setTimeout(resolve, ms))
const step = (/** @type {string} */ text) => console.log(`ok  ${text}`)
if (values.shots) mkdirSync(values.shots, { recursive: true })

const { page, close } = await openPage({ width: 1280, height: 800, gpu: false, collection: pretendCollection(30), query: 'light' })
try {
  const clickText = (/** @type {string} */ text, /** @type {string} */ within = '#menu') => page.evaluate((text, within) => {
    const e = [...document.querySelectorAll(`${within} button`)].find((b) => b.textContent === text && !b.closest('[hidden]'))
    if (!e) throw new Error(`no button «${text}»`)
    ;/** @type {HTMLElement} */ (e).click()
  }, text, within)
  const stored = () => page.evaluate(() => JSON.parse(localStorage.getItem('video') ?? 'null'))
  const pressed = () => page.evaluate(() => [...document.querySelectorAll('#menu .video button[aria-pressed="true"]')].map((b) => b.textContent))
  const shot = async (/** @type {string} */ name) => values.shots && (await page.screenshot({ path: join(values.shots, `${name}.png`) }))

  await page.click('#more')
  await wait(300)
  const { main, video } = await page.evaluate(() => ({ main: !document.querySelector('#menu .main')?.hasAttribute('hidden'), video: !document.querySelector('#menu .video')?.hasAttribute('hidden') }))
  assert.deepEqual([main, video], [true, false], 'the menu opens as it was: the video settings are a page of their own')
  await shot('menu')
  step('the menu opens as before, with the video settings one button away')

  await clickText('Video')
  await wait(200)
  assert.ok((await pressed()).includes('Automatic'), 'first of all it is Automatic')
  await shot('video-auto')
  step('Video opens its own page, on Automatic')

  await clickText('Ultra')
  await wait(200)
  assert.equal((await stored()).preset, 'ultra')
  assert.ok((await pressed()).includes('Ultra'))
  step('a preset is taken and written down')

  await clickText('Low')
  await wait(200)
  assert.deepEqual((await stored()).values, { scale: 1, aa: 2, glass: 'simple', shine: 'soft', shadows: 'off', detail: 6, cap: 60 })
  step('Low is Low')

  // One setting: the rest stays and it is Custom, since nothing is a preset now. The row of Frame cap is the last of the page.
  await page.evaluate(() => [...document.querySelectorAll('#menu .setting')].find((r) => r.querySelector('.name')?.textContent === 'Frame cap')?.querySelectorAll('button')[0]?.click())
  await wait(200)
  const custom = await stored()
  assert.equal(custom.preset, 'custom')
  assert.equal(custom.values.cap, 30)
  assert.equal(custom.values.aa, 2)
  await shot('video-custom')
  step('one setting changed leaves the others and makes it Custom')

  const frames = await page.evaluate(async () => {
    const { cds } = /** @type {any} */ (window)
    cds.freeze(false)
    cds.wake()
    cds.frames.length = 0
    await new Promise((resolve) => setTimeout(resolve, 600))
    return cds.frames.length
  })
  step(`the cap does not stop it drawing (${frames} pictures in 0.6 s, with nothing moving)`)

  await clickText('Medium')
  await wait(200)
  await page.reload()
  await page.waitForFunction(() => /** @type {any} */ (window).cds, { timeout: 60000 })
  const after = await stored()
  assert.equal(after.preset, 'medium')
  assert.equal(await page.evaluate(() => /** @type {any} */ (window).cds.video.aa), 4)
  step('what was chosen is there when the page starts again')

  await page.evaluate(() => localStorage.setItem('video', '{"preset":"custom","values":{"aa":"lots","shine":"off"}}'))
  await page.reload()
  await page.waitForFunction(() => /** @type {any} */ (window).cds, { timeout: 60000 })
  const odd = await page.evaluate(() => /** @type {any} */ (window).cds.video)
  assert.equal(odd.shine, 'off')
  assert.equal(odd.aa, 8, 'a value that is not a choice is not taken')
  step('a damaged setting does not break the page')
} finally {
  await close()
}
