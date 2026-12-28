// node tools/media.mjs [--gpu] [--shots folder] [--only part,part]: music, comics and books on one shelf, in a real page
// on the PC and on a made-up telephone, with a made-up collection. `looks` goes from one to another and takes a book at
// random; `covers` draws the covers made for books; `new`, `three` and `old` walk in as somebody new with one folder, with
// three, and from 0.5.0 with only music, and count the taps to the first disc, comic and book.
import assert from 'node:assert/strict'
import { cp, link, mkdir, mkdtemp, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import sharp from 'sharp'
import { openComics } from '../server/library/comics/shelf.mjs'
import { openLibrary } from '../server/library/library.mjs'
import { openPage } from './browser.mjs'
import { makeMusic, openApp, settled, wait } from './comics/app.mjs'
import { makeComics } from './comics/made.mjs'
import { COMICS, NOVELS, openPhone } from './made-phone.mjs'
import { zipOf } from './reader/zip.mjs'

const { values } = parseArgs({ options: { gpu: { type: 'boolean' }, shots: { type: 'string' }, only: { type: 'string' } } })
const gpu = Boolean(values.gpu)
const only = values.only?.split(',')
const step = (/** @type {string} */ text) => console.log(`ok  ${text}`)
if (values.shots) await mkdir(values.shots, { recursive: true })

export const BOOKS = /** @type {const} */ ([
  ['Clara Paz', 'The Orchard Ledger'], ['Clara Paz', 'A Winter of Small Lamps'], ['Tomás Ibarra', 'La casa de los relojes'],
  ['N. Okafor', 'Salt Roads'], ['N. Okafor', 'The Cartographer Who Would Not Draw the Sea'], ['June Halloway', 'Minor Weather'],
  ['June Halloway', 'Sunday Index'], ['Ana Ruiz', 'Cartas desde el puerto']
])

/** An EPUB of made-up text, with no cover. @param {string} author @param {string} title */
function epubOf(author, title) {
  const chapter = (/** @type {number} */ n) => `<html xmlns="http://www.w3.org/1999/xhtml"><head><title>${n}</title></head><body><h1>Chapter ${n}</h1>${'<p>The lamps along the quay were lit one after another, and nobody in the town could say who had started the habit.</p>'.repeat(30)}</body></html>`
  const opf = `<?xml version="1.0" encoding="utf-8"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>${title}</dc:title><dc:creator>${author}</dc:creator><dc:date>2019</dc:date></metadata><manifest><item id="c1" href="c1.xhtml" media-type="application/xhtml+xml"/><item id="c2" href="c2.xhtml" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="c1"/><itemref idref="c2"/></spine></package>`
  return zipOf(/** @type {[string, Buffer][]} */ ([
    ['mimetype', 'application/epub+zip'],
    ['META-INF/container.xml', '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>'],
    ['content.opf', opf], ['c1.xhtml', chapter(1)], ['c2.xhtml', chapter(2)]
  ].map(([name, text]) => [name, Buffer.from(text)])))
}

/**
 * A folder again somewhere else, each file under another name and not written twice: the volumes are half a gigabyte, and
 * nothing here writes in them. What is on another disk is copied. @param {string} from @param {string} to @param {(path: string) => boolean} [filter]
 */
const again = (from, to, filter = () => true) => cp(from, to, {
  recursive: true,
  filter: async (path, at) => {
    if (!filter(path)) return false
    if ((await stat(path)).isDirectory()) return true
    await mkdir(dirname(at), { recursive: true })
    return link(path, at).then(() => false, () => true)
  }
})

/** The made-up comics with some made-up books beside them, made once. */
export async function makeShelves(to = fileURLToPath(new URL('../dist/media', import.meta.url))) {
  if (await stat(join(to, 'made.txt')).catch(() => null)) return to
  await again(await makeComics(), to, (path) => !path.endsWith('made.txt'))
  for (const [author, title] of BOOKS) {
    const at = join(to, 'Books', author, `${title}.epub`)
    await mkdir(dirname(at), { recursive: true })
    await writeFile(at, epubOf(author, title))
  }
  await writeFile(join(to, 'made.txt'), 'made up by tools/media.mjs')
  return to
}

/** @typedef {import('./comics/app.mjs').App} App */
/** @param {App} app @param {boolean} phone */
function hands(app, phone) {
  const { page } = app
  const press = async (/** @type {string} */ selector) => {
    await page.waitForSelector(selector, { visible: true, timeout: 20000 })
    // What comes and goes fades: a press before it is there goes to what is behind.
    await page.waitForFunction(() => !document.body.matches('.quiet, .coming'), { timeout: 20000 })
    if (selector.startsWith('#media ')) await page.evaluate((selector) => {
      const w = /** @type {any} */ (window)
      const b = /** @type {HTMLButtonElement} */ (document.querySelector(selector))
      const r = b.getBoundingClientRect()
      w.mediaTrace = { clicked: false, hit: document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)?.outerHTML.slice(0, 160), before: { collection: w.cds.collection, then: Boolean(w.cds.state.then), holds: w.cds.comics?.holds() } }
      b.addEventListener('click', () => {
        const { cds } = w
        Object.assign(w.mediaTrace, { clicked: true, collection: cds.collection, then: Boolean(cds.state.then), holds: cds.comics?.holds(), pressed: b.getAttribute('aria-pressed') })
      }, { once: true, capture: true })
    }, selector)
    await (phone ? page.tap(selector) : page.click(selector))
    await wait(350)
  }
  const awake = async () => {
    // Keep the controls up while a slow software-rendered page receives a tap.
    await page.evaluate(() => /** @type {any} */ (window).cds.hud.come(60000))
    await wait(350)
  }
  const shot = async (/** @type {string} */ name) => {
    if (!values.shots) return
    const path = join(values.shots, `${phone ? 'phone' : 'pc'}-${name}.png`)
    await page.screenshot({ path: /** @type {`${string}.png`} */ (path) })
  }
  /** The medium is on the shelf and drawn. @param {string} medium */
  const on = async (medium) => {
    await page.waitForFunction((to) => {
      const { cds } = /** @type {any} */ (window)
      return cds.collection === to && cds.shown() && (to === 'music' || cds.comics.state().ready)
    }, { timeout: 90000 }, medium).catch(async (error) => {
      console.error('shelf did not arrive', medium, await page.evaluate(() => {
        const { cds } = /** @type {any} */ (window)
        return { collection: cds.collection, shown: cds.shown(), comics: cds.comics?.state(), dialogs: [...document.querySelectorAll('dialog[open]')].map((e) => e.id), trace: /** @type {any} */ (window).mediaTrace }
      }))
      throw error
    })
    await wait(1200)
  }
  const go = async (/** @type {string} */ medium) => {
    // A shelf change is refused while the preceding transition is finishing.
    await page.waitForFunction(() => !/** @type {any} */ (window).cds.state.then, { timeout: 30000 })
    await awake()
    await press(`#media [data-medium=${medium}]`)
    await on(medium)
  }
  const menu = async () => {
    await awake()
    await press('#more')
    await page.waitForFunction(() => /** @type {HTMLDialogElement} */ (document.getElementById('menu')).open)
    await wait(700)
    // It keeps the place it was left at; the pictures are of its start.
    await page.evaluate(() => document.querySelectorAll('#menu *').forEach((e) => { e.scrollTop = 0 }))
    await wait(150)
  }
  const shotEnd = async (/** @type {string} */ name) => {
    await page.evaluate(() => document.querySelectorAll('#menu *').forEach((e) => { e.scrollTop = e.scrollHeight }))
    await wait(150)
    await shot(name)
  }
  const shut = async () => {
    await page.keyboard.press('Escape')
    await page.waitForFunction(() => !(/** @type {HTMLDialogElement} */ (document.getElementById('menu')).open))
    await wait(500)
  }
  /** The words of the switch over the shelf, those that show. */
  const offered = () => page.$$eval('#media:not([hidden]) button:not([hidden])', (all) => all.map((b) => b.textContent))
  return { press, awake, shot, shotEnd, on, go, menu, shut, offered }
}

