// The list of keys (the ? key) is a page of Settings, and that of a controller is a list like it: both fit there, in English and in
// Spanish, at the sizes of the screens they are seen on, and all of them can be read with the keyboard, the wheel and the controller.
//
//   node tools/help-fits.mjs
import assert from 'node:assert/strict'
import { openPage } from './browser.mjs'
import { pretendCollection } from './pretend.mjs'
import { plugPad, pulsePad, unplugPad } from './pad.mjs'

const wait = (/** @type {number} */ ms) => new Promise((resolve) => setTimeout(resolve, ms))
const { page, close } = await openPage({ width: 1366, height: 768, gpu: false, collection: /** @type {any} */ (pretendCollection(12)), query: 'auto', open: true })
const at = () => page.evaluate(() => /** @type {any} */ (window).cds.settings.at())
const scrolled = (/** @type {number | undefined} */ to = undefined) => page.$eval('#settings .set-pages', (e, to) => { if (to !== undefined) e.scrollTop = to; return e.scrollTop }, to)
const down = (/** @type {string} */ who) => page.waitForFunction(() => /** @type {HTMLElement} */ (document.querySelector('#settings .set-pages')).scrollTop > 0, { timeout: 3000 }).catch(() => assert.fail(`${who} cannot read what is below`))
const lists = () => page.$$eval('#settings [data-place=controls] .set-own', (all) => all.filter((e) => e.getClientRects().length).map((e) => [e.getAttribute('data-set'), e.querySelectorAll('dt').length]))
try {
  await page.waitForFunction(() => /** @type {any} */ (window).cds.shown(), { timeout: 60000 })
  await page.evaluate(() => /** @type {any} */ (window).cds.freeze(false))
  await page.keyboard.type('?')
  assert.equal(await at(), 'controls', 'the ? key opens Controls')
  assert.deepEqual(await page.$$eval('dialog[open]', (all) => all.map((e) => e.id)), ['settings'], 'and no panel of its own')
  await wait(400)
  assert.equal(await scrolled(), 0, 'it opens at the top')
  assert.deepEqual((await lists()).map(([id]) => id), ['keys'], 'without a controller, only the keys')
  await page.keyboard.press('ArrowRight')
  for (let i = 0; i < 4; i++) await page.keyboard.press('ArrowDown')
  await down('the keyboard')
  await page.keyboard.type('?')
  assert.equal(await at(), null, 'the same key closes it')
  console.log('ok  the ? key opens Controls in Settings, and closes it')

  await plugPad(page, 'Vendor: 054c')
  await page.keyboard.type('?')
  await page.waitForFunction(() => document.querySelector('#settings .set-own.pad dt')?.getClientRects().length, { timeout: 5000 })
  assert.deepEqual(await lists(), [['pad', 9], ['keys', 28]], 'the controller has a list, over that of the keys')
  assert.deepEqual(await page.$$eval('#settings .set-own.pad dt', (all) => all.slice(0, 3).map((e) => e.textContent)), ['✕', '○', '□'], 'with the names of its own buttons')
  await scrolled(0)
  await pulsePad(page, 'button', 15)
  for (let i = 0; i < 4; i++) await pulsePad(page, 'button', 13)
  await down('the controller')
  console.log('ok  a controller has a list like that of the keys, and reads it all')

  const was = /** @type {import('puppeteer-core').Viewport} */ (page.viewport())
  const out = []
  for (const [width, height] of [[1366, 768], [2560, 1440], [1100, 700], [480, 360]]) {
    await page.setViewport({ ...was, width, height })
    for (const language of ['en', 'es']) {
      await page.evaluate((language) => /** @type {any} */ (window).cds.speak(language), language)
      const worst = await page.evaluate(() => {
        const pages = /** @type {HTMLElement} */ (document.querySelector('#settings .set-pages'))
        const right = Math.min(pages.getBoundingClientRect().right, innerWidth)
        const all = [...pages.querySelectorAll('.set-own.pad, .set-own.keys')].flatMap((list) => [...list.querySelectorAll('dt, dd, small, kbd')]).filter((e) => e.getClientRects().length)
        const past = all.map((e) => e.getBoundingClientRect().right - right).filter((over) => over > 0.5)
        // The buttons of a line do not run into what they do.
        const over = all.filter((e) => e.matches('dt') && [...e.children].some((k) => k.getBoundingClientRect().right > /** @type {Element} */ (e.nextElementSibling).getBoundingClientRect().left)).map((e) => e.textContent)
        // Of the words, and not of their place, which is as tall as the buttons beside it; what it does, and when, each on its own.
        const tall = (/** @type {Element} */ e) => { const words = document.createRange(); words.selectNodeContents(e); const when = e.querySelector('small'); if (when) words.setEndBefore(when); return words.getBoundingClientRect().height }
        const long = all.filter((e) => e.matches('dd, small') && tall(e) > parseFloat(getComputedStyle(e).fontSize) * 3).map((e) => e.textContent)
        pages.scrollTop = pages.scrollHeight
        const end = Math.abs(pages.scrollHeight - pages.clientHeight - pages.scrollTop) < 2
        return { past: Math.max(0, ...past), scroll: pages.scrollWidth - pages.clientWidth, over, long, end }
      })
      if (worst.past > 0 || worst.scroll > 1 || worst.over.length || worst.long.length || !worst.end) out.push(`${width}x${height} ${language}: ${JSON.stringify(worst)}`)
    }
  }
  assert.deepEqual(out, [], 'something of the lists goes out of its place')
  await scrolled(0)
  const box = await page.$eval('#settings .set-pages', (e) => { const r = e.getBoundingClientRect(); return { x: (r.left + r.right) / 2, y: (r.top + r.bottom) / 2 } })
  await page.mouse.move(box.x, box.y)
  await page.mouse.wheel({ deltaY: 1000 })
  await down('the wheel')
  await unplugPad(page)
  await page.waitForFunction(() => !document.querySelector('#settings .set-own.pad')?.getClientRects().length, { timeout: 5000 })
  console.log('ok  the two lists fit in English and in Spanish, in four sizes, and that of the controller goes with it')
} finally {
  await close()
}
