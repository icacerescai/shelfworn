// The site is the app with a few files changed for others (web/build.mjs, SEAMS). This fails when the two stop sharing:
// the menu gets a file of its own, a view of the app is not there, or one of those files no longer gives all the app's does.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

const read = (/** @type {string} */ file) => readFile(new URL(`../${file}`, import.meta.url), 'utf8')
const build = await read('web/build.mjs')
const SEAMS = Object.fromEntries([.../const SEAMS = \{(.*)\}/.exec(build)?.[1].matchAll(/'\.\/([^']+)': '([^']+)'/g) ?? []].map(([, app, site]) => [app, site]))
/** The names a file gives. @param {string} code */
const given = (code) => [
  ...[...code.matchAll(/^export (?:async )?(?:function\*?|const|let|class) (\w+)/gm)].map((m) => m[1]),
  ...[...code.matchAll(/^export \{([^}]*)\}/gm)].flatMap((m) => m[1].split(',').map((name) => name.trim().split(/\s+as\s+/).at(-1) ?? ''))
]

test('the menu and the views of the site are the app\'s', async () => {
  assert.ok(Object.keys(SEAMS).length > 5, 'web/build.mjs has no SEAMS as this looks for them')
  assert.equal(SEAMS['menu.js'], undefined, 'the site has a menu of its own again')
  assert.match(await read('web/app/engine/views.js'), /import \{ VIEWS as APP \} from '\.\.\/\.\.\/\.\.\/src\/views\/index\.js'/)
  // The pile is the entrance's own, and the only one that is not on the bar.
  assert.deepEqual([...(await read('web/app/site.css')).matchAll(/#views \[data-view='(\w+)'\]/g)].map((m) => m[1]), ['pile'])
})

/** What the site does not give, because nothing asks it for that there. A new name in the app fails here until it is given or listed. */
const NOT_THERE = { 'library.js': ['discs', 'lookupsSay'], 'signature.js': ['hold'], 'touches.js': ['loudnessOf'] }

test('what the site puts in the place of a file of the app gives all that the app\'s gives', async () => {
  for (const [app, site] of Object.entries(SEAMS)) {
    const code = await read(`web/app/engine/${site}`)
    if (new RegExp(`^export \\* from '[./]*/src/${app.replaceAll('.', '\\.')}'`, 'm').test(code)) continue // all of them, and some again
    const has = new Set([...given(code), ...NOT_THERE[/** @type {keyof typeof NOT_THERE} */ (site)] ?? []])
    assert.deepEqual(given(await read(`src/${app}`)).filter((name) => !has.has(name)), [], `web/app/engine/${site}`)
  }
})
