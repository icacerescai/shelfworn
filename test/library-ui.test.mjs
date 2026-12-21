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
    ['browse-add', 'button'], ['browse-close', 'button'], ['quit', 'button'], ['add', 'form']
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

test('folder dialog disables #browse and hides #browser while busy, and recovers cleanly on request errors', async (t) => {
  const byId = installDom()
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
  assert.equal(byId.get('music-says').textContent, WORDS.en.failed)

  // 2. Online toggle failure must revert checkbox and show failed without unhandled rejection.
  handler = async () => new Response(null, { status: 500 })
  byId.get('online').checked = true
  byId.get('online').dispatchEvent({ type: 'change' })
  await new Promise((r) => setTimeout(r, 30))
  assert.equal(byId.get('online').checked, false, 'failed online toggle reverts checkbox')
  assert.equal(byId.get('music-says').textContent, WORDS.en.failed)

  // 3. #done and #again failures must show failed, keep controls usable, and never reject unhandled.
  byId.get('music-says').textContent = ''
  byId.get('done').click()
  await new Promise((r) => setTimeout(r, 30))
  assert.equal(byId.get('done').disabled, false)
  assert.equal(byId.get('music-says').textContent, WORDS.en.failed)

  byId.get('music-says').textContent = ''
  byId.get('again').click()
  await new Promise((r) => setTimeout(r, 30))
  assert.equal(byId.get('again').disabled, false)
  assert.equal(byId.get('music-says').textContent, WORDS.en.failed)

  assert.deepEqual(unhandled, [], `unhandled rejections: ${unhandled.join(', ')}`)
})
