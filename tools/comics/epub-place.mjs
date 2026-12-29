// node tools/comics/epub-place.mjs [--only pc|phone]: a book of words with pictures opens again at the words it was shut at,
// however its pictures come: late, some of them, one that never does. And nothing but a turned page moves the place: not a
// picture, nor other letters, nor another shape of the screen, nor opening and shutting it. One hidden Chrome after the other.
import assert from 'node:assert/strict'
import { Buffer } from 'node:buffer'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import process from 'node:process'
import sharp from 'sharp'
import { zipOf } from '../reader/zip.mjs'
import { openApp, settled, wait } from './app.mjs'

const only = process.argv[2] === '--only' ? process.argv[3] : null
const root = await mkdtemp(join(tmpdir(), 'shelfworn-epub-place-'))
const entry = (/** @type {string} */ name, /** @type {string | Buffer} */ body) => /** @type {[string, Buffer]} */ ([name, Buffer.from(body)])
const words = (/** @type {number} */ n) => Array.from({ length: n }, () => '<p>The harbour was quiet that morning, and nobody had yet counted the boats, though everyone on the pier had an opinion about how many there ought to be by noon.</p>').join('')
const picture = (/** @type {number} */ i) => `<img src="p${i}.png" alt="Picture ${i}"/>`
const png = await sharp({ create: { width: 600, height: 420, channels: 3, background: '#486' } }).png().toBuffer()
/** @type {Record<string, { chapters: string[], pictures: number, right?: boolean }>} `right`: read from right to left */
const BOOKS = {
  Even: { chapters: [Array.from({ length: 80 }, (_, i) => words(1) + picture(i)).join(''), words(4)], pictures: 80 },
  Last: { chapters: [words(30) + Array.from({ length: 80 }, (_, i) => picture(i)).join('') + words(5)], pictures: 80 },
  Six: { chapters: [words(3) + Array.from({ length: 6 }, (_, i) => picture(i) + words(3)).join('')], pictures: 6 },
  Right: { chapters: [Array.from({ length: 12 }, (_, i) => words(2) + picture(i)).join('')], pictures: 12, right: true },
  Notes: { chapters: ['<p><a href="#note">See the note.</a></p>' + Array.from({ length: 12 }, (_, i) => words(1) + picture(i)).join('') + '<p id="note">The note.</p>' + words(9)], pictures: 12 },
  Words: { chapters: [words(90)], pictures: 0 }
}
for (const [title, { chapters, pictures, right }] of Object.entries(BOOKS)) {
  await writeFile(join(root, `${title}.epub`), zipOf([
    entry('mimetype', 'application/epub+zip'),
    entry('META-INF/container.xml', '<container><rootfiles><rootfile full-path="book.opf"/></rootfiles></container>'),
    entry('book.opf', `<package><metadata><title>${title}</title><language>en</language></metadata><manifest>${chapters.map((_, i) => `<item id="c${i}" href="c${i}.xhtml" media-type="application/xhtml+xml"/>`).join('')}</manifest><spine${right ? ' page-progression-direction="rtl"' : ''}>${chapters.map((_, i) => `<itemref idref="c${i}"/>`).join('')}</spine></package>`),
    ...chapters.map((body, i) => entry(`c${i}.xhtml`, `<html><body>${body}</body></html>`)),
    ...Array.from({ length: pictures }, (_, i) => entry(`p${i}.png`, png))
  ]))
}

/** @type {string[]} */
const wrong = []
/** @typedef {{ first: number, last: number, page: number, pages: number }} Seen the words and pictures of the chapter, counted, that are on the page */

