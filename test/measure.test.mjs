import assert from 'node:assert/strict'
import { readFile, readdir } from 'node:fs/promises'
import { test } from 'node:test'
import config from '../web/data/measure.json' with { type: 'json' }
import { CHOICE, FACTS, allowed, bucket, choose, counts, teller } from '../web/app/measure.js'
import { holds } from '../web/app/watch.js'

/** A window with a counter that keeps what would leave: it fills in the page's title and address as Umami does, from a page where something is playing. @param {object} [navigator] */
const windowWith = (navigator = {}, zone = /** @type {string | undefined} */ ('America/Asuncion'), saved = /** @type {Record<string, string>} */ ({})) => {
  /** @type {[string, any][]} */
  const got = []
  /** @type {any[]} */
  const sent = []
  const filled = { title: 'letter to mum', url: '/?q=letter%20to%20mum#My Album.flac' }
  const track = (/** @type {(page: object) => any} */ make) => {
    const out = make(filled)
    sent.push(out)
    got.push([out.name, out.data])
  }
  const kept = new Map(Object.entries(saved))
  /** Scripts the page asked for. @type {any[]} */
  const loaded = []
  const w = {
    navigator: { language: 'es-PY', ...navigator }, parent: /** @type {any} */ (undefined), umami: { track },
    location: { pathname: '/', search: '', hash: '', href: 'https://shelfworn.dev/' },
    history: { state: null, replaceState: () => {} },
    localStorage: { getItem: (/** @type {string} */ k) => kept.get(k) ?? null, setItem: (/** @type {string} */ k, /** @type {string} */ v) => kept.set(k, v) },
    Intl: { DateTimeFormat: () => ({ resolvedOptions: () => ({ timeZone: zone }) }) },
    document: { createElement: () => ({ setAttribute: () => {}, addEventListener: () => {} }), head: { append: (/** @type {any} */ e) => loaded.push(e) } }
  }
  w.parent = w
  return { w, got, sent, loaded }
}
const on = { ...config, on: true }
const PERSONAL = ['My Album.flac', 'Don Quijote - scan.pdf', 'C:\\Users\\ana\\Music', '/home/ana/Comics', 'Ana’s shelf', 'letter to mum']

test('while its settings say off, the site counts nothing', () => {
  const { w, got, loaded } = windowWith()
  const { tell, start } = teller({ ...config, on: false }, w)
  start('0.0.0')
  tell('door')
  assert.deepEqual(got, [])
  assert.deepEqual(loaded, [])
})

test('no fact carries the name of a file, a title or anything a person typed', () => {
  const { w, got, sent } = windowWith()
  const { tell } = teller(on, w)
  for (const said of PERSONAL) {
    tell(said)
    for (const fact of Object.keys(FACTS)) {
      tell(fact, { name: said, title: said, file: said, folder: said, query: said })
      tell(fact, Object.fromEntries(Object.keys(FACTS[fact]).map((key) => [key, said])))
    }
  }
  const told = JSON.stringify(sent)
  assert.ok(!told.includes('My%20Album'), 'the address carried what was after it')
  for (const said of PERSONAL) assert.ok(!told.includes(JSON.stringify(said).slice(1, -1)), `${said} was told`)
  for (const [fact, words] of got) {
    assert.ok(Object.hasOwn(FACTS, fact), fact)
    for (const [key, word] of Object.entries(words)) assert.ok(FACTS[fact][key].includes(word), `${fact}.${key}`)
  }
})

test('a browser that asks not to be followed starts off, and then the switch of the person wins, on or off', () => {
  for (const navigator of [{ doNotTrack: '1' }, { globalPrivacyControl: true }]) {
    for (const [zone, saved, counted] of /** @type {const} */ ([
      ['America/Asuncion', undefined, false], ['America/Asuncion', 'on', true], ['America/Asuncion', 'off', false],
      ['Europe/Madrid', undefined, false], ['Europe/Madrid', 'on', true]
    ])) {
      const { w, got, loaded } = windowWith(navigator, zone, saved ? { [CHOICE]: saved } : {})
      const { tell, start } = teller(on, w)
      start('0.0.0')
      tell('door')
      const where = `${JSON.stringify(navigator)} ${zone} ${saved}`
      assert.equal(counts(w), counted, where)
      assert.equal(loaded.length, counted ? 1 : 0, `${where}: the counting script`)
      assert.equal(got.length, counted ? 1 : 0, `${where}: what was told`)
    }
    const turned = windowWith(navigator)
    choose(turned.w, true)
    assert.equal(counts(turned.w), true)
    choose(turned.w, false)
    assert.equal(counts(turned.w), false)
  }
})

test('how many there are is told in ranges', () => {
  assert.deepEqual([0, 1, 10, 11, 100, 101, 1000, 1001].map(bucket), ['0', '1-10', '1-10', '11-100', '11-100', '101-1000', '101-1000', '1000+'])
  assert.deepEqual(allowed('folder', { did: 'nothing' }), { did: 'nothing' })
  assert.deepEqual(allowed('folder_holds', { discs: 12 }), {})
  assert.equal(typeof holds, 'function')
})

