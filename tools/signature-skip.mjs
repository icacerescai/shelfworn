// One touch, click, key or controller button ends the signature at once, also while the collection is still coming: its
// sound stops, something quiet moves until the shelf is there, and the press does nothing to what is under it.
// The collection is made up, and its list is kept back until this lets it go. The picture of the wait is left in shots/.
//
//   node tools/signature-skip.mjs
import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import sharp from 'sharp'
import { openPage } from './browser.mjs'
import { pretendCollection } from './pretend.mjs'

const SOON = 1500 // milliseconds for a press to be seen to have been taken, on a busy runner too
const [X, Y] = [206, 460] // the middle of the screen, where a disc is under it

/**
 * Runs in the page: the list of discs waits for `letGo`, the sounds that are on are counted, there is a controller to press,
 * and when the signature starts to leave is written down, as the page sees it: asked from outside, a busy page answers late.
 */
function world() {
  const it = /** @type {any} */ (window)
  const ask = window.fetch
  const kept = new Promise((resolve) => { it.letGo = () => resolve(null) })
  window.fetch = async (what, how) => {
    if (String(what).startsWith('/api/albums')) await kept
    return ask(what, how)
  }
  it.sounds = 0
  const { start, stop } = AudioBufferSourceNode.prototype
  AudioBufferSourceNode.prototype.start = function (/** @type {Parameters<typeof start>} */ ...args) {
    it.sounds++
    return start.apply(this, args)
  }
  AudioBufferSourceNode.prototype.stop = function (/** @type {Parameters<typeof stop>} */ ...args) {
    it.sounds--
    return stop.apply(this, args)
  }
  new MutationObserver(() => {
    if (document.getElementById('signature')?.style.pointerEvents === 'none') it.left ??= performance.now()
  }).observe(document, { subtree: true, attributeFilter: ['style'] })
  // Before the signature's own, that keeps it.
  addEventListener('pointerdown', () => {
    const cover = document.getElementById('signature')
    it.inTime ??= Boolean(cover && cover.style.pointerEvents !== 'none')
  }, true)
  navigator.getGamepads = () => [it.pad ?? null]
  it.buttons = (/** @type {number[]} */ ...down) => {
    const first = !it.pad
    it.pad = { connected: true, id: 'made up', index: 0, axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: down.includes(i), value: Number(down.includes(i)) })) }
    if (first) dispatchEvent(Object.assign(new Event('gamepadconnected'), { gamepad: it.pad }))
  }
}

await mkdir('shots', { recursive: true })
const { page, close } = await openPage({ width: 412, height: 915, gpu: false, mobile: true, query: 'light&sharp=0.3', collection: pretendCollection(60), first: true, signature: true })

const wait = (/** @type {number} */ ms) => new Promise((resolve) => setTimeout(resolve, ms))
const now = () => page.evaluate(() => performance.now())
const letGo = () => page.evaluate(() => /** @type {any} */ (window).letGo())
const sounds = () => page.evaluate(() => /** @type {any} */ (window).sounds)
const buttons = (/** @type {number[]} */ ...down) => page.evaluate((down) => /** @type {any} */ (window).buttons(...down), down)
const begun = () => page.waitForFunction(() => performance.getEntriesByName('signature begins').length, { polling: 20, timeout: 60000 })
const canBeSeen = () => page.waitForFunction(() => performance.getEntriesByName('signature ready').length, { polling: 20, timeout: 60000 })
const gone = () => page.waitForFunction(() => !document.getElementById('signature'), { polling: 20, timeout: 60000 })
const leftAt = () => page.evaluate(() => /** @type {number} */ (/** @type {any} */ (window).left))
const readyAt = () => page.evaluate(() => performance.getEntriesByName('signature ready')[0].startTime)
/** The app as it was found: no disc taken or passed, and no panel opened. */
async function untouched(/** @type {string} */ name) {
  await wait(600) // what a press does is seen by now
  const got = await page.evaluate(() => {
    const { state } = /** @type {any} */ (window).cds
    return { chosen: state.chosen !== null, goal: state.goal, menu: Boolean(document.querySelector('#menu[open]')) }
  })
  assert.deepEqual(got, { chosen: false, goal: 0, menu: false }, `${name}: the press that ended the signature reached the app`)
}
/** How much of a picture is lit, from 0 to 1. @param {Uint8Array} shot */
async function lit(shot) {
  const { data } = await sharp(shot).greyscale().raw().toBuffer({ resolveWithObject: true })
  return data.reduce((n, v) => n + Number(v > 40), 0) / data.length
}
/** Opens the page as another day would, up to the first instant of the signature. */
async function another() {
  await page.evaluate(() => sessionStorage.clear())
  await page.reload()
  await page.waitForSelector('#signature')
}