/** @param {boolean} phone */
async function look(phone) {
  const where = phone ? 'telephone' : 'PC'
  const app = await openApp({ phone, discs: 3, folders: [root] })
  const { page } = app
  await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]) // a volume is open at once
  const until = (/** @type {string} */ what) => page.waitForFunction(`(() => { const comics = window.cds?.comics, s = comics?.state(); return ${what} })()`, { timeout: 30000, polling: 30 })
  const is = (/** @type {boolean} */ good, /** @type {string} */ what, /** @type {unknown} */ said) => {
    console.log(`  ${good ? 'ok   ' : 'WRONG'} ${where}: ${what}: ${JSON.stringify(said)} (${(performance.now() / 1000).toFixed(0)} s)`)
    if (!good) wrong.push(`${where}: ${what}`)
  }
  /** What is on the page, from where each word is on the screen, once the page has stopped. @returns {Promise<Seen>} */
  const seen = async () => {
    await page.waitForFunction(() => !document.querySelector('.text-reader-flow')?.getAnimations().length, { timeout: 5000 })
    return page.evaluate(() => {
      const [flow, view] = ['.text-reader-flow', '.text-reader-viewport'].map((name) => /** @type {HTMLElement} */ (document.querySelector(name)))
      const box = view.getBoundingClientRect(), range = document.createRange(), all = document.createTreeWalker(flow, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT)
      const on = (/** @type {DOMRect | undefined} */ r) => r && r.left > box.left - 2 && r.left < box.right - 2
      let n = 0, first = -1, last = -1
      const count = (/** @type {DOMRect | undefined} */ r) => { if (on(r)) { if (first < 0) first = n; last = n } n++ }
      for (let node = all.nextNode(); node; node = all.nextNode()) {
        if (node instanceof HTMLImageElement) count(node.getClientRects()[0])
        else if (node instanceof Text) for (const { 0: word, index } of node.data.matchAll(/\S+/g)) {
          range.setStart(node, index)
          range.setEnd(node, index + word.length)
          count(range.getClientRects()[0])
        }
      }
      const s = /** @type {any} */ (window).cds.comics.reader().state()
      return { first, last, page: s.page + 1, pages: s.openings }
    })
  }
  const kept = () => page.evaluate(() => new Promise((done) => {
    const asked = indexedDB.open('shelfworn-reader', 1)
    asked.onsuccess = () => {
      /** @type {Record<string, unknown>} */
      const found = {}
      const through = asked.result.transaction('kept').objectStore('kept').openCursor()
      through.onsuccess = () => {
        const at = through.result
        if (!at) { asked.result.close(); return done(JSON.stringify(found)) }
        if (String(at.key).startsWith('text-place:')) found[String(at.key)] = at.value
        at.continue()
      }
    }
  }))
  /** How many pictures come from now on; those that were asked for and are not let come yet wait. @param {number} n @param {number} [never] one that does not come */
  const letCome = (n, never = -1) => page.evaluate((n, never) => { const w = /** @type {any} */ (window); w.come = n; w.never = never; w.goOn() }, n, never)
  /** @param {number} n */
  const came = async (n) => {
    await page.waitForFunction((/** @type {number} */ n) => [...document.querySelectorAll('.text-reader-flow img')].filter((e) => /** @type {HTMLImageElement} */ (e).naturalWidth).length >= n, { timeout: 20000 }, n)
    await wait(150)
  }
  let pictures = 0
  const take = async (/** @type {string} */ title) => {
    pictures = BOOKS[title].pictures
    await page.evaluate((title) => { const { comics } = /** @type {any} */ (window).cds; comics.take(comics.items.find((/** @type {any} */ it) => JSON.stringify(it).includes(title)), 0) }, title)
    await until("s.out?.phase === 'held'")
  }
  const open = async (come = 1000, never = -1) => {
    await letCome(come, never)
    await page.evaluate(() => void /** @type {any} */ (window).cds.comics.open())
    await until("s.holds === 'reading' && document.querySelector('.text-reader.open')")
    await came(Math.min(come, pictures - (never < 0 ? 0 : 1)))
  }
  const shut = async () => {
    await page.evaluate(() => void /** @type {any} */ (window).cds.comics.back())
    await until("s.holds === 'hand' && s.out?.phase === 'held'")
  }
  const away = async () => {
    await page.evaluate(() => void /** @type {any} */ (window).cds.comics.back())
    await until('!s.out')
  }
  const turn = (/** @type {number} */ n) => page.evaluate((n) => { const reader = /** @type {any} */ (window).cds.comics.reader(); for (let i = 0; i < Math.abs(n); i++) reader.turn(Math.sign(n)) }, n)
  /** Page 14 of the chapter of 80, with all its pictures, and shut there. */
  const fourteen = async () => {
    await open()
    await page.evaluate(() => /** @type {any} */ (window).cds.comics.reader().goTo(0))
    await wait(200)
    await came(pictures)
    await turn(13)
    const was = await seen()
    await shut()
    return was
  }
  const same = (/** @type {Seen} */ a, /** @type {Seen} */ b) => a.first === b.first && a.page === b.page && a.pages === b.pages
  /** What was at the top is still on the page. @param {Seen} a @param {Seen} b */
  const holds = (a, b) => b.first <= a.first && a.first <= b.last

  try {
    if (phone) {
      await page.evaluate(() => { const { cds } = /** @type {any} */ (window); cds.freeze(false); cds.tutorial?.skip(); cds.settings.open('general') })
      await wait(250)
      for (const what of ['[data-set=comicFolders]', '#comics[open] .choose:not([disabled])', '#comics[open]:has(.folders li:nth-child(2)) > .row .main']) {
        await page.waitForSelector(what, { timeout: 15000 })
        await page.click(what)
      }
    } else await settled(app)
    await until(`comics?.items.length === ${Object.keys(BOOKS).length}`)
    await page.evaluate(() => { for (const d of document.querySelectorAll('dialog')) d.close(); const { cds } = /** @type {any} */ (window); cds.freeze(false); cds.showCollection('all') })
    await until('window.cds.shown() && s.ready && !s.coming')
    await page.evaluate(() => {
      // At the picture itself, and not at what is asked for: the telephone's page reads them out of the file, with no request that says which.
      const w = /** @type {any} */ (window), src = /** @type {PropertyDescriptor} */ (Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'src'))
      /** @type {(() => void)[]} */
      let waiting = []
      Object.assign(w, { come: 1000, never: -1, goOn() { const all = waiting; waiting = []; for (const then of all) then() } })
      Object.defineProperty(HTMLImageElement.prototype, 'src', { ...src, async set(/** @type {string} */ url) {
        const [, n] = /\/res\/p(\d+)\.png$/.exec(this.dataset.bookSrc ?? '') ?? []
        while (n && (Number(n) >= w.come || Number(n) === w.never)) await new Promise((then) => waiting.push(() => then(undefined)))
        if (!n || this.isConnected) src.set?.call(this, url) // not that of a book shut meanwhile
      } })
    })

    for (const [title, turns] of /** @type {[string, number[]][]} */ ([['Even', [13, 17]], ['Last', [20]], ['Six', [2]], ['Right', [3]], ['Words', [5]]])) {
      await take(title)
      await open()
      for (const n of turns) {
        await turn(n)
        const was = await seen()
        const then = []
        for (let i = 0; i < 2; i++) { await shut(); await open(); then.push(await seen()) }
        is(was.page > 1 && then.every((it) => same(was, it)), `${title}, page ${was.page}, opens where it was shut`, [was, ...then].map((it) => `${it.page}/${it.pages} from ${it.first}`))
      }
      await shut()
      await away()
    }

    await take('Even')
    const start = await fourteen()
    const place = await kept()
    const five = []
    for (let i = 0; i < 5; i++) { await open(i % 2 ? 1000 : 0); await shut(); five.push(await kept()) }
    // The part of the chapter is another with fewer pictures there; the place in its words is not.
    const at = (/** @type {unknown} */ it) => String(it).match(/"at":\d+/g)?.join()
    await open()
    let now = await seen()
    is(Boolean(at(place)) && five.every((it) => at(it) === at(place)) && same(start, now), 'opened and shut five times, with and without its pictures, it is where it was', [`${start.page} from ${start.first}`, `${now.page} from ${now.first}`, at(place), at(five[4])])
    await shut()

    await fourteen()
    await open(10)
    const before = await seen()
    await turn(1)
    const turned = await seen()
    await letCome(1000)
    await came(pictures)
    now = await seen()
    is(turned.page === before.page + 1 && turned.first > before.last && holds(turned, now), 'a page turned while the pictures come is the one that stays', [before, turned, now])
    await shut()
    await open()
    is(same(now, await seen()), 'and it opens there again', [now, await seen()])
    await shut()

    const still = await fourteen()
    await open(5)
    await page.evaluate(() => { for (let i = 0; i < 3; i++) window.dispatchEvent(new KeyboardEvent('keydown', { key: '+' })) })
    await letCome(1000)
    await came(pictures)
    const larger = await seen()
    const letters = () => page.evaluate(() => /** @type {HTMLElement} */ (document.querySelector('.text-reader-flow')).style.fontSize)
    const large = await letters()
    await page.evaluate(() => { for (let i = 0; i < 3; i++) window.dispatchEvent(new KeyboardEvent('keydown', { key: '-' })) })
    now = await seen()
    is(large !== await letters() && holds(still, larger) && same(still, now), 'with other letters while the pictures come, and back', [still, large, larger, await letters(), now])
    await shut()

    const size = /** @type {import('puppeteer-core').Viewport} */ (page.viewport())
    await fourteen()
    await open(5)
    await page.setViewport({ ...size, width: phone ? size.height : 700, height: phone ? size.width : 900 })
    await wait(200)
    await letCome(1000)
    await came(pictures)
    const aside = await seen()
    await page.setViewport(size)
    await wait(300)
    now = await seen()
    is(aside.pages !== still.pages && holds(still, aside) && same(still, now), 'with the screen turned while the pictures come, and back', [still, aside, now])
    await shut()

    await fourteen()
    await open(1000, 1)
    const without = await seen()
    await shut()
    await open()
    now = await seen()
    is(holds(still, without) && same(still, now), 'with a picture that never comes, and the next time it does', [still, without, now])

    // Back from the next chapter it is the end of this one, and stays it.
    await turn(200)
    await page.waitForFunction(() => { const flow = document.querySelector('.text-reader-flow'); return flow?.textContent?.includes('harbour') && !flow.querySelector('img') }, { timeout: 10000 })
    await letCome(0)
    await turn(-1)
    await page.waitForFunction(() => document.querySelector('.text-reader-flow img'), { timeout: 10000 })
    await letCome(1000)
    await came(pictures)
    now = await seen()
    is(now.page === now.pages && now.pages > 9, 'back to the chapter before, its last page', now)
    await shut()
    await away()

    // To a note while the pictures come, and back.
    await take('Notes')
    await open(0)
    const noted = () => page.evaluate(() => {
      const box = /** @type {HTMLElement} */ (document.querySelector('.text-reader-viewport')).getBoundingClientRect()
      return ['a[data-book-href]', '[id$="-note"]'].map((what) => { const { left } = /** @type {HTMLElement} */ (document.querySelector(`.text-reader-flow ${what}`)).getBoundingClientRect(); return left > box.left - 2 && left < box.right })
    })
    await page.evaluate(() => /** @type {HTMLElement} */ (document.querySelector('.text-reader-flow a[data-book-href]')).click())
    await letCome(1000)
    await came(pictures)
    await seen()
    const there = await noted()
    await page.evaluate(() => /** @type {HTMLElement} */ (document.querySelector('.text-reader-back')).click())
    await seen()
    is(!there[0] && there[1] && (await noted())[0], 'to a note while the pictures come, and back', [there, await noted()])
    await shut()
    await away()

    // A place that 0.5.1 kept is only a part of the chapter, with all its pictures there.
    await page.evaluate(() => new Promise((done) => {
      const asked = indexedDB.open('shelfworn-reader', 1)
      asked.onsuccess = () => {
        const change = asked.result.transaction('kept', 'readwrite'), into = change.objectStore('kept')
        into.openCursor().onsuccess = (e) => {
          const at = /** @type {any} */ (e.target).result
          if (!at) return
          if (String(at.key).startsWith('text-place:')) at.update({ chapter: 0, fraction: 0.5 })
          at.continue()
        }
        change.oncomplete = () => { asked.result.close(); done(null) }
      }
    }))
    await take('Even')
    await open(0)
    await letCome(1000)
    await came(pictures)
    now = await seen()
    await shut()
    await open()
    is(now.page === Math.round((now.pages - 1) / 2) + 1 && same(now, await seen()), 'a place of the version before opens where it did, and stays', [now, await seen()])
    assert.deepEqual(app.wrong.filter((it) => !/404/.test(it)), [])
  } finally { await app.close() }
}

try {
  if (only !== 'pc') await look(true)
  if (only !== 'phone') await look(false)
  assert.deepEqual(wrong, [], 'a book opens at the words it was shut at')
} finally {
  await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(() => {})
}
process.exit()
