import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { runInNewContext } from 'node:vm'
import { RESOLVERS } from '../android/web/build.mjs'

test('a WebView of before Chrome 119 has what pdf.js calls, and a newer one keeps its own', async () => {
  const older = await runInNewContext(`delete Promise.withResolvers; ${RESOLVERS} (async () => {
    const [good, bad] = [Promise.withResolvers(), Promise.withResolvers()]
    good.resolve('page'); bad.reject('lost')
    return [await good.promise, await bad.promise.catch((why) => why)].join()
  })()`)
  assert.equal(older, 'page,lost')
  assert.equal(runInNewContext(`const own = Promise.withResolvers; ${RESOLVERS} own === Promise.withResolvers`), true)
})

test('pdf.js still calls it: when it does not, or brings its own, ours can go', async () => {
  const text = await readFile(new URL('../node_modules/pdfjs-dist/legacy/build/pdf.min.mjs', import.meta.url), 'utf8')
  assert.match(text, /Promise\.withResolvers\(\)/)
})
