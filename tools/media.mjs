// node tools/media.mjs [--gpu] [--shots folder] [--only part,part]: music, comics and books on one shelf, in a real page
// on the PC and on a made-up telephone, with a made-up collection. `looks` is the switch and the menu of a telephone, and a
// book taken at random; `covers` draws the covers made for books; `new`, `three` and `old` walk in as somebody new with one
// folder, with three, and from 0.5.0 with only music, and count the taps. With `--shots`, `looks` is also every shelf on both.
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import sharp from 'sharp'
import { openComics } from '../server/library/comics/shelf.mjs'
import { openLibrary } from '../server/library/library.mjs'
import { openPage } from './browser.mjs'
import { makeMusic, openApp, settled, wait } from './comics/app.mjs'
import { COMICS, NOVELS, openPhone } from './made-phone.mjs'
import { BOOKS, again, makeShelves } from './made-shelves.mjs'
import { pretendCollection } from './pretend.mjs'
import { addFolder } from './folders.mjs'

const { values } = parseArgs({ options: { gpu: { type: 'boolean' }, shots: { type: 'string' }, only: { type: 'string' } } })
const gpu = Boolean(values.gpu)
const only = values.only?.split(',')
/** Where things are does not need every pixel. */
const query = gpu || values.shots ? '' : 'sharp=0.3'
const step = (/** @type {string} */ text) => console.log(`ok  ${text}`)
if (values.shots) await mkdir(values.shots, { recursive: true })

