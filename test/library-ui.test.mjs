import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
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
    ['music', 'dialog'], ['path', 'input'], ['online', 'input'], ['first-languages', 'p'],
    ['music-says', 'p'], ['folders', 'ul'], ['choose', 'button'], ['browse', 'button'],
    ['again', 'button'], ['done', 'button'], ['look', 'button'], ['reading', 'progress'],
    ['asking', 'small'], ['browser', 'section'], ['browse-path', 'p'], ['browse-list', 'ul'],
    ['browse-add', 'button'], ['browse-close', 'button'], ['quit', 'button'], ['look-up-privacy', 'a'], ['add', 'form'],
    ['stuck', 'dialog'], ['stuck-says', 'p'], ['stuck-again', 'button'], ['stuck-leave', 'button'], ['music-retry', 'button'],
    ['music-title', 'h1'], ['comics-part', 'section']
  ]) makeEl(tag, id)
  // As in index.html: the part for comics shows only when the page says there are comics.
  byId.get('comics-part').hidden = true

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
;/** @type {any} */ (globalThis).location = { reload() { reloads++ } }

test('folder dialog disables #browse and hides #browser while busy, and recovers cleanly on request errors', async (t) => {
  /** @type {unknown[]} */
  const unhandled = []
  const onRejection = (/** @type {unknown} */ err) => unhandled.push(err)
  process.on('unhandledRejection', onRejection)
  t.after(() => process.off('unhandledRejection', onRejection))

  /** @type {(url: string, init?: any) => Promise<any>} */
  let handler = async () => new Response(JSON.stringify({ phase: 'ready', folders: [{ path: 'D:\\Music' }], discs: 1, files: 1, read: 1, total: 1, version: 1, online: false, asking: 0 }))
  globalThis.fetch = /** @type {any} */ ((/** @type {string} */ url, /** @type {any} */ init) => handler(url, init))

  const { openMusic } = await import('../src/library.js')

  // 1. While scanning (busy), #browse must be disabled and #browser must be hidden.
  let pollCount = 0
  handler = async (url) => {
    if (url === '/api/library') {
      pollCount++
      if (pollCount <= 2) return new Response(JSON.stringify({ phase: 'reading', folders: [{ path: 'D:\\Music' }], discs: 0, files: 10, read: 2, total: 10, version: 1, online: false, asking: 0 }))
      if (pollCount === 3) return new Response(null, { status: 500 })
    }
    return new Response('{}')
  }
  byId.get('browser').hidden = false
  const opening = openMusic(WORDS.en, 1)
  await new Promise((r) => setTimeout(r, 20))
  assert.equal(byId.get('browse').disabled, true, '#browse must be disabled while scanning')
  assert.equal(byId.get('browser').hidden, true, '#browser must be hidden while scanning')
  // Wait for second poll (HTTP 500) inside follow(): must recover out of busy instead of deadlocking.
  await opening
  assert.equal(byId.get('choose').disabled, false, 'dialog recovers from busy after a failed poll')
  assert.equal(byId.get('browse').disabled, false)
  assert.equal(byId.get('reading').hidden, true)
  assert.equal(byId.get('music-says').textContent, WORDS.en.failed_reading)
  assert.equal(byId.get('music-retry').hidden, false, 'with what failed comes Retry')

  // 2. Online toggle failure must revert checkbox and show failed without unhandled rejection.
  handler = async () => new Response(null, { status: 500 })
  byId.get('online').checked = true
  byId.get('online').dispatchEvent({ type: 'change' })
  await new Promise((r) => setTimeout(r, 30))
  assert.equal(byId.get('online').checked, false, 'failed online toggle reverts checkbox')
  assert.equal(byId.get('music-says').textContent, WORDS.en.failed_choice)

  // 3. #done and #again failures say which it was, keep controls usable, and never reject unhandled.
  byId.get('music-says').textContent = ''
  byId.get('done').click()
  await new Promise((r) => setTimeout(r, 30))
  assert.equal(byId.get('done').disabled, false)
  assert.equal(byId.get('music-says').textContent, WORDS.en.failed_reading)

  byId.get('music-says').textContent = ''
  byId.get('again').click()
  await new Promise((r) => setTimeout(r, 30))
  assert.equal(byId.get('again').disabled, false)
  assert.equal(byId.get('music-says').textContent, WORDS.en.failed_scanning)

  // Retry asks for the same again, and what failed goes with it.
  /** @type {string[]} */
  const asked = []
  handler = async (url) => (asked.push(url), new Response(JSON.stringify({ phase: 'ready', folders: [{ path: 'D:\\Music' }], discs: 1, files: 1, read: 1, total: 1, version: 1, online: false, asking: 0 })))
  byId.get('music-retry').click()
  await new Promise((r) => setTimeout(r, 30))
  assert.equal(asked[0], '/api/library/refresh')
  assert.equal(byId.get('music-retry').hidden, true)
  assert.equal(byId.get('music-says').textContent, WORDS.en.nothing_new)

  assert.deepEqual(unhandled, [], `unhandled rejections: ${unhandled.join(', ')}`)
})

