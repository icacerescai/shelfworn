import assert from 'node:assert/strict'
import { test } from 'node:test'
import { waitFromOutside } from '../tools/browser.mjs'

/** A page that only answers whether what is waited for has come. @param {() => boolean | Promise<boolean>} come */
function pageThat(come) {
  const page = /** @type {any} */ ({ setDefaultNavigationTimeout() {}, goto: async () => null, reload: async () => null, evaluate: async () => come(), evaluateOnNewDocument: async () => {} })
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