/** @param {string} name @param {() => Promise<void>} run */
async function part(name, run) {
  if (only && !only.includes(name)) return
  console.log(`\n${name}`)
  await run()
}

/** A telephone starts with its music's folder only: the other one is added from the menu, as a person does. @param {App} app */
async function addComics(app) {
  const { page } = app
  const at = hands(app, true)
  await at.menu()
  await at.press('[data-act=comicFolders]')
  await at.press('#comics .choose')
  await at.press('#comics > .row .main')
  await page.waitForFunction(() => /\d+ volumes/.test(document.querySelector('#comics .says')?.textContent ?? ''), { timeout: 60000 })
  if (await page.$eval('#comics', (e) => /** @type {HTMLDialogElement} */ (e).open)) await at.press('#comics > .row .main')
  // Closing the panel starts a shelf transition asynchronously. Wait for it
  // before asking for Music, or that request can overtake the pending Comics.
  await page.waitForFunction(() => {
    const { cds } = /** @type {any} */ (window)
    return !(/** @type {HTMLDialogElement} */ (document.getElementById('comics')).open) && cds.collection === 'comics' && !cds.state.then && cds.shown()
  }, { timeout: 90000 })
}

const place = await makeShelves()

// The covers made for the books that have none, side by side: as the page draws them.
await part('covers', async () => {
  const app = await openApp({ discs: 1, folders: [place] })
  try {
    const drawn = await app.page.evaluate(async (books) => {
      const from = '/src/book-cover.js'
      const { bookCover, lookOf } = await import(from)
      return Promise.all(books.map(async ([author, title]) => ({
        design: lookOf(title, author).design,
        png: btoa(Array.from(new Uint8Array(await bookCover({ title, series: title, author })), (b) => String.fromCharCode(b)).join(''))
      })))
    }, BOOKS)
    const designs = new Set(drawn.map((d) => d.design))
    assert.ok(designs.size >= 3, `only ${[...designs]}`)
    if (values.shots) {
      const covers = await Promise.all(drawn.map(async ({ png }, i) => ({ input: await sharp(Buffer.from(png, 'base64')).resize(320, 480).toBuffer(), left: (i % 4) * 336 + 16, top: Math.floor(i / 4) * 496 + 16 })))
      await sharp({ create: { width: 4 * 336 + 16, height: 2 * 496 + 16, channels: 3, background: '#111' } }).composite(covers).png().toFile(join(values.shots, 'covers.png'))
    }
    step(`covers: ${drawn.length} books in ${designs.size} designs`)
  } finally {
    await app.close()
  }
})

