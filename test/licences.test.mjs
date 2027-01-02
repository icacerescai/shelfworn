// What others made goes with their words: android/web/notices.mjs has the list, and the APK and the site are not built without them.
import assert from 'node:assert/strict'
import { readdir, readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { OTHERS, textsOf, unnamed } from '../android/web/notices.mjs'

const read = (/** @type {string} */ path) => readFile(new URL(`../${path}`, import.meta.url), 'utf8')

test('a library, a font or a compiled piece that nobody named is told', () => {
  const ours = ['src/main.js', 'mine/0A1B2C3D/src/main.js', 'models/case.glb', 'paper/soft.mp3']
  const known = ['schibsted-grotesk.C254P6SZ.woff2', 'node_modules/three/build/three.core.js', 'static/font/inter-cyrillic.0A1B2C3D.woff2', 'mine/0A1B2C3D/vendor/pdfjs/cmaps/H.bcmap', 'vendor/pdfjs/build/pdf.min.0A1B2C3D.mjs', 'server/library/comics/vendor/shelfworn-archive.mjs']
  const others = ['node_modules/three-other/index.js', 'font/another.woff2', 'vendor/pdfjs/wasm/quickjs-eval.wasm', 'vendor/new/thing.js', 'vendor/pdfjs/standard_fonts/Another.ttf']
  assert.deepEqual(unnamed([...ours, ...known, ...others]), others)
})

test('every licence that is kept is given, and what it is of is in docs/licences.md', async () => {
  const given = new Set(OTHERS.map(([, file]) => file))
  // These two are of the Android libraries, which only the APK has.
  const kept = (await readdir(new URL('../licenses/', import.meta.url))).filter((name) => !/^(?:apache-2\.0|checker-qual)\.txt$/.test(name)).map((name) => `licenses/${name}`)
  const fonts = (await readdir(new URL('../public/font/', import.meta.url))).filter((name) => name.endsWith('.txt')).map((name) => `public/font/${name}`)
  for (const file of [...kept, ...fonts]) assert.ok(given.has(file), file)
  const docs = (await read('docs/licences.md')).toLowerCase()
  for (const [name] of OTHERS) assert.ok(docs.includes(name.split(/[ ,]/)[0].toLowerCase()), name)
  const texts = await textsOf(OTHERS)
  for (const [name] of OTHERS) assert.ok(texts.includes(`\n${name}\n`), name)
})

test('every recording is in the credits of the site', async () => {
  const ids = (/** @type {string} */ text) => new Set([...text.matchAll(/freesound\.org\/(?:s|people\/[^/]+\/sounds)\/(\d+)/g)].map(([, id]) => id))
  const used = ids(await read('docs/licences.md'))
  const cut = /const OF = \{([^}]+)\}/.exec(await read('tools/reader/sounds.mjs'))?.[1].match(/\d+(?=:)/g) ?? []
  assert.ok(cut.length > 3 && cut.every((id) => used.has(id)), 'one is not in docs/licences.md')
  const credits = ids(await read('web/CREDITS.md'))
  assert.deepEqual([...used].filter((id) => !credits.has(id)), [])
})
