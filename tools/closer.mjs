// Going through the discs with the picture brought closer, in each of the five views, in a hidden browser: with a finger on
// a phone of 360x800, and with the mouse, the wheel, the touchpad and the keys on a PC. At any size each takes the discs
// along, and the one in front stays in sight, near the middle. Two fingers, or Ctrl and the mouse, move the picture.
//
//   node tools/closer.mjs [--only phone|pc] [--views crate,floor]
//   node tools/closer.mjs [--only phone|pc] --shots             instead, both looks of the case in shots/closer/
import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { parseArgs } from 'node:util'
import { VIEWS } from '../src/views/index.js'
import { openPage } from './browser.mjs'
import { openPhone } from './made-phone.mjs'
import { pretendCollection } from './pretend.mjs'
import { SEE } from './folders.mjs'

const { values } = parseArgs({ options: { only: { type: 'string' }, views: { type: 'string' }, shots: { type: 'boolean' } } })
const wait = (/** @type {number} */ ms) => new Promise((resolve) => setTimeout(resolve, ms))
/** With pictures to look at it checks nothing. */
const CHECKED = values.shots ? [] : VIEWS.filter(({ id }) => !values.views || values.views.split(',').includes(id))
/** How far from the middle the disc in front may rest, in half pictures. */
const NEAR = 0.27
/** @type {string[]} */
const wrong = []
if (values.shots) await mkdir('shots/closer', { recursive: true })

/** @param {import('puppeteer-core').Page} page @param {string} where */
function watch(page, where) {
  /** Until all stands still. The clock goes by hand and only the last picture is drawn: the processor takes a quarter of a second for each. */
  async function rest() {
    await wait(260) // the shelf settles 180 ms after the hand
    const settled = () => page.evaluate(() => {
      const { cds } = /** @type {any} */ (window)
      const { zoom, state } = cds
      const still = () => zoom.z === zoom.toZ && zoom.x === zoom.toX && zoom.y === zoom.toY && state.scroll === state.goal && !state.side && !state.then && Number.isInteger(state.goal)
      cds.freeze(true)
      cds.render()
      for (let i = 0; i < 40 || (i < 600 && !still()); i++) {
        cds.step(1 / 30)
        cds.arrange()
      }
      cds.render()
      const front = cds.placed()[cds.slots().indexOf(Math.round(state.goal))]
      const at = front ? cds.stage.inPicture(front, [0, 0, 0]) : { x: NaN, y: NaN }
      const [x, y] = [at.x * zoom.z + zoom.x, at.y * zoom.z + zoom.y]
      return { goal: state.goal, z: zoom.z, x, y, panX: zoom.toX, panY: zoom.toY, out: Boolean(state.chosen), rests: still() }
    })
    let now = await settled()
    for (let left = 10; left && !now.rests; left--) now = (await wait(100), await settled())
    if (!now.rests) throw new Error(`${where} does not come to rest: ${JSON.stringify(now)}`)
    return now
  }
  /** @param {string} view @param {string} how @param {number} least discs it has to go, and none if 0 @param {() => Promise<unknown>} act */
  async function check(view, how, least, act) {
    const before = await rest()
    await act()
    const now = await rest()
    const went = now.goal - before.goal
    const said = `${where}, ${view} at ${now.z.toFixed(2)}, ${how}: ${went} discs, and the one in front at ${now.x.toFixed(2)}, ${now.y.toFixed(2)}`
    const good = !now.out && (least ? went >= least && Math.max(Math.abs(now.x), Math.abs(now.y)) <= NEAR : went === 0 && Math.abs(now.z - before.z) < 0.01 && Math.hypot(now.panX - before.panX, now.panY - before.panY) > 0.02)
    console.log(`${good ? 'ok ' : 'BAD'} ${said}${least ? '' : `; the picture went ${(now.panX - before.panX).toFixed(2)}, ${(now.panY - before.panY).toFixed(2)}`}`)
    if (!good) wrong.push(said)
  }
  const show = async (/** @type {string} */ view) => {
    await page.evaluate((view) => /** @type {any} */ (window).cds.show(view), view)
    await rest()
  }
  /** Both looks, at normal size and closer. @param {string} name @param {() => Promise<unknown>} closer */
  async function shoot(name, closer) {
    if (!values.shots) return
    await page.evaluate(() => {
      const { cds } = /** @type {any} */ (window)
      cds.hold(0)
      const guide = document.getElementById('tutorial')
      if (guide) guide.style.display = 'none'
    })
    for (const skin of ['translucent', 'classic']) {
      await page.evaluate((skin) => /** @type {any} */ (window).cds.skin.set(skin), skin)
      for (const view of ['crate', 'skewed', 'floor']) {
        await show(view)
        for (const size of ['normal', 'closer']) {
          if (size === 'closer') await closer()
          await rest()
          await page.waitForFunction(() => /** @type {any} */ (window).cds.ready(), { timeout: 60000 })
          await rest()
          await page.screenshot({ path: `shots/closer/${name}-${skin}-${view}-${size}.png` })
        }
      }
    }
  }
  return { check, show, shoot }
}

