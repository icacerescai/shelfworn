// Comics and books are read in parts, and each part is told of as it comes. All of them reach the shelf: also when the shelf
// is still being made as the next part comes, which a slow telephone does, and when one is in the hand or being read, which
// stays there. On the telephone's page, in a hidden browser without the graphics card, over made-up files.
//
//   node tools/comics/parts.mjs
import assert from 'node:assert/strict'
import { Buffer } from 'node:buffer'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import process from 'node:process'
import sharp from 'sharp'
import { COMICS, openPhone } from '../made-phone.mjs'
import { zipOf } from '../reader/zip.mjs'
import { askComics, wait } from './app.mjs'

const EACH = 14 // comics, and as many books: four are read at a time, and slowly, so they come in several parts
const root = await mkdtemp(join(tmpdir(), 'shelfworn-parts-'))
const cover = await sharp({ create: { width: 400, height: 600, channels: 3, background: '#486' } }).jpeg().toBuffer()
const entry = (/** @type {string} */ name, /** @type {string} */ body) => /** @type {[string, Buffer]} */ ([name, Buffer.from(body)])
/** One comic and one book more. @param {number} n */
async function add(n) {
  await writeFile(join(root, `Harbour ${String(n).padStart(2, '0')}.cbz`), zipOf(Array.from({ length: 6 }, (_, i) => /** @type {[string, Buffer]} */ ([`${i}.jpg`, cover]))))
  await writeFile(join(root, `Book ${n}.epub`), zipOf([
    entry('mimetype', 'application/epub+zip'),
    entry('META-INF/container.xml', '<container><rootfiles><rootfile full-path="book.opf"/></rootfiles></container>'),
    entry('book.opf', `<package><metadata><title>Book ${n}</title></metadata><manifest><item id="cover" href="cover.jpg" media-type="image/jpeg" properties="cover-image"/><item id="one" href="one.xhtml" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="one"/></spine></package>`),
    ['cover.jpg', cover],
    entry('one.xhtml', '<html><body><p>Written for this.</p></body></html>')
  ]))
}
for (let n = 1; n <= EACH; n++) await add(n)

