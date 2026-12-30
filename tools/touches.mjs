// What is heard as somebody goes about the app, in a hidden browser that sounds nothing: which recordings
// are played and how loud, with a disc sounding or not, and none once they are turned off.
//
//   node tools/touches.mjs [--gpu]
import assert from 'node:assert/strict'
import { openPage } from './browser.mjs'
import { pretendCollection } from './pretend.mjs'

const gpu = process.argv.includes('--gpu')
const wait = (/** @type {number} */ ms) => new Promise((resolve) => setTimeout(resolve, ms))
const step = (/** @type {string} */ text) => console.log(`ok  ${text}`)
const { page, close } = await openPage({ width: 400, height: 250, gpu, query: 'light&sharp=0.2', collection: pretendCollection(30) })
try {
  await page.evaluate(() => {
    const seen = /** @type {any} */ (window)
    seen.heard = []
    const { connect } = AudioNode.prototype
    const { start } = AudioBufferSourceNode.prototype
    AudioNode.prototype.connect = /** @type {any} */ (function (/** @type {any} */ to, /** @type {any[]} */ ...more) {
      this.next = to
      return connect.call(this, to, ...more)
    })
    AudioBufferSourceNode.prototype.start = function (/** @type {[number?, number?, number?]} */ ...when) {
      seen.heard.push(/** @type {any} */ (this).next.gain.value)
      return start.apply(this, when)
    }
    seen.cds.freeze(false)
  })
  await page.waitForFunction(() => /** @type {any} */ (window).cds.shown(), { timeout: 60000 })
  /** What `act` makes heard, once it is as many as expected or in `ms`. @param {() => Promise<unknown>} act @param {number} [many] @returns {Promise<number[]>} */
  async function after(act, many = 0, ms = many ? 20000 : 1500) {
    await page.keyboard.press('Shift') // somebody is there: the audio does not sleep
    await wait(300)
    await page.evaluate(() => void (/** @type {any} */ (window).heard.length = 0))
    await act()
    if (many) await page.waitForFunction((many) => /** @type {any} */ (window).heard.length >= many, { timeout: ms }, many).catch(() => {})
    else await wait(ms)
    await wait(200)
    return page.evaluate(() => [.../** @type {any} */ (window).heard])
  }
  const press = (/** @type {string} */ what) => () => page.evaluate((what) => /** @type {HTMLElement} */ (document.querySelector(what)).click(), what)
  const call = (/** @type {string} */ what) => () => page.evaluate((what) => void /** @type {any} */ (window).cds[what](Math.round(/** @type {any} */ (window).cds.state.goal)), what)
  // The audio is brought once nothing moves, and without a card the discs take long to settle.
  const pictures = () => page.evaluate(() => /** @type {any} */ (window).cds.frames.length)
  await page.evaluate(() => void (/** @type {any} */ (window).cds.frames.length = 0))
  for (let [was, is, end] = [-1, 0, Date.now() + 60000]; was !== is && Date.now() < end; [was, is] = [is, await pictures()]) await wait(1500)
  await page.keyboard.press('ArrowRight') // no browser gives audio before it is touched
  for (const end = Date.now() + 90000; !(await after(() => page.keyboard.press('ArrowRight'), 0, 1500)).length;) assert.ok(Date.now() < end, 'no sound for a key')
  step('coming to another disc is heard')

  const held = await after(async () => {
    for (let i = 0; i < 8; i++) await page.keyboard.down('ArrowRight')
    await page.keyboard.up('ArrowRight')
  })
  assert.ok(held.length <= 2, `with the key held: ${held.length}`)
  step(`with the key held down, ${held.length} for 8 discs`)

  assert.equal((await after(call('choose'), 1)).length, 1, 'taking it')
  const [open] = await after(call('toggleLid'), 1)
  await page.evaluate(() => void (/** @type {any} */ (window).cds.now.playing = true))
  const [under] = await after(call('toggleLid'), 1)
  assert.ok(open > 0 && under > 0 && under < open / 2, `${open} and ${under}`)
  await page.evaluate(() => void (/** @type {any} */ (window).cds.now.playing = false))
  step(`taking a case, opening it and closing it are heard; with a disc sounding, ${Math.round(-20 * Math.log10(under / open))} dB less`)

  assert.equal((await after(call('leave'), 1)).length, 1, 'putting it back')
  await wait(1500)
  for (const [what, act] of /** @type {[string, () => Promise<unknown>][]} */ ([
    ['another view', () => page.keyboard.press('2')], ['another view, by its button', press('#views button:nth-child(3)')], ['another order', () => page.keyboard.press('s')],
    ['the menu', press('#more')], ['closing the menu', () => page.keyboard.press('Escape')], ['the help', () => page.keyboard.type('?')], ['closing the help', () => page.keyboard.type('?')] // Escape, in a window as narrow as this one, goes back to the list first
  ])) assert.equal((await after(act)).length, 1, what)
  step('putting it back, another view, another order, and the menu and the help are one sound each')

  assert.equal(await page.evaluate(() => /** @type {any} */ (window).cds.turnTouches()), false)
  assert.deepEqual(await after(call('toggleLid')), [])
  step('turned off, nothing is heard')
} finally {
  await close()
}
process.exit()