await part('looks', async () => {
  for (const phone of [false, true]) {
    const where = phone ? 'telephone' : 'PC'
    const app = await openApp({ phone, discs: 12, folders: [place], gpu, scale: phone && gpu ? 2.75 : 1 })
    const { page } = app
    const at = hands(app, phone)
    try {
      await settled(app)
      await page.evaluate(() => {
        const { cds } = /** @type {any} */ (window)
        cds.freeze(false)
        cds.tutorial.skip()
      })
      if (phone) {
        await addComics(app)
        await at.go('music')
      }
      await page.waitForFunction(() => document.querySelectorAll('#media:not([hidden]) button:not([hidden])').length === 4, { timeout: 90000 })
      assert.deepEqual(await at.offered(), ['All', 'Music', 'Comics', 'Books'])
      for (const medium of ['all', 'music', 'comics', 'books']) {
        await at.go(medium)
        await at.awake()
        await at.shot(`shelf-${medium}`)
        await at.menu()
        await at.shot(`menu-${medium}`)
        await at.shotEnd(`menu-${medium}-end`)
        await at.shut()
      }
      step(`${where}: four words on the switch, each with its shelf and its menu`)

      // What the pictures were drawn at: a telephone's own screen has up to three pixels for each of the page's.
      const drawn = await page.evaluate(() => {
        const canvas = /** @type {HTMLCanvasElement} */ (document.querySelector('canvas'))
        return { pixels: +(canvas.width / canvas.clientWidth).toFixed(2), screen: devicePixelRatio, samples: /** @type {any} */ (window).cds.stage.videoState().samples }
      })
      step(`${where}: drawn with ${JSON.stringify(drawn)}`)

      // The die is the only way to a pick, but for a controller and a television's remote, which cannot reach it.
      await at.menu()
      assert.equal(await page.$eval('#menu [data-act=surprise]', (e) => /** @type {HTMLElement} */ (e).hidden), true)
      await at.shut()
      if (phone) {
        // The narrowest telephone there is to speak of, in both languages: the four words stay on one line, inside.
        await page.setViewport({ width: 360, height: 740, deviceScaleFactor: gpu ? 3 : 1, isMobile: true, hasTouch: true })
        for (const language of ['es', 'en']) {
          await page.evaluate((to) => /** @type {any} */ (window).cds.speak(to), language)
          await at.go('all')
          await at.awake()
          await at.shot(`narrow-${language}`)
          const fits = () => page.evaluate(() => {
            const shown = (/** @type {string} */ words) => [...document.querySelectorAll(words)].filter((b) => b.checkVisibility())
            return ['#media button', '#menu .shows button'].map((words) => shown(words).map((b) => {
              const { left, right, top, height } = b.getBoundingClientRect()
              return { left, right, top: Math.round(top), height, cut: b.scrollWidth > b.clientWidth + 1 }
            }))
          })
          const onShelf = (await fits())[0]
          await at.menu()
          await at.shot(`narrow-${language}-menu`)
          const inMenu = (await fits())[1]
          await at.shut()
          for (const row of [onShelf, inMenu]) {
            assert.equal(row.length, 4)
            assert.equal(new Set(row.map((b) => b.top)).size, 1, `${language}: on one line`)
            assert.ok(row.every((b) => b.left >= 0 && b.right <= 360 && !b.cut), `${language}: ${JSON.stringify(row)}`)
          }
        }
        step(`${where}: four words fit 360 px in Spanish and in English`)
        await page.setViewport({ width: 393, height: 851, deviceScaleFactor: gpu ? 2.75 : 1, isMobile: true, hasTouch: true })
      }
      await at.go('books')

      // A book at random, to the hand.
      await at.awake()
      if (phone) await at.press('#surprise')
      else await page.keyboard.press('r')
      await page.waitForFunction(() => /** @type {any} */ (window).cds.comics.holds() === 'hand', { timeout: 30000 })
      await wait(1800)
      await at.awake()
      await at.shot('book-in-hand')
      await at.menu()
      assert.equal(await page.$eval('#menu [data-act=move]', (e) => e.textContent), 'Move to Comics')
      await at.shot('menu-book-in-hand')
      await at.shut()
      step(`${where}: a book taken at random, closed, and the menu can move it`)
    } finally {
      await app.close()
    }
  }
})