async function telephone() {
  const { page, port, wrong: said, close } = await openPhone({ discs: 45 })
  await page.setViewport({ width: 360, height: 800, deviceScaleFactor: values.shots ? 2 : 1, isMobile: true, hasTouch: true })
  await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'no-preference' }]) // GitHub's machines ask for less, and then nothing is thrown
  try {
    await page.goto(`http://127.0.0.1:${port}/`)
    await page.waitForSelector('#music[open]')
    await page.tap('#choose')
    await page.waitForSelector(SEE, { timeout: 90000 })
    await page.tap('#done')
    await page.waitForFunction(() => /** @type {any} */ (window).cds?.shown(), { timeout: 90000 })
    const cdp = await page.createCDPSession()
    /** Fingers that go from some points to others, in the time a hand takes. @param {[number, number][]} from @param {[number, number][]} to @param {number} ms */
    async function fingers(from, to, ms) {
      const STEPS = 6
      const send = (/** @type {'touchStart' | 'touchMove' | 'touchEnd'} */ type, /** @type {number} */ k) =>
        cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : from.map(([x, y], id) => ({ id, x: x + (to[id][0] - x) * k, y: y + (to[id][1] - y) * k })) })
      const sent = [send('touchStart', 0)]
      for (let i = 1; i <= STEPS; i++) {
        await wait(ms / STEPS)
        sent.push(send('touchMove', i / STEPS))
      }
      if (from.length > 1) await wait(200) // Chrome hands a page its moves with its pictures, few here
      await Promise.all([...sent, send('touchEnd', 1)])
    }
    const swipe = async (/** @type {[number, number]} */ from, /** @type {[number, number]} */ to) => {
      for (let i = 0; i < 3; i++) await fingers([from], [to], 110)
    }
    const { check, show, shoot } = watch(page, 'phone')
    // About a point that is not the disc in front, which a person's two fingers seldom are on.
    const pinch = () => fingers([[200, 330], [260, 390]], [[90, 220], [340, 470]], 300)
    for (const { id, pull } of CHECKED) {
      await show(id)
      await pinch()
      await check(id, 'three swipes', 3, () => swipe([300, 420], [120, 420]))
      if (pull && pull[1] > 0) await check(id, 'three swipes down', 3, () => swipe([180, 300], [180, 480]))
      await check(id, 'two fingers', 0, () => fingers([[120, 400], [200, 400]], [[180, 430], [260, 430]], 300))
      await check(id, 'two fingers, back', 0, () => fingers([[180, 430], [260, 430]], [[120, 400], [200, 400]], 300))
      await check(id, 'one swipe after that', 1, () => fingers([[300, 420]], [[120, 420]], 110))
    }
    await shoot('360x800', async () => {
      await fingers([[200, 330], [260, 390]], [[170, 300], [280, 410]], 300)
      await swipe([300, 420], [120, 420])
    })
    assert.deepEqual(said, [], 'the page complained')
  } finally {
    await close()
  }
}

async function computer() {
  const { page, close } = await openPage({ width: 1280, height: 720, gpu: false, collection: pretendCollection(45), query: `light&n=all${values.shots ? '' : '&sharp=0.3'}` }) // where things are does not need every pixel
  try {
    await page.evaluate(() => /** @type {any} */ (window).cds.freeze(false))
    await page.waitForFunction(() => /** @type {any} */ (window).cds.shown(), { timeout: 90000 })
    /** @param {WheelEventInit} how */
    const wheel = (how, times = 1) => page.evaluate((how, times) => {
      const { x, y } = { x: 760, y: 300 }
      for (let i = 0; i < times; i++) document.getElementById('stage')?.dispatchEvent(new WheelEvent('wheel', { cancelable: true, bubbles: true, clientX: x, clientY: y, ...how }))
    }, how, times)
    const drag = async (/** @type {number} */ dx, /** @type {number} */ dy) => {
      await page.mouse.move(640, 330)
      await page.mouse.down()
      await page.mouse.move(640 + dx, 330 + dy, { steps: 5 })
      await page.mouse.up()
    }
    const { check, show, shoot } = watch(page, 'pc')
    const closer = () => wheel({ deltaY: -100, ctrlKey: true }, 5)
    for (const { id, pull } of CHECKED) {
      await show(id)
      await closer()
      await check(id, 'the mouse', 1, async () => (await drag(-300, 0), drag(-300, 0)))
      if (pull && pull[1] > 0) await check(id, 'the mouse, down', 1, () => drag(0, 260))
      await check(id, 'the wheel', 3, () => wheel({ deltaY: 100 }, 4))
      await check(id, 'the touchpad', 2, () => wheel({ deltaY: 13, deltaX: 1 }, 24))
      await check(id, 'Ctrl and the mouse', 0, async () => {
        await page.keyboard.down('Control')
        await drag(-160, 60)
        await page.keyboard.up('Control')
      })
      await check(id, 'the arrow key', 1, () => page.keyboard.press('ArrowRight'))
    }
    await shoot('1280x720', async () => {
      await wheel({ deltaY: -100, ctrlKey: true }, 3)
      await page.keyboard.press('ArrowRight')
    })
  } finally {
    await close()
  }
}

if (values.only !== 'pc') await telephone()
if (values.only !== 'phone') await computer()
assert.deepEqual(wrong, [], 'closer, the discs do not go by, or go out of sight')
process.exit()