const { page, phone, port, wrong, close } = await openPhone({ discs: 2, comics: root, reading: 150 })
try {
  // Once it is told to, the next base that is opened for the volumes answers late: it is that of the shelf that is being made.
  await page.evaluateOnNewDocument(() => {
    const w = /** @type {any} */ (window)
    w.late = { next: false, answered: false }
    const open = IDBFactory.prototype.open
    IDBFactory.prototype.open = function (/** @type {string} */ name, /** @type {number | undefined} */ version) {
      const asked = open.call(this, name, version)
      if (name !== 'shelfworn-reader' || !w.late.next) return asked
      w.late.next = false
      Object.defineProperty(asked, 'onsuccess', {
        set(/** @type {(e: Event) => void} */ then) {
          asked.addEventListener('success', (e) => setTimeout(() => {
            then.call(asked, e)
            w.late.answered = true
          }, 2500))
        }
      })
      return asked
    }
  })
  await page.goto(`http://127.0.0.1:${port}/`)
  await page.waitForSelector('#music[open]')
  await page.tap('#choose')
  await page.waitForSelector('#folders input')
  await page.tap('#done')
  phone.picks = COMICS
  await page.waitForFunction(() => /** @type {any} */ (window).cds?.begun, { timeout: 90000 })

  const service = (/** @type {string} */ what = '') => askComics(page, what)
  const shelf = () => page.evaluate(() => {
    const { comics } = /** @type {any} */ (window).cds
    const items = comics?.items ?? []
    const books = items.filter((/** @type {any} */ { volume }) => volume.kind === 'book').length
    return { comics: items.length - books, books, holds: comics?.holds() ?? null, held: comics?.outAt().length ?? 0, reading: document.body.classList.contains('reading') }
  })
  /** @param {(it: Awaited<ReturnType<typeof shelf>>) => boolean} good @param {string} what @param {number} [ms] */
  const until = async (good, what, ms = 30000) => {
    for (const end = performance.now() + ms; ; await wait(100)) {
      const it = await shelf()
      if (good(it)) return it
      if (performance.now() > end) throw new Error(`${what}. On the shelf: ${JSON.stringify(it)}. The library: ${JSON.stringify(await service())}`)
    }
  }
  /** The page asks for the comics every so many seconds, and at once when it is looked at again. */
  const askNow = () => page.evaluate(() => void document.dispatchEvent(new Event('visibilitychange')))

  await page.evaluate(() => {
    const { cds } = /** @type {any} */ (window)
    cds.tutorial?.skip()
    cds.freeze(false)
    const folders = /** @type {HTMLElement} */ (document.querySelector('[data-set=comicFolders]'))
    folders.click()
  })
  await page.waitForSelector('#comics .choose:enabled')
  await page.click('#comics .choose')
  await page.waitForFunction((/** @type {string} */ path) => document.querySelector('#comics .folders')?.textContent?.includes(path) && document.querySelector('#comics > .row .main:enabled'), {}, COMICS)
  await page.evaluate(() => {
    const show = /** @type {HTMLElement} */ (document.querySelector('#comics > .row .main'))
    Object.assign(/** @type {any} */ (window).late, { next: true })
    show.click()
  })
  for (let told = await service(); told.phase !== 'ready' || told.volumes < 2 * EACH; told = await service()) await wait(100)
  const { version } = await service()
  assert.ok(version > 2, 'they came in too few parts: nothing is seen here')
  await page.waitForFunction(() => /** @type {any} */ (window).late.answered)
  await askNow()
  await until((it) => it.comics === EACH && it.books === EACH, 'Not all that was read is on the shelf')
  console.log(`ok: ${EACH} comics and ${EACH} books, told of in ${version} parts while the shelf was being made, are all there`)

  await page.evaluate(() => { const c = /** @type {HTMLDialogElement} */ (document.querySelector('#comics')); if (c.open) c.close(); /** @type {any} */ (window).cds.settings.close() })
  let there = EACH
  for (const [medium, how] of /** @type {const} */ ([['comics', 'in the hand'], ['comics', 'open'], ['books', 'in the hand'], ['books', 'open']])) {
    await page.evaluate((to) => /** @type {any} */ (window).cds.showCollection(to), medium)
    await page.waitForFunction((/** @type {string} */ to) => { const { cds } = /** @type {any} */ (window); return cds.collection === to && cds.shown() }, { timeout: 60000 }, medium)
    await page.evaluate(() => { const { cds } = /** @type {any} */ (window); cds.choose(Math.round(cds.state.goal)) })
    await until((it) => it.holds === 'hand', `${medium}: none is taken out`)
    const which = await page.evaluate(() => /** @type {any} */ (window).cds.comics.inHand().id)
    if (how === 'open') {
      await page.evaluate(() => void /** @type {any} */ (window).cds.comics.open())
      await until((it) => it.reading, `${medium}: it does not open`)
    }
    await add(++there)
    await service('/refresh')
    for (let told = await service(); told.phase !== 'ready' || told.volumes < 2 * there; told = await service()) await wait(100)
    await askNow()
    await wait(1500)
    const kept = await shelf()
    assert.ok(kept.held === 1 && kept.reading === (how === 'open'), `${medium}, ${how}: it was lost as others came: ${JSON.stringify(kept)}`)
    if (how === 'in the hand') assert.equal(await page.evaluate(() => /** @type {any} */ (window).cds.comics.inHand()?.id), which, `${medium}: it is another`)
    for (let tries = 0; (await shelf()).holds && tries < 100; tries++) {
      await page.evaluate(() => void /** @type {any} */ (window).cds.stepBack())
      await wait(300)
    }
    await askNow()
    await until((it) => it.comics === there && it.books === there, `${medium}, ${how}: what came meanwhile is not on the shelf`)
    console.log(`ok: ${medium}, one ${how}: it stays as another comic and another book come, and they are on the shelf once it is back`)
  }
  assert.deepEqual(wrong, [], 'the page complained')
} finally {
  await close()
  await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(() => {})
}
process.exit()