// --- Somebody walking in --------------------------------------------------------------------------------------------
const DISCS = 8
const root = await mkdtemp(join(tmpdir(), 'shelfworn-walk-'))
// What they have, each medium apart, with nothing in it that cannot be opened.
const apart = { music: join(root, 'Music'), comics: join(root, 'Comics'), books: join(root, 'Novels') }
await makeMusic(apart.music, DISCS, true)
await again(place, apart.comics, (path) => !/made\.txt$|\.cbr$|[\\/]Books$/.test(path))
await again(join(place, 'Books'), apart.books)

/** @param {boolean} phone @param {'new' | 'three' | 'old'} who */
async function walkIn(phone, who) {
  const where = `${phone ? 'telephone' : 'PC'}, ${who === 'new' ? 'one folder' : who === 'three' ? 'three folders' : 'from 0.5.0'}`
  // One folder with everything in it, as somebody keeps it.
  const one = join(root, `one-${phone}-${who}`, 'Collection')
  if (who === 'new') {
    await again(apart.comics, join(one, 'Comic'))
    await again(apart.books, join(one, 'Book'))
    if (!phone) await makeMusic(join(one, 'Music'), DISCS, true)
  }
  const old = join(root, `old-${phone}`, 'Reading')
  if (who === 'old') {
    await again(apart.comics, old)
    await again(apart.books, join(old, 'Books'))
  }
  // Which folder the window of folders gives back, in turn.
  /** @type {string[]} */
  let picks
  /** @type {App} */
  let app
  /** @type {(folder: string) => void} */
  let next = () => {}
  if (phone) {
    const it = await openPhone({ discs: DISCS, gpu, scale: gpu ? 2.75 : 1, ...(who === 'new' ? { beside: one } : { comics: who === 'old' ? old : apart.comics, books: apart.books }) })
    await it.page.goto(`http://127.0.0.1:${it.port}/`)
    picks = who === 'three' ? [it.phone.picks, COMICS, NOVELS] : who === 'old' ? [it.phone.picks, COMICS] : [it.phone.picks]
    next = (folder) => { it.phone.picks = folder }
    app = /** @type {App} */ (/** @type {unknown} */ (it))
  } else {
    picks = who === 'three' ? [apart.music, apart.comics, apart.books] : who === 'old' ? [old] : [one]
    const data = join(root, `data-${who}`)
    const library = await openLibrary({ data, before: '', find: async () => [] })
    if (who === 'old') {
      await library.setFolders([apart.music])
      await library.refresh()
    }
    const comics = await openComics({ data })
    const it = await openPage({ width: 1440, height: 810, gpu, library, comics, first: true, query: gpu ? '' : 'light', choose: async () => picks.shift() ?? null })
    app = /** @type {App} */ (/** @type {unknown} */ (it))
  }
  const { page } = app
  const at = hands(app, phone)
  let taps = 0
  const tap = async (/** @type {string} */ selector) => {
    if (selector.startsWith('#media ')) await page.waitForFunction(() => !/** @type {any} */ (window).cds.state.then, { timeout: 30000 })
    taps++
    await at.press(selector)
  }
  /** The window of folders of the telephone gives the next one. */
  const choose = async (/** @type {string} */ selector) => {
    if (phone) next(/** @type {string} */ (picks.shift()))
    await tap(selector)
  }
  const begun = () => page.waitForFunction(() => /** @type {any} */ (window).cds?.begun && /** @type {any} */ (window).cds.shown(), { timeout: 90000 })
  /** A tap on what is in front, where it is drawn. */
  const front = async () => {
    await page.waitForFunction(() => {
      const { cds } = /** @type {any} */ (window)
      return cds.state.scroll === cds.state.goal && !cds.state.then && cds.shown() && (cds.collection === 'music' || cds.comics.state().ready)
    }, { timeout: 90000 })
    await wait(900)
    const { x, y } = await page.evaluate(() => {
      const { cds } = /** @type {any} */ (window)
      const c = cds.stage.discAt(cds.placed()[cds.slots().indexOf(Math.round(cds.state.goal))])
      return { x: (c.x / 2 + 0.5) * innerWidth, y: (0.5 - c.y / 2) * innerHeight }
    })
    taps++
    await (phone ? page.touchscreen.tap(x, y) : page.mouse.click(x, y))
    await wait(900)
  }
  const inHand = (/** @type {'comics' | 'books'} */ shelf) => page.waitForFunction((shelf) => {
    const { cds } = /** @type {any} */ (window)
    return cds.collection === shelf && cds.comics.holds() === 'hand'
  }, { timeout: 30000 }, shelf)
  const putBack = async () => {
    await page.keyboard.press('Escape')
    await page.waitForFunction(() => {
      const { cds } = /** @type {any} */ (window)
      return !cds.state.chosen && !cds.state.then && !cds.comics?.holds()
    }, { timeout: 30000 })
    await wait(600)
  }
  /** Nothing is said over the shelf. */
  const quiet = async () => assert.equal(await page.evaluate(() => document.querySelector('dialog[open], #note.on')?.id ?? null), null)
  /** @type {string[]} */
  const counted = []
  try {
    if (phone) await page.waitForFunction(() => document.getElementById('music'), { timeout: 30000 })
    if (who === 'old') {
      if (phone) {
        // As 0.5.0 left it: the music's folder chosen, and none of comics.
        await page.waitForFunction(() => /** @type {HTMLDialogElement} */ (document.getElementById('music')).open && !(/** @type {HTMLButtonElement} */ (document.getElementById('choose')).disabled), { timeout: 30000 })
        next(/** @type {string} */ (picks.shift()))
        await page.click('#choose')
        await page.waitForFunction(() => !(/** @type {HTMLButtonElement} */ (document.getElementById('done')).disabled))
        await page.click('#done')
        await begun()
        await page.evaluate(() => fetch('/api/comics/folders', { method: 'POST', body: JSON.stringify({ folders: [] }) }))
        await page.reload()
      }
      await begun()
      await page.evaluate(() => /** @type {any} */ (window).cds.tutorial.skip())
      await wait(1500)
      await quiet()
      assert.deepEqual(await at.offered(), [], 'with only music there is no switch')
      counted.push('first disc on the shelf: 0 taps')
      await at.awake()
      await tap('#more')
      assert.equal(await page.$eval('#menu [data-act=comicFolders]', (e) => e.getAttribute('aria-label')), 'Add comics or books…')
      await at.shot('old-menu')
      await tap('#menu [data-act=comicFolders]')
      await choose('#comics .choose')
      await tap('#comics > .row .main')
      await page.waitForFunction(() => /** @type {any} */ (window).cds.collection === 'comics', { timeout: 90000 })
    } else {
      await page.waitForFunction(() => /** @type {HTMLDialogElement} */ (document.getElementById('music')).open && !(/** @type {HTMLButtonElement} */ (document.getElementById('choose')).disabled), { timeout: 30000 })
      await wait(500)
      await at.shot(`${who}-first-run`)
      await choose('#choose')
      if (who === 'three') {
        await tap('#to-comics')
        await choose('#comics .choose')
        await choose('#comics .choose')
        await tap('#comics > .row .main')
        await page.waitForFunction(() => /** @type {any} */ (window).cds?.begun && /** @type {any} */ (window).cds.collection === 'comics', { timeout: 90000 })
      } else await tap('#done')
      await begun()
      await page.evaluate(() => /** @type {any} */ (window).cds.tutorial.skip())
      await wait(1000)
      await quiet()
    }
    const toShelf = taps
    if (who === 'new') counted.push(`first disc on the shelf: ${toShelf} taps`)
    else counted.push(`first comic on the shelf: ${toShelf} taps`)
    await page.waitForFunction(() => document.querySelectorAll('#media:not([hidden]) button:not([hidden])').length === 4, { timeout: 90000 })

    // The first disc, comic and book, each in the hand: counted as from the shelf the person arrived at.
    const arrived = await page.evaluate(() => /** @type {any} */ (window).cds.collection)
    for (const medium of /** @type {const} */ (['music', 'comics', 'books'])) {
      if (arrived !== await page.evaluate(() => /** @type {any} */ (window).cds.collection)) await at.go(arrived)
      taps = toShelf
      if (medium !== arrived) {
        await at.awake()
        await tap(`#media [data-medium=${medium}]`)
        await at.on(medium)
      }
      await front()
      if (medium === 'music') {
        await page.waitForFunction(() => /** @type {any} */ (window).cds.state.chosen, { timeout: 20000 })
        counted.push(`first disc in the hand: ${taps} taps`)
        await wait(2500)
        if (!(await page.evaluate(() => /** @type {any} */ (window).cds.now.playing))) {
          // A closed case has no play button. Open it before asking to play.
          const point = await page.evaluate(() => {
            const { cds } = /** @type {any} */ (window)
            const c = cds.stage.discAt(cds.placed()[0])
            return { x: (c.x / 2 + 0.5) * innerWidth, y: (0.5 - c.y / 2) * innerHeight }
          })
          taps++
          await (phone ? page.touchscreen.tap(point.x, point.y) : page.mouse.click(point.x, point.y))
          await page.waitForFunction(() => /** @type {any} */ (window).cds.state.chosen?.opening, { timeout: 20000 })
          await at.awake()
          await tap('#play')
          await page.waitForFunction(() => /** @type {any} */ (window).cds.now.playing, { timeout: 20000 })
        }
        counted.push(`first disc sounding: ${taps} taps`)
      } else {
        await inHand(medium)
        counted.push(`first ${medium === 'comics' ? 'comic' : 'book'} in the hand: ${taps} taps`)
      }
      await putBack()
    }
    assert.ok(await page.evaluate(() => /** @type {any} */ (window).cds.now.playing), 'the music goes on')
    // Each keeps its place. Which folders it all came from changes nothing of this: once for each screen.
    if (who === 'new') {
      await at.go('comics')
      await page.evaluate(() => { const { cds } = /** @type {any} */ (window); cds.state.goal = 3; cds.wake() })
      await wait(1500)
      const left = await page.evaluate(() => /** @type {any} */ (window).cds.rows.album(3).id)
      await at.go('books')
      await at.go('comics')
      assert.equal(await page.evaluate(() => { const { cds } = /** @type {any} */ (window); return cds.rows.album(Math.round(cds.state.goal)).id }), left, 'it is where it was left')
      assert.ok(await page.evaluate(() => /** @type {any} */ (window).cds.now.playing), 'the music goes on')
    }
    await quiet()
    step(`${where}: ${counted.join('; ')}; the music goes on${who === 'new' ? ' and each medium keeps its place' : ''}`)
  } finally {
    await app.close()
  }
}
try {
  for (const who of /** @type {const} */ (['new', 'three', 'old'])) await part(who, async () => {
    for (const phone of [false, true]) await walkIn(phone, who)
  })
} finally {
  await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(() => {})
}
