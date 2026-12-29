// What is said while a volume is unpacked: only for as long as the page that is looked at is not there.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { openBookReader } from '../src/book-open.js'

test('that a volume is being unpacked is said while its page is missing, and never over one that is there', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] })
  t.mock.method(globalThis, 'fetch', (/** @type {string} */ url) => (url.startsWith('/api/comic-progress/') ? Promise.resolve(Response.json({ busy: true, fraction: 0.4 })) : new Promise(() => {})))
  const after = async (/** @type {number} */ ms) => {
    for (let gone = 0; gone < ms; gone += 50) {
      t.mock.timers.tick(50)
      for (let i = 0; i < 10; i++) await null
      await new Promise((resolve) => setImmediate(resolve))
    }
  }
  /** @type {string | null} */
  let said = null
  let there = false
  /** @type {(id: string, n: number) => Promise<unknown>} */
  let picture = async () => null
  const how = /** @type {any} */ ({
    volume: { id: 'made-up', mode: 'pages', pages: 20 }, file: null, options: { language: 'en' }, closed() {},
    says: (/** @type {string | null} */ text) => { said = text },
    openPages: (/** @type {any} */ options) => {
      picture = options.picture
      void picture('made-up', 0) // the reader asks for its pages as it opens
      return { there: () => there }
    }
  })
  await openBookReader(how)
  void picture('made-up', 1)
  await after(700)
  assert.equal(said, 'Unpacking volume… 40%')
  there = true // it came, and those after it have not
  await after(300)
  assert.equal(said, null, 'it stays over a page that is there')
  await after(2000)
  assert.equal(said, null, 'it comes over a page that is there')
  there = false // turned to one that has not come
  await after(300)
  assert.equal(said, 'Unpacking volume… 40%')
})
