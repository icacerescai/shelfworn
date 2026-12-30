// Floor is gone over both ways, in a hidden browser: with a finger on a phone held upright and on its side, and with the
// mouse, the wheel, the touchpad, the keys and a controller on a PC. A case stays under the hand that takes it, also aslant;
// what goes up goes up, and a short collection gives a little at its ends and comes back.
//
//   node tools/floor.mjs [--only phone|pc|ends]
import assert from 'node:assert/strict'
import { parseArgs } from 'node:util'
import { openPage } from './browser.mjs'
import { openApp } from './comics/app.mjs'
import { openPhone } from './made-phone.mjs'
import { plugPad, pulsePad } from './pad.mjs'
import { pretendCollection } from './pretend.mjs'
import { SEE } from './folders.mjs'

const { values } = parseArgs({ options: { only: { type: 'string' } } })
const wait = (/** @type {number} */ ms) => new Promise((resolve) => setTimeout(resolve, ms))
const ROW = 7
/** How far from the hand the case it took may be, as a part of the way they went. */
const ASIDE = 0.14
/** @type {string[]} */
const wrong = []

/** @typedef {[number, number]} Two across and down */
/** @param {import('puppeteer-core').Page} page @param {string} where */
function watch(page, where) {
  const say = (/** @type {boolean} */ good, /** @type {string} */ what) => {
    console.log(`${good ? 'ok ' : 'BAD'} ${where}, ${what}`)
    if (!good) wrong.push(`${where}, ${what}`)
  }
  /** Where the shelf is, with the clock taken on by hand until it rests, or only one step. @param {boolean} rests @param {number} [slot] whose place is told */
  const look = (rests, slot) => page.evaluate((rests, slot) => {
    const { cds } = /** @type {any} */ (window)
    const { state, zoom } = cds
    const still = () => state.scroll === state.goal && !state.side && !state.then && Number.isInteger(state.goal) && zoom.z === zoom.toZ
    cds.freeze(true)
    for (let i = 0; i < (rests ? 900 : 1) && (i < 2 || !still()); i++) {
      cds.step(rests ? 1 / 30 : 0)
      cds.arrange()
    }
    cds.render()
    const front = Math.round(state.goal)
    const p = cds.placed()[cds.slots().indexOf(slot ?? front)]
    const at = p ? cds.stage.inPicture(p, [0, 0, 0]) : { x: NaN, y: NaN }
    return { still: still() && Boolean(p), goal: state.goal, scroll: state.scroll, side: state.side, front, x: ((at.x * zoom.z + zoom.x + 1) / 2) * innerWidth, y: ((1 - at.y * zoom.z - zoom.y) / 2) * innerHeight, out: Boolean(state.chosen) }
  }, rests, slot)
  async function rest() {
    await wait(240) // the shelf settles 140 ms after the wheel
    let now = await look(true)
    for (let left = 50; left && !now.still; left--) now = (await wait(100), await look(true))
    if (!now.still) throw new Error(`${where} does not come to rest, or has no case in front: ${JSON.stringify(now)}`)
    return now
  }
  const middle = () => page.evaluate(() => {
    const { cds } = /** @type {any} */ (window)
    Object.assign(cds.state, { goal: 43, scroll: 43, side: 0 })
  })
  return {
    rest, look, say, middle,
    /** The way to Floor is over: its cases lie in their places. */
    async arrived() {
      await page.evaluate(() => {
        const { cds } = /** @type {any} */ (window)
        cds.show('floor')
        cds.freeze(true)
        for (let i = 0; i < 240; i++) {
          cds.step(1 / 30)
          if (i > 200) cds.arrange()
        }
      })
      await rest()
    },
    /** @param {string} how @param {(went: Two) => boolean} good @param {() => Promise<unknown>} act */
    async goes(how, good, act) {
      await middle()
      const before = await rest()
      await act()
      const now = await rest()
      const all = now.goal - before.goal
      const down = Math.round(all / ROW)
      const went = /** @type {Two} */ ([all - down * ROW, down])
      say(good(went) && !now.out, `${how}: ${went[0]} across and ${went[1]} down`)
    },
    /** The case in front is taken along. @param {string} how @param {Two} way in pixels @param {{ down: (x: number, y: number) => Promise<unknown>, move: (x: number, y: number) => Promise<unknown>, up: () => Promise<unknown> }} hand */
    async follows(how, [dx, dy], hand) {
      await middle()
      const from = await rest()
      const STEPS = 4
      await hand.down(from.x, from.y)
      for (let i = 1; i <= STEPS; i++) await hand.move(from.x + (dx * i) / STEPS, from.y + (dy * i) / STEPS)
      await wait(120) // it stopped: nothing is thrown
      const now = await look(false, from.front)
      await hand.up()
      const [wentX, wentY] = [now.x - from.x, now.y - from.y]
      say(Math.hypot(wentX - dx, wentY - dy) <= ASIDE * Math.hypot(dx, dy), `${how}: the hand went ${dx}, ${dy} and the case ${wentX.toFixed(0)}, ${wentY.toFixed(0)}`)
      await rest()
    }
  }
}

