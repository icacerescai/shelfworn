import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { WORDS as PHONE } from '../android/web/words.js'
import { WORDS } from '../src/words.js'

/** Minimal DOM stub sufficient to load and exercise src/library.js in Node. */
function installDom() {
  /** @type {Map<string, any>} */
  const byId = new Map()
  /** @param {string} tag @param {string} [id] */
  const makeEl = (tag, id = '') => {
    /** @type {Map<string, Function[]>} */
    const listeners = new Map()
    const classes = new Set()
    /** @type {any} */
    const el = {
      tagName: tag.toUpperCase(),
      id,
      hidden: false,
      disabled: false,
      checked: false,
      open: false,
      value: '',
      placeholder: '',
      textContent: '',
      dataset: {},
      children: /** @type {any[]} */ ([]),
      attributes: new Map(),
      classList: {
        toggle(/** @type {string} */ c, /** @type {boolean} */ force) {
          if (force === undefined ? !classes.has(c) : force) classes.add(c)
          else classes.delete(c)
        },
        contains: (/** @type {string} */ c) => classes.has(c)
      },
      addEventListener(/** @type {string} */ type, /** @type {Function} */ fn) {
        listeners.set(type, [...(listeners.get(type) ?? []), fn])
      },
      dispatchEvent(/** @type {any} */ ev) {
        for (const fn of listeners.get(ev.type) ?? []) fn(ev)
        return true
      },
      click() {
        for (const fn of listeners.get('click') ?? []) fn({ target: el, detail: 1, preventDefault() {} })
      },
      setAttribute(/** @type {string} */ k, /** @type {string} */ v) {
        this.attributes.set(k, v)
      },
      getAttribute(/** @type {string} */ k) {
        return this.attributes.get(k) ?? null
      },
      removeAttribute(/** @type {string} */ k) {
        this.attributes.delete(k)
      },
      toggleAttribute(/** @type {string} */ k, /** @type {boolean} */ force) {
        const on = force === undefined ? !this.attributes.has(k) : Boolean(force)
        if (on) this.attributes.set(k, '')
        else this.attributes.delete(k)
        if (k === 'disabled') this.disabled = on
        return on
      },
      append(/** @type {any[]} */ ...nodes) {
        for (const node of nodes) if (node && typeof node === 'object') node.remove = () => this.children.splice(this.children.indexOf(node), 1)
        this.children.push(...nodes)
      },
      replaceChildren(/** @type {any[]} */ ...nodes) {
        this.children = [...nodes]
      },
      querySelectorAll: () => [],
      querySelector: () => null,
      getClientRects: () => [],
      getBoundingClientRect: () => ({ left: 0, right: 100, top: 0, bottom: 100 }),
      showModal() { this.open = true },
      close() { this.open = false; this.dispatchEvent({ type: 'close' }) },
      focus() {}
    }
    if (id) byId.set(id, el)
    return el
  }

  for (const [id, tag] of [
    ['music', 'dialog'], ['path', 'input'], ['online', 'input'], ['first-languages', 'p'], ['first-themes', 'p'],
    ['music-says', 'p'], ['music-begin', 'p'], ['folders', 'ul'], ['choose', 'button'], ['browse', 'button'],
    ['again', 'button'], ['done', 'button'], ['reading', 'progress'],
    ['asking', 'small'], ['browser', 'section'], ['browse-path', 'p'], ['browse-list', 'ul'],
    ['browse-add', 'button'], ['browse-close', 'button'], ['quit', 'button'], ['look-up-privacy', 'a'], ['add', 'form'],
    ['stuck', 'dialog'], ['stuck-says', 'p'], ['stuck-again', 'button'], ['stuck-leave', 'button'], ['music-retry', 'button'],
    ['music-title', 'h1'], ['one-by-one', 'details'], ['write', 'form'], ['lookups', 'section'],
    ...['music', 'comics', 'books'].flatMap((what) => [[`from-${what}`, 'small'], [`pick-${what}`, 'button']])
  ]) makeEl(tag, id)

  const g = /** @type {any} */ (globalThis)
  g.HTMLButtonElement = class {}
  g.HTMLInputElement = class {}
  g.HTMLElement = class {}
  g.Event = class { constructor(/** @type {string} */ type) { this.type = type } }
  g.window = { shelfworn: { quit() {} } }
  g.location = { reload() {} }
  g.requestAnimationFrame = () => 0
  g.document = {
    documentElement: { lang: 'en' },
    body: makeEl('body'),
    activeElement: null,
    getElementById: (/** @type {string} */ id) => byId.get(id),
    createElement: (/** @type {string} */ tag) => makeEl(tag),
    querySelector: () => null
  }
  return byId
}

