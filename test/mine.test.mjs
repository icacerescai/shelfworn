import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { WORDS } from '../src/words.js'
import { MINE } from '../web/mine/says.js'
import { HEADERS, policyFor } from '../web/tools/serve.mjs'

const POLICY = HEADERS['content-security-policy']
const holes = (/** @type {string} */ text) => [...text.matchAll(/\{\w+\}/g)].map(String).sort()

test('a person\'s own shelf says the same in every language, with the same things to fill in', () => {
  assert.deepEqual(Object.keys(MINE.es), Object.keys(MINE.en))
  for (const [key, en] of Object.entries(MINE.en)) if (typeof en === 'string') assert.deepEqual(holes(/** @type {any} */ (MINE.es)[key]), holes(en), key)
  for (const lang of /** @type {const} */ (['en', 'es', 'ja'])) for (const [key, text] of Object.entries(MINE[lang].app)) {
    assert.ok(key in WORDS[lang], `the app no longer says ${key}`)
    assert.deepEqual(holes(text), holes(MINE.en.app[/** @type {keyof typeof MINE.en.app} */ (key)]), key)
  }
})

test('only the page of a person\'s own shelf has a policy of its own, and none lets it speak to another site', () => {
  for (const path of ['/', '/es/', '/ja/', '/index.html', '/api/albums', '/mine/x', '/mine/ABCD1234/src/main.js', '/other/app.html', '/library.js']) assert.equal(policyFor(path), POLICY, path)
  for (const path of ['/mine/', '/es/mine/', '/ja/mine/', '/mine/ABCD1234/app.html', '/mine/ABCD1234/library.js', '/mine/ABCD1234/vendor/pdfjs/build/pdf.worker.min.mjs']) {
    assert.notEqual(policyFor(path), POLICY, path)
    assert.ok(policyFor(path).includes("connect-src 'self';"), path)
    assert.doesNotMatch(policyFor(path), /https?:|\*|'unsafe-eval'/, path)
  }
})

test('the rules for Caddy are the ones it was tried with', async () => {
  const notes = await readFile(new URL('../web/README.md', import.meta.url), 'utf8')
  for (const path of ['/mine/', '/mine/ABCD1234/app.html', '/mine/ABCD1234/library.js']) assert.ok(notes.includes(`Content-Security-Policy "${policyFor(path)}"`), path)
})
