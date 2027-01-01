// Headless browser regression for both reader layers and both platform CSPs.
import '../own-folder.mjs'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, extname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import puppeteer from 'puppeteer-core'
import { build } from 'esbuild'
import { buildPage } from '../../android/web/build.mjs'
import { createApp } from '../../server/app.mjs'
import { openEpub } from '../../server/library/comics/epub.mjs'
import { zipOf } from './zip.mjs'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const temp = await mkdtemp(join(tmpdir(), 'shelfworn-book-security-'))
const id = '0123456789abcdef'
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=', 'base64')
const hostile = `<p id="note">Text <a href="#note">note</a> <a href="next.xhtml#end">next</a></p>
  <img src="pic.png" alt="Picture"><script>window.pwned++</script>
  <img src="https://evil.invalid/pixel" onerror="window.pwned++">
  <svg><a><foreignObject><iframe src="https://evil.invalid/frame"></iframe></foreignObject></a></svg>
  <math><mtext><table><mglyph><style><!--</style><img src=x onerror="window.pwned++">`
const entry = (/** @type {string} */ name, /** @type {string | Buffer} */ body) => /** @type {[string, Buffer]} */ ([name, Buffer.from(body)])
let browser
try {
  const epub = join(temp, 'hostile.epub')
  await writeFile(epub, zipOf([
    entry('mimetype', 'application/epub+zip'),
    entry('META-INF/container.xml', '<container><rootfiles><rootfile full-path="book.opf"/></rootfiles></container>'),
    entry('book.opf', '<package><metadata><title>Test</title></metadata><manifest><item id="one" href="one.xhtml" media-type="application/xhtml+xml"/><item id="two" href="next.xhtml" media-type="application/xhtml+xml"/><item id="pic" href="pic.png" media-type="image/png"/></manifest><spine><itemref idref="one"/><itemref idref="two"/></spine></package>'),
    entry('one.xhtml', `<html><body>${hostile}</body></html>`),
    entry('next.xhtml', '<html><body><p id="end">Second chapter</p></body></html>'),
    entry('pic.png', png)
  ]))
  const book = await openEpub(epub)
  const first = await book.chapter?.(0)
  const second = await book.chapter?.(1)
  assert.ok(first && second)
  const html = first.html.replace(/(<img\b[^>]*\bsrc=")([^"]+)(")/g, (_, a, src, b) => `${a}/api/book/${id}/res/${encodeURIComponent(src)}${b}`)
  const desktop = createApp(/** @type {any} */ ({}))
  await new Promise((done) => desktop.listen(0, '127.0.0.1', () => done(null)))
  const port = /** @type {import('node:net').AddressInfo} */ (desktop.address()).port
  const policy = (await fetch(`http://127.0.0.1:${port}/`)).headers.get('content-security-policy')
  desktop.close()
  assert.ok(policy)
  const android = join(temp, 'android')
  await buildPage(android)
  const index = await readFile(join(android, 'index.html'), 'utf8')
  const phonePolicy = /<meta http-equiv="content-security-policy" content="([^"]+)"/.exec(index)?.[1]
  assert.ok(phonePolicy)
  // Same source, target, format and minification as Android's page build, with the reader exported for this harness.
  const bundled = join(temp, 'reader.mjs')
  await build({ stdin: { contents: "export { openTextReader } from './src/reader/text-reader.js'; export { createMenu } from './src/menu.js'", resolveDir: root }, outfile: bundled, bundle: true, format: 'esm', target: 'chrome111', minify: true })
  // The desktop menu is bundled without duplicating the controller module shared with the source reader.
  const desktopMenu = join(temp, 'menu.mjs')
  await build({ entryPoints: [join(root, 'src/menu.js')], outfile: desktopMenu, bundle: true, format: 'esm', target: 'chrome111', external: ['./controller-input.js'] })
  /** @type {string[]} */
  const seen = []
  let activePolicy = policy
  const server = createServer(async (req, res) => {
    const path = new URL(req.url ?? '/', 'http://localhost').pathname
    seen.push(path)
    if (path === '/') return void res.writeHead(200, { 'content-type': 'text/html', 'content-security-policy': activePolicy }).end('<!doctype html><html><head></head><body></body></html>')
    if (path === '/reader.mjs') return void res.writeHead(200, { 'content-type': 'text/javascript' }).end(await readFile(bundled))
    if (path === '/src/menu-test.mjs') return void res.writeHead(200, { 'content-type': 'text/javascript' }).end(await readFile(desktopMenu))
    if (path.startsWith('/api/book/') && path.includes('/res/')) return void res.writeHead(200, { 'content-type': 'image/png' }).end(png)
    if (path.startsWith('/src/')) {
      try {
        const name = resolve(root, `.${path}`)
        if (!name.startsWith(join(root, 'src') + '\\') && !name.startsWith(join(root, 'src') + '/')) throw new Error('outside')
        return void res.writeHead(200, { 'content-type': extname(name) === '.css' ? 'text/css' : 'text/javascript' }).end(await readFile(name))
      } catch { return void res.writeHead(404).end() }
    }
    res.writeHead(404).end()
  })
  await new Promise((done) => server.listen(0, '127.0.0.1', () => done(null)))
  const address = `http://127.0.0.1:${/** @type {import('node:net').AddressInfo} */ (server.address()).port}`
  browser = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: ['--disable-gpu', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'] })
  try {
    for (const [platform, module, csp] of /** @type {[string, string, string][]} */ ([['Windows', '/src/reader/text-reader.js', policy], ['Android bundle', '/reader.mjs', phonePolicy]])) {
      activePolicy = csp
      seen.length = 0
      const page = await browser.newPage()
      /** @type {string[]} */
      const external = []
      page.on('request', (request) => { if (!request.url().startsWith(address) && !request.url().startsWith('blob:') && !request.url().startsWith('data:')) external.push(request.url()) })
      await page.goto(address)
      await page.evaluate(async ({ module, id, html, second }) => {
        const api = await import(module)
        const nativeFetch = window.fetch
        Object.assign(window, { testChapter: html })
        window.fetch = async (input, init) => {
          const url = String(input)
          if (url.endsWith('/meta')) return Response.json({ chapters: 2, toc: [] })
          if (url.endsWith('/chapter/0')) return Response.json({ html: /** @type {any} */ (window).testChapter, chapters: 2 })
          if (url.endsWith('/chapter/1')) return Response.json({ html: second, chapters: 2 })
          return nativeFetch(input, init)
        }
        Object.assign(window, { pwned: 0, android: { postMessage: () => { /** @type {any} */ (window).pwned++ } } })
        customElements.define('custom-tag', class extends HTMLElement {
          constructor() { super(); /** @type {any} */ (window).pwned++ }
        })
        const appMenu = document.createElement('div')
        appMenu.id = 'menu'
        appMenu.textContent = 'App menu'
        document.body.append(appMenu)
        api.openTextReader({ into: document.body, volume: { id, title: 'Test', pages: 2 }, keep: { get: async () => null, put: async () => {} }, paper: { holds: () => {}, state: () => ({}), turn: () => {} }, closed: () => {}, still: () => true })
      }, { module, id, html, second: second.html })
      await page.waitForSelector('.text-reader.open img')
      assert.equal(await page.$eval('.text-reader-flow img', (img) => img.getAttribute('alt')), 'Picture')
      assert.equal(await page.$eval('.text-reader-flow a[data-book-href="#note"]', (a) => a.textContent), 'note')
      await page.$eval('.text-reader-flow a[data-book-href="#note"]', (a) => /** @type {HTMLElement} */ (a).click())
      await page.waitForFunction(() => !/** @type {HTMLButtonElement} */ (document.querySelector('.text-reader-back'))?.hidden)
      await page.$eval('.text-reader-flow a[data-book-href="chapter:1#end"]', (a) => /** @type {HTMLElement} */ (a).click())
      await page.waitForFunction(() => document.querySelector('.text-reader-flow')?.textContent?.includes('Second chapter'))
      // Exercise the second barrier independently, as if upstream cleaning missed a hostile construct.
      await page.evaluate(async ({ module, id }) => {
        document.querySelector('.text-reader')?.remove()
        const state = /** @type {any} */ (window)
        state.testChapter = `<p id="ok" style="background:url(https://evil.invalid/x)" onclick="android.postMessage('bad')">safe</p><font>one <b>two</b></font><center>three</center><big>four</big><tt>five</tt><address>six</address><details>seven</details><custom-tag>eight <i>nine</i></custom-tag><p id="menu">book menu</p><img src="https://evil.invalid/x" onerror="android.postMessage('bad')"><img src="/native/file?path=bad"><img src="/api/book/other/res/a"><img src="/api/book/${id}/res/..%2Fsecret"><a href="javascript:android.postMessage('bad')" data-book-href="javascript:bad">bad</a><iframe src="https://evil.invalid/"></iframe><form action="https://evil.invalid/"><input></form><svg><a><foreignObject><img src=x onerror="android.postMessage('bad')"></foreignObject></a></svg><math><mtext><table><mglyph><style><!--</style><img src=x onerror="android.postMessage('bad')">`
        const api = await import(module)
        api.openTextReader({ into: document.body, volume: { id, title: 'Test', pages: 2 }, keep: { get: async () => null, put: async () => {} }, paper: { holds: () => {}, state: () => ({}), turn: () => {} }, closed: () => {}, still: () => true })
      }, { module, id })
      await page.waitForSelector('.text-reader.open .text-reader-flow #shelfworn-book-anchor-ok')
      const direct = await page.evaluate(async () => {
        await new Promise((done) => setTimeout(done, 150))
        return { html: document.querySelector('.text-reader-flow')?.innerHTML ?? '', text: document.querySelector('.text-reader-flow')?.textContent ?? '', menu: document.getElementById('menu')?.textContent, pwned: /** @type {any} */ (window).pwned }
      })
      assert.match(direct.html, /safe/)
      assert.match(direct.text, /one two\s*three\s*four\s*five\s*six\s*seven\s*eight nine/)
      assert.equal(direct.menu, 'App menu')
      assert.match(direct.html, /id="shelfworn-book-anchor-menu"/)
      assert.doesNotMatch(direct.html, /onclick|onerror|svg|math|iframe|form|javascript|evil|native\/file/i)
      assert.equal(direct.pwned, 0)
      assert.deepEqual(external, [], `${platform}: external requests`)
      assert.ok(seen.some((path) => path.startsWith(`/api/book/${id}/res/`)), `${platform}: image loaded`)
      assert.ok(!seen.some((path) => path.startsWith('/native/') || path.startsWith('/api/book/other/')), `${platform}: no unrelated local request`)
      const blocked = await page.evaluate(() => new Promise((resolve) => {
        const timeout = setTimeout(() => resolve('timeout'), 2000)
        document.addEventListener('securitypolicyviolation', (event) => {
          if (event.blockedURI.startsWith('https://evil.invalid/')) {
            clearTimeout(timeout)
            resolve(event.effectiveDirective)
          }
        })
        const img = document.createElement('img')
        img.src = 'https://evil.invalid/csp-probe'
        document.body.append(img)
      }))
      assert.equal(blocked, 'img-src', `${platform}: CSP blocks remote images`)
      // A book whose file is away keeps its place, whether it is closed while it is asked for or once it has failed.
      const places = await page.evaluate(async ({ module, id }) => {
        const api = await import(module)
        const chapters = 20
        const rest = () => new Promise((done) => setTimeout(done, 60))
        /** @param {{ meta: boolean, chapter: (n: number) => boolean }} answers @param {(reader: any) => void | Promise<void>} [then] */
        const placeAfter = async (answers, then = () => {}) => {
          /** @type {any} */
          let place = { chapter: 12, fraction: 0.5 }
          window.fetch = async (input) => {
            const n = Number(/chapter\/(\d+)$/.exec(String(input))?.[1] ?? -1)
            const there = n < 0 ? answers.meta : answers.chapter(n)
            if (!there) return new Response('{}', { status: 404 })
            return Response.json(n < 0 ? { chapters, toc: [] } : { html: '<p>Words</p>', chapters })
          }
          const keep = { get: async (/** @type {string} */ key) => (key.startsWith('text-place:') ? place : null), put: async (/** @type {string} */ key, /** @type {any} */ value) => { if (key.startsWith('text-place:')) place = value } }
          const reader = api.openTextReader({ into: document.body, volume: { id, title: 'Test', pages: 200 }, keep, paper: { holds: () => {}, state: () => ({}), turn: () => {} }, closed: () => {}, still: () => true })
          await then(reader)
          reader.close()
          await rest()
          return place
        }
        return {
          away: await placeAfter({ meta: false, chapter: () => false }, rest),
          atOnce: await placeAfter({ meta: true, chapter: () => true }),
          metaOnly: await placeAfter({ meta: false, chapter: () => true }, rest),
          lostOnTheWay: await placeAfter({ meta: true, chapter: (n) => n === 12 }, async (reader) => { await rest(); reader.turn(1); await rest() }),
          read: await placeAfter({ meta: true, chapter: () => true }, async (reader) => { await rest(); reader.turn(1); await rest() })
        }
      }, { module, id })
      assert.deepEqual(places.away, { chapter: 12, fraction: 0.5 }, `${platform}: a book that does not open keeps its place`)
      assert.deepEqual(places.atOnce, { chapter: 12, fraction: 0.5 }, `${platform}: closed before it opens, it keeps its place`)
      assert.equal(places.metaOnly.chapter, 12, `${platform}: without its contents it opens where it was`)
      assert.equal(places.lostOnTheWay.chapter, 12, `${platform}: a chapter that does not come is not the place`)
      assert.equal(places.read.chapter, 13, `${platform}: what is read is kept`)
      const sizes = await page.evaluate(async ({ module, id }) => {
        const api = await import(module)
        let saved = { size: 20 }
        window.fetch = async (input) => /\/meta$/.test(String(input)) ? Response.json({ chapters: 1, toc: [] }) : Response.json({ html: '<p>Words</p>', chapters: 1 })
        const keep = { get: async (/** @type {string} */ key) => key === 'text-tastes' ? saved : null, put: async (/** @type {string} */ key, /** @type {any} */ value) => { if (key === 'text-tastes') saved = value } }
        const open = () => api.openTextReader({ into: document.body, volume: { id, title: 'Test', pages: 1 }, keep, paper: { holds: () => {}, state: () => ({}), turn: () => {} }, closed: () => {}, still: () => true })
        const rest = () => new Promise((done) => setTimeout(done, 100))
        let reader = open()
        await rest()
        window.dispatchEvent(new KeyboardEvent('keydown', { key: '+' }))
        const larger = saved.size
        reader.close()
        reader = open()
        await rest()
        const reopened = getComputedStyle(/** @type {Element} */ ([...document.querySelectorAll('.text-reader-flow')].at(-1))).fontSize
        window.dispatchEvent(new KeyboardEvent('keydown', { key: '-' }))
        const smaller = saved.size
        reader.close()
        return { larger, reopened, smaller }
      }, { module, id })
      assert.deepEqual(sizes, { larger: 22, reopened: '22px', smaller: 20 }, `${platform}: keyboard letter size is kept on reopening`)
      // Chapters asked for one after another, whose answers come in another order, or not at all.
      const late = await page.evaluate(async ({ module, id }) => {
        const api = await import(module)
        const rest = () => new Promise((done) => setTimeout(done, 60))
        /** @param {(reader: any, answer: (n: number, ok?: boolean) => Promise<void>) => Promise<void>} act */
        const after = async (act) => {
          /** @type {any} */
          let place = null
          /** @type {Map<number, (res: Response) => void>} */
          const waiting = new Map()
          window.fetch = async (input) => {
            const n = Number(/chapter\/(\d+)$/.exec(String(input))?.[1] ?? -1)
            return n < 0 ? Response.json({ chapters: 9, toc: [] }) : new Promise((done) => waiting.set(n, done))
          }
          const answer = async (/** @type {number} */ n, ok = true) => {
            waiting.get(n)?.(ok ? Response.json({ html: `<p>Chapter ${n}.</p>${'<p>Words upon words of it.</p>'.repeat(200)}`, chapters: 9 }) : new Response('{}', { status: 404 }))
            waiting.delete(n)
            await rest()
          }
          const keep = { get: async () => null, put: async (/** @type {string} */ key, /** @type {any} */ value) => { if (key.startsWith('text-place:')) place = value } }
          const reader = api.openTextReader({ into: document.body, volume: { id, title: 'Test', pages: 9 }, keep, paper: { holds: () => {}, state: () => ({}), turn: () => {} }, closed: () => {}, still: () => true })
          await rest()
          await answer(0)
          await act(reader, answer)
          const text = [...document.querySelectorAll('.text-reader-flow')].at(-1)?.textContent?.slice(0, 10)
          reader.close()
          return { text, chapter: place?.chapter }
        }
        return {
          swapped: await after(async (reader, answer) => { reader.goTo(3); reader.goTo(5); await answer(5); await answer(3) }),
          lost: await after(async (reader, answer) => { reader.goTo(3); reader.goTo(5); await answer(5); await answer(3, false) }),
          hasty: await after(async (reader, answer) => { reader.goTo(3); await answer(3); reader.turn(-1); reader.turn(-1); await answer(2); await answer(1) })
        }
      }, { module, id })
      assert.deepEqual(late, {
        swapped: { text: 'Chapter 5.', chapter: 5 }, lost: { text: 'Chapter 5.', chapter: 5 }, hasty: { text: 'Chapter 2.', chapter: 2 }
      }, `${platform}: the chapter asked for last is the one that is read and kept, and a turn while one comes does not go past it`)
      await page.goto(address)
      const controller = await page.evaluate(async ({ module, id }) => {
        const api = await import(module)
        const pad = { id: 'test', connected: true, buttons: Array.from({ length: 16 }, () => ({ pressed: false, value: 0 })), axes: [0, 0, 0, 0] }
        Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: () => [pad] })
        window.fetch = async (input) => /\/meta$/.test(String(input)) ? Response.json({ chapters: 3, toc: [] }) : Response.json({ html: '<p>Words</p>', chapters: 3 })
        let closed = false
        let music = 0
        const reader = api.openTextReader({ into: document.body, volume: { id, title: 'Test', pages: 3 }, keep: { get: async () => null, put: async () => {} }, paper: { holds: () => {}, state: () => ({}), turn: () => {} }, music: { playing: () => false, title: () => '', toggle: () => { music++ } }, closed: () => { closed = true }, still: () => true })
        const rest = () => new Promise((done) => setTimeout(done, 120))
        const press = async (/** @type {number} */ n) => { pad.buttons[n].pressed = true; pad.buttons[n].value = 1; await rest(); pad.buttons[n].pressed = false; pad.buttons[n].value = 0; await rest() }
        for (let i = 0; i < 40 && !document.querySelector('.text-reader.open'); i++) await rest()
        await press(15)
        const page = reader.state().place
        await press(4)
        const previous = reader.state().place
        await press(5)
        await press(7)
        const fanned = reader.state().place
        await press(3)
        await press(2)
        await press(0)
        const cross = reader.state().bar
        // Closer is a button of the bar, there with a controller: from the letters, where the focus is, past the chapters and the music, to the left.
        document.body.classList.add('controller-connected')
        await press(9)
        for (let i = 0; i < 3; i++) await press(14)
        await press(0)
        const zoomed = reader.state().size > 1
        await press(1)
        const zoomClosed = reader.state().size === 1
        await press(9)
        const bar = reader.state().bar
        await press(1)
        const barClosed = !reader.state().bar
        await press(1)
        return { page, previous, fanned, music, cross, zoomed, zoomClosed, bar, barClosed, closed }
      }, { module, id })
      assert.deepEqual(controller, { page: 1, previous: 0, fanned: 2, music: 1, cross: false, zoomed: true, zoomClosed: true, bar: true, barClosed: true, closed: true }, `${platform}: a controller turns text pages, zooms, plays music and goes back`)
      await page.goto(address)
      const side = await page.evaluate(async ({ module, id }) => {
        const api = await import(module)
        const pad = { id: 'test', connected: true, buttons: Array.from({ length: 16 }, () => ({ pressed: false, value: 0 })), axes: [0, 0, 0, 0] }
        Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: () => [pad] })
        window.fetch = async (input) => /\/meta$/.test(String(input)) ? Response.json({ chapters: 3, toc: [] }) : Response.json({ html: '<p>Words</p>', chapters: 3 })
        /** @type {boolean[]} */
        const told = []
        const reader = api.openTextReader({ into: document.body, volume: { id, title: 'Test', pages: 3 }, keep: { get: async () => null, put: async () => {} }, paper: { holds: () => {}, state: () => ({}), turn: () => {} }, closed: () => {}, turned: (/** @type {boolean} */ rtl) => told.push(rtl), still: () => true })
        const rest = () => new Promise((done) => setTimeout(done, 120))
        const press = async (/** @type {number} */ n) => { pad.buttons[n].pressed = true; pad.buttons[n].value = 1; await rest(); pad.buttons[n].pressed = false; pad.buttons[n].value = 0; await rest() }
        for (let i = 0; i < 40 && !document.querySelector('.text-reader.open'); i++) await rest()
        await rest()
        // Options opens the bar on the letters' button, and Cross opens their panel.
        await press(9)
        await press(0)
        const button = [...document.querySelectorAll('.text-reader button')].find((e) => e.textContent === 'Right to left')
        const offered = Boolean(button?.getClientRects().length)
        ;/** @type {HTMLElement} */ (button)?.click()
        const pressed = button?.getAttribute('aria-pressed')
        const words = document.querySelector('.text-reader p')?.closest('[dir]')?.getAttribute('dir')
        await press(9)
        await press(14)
        const onTheLeft = reader.state().place
        await press(4)
        reader.close()
        return { offered, pressed, words, told, onTheLeft: onTheLeft > 0, l1GoesOn: reader.state().place > onTheLeft }
      }, { module, id })
      assert.deepEqual(side, { offered: true, pressed: 'true', words: 'ltr', told: [true], onTheLeft: true, l1GoesOn: true }, `${platform}: the side of a text book is changed from its panel, and the pad follows it while the words stay as they were`)
      await page.goto(address)
      const handover = await page.evaluate(async ({ module, id }) => {
        const api = await import(module)
        const menuModule = '/src/menu-test.mjs'
        const { createMenu } = module === '/reader.mjs' ? api : await import(menuModule)
        const pad = { id: 'test', connected: true, buttons: Array.from({ length: 16 }, () => ({ pressed: false, value: 0 })), axes: [0, 0, 0, 0] }
        pad.buttons[0].pressed = true
        pad.buttons[0].value = 1
        Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: () => [pad] })
        window.fetch = async (input) => /\/meta$/.test(String(input)) ? Response.json({ chapters: 1, toc: [] }) : Response.json({ html: '<p>Words</p>', chapters: 1 })
        let reading = true
        /** @type {string[]} */
        const shelf = []
        const reader = api.openTextReader({ into: document.body, volume: { id, title: 'Test', pages: 1 }, keep: { get: async () => null, put: async () => {} }, paper: { holds: () => {}, state: () => ({}), turn: () => {} }, closed: () => { reading = false }, still: () => true })
        const opener = document.createElement('button')
        const menu = document.createElement('dialog')
        const settings = document.createElement('dialog')
        document.body.append(opener, menu, settings)
        createMenu(opener, menu, /** @type {any} */ ({ reading: () => reading, gamepad: (/** @type {string} */ action) => shelf.push(action), now: () => ({}), act: {}, video: {}, camera: () => {}, did: () => {} }), /** @type {any} */ ({ panel: settings, pad: () => {} }))
        const rest = () => new Promise((done) => setTimeout(done, 160))
        for (let i = 0; i < 40 && !document.querySelector('.text-reader.open'); i++) await rest()
        await rest()
        const whileHeld = reader.state().bar
        pad.buttons[0].pressed = false
        pad.buttons[0].value = 0
        await rest()
        const afterRelease = reader.state().bar
        // Keep the closing handoff independent even if the opening assertion fails.
        if (afterRelease) reader.back()
        pad.buttons[1].pressed = true
        pad.buttons[1].value = 1
        await rest()
        const closed = !reading
        await rest()
        const shelfWhileHeld = [...shelf]
        pad.buttons[1].pressed = false
        pad.buttons[1].value = 0
        await rest()
        const shelfAfterRelease = [...shelf]
        pad.buttons[1].pressed = true
        pad.buttons[1].value = 1
        await rest()
        pad.buttons[1].pressed = false
        pad.buttons[1].value = 0
        await rest()
        return { whileHeld, afterRelease, closed, shelfWhileHeld, shelfAfterRelease, nextPress: shelf }
      }, { module, id })
      assert.deepEqual(handover, { whileHeld: false, afterRelease: false, closed: true, shelfWhileHeld: [], shelfAfterRelease: [], nextPress: ['back'] }, `${platform}: opening and closing presses stay with their first owner until released`)
      console.log(`${platform}: hostile EPUB, image, notes, chapter link and direct parser-confusion barrier passed under CSP`)
      await page.close()
    }
  } finally { server.close() }
} finally {
  await browser?.close()
  await rm(temp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
}
