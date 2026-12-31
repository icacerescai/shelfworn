// node tools/comics/play.mjs [comic|book]: the music's button in the bar of what is read, on the page of the telephone. It says what a press will do
// from the press on, whatever Android says late; it follows the music when that changes elsewhere; and two presses are two.
import assert from 'node:assert/strict'
import { Buffer } from 'node:buffer'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import process from 'node:process'
import sharp from 'sharp'
import { addFolder } from '../folders.mjs'
import { zipOf } from '../reader/zip.mjs'
import { comicsCome, openApp, settled, wait } from './app.mjs'

const asked = process.argv.slice(2)
const root = await mkdtemp(join(tmpdir(), 'shelfworn-play-'))
const [comics, shots] = [join(root, 'Comics'), join(process.cwd(), 'shots', 'play')]
await Promise.all([mkdir(comics, { recursive: true }), mkdir(shots, { recursive: true })])
const picture = await sharp({ create: { width: 400, height: 600, channels: 3, background: '#d9c9a4' } }).jpeg().toBuffer()
await writeFile(join(comics, 'Lamp 1.cbz'), zipOf(Array.from({ length: 12 }, (_, i) => /** @type {[string, Buffer]} */ ([`${10 + i}.jpg`, picture]))))
await writeFile(join(comics, 'Harbour.epub'), zipOf(/** @type {[string, string][]} */ ([
  ['mimetype', 'application/epub+zip'],
  ['META-INF/container.xml', '<container><rootfiles><rootfile full-path="book.opf"/></rootfiles></container>'],
  ['book.opf', '<package><metadata><title>Harbour</title><language>en</language></metadata><manifest><item id="c" href="c.xhtml" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="c"/></spine></package>'],
  ['c.xhtml', `<html><body>${'<p>The harbour was quiet that morning, and nobody had yet counted the boats.</p>'.repeat(60)}</body></html>`]
]).map(([name, body]) => /** @type {[string, Buffer]} */ ([name, Buffer.from(body)]))))

let bad = 0
/** @param {string} what @param {() => Promise<unknown>} act */
async function check(what, act) {
  try {
    await act()
    console.log(`  ok  ${what}`)
  } catch (error) {
    bad++
    console.log(`  BAD ${what}: ${error instanceof Error ? error.message : error}`)
  }
}