const byId = installDom()
let reloads = 0
/** @type {Map<string, string>} */
const store = new Map()
Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: (/** @type {string} */ k) => store.get(k) ?? null, setItem: (/** @type {string} */ k, /** @type {string} */ v) => store.set(k, v) } })
;/** @type {any} */ (globalThis).location = { reload() { reloads++ } }

/**
 * A server with made-up folders, as the real one answers. `has`: what there is in each; `lost`: folders nobody can go into; `reads`: how many
 * times it is asked while it reads. @param {{ music?: string[], comics?: string[], only?: Record<string, string>, has?: Record<string, { discs?: number, volumes?: number, books?: number }>, lost?: string[], reads?: number, picks?: (string | null)[], version?: number, more?: object }} [how]
 */
function madeUp({ music = [], comics = [], only, has = {}, lost = [], reads = 0, picks = [], version = 1, more = {} } = {}) {
  /** @type {[string, any][]} */
  const asked = []
  const it = { music, comics, only, has, lost, version, asked, left: 0, volumes: 1 }
  const phase = (/** @type {string[]} */ of) => (it.left > 0 ? 'reading' : of.length ? 'ready' : 'new')
  const sum = (/** @type {string[]} */ of, /** @type {'discs' | 'volumes'} */ what) => of.reduce((n, path) => n + (it.has[path]?.[what] ?? 0), 0)
  const troubled = (/** @type {string} */ path, /** @type {unknown} */ some) => (it.lost.includes(path) ? 'away' : some ? null : 'empty')
  const going = { ...(reads ? { reading: { read: 2, total: 10 } } : {}) }
  const begin = () => void ([it.left, it.version] = [reads, it.version + 1])
  globalThis.fetch = /** @type {any} */ (async (/** @type {string} */ url, /** @type {any} */ init) => {
    const said = JSON.parse(init?.body ?? '{}')
    if (!['/api/library', '/api/comics'].includes(url)) it.asked.push([url, said])
    if (url === '/api/library/choose') return new Response(JSON.stringify({ path: picks.shift() ?? null }))
    if (url === '/api/library/folders') { it.music = said.folders; begin() }
    if (url === '/api/comics/folders') { [it.comics, it.only] = [said.folders, said.only]; begin(); it.volumes++ }
    if (url === '/api/library/refresh') it.left = reads
    if (url.startsWith('/api/comics')) {
      return new Response(JSON.stringify({ phase: phase(it.comics), read: 0, total: 0, volumes: sum(it.comics, 'volumes'), version: it.volumes, recovering: /** @type {any} */ (more).recovering, only: it.only,
        folders: it.comics.map((path) => ({ path, trouble: troubled(path, it.has[path]?.volumes || it.has[path]?.discs), others: 0, broken: 0, cloud: 0, ...it.has[path] })) }))
    }
    const status = { phase: phase(it.music), files: 0, read: 0, total: 0, discs: sum(it.music, 'discs'), version: it.version, online: false, asking: 0, ...more,
      folders: it.music.map((path) => ({ path, trouble: troubled(path, it.has[path]?.discs), closed: 0, discs: it.has[path]?.discs ?? 0, ...(it.left > 0 ? going : {}) })) }
    if (url === '/api/library' && it.left > 0) it.left--
    return new Response(JSON.stringify(status))
  })
  return it
}
const saved = (/** @type {ReturnType<typeof madeUp>} */ it) => it.asked.filter(([url]) => url.endsWith('/folders')).map(([url, { folders, only }]) => [url, folders, ...(only && Object.keys(only).length ? [only] : [])])
const $ = (/** @type {string} */ id) => byId.get(id)
/** @returns {{ box: any, path: string, says: string, wrong: boolean, again: any }[]} */
const lines = () => $('folders').children.map((/** @type {any} */ { children: [label, again] }) => ({ box: label.children[0], path: label.children[1].children.map((/** @type {any} */ part) => part.textContent).join(''), says: label.children[2].textContent, wrong: label.children[2].classList.contains('wrong'), again }))
const later = (ms = 30) => new Promise((resolve) => setTimeout(resolve, ms))
const { openCollection } = await import('../src/library.js')
/** @param {number | null} version @param {any} [inside] */
async function opened(version, inside) {
  $('music').close()
  reloads = 0
  store.clear()
  await openCollection(WORDS.en, version, inside)
}

