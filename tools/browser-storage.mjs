// Asking for a phone before the page is there reloads the blank document, which has no storage: the helper must not
// break on it.
//
//   node tools/browser-storage.mjs
import assert from 'node:assert/strict'
import { openPage } from './browser.mjs'
import { pretendCollection } from './pretend.mjs'

/** @type {string[]} */
const errors = []
const app = await openPage({
  width: 360, height: 800, gpu: false, collection: pretendCollection(1), first: true,
  before: async (page) => {
    page.on('pageerror', (e) => errors.push(String(e)))
    await page.setViewport({ width: 360, height: 800, isMobile: true, hasTouch: true })
  }
})
try {
  await new Promise((resolve) => setTimeout(resolve, 1000))
  assert.deepEqual(errors, [])
  console.log('ok: a phone asked for before the page produces no errors')
} finally {
  await app.close()
}