const app = await openApp({ phone: true, discs: 3, folders: [root] })
const { page, phone } = /** @type {typeof app & { phone: any }} */ (app)
try {
  await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]) // a volume is open at once
  await addFolder(page)
  await comicsCome(page, 'phone', 2)
  // The volumes that are new are gone to by themselves: until then another shelf that is asked for could be left for them.
  await page.waitForFunction(() => /** @type {any} */ (window).cds.collection === 'comics', { timeout: 30000 })
  /** @param {'music' | 'all'} what */
  const show = async (what) => {
    await page.evaluate((what) => /** @type {any} */ (window).cds.showCollection(what), what)
    await settled(app)
    assert.equal(await page.evaluate(() => /** @type {any} */ (window).cds.collection), what)
  }
  await show('music')
  await page.evaluate(() => { const { cds } = /** @type {any} */ (window); return cds.player.play(cds.rows.album(0).id) })
  await page.waitForFunction(() => /** @type {any} */ (window).cds.now.playing, { timeout: 10000 })
  await show('all')
  // How many times Android has said how the music is. What follows waits for its word, and not for a time: a slow page hears it late.
  await page.evaluate(() => {
    const w = /** @type {any} */ (window), hear = w.android.onmessage
    w.told = 0
    w.android.onmessage = (/** @type {{ data: string }} */ e) => {
      if (JSON.parse(e.data).event === 'now') w.told++
      return hear(e)
    }
  })
  for (const [what, title, bar] of [['comic', 'Lamp 1', '.reader-bar'], ['book', 'Harbour', '.text-reader-bar']]) {
    if (asked.length && !asked.includes(what)) continue
    phone.late = 0
    if (!phone.playing) phone.move({ playing: true })
    await page.evaluate((title) => { const { cds } = /** @type {any} */ (window); cds.choose(cds.rows.row().findIndex((/** @type {any} */ i) => i.volume && i.title === title)) }, title)
    await page.waitForFunction(() => /** @type {any} */ (window).cds.comics.state().holds === 'hand', { timeout: 15000 })
    await page.evaluate(() => /** @type {any} */ (window).cds.comics.open())
    await page.waitForFunction(() => /** @type {any} */ (window).cds.comics.state().reader?.ready, { timeout: 20000 })
    await wait(500)
    /** The bar goes away by itself. */
    const bring = async () => {
      if (await page.$(`${bar}.shown`)) return
      await page.keyboard.press('Enter')
      await page.waitForFunction((bar) => document.querySelector(`${bar}.shown`), { timeout: 10000 }, bar)
    }
    await bring()
    /** Writes down each thing the button says, from now on, and what Android had said by then. */
    await page.evaluate((bar) => {
      const w = /** @type {any} */ (window)
      w.its = [.../** @type {HTMLElement} */ (document.querySelector(bar)).querySelectorAll('button')].find((b) => /^(Play|Pause) the music/.test(b.ariaLabel ?? '') || b.textContent === 'Music')
      w.says = () => /^\w+/.exec(w.its.ariaLabel ?? w.its.textContent)?.[0]
      w.said = [[w.says(), w.told]]
      new MutationObserver(() => { if (w.said.at(-1)[0] !== w.says()) w.said.push([w.says(), w.told]) }).observe(w.its, { subtree: true, attributes: true, childList: true, characterData: true })
    }, bar)
    const spot = await page.evaluate(() => { const r = /** @type {any} */ (window).its.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 } })
    const tap = async () => {
      await bring()
      await page.touchscreen.tap(spot.x, spot.y)
    }
    const told = () => page.evaluate(() => /** @type {any} */ (window).told)
    /** Waits until Android has spoken so many times since it had said `from`, and the page has done what it does with it. @param {number} from @param {number} times */
    const hears = async (from, times) => {
      await page.waitForFunction((n) => /** @type {any} */ (window).told >= n, { timeout: 15000 }, from + times)
      await wait(100)
    }
    /** What it said since this was last asked, the first being what it said then. @returns {Promise<[string, number][]>} */
    const said = () => page.evaluate(() => { const w = /** @type {any} */ (window), all = w.said; w.said = [[w.says(), w.told]]; return all })
    const words = (/** @type {[string, number][]} */ all) => all.map(([word]) => word)
    phone.late = 400
    await check(`${what}: a press is seen at once, and what Android says late does not take it back`, async () => {
      for (const [now, then, plays] of /** @type {const} */ ([['Pause', 'Play', false], ['Play', 'Pause', true]])) {
        const from = await told()
        assert.deepEqual(words(await said()), [now])
        await tap()
        await hears(from, 1)
        assert.deepEqual([await said(), phone.playing], [[[now, from], [then, from]], plays], 'it waited for Android, or went back')
        if (!plays) await page.screenshot({ path: join(shots, `${what}.png`) })
      }
    })
    await check(`${what}: pressed twice in a row it pauses and plays, and says so`, async () => {
      const from = await told()
      await tap()
      await wait(60)
      await tap()
      await hears(from, 2)
      assert.deepEqual([words(await said()).at(-1), phone.playing], ['Pause', true])
    })
    await check(`${what}: when the music ends or is stopped in another place, the button follows`, async () => {
      for (const [now, then, plays] of /** @type {const} */ ([['Pause', 'Play', false], ['Play', 'Pause', true]])) {
        const from = await told()
        phone.move({ playing: plays })
        await hears(from, 1)
        assert.deepEqual(words(await said()), [now, then])
      }
    })
    await check(`${what}: while a song goes to the next it does not go back and forth`, async () => {
      phone.late = 0
      const from = await told()
      phone.move({ index: 1, at: 0, playing: false, loading: true })
      await hears(from, 1)
      phone.move({ playing: true, loading: false })
      await hears(from, 2)
      assert.deepEqual(words(await said()), ['Pause'])
    })
    await page.evaluate(() => { const { cds } = /** @type {any} */ (window); cds.comics.reader().close() })
    await page.waitForFunction(() => /** @type {any} */ (window).cds.comics.state().holds === 'hand', { timeout: 15000 })
    await page.evaluate(() => /** @type {any} */ (window).cds.comics.back())
    await page.waitForFunction(() => !/** @type {any} */ (window).cds.comics.state().holds, { timeout: 15000 })
  }
  assert.deepEqual(app.wrong, [])
} finally {
  await app.close()
  await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(() => {})
}
console.log(bad ? `${bad} bad` : 'all well')
process.exit(bad ? 1 : 0)
