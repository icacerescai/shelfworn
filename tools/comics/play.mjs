// node tools/comics/play.mjs [comic|book]: the music's button in the bar of what is read, on the page of the telephone. It says what a press will do
// from the press on, whatever Android says late; it follows the music when that changes elsewhere; and two presses are two.
// The same button is under the cover in the hand, where there is music. And on a PC the mouse brings the bar of what is read: moved
// it comes, still it goes, a shaken table does not bring it, and a page that is turned does not take it away.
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
for (const n of [1, 2, 3]) await writeFile(join(comics, `Lamp ${n}.cbz`), zipOf(Array.from({ length: 12 }, (_, i) => /** @type {[string, Buffer]} */ ([`${10 + i}.jpg`, picture]))))
await writeFile(join(comics, 'Harbour.epub'), zipOf(/** @type {[string, string][]} */ ([
  ['mimetype', 'application/epub+zip'],
  ['META-INF/container.xml', '<container><rootfiles><rootfile full-path="book.opf"/></rootfiles></container>'],
  ['book.opf', '<package><metadata><title>Harbour</title><language>en</language></metadata><manifest><item id="c" href="c.xhtml" media-type="application/xhtml+xml"/><item id="p" href="p.jpg" media-type="image/jpeg" properties="cover-image"/></manifest><spine><itemref idref="c"/></spine></package>'],
  ['c.xhtml', `<html><body>${'<p>The harbour was quiet that morning, and nobody had yet counted the boats.</p>'.repeat(60)}</body></html>`]
]).map(([name, body]) => /** @type {[string, Buffer]} */ ([name, Buffer.from(body)])).concat([['p.jpg', picture]])))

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

const VOLUMES = [['comic', 'Lamp 2', '.reader-bar'], ['book', 'Harbour', '.text-reader-bar']].filter(([what]) => !asked.length || asked.includes(what))
/** @param {import('puppeteer-core').Page} page @param {string} title */
async function toHand(page, title) {
  await page.evaluate((title) => { const { cds } = /** @type {any} */ (window); cds.choose(cds.rows.row().findIndex((/** @type {any} */ i) => i.volume && i.title === title)) }, title)
  await page.waitForFunction(() => /** @type {any} */ (window).cds.comics.state().holds === 'hand', { timeout: 15000 })
}
/** @param {import('puppeteer-core').Page} page */
async function opened(page) {
  await page.evaluate(() => /** @type {any} */ (window).cds.comics.open())
  await page.waitForFunction(() => /** @type {any} */ (window).cds.comics.state().reader?.ready, { timeout: 20000 })
  await wait(500)
}
/**
 * Where the music's button and those of the volumes are in the bar in sight, how far each button is from the next, and their signs. @param {import('puppeteer-core').Page} page @param {string} bar
 * @typedef {{ row: string[], first: number, gap: number, gaps: number[], signs: (string | null | undefined)[], track: (string | null | undefined)[] }} Groups
 * @returns {Promise<Groups>} `row`: what is in it from left to right; `first`: the middle of the first volume's button; `gap`: the pixels between the two volumes
 */
const groups = (page, bar) => page.evaluate((bar) => {
  const of = (/** @type {Element} */ e) => ({ 'volume-before': 'before', 'volume-after': 'after', 'volume-play': 'music', 'row-menu': 'menu' })[e.id] ?? (/reader-(before|after|music|menu)/.exec(e.className)?.[1] || (e.matches('input') ? 'line' : 'other'))
  const all = [.../** @type {Element} */ (document.querySelector(bar)).querySelectorAll('button, input')].filter((e) => e.getClientRects().length && !e.closest('.reader-panel')).map((e) => ({ is: of(e), r: e.getBoundingClientRect(), sign: e.querySelector('path')?.getAttribute('d') })).sort((a, b) => a.r.x - b.r.x)
  const one = (/** @type {string} */ is) => all.find((e) => e.is === is)
  const [before, after] = ['before', 'after'].map(one)
  const pressed = all.filter((e) => e.is !== 'line')
  return { row: all.map((e) => e.is), first: before ? before.r.x + before.r.width / 2 : 0, gap: before && after ? after.r.left - before.r.right : 0, gaps: pressed.slice(1).map((e, i) => Math.round(e.r.left - pressed[i].r.right)), signs: [before?.sign, after?.sign], track: ['before', 'after'].map((id) => document.querySelector(`#${id} path`)?.getAttribute('d')) }
}, bar)
/**
 * The volumes are one after the other and with a sign of their own, in one place under the cover and while reading. The music is the last of what acts on
 * what is read, and after it, together, is what opens something: the chapters of a book, the options and the menu.
 * @param {string} what @param {Groups} hand @param {Groups} read @param {boolean} [upright] on a telephone held upright the rest is spread evenly between back and those
 */
