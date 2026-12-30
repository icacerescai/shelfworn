// The menu's sliders under a finger, on the page of the Android app: one that goes up or down scrolls the menu and leaves
// them as they are, wherever it starts; one that goes sideways moves them, and a tap takes them there. The mouse and the
// keys move them as ever.
//
//   node tools/sliders.mjs [--page folder]
import assert from 'node:assert/strict'
import { parseArgs } from 'node:util'
import { openPhone } from './made-phone.mjs'
import { SEE } from './folders.mjs'

const { values } = parseArgs({ options: { page: { type: 'string' } } })
const wait = (/** @type {number} */ ms) => new Promise((resolve) => setTimeout(resolve, ms))
const { page, port, wrong, close } = await openPhone({ discs: 6, given: values.page })
/** @type {string[]} */
const bad = []
try {
  await page.setViewport({ width: 393, height: 560, deviceScaleFactor: 1, isMobile: true, hasTouch: true }) // little room: every section scrolls
  await page.goto(`http://127.0.0.1:${port}/`)
  await page.waitForSelector('#music[open]')
  await page.tap('#choose')
  await page.waitForSelector(SEE, { timeout: 90000 })
  await page.tap('#done')
  await page.waitForFunction(() => /** @type {any} */ (window).cds?.shown(), { timeout: 20000 })
  await page.evaluate(() => {
    const { cds } = /** @type {any} */ (window)
    cds.freeze(true) // the shelf is not looked at here, and the processor draws it
  })
  const cdp = await page.createCDPSession()
  /** A finger that goes through these places, one every 16 ms. @param {[number, number][]} way */
  const finger = async (way) => {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: way[0][0], y: way[0][1] }] })
    for (const [x, y] of way.slice(1)) {
      await wait(16)
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y }] })
    }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    await wait(350)
  }
  // Something sounds, so that its place can be chosen too.
  await page.evaluate(async () => {
    const { cds } = /** @type {any} */ (window)
    const id = cds.albums[0].id
    await cds.player.play(id)
  })
  await page.evaluate(() => document.getElementById('more')?.click())
  await page.waitForSelector('#menu[open]')
  await wait(400)
  let looked = 0
  for (const section of [null, 'appearance', 'sound', 'reading']) {
    if (section) await page.evaluate((to) => {
      const { menu, settings } = /** @type {any} */ (window).cds
      menu.close()
      settings.close()
      settings.open(to)
    }, section)
    await wait(400)
    const [all, scrolls] = section ? [`#settings [data-place=${section}] input[type=range]`, '#settings .set-pages'] : ['#menu input[type=range]', '#menu .menu-pages']
    const count = await page.$$eval(all, (e) => e.length)
    for (let k = 0; k < count; k++) {
      /** Where it is, from the middle of the menu, and what it says. */
      const look = () => page.evaluate((k, all, scrolls) => {
        const e = /** @type {HTMLInputElement} */ (document.querySelectorAll(all)[k])
        const { left, top, width, height } = e.getBoundingClientRect()
        return { name: e.getAttribute('aria-label') ?? document.getElementById(e.getAttribute('aria-labelledby') ?? '')?.textContent ?? '', shown: width > 0, off: e.disabled, step: Number(e.step) || 0, value: Number(e.value), x: left, y: top + height / 2, width, scroll: /** @type {HTMLElement} */ (document.querySelector(scrolls)).scrollTop, told: /** @type {any} */ (window).told ?? 0 }
      }, k, all, scrolls)
      /** Puts it at 0.3, with room to scroll both ways where there is. */
      const ready = async () => {
        await page.evaluate((k, all) => {
          const e = /** @type {HTMLInputElement} */ (document.querySelectorAll(all)[k])
          const w = /** @type {any} */ (window)
          e.value = '0.3'
          e.dispatchEvent(new Event('input', { bubbles: true }))
          e.dispatchEvent(new Event('change', { bubbles: true }))
          e.blur()
          w.told = 0
          e.oninput = e.onchange = () => w.told++
          e.scrollIntoView({ block: 'center' })
        }, k, all)
        await wait(120)
        return look()
      }
      const first = await look()
      if (!first.shown || first.off) continue
      looked++
      /** How far from the finger it may rest: one with few stops, like the wear, goes to the nearest. @param {number} step */
      const near = (step) => 0.06 + (step > 0.1 ? step / 2 : 0)
      const at = (/** @type {{ x: number, width: number }} */ s, /** @type {number} */ part) => s.x + s.width * part
      /** @type {[string, (x: number, y: number) => [number, number][]][]} */
      const ways = [
        ['straight up', (x, y) => Array.from({ length: 14 }, (_, i) => [x, y - i * 9])],
        ['straight down', (x, y) => Array.from({ length: 14 }, (_, i) => [x, y + i * 9])],
        ['up, after a small step aside', (x, y) => Array.from({ length: 14 }, (_, i) => [x + Math.min(i, 1) * 4, y - Math.max(0, i - 1) * 9])],
        ['up and a little aside', (x, y) => Array.from({ length: 14 }, (_, i) => [x - i * 4, y - i * 9])],
        ['up slowly', (x, y) => Array.from({ length: 24 }, (_, i) => [x + (i % 3), y - i * 3])]
      ]
      for (const [name, way] of ways) {
        const was = await ready()
        await finger(way(at(was, 0.8), was.y))
        const is = await look()
        if (Math.abs(is.value - was.value) > 0.02 || is.told) bad.push(`${was.name}: ${name} took it from ${was.value} to ${is.value} (${is.told} changes)`)
        console.log(`${was.name}: ${name}: ${was.value} to ${is.value}, the menu scrolled ${Math.round(is.scroll - was.scroll)}`)
        if (name === 'straight up' && section === 'appearance' && is.scroll <= was.scroll) bad.push(`${was.name}: ${name} did not scroll the menu`)
      }
      for (const [name, way, goal] of /** @type {[string, (s: any) => [number, number][], number][]} */ ([
        ['sideways', (s) => Array.from({ length: 16 }, (_, i) => [at(s, 0.3) + (i * s.width * 0.4) / 15, s.y + (i % 2)]), 0.7],
        ['sideways, and then up', (s) => [...Array.from({ length: 16 }, (_, i) => /** @type {[number, number]} */ ([at(s, 0.3) + (i * s.width * 0.4) / 15, s.y])), ...Array.from({ length: 6 }, (_, i) => /** @type {[number, number]} */ ([at(s, 0.7), s.y - i * 9]))], 0.7],
        ['a tap', (s) => [[at(s, 0.8), s.y]], 0.8]
      ])) {
        const was = await ready()
        await finger(way(was))
        const is = await look()
        console.log(`${was.name}: ${name}: ${was.value} to ${is.value}`)
        if (Math.abs(is.value - goal) > near(is.step)) bad.push(`${was.name}: ${name} left it at ${is.value}, and not near ${goal}`)
      }
      const was = await ready()
      await page.evaluate((k, all) => /** @type {HTMLElement} */ (document.querySelectorAll(all)[k]).focus(), k, all)
      await page.keyboard.press('ArrowRight')
      const byKey = await look()
      if (!(byKey.value > was.value)) bad.push(`${was.name}: the right arrow left it at ${byKey.value}`)
      const again = await ready()
      await page.mouse.move(at(again, 0.3), again.y)
      await page.mouse.down()
      await page.mouse.move(at(again, 0.6), again.y - 30, { steps: 4 })
      await page.mouse.up()
      const byMouse = await look()
      if (Math.abs(byMouse.value - 0.6) > near(byMouse.step)) bad.push(`${was.name}: the mouse left it at ${byMouse.value}`)
    }
  }
  assert.ok(looked >= 3, `only ${looked} sliders were seen`)
  assert.deepEqual(wrong, [], 'the page complained')
  assert.deepEqual(bad, [])
  console.log(`${looked} sliders are right`)
} finally {
  await close()
}
process.exit()
