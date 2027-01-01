// What zooms and what does not, in a hidden browser: on the page of the Android app with two fingers, and on the
// PC's with Ctrl and the wheel and the keys. No view is brought closer or farther: each is framed for its window,
// and a size saved before changes nothing. A case taken out and shut is looked at closer or farther, and open it
// is at its size again.
//
//   node tools/zoom.mjs [--shots]
import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { parseArgs } from 'node:util'
import { FARTHEST } from '../src/zoom.js'
import { openPage } from './browser.mjs'
import { openPhone } from './made-phone.mjs'
import { pretendCollection } from './pretend.mjs'
import { SEE } from './folders.mjs'

const { values } = parseArgs({ options: { shots: { type: 'boolean' } } })
const wait = (/** @type {number} */ ms) => new Promise((resolve) => setTimeout(resolve, ms))
const ok = (/** @type {string} */ text) => console.log(`ok  ${text}`)

/** @param {import('puppeteer-core').Page} page */
const tools = (page) => {
  /** Its clock goes by hand too: at the pace of the processor's pictures each change of size would take ten seconds. */
  const state = () => page.evaluate(() => {
    const { cds } = /** @type {any} */ (window)
    if (!cds) return null
    for (let i = 0; i < 10; i++) cds.step(1 / 30)
    const c = cds.state.chosen
    return {
      z: cds.zoom.z, toZ: cds.zoom.toZ, x: cds.zoom.toX, y: cds.zoom.toY, goal: cds.state.goal, out: Boolean(c), near: cds.state.near, yaw: c?.yaw ?? 0,
      placed: cds.placed().length, drawn: cds.placed().filter((/** @type {{ seen?: boolean }} */ p) => p.seen).length
    }
  })
  /** @param {(s: NonNullable<Awaited<ReturnType<typeof state>>>) => boolean} good @param {string} what */
  async function until(good, what, ms = 60000) {
    for (const end = performance.now() + ms; ; await wait(60)) {
      const s = await state().catch(() => null)
      if (s && good(s)) return s
      if (performance.now() > end) throw new Error(`${what}: still ${JSON.stringify(s)}`)
    }
  }
  const rests = (/** @type {string} */ what) => until((s) => s.z === s.toZ && Number.isInteger(s.goal), what)
  const shot = async (/** @type {string} */ name) => {
    if (!values.shots) return
    await mkdir('shots/zoom', { recursive: true })
    await page.screenshot({ path: `shots/zoom/${name}.png` })
  }
  const shown = () => page.waitForFunction(() => /** @type {any} */ (window).cds?.shown(), { timeout: 180000 })
  /** All at once: one sent from outside waits for a picture, and here they are few. */
  const keys = (/** @type {string[]} */ ...keys) => page.evaluate((keys) => { for (const key of keys) dispatchEvent(new KeyboardEvent('keydown', { key })) }, keys)
  return { state, until, rests, shot, shown, keys }
}