function apart(what, hand, read, upright = false) {
  for (const [{ row, gap, gaps, signs, track }, opens] of /** @type {const} */ ([[hand, 1], [read, what === 'comic' ? 2 : 3]])) {
    const beside = row.filter((is) => is === 'before' || is === 'after')
    assert.deepEqual(beside, what === 'comic' ? ['before', 'after'] : [])
    if (beside.length) assert.equal(row.indexOf('after'), row.indexOf('before') + 1, `they are not together: ${row}`)
    assert.deepEqual(row.slice(-1 - opens), ['music', ...Array(opens - 1).fill('other'), 'menu'], `what opens is not together at the right: ${row}`)
    const [loose, together] = [gaps.slice(0, gaps.length - opens + 1), gaps.slice(gaps.length - opens + 1)]
    for (const one of together) assert.ok(one >= 8 && one <= 16, `what opens is ${together} px from each other`)
    if (upright) assert.ok(Math.max(...loose) - Math.min(...loose) <= 1, `from one to the next there are ${loose} px`)
    else assert.ok(gap >= 0 && gap <= 16, `${gap} px between them`)
    for (const sign of signs) assert.ok(!sign || !track.includes(sign), 'a volume has the sign of a song')
  }
  assert.deepEqual(hand.signs, read.signs)
  // Spread, they give way to the word Read, which is wider than what is there while reading.
  if (hand.first) assert.ok(Math.abs(hand.first - read.first) < (upright ? 16 : 3), `the volumes are at ${hand.first} under the cover and at ${read.first} while reading`)
}
/** The buttons in sight of the bar under the cover, from left to right, and what the one of the music says. @param {import('puppeteer-core').Page} page */
const underCover = (page) => page.evaluate(() => {
  const all = [...document.querySelectorAll('#close-up button')].filter((b) => b.getClientRects().length).sort((a, b) => a.getBoundingClientRect().x - b.getBoundingClientRect().x)
  return { order: all.map((b) => b.id), says: /^\w+/.exec(document.getElementById('volume-play')?.ariaLabel ?? '')?.[0] }
})

