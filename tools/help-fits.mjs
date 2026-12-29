// The list of keys (the ? key) fits its window, in English and in Spanish, at the sizes of the screens it is seen on:
// nothing of it goes out to the side, no line of the two columns reaches past its own, and a long one wraps in two.
//
//   node tools/help-fits.mjs
import assert from 'node:assert/strict'
import { openPage } from './browser.mjs'
import { pretendCollection } from './pretend.mjs'
import { plugPad, pulsePad, unplugPad } from './pad.mjs'

const { page, close } = await openPage({ width: 1366, height: 480, gpu: false, collection: /** @type {any} */ (pretendCollection(12)), query: 'auto', open: true })
try {
  await page.waitForFunction(() => /** @type {any} */ (window).cds.shown(), { timeout: 60000 })
  await page.evaluate(() => /** @type {any} */ (window).cds.freeze(false))
  await page.keyboard.type('?')
  await page.waitForFunction(() => /** @type {HTMLDialogElement} */ (document.getElementById('help')).open)
  await new Promise((resolve) => setTimeout(resolve, 400))
  const initial = await page.$eval('#help', (e) => ({ top: e.getBoundingClientRect().top, scroll: e.scrollTop }))
  assert.ok(initial.top >= 0 && initial.scroll === 0, `the top of the list is cut: ${JSON.stringify(initial)}`)
  // Lower than the list is long: at 768 all of it is seen at once.
  await page.keyboard.press('PageDown')
  await page.waitForFunction(() => /** @type {HTMLElement} */ (document.getElementById('help')).scrollTop > 0, { timeout: 3000 }).catch(() => assert.fail('the keyboard cannot read below the window'))
  await page.$eval('#help', (e) => { e.scrollTop = 0 })
  await plugPad(page, 'Vendor: 054c')
  await pulsePad(page, 'button', 13)
  assert.ok(await page.$eval('#help', (e) => e.scrollTop) > 0, 'the controller can read below the window')
  await unplugPad(page)
  const was = /** @type {import('puppeteer-core').Viewport} */ (page.viewport())
  // At the smallest desktop window, the wheel reaches both ends in either language.
  await page.setViewport({ ...was, width: 480, height: 360 })
  for (const language of ['en', 'es']) {
    await page.evaluate((lang) => {
      /** @type {any} */ (window).cds.speak(lang)
      const help = /** @type {HTMLElement} */ (document.getElementById('help'))
      help.focus({ preventScroll: true })
      help.scrollTop = 0
    }, language)
    const box = await page.$eval('#help', (e) => {
      const r = e.getBoundingClientRect()
      return { x: (r.left + r.right) / 2, y: (r.top + r.bottom) / 2, top: r.top, bottom: r.bottom }
    })
    assert.ok(box.top >= 0 && box.bottom <= 360, `${language}: the panel is outside the smallest window`)
    await page.mouse.move(box.x, box.y)
    await page.mouse.wheel({ deltaY: 1000 })
    await page.waitForFunction(() => /** @type {HTMLElement} */ (document.getElementById('help')).scrollTop > 0, { timeout: 3000 })
    const reachesEnd = await page.$eval('#help', (e) => {
      e.scrollTop = e.scrollHeight
      return Math.abs(e.scrollHeight - e.clientHeight - e.scrollTop) < 2
    })
    assert.ok(reachesEnd, `${language}: the bottom of the list cannot be reached`)
  }
  const out = []
  for (const [width, height] of [[1366, 768], [1920, 1080], [2560, 1440], [1100, 700]]) {
    await page.setViewport({ ...was, width, height })
    for (const language of ['en', 'es']) {
      const worst = await page.evaluate((language) => {
        /** @type {any} */ (window).cds.speak(language)
        const help = /** @type {HTMLElement} */ (document.getElementById('help'))
        const room = help.getBoundingClientRect()
        const right = Math.min(room.right, innerWidth)
        // What is more to the right than the window, or the page, and what makes the window wider than what it holds.
        const past = [...help.querySelectorAll('#keys dt, #keys dd, #keys kbd')].map((e) => e.getBoundingClientRect().right - right).filter((over) => over > 0.5)
        // A long line goes on to a second one, and no more than that.
        const long = [...help.querySelectorAll('#keys dd')].filter((e) => /** @type {HTMLElement} */ (e).offsetHeight > parseFloat(getComputedStyle(e).fontSize) * 3).map((e) => e.textContent)
        return { past: Math.max(0, ...past), scroll: help.scrollWidth - help.clientWidth, long }
      }, language)
      if (worst.past > 0 || worst.scroll > 1 || worst.long.length) out.push(`${width}x${height} ${language}: ${JSON.stringify(worst)}`)
    }
  }
  assert.deepEqual(out, [], 'something of the list of keys goes out of its window')
  // In a low window it scrolls: the mark of the keys on a language is seen whole.
  await page.setViewport({ ...was, width: 1280, height: 720 })
  await page.evaluate(() => /** @type {any} */ (window).cds.speak('en'))
  await page.evaluate(() => /** @type {HTMLElement} */ (document.getElementById('help')).scrollTo(0, 0))
  await page.keyboard.press('Tab')
  for (const n of [0, 1]) {
    const cut = await page.evaluate((n) => {
      const help = /** @type {HTMLElement} */ (document.getElementById('help'))
      const e = /** @type {HTMLElement} */ (document.querySelectorAll('#languages button')[n])
      help.focus({ preventScroll: true })
      help.scrollTo(0, 0)
      e.focus()
      const { outlineOffset, outlineWidth } = getComputedStyle(e)
      return e.getBoundingClientRect().bottom + parseFloat(outlineOffset) + parseFloat(outlineWidth) - help.getBoundingClientRect().bottom
    }, n)
    assert.ok(cut <= 0, `the mark on a language is cut by ${cut} px`)
  }
  console.log('ok  the mark of the keys on a language is seen whole in a low window')
  console.log('ok  the list of keys fits its window in English and in Spanish, in four sizes')
} finally {
  await close()
}