/**
 * Presses while the shelf cannot be ready, and lets the collection come afterwards.
 * @param {string} name @param {{ when?: () => Promise<unknown>, press: () => Promise<unknown>, after?: () => Promise<unknown>, looked?: boolean }} how `looked`: also at what is left of it while the shelf is coming, which is the same whatever ended it
 */
async function early(name, { when, press, after, looked = false }) {
  await another()
  await when?.()
  const pressed = await now()
  await press()
  await page.waitForSelector('#signature-waiting', { timeout: SOON }).catch(() => assert.fail(`${name}: the press did not end it`))
  const answered = await now() - pressed
  if (looked) {
    await wait(1000) // the last of its sound has died away, and its drawing is whole
    assert.equal(await sounds(), 0, `${name}: its sound goes on`)
    const first = await page.screenshot({ path: `shots/skip-${name.replaceAll(' ', '-')}.png` })
    assert.ok(await lit(first) > 0.002, `${name}: a black screen while the shelf is coming`)
    await wait(350)
    assert.notDeepEqual(await page.screenshot(), first, `${name}: nothing moves while the shelf is coming`)
  }
  await letGo()
  await canBeSeen()
  await gone()
  const left = await leftAt() - await readyAt()
  assert.ok(left < SOON, `${name}: the shelf was ready and the signature stayed ${Math.round(left)} ms`)
  await after?.()
  await untouched(name)
  console.log(`ok: ${name}: taken in ${Math.round(answered)} ms, and it left ${Math.round(left)} ms after the shelf was ready`)
}

try {
  await page.evaluateOnNewDocument(world)
  // The PC of who runs this may ask for less movement, as GitHub's do.
  await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'no-preference' }])

  await early('a touch in the first instant', { press: () => page.touchscreen.tap(X, Y) })
  await early('a touch while the collection loads', {
    looked: true,
    when: async () => {
      await begun()
      await wait(1500)
      assert.equal(await sounds(), 1, 'the signature had no sound to stop')
    },
    press: () => page.touchscreen.tap(X, Y)
  })
  await early('a click of the mouse', { press: () => page.mouse.click(X, Y) })
  await early('a key', { press: () => page.keyboard.down('Enter'), after: () => page.keyboard.up('Enter') })
  await early('a button of the controller', {
    press: () => buttons(0),
    // Still held as the shelf comes, and let go there.
    after: async () => {
      await wait(300)
      await buttons()
    }
  })
  await buttons(15)
  // It is held: a busy page is asked late, and the shelf has gone further by then.
  await page.waitForFunction(() => /** @type {any} */ (window).cds.state.goal >= 1, { timeout: 20000 }).catch(() => assert.fail('the controller was not given back'))
  console.log('ok: the next button of the controller moves the shelf')

  // A finger that stays down as the signature leaves, and then slides.
  let finger = /** @type {import('puppeteer-core').TouchHandle | null} */ (null)
  await early('a finger that stays and slides', {
    press: async () => { finger = await page.touchscreen.touchStart(X, Y) },
    after: async () => {
      for (let x = X; x > X - 150; x -= 30) await finger?.move(x, Y)
      await finger?.end()
    }
  })

  // It leaves soon after the shelf is ready, and a touch that comes later is the shelf's: that one is not counted.
  let pressed = 0
  for (let i = 0, inTime = false; !inTime; i++) {
    assert.ok(i < 6, 'no touch came in time')
    await another()
    await letGo()
    await canBeSeen()
    pressed = await now()
    await page.touchscreen.tap(X, Y)
    inTime = await page.evaluate(() => /** @type {any} */ (window).inTime)
  }
  await gone()
  const took = await leftAt() - pressed
  assert.ok(took < SOON, `a touch with the shelf ready: the signature stayed ${Math.round(took)} ms`)
  await untouched('a touch with the shelf ready')
  console.log(`ok: a touch with the shelf ready: it left ${Math.round(took)} ms after`)
} finally {
  await close()
}
process.exit()