test('Music folders -> Show my collection does not reload or stop playback when nothing changed', async () => {
  reloads = 0
  byId.get('music').close()
  /** @type {string[]} */
  const calls = []
  let serverVersion = 1
  let serverPhase = 'ready'
  let serverDiscs = 3
  let serverFolders = [{ path: 'D:\\Music' }]
  globalThis.fetch = /** @type {any} */ (async (/** @type {string} */ url, /** @type {any} */ init) => {
    calls.push(url)
    if (url === '/api/library/find') return new Response(JSON.stringify([]))
    if (url === '/api/library/folders') {
      const { folders } = JSON.parse(init.body)
      serverFolders = folders.map((/** @type {string} */ p) => ({ path: p }))
      if (serverPhase === 'new') {
        serverPhase = 'ready'
        serverDiscs = 1
        serverVersion++
      } else if (folders.some((/** @type {string} */ p) => p.includes('NewMusic'))) serverVersion++
      return new Response(JSON.stringify({ ok: true }))
    }
    return new Response(JSON.stringify({
      phase: serverPhase,
      folders: serverFolders,
      discs: serverDiscs,
      files: 30,
      read: 30,
      total: 30,
      version: serverVersion,
      online: false,
      asking: 0
    }))
  })

  const { openMusic } = await import('../src/library.js')

  // 1. Open Music folders while a collection (version 1) is on screen, change nothing, click Show my collection.
  await openMusic(WORDS.en, 1)
  assert.equal(byId.get('music').open, true)
  calls.length = 0
  byId.get('done').click()
  await new Promise((r) => setTimeout(r, 30))
  assert.equal(reloads, 0, 'Show my collection must not reload when folders and version did not change')
  assert.equal(byId.get('music').open, false, 'dialog closes to return to the playing collection')
  assert.ok(!calls.includes('/api/library/folders'), 'unchanged folders should not trigger a rescan')

  // 2. Add a folder that adds no new discs (version stays 1): must close without reloading.
  await openMusic(WORDS.en, 1)
  byId.get('path').value = 'D:\\Empty'
  byId.get('path').dispatchEvent({ type: 'change' })
  byId.get('done').click()
  await new Promise((r) => setTimeout(r, 40))
  assert.equal(reloads, 0, 'adding an empty folder with unchanged version must not reload')
  assert.equal(byId.get('music').open, false)

  // 3. Add a folder with new discs (version becomes 2): must reload to show them.
  await openMusic(WORDS.en, 1)
  byId.get('path').value = 'D:\\NewMusic'
  byId.get('path').dispatchEvent({ type: 'change' })
  byId.get('done').click()
  await new Promise((r) => setTimeout(r, 40))
  assert.equal(reloads, 1, 'real collection changes still reload')

  // 4. First run (version === null) with discs found after choosing a folder: must reload to enter the collection.
  reloads = 0
  serverPhase = 'new'
  serverDiscs = 0
  serverFolders = []
  await openMusic(WORDS.en, null)
  byId.get('path').value = 'D:\\Music'
  byId.get('path').dispatchEvent({ type: 'change' })
  byId.get('done').click()
  await new Promise((r) => setTimeout(r, 40))
  assert.equal(reloads, 1, 'first run reloads once discs are ready')
})

