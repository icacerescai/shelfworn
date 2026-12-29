// node tools/update-card.mjs [--only pc|phone]: the question "Update now?" over the shelf. It waits until nobody has gone along
// the shelf for a while, with whatever they go along it. What was pressed for the shelf just as it comes is no answer. And once
// it is there the keys, a controller and Android's Back are for it, and the shelf stays where it was.
import assert from 'node:assert/strict'
import process from 'node:process'
import { openApp, wait } from './comics/app.mjs'
import { plugPad, pulsePad } from './pad.mjs'

/** @typedef {import('puppeteer-core').Page} Page */
const FOUND = { at: 'found', version: '9.9.9', size: 9e7, ask: true, daily: true }
const only = process.argv[2] === '--only' ? process.argv[3] : null
/** @type {string[]} */
const wrong = []
const see = (/** @type {boolean} */ good, /** @type {string} */ what, /** @type {unknown} */ is = '') => {
  console.log(`${good ? 'ok ' : 'BAD'} ${what}${is === '' ? '' : `: ${JSON.stringify(is)}`}`)
  if (!good) wrong.push(what)
}

/** Somebody who has been here before, with a program behind the page that has found a newer one. @param {Page} page */
const behind = (page) => page.evaluateOnNewDocument((found) => {
  const w = /** @type {any} */ (window)
  let state = { at: 'idle', daily: true }
  w.answers = []
  // When it came is the page's to say: this process can be stopped for a second before it hears of it.
  new MutationObserver(() => {
    const { open = false } = /** @type {HTMLDialogElement | null} */ (document.querySelector('.update-card')) ?? {}
    w.came = open ? w.came ?? performance.now() : null
  }).observe(document, { subtree: true, attributes: true, attributeFilter: ['open'] })
  w.tellUpdate = (/** @type {any} */ next) => { state = next; w.hearUpdate({ ...state }) }
  localStorage.setItem('tutorial', 'existing')
  localStorage.setItem('seen', '1')
  sessionStorage.setItem('signed', '1')
  w.shelfworn = { version: '0.0.1', build: null, quit() {}, updates: {
    listen(/** @type {any} */ hear) { w.hearUpdate = hear },
    async ask(/** @type {string} */ what) {
      if (what !== 'state' && what !== 'daily') w.answers.push(what)
      if (what === 'skip') state = { .../** @type {any} */ (found), ask: false }
      if (what === 'download') state = /** @type {any} */ ({ at: 'downloading', version: '9.9.9', size: 9e7, got: 1 })
      return { ...state }
    }
  } }
}, FOUND)

/** @param {Page} page */
function over(page) {
  const look = () => page.evaluate(() => ({
    open: /** @type {HTMLDialogElement | null} */ (document.querySelector('.update-card'))?.open ?? false,
    answers: /** @type {string[]} */ (/** @type {any} */ (window).answers),
    goal: /** @type {number} */ (/** @type {any} */ (window).cds.state.goal)
  }))
  const now = () => page.evaluate(() => performance.now())
  /** There is a newer one, and nothing has been answered. */
  const found = () => page.evaluate((state) => {
    const w = /** @type {any} */ (window)
    w.tellUpdate({ at: 'idle', daily: true })
    w.answers = []
    w.tellUpdate(state)
  }, FOUND)
  const comes = () => page.waitForFunction(() => /** @type {HTMLDialogElement} */ (document.querySelector('.update-card')).open, { timeout: 30000, polling: 20 })
  /** It comes by itself, and what is pressed then was meant for the shelf. @param {string} what @param {() => Promise<unknown>} press */
  async function inFlight(what, press) {
    for (let tries = 1; ; tries++) {
      await comes()
      const from = await page.evaluate(() => /** @type {number} */ (/** @type {any} */ (window).came))
      await press()
      const took = Math.round(await now() - from)
      const { open, answers } = await look()
      // Slower than what is let go by, it says nothing of it. An answer in time is wrong however long it took.
      if (took < 900 || tries === 4) return see(took < 900 && open && !answers.length, `${what}, just as it comes, answers nothing`, { open, answers, took })
      await page.evaluate(() => /** @type {HTMLDialogElement} */ (document.querySelector('.update-card')).close())
      await found()
    }
  }
  /** The person asks for it in Settings. */
  const asked = async () => {
    await found()
    await page.evaluate(() => {
      const card = /** @type {HTMLDialogElement} */ (document.querySelector('.update-card'))
      if (card.open) card.close()
      ;/** @type {HTMLElement} */ (document.querySelector('.update-btn')).click()
    })
    await comes()
  }
  return { look, found, inFlight, asked }
}

