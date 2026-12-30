// The person's own size, below normal and above, in a hidden browser: on the page of the Android app with two fingers,
// and on the PC's with Ctrl and the wheel and the keys. Normal is farther on a telephone held upright. A size
// goes farther, stops, follows the fingers, is remembered and goes back to normal.
//
//   node tools/zoom.mjs [--shots]
import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { parseArgs } from 'node:util'
import { UPRIGHT } from '../src/layouts.js'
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
  return { state, until, rests, shot, shown }
}

async function telephone() {
  const { page, port, wrong, close } = await openPhone({ discs: 60 })
  const { state, until, rests, shot, shown } = tools(page)
  const written = (key = 'size') => page.evaluate((key) => localStorage.getItem(key), key)
  const cdp = await page.createCDPSession()
  /**
   * Two fingers, side by side, that go from so far apart to so far, and stay there longer than a wheel or a key waits to write its size down.
   * @param {number} x @param {number} from @param {number} to @param {'touchEnd' | 'touchCancel'} [ends] how they leave: Android can take them away, and then no finger lifts
   */
  async function pinch(x, from, to, ends = 'touchEnd') {
    const send = (/** @type {'touchStart' | 'touchMove' | 'touchEnd' | 'touchCancel'} */ type, /** @type {number} */ apart) =>
      cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === ends ? [] : [-1, 1].map((side, id) => ({ x: x + (side * apart) / 2, y: 420, id })) })
    await send('touchStart', from)
    for (let i = 1; i <= 4; i++) await send('touchMove', from + ((to - from) * i) / 4)
    await wait(600) // Chrome hands a page its moves with its pictures, few here
    const held = await state()
    const early = await written()
    await send(ends, 0)
    return { held, early, left: await state() }
  }
  /** A tap twice where there is nothing. */
  async function twice() {
    const at = await page.evaluate(() => {
      const { cds } = /** @type {any} */ (window)
      for (let y = 90; y < innerHeight * 0.7; y += 12) for (let x = 40; x < innerWidth - 40; x += 12) if (cds.stage.pick(cds.placed(), x, y) < 0) return { x, y }
      return null
    })
    assert.ok(at, 'there is no empty place to tap')
    // With its own times: here a picture may take longer than two taps may be apart.
    const began = Date.now() / 1000
    const says = (/** @type {'touchStart' | 'touchEnd'} */ type, /** @type {number} */ after) =>
      cdp.send('Input.dispatchTouchEvent', { type, timestamp: began + after, touchPoints: type === 'touchEnd' ? [] : [at] })
    await Promise.all([says('touchStart', 0), says('touchEnd', 0.05), says('touchStart', 0.15), says('touchEnd', 0.2)])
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
  const key = (/** @type {string} */ key) => page.evaluate((key) => void dispatchEvent(new KeyboardEvent('keydown', { key })), key)
  const turn = (/** @type {boolean} */ sideways) =>
    page.setViewport({ width: sideways ? 851 : 393, height: sideways ? 393 : 851, deviceScaleFactor: 1, isMobile: true, hasTouch: true })
  /** Which of the three size buttons of Settings have nothing to do, after one of them is pressed. @param {string} [press] */
  const sizes = (press) => page.evaluate((press) => {
    const button = (/** @type {string} */ name) => /** @type {HTMLButtonElement} */ (document.querySelector(`#settings button[aria-label="${name}"]`))
    if (press) {
      button(press).focus() // as a remote has it
      button(press).click()
    }
    return ['Closer', 'Farther', 'Normal size'].filter((name) => button(name).disabled)
  }, press)
  try {
    await page.goto(`http://127.0.0.1:${port}/?sharp=0.3`) // where things are does not need every pixel
    await page.waitForSelector('#music[open]')
    await page.tap('#choose')
    await page.waitForSelector(SEE, { timeout: 90000 })
    await page.tap('#done')
    await shown()
    const normal = await rests('the shelf rests')
    assert.equal(normal.toZ, UPRIGHT, 'held upright, the collection starts farther')
    await shot('phone-normal')
    ok(`on a telephone held upright the collection starts at ${UPRIGHT}`)

    const first = await pinch(320, 130, 105)
    const farther = first.left
    assert.ok(farther && farther.toZ < 0.75 && farther.toZ > FARTHEST, `two fingers coming together go farther: ${farther?.toZ}`)
    assert.ok(farther.x > 0.02, `it keeps to the middle of the picture, and not of the fingers: ${farther.x}`)
    assert.equal(first.held?.z, first.held?.toZ, 'the picture is behind the fingers')
    assert.deepEqual([farther.z, farther.x, farther.y], [first.held?.z, first.held?.x, first.held?.y], 'it moved as the fingers left')
    assert.equal(farther.goal, normal.goal, 'the shelf moved')
    assert.equal(farther.out, false, 'a disc was taken out')
    assert.ok(!first.early, `a size was written down with the fingers still down: ${first.early}`)
    assert.equal(await written(), String(farther.toZ), 'the size was not written down as the fingers left')
    ok(`two fingers go farther than normal (${farther.toZ.toFixed(2)}), about the middle of them, as they move, and nothing moves as they leave`)

    await pinch(196, 300, 40)
    const farthest = await until((s) => s.z === s.toZ && s.drawn > normal.drawn, `more cases are drawn at the farthest than the ${normal.drawn} of normal size`)
    assert.equal(farthest.toZ, FARTHEST)
    await shot('phone-farthest')
    ok(`it stops at ${FARTHEST}, and draws ${farthest.drawn} cases where there were ${normal.drawn}`)

    await twice()
    await until((s) => s.z === UPRIGHT, 'a tap twice on nothing is normal size')
    ok('a tap twice where there is nothing goes back to normal size')

    await pinch(196, 220, 180, 'touchCancel')
    const snatched = await rests('taken away')
    assert.ok(snatched.toZ < UPRIGHT, `${snatched.toZ}`)
    assert.equal(await written(), String(snatched.toZ), 'a touch that Android took away lost the size')
    ok('a size is written down also when Android takes the fingers away')

    await key('0')
    await until((s) => s.z === UPRIGHT, '0 is normal size')
    await turn(true)
    await until((s) => s.z === 1, 'on its side, normal is 1')
    await turn(false)
    await until((s) => s.z === UPRIGHT, 'upright again')
    await key('+')
    await until((s) => s.z === 1, 'one step closer')
    await page.waitForFunction(() => localStorage.getItem('size') === '1')
    await key('0')
    await until((s) => s.z === UPRIGHT, '0 is normal size')
    assert.equal(await written(), '', 'going back to normal did not forget the size')
    ok('a size of 1 that was chosen is kept, and going back to normal forgets it')

    await page.evaluate(() => /** @type {any} */ (window).cds.settings.open('appearance'))
    await page.waitForSelector('#settings[open]')
    assert.deepEqual(await sizes(), ['Normal size'], 'the menu at normal size')
    assert.deepEqual(await sizes('Farther'), [], 'the menu a step farther')
    assert.deepEqual(await sizes('Farther'), ['Farther'], 'the menu at the farthest')
    assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('aria-label')), 'Closer', 'the focus was left on a button with nothing to do')
    assert.deepEqual(await sizes('Normal size'), ['Normal size'], 'the menu back at normal size')
    await until((s) => s.toZ === UPRIGHT, 'normal size from the menu')
    await page.evaluate(() => /** @type {any} */ (window).cds.settings.close())
    await rests('the menu closed')
    ok('the menu offers closer, farther and normal size where each has something to do')

    await pinch(196, 240, 180)
    const mine = (await rests('my size')).toZ
    assert.ok(mine < 0.7, `${mine}`)
    await takeOut()
    const taken = await rests('the case')
    assert.equal(taken.toZ, 1, 'the case has a size of its own, normal until it is changed')
    const { left: case_ } = await pinch(196, 260, 190)
    assert.ok(case_ && case_.toZ < 0.95, `the case goes farther: ${case_?.toZ}`)
    assert.equal(case_.yaw, taken.yaw, 'two fingers turned the case')
    assert.equal(case_.out, true)
    await back()
    await until((s) => !s.out, 'back to the shelf')
    assert.equal((await rests('the shelf again')).toZ, mine, 'the shelf kept the case’s size')
    await page.reload()
    await shown()
    assert.equal((await rests('after opening again')).toZ, mine, 'the size was not remembered')
    await takeOut()
    assert.equal((await rests('the case again')).toZ, case_.toZ, 'the case’s size was not remembered')
    // On its side the words of the song go beside the case, and the two fill the window at normal size.
    await turn(true)
    await page.evaluate(() => void dispatchEvent(new KeyboardEvent('keydown', { key: ' ' })))
    await page.waitForFunction(() => /** @type {any} */ (window).cds.lyrics.now(), { timeout: 90000 })
    await page.evaluate(() => /** @type {any} */ (window).cds.toggleLyrics())
    await until((s) => s.z === 1, 'with the words beside it, the case is at normal size')
    await shot('phone-words-beside')
    await page.evaluate(() => /** @type {any} */ (window).cds.toggleLyrics())
    await until((s) => s.z === case_.toZ, 'without them, at the person’s size again')
    await turn(false)
    await rests('upright')
    await twice()
    await until((s) => s.z === 1, 'the case at normal size')
    await back()
    await until((s) => !s.out, 'back to the shelf')
    await rests('the shelf')
    await twice()
    await until((s) => s.z === UPRIGHT, 'the shelf at normal size')
    assert.deepEqual([await written(), await written('case-size')], ['', ''], 'going back to normal did not forget the sizes')
    ok('the collection and the case taken out each keep their size from one day to the next, until sent back to normal')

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
  const { until, rests, shot, shown } = tools(page)
  const wheel = (/** @type {number} */ deltaY, times = 1) => page.evaluate((deltaY, times) => {
    for (let i = 0; i < times; i++) dispatchEvent(new WheelEvent('wheel', { deltaY, ctrlKey: true, cancelable: true, clientX: innerWidth / 2, clientY: innerHeight / 2 }))
  }, deltaY, times)
  try {
    await page.evaluate(() => /** @type {any} */ (window).cds.freeze(false))
    await shown()
    assert.equal((await rests('the shelf rests')).toZ, 1, 'a PC starts at 1')

    await wheel(100)
    // This one at the page's own pace: that it goes on by itself until it is there.
    await page.waitForFunction(() => { const { zoom } = /** @type {any} */ (window).cds; return zoom.z === zoom.toZ && zoom.z < 0.85 }, { timeout: 60000 })
    await wheel(100, 6)
    await until((s) => s.z === FARTHEST, 'and stop at the farthest')
    await page.keyboard.press('0')
    await until((s) => s.z === 1, '0 is normal size')
    // A touchpad sends many small steps, each too small to leave normal size by itself.
    await wheel(1, 30)
    await until((s) => s.z === s.toZ && s.z < 0.8, 'two fingers on the touchpad go farther')
    await page.keyboard.press('0')
    await until((s) => s.z === 1, 'normal again')
    await page.keyboard.press('-')
    await page.keyboard.press('-')
    await until((s) => s.z === s.toZ && Math.abs(s.z - 0.64) < 0.001 && s.x === 0, 'the minus key goes farther, about the middle')
    await page.keyboard.press('+')
    await page.keyboard.press('+')
    await page.keyboard.press('+')
    await until((s) => s.z === s.toZ && s.z === 1.25, 'the plus key comes back, stops at normal and goes on closer')
    await page.keyboard.press('0')
    await until((s) => s.z === 1, 'normal again')
    // Another view at once, before the hand has rested: the size goes along.
    await page.evaluate(() => {
      for (const key of ['-', '2']) dispatchEvent(new KeyboardEvent('keydown', { key }))
    })
    await wait(600)
    await until((s) => s.z === s.toZ && Math.abs(s.z - 0.8) < 0.001, 'a view taken at once keeps the size')
    await page.keyboard.press('1')
    await page.keyboard.press('0')
    await until((s) => s.z === 1, 'normal again')
    await page.keyboard.press('-')
    await page.keyboard.press('-')
    const mine = (await until((s) => s.z === s.toZ && s.z < 0.7, 'farther, to stay')).z
    await wait(400) // the hand rests, and it is the person's own
    await shot('pc-farther')
    // In one go: they pass by normal size, and one that is stayed at for a moment is taken for the person's own.
    await Promise.all(Array.from({ length: 4 }, () => page.keyboard.press('+')))
    await until((s) => s.z === s.toZ && s.z > 1.3, 'closer, to look')
    await page.keyboard.press('Escape')
    await until((s) => s.z === mine, 'Escape goes back to the person’s own size')
    ok('Ctrl and the wheel, the touchpad and the keys go below normal and above, and stop')

    await page.keyboard.press('Enter')
    await until((s) => s.out, 'a disc out')
    await rests('the case')
    await page.keyboard.press('Escape')
    await until((s) => !s.out, 'Escape puts it back, and does not only change the size')
    assert.equal((await rests('the shelf again')).z, mine)
    ok('Escape puts a case back, and leaves the size as it was')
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