test('the first folders chosen are searched for comics and books too, beside theirs when those were chosen apart', async () => {
  const { openMusic } = await import('../src/library.js')
  for (const [theirs, shared] of /** @type {const} */ ([[[], [['D:\\Collection']]], [[{ path: 'E:\\Comics' }], [['E:\\Comics', 'D:\\Collection']]]])) {
    byId.get('music').close()
    /** @type {string[][]} */
    const given = []
    let phase = 'new'
    globalThis.fetch = /** @type {any} */ (async (/** @type {string} */ url, /** @type {any} */ options) => {
      const said = JSON.parse(options?.body ?? '{}')
      if (url === '/api/comics') return new Response(JSON.stringify({ phase: 'ready', volumes: 0, folders: theirs }))
      if (url === '/api/comics/folders') given.push(said.folders)
      if (url === '/api/library/find') return new Response('[]')
      if (url === '/api/library/folders') phase = 'ready'
      return new Response(JSON.stringify({ phase, folders: phase === 'ready' ? [{ path: 'D:\\Collection' }] : [], discs: 0, files: 0, read: 0, total: 0, version: 1, online: false, asking: 0 }))
    })
    await openMusic(WORDS.en, null)
    byId.get('path').value = 'D:\\Collection'
    byId.get('path').dispatchEvent({ type: 'change' })
    byId.get('done').click()
    await new Promise((r) => setTimeout(r, 40))
    assert.deepEqual(given, shared)
  }
})

test('music saved on the way to the comics is searched for comics too, whichever button the person goes on by', async () => {
  const { keepTicked, openMusic, shareTicked } = await import('../src/library.js')
  for (const goOn of [() => byId.get('done').click(), shareTicked]) {
    byId.get('music').close()
    /** @type {string[][]} */
    const given = []
    let music = /** @type {string[]} */ ([])
    globalThis.fetch = /** @type {any} */ (async (/** @type {string} */ url, /** @type {any} */ options) => {
      const said = JSON.parse(options?.body ?? '{}')
      if (url === '/api/comics') return new Response(JSON.stringify({ phase: 'ready', volumes: 1, folders: [{ path: 'E:\\Comics' }] }))
      if (url === '/api/comics/folders') given.push(said.folders)
      if (url === '/api/library/find') return new Response('[]')
      if (url === '/api/library/folders') music = said.folders
      return new Response(JSON.stringify({ phase: music.length ? 'ready' : 'new', folders: music.map((path) => ({ path })), discs: 0, files: 0, read: 0, total: 0, version: 1, online: false, asking: 0 }))
    })
    await openMusic(WORDS.en, null)
    byId.get('path').value = 'D:\\Music'
    byId.get('path').dispatchEvent({ type: 'change' })
    await keepTicked()
    assert.deepEqual([music, given], [['D:\\Music'], []], 'only saved, until the person goes on')
    await goOn()
    await new Promise((r) => setTimeout(r, 40))
    assert.deepEqual(given, [['E:\\Comics', 'D:\\Music']])
  }
})

test('a folder of books added later among those of music is searched for books, and the panel says what it has', async () => {
  const { openMusic } = await import('../src/library.js')
  byId.get('music').close()
  /** @type {string[][]} */
  const given = []
  let music = ['D:\\Music']
  let comics = ['D:\\Music']
  globalThis.fetch = /** @type {any} */ (async (/** @type {string} */ url, /** @type {any} */ options) => {
    const said = JSON.parse(options?.body ?? '{}')
    if (url === '/api/comics/folders') given.push(comics = said.folders)
    if (url === '/api/library/folders') music = said.folders
    if (url.startsWith('/api/comics')) return new Response(JSON.stringify({ phase: 'ready', volumes: 0, folders: comics.map((path) => ({ path, trouble: null, ...(path.endsWith('Books') ? { volumes: 3, broken: 1, left: [{ name: 'Hurt.pdf', why: 'broken' }] } : {}) })) }))
    return new Response(JSON.stringify({ phase: 'ready', folders: music.map((path) => ({ path, trouble: path.endsWith('Books') ? 'empty' : null, closed: 0 })), discs: 2, files: 0, read: 0, total: 0, version: 1, online: false, asking: 0 }))
  })
  await openMusic(WORDS.en, 1)
  byId.get('path').value = 'D:\\Books'
  byId.get('path').dispatchEvent({ type: 'change' })
  byId.get('done').click()
  await new Promise((r) => setTimeout(r, 40))
  assert.deepEqual([music, given], [['D:\\Music', 'D:\\Books'], [['D:\\Music', 'D:\\Books']]])

  await openMusic(WORDS.en, 1)
  await new Promise((r) => setTimeout(r, 20))
  const says = byId.get('folders').children.map((/** @type {any} */ item) => item.children[0].children[2])
  assert.deepEqual(says.map((/** @type {any} */ e) => [e.textContent, e.classList.contains('wrong')]), [['', false], ['3 volumes. Could not be read: 1 (Hurt.pdf).', false]])

  byId.get('music').close()
})