test('what was asked and failed is said, with Retry, and nothing is left shut', async (t) => {
  /** @type {unknown[]} */
  const unhandled = []
  const onRejection = (/** @type {unknown} */ err) => unhandled.push(err)
  process.on('unhandledRejection', onRejection)
  t.after(() => process.off('unhandledRejection', onRejection))
  madeUp({ music: ['D:\\Music'], has: { 'D:\\Music': { discs: 1 } } })
  await opened(1)
  const answers = globalThis.fetch
  const down = () => { globalThis.fetch = /** @type {any} */ (async () => new Response(null, { status: 500 })) }
  down()
  $('online').checked = true
  $('online').dispatchEvent({ type: 'change' })
  await later()
  assert.equal($('online').checked, false)
  assert.equal($('music-says').textContent, WORDS.en.failed_choice)
  $('done').click()
  await later()
  assert.deepEqual([$('done').disabled, $('music-says').textContent], [false, WORDS.en.failed_reading])
  $('choose').click()
  await later()
  assert.deepEqual([$('choose').disabled, $('music-says').textContent], [false, WORDS.en.failed_picker])
  assert.equal($('one-by-one').open, true, 'where a folder can be written is seen')
  $('again').click()
  await later()
  assert.deepEqual([$('again').getAttribute('aria-disabled'), $('music-says').textContent, $('music-retry').hidden], ['false', WORDS.en.failed_scanning, false])
  // Retry asks for the same again, and what failed goes with it.
  globalThis.fetch = answers
  $('music-retry').click()
  await later()
  assert.deepEqual([$('music-says').textContent, $('music-retry').hidden], [WORDS.en.nothing_new, true])
  assert.deepEqual(unhandled, [])
})

test('the first time a folder is all there is to choose, and once there is something the collection is', async () => {
  const it = madeUp({ picks: ['D:\\Mixed'], has: { 'D:\\Mixed': { discs: 2, volumes: 5, books: 1 } }, reads: 1 })
  await opened(null)
  const main = () => [$('choose').classList.contains('main'), $('done').hidden, $('music').classList.contains('new')]
  assert.deepEqual([...main(), $('music-begin').hidden, $('quit').hidden, $('one-by-one').open], [true, true, true, false, false, false])
  $('choose').click()
  await later(500)
  assert.deepEqual(saved(it), [['/api/library/folders', ['D:\\Mixed']], ['/api/comics/folders', ['D:\\Mixed']]])
  assert.deepEqual(lines().map((l) => [l.path, l.says, l.wrong]), [['D:\\Mixed', '2 discs · 4 comics · 1 book', false]])
  assert.deepEqual([...main(), $('music-begin').hidden], [false, false, false, true])
  assert.equal(reloads, 0, 'nobody is taken away from the folders while choosing them')
  $('done').click()
  await later()
  assert.deepEqual([reloads, store.get('collection')], [1, 'all'])
})

