// What a person does with the keyboard, or with a pad, where the mouse is not enough: open the menu with the lid
// open, pick a lyric line, go from one group to the next, and move a picture that is close.
import assert from 'node:assert/strict'
import { openPage } from './browser.mjs'
import { pretendCollection } from './pretend.mjs'

const wait = (/** @type {number} */ ms) => new Promise((resolve) => setTimeout(resolve, ms))
const LINES = Array.from({ length: 12 }, (_, i) => `A line made up for this, number ${i}`)
const collection = /** @type {any} */ ({ ...pretendCollection(40, { doubleEvery: 6 }), lyrics: async () => ({ lines: LINES, times: LINES.map((_, i) => 2 + i * 3) }) })
const { page, close } = await openPage({ width: 1366, height: 768, gpu: false, collection, query: 'auto', open: true })
const cds = (/** @type {(c: any) => any} */ read) => page.evaluate((src) => new Function('c', `return (${src})(c)`)(/** @type {any} */ (window).cds), read.toString())
try {
  await page.waitForFunction(() => /** @type {any} */ (window).cds.shown(), { timeout: 60000 })
  await page.evaluate(() => {
    const w = /** @type {any} */ (window)
    w.cds.freeze(false)
    w.seeks = []
    w.cds.player.seek = async (/** @type {number} */ at) => void w.seeks.push(at)
    w.cds.player.position = () => ({ at: 4, of: 200 })
    w.fakePad = { id: 'Wireless Controller (Vendor: 054c)', connected: true, index: 0, mapping: 'standard', buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })), axes: [0, 0, 0, 0] }
    Object.defineProperty(navigator, 'getGamepads', { value: () => [w.fakePad] })
    const e = new Event('gamepadconnected'); Object.defineProperty(e, 'gamepad', { value: w.fakePad }); window.dispatchEvent(e)
  })
  const press = async (/** @type {number} */ n) => {
    await page.evaluate((i) => { /** @type {any} */ (window).fakePad.buttons[i].pressed = true }, n); await wait(120)
    await page.evaluate((i) => { /** @type {any} */ (window).fakePad.buttons[i].pressed = false }, n); await wait(120)
  }
  const stick = async (/** @type {number} */ axis, /** @type {number} */ value, /** @type {number} */ ms) => {
    await page.evaluate((i, v) => { /** @type {any} */ (window).fakePad.axes[i] = v }, axis, value); await wait(ms)
    await page.evaluate((i) => { /** @type {any} */ (window).fakePad.axes[i] = 0 }, axis); await wait(120)
  }
  const line = () => page.evaluate(() => { const a = document.activeElement; return a?.classList.contains('seek-line') ? [...(a.parentElement?.children ?? [])].indexOf(a) : -1 })
  const level = () => cds((c) => c.sound.level)

  // A song that has timed words, with its case open.
  await page.evaluate(async () => {
    const { cds } = /** @type {any} */ (window)
    Object.assign(cds.now, { playing: true, albumId: cds.albums[3].id, trackId: 'timed' })
    await cds.choose(3)
  })
  await page.waitForFunction(() => /** @type {any} */ (window).cds.state.chosen?.list, { timeout: 30000 })
  await page.keyboard.press('Enter')
  await page.waitForFunction(() => /** @type {any} */ (window).cds.state.chosen?.opening, { timeout: 10000 })
  await page.evaluate(async () => { await /** @type {any} */ (window).cds.lyrics.follow('timed'); /** @type {any} */ (window).cds.wake() })

  // 1. With the lid open, a key opens the menu.
  await page.keyboard.press('o')
  assert.equal(await page.$eval('#menu', (e) => /** @type {HTMLDialogElement} */ (e).open), true, 'O opens the menu with the lid open')
  assert.equal(await page.evaluate(() => document.activeElement?.classList.contains('section-tab')), true, 'and the keyboard is on its sections')
  await page.keyboard.press('Escape')
  assert.equal(await page.$eval('#menu', (e) => /** @type {HTMLDialogElement} */ (e).open), false)
  assert.equal(await cds((c) => Boolean(c.state.chosen?.opening)), true, 'Escape of the menu leaves the lid as it was')

  // 2. The lyric lines are reached from the keyboard.
  await page.keyboard.press('l')
  await page.waitForFunction(() => document.querySelector('#lyrics')?.classList.contains('on') && document.querySelector('#lyrics .seek-line'), { timeout: 10000 })
  await wait(400)
  const volume = await level()
  await page.keyboard.press('g')
  const first = await line()
  assert.ok(first >= 0, 'G puts the keyboard on a lyric line')
  await page.keyboard.press('ArrowDown')
  assert.equal(await line(), first + 1, 'the arrows move among the lines')
  assert.equal(await level(), volume, 'and leave the volume alone')
  await page.keyboard.press('Enter')
  assert.deepEqual(await page.evaluate(() => /** @type {any} */ (window).seeks), [2 + (first + 1) * 3], 'Enter goes to that line')
  await page.keyboard.press('Escape')
  assert.equal(await line(), -1, 'Escape lets the line go')
  assert.equal(await cds((c) => Boolean(c.state.chosen)), true, 'and does not put the case away')

  // 5. The pad: View picks a line, and until it is let go the D-pad is for the lines.
  await press(8)
  const padFirst = await line()
  assert.ok(padFirst >= 0, 'View puts the pad on a lyric line')
  await press(13)
  assert.equal(await line(), padFirst + 1)
  assert.equal(await level(), volume)
  await press(0)
  assert.equal((await page.evaluate(() => /** @type {any} */ (window).seeks)).at(-1), 2 + (padFirst + 1) * 3, 'Cross goes to that line')
  await press(1)
  assert.equal(await line(), -1, 'Circle lets the line go')
  assert.equal(await cds((c) => Boolean(c.state.chosen)), true, 'and keeps the case')
  await press(12)
  assert.ok((await level()) > volume - 1e-9, 'with no line, up is volume again, or the track')

  // 3. Close up and moving the picture, with the pad.
  await page.keyboard.press('Escape'); await page.keyboard.press('Escape')
  await page.waitForFunction(() => !/** @type {any} */ (window).cds.state.chosen, { timeout: 15000 })
  await press(11); await press(11)
  assert.ok(await cds((c) => c.zoom.toZ) > 1, 'R3 comes closer')
  const [x, y] = await cds((c) => [c.zoom.toX, c.zoom.toY])
  await stick(2, 0.9, 400)
  await stick(3, 0.9, 400)
  assert.notDeepEqual(await cds((c) => [c.zoom.toX, c.zoom.toY]), [x, y], 'the right stick moves a picture that is close')
  await press(10); await press(10)
  assert.equal(await cds((c) => c.zoom.toZ), 1, 'L3 goes back')

  // 3. Another group via keyboard and Letters, years toggle from the menu.
  const goal = await cds((c) => c.state.goal)
  await page.keyboard.press('PageDown')
  await wait(400)
  assert.notEqual(await cds((c) => c.state.goal), goal, 'PageDown goes to the next group')
  await page.click('#more')
  await page.$eval('#menu .section-tab', (e) => /** @type {HTMLElement} */ (e).click())
  const guidesBefore = await cds((c) => c.guides.on)
  await page.$eval('#menu [data-act="guides"]', (e) => /** @type {HTMLElement} */ (e).click())
  assert.notEqual(await cds((c) => c.guides.on), guidesBefore, 'Letters, years toggles from the menu')
  await page.keyboard.press('Escape')
  assert.equal(await page.$eval('#menu .ends', (s) => [...s.querySelectorAll('button')].filter((b) => !b.hidden && /Quit/.test(b.textContent ?? '')).length), 0, 'a page in a browser has nothing to quit')
  console.log('keyboard and pad: menu key, lyric lines, close-up movement and groups passed')
} finally { await close() }
