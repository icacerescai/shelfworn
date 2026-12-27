// The page's own process dies under a person who reads: the program has to bring the page back by itself, with the shelf in
// the picture, the settings as they were and the volume at its page. If it dies again and again it must not go on for ever,
// and what is left is not a black window: it says so, and offers to try again.
//
//   node tools/fallen.mjs [path to Shelfworn.exe]
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import puppeteer from 'puppeteer-core'
import sharp from 'sharp'
import { openComics } from '../server/library/comics/shelf.mjs'
import { openLibrary } from '../server/library/library.mjs'
import { openProgram } from './app.mjs'
import { waitFromOutside } from './browser.mjs'
import { makeComics } from './comics/made.mjs'
import { flacFile, JPEG } from './made.mjs'

const program = process.argv[2]
const wait = (/** @type {number} */ ms) => new Promise((done) => setTimeout(done, ms))
const ok = (/** @type {string} */ text) => console.log(`ok  ${text}`)
const dir = await mkdtemp(join(tmpdir(), 'shelfworn-fallen-'))
const data = join(dir, 'data')
await mkdir(join(dir, 'music', 'Nobody'), { recursive: true })
await writeFile(join(dir, 'music', 'Nobody', '1.flac'), flacFile({ artist: 'Nobody', album: 'Disc', title: 'Song', number: 1, year: 1990, picture: JPEG }))
const library = await openLibrary({ data, before: '' })
await library.setOnline(false)
await library.setFolders([join(dir, 'music')])
await library.refresh()
const comics = await openComics({ data })
await comics.setFolders([await makeComics()])
await comics.settled()

const it = await openProgram({ program: program || resolve('node_modules/electron/dist/electron.exe'), flags: program ? [] : [resolve('.')], env: { SHELFWORN_DATA: data, LOCALAPPDATA: join(dir, 'local') } })
let { page } = it
/** The page that is in the window now. Asked anew each time: the way to one whose process is gone answers nothing any more, for ever. @param {(url: string) => boolean} is */
async function pageNow(is, ms = 60000) {
  for (const end = performance.now() + ms; performance.now() < end; await wait(300)) {
    const way = await puppeteer.connect({ browserWSEndpoint: it.browser.wsEndpoint(), defaultViewport: null, protocolTimeout: 20000 }).catch(() => null)
    const found = way && await Promise.race([way.pages().then((all) => all.find((p) => is(p.url()))).catch(() => undefined), wait(3000).then(() => undefined)])
    if (found && await Promise.race([found.evaluate((url) => location.href === url && Boolean(document.body) && (location.protocol !== 'data:' || Boolean(document.querySelector('a'))), found.url()).catch(() => false), wait(2000).then(() => false)])) return waitFromOutside(found), found
    void way?.disconnect()
  }
  throw new Error(`no page answers after the fall:\n${it.said.text.slice(-600)}`)
}
const ours = (/** @type {string} */ url) => url.startsWith('http://127.0.0.1:')
const falls = () => it.said.text.split('The page fell').length - 1
const browser = await it.browser.target().createCDPSession()
/** Its process dies, ended from outside: asking the page itself to crash does nothing while it opens. @param {boolean} [waitForNavigation] */
async function fall(waitForNavigation = true) {
  const before = falls()
  for (let n = 0; falls() === before; n++) {
    assert.ok(n < 8, `the program did not notice the fall:\n${it.said.text.slice(-600)}`)
    const { processInfo } = await browser.send('SystemInfo.getProcessInfo')
    for (const { type, id } of processInfo) if (type === 'renderer') try { process.kill(id) } catch { /* it had ended */ }
    for (let k = 0; k < 40 && falls() === before; k++) await wait(50)
  }
  if (waitForNavigation) await wait(500) // the deferred navigation must begin before looking for its page
}
const begun = () => page.waitForFunction(() => /** @type {any} */ (window).cds?.begun && /** @type {any} */ (window).cds.comics?.items.length > 0 && !document.querySelector('#signature'), { timeout: 90000 })
const state = () => page.evaluate(() => {
  // Everything that is kept, but not what was used when, which goes on.
  const kept = { ...localStorage }
  delete kept.uses
  return { language: document.documentElement.lang, collection: /** @type {any} */ (window).cds.collection, kept }
})
/** How much there is to be seen: nothing but black is 0. */
const bright = async () => Math.max(...(await sharp(await page.screenshot()).stats()).channels.slice(0, 3).map((c) => c.stdev))
async function seen() {
  for (const end = performance.now() + 30000; (await bright()) <= 5; await wait(200)) assert.ok(performance.now() < end, 'the window is black')
}
const reading = () => page.waitForFunction(() => /** @type {any} */ (window).cds.comics.state().holds === 'reading' && /** @type {any} */ (window).cds.comics.reader().state().ready, { timeout: 30000 })
async function read() {
  await page.evaluate(() => /** @type {any} */ (window).cds.comics.take(/** @type {any} */ (window).cds.comics.items[0], 0))
  await page.waitForFunction(() => /** @type {any} */ (window).cds.comics.state().out?.phase === 'held', { timeout: 30000 })
  await wait(500) // it learns where it was left
  await page.evaluate(() => /** @type {any} */ (window).cds.comics.open())
  await page.waitForFunction(() => Boolean(document.querySelector('.comic-ask')) || /** @type {any} */ (window).cds.comics.state().holds === 'reading', { timeout: 30000 })
  await page.evaluate(() => /** @type {HTMLElement | null} */ (document.querySelector('.comic-ask .ways button:last-child'))?.click())
  await reading()
}
const at = () => page.evaluate(() => /** @type {any} */ (window).cds.comics.reader().state().page)