// On a telephone the comics are looked at again when they are asked for over a minute after the last time, and Done asks.
test('a look that begins as Done is pressed ends first, and then the shelf comes by itself', async (t) => {
  const { shelfworn } = /** @type {any} */ (globalThis.window)
  shelfworn.inPage = true
  t.after(() => { delete shelfworn.inPage })
  const it = madeUp({ picks: ['D:\\Music'], has: { 'D:\\Music': { discs: 2 } } })
  await opened(null)
  $('choose').click()
  await later()
  assert.equal($('done').hidden, false)
  it.left = 2
  $('done').click()
  await later()
  assert.equal(reloads, 0, 'what it reads would begin again with the page')
  await later(900)
  assert.equal(reloads, 1)
})

test('an empty folder says so, and a folder is still what is wanted', async () => {
  madeUp({ picks: ['D:\\Empty'] })
  await opened(null)
  $('choose').click()
  await later()
  assert.deepEqual(lines().map((l) => [l.says, l.wrong]), [[WORDS.en.nothing_there, false]])
  assert.deepEqual([$('music-says').textContent, $('choose').classList.contains('main'), $('done').hidden, $('choose').textContent], [WORDS.en.no_music, true, true, WORDS.en.add_folder])
})

test('back from Android\'s window with no folder, it says which ones Android refuses, and only then', async () => {
  const answers = { 'on Android 11': { path: null, refuses: true }, 'on Android 10': { path: null, refuses: false }, 'on a PC': { path: null } }
  for (const [where, answer] of Object.entries(answers)) {
    madeUp()
    const rest = globalThis.fetch
    globalThis.fetch = /** @type {any} */ (async (/** @type {string} */ url, /** @type {any} */ init) => (url === '/api/library/choose' ? new Response(JSON.stringify(answer)) : rest(url, init)))
    $('music').close()
    const words = where === 'on a PC' ? WORDS.en : PHONE.en
    await openCollection(words, null)
    assert.equal($('music-says').textContent, '', `${where}, before`)
    $('choose').click()
    await later()
    assert.equal($('music-says').textContent, where === 'on Android 11' ? 'Android does not allow Download itself. Choose a folder inside it, or another one.' : '', where)
    assert.deepEqual([$('choose').disabled, $('music-retry').hidden], [false, true], where)
  }
  // With an empty folder chosen the first time there is still nothing to see; with a collection there is, and going back is only that.
  for (const [has, version, says] of /** @type {const} */ ([[{}, null, true], [{ '/Music': { discs: 1 } }, 1, false]])) {
    madeUp({ music: ['/Music'], has })
    const rest = globalThis.fetch
    globalThis.fetch = /** @type {any} */ (async (/** @type {string} */ url, /** @type {any} */ init) => (url === '/api/library/choose' ? new Response(JSON.stringify({ path: null, refuses: true })) : rest(url, init)))
    $('music').close()
    await openCollection(PHONE.en, version)
    $('choose').click()
    await later()
    assert.equal(/Download/.test($('music-says').textContent), says)
  }
})

/** What is said of where a kind comes from: a line for each folder. @param {string} what @returns {string[]} */
const pathsOf = (what) => $(`from-${what}`).children.map((/** @type {any} */ line) => line.children.map((/** @type {any} */ part) => part.textContent).join(''))

test('one by one there is a line for each folder, and the last folder of a long one is apart, to be always read', async () => {
  const long = 'D:\\Everything that was kept from the old house\\Comics and manga'
  madeUp({ music: ['D:\\M', long], has: { 'D:\\M': { discs: 1 }, [long]: { discs: 1 } } })
  await opened(1)
  assert.deepEqual(pathsOf('music'), ['D:\\M', long])
  assert.equal($('from-music').children[1].children[1].textContent, '\\Comics and manga')
})

