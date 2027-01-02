// What a real finger leaves behind it: the button of the lyrics, in the bar of a disc and in the menu, is tapped on and off, and its word is
// read on its pill, though the telephone goes on taking the finger for a pointer over it. It is so that it was lost, twice: in the menu in
// 0.5.3 and in the bar in 0.5.4. In light and dark. Every other control, in every state, is asked by tools/look.mjs on each screen.
//
//   node tools/pills.mjs [--shots folder] [--gpu]
import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import { openPage } from './browser.mjs'
import { readInEveryState } from './pill-states.mjs'
import { pretendCollection } from './pretend.mjs'

const { values } = parseArgs({ options: { shots: { type: 'string' }, gpu: { type: 'boolean' } } })
if (values.shots) await mkdir(values.shots, { recursive: true })
const wait = (/** @type {number} */ ms) => new Promise((resolve) => setTimeout(resolve, ms))
const PHONE = { width: 393, height: 851, deviceScaleFactor: values.shots ? 2 : 1, isMobile: true, hasTouch: true }
const LINES = Array.from({ length: 30 }, (_, i) => `A line made up for this, number ${i}`)

const collection = /** @type {any} */ ({ ...pretendCollection(12), lyrics: async () => ({ lines: LINES, times: LINES.map((_, i) => 2 + i * 3) }) })
const { page, close } = await openPage({ ...PHONE, gpu: values.gpu ? 'integrated' : false, query: values.gpu ? '' : 'light&sharp=0.2', collection })
let asked = 0
try {
  await page.setViewport(PHONE)
  await page.reload()
  await page.waitForFunction('window.cds?.shown()', { timeout: 60000 })
  await page.evaluate(async () => {
    const { cds } = /** @type {any} */ (window)
    cds.tutorial.skip()
    cds.choose(3)
    Object.assign(cds.now, { playing: true, albumId: cds.albums[3].id, trackId: 'song' })
    await cds.lyrics.follow('song')
    cds.wake()
  })
  await page.waitForFunction('window.cds.state.chosen && !window.cds.state.then', { timeout: 20000 })
  await wait(1200)
  /** What has to be there for it to be tapped. @type {Record<string, () => Promise<unknown>>} */
  const PLACES = {
    '#words': async () => {
      await page.evaluate(() => { const { cds } = /** @type {any} */ (window); cds.menu.close(); cds.hud.come(60000) })
      await page.waitForFunction("!document.querySelector('#menu').open && !document.body.matches('.quiet, .coming')", { timeout: 10000 })
      await wait(400)
    },
    // The sheet of a telephone held upright leaves as they are shown, and is brought back.
    '#menu .chip': async () => {
      await page.evaluate(() => /** @type {any} */ (window).cds.menu.open())
      await wait(500)
    }
  }
  for (const theme of ['dark', 'light']) {
    await page.evaluate((theme) => /** @type {any} */ (window).cds.theme.set(theme), theme)
    for (const [pill, there] of Object.entries(PLACES)) for (const twice of [1, 2]) {
      await there()
      const on = () => page.$eval(pill, (e) => e.getAttribute('aria-pressed') === 'true')
      const was = await on()
      await page.tap(pill)
      await page.waitForFunction((pill, was) => (document.querySelector(pill)?.getAttribute('aria-pressed') === 'true') !== was, { timeout: 10000 }, pill, was)
      await there()
      const where = `${theme}, ${pill} turned ${was ? 'off' : 'on'} with a finger`
      if (pill === '#words') assert.equal(await page.$eval(pill, (e) => e.matches(':hover')), true, `${where}: nothing is left of the finger, and this proves nothing`)
      asked += await readInEveryState(page, where)
      if (values.shots && twice === 1) await page.screenshot({ path: join(values.shots, `lyrics-${pill === '#words' ? 'bar' : 'menu'}-${theme}.png`) })
    }
  }
} finally {
  await close()
}
console.log(`ok: with a finger just gone from the lyrics, in the bar and in the menu, ${asked} times what is pressed is read on its ground, in every state`)
process.exit()
