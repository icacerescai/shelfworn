import assert from 'node:assert/strict'
import { test } from 'node:test'
import { ofTheMachine, waitFromOutside } from '../tools/browser.mjs'

/** A page that only answers whether what is waited for has come. @param {() => boolean | Promise<boolean>} come */
function pageThat(come) {
  const page = /** @type {any} */ ({ setDefaultNavigationTimeout() {}, on() {}, goto: async () => null, reload: async () => null, evaluate: async () => come() })
  waitFromOutside(page)
  return /** @type {import('puppeteer-core').Page} */ (page)
}
/** All of this process stops, as when the machine does. @param {number} ms */
const stop = (ms) => void Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms)

test('time in which the machine was stopped is not time that the page had', async () => {
  let there = false
  const page = pageThat(() => there)
  setTimeout(() => {
    stop(2500)
    // The page was stopped too: what it was about to do comes a moment after.
    setTimeout(() => { there = true }, 100)
  }, 200)
  await page.waitForFunction('it comes', { timeout: 1000 })
})

test('what does not come is still a failure in its time, also after a stop and with a page that does not answer', async () => {
  const from = performance.now()
  await assert.rejects(pageThat(() => false).waitForFunction('it comes', { timeout: 600 }), /Waited 600 ms for it comes/)
  assert.ok(performance.now() - from < 1500)
  await assert.rejects(pageThat(() => new Promise(() => {})).waitForFunction('it comes', { timeout: 600 }), /1 without an answer/)
  const page = pageThat(() => false)
  setTimeout(() => stop(1500), 100)
  await assert.rejects(page.waitForFunction('it comes', { timeout: 600 }), /Waited 600 ms for it comes/)
})

/**
 * A page that loses a file each time it is asked for, for as long as there is a fault to give it.
 * @param {string[]} faults one for each time @param {boolean} [whole] the page itself does not come, and not a file of it
 */
function pageThatLoses(faults, whole = false) {
  /** @type {(request: { url: () => string, failure: () => { errorText: string } }) => void} */
  let fails = () => {}
  let times = 0
  const go = async () => {
    const fault = faults[times++]
    if (fault && whole) throw new Error(`${fault} at http://127.0.0.1/`)
    if (fault) fails({ url: () => 'http://127.0.0.1/src/a.js', failure: () => ({ errorText: fault }) })
    return 'came'
  }
  const page = /** @type {any} */ ({ setDefaultNavigationTimeout() {}, on: (/** @type {string} */ what, /** @type {typeof fails} */ then) => { if (what === 'requestfailed') fails = then }, goto: go, reload: go, evaluate: async () => false })
  waitFromOutside(page)
  return { page: /** @type {import('puppeteer-core').Page} */ (page), times: () => times }
}
const NO_ROOM = 'net::ERR_NO_BUFFER_SPACE'

test('a page that lost a file as the machine had no room is asked for again', async () => {
  for (const whole of [false, true]) for (const how of /** @type {const} */ (['goto', 'reload'])) {
    const { page, times } = pageThatLoses([NO_ROOM], whole)
    assert.equal(await page[how]('http://127.0.0.1/'), 'came')
    assert.equal(times(), 2, `${how}, ${whole ? 'the page' : 'a file'}`)
  }
})

test('any other failure is not hidden by asking again, and one that stays is told', async () => {
  const refused = pageThatLoses(['net::ERR_CONNECTION_REFUSED'])
  await refused.page.goto('http://127.0.0.1/')
  assert.equal(refused.times(), 1)
  const gone = pageThatLoses(['net::ERR_CONNECTION_REFUSED'], true)
  await assert.rejects(gone.page.goto('http://127.0.0.1/'), /REFUSED/)
  assert.equal(gone.times(), 1)
  const never = pageThatLoses([NO_ROOM, NO_ROOM, NO_ROOM, NO_ROOM])
  await never.page.goto('http://127.0.0.1/')
  assert.equal(never.times(), 3)
  await assert.rejects(never.page.waitForFunction('it begins', { timeout: 100 }), /no room to bring http:\/\/127\.0\.0\.1\/src\/a\.js/)
  assert.ok(ofTheMachine(`Failed to load resource: ${NO_ROOM}`))
  assert.ok(!ofTheMachine('Failed to load resource: net::ERR_CONNECTION_REFUSED'))
})