const app = await openApp({ phone: true, discs: 3, folders: [root] })
const { page, phone } = /** @type {typeof app & { phone: any }} */ (app)
try {
  await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]) // a volume is open at once
  await addFolder(page)
  await comicsCome(page, 'phone', 4)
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
  for (const [what, title, bar] of VOLUMES) {
    phone.late = 0
    if (!phone.playing) phone.move({ playing: true })
    await toHand(page, title)
    await check(`${what}: the music's button is under the cover too, and pauses and plays from there`, async () => {
      const { order, says } = await underCover(page)
      assert.deepEqual([order.filter((id) => !/^volume-(before|after)$/.test(id)), says], [['back', 'read', 'volume-play', 'row-menu'], 'Pause'])
      for (const [plays, then] of /** @type {const} */ ([[false, 'Play'], [true, 'Pause']])) {
        await page.tap('#volume-play')
        await page.waitForFunction((then) => document.getElementById('volume-play')?.ariaLabel?.startsWith(then), { timeout: 5000 }, then)
        await wait(100)
        assert.equal(phone.playing, plays)
      }
    })
    await page.screenshot({ path: join(shots, `${what}-cover.png`) })
    const under = await groups(page, '#close-up')
    await opened(page)
    await check(`${what}: on a telephone a tap on a side third turns and does not bring the bar, one in the middle brings it, and one on it turns nothing`, async () => {
      const shown = async () => Boolean(await page.$(`${bar}.shown`))
      const at = () => page.evaluate(() => { const r = /** @type {any} */ (window).cds.comics.state().reader; return `${r.place} ${r.page}` })
      const tap = async (/** @type {number} */ x, y = 300) => {
        await page.touchscreen.tap(x, y)
        await wait(500)
        return at()
      }
      await page.waitForFunction((bar) => !document.querySelector(`${bar}.shown`), { timeout: 10000 }, bar)
      const first = await at()
      const next = await tap(268)
      assert.notEqual(next, first, 'two thirds of the way across it turns')
      assert.equal(await tap(125), first, 'and at a third it goes back')
      assert.equal(await shown(), false)
      assert.equal(await tap(150), first)
      assert.equal(await shown(), true, 'the middle is for the bar')
      const box = await page.evaluate((bar) => { const r = /** @type {HTMLElement} */ (document.querySelector(bar)).getBoundingClientRect(); return { left: r.left, right: r.right, top: r.top } }, bar)
      for (const x of [box.left + 14, box.right - 14]) assert.equal(await tap(x, box.top + 6), first, 'a tap on the bar is for the bar')
    })
    /** The bar goes away by itself. */
    const bring = async () => {
      if (await page.$(`${bar}.shown`)) return
      await page.keyboard.press('Enter')
      await page.waitForFunction((bar) => document.querySelector(`${bar}.shown`), { timeout: 10000 }, bar)
    }
    await bring()
    await check(`${what}: on a telephone what opens is together at the right, and the rest is spread evenly`, async () => apart(what, under, await groups(page, bar), true))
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
}
const pc = await openApp({ discs: 3, playable: true, folders: [root] })
try {
  const { page } = pc
  await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }])
  await page.goto(`http://127.0.0.1:${pc.port}/`)
  await page.waitForFunction(() => /** @type {any} */ (window).cds?.begun, { timeout: 60000 })
  await comicsCome(page, 'PC', 4)
  await page.evaluate(() => /** @type {any} */ (window).cds.showCollection('all'))
  await settled(pc)
  let music = false
  for (const [what, title, bar] of VOLUMES) {
    await toHand(page, title)
    if (!music) await check(`${what}: with no music there is no button for it`, async () => assert.deepEqual((await underCover(page)).order.includes('volume-play'), false))
    if (!music) await page.evaluate(() => { const { cds } = /** @type {any} */ (window); return cds.player.play(cds.rows.album(0).id) })
    music = true
    await check(`${what}: on a PC the button is there once there is music`, () => page.waitForFunction(() => document.getElementById('volume-play')?.getClientRects().length && document.getElementById('volume-play')?.ariaLabel?.startsWith('Pause'), { timeout: 10000 }))
    await page.mouse.move(700, 300)
    const under = await groups(page, '#close-up')
    await opened(page)
    const shown = () => page.evaluate((bar) => Boolean(document.querySelector(`${bar}.shown`)), bar)
    const gone = () => page.waitForFunction((bar) => !document.querySelector(`${bar}.shown`), { timeout: 10000 }, bar)
    /** Each time it comes or goes, from now on. */
    const watched = () => page.evaluate((bar) => {
      const w = /** @type {any} */ (window), e = /** @type {HTMLElement} */ (document.querySelector(bar))
      w.went = []
      w.watch?.disconnect()
      w.watch = new MutationObserver(() => { const on = e.classList.contains('shown'); if (w.went.at(-1) !== on) w.went.push(on) })
      w.watch.observe(e, { attributes: true, attributeFilter: ['class'] })
    }, bar)
    const went = () => page.evaluate(() => /** @type {any} */ (window).went)
    await gone()
    await check(`${what}: a mouse that only shakes does not bring the bar`, async () => {
      await watched()
      for (let i = 0; i < 20; i++) {
        await page.mouse.move(700 + (i % 2) * 4, 300)
        await wait(40)
      }
      assert.deepEqual(await went(), [])
    })
    await check(`${what}: a mouse that moves brings it, and pages turned with it do not make it come and go`, async () => {
      await page.mouse.move(760, 300, { steps: 6 })
      await wait(100)
      assert.equal(await shown(), true, 'it did not come')
      await watched()
      const at = () => page.evaluate(() => { const r = /** @type {any} */ (window).cds.comics.state().reader; return `${r.place} ${r.page} ${r.turned}` })
      const before = await at()
      for (let i = 0; i < 3; i++) {
        await page.mouse.move(1300 + i * 12, 300, { steps: 4 })
        await page.mouse.down()
        await page.mouse.up()
        await wait(250)
      }
      assert.deepEqual(await went(), [])
      apart(what, under, await groups(page, bar))
      assert.notEqual(await at(), before, 'no page was turned')
      await page.screenshot({ path: join(shots, `${what}-mouse.png`) })
    })
    await check(`${what}: still, it goes, and it comes again when the mouse moves`, async () => {
      await gone()
      await page.mouse.move(1200, 340, { steps: 6 })
      await wait(100)
      assert.equal(await shown(), true)
    })
    await check(`${what}: what the mouse brought is not in the way of leaving`, async () => {
      await page.keyboard.press('Escape')
      await page.waitForFunction(() => /** @type {any} */ (window).cds.comics.state().holds === 'hand', { timeout: 5000 })
    })
    await page.evaluate(() => { const { cds } = /** @type {any} */ (window); cds.comics.reader()?.close(); if (cds.comics.state().holds === 'hand') cds.comics.back() })
    await page.waitForFunction(() => !/** @type {any} */ (window).cds.comics.state().holds, { timeout: 15000 })
  }
  assert.deepEqual(pc.wrong, [])
} finally {
  await pc.close()
  await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(() => {})
}
console.log(bad ? `${bad} bad` : 'all well')
process.exit(bad ? 1 : 0)