/** @typedef {import('./comics/app.mjs').App} App */
/** @param {App} app @param {boolean} phone */
function hands(app, phone) {
  const { page } = app
  const press = async (/** @type {string} */ selector) => {
    await page.waitForSelector(selector, { visible: true, timeout: 20000 }).catch(async (error) => {
      console.error('it cannot be pressed', selector, await page.evaluate((selector) => {
        const { cds } = /** @type {any} */ (window)
        const e = document.querySelector(selector)
        return {
          there: Boolean(e), shows: e && getComputedStyle(e).visibility, box: e?.getBoundingClientRect().toJSON(), body: document.body.className,
          hidden: [...document.querySelectorAll('#views, #media')].filter((e) => /** @type {HTMLElement} */ (e).hidden).map((e) => e.id), dialogs: [...document.querySelectorAll('dialog[open]')].map((e) => e.id),
          collection: cds.collection, chosen: cds.state.chosen?.album.id ?? null, then: Boolean(cds.state.then), holds: cds.comics?.holds(), hud: cds.hud.shown(), trace: /** @type {any} */ (window).mediaTrace
        }
      }, selector))
      throw error
    })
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
    if (values.shots) await wait(1200)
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
  /** Settings, at one of its sections. @param {string} at */
  const settings = async (at) => {
    await page.evaluate((at) => /** @type {any} */ (window).cds.settings.open(at), at)
    await wait(400)
  }
  return { press, awake, shot, shotEnd, on, go, menu, settings, shut, offered }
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
  await at.settings('general')
  await at.press('#settings [data-set=folders]')
  await addFolder(page)
  // Closing the panel starts a shelf transition asynchronously. Wait for it
  // before asking for Music, or that request can overtake the pending Comics.
  await page.waitForFunction(() => {
    const { cds } = /** @type {any} */ (window)
    return !(/** @type {HTMLDialogElement} */ (document.getElementById('music')).open) && cds.collection === 'comics' && !cds.state.then && cds.shown()
  }, { timeout: 90000 })
}

const place = await makeShelves()

// The covers made for the books that have none, side by side: as the page draws them.
await part('covers', async () => {
  const { page, close } = await openPage({ width: 400, height: 300, gpu, collection: pretendCollection(1), query: 'light', first: true })
  try {
    const drawn = await page.evaluate(async (books) => {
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
    await close()
  }
})

await part('looks', async () => {
  // On the PC there is only what `new` does there too.
  for (const phone of values.shots ? [false, true] : [true]) {
    const where = phone ? 'telephone' : 'PC'
    const app = await openApp({ phone, discs: 12, folders: [place], gpu, scale: phone && gpu ? 2.75 : 1, query })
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
        assert.deepEqual(await at.offered(), [], 'with only music there is no switch')
        await addComics(app)
      }
      await page.waitForFunction(() => document.querySelectorAll('#media:not([hidden]) button:not([hidden])').length === 4, { timeout: 90000 })
      assert.deepEqual(await at.offered(), ['All', 'Music', 'Comics', 'Books'])
      if (values.shots) for (const medium of ['all', 'music', 'comics', 'books']) {
        await at.go(medium)
        await at.awake()
        await at.shot(`shelf-${medium}`)
        await at.menu()
        await at.shot(`menu-${medium}`)
        await at.shotEnd(`menu-${medium}-end`)
        await at.shut()
      }
      // What the pictures were drawn at: a telephone's own screen has up to three pixels for each of the page's.
      const drawn = await page.evaluate(() => {
        const canvas = /** @type {HTMLCanvasElement} */ (document.querySelector('canvas'))
        return { pixels: +(canvas.width / canvas.clientWidth).toFixed(2), screen: devicePixelRatio, samples: /** @type {any} */ (window).cds.stage.videoState().samples }
      })
      step(`${where}: drawn with ${JSON.stringify(drawn)}`)

      if (phone) {
        // The narrowest telephone there is to speak of, in both languages: the four words stay on one line, inside.
        await page.setViewport({ width: 360, height: 740, deviceScaleFactor: gpu ? 3 : 1, isMobile: true, hasTouch: true })
        const speak = (/** @type {string} */ language) => page.evaluate((to) => /** @type {any} */ (window).cds.speak(to), language)
        const fits = async (/** @type {string} */ language, /** @type {string} */ words) => {
          const row = await page.evaluate((words) => [...document.querySelectorAll(words)].filter((b) => b.checkVisibility()).map((b) => {
            const { left, right, top } = b.getBoundingClientRect()
            return { left, right, top: Math.round(top), cut: b.scrollWidth > b.clientWidth + 1 }
          }), words)
          assert.equal(row.length, 4)
          assert.equal(new Set(row.map((b) => b.top)).size, 1, `${language}: on one line`)
          assert.ok(row.every((b) => b.left >= 0 && b.right <= 360 && !b.cut), `${language}: ${JSON.stringify(row)}`)
        }
        await at.go('all')
        for (const language of ['es', 'en']) {
          await speak(language)
          await at.awake()
          await at.shot(`narrow-${language}`)
          await fits(language, '#media button')
        }
        await at.menu()
        for (const language of ['es', 'en']) {
          await speak(language)
          await at.shot(`narrow-${language}-menu`)
          await fits(language, '#menu .shows button')
        }
        // The die is the only way to a pick, but for a controller and a television's remote, which cannot reach it.
        assert.equal(await page.$eval('#menu [data-act=surprise]', (e) => /** @type {HTMLElement} */ (e).hidden), true)
        await at.shut()
        step(`${where}: four words fit 360 px in Spanish and in English`)
        await page.setViewport({ width: 393, height: 851, deviceScaleFactor: gpu ? 2.75 : 1, isMobile: true, hasTouch: true })
      }
      await at.go('books')

      // A book at random, to the hand.
      await at.awake()
      if (phone) await at.press('#surprise')
      else await page.keyboard.press('r')
      await page.waitForFunction(() => /** @type {any} */ (window).cds.comics.holds() === 'hand', { timeout: 30000 })
      if (values.shots) await wait(1800)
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
    const it = await openPhone({ discs: DISCS, gpu, scale: gpu ? 2.75 : 1, ...(who === 'new' ? { beside: one } : { comics: apart.comics, books: apart.books }) })
    await it.page.goto(`http://127.0.0.1:${it.port}/?${query}`)
    picks = who === 'three' ? [it.phone.picks, COMICS, NOVELS] : [it.phone.picks]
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
    const it = await openPage({ width: 1440, height: 810, gpu, library, comics, first: true, query: gpu ? '' : `light&${query}`, choose: async () => picks.shift() ?? null })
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
  /** So many folders are in the list, and all of them were read. */
  const read = async (/** @type {number} */ n) => {
    await page.waitForFunction((n) => document.querySelectorAll('#folders li').length === n, { timeout: 30000 }, n)
    await page.waitForSelector('#again[aria-disabled=false]', { timeout: 60000 })
  }
  const begun = () => page.waitForFunction(() => /** @type {any} */ (window).cds?.begun && /** @type {any} */ (window).cds.shown(), { timeout: 90000 })
  /** A tap on what is in front, where it is drawn. */
  const front = async () => {
    await page.waitForFunction(() => {
      const { cds } = /** @type {any} */ (window)
      return cds.state.scroll === cds.state.goal && !cds.state.then && cds.shown() && (cds.collection === 'music' || cds.comics.state().ready)
    }, { timeout: 90000 })
    const { x, y } = await page.evaluate(() => {
      const { cds } = /** @type {any} */ (window)
      const c = cds.stage.discAt(cds.placed()[cds.slots().indexOf(Math.round(cds.state.goal))])
      return { x: (c.x / 2 + 0.5) * innerWidth, y: (0.5 - c.y / 2) * innerHeight }
    })
    taps++
    await (phone ? page.touchscreen.tap(x, y) : page.mouse.click(x, y))
  }
  const inHand = (/** @type {'comics' | 'books'} */ shelf) => page.waitForFunction((shelf) => {
    const { cds } = /** @type {any} */ (window)
    return cds.collection === shelf && cds.comics.holds() === 'hand'
  }, { timeout: 30000 }, shelf)
  const putBack = async () => {
    // One step at a time: a lid that is open is closed first.
    if (await page.evaluate(() => Boolean(/** @type {any} */ (window).cds.state.chosen?.opening))) await page.keyboard.press('Escape')
    await page.keyboard.press('Escape')
    await page.waitForFunction(() => {
      const { cds } = /** @type {any} */ (window)
      return !cds.state.chosen && !cds.state.then && !cds.comics?.holds()
    }, { timeout: 30000 })
  }
  /** Nothing is said over the shelf. */
  const quiet = async () => assert.equal(await page.evaluate(() => document.querySelector('dialog[open], #note.on')?.id ?? null), null)
  /** @type {string[]} */
  const counted = []
  try {
    if (phone) await page.waitForFunction(() => document.getElementById('music'), { timeout: 30000 })
    if (who === 'old') {
      await begun()
      await page.evaluate(() => /** @type {any} */ (window).cds.tutorial.skip())
      await wait(1500)
      await quiet()
      assert.deepEqual(await at.offered(), [], 'with only music there is no switch')
      counted.push('first disc on the shelf: 0 taps')
      await at.awake()
      await tap('#more')
      await tap('#menu .settings-row')
      assert.equal(await page.$eval('#settings [data-set=folders]', (e) => e.textContent), 'Where is your collection?')
      await at.shot('old-menu')
      await tap('#settings [data-set=folders]')
      await page.waitForSelector('#music[open] #choose:enabled')
      await choose('#choose')
      await read(2)
      await tap('#done')
      await page.waitForFunction(() => /** @type {any} */ (window).cds.collection === 'comics', { timeout: 90000 })
    } else {
      await page.waitForFunction(() => /** @type {HTMLDialogElement} */ (document.getElementById('music')).open && !(/** @type {HTMLButtonElement} */ (document.getElementById('choose')).disabled), { timeout: 30000 })
      await wait(500)
      await at.shot(`${who}-first-run`)
      await choose('#choose')
      if (who === 'three') {
        await read(1)
        await choose('#choose')
        await read(2)
        await choose('#choose')
        await read(3)
        await tap('#done')
        await page.waitForFunction(() => /** @type {any} */ (window).cds?.begun && /** @type {any} */ (window).cds.collection === 'all', { timeout: 90000 })
      } else {
        await read(1)
        await tap('#done')
      }
      await begun()
      await page.evaluate(() => /** @type {any} */ (window).cds.tutorial.skip())
      await wait(1000)
      await quiet()
    }
    const toShelf = taps
    /** The comic the shelf is left at. */
    let left = ''
    if (who === 'new') counted.push(`first disc on the shelf: ${toShelf} taps`)
    else counted.push(`first comic on the shelf: ${toShelf} taps`)
    await page.waitForFunction(() => document.querySelectorAll('#media:not([hidden]) button:not([hidden])').length === 4, { timeout: 90000 })
    assert.deepEqual(await at.offered(), ['All', 'Music', 'Comics', 'Books'])

    // The first disc, comic and book, each in the hand, counted as from the shelf the person arrived at. Which folders it all
    // came from changes nothing of this: once for each screen.
    for (const medium of /** @type {('music' | 'comics' | 'books')[]} */ (who === 'new' ? ['music', 'comics', 'books'] : [])) {
      taps = toShelf
      if (medium !== 'music') {
        await at.awake()
        await tap(`#media [data-medium=${medium}]`)
        await at.on(medium)
      }
      await front()
      if (medium === 'music') {
        await page.waitForFunction(() => /** @type {any} */ (window).cds.state.near === 1, { timeout: 20000 })
        counted.push(`first disc in the hand: ${taps} taps`)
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
      if (medium === 'comics') left = await page.evaluate(() => { const { cds } = /** @type {any} */ (window); cds.state.goal = 3; cds.wake(); return cds.rows.album(3).id })
    }
    if (who === 'new') {
      await at.go('all')
      await at.go('comics')
      assert.equal(await page.evaluate(() => { const { cds } = /** @type {any} */ (window); return cds.rows.album(Math.round(cds.state.goal)).id }), left, 'it is where it was left')
      assert.ok(await page.evaluate(() => /** @type {any} */ (window).cds.now.playing), 'the music goes on')
    }
    await quiet()
    step(`${where}: ${counted.join('; ')}${who === 'new' ? '; the music goes on and each medium keeps its place' : ''}`)
  } finally {
    await app.close()
  }
}
try {
  for (const who of /** @type {const} */ (['new', 'three', 'old'])) await part(who, async () => {
    // Somebody with only music on a telephone adds the comics in `looks`.
    for (const phone of who === 'old' ? [false] : [false, true]) await walkIn(phone, who)
  })
} finally {
  await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(() => {})
}
