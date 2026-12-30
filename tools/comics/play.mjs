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
  await page.evaluate(() => { const { cds } = /** @type {any} */ (window); cds.showCollection('music') })
  await settled(app)
  await page.evaluate(() => { const { cds } = /** @type {any} */ (window); return cds.player.play(cds.rows.album(0).id) })
  await page.waitForFunction(() => /** @type {any} */ (window).cds.now.playing, { timeout: 10000 })
  await page.evaluate(() => /** @type {any} */ (window).cds.showCollection('all'))
  await settled(app)
  for (const [what, title, bar] of [['comic', 'Lamp 1', '.reader-bar'], ['book', 'Harbour', '.text-reader-bar']]) {
    if (asked.length && !asked.includes(what)) continue
    phone.late = 0
    if (!phone.playing) phone.move({ playing: true })
    await page.evaluate((title) => { const { cds } = /** @type {any} */ (window); cds.choose(cds.rows.row().findIndex((/** @type {any} */ i) => i.volume && i.title === title)) }, title)
    await page.waitForFunction(() => /** @type {any} */ (window).cds.comics.state().holds === 'hand', { timeout: 15000 })
    await page.evaluate(() => /** @type {any} */ (window).cds.comics.open())
    await page.waitForFunction(() => /** @type {any} */ (window).cds.comics.state().reader?.ready, { timeout: 20000 })
    await wait(500)
    await page.keyboard.press('Enter')
    await page.waitForSelector(`${bar}.shown`, { timeout: 10000 })
    /** Writes down each thing the button says, from now on. */
    await page.evaluate((bar) => {
      const w = /** @type {any} */ (window)
      w.its = [.../** @type {HTMLElement} */ (document.querySelector(bar)).querySelectorAll('button')].find((b) => /^(Play|Pause) the music/.test(b.ariaLabel ?? '') || b.textContent === 'Music')
      w.says = () => /^\w+/.exec(w.its.ariaLabel ?? w.its.textContent)?.[0]
      w.said = [w.says()]
      const look = () => { if (w.said.at(-1) !== w.says()) w.said.push(w.says()); requestAnimationFrame(look) }
      look()
    }, bar)
    const spot = await page.evaluate(() => { const r = /** @type {any} */ (window).its.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 } })
    const tap = () => page.touchscreen.tap(spot.x, spot.y)
    /** What it said since this was last asked, the first being what it said then. */
    const said = () => page.evaluate(() => { const w = /** @type {any} */ (window), all = w.said; w.said = [w.says()]; return all })
    phone.late = 400
    await check(`${what}: a press is seen at once, and what Android says late does not take it back`, async () => {
      assert.deepEqual(await said(), ['Pause'])
      await tap()
      await wait(120)
      assert.deepEqual(await said(), ['Pause', 'Play'], 'before Android said anything')
      await wait(900)
      assert.deepEqual([await said(), phone.playing], [['Play'], false])
      await page.screenshot({ path: join(shots, `${what}.png`) })
      await tap()
      await wait(1000)
      assert.deepEqual([await said(), phone.playing], [['Play', 'Pause'], true])
    })
    await check(`${what}: pressed twice in a row it pauses and plays, and says so`, async () => {
      await tap()
      await wait(60)
      await tap()
      await wait(1200)
      assert.deepEqual([(await said()).at(-1), phone.playing], ['Pause', true])
    })
    await check(`${what}: when the music ends or is stopped in another place, the button follows`, async () => {
      phone.move({ playing: false })
      await wait(700)
      assert.deepEqual(await said(), ['Pause', 'Play'])
      phone.move({ playing: true })
      await wait(700)
      assert.deepEqual(await said(), ['Play', 'Pause'])
    })
    await check(`${what}: while a song goes to the next it does not go back and forth`, async () => {
      phone.late = 0
      phone.move({ index: 1, at: 0, playing: false, loading: true })
      await wait(200)
      phone.move({ playing: true, loading: false })
      await wait(200)
      assert.deepEqual(await said(), ['Pause'])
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