test('the program is left from the first panel only: later it is a page of Settings', async () => {
  byId.get('music').close()
  globalThis.fetch = /** @type {any} */ (async () => new Response(JSON.stringify({ phase: 'ready', folders: [{ path: 'D:\\Music' }], discs: 0, files: 0, read: 0, total: 0, version: 1, online: false, asking: 0 })))
  const { openMusic } = await import('../src/library.js')
  await openMusic(WORDS.en, null)
  assert.equal(byId.get('quit').hidden, false, 'the first time there is nothing behind it')
  byId.get('music').close()
  /** @type {any[]} */
  const put = []
  await openMusic(WORDS.en, 1, { put: (dialog) => put.push(dialog), shown() {} })
  assert.equal(byId.get('quit').hidden, true)
  assert.deepEqual(put, [byId.get('music')], 'who asked for it says where it goes')
  assert.equal(byId.get('music').open, false)
})

test('the panel names each service that docs/privacy.md names, and what goes to it', () => {
  const privacy = readFileSync(new URL('../docs/privacy.md', import.meta.url), 'utf8')
  for (const words of [WORDS.en, WORDS.es]) {
    const said = [words.look_up_discs, words.look_up_lyrics, words.look_up_all].join(' ')
    for (const who of ['MusicBrainz', 'Cover Art Archive', 'archive.org', 'LRCLIB']) assert.ok(privacy.includes(who) && said.includes(who), who)
    for (const what of [/artista?/, /t[ií]t(le|ulo)/, /[aá]lbum/, /how many tracks|cuántos temas/, /release ID|identificador de edición/, /how long|cuánto dura/, /IP/, /version|versión/]) assert.match(said, what)
  }
})

test('the first time, with comics too, the panel is for the whole collection; later it is for the music', async () => {
  byId.get('music').close()
  const status = { phase: 'ready', folders: [{ path: 'D:\\Music' }], discs: 0, files: 0, read: 0, total: 0, version: 1, online: false, asking: 0 }
  globalThis.fetch = /** @type {any} */ (async () => new Response(JSON.stringify(status)))
  const { openMusic } = await import('../src/library.js')
  const title = () => byId.get('music-title').dataset.word

  byId.get('comics-part').hidden = false
  await openMusic(WORDS.es, null)
  assert.equal(title(), 'where_collection')
  byId.get('music').close()

  await openMusic(WORDS.es, 1)
  assert.equal(title(), 'where_music', 'from the menu it is the music\'s folders only')
  byId.get('music').close()

  byId.get('comics-part').hidden = true
  await openMusic(WORDS.es, null)
  assert.equal(title(), 'where_music', 'without comics nothing of them is said')
  byId.get('music').close()
  for (const words of [WORDS.en, WORDS.es]) for (const key of /** @type {const} */ (['where_collection', 'comics_apart', 'add_comics'])) assert.ok(words[key])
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
  const { openMusic } = await import('../src/library.js')
  const settle = () => new Promise((resolve) => setImmediate(resolve))
  await openMusic(WORDS.en, 1)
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
  const { openMusic } = await import('../src/library.js')
  await openMusic(WORDS.en, 1)
  assert.equal(music.open, true)
  music.open = false
  const again = openMusic(WORDS.en, 1)
  music.dispatchEvent({ type: 'close' })
  await again
  assert.equal(music.open, true)
  music.close()
})

test('the comics\' panel opened again right after it closed can be used, though the word that it closed comes later', async () => {
  const told = { phase: 'ready', folders: [], volumes: 0, read: 0, total: 0, version: 1 }
  globalThis.fetch = /** @type {any} */ (async () => new Response(JSON.stringify(told)))
  const { openComicFolders } = await import('../src/comics-folders.js')
  const settle = async () => { for (let i = 0; i < 9; i++) await new Promise((resolve) => setImmediate(resolve)) }
  const open = () => openComicFolders(WORDS.en, { told() {}, shown() {} })
  open()
  await settle()
  const dialog = /** @type {any} */ (document.body.children[document.body.children.length - 1])
  const says = dialog.children.find((/** @type {any} */ e) => e.className === 'says')
  assert.equal(says.textContent, '')
  dialog.open = false
  open()
  dialog.dispatchEvent({ type: 'close' })
  await settle()
  assert.equal(says.textContent, '')
})