async function telephone() {
  const { page, port, wrong, close } = await openPhone({ discs: 60 })
  const { until, rests, shot, shown, keys } = tools(page)
  const cdp = await page.createCDPSession()
  /** Two fingers, side by side, that go from so far apart to so far. @param {number} x @param {number} from @param {number} to */
  async function pinch(x, from, to) {
    const send = (/** @type {'touchStart' | 'touchMove' | 'touchEnd'} */ type, /** @type {number} */ apart) =>
      cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [-1, 1].map((side, id) => ({ x: x + (side * apart) / 2, y: 420, id })) })
    await send('touchStart', from)
    for (let i = 1; i <= 4; i++) await send('touchMove', from + ((to - from) * i) / 4)
    await wait(600) // Chrome hands a page its moves with its pictures, few here
    await send('touchEnd', 0)
    await wait(300)
    return rests('two fingers')
  }
  const takeOut = async () => {
    const at = await page.evaluate(() => {
      const { cds } = /** @type {any} */ (window)
      const { x, y } = cds.stage.discAt(cds.placed()[cds.slots().indexOf(Math.round(cds.state.goal))])
      return { x: ((x + 1) / 2) * innerWidth, y: ((1 - y) / 2) * innerHeight }
    })
    await page.touchscreen.tap(at.x, at.y)
    await until((s) => s.out && s.near === 1, 'a tap takes a disc out')
  }
  const back = () => page.evaluate(() => /** @type {any} */ (window).cds.stepBack())
  const turn = (/** @type {boolean} */ sideways) =>
    page.setViewport({ width: sideways ? 851 : 393, height: sideways ? 393 : 851, deviceScaleFactor: 1, isMobile: true, hasTouch: true })
  try {
    await page.goto(`http://127.0.0.1:${port}/?sharp=0.3`) // where things are does not need every pixel
    await page.waitForSelector('#music[open]')
    await page.tap('#choose')
    await page.waitForSelector(SEE, { timeout: 90000 })
    await page.tap('#done')
    await shown()
    const normal = await rests('the shelf rests')
    const usual = normal.toZ
    await shot('phone-normal')
    for (const [from, to] of [[130, 105], [300, 40], [40, 300]]) {
      const after = await pinch(196, from, to)
      assert.deepEqual([after.toZ, after.x, after.y, after.out, after.goal], [usual, 0, 0, false, normal.goal], 'two fingers changed the shelf')
    }
    await keys('-', '+', '+')
    assert.equal((await rests('the keys')).toZ, usual, '+ and − changed the shelf')
    await page.evaluate(() => /** @type {any} */ (window).cds.show('crate'))
    await until((s) => s.z === s.toZ && s.z > 0.9, 'the crate, which shows one thing, fills the window')
    assert.ok((await pinch(196, 300, 40)).toZ > 0.9, 'two fingers brought the crate farther')
    // The crate is nearer than its numbers say, and nobody brought it there: Back has nothing of it to undo, and leaves the app.
    assert.equal(await page.evaluate(() => { const { cds } = /** @type {any} */ (window); cds.tutorial.skip(); return cds.stepBack() }), false, 'Back stayed in the app with nothing to step out of')
    await shot('phone-crate')
    await turn(true)
    await until((s) => s.z === s.toZ && s.z > 0.75, 'on its side')
    await turn(false)
    await page.evaluate(() => /** @type {any} */ (window).cds.show('skewed'))
    await until((s) => s.z === usual, 'upright again')
    ok('neither two fingers nor the keys bring a view closer or farther, and each is framed for its window')

    await page.evaluate(() => /** @type {any} */ (window).cds.settings.open('appearance'))
    await page.waitForSelector('#settings[open]')
    assert.equal(await page.$('#settings [data-set=size]'), null, 'Settings still offers a size')
    await page.evaluate(() => /** @type {any} */ (window).cds.settings.close())
    await rests('the menu closed')
    await page.evaluate(() => localStorage.setItem('size', '0.9'))
    await page.reload()
    await shown()
    assert.equal((await rests('after opening again')).toZ, usual, 'a size saved before was used')
    ok('Settings has no size, and one saved before changes nothing')

    await takeOut()
    assert.equal((await rests('the case')).toZ, 1, 'a case taken out is at its size')
    const closer = await pinch(196, 120, 260)
    assert.ok(closer.toZ > 1.3, `two fingers bring the shut case closer: ${closer.toZ}`)
    assert.equal(closer.out, true)
    await pinch(196, 300, 40)
    assert.equal((await until((s) => s.z === s.toZ && s.z < 1, 'and farther')).toZ, FARTHEST)
    await shot('phone-farther')
    await page.evaluate(() => /** @type {any} */ (window).cds.toggleLid())
    await until((s) => s.z === 1, 'open, it is at its size again')
    assert.equal((await pinch(196, 120, 260)).toZ, 1, 'two fingers brought an open case closer')
    await page.evaluate(() => /** @type {any} */ (window).cds.toggleLid())
    await rests('shut again')
    await pinch(196, 260, 190)
    await back()
    await until((s) => !s.out, 'back to the shelf')
    assert.equal((await rests('the shelf again')).toZ, usual)
    await takeOut()
    assert.equal((await rests('the case again')).toZ, 1, 'a size of before was kept')
    ok('a case taken out and shut goes closer and farther with two fingers, open it does not, and no size is kept')

    assert.deepEqual(wrong, [], 'the page complained')
  } catch (error) {
    await shot('failed-phone')
    throw error
  } finally {
    await close()
  }
}

async function computer() {
  const { page, close } = await openPage({ width: 960, height: 540, gpu: false, collection: pretendCollection(60), query: 'light&n=all&sharp=0.3' })
  const { until, rests, shot, shown, keys } = tools(page)
  const wheel = (/** @type {number} */ deltaY, times = 1) => page.evaluate((deltaY, times) => {
    for (let i = 0; i < times; i++) document.getElementById('stage')?.dispatchEvent(new WheelEvent('wheel', { deltaY, ctrlKey: true, bubbles: true, cancelable: true, clientX: innerWidth / 2, clientY: innerHeight / 2 }))
  }, deltaY, times)
  try {
    await page.evaluate(() => /** @type {any} */ (window).cds.freeze(false))
    await shown()
    for (const key of ['1', '2', '3', '4', '5']) {
      await keys(key)
      const framed = (await rests('the view rests')).toZ
      await wheel(100, 6)
      await wheel(-100, 6)
      await keys('-', '-', '+')
      const after = await rests('after all of it')
      assert.deepEqual([after.toZ, after.x, after.y], [framed, 0, 0], `view ${key} was brought closer or farther`)
    }
    ok('on a PC neither Ctrl and the wheel nor + and − bring any view closer or farther')

    await keys('1')
    await rests('the first view')
    await page.keyboard.press('Enter')
    await until((s) => s.out && s.near === 1, 'a disc out')
    await rests('the case')
    await wheel(-100, 4)
    await until((s) => s.z === s.toZ && s.z > 1.3, 'Ctrl and the wheel bring the shut case closer')
    await keys('0')
    await until((s) => s.z === 1, '0 is normal size')
    await keys('-', '-')
    await until((s) => s.z === s.toZ && s.z < 0.8, '− goes farther')
    await shot('pc-farther')
    await page.keyboard.press('Enter')
    await until((s) => s.z === 1, 'open, it is at its size again')
    await wheel(-100, 4)
    assert.equal((await rests('open')).toZ, 1, 'an open case was brought closer')
    await page.keyboard.press('Escape')
    await page.keyboard.press('Escape')
    await until((s) => !s.out, 'back to the shelf')
    ok('a case taken out and shut goes closer and farther, and open it does not')
  } catch (error) {
    await shot('failed-pc')
    throw error
  } finally {
    await close()
  }
}

await telephone()
await computer()
process.exit()
