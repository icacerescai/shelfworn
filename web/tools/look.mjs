// node web/tools/look.mjs phone|desk enter|views|disc|pages: pictures of one part of the page, in shots/.
import { mkdir } from 'node:fs/promises'
import { visit } from './visit.mjs'

const screen = process.argv[2] === 'desk' ? 'desk' : 'phone'
const part = process.argv[3] ?? 'enter'
await mkdir('shots', { recursive: true })
const v = await visit({ screen, reduced: part !== 'enter', language: process.argv[4] ?? 'en-US' })
const { page, wait } = v
const shot = (/** @type {string} */ name) => page.screenshot({ path: `shots/${screen}-${part}-${name}.jpg`, type: 'jpeg', quality: 82 })
const press = (/** @type {number} */ x, /** @type {number} */ y) => (screen === 'phone' ? page.touchscreen.tap(x, y) : page.mouse.click(x, y))
const { width, height } = /** @type {NonNullable<ReturnType<typeof page.viewport>>} */ (page.viewport())
const go = (/** @type {string} */ id) => page.evaluate((id) => {
  const { cds } = /** @type {any} */ (window)
  cds.choose(cds.rows.placeOf(id))
}, id)
/** @type {Record<string, () => Promise<void>>} */
const PARTS = {
  async enter() {
    for (const [i, ms] of [700, 700, 900, 900, 1400, 1300, 500, 350, 350, 350, 250, 250, 300, 1500].entries()) {
      await wait(ms)
      await shot(`1${String.fromCharCode(97 + i)}`)
    }
  },
  async views() {
    await wait(800)
    for (const view of ['shelf', 'floor', 'skewed', 'wave', 'crate']) {
      await page.evaluate((view) => /** @type {any} */ (window).cds.show(view), view)
      await wait(2000)
      await shot(view)
    }
  },
  async disc() {
    await wait(800)
    await go('open-goldberg')
    await wait(1500)
    await shot('1-close')
    await press(width / 2, height / 2)
    await wait(1500)
    await shot('2-open')
    await press(width * (screen === 'phone' ? 0.5 : 0.665), height * (screen === 'phone' ? 0.4 : 0.42))
    await wait(1800)
    await shot('3-plays')
    console.log(await page.evaluate(() => ({ ...(/** @type {any} */ (window).cds.now), at: /** @type {any} */ (window).cds.player.position() })))
  },
  async pages() {
    await wait(800)
    for (const tab of ['support', 'download', 'collection']) {
      await page.click(`[data-tab=${tab}]`)
      await wait(2400)
      await shot(tab)
      if (tab === 'collection') continue
      for (const [i, read] of [0.5, 1].entries()) {
        await page.evaluate((tab, read) => {
          const words = /** @type {HTMLElement} */ (document.getElementById(`${tab}-words`))
          words.scrollTop = read * (words.scrollHeight - words.clientHeight)
        }, tab, read)
        await wait(600)
        await shot(`${tab}-${i + 2}`)
      }
    }
  }
}
try {
  await page.waitForSelector('#enter.ready', { timeout: 12000 }).catch(() => {
    throw new Error(`Never ready: ${JSON.stringify({ said: v.errors, outside: v.outside })}`)
  })
  await wait(500)
  if (part === 'enter') await shot('0')
  await press(width / 2, height / 2)
  await PARTS[part]()
  console.log(screen, part, 'errors', v.errors, 'outside', v.outside)
} finally {
  await v.close()
}
process.exit()
