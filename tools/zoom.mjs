// What zooms and what does not, in a hidden browser: on the page of the Android app with two fingers, and on the
// PC's with Ctrl and the wheel and the keys. No view is brought closer or farther: each is framed for its window,
// and a size saved before changes nothing. With the switch of Settings on, every view is, and has its framing back at
// each way out of it. The slider of the vibration is tried on the same telephone. A case taken out and shut is looked at closer or farther, and open it
// is at its size again.
//
//   node tools/zoom.mjs [--shots]
import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { parseArgs } from 'node:util'
import { FARTHEST } from '../src/zoom.js'
import { openPage } from './browser.mjs'
import { openPhone, wait } from './made-phone.mjs'
import { pretendCollection } from './pretend.mjs'
import { tapFolder } from './folders.mjs'

const { values } = parseArgs({ options: { shots: { type: 'boolean' } } })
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
  const { page, phone, port, wrong, close } = await openPhone({ discs: 60 })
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
    await tapFolder(page)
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

    await back()
    await until((s) => !s.out, 'back to the shelf')
    const press = (/** @type {string} */ id) => page.evaluate((id) => {
      const { cds } = /** @type {any} */ (window)
      cds.settings.open(id === 'vibration' ? 'sound' : 'appearance')
      const row = /** @type {HTMLElement} */ (document.querySelector(`#settings [data-set="${id}"]`))
      if (id !== 'vibration') row.click()
      const is = row.getAttribute('aria-checked') ?? row.querySelector('input')?.value
      return { is, kept: localStorage.getItem(id === 'vibration' ? 'vibration' : 'zoom-views') }
    }, id)
    const closed = () => page.evaluate(() => /** @type {any} */ (window).cds.settings.close())
    const show = (/** @type {string} */ view) => page.evaluate((view) => /** @type {any} */ (window).cds.show(view), view)
    assert.deepEqual(await press('zoomViews'), { is: 'true', kept: 'on' })
    await closed()
    await page.reload()
    await shown()
    await rests('opened again')
    for (const view of ['skewed', 'wave', 'shelf', 'floor', 'crate']) {
      await show(view)
      const framed = await rests(view)
      const near = await pinch(196, 120, 220)
      assert.ok(near.toZ > framed.toZ * 1.2 && !near.out, `${view} came no closer: ${framed.toZ} to ${near.toZ}`)
      await shot(`phone-${view}-closer`)
      assert.equal(await back(), true, 'Back is for the zoom first')
      const again = await rests('Back')
      assert.deepEqual([again.toZ, again.x, again.y], [framed.toZ, framed.x, framed.y], `${view}: Back gives it its framing`)
      const far = await pinch(196, 300, 60)
      assert.ok(view === 'shelf' ? far.toZ === framed.toZ : far.toZ < framed.toZ * 0.95, `${view} went no farther, or the Shelf did: ${framed.toZ} to ${far.toZ}`) // its rows end where the window does
      await shot(`phone-${view}-farther`)
    }
    await show('skewed')
    assert.equal((await until((s) => s.z === usual, 'another view')).toZ, usual, 'a view that is come to has its framing')
    await pinch(196, 120, 260)
    await takeOut()
    await back()
    await until((s) => !s.out, 'put back')
    assert.equal((await rests('put back')).toZ, usual, 'what was taken out and put back leaves the view framed')
    await pinch(196, 120, 220)
    assert.deepEqual(await press('zoomViews'), { is: 'false', kept: 'off' })
    await closed()
    assert.equal((await rests('off again')).toZ, usual, 'turned off, the view is framed at once')
    assert.equal((await pinch(196, 120, 260)).toZ, usual, 'and two fingers do nothing again')
    ok('asked for, every view goes closer and farther with two fingers, and Back, another view or a disc put back frame it again')

    await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'no-preference' }])
    assert.deepEqual(await press('vibration'), { is: '0.5', kept: '0.5' }, 'it starts as it was')
    const feel = async (/** @type {number} */ level) => {
      phone.felt = []
      await wait(120)
      await page.$eval('#settings [data-set="vibration"] input', (e, level) => {
        const input = /** @type {HTMLInputElement} */ (e)
        input.value = String(level)
        input.dispatchEvent(new Event('input', { bubbles: true }))
      }, level)
      await wait(120)
      return phone.felt
    }
    assert.deepEqual(await feel(1), [{ ms: 30, strength: 255 }])
    assert.ok(Number((await feel(0.2))[0]?.strength) < 200, 'softer')
    assert.deepEqual([await feel(0), phone.backVibrates], [[], false], 'off is off, for Back too')
    await closed()
    phone.motor = 'length'
    await page.reload()
    await shown()
    assert.deepEqual(await press('vibration'), { is: '0', kept: '0' }, 'it is remembered')
    assert.deepEqual(await feel(1), [{ ms: 30 }], 'a telephone that cannot be told how strong vibrates a little longer')
    await closed()
    phone.motor = null
    await page.reload()
    await shown()
    await press('vibration')
    assert.equal(await page.$eval('#settings [data-set="vibration"]', (e) => e.getClientRects().length), 0, 'with no motor there is no slider')
    ok('the vibration has its slider, which is felt as it is dragged, is remembered, and is not there where nothing vibrates')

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

    await page.evaluate(() => /** @type {any} */ (window).cds.settings.open('appearance'))
    await page.click('#settings [data-set="zoomViews"]')
    await page.evaluate(() => /** @type {any} */ (window).cds.settings.close())
    for (const key of ['1', '2', '3', '4', '5']) {
      await keys(key)
      const framed = await rests('the view rests')
      await wheel(-100, 4)
      const near = await rests('closer')
      assert.ok(near.toZ > framed.toZ * 1.2, `view ${key} came no closer with the wheel`)
      await keys('ArrowRight')
      const along = await until((s) => s.z === s.toZ && Number.isInteger(s.goal) && s.goal === framed.goal + 1, 'along the shelf, closer')
      assert.equal(along.toZ, near.toZ, 'going along changes no size')
      await keys('0')
      const again = await rests('0')
      assert.deepEqual([again.toZ, again.x, again.y], [framed.toZ, framed.x, framed.y], `view ${key}: 0 frames it again`)
      await keys('-', '-')
      const far = (await rests('farther')).toZ
      assert.ok(key === '3' ? far === framed.toZ : far < framed.toZ * 0.95, `view ${key} went no farther, or the Shelf did`)
      await keys('Escape')
      assert.equal((await rests('Escape')).toZ, framed.toZ, `view ${key}: Escape frames it again`)
      await keys('ArrowLeft')
      await rests('where it was')
    }
    const before = (await rests('before the stick')).toZ
    await page.evaluate(() => {
      const pad = { index: 0, id: 'made up', connected: true, mapping: 'standard', axes: [0, 0, 1, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })) }
      navigator.getGamepads = () => /** @type {any} */ ([pad])
      dispatchEvent(Object.assign(new Event('gamepadconnected'), { gamepad: pad }))
    })
    await until((s) => s.toZ > before * 1.2, 'the right stick brings the view closer')
    ok('asked for, on a PC every view goes closer and farther with Ctrl and the wheel, the keys and the right stick')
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