async function telephone() {
  const { page, port, wrong: said, close } = await openPhone({ discs: 90 })
  await page.setViewport({ width: 393, height: 851, deviceScaleFactor: 1, isMobile: true, hasTouch: true })
  await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'no-preference' }]) // GitHub's machines ask for less, and then nothing is thrown
  try {
    await page.goto(`http://127.0.0.1:${port}/`)
    await page.waitForSelector('#music[open]')
    await page.tap('#choose')
    await page.waitForSelector(SEE, { timeout: 90000 })
    await page.tap('#done')
    await page.waitForFunction(() => /** @type {any} */ (window).cds?.shown(), { timeout: 90000 })
    const cdp = await page.createCDPSession()
    const send = (/** @type {'touchStart' | 'touchMove' | 'touchEnd'} */ type, x = 0, y = 0, /** @type {number | undefined} */ timestamp = undefined) => cdp.send('Input.dispatchTouchEvent', { type, timestamp, touchPoints: type === 'touchEnd' ? [] : [{ id: 0, x, y }] })
    const hand = { down: (/** @type {number} */ x, /** @type {number} */ y) => send('touchStart', x, y), move: (/** @type {number} */ x, /** @type {number} */ y) => send('touchMove', x, y), up: () => send('touchEnd') }
    for (const [name, width, height] of /** @type {[string, number, number][]} */ ([['phone upright', 393, 851], ['phone on its side', 851, 393]])) {
      await page.evaluate(() => /** @type {any} */ (window).cds.freeze(false))
      await page.setViewport({ width, height, deviceScaleFactor: 1, isMobile: true, hasTouch: true })
      await wait(1500) // a window that changes its shape waits until it is still
      const { follows, goes, arrived } = watch(page, name)
      await arrived()
      await follows('a finger across', [-110, 0], hand)
      await follows('a finger up', [0, -110], hand)
      await follows('a finger aslant', [90, 90], hand)
      // As fast on any machine: its moves say that they are 16 ms apart, whenever they come. Thrown much faster it would go a
      // whole row across, which `goes` takes for one down.
      const flick = async (/** @type {number} */ dx, /** @type {number} */ dy) => {
        const start = Date.now() / 1000
        const at = (/** @type {number} */ i) => start + i * 0.016
        const [x, y] = [width / 2 - dx / 2, height / 2 - dy / 2]
        const sent = [send('touchStart', x, y, at(0))]
        for (let i = 1; i <= 5; i++) {
          await wait(16)
          sent.push(send('touchMove', x + (dx * i) / 5, y + (dy * i) / 5, at(i)))
        }
        await Promise.all([...sent, send('touchEnd', 0, 0, at(5))])
      }
      await goes('thrown up', ([x, y]) => x === 0 && y >= 1, () => flick(0, -200))
      await goes('thrown aslant', ([x, y]) => Math.abs(x) >= 1 && y <= -1, () => flick(160, 160))
    }
    assert.deepEqual(said, [], 'the page complained')
  } finally {
    await close()
  }
}

/** @param {import('puppeteer-core').Page} page */
function handsOn(page) {
  const hand = { down: async (/** @type {number} */ x, /** @type {number} */ y) => (await page.mouse.move(x, y), page.mouse.down()), move: (/** @type {number} */ x, /** @type {number} */ y) => page.mouse.move(x, y), up: () => page.mouse.up() }
  /** A wheel's notch, or a step of two fingers. @param {WheelEventInit & { wheelDeltaX?: number, wheelDeltaY?: number }} how */
  const wheel = async (how, times = 1) => {
    for (let i = 0; i < times; i++) {
      await page.evaluate((how) => void document.getElementById('stage')?.dispatchEvent(new WheelEvent('wheel', { cancelable: true, bubbles: true, clientX: 760, clientY: 300, ...how })), how)
    }
  }
  return { hand, wheel }
}

/** @param {number} discs */
async function computer(discs) {
  const { page, close } = await openPage({ width: 1280, height: 720, gpu: false, collection: pretendCollection(discs), query: 'light&n=all&sharp=0.3' })
  await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'no-preference' }])
  await page.evaluate(() => /** @type {any} */ (window).cds.freeze(false))
  await page.waitForFunction(() => /** @type {any} */ (window).cds.shown(), { timeout: 90000 })
  return { page, close, ...handsOn(page) }
}