test('the folders of before are there, each for what it was, and one more does not change them', async () => {
  const has = { 'D:\\Music': { discs: 3 }, 'E:\\Comics': { volumes: 4 }, 'F:\\New': { discs: 1 } }
  const it = madeUp({ music: ['D:\\Music'], comics: ['E:\\Comics'], has, picks: ['F:\\New'] })
  await opened(1)
  assert.deepEqual(lines().map((l) => [l.path, l.says]), [['D:\\Music', '3 discs'], ['E:\\Comics', '4 comics']])
  assert.deepEqual(['music', 'comics', 'books'].map((what) => pathsOf(what)), [['D:\\Music'], ['E:\\Comics'], ['E:\\Comics']])
  assert.deepEqual(saved(it), [], 'only looking asks for nothing')
  $('choose').click()
  await later()
  assert.deepEqual(saved(it), [['/api/library/folders', ['D:\\Music', 'F:\\New']], ['/api/comics/folders', ['E:\\Comics', 'F:\\New']]])
  assert.deepEqual(it.comics.includes('D:\\Music') || it.music.includes('E:\\Comics'), false)
})

test('one by one, a folder is only for what was asked', async () => {
  const it = madeUp({ music: ['D:\\Music'], has: { 'D:\\Music': { discs: 3 } }, picks: ['E:\\Novels', 'F:\\Songs'] })
  await opened(1)
  $('pick-books').click()
  await later()
  $('pick-music').click()
  await later()
  assert.deepEqual(saved(it), [['/api/comics/folders', ['E:\\Novels'], { 'E:\\Novels': 'book' }], ['/api/library/folders', ['D:\\Music', 'F:\\Songs']]])
  assert.deepEqual(lines().map((l) => [l.path, l.says]), [['D:\\Music', '3 discs'], ['E:\\Novels', WORDS.en.comics_empty], ['F:\\Songs', WORDS.en.folder_empty]], 'the last one chosen is the last')
})

test('one that is not there says so and is chosen again, for the same as before', async () => {
  const it = madeUp({ music: ['D:\\Music'], comics: ['E:\\Lost'], only: { 'E:\\Lost': 'comic' }, has: { 'D:\\Music': { discs: 3 }, 'G:\\Found': { volumes: 2 } }, lost: ['E:\\Lost'], picks: ['G:\\Found'] })
  await opened(1)
  assert.deepEqual(lines().map((l) => [l.says, l.wrong, l.again.hidden]), [['3 discs', false, true], [WORDS.en.folder_away, true, false]])
  lines()[1].again.click()
  await later()
  assert.deepEqual(saved(it), [['/api/comics/folders', ['G:\\Found'], { 'G:\\Found': 'comic' }]])
  assert.deepEqual(lines().map((l) => [l.path, l.says, l.again.hidden]), [['D:\\Music', '3 discs', true], ['G:\\Found', '2 comics', true]])
})

test('Refresh reads once, however many times it is pressed, and says so; the rest can be used meanwhile', async () => {
  const it = madeUp({ music: ['D:\\Music'], has: { 'D:\\Music': { discs: 3 } }, reads: 3 })
  await opened(1)
  $('again').click()
  $('again').click()
  await later(60)
  $('again').click()
  assert.deepEqual([$('music-says').textContent, $('reading').hidden, $('again').getAttribute('aria-disabled'), $('again').disabled], [WORDS.en.reading_folders, false, 'true', false])
  assert.deepEqual([lines()[0].says, $('choose').disabled, $('done').disabled], ['Reading 2 of 10 files', false, false])
  await later(1100)
  assert.deepEqual(it.asked.map(([url]) => url), ['/api/library/refresh', '/api/comics/refresh'])
  assert.deepEqual([$('music-says').textContent, $('reading').hidden, $('again').getAttribute('aria-disabled')], [WORDS.en.nothing_new, true, 'false'])
})

test('a folder that is there already, chosen once more, is read again', async () => {
  const it = madeUp({ music: ['D:\\Music'], comics: ['D:\\Music'], has: { 'D:\\Music': { discs: 3 } }, picks: ['D:\\Music'] })
  await opened(1)
  $('choose').click()
  await later()
  assert.deepEqual([lines().length, it.asked.map(([url]) => url)], [1, ['/api/library/choose', '/api/library/refresh', '/api/comics/refresh']])
})

