import assert from 'node:assert/strict'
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
    ['browse-add', 'button'], ['browse-close', 'button'], ['quit', 'button'], ['add', 'form'],
    ['stuck', 'dialog'], ['stuck-says', 'p'], ['stuck-again', 'button'], ['stuck-leave', 'button'], ['music-retry', 'button']
  ]) makeEl(tag, id)

  const g = /** @type {any} */ (globalThis)
  g.HTMLButtonElement = class {}
  g.HTMLInputElement = class {}
  g.HTMLElement = class {}
  g.Event = class { constructor(/** @type {string} */ type) { this.type = type } }
  g.window = { shelfworn: {} }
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