async function pc() {
  const app = await openApp({ discs: 24, width: 1000, height: 700, before: behind })
  const { page } = app
  const { look, found, inFlight, asked } = over(page)
  try {
    await page.waitForFunction(() => /** @type {any} */ (window).cds?.begun, { timeout: 60000 })
    await plugPad(page, 'Xbox Wireless Controller')
    const cdp = await page.createCDPSession()
    const touch = (/** @type {string} */ type, /** @type {number} */ x) => cdp.send('Input.dispatchTouchEvent', { type: /** @type {any} */ (type), touchPoints: type === 'touchEnd' ? [] : [{ id: 0, x, y: 350 }] })
    await page.mouse.move(500, 350)

    // One of each, six seconds apart: one that did not count would leave twelve, and the question comes before that.
    await found()
    for (const [who, goes] of /** @type {[string, () => Promise<unknown>][]} */ ([
      ['a key', () => page.keyboard.press('ArrowRight')],
      ['a controller', () => pulsePad(page, 'button', 15)],
      ['the wheel', () => page.mouse.wheel({ deltaY: 120 })],
      ['a finger', async () => { await touch('touchStart', 600); await touch('touchMove', 540); await touch('touchMove', 480); await touch('touchEnd', 480) }],
      ['a key again', () => page.keyboard.press('ArrowLeft')]
    ])) {
      const before = await look()
      await goes()
      await wait(6000)
      const now = await look()
      see(!now.open, `it does not come while the shelf is gone along with ${who}`, { goal: [before.goal, now.goal] })
      if (now.open) await page.evaluate(() => /** @type {HTMLDialogElement} */ (document.querySelector('.update-card')).close())
      if (now.open) await found()
    }

    const button = async (/** @type {string} */ which) => page.evaluate((which) => {
      const box = /** @type {HTMLElement} */ (document.querySelector(which)).getBoundingClientRect()
      return { x: box.x + box.width / 2, y: box.y + box.height / 2 }
    }, which)
    await inFlight('Enter, Escape, twice, and a press on each button', async () => {
      await page.keyboard.press('Enter')
      await page.keyboard.press('Escape')
      await page.keyboard.press('Escape')
      for (const which of ['.update-card .main', '.update-card button:not(.main)']) {
        const { x, y } = await button(which)
        await page.mouse.click(x, y)
      }
    })
    await wait(1100)
    if (!(await look()).open) await asked()
    await page.evaluate(() => { /** @type {any} */ (window).answers = [] })
    const from = await look()
    await page.keyboard.press('ArrowRight')
    await page.keyboard.press('ArrowRight')
    await wait(300)
    see((await look()).goal === from.goal, 'the arrows leave the shelf behind it where it is', [from.goal, (await look()).goal])
    await page.keyboard.press('Enter')
    await wait(200)
    see(!(await look()).answers.length, 'Enter, with nothing chosen, answers nothing', (await look()).answers)
    await page.keyboard.press('Escape')
    await wait(300)
    const no = await look()
    see(!no.open && no.answers.join() === 'skip', 'Escape is a no', no)

    await found()
    await inFlight('A and B of a controller', async () => {
      await pulsePad(page, 'button', 0)
      await pulsePad(page, 'button', 1)
    })
    await wait(1100)
    if (!(await look()).open) await asked()
    await page.evaluate(() => { /** @type {any} */ (window).answers = [] })
    await pulsePad(page, 'button', 13)
    await pulsePad(page, 'button', 0)
    await wait(200)
    see((await look()).answers.join() === 'download', 'down and A of a controller are a yes', (await look()).answers)

    await asked()
    await pulsePad(page, 'button', 1)
    await wait(200)
    const b = await look()
    see(!b.open && b.answers.join() === 'skip', 'B of a controller is a no', b)

    await asked()
    await page.keyboard.press('Enter')
    await wait(200)
    see((await look()).answers.join() === 'download', 'asked for in Settings, Enter is a yes', (await look()).answers)
    await page.evaluate(() => /** @type {HTMLDialogElement} */ (document.querySelector('.update-card')).close())

    // Any other, also one that is made tomorrow. The help is the one that a key of the shelf closes.
    await page.evaluate(() => {
      const other = document.createElement('dialog')
      other.id = 'tomorrow'
      other.append('Tomorrow')
      document.body.append(other)
      other.showModal()
    })
    const still = (await look()).goal
    await page.keyboard.press('ArrowRight')
    await wait(200)
    see((await look()).goal === still, 'the arrows leave the shelf where it is behind any dialog', [still, (await look()).goal])
    await page.keyboard.press('Escape')
    await wait(200)
    see(await page.evaluate(() => !document.querySelector('dialog[open]')), 'and Escape closes it')
    const help = () => page.evaluate(() => /** @type {HTMLDialogElement} */ (document.getElementById('help')).open)
    await page.keyboard.type('?')
    const shown = await help()
    await page.keyboard.type('?')
    see(shown && !(await help()), '? opens the help and closes it')
    assert.deepEqual(app.wrong, [])
  } finally { await app.close() }
}

async function phone() {
  const app = await openApp({ phone: true, discs: 12 })
  const { page } = app
  const { look, found, inFlight, asked } = over(page)
  const back = () => /** @type {{ tellPage: (what: unknown) => Promise<unknown> }} */ (/** @type {unknown} */ (app)).tellPage({ event: 'back' })
  try {
    await behind(page)
    await page.reload()
    await page.waitForFunction(() => /** @type {any} */ (window).cds?.begun && /** @type {any} */ (window).hearUpdate, { timeout: 90000 })
    await found()
    await inFlight('Back of Android', back)
    await wait(1100)
    if (!(await look()).open) await asked()
    await page.evaluate(() => { /** @type {any} */ (window).answers = [] })
    // The remote of a TV: its arrows and OK are keys.
    await page.keyboard.press('ArrowDown')
    await page.keyboard.press('Enter')
    await wait(200)
    see((await look()).answers.join() === 'download', 'down and OK of a remote are a yes', (await look()).answers)
    await asked()
    await back()
    await wait(300)
    const no = await look()
    see(!no.open && no.answers.join() === 'skip', 'Back of Android is a no', no)
  } finally { await app.close() }
}

if (only !== 'phone') await pc()
if (only !== 'pc') await phone()
assert.deepEqual(wrong, [])
process.exit()