test('one that is unticked goes only on the way to the collection', async () => {
  const it = madeUp({ music: ['D:\\Music', 'D:\\Old'], comics: ['D:\\Old'], has: { 'D:\\Music': { discs: 3 }, 'D:\\Old': { discs: 1 } } })
  await opened(1)
  const untick = (/** @type {number} */ i, on = false) => { lines()[i].box.checked = on; lines()[i].box.dispatchEvent({ type: 'change' }) }
  untick(1)
  assert.deepEqual([saved(it), lines().length], [[], 2])
  untick(0)
  assert.equal($('done').disabled, true, 'with none left there is nothing to see')
  untick(0, true)
  $('done').click()
  await later()
  assert.deepEqual(saved(it), [['/api/library/folders', ['D:\\Music']], ['/api/comics/folders', []]])
  assert.equal(reloads, 1)
})

test('with nothing new it only closes, and the music goes on; with something new it starts again', async () => {
  const it = madeUp({ music: ['D:\\Music'], has: { 'D:\\Music': { discs: 3 } }, picks: ['D:\\New'] })
  let shelf = 0
  const inside = { put: (/** @type {any} */ dialog) => { dialog.open = true }, shown: () => shelf++ }
  await opened(1, inside)
  $('done').click()
  await later()
  assert.deepEqual([reloads, shelf, $('music').open, saved(it)], [0, 1, false, []])
  await opened(1, inside)
  $('choose').click()
  await later()
  $('done').click()
  await later()
  assert.deepEqual([reloads, shelf], [1, 1])
})

test('with the list of the comics lost, the folders of the music are for them too, once the person says so', async () => {
  const it = madeUp({ music: ['D:\\All'], has: { 'D:\\All': { discs: 3, volumes: 2 } }, more: { recovering: true } })
  await opened(null)
  $('done').click()
  await later()
  assert.deepEqual(saved(it), [['/api/library/folders', ['D:\\All']], ['/api/comics/folders', ['D:\\All']]])
})

test('after the list was damaged nothing is saved until the person goes on, seeing it whole', async () => {
  const it = madeUp({ comics: ['E:\\Comics'], has: { 'D:\\Music': { discs: 3 }, 'E:\\Comics': { volumes: 1 } }, picks: ['D:\\Music'], more: { recovering: true } })
  await opened(null)
  assert.equal($('music-says').textContent, WORDS.en.comics_recovered)
  $('choose').click()
  await later()
  assert.deepEqual([saved(it), lines().map((l) => l.path)], [[], ['E:\\Comics', 'D:\\Music']])
  $('done').click()
  await later()
  assert.deepEqual(saved(it), [['/api/library/folders', ['D:\\Music']], ['/api/comics/folders', ['E:\\Comics', 'D:\\Music']]])
  assert.ok(it.asked.filter(([url]) => url.endsWith('/folders')).every(([, said]) => said.recovered === true))
})

test('the program is left from the first panel only: later it is a page of Settings', async () => {
  madeUp({ music: ['D:\\Music'] })
  await opened(null)
  assert.equal($('quit').hidden, false, 'the first time there is nothing behind it')
  /** @type {any[]} */
  const put = []
  await opened(1, { put: (/** @type {any} */ dialog) => put.push(dialog), shown() {} })
  assert.equal($('quit').hidden, true)
  assert.deepEqual([put, $('music').open], [[$('music')], false], 'who asked for it says where it goes')
})