try {
  // The first one while the page is still opening: the program must not take it for its own failure.
  await fall()
  page = await pageNow(ours)
  await begun()
  ok('a fall while it opens does not close the program')
  await page.evaluate(() => {
    const { cds } = /** @type {any} */ (window)
    cds.tutorial?.skip?.()
    cds.showCollection('comics')
  })
  await wait(1500)
  const spoke = await page.evaluate(() => document.documentElement.lang)
  await page.evaluate((to) => {
    document.getElementById('more')?.click()
    const each = /** @type {HTMLElement[]} */ ([...document.querySelectorAll('#menu .language button')])
    each[to].click()
    const guides = /** @type {HTMLElement | null} */ (document.querySelector('#menu [data-act=guides]'))
    guides?.click()
    const menu = /** @type {HTMLDialogElement} */ (document.getElementById('menu'))
    menu.close()
  }, spoke === 'es' ? 0 : 1)
  await wait(600)
  const before = await state()
  assert.notEqual(before.language, spoke, 'the language was not changed')
  assert.equal(before.kept.guides, 'on')
  await read()
  const first = await at()
  for (let n = 0; n < 3; n++) {
    await page.keyboard.press((await page.evaluate(() => /** @type {any} */ (window).cds.comics.reader().state().rtl)) ? 'ArrowLeft' : 'ArrowRight')
    await wait(900)
  }
  const place = await at()
  assert.notEqual(place, first, 'no page was turned')
  await wait(500)

  const from = performance.now()
  await fall()
  page = await pageNow(ours)
  await begun()
  await seen()
  ok(`the page comes back by itself, ${((performance.now() - from) / 1000).toFixed(1)} s after its process died, and is not black`)
  assert.deepEqual(await state(), before, 'the settings are not as they were')
  ok(`the settings are as they were: ${Object.entries(before.kept).map(([key, value]) => `${key} ${value.slice(0, 20)}`).join(', ')}`)
  await read()
  assert.equal(await at(), place, 'the volume is not at its page')
  ok(`and the volume opens at the page it was at, ${place}`)

  // Again and again: it stops, and says so.
  for (let n = 0; n < 6; n++) {
    await fall()
    page = await pageNow((url) => ours(url) || url.startsWith('data:'), 25000) // not the empty one that is there before either
    if (!ours(page.url())) break
  }
  const count = falls()
  assert.ok(!ours(page.url()), `it fell ${count} times in a row and goes on`)
  await page.waitForSelector('a', { timeout: 10000 })
  await seen()
  const info = await page.evaluate(() => ({ url: location.href.slice(0, 80), ready: document.readyState, html: document.documentElement?.outerHTML.slice(0, 500), says: document.body?.innerText }))
  assert.ok(info.says, `the stopped page has no text: ${JSON.stringify(info)}`)
  const says = info.says
  await page.screenshot({ path: 'shots/fallen.png' }).catch(() => {})
  await wait(3000)
  assert.equal(falls(), count)
  ok(`after ${count} falls it stops, and says: ${says.replace(/\s+/g, ' ')}`)
  await page.click('a').catch(() => {}) // the page goes with the press
  page = await pageNow(ours)
  await begun()
  await seen()
  ok('and trying again brings it back')
  await fall(false)
  const ended = new Promise((done) => it.child.once('exit', done))
  await it.browser.close().catch(() => {})
  assert.notEqual(await Promise.race([ended.then(() => true), wait(5000).then(() => false)]), false, 'closing during recovery did not end the program')
  ok('closing during recovery ends the program')
} finally {
  // Its own way out asks the page, which may be gone.
  await Promise.race([it.close().catch(() => {}), wait(5000)])
  it.child.kill()
  await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }).catch(() => {})
}
process.exit()
