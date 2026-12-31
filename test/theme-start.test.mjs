// The first picture of the page, in public/theme-start.js: a new installation is light, and nobody who had it sees a change.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { runInNewContext } from 'node:vm'
import { themeFrom } from '../src/theme.js'

const [script, page] = await Promise.all(['public/theme-start.js', 'public/index.html'].map((file) => readFile(new URL(`../${file}`, import.meta.url), 'utf8')))
const first = /theme-start\.js" data-first="(\w+)"/.exec(page)?.[1]

/**
 * One start of the page: how it is seen, and what is kept after.
 * @param {Record<string, string> | null} kept null where nothing can be @param {{ said?: string | null, day?: boolean, first?: string, usual?: string }} [how] `said`: by the program for Windows; `day`: the system is light; `usual`: what the page says of itself, as the site does
 */
function start(kept, how = {}) {
  const storage = kept && { getItem: (/** @type {string} */ key) => kept[key] ?? null, setItem: (/** @type {string} */ key, /** @type {string} */ value) => void (kept[key] = value), get length() { return Object.keys(kept).length } }
  /** @type {Record<string, string>} */
  const root = how.usual ? { usual: how.usual } : {}
  const world = {
    document: { currentScript: { dataset: { first: 'first' in how ? how.first : first } }, documentElement: { dataset: root }, querySelector: () => null },
    matchMedia: () => ({ matches: how.day ?? false }), window: 'said' in how ? { shelfworn: { theme: how.said } } : {},
    get localStorage() { if (!storage) throw new Error('nothing can be kept'); return storage }
  }
  runInNewContext(script, world)
  return { light: root.theme === 'light', theme: themeFrom(kept?.theme) }
}

test('a new installation is light from its first picture, and stays so', () => {
  /** @type {Record<string, string>} */
  const kept = {}
  assert.deepEqual(start(kept), { light: true, theme: 'light' })
  kept.seen = '1'
  assert.deepEqual(start(kept), { light: true, theme: 'light' })
  assert.deepEqual(start({}, { said: 'light' }), { light: true, theme: 'light' }, 'in Windows')
})

test('who had it and never chose a theme goes on in the dark', () => {
  for (const day of [true, false]) {
    const kept = { seen: '1', volume: '0.8' }
    assert.deepEqual(start(kept, { day }), { light: false, theme: 'dark' })
    assert.deepEqual(kept, { seen: '1', volume: '0.8' }, 'nothing is chosen for them')
    assert.deepEqual(start({}, { day, said: null }), { light: false, theme: 'dark' }, 'in Windows, also when the page has nothing kept')
  }
})

test('who had chosen one has the same', () => {
  for (const said of [undefined, null, 'light', 'dark']) {
    const how = said === undefined ? {} : { said }
    assert.deepEqual(start({ theme: 'dark' }, how), { light: false, theme: 'dark' })
    assert.deepEqual(start({ theme: 'light' }, how), { light: true, theme: 'light' })
    for (const day of [true, false]) assert.deepEqual(start({ theme: 'system' }, { ...how, day }), { light: day, theme: 'system' })
  }
  assert.deepEqual(start({}, { said: 'dark' }), { light: false, theme: 'dark' }, 'the page lost what it kept, and Windows has it')
})

test('the site says light: light for who never chose, and nothing is kept for them', () => {
  const kept = { seen: '1' }
  assert.equal(start(kept, { first: undefined, usual: 'light' }).light, true)
  assert.deepEqual(kept, { seen: '1' })
  assert.equal(start(null, { first: undefined, usual: 'light' }).light, true, 'also where nothing can be kept')
  assert.equal(start({ theme: 'dark' }, { first: undefined, usual: 'light' }).light, false)
})

test('where nothing can be kept, and on a page that says nothing, it is as it was', () => {
  assert.equal(start(null).light, false)
  assert.equal(start({}, { first: undefined }).light, false)
})