test('the panel names each service that docs/privacy.md names, and what goes to it', () => {
  const privacy = readFileSync(new URL('../docs/privacy.md', import.meta.url), 'utf8')
  for (const words of [WORDS.en, WORDS.es]) {
    const said = [words.look_up_discs, words.look_up_lyrics, words.look_up_all].join(' ')
    for (const who of ['MusicBrainz', 'Cover Art Archive', 'archive.org', 'LRCLIB']) assert.ok(privacy.includes(who) && said.includes(who), who)
    for (const what of [/artista?/, /t[ií]t(le|ulo)/, /[aá]lbum/, /how many tracks|cuántos temas/, /release ID|identificador de edición/, /how long|cuánto dura/, /IP/, /version|versión/]) assert.match(said, what)
  }
})

test('the panel says what is left, that it waits for a connection, and when all is done', async () => {
  const { lookupsSay } = await import('../src/library.js')
  const status = /** @type {any} */ ({ online: true, phase: 'ready', discs: 45, asking: 45, left: { names: 1, art: 44, lyrics: 45 }, lookups: 'going' })
  assert.equal(lookupsSay(WORDS.en, status), 'Still to look up: names and covers (1 disc), disc art (44 discs), lyrics (45 discs).')
  assert.equal(lookupsSay(WORDS.es, status), 'Falta buscar: nombres y tapas (1 disco), arte de los discos (44 discos), letras (45 discos).')
  assert.match(lookupsSay(WORDS.en, { ...status, lookups: 'waiting' }), /^No connection/)
  assert.match(lookupsSay(WORDS.es, { ...status, lookups: 'waiting' }), /^Sin conexión/)
  assert.match(lookupsSay(WORDS.en, { ...status, lookups: 'later' }), /tried again/)
  const art = { ...status, left: { names: 0, art: 44, lyrics: 0 }, lookups: 'busy' }
  assert.equal(lookupsSay(WORDS.en, art), 'MusicBrainz is busy. Still to look up: disc art (44 discs).')
  assert.equal(lookupsSay(WORDS.es, art), 'MusicBrainz está ocupado. Falta buscar: arte de los discos (44 discos).')
  assert.equal(lookupsSay(WORDS.en, { ...status, asking: 0 }), WORDS.en.asked_all)
  assert.equal(lookupsSay(WORDS.en, { ...status, online: false }), '')
  for (const words of [WORDS.en, WORDS.es]) for (const text of [words.look_up_discs, words.consent_detail]) assert.match(text, /disc art|arte de los discos/)
})

test('while the panel is open, what is left to look up moves by itself, and it stops asking once closed', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  byId.get('music').close()
  const status = { online: true, phase: 'ready', discs: 45, version: 1, folders: [{ path: 'D:\\Music' }], asking: 45, left: { names: 0, art: 45, lyrics: 0 }, lookups: 'going' }
  let polls = 0
  globalThis.fetch = /** @type {any} */ (async () => (polls++, new Response(JSON.stringify(status))))
    const settle = () => new Promise((resolve) => setImmediate(resolve))
  await openCollection(WORDS.en, 1)
  assert.equal(byId.get('asking').textContent, 'Still to look up: disc art (45 discs).')
  Object.assign(status, { asking: 44, left: { names: 0, art: 44, lyrics: 0 } })
  t.mock.timers.tick(2000)
  for (let i = 0; i < 5; i++) await settle()
  assert.equal(byId.get('asking').textContent, 'Still to look up: disc art (44 discs).')
  byId.get('music').close()
  const before = polls
  for (let i = 0; i < 4; i++) {
    t.mock.timers.tick(2000)
    await settle()
  }
  assert.equal(polls, before)
})

// A browser closes the panel at once and says so later: here the word comes when the test gives it.
test('the panel asked for again right after it closed opens, though the word that it closed comes later', async () => {
  const music = byId.get('music')
  const status = { online: false, phase: 'ready', discs: 1, version: 1, folders: [{ path: 'D:\\Music' }], asking: 0 }
  globalThis.fetch = /** @type {any} */ (async () => new Response(JSON.stringify(status)))
    await openCollection(WORDS.en, 1)
  assert.equal(music.open, true)
  music.open = false
  const again = openCollection(WORDS.en, 1)
  music.dispatchEvent({ type: 'close' })
  await again
  assert.equal(music.open, true)
  music.close()
})