async function pc() {
  const { page, close, hand, wheel } = await computer(90)
  try {
    const { follows, goes, look, say, middle, rest, arrived } = watch(page, 'pc')
    await arrived()
    await follows('the mouse across', [-240, 0], hand)
    await follows('the mouse up', [0, -210], hand)
    await follows('the mouse aslant', [180, 160], hand)
    const is = (/** @type {number} */ x, /** @type {number} */ y) => (/** @type {Two} */ went) => went[0] === x && went[1] === y
    const NOTCH = { deltaY: 100, wheelDeltaY: -120 }
    await goes('the wheel down', is(0, 1), () => wheel(NOTCH))
    await goes('the wheel up, twice', is(0, -2), () => wheel({ deltaY: -100, wheelDeltaY: 120 }, 2))
    await goes('Shift and the wheel', is(1, 0), () => wheel({ ...NOTCH, shiftKey: true }))
    await goes('Shift and the wheel, as Chrome turns it', is(1, 0), () => wheel({ deltaX: 100, wheelDeltaX: -120, shiftKey: true }))
    await goes('two fingers up', ([x, y]) => x === 0 && y >= 1, () => wheel({ deltaY: 12, wheelDeltaY: -14 }, 12))
    await goes('two fingers across', ([x, y]) => x >= 1 && y === 0, () => wheel({ deltaX: 12, wheelDeltaX: -14 }, 12))
    await goes('two fingers aslant', ([x, y]) => x >= 1 && y >= 1, () => wheel({ deltaX: 12, deltaY: 12, wheelDeltaX: -14, wheelDeltaY: -14 }, 12))
    for (const [key, x, y] of /** @type {const} */ ([['ArrowRight', 1, 0], ['ArrowLeft', -1, 0], ['ArrowDown', 0, 1], ['ArrowUp', 0, -1]])) await goes(key, is(x, y), () => page.keyboard.press(key))
    await page.evaluate(() => /** @type {any} */ (window).cds.freeze(false))
    await plugPad(page, 'Vendor: 054c')
    for (const [name, button, x, y] of /** @type {const} */ ([['right', 15, 1, 0], ['left', 14, -1, 0], ['down', 13, 0, 1], ['up', 12, 0, -1]])) {
      await goes(`the controller, ${name}`, is(x, y), async () => {
        await page.evaluate(() => /** @type {any} */ (window).cds.freeze(false))
        await pulsePad(page, 'button', button)
      })
    }
    await goes('PageDown, to another letter', ([x, y]) => x + y * ROW > 0, () => page.keyboard.press('PageDown'))
    // The one below the case in front is taken out by a click on it.
    await middle()
    const { front } = await rest()
    const below = await look(false, front + ROW)
    await page.mouse.click(below.x, below.y)
    const taken = await look(true)
    say(taken.out && taken.goal === front + ROW, `a click on the case below takes it out: ${taken.goal - front} places on`)
    await page.keyboard.press('Escape')
    await rest()
    // What is seen of it on the way: with rows gone by, those round the picture are drawn and no more.
    await middle()
    await rest()
    const cases = () => page.evaluate(() => /** @type {any} */ (window).cds.slots().length)
    const resting = await cases()
    await page.evaluate(() => Object.assign(/** @type {any} */ (window).cds.state, { side: -4 }))
    await look(false)
    const going = await cases()
    say(going <= resting + ROW, `four rows from its place: ${going} cases are placed, and ${resting} at rest`)
  } finally {
    await close()
  }
}

/** Discs and comics together are seen once each, and a few of them do not go round. */
async function ends() {
  const app = await openApp({ discs: 20, width: 1280, height: 720, query: 'light&n=all&sharp=0.3' })
  const { page } = app
  try {
    await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'no-preference' }])
    await page.waitForFunction(() => /** @type {any} */ (window).cds?.begun, { timeout: 60000 })
    await page.evaluate(() => /** @type {any} */ (window).cds.freeze(false))
    await page.waitForSelector('#media [data-medium=all]:not([hidden])', { timeout: 60000 })
    await page.evaluate(() => /** @type {HTMLElement | null} */ (document.querySelector('#media [data-medium=all]'))?.click())
    await page.waitForFunction(() => /** @type {any} */ (window).cds.rows.ends, { timeout: 30000 })
    const { hand, wheel } = handsOn(page)
    const { rest, look, say, arrived } = watch(page, 'a short collection')
    await arrived()
    const last = await page.evaluate(() => /** @type {any} */ (window).cds.rows.row().length - 1)
    const put = (/** @type {number} */ goal) => page.evaluate((goal) => void Object.assign(/** @type {any} */ (window).cds.state, { goal, scroll: goal, side: 0 }), goal)
    await put(last - 1)
    const from = await rest()
    await hand.down(from.x, from.y)
    /** @type {number[]} */
    const sides = []
    for (let i = 1; i <= 6; i++) {
      await hand.move(from.x, from.y - 50 * i)
      sides.push((await look(false)).side)
    }
    const steps = sides.map((side, i) => side - (sides[i - 1] ?? 0))
    say(sides[5] > 0.2 && sides[5] <= 0.5 && steps[5] < steps[0] / 2, `past the last row it gives less and less: ${sides.map((n) => n.toFixed(2)).join(' ')}`)
    await wait(120)
    await hand.up()
    say((await rest()).goal === last - 1, 'and it comes back')
    await put(9)
    await rest()
    await wheel({ deltaY: 100, wheelDeltaY: -120 }, 12)
    const { goal } = await rest()
    say(goal > last - ROW && goal <= last, `the wheel far down stops in the last row: at ${goal} of ${last}`)
  } finally {
    await app.close()
  }
}

if (!values.only || values.only === 'phone') await telephone()
if (!values.only || values.only === 'pc') await pc()
if (!values.only || values.only === 'ends') await ends()
assert.deepEqual(wrong, [], 'Floor does not go where it is taken')
process.exit()