test('every fact the pages tell is in the list', async () => {
  for (const folder of ['web/app', 'web/mine']) {
    for (const name of (await readdir(new URL(`../${folder}`, import.meta.url))).filter((n) => n.endsWith('.js'))) {
      const code = await readFile(new URL(`../${folder}/${name}`, import.meta.url), 'utf8')
      for (const [, fact] of code.matchAll(/\btell\('([^']+)'/g)) assert.ok(Object.hasOwn(FACTS, fact), `${name} tells ${fact}`)
    }
  }
})

test('in Europe, and where the place is not told, nothing is counted nor asked for until turned on', () => {
  /** @type {[string | undefined, string, boolean][]} */
  const places = [
    ['Europe/Madrid', 'es-ES', false], ['Europe/London', 'en-GB', false], ['UTC', 'en-US', false], [undefined, 'en-US', false],
    ['America/Asuncion', 'es-PY', true], ['America/Asuncion', 'es-419', true], ['America/Asuncion', 'es', true], ['America/Asuncion', 'es-ES', false],
    ['Atlantic/Canary', 'es', false], ['Asia/Seoul', 'ko', false], ['Asia/Shanghai', 'zh', false], ['Asia/Tokyo', 'zh-Hans-CN', false], ['Asia/Tokyo', 'ja-JP', true],
    ['America/Toronto', 'en-US', false], ['Canada/Pacific', 'en-US', false], ['America/New_York', 'fr-CA', false], ['America/New_York', 'en-US', true], ['Atlantic/Jan_Mayen', 'en-US', false], ['Asia/Tokyo', 'es-EA', false]
  ]
  for (const [zone, language, counted] of places) {
    const { w, got, loaded } = windowWith({ language }, undefined, {})
    w.Intl = { DateTimeFormat: () => ({ resolvedOptions: () => ({ timeZone: zone }) }) }
    const { tell, start } = teller(on, w)
    start('0.0.0')
    tell('door')
    assert.equal(counts(w), counted, `${zone} ${language}`)
    assert.equal(loaded.length, counted ? 1 : 0, `${zone}: the counting script`)
    assert.equal(got.length, counted ? 1 : 0, `${zone}: what was told`)
  }
})

test('what the person chose wins over the place, both ways', () => {
  const inMadrid = windowWith({ language: 'es-ES' }, 'Europe/Madrid', { [CHOICE]: 'on' })
  assert.equal(counts(inMadrid.w), true)
  const inAsuncion = windowWith({}, 'America/Asuncion', { [CHOICE]: 'off' })
  teller(on, inAsuncion.w).start('0.0.0')
  assert.equal(counts(inAsuncion.w), false)
  assert.deepEqual(inAsuncion.loaded, [])
  choose(inAsuncion.w, true)
  assert.equal(counts(inAsuncion.w), true)
})

// The pages say what the program sends, which holds for the version docs/privacy.md describes. A change there fails here
// until the pages are changed with it.
test('what the privacy pages say of the program is what docs/privacy.md says of it', async () => {
  const read = (/** @type {string} */ file) => readFile(new URL(`../${file}`, import.meta.url), 'utf8')
  const doc = await read('docs/privacy.md')
  const version = /This describes Shelfworn (\d+\.\d+\.\d+)/.exec(doc)?.[1]
  assert.ok(version, 'docs/privacy.md says which version it describes')
  assert.match(doc, /It sends anonymous \[telemetry\]\(#telemetry\) unless you turn it off, and in some places it starts off\./)
  // What is published says that the site counts while the settings say so, and not otherwise.
  assert.equal(doc.includes('## What the site counts'), config.on, 'docs/privacy.md goes with web/data/measure.json')
  assert.ok((await read('web/privacy.html')).includes(`From version ${version}, the program for Windows and Android sends telemetry unless you turn it off, and in some places it starts off.`))
  assert.ok((await read('web/privacy.es.html')).includes(`Desde la versión ${version}, el programa para Windows y Android envía telemetría salvo que la apagues, y en algunos lugares viene apagada.`))
})

// The day is written when the version goes out. Until then it is a blank that is seen here, and once package.json has that
// version nothing passes with it: neither its branch, nor main, nor the tag.
test('docs/privacy.md says since when it holds', async (t) => {
  const [doc, { version }] = await Promise.all(['docs/privacy.md', 'package.json'].map((file) => readFile(new URL(`../${file}`, import.meta.url), 'utf8'))).then(([doc, about]) => [doc, JSON.parse(about)])
  const blank = /\[NEED[^\]]*\]/.exec(doc)?.[0]
  if (blank && !doc.includes(`This describes Shelfworn ${version} `)) return t.skip(`still to be written in docs/privacy.md, with the version: ${blank}`)
  assert.equal(blank, undefined, 'docs/privacy.md has a blank, and this is the version it speaks of')
})
