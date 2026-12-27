// node tools/media.mjs [--gpu] [--shots folder] [--only part,part]: music, comics and books on one shelf, in a real page
// on the PC and on a made-up telephone, with a made-up collection. `looks` goes from one to another and takes a book at
// random.
import assert from 'node:assert/strict'
import { cp, mkdir, stat, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import sharp from 'sharp'
import { openApp, settled, wait } from './comics/app.mjs'
import { makeComics } from './comics/made.mjs'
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

/** The made-up comics with some made-up books beside them, made once. */
export async function makeShelves(to = fileURLToPath(new URL('../dist/media', import.meta.url))) {
  if (await stat(join(to, 'made.txt')).catch(() => null)) return to
  await cp(await makeComics(), to, { recursive: true, filter: (path) => !path.endsWith('made.txt') })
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
    await (phone ? page.tap(selector) : page.click(selector))
    await wait(350)
  }
  const awake = async () => {
    if (phone) await page.evaluate(() => /** @type {any} */ (window).cds.hud.come())
    else {
      // From one side to the other: a mouse that shakes on the spot brings nothing.
      await page.mouse.move(600, 300)
      await page.mouse.move(800, 340)
    }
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
    }, { timeout: 90000 }, medium)
    await wait(1200)
  }
  const go = async (/** @type {string} */ medium) => {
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
