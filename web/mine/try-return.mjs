// node web/mine/try-return.mjs [edge] [leave]: comes back on another day, with the folder held by the browser, in each of the ways it can
// answer. The folder is one of the browser's own store, that a hidden browser lets in: the REAL question of the browser is NOT
// tried here, its answer is put in its place. Then: a second tab, leaving nothing behind, and what the server counted.
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, relative } from 'node:path'
import puppeteer from 'puppeteer-core'
import { FAST_CARD } from '../../tools/browser.mjs'
import { buildMine } from './build.mjs'
import { made } from './made.mjs'
import { serveMine } from './serve.mjs'

process.env.COUNT = '1'
await buildMine()
const edge = process.argv.includes('edge')
const folder = await made(50)
const files = (await readdir(folder, { recursive: true, withFileTypes: true })).filter((e) => e.isFile()).map((e) => join(e.parentPath, e.name))
const profile = await mkdtemp(join(tmpdir(), 'mine-'))
const totals = join(profile, 'totals.json')
const server = serveMine({ totals })
await new Promise((done) => server.listen(0, '127.0.0.1', () => done(null)))
const address = `http://127.0.0.1:${/** @type {any} */ (server.address()).port}/`
const wait = (/** @type {number} */ ms) => new Promise((done) => setTimeout(done, ms))
const counted = async () => JSON.stringify(Object.values(JSON.parse(await readFile(totals, 'utf8').catch(() => '{}')))[0] ?? {})
const start = () => puppeteer.launch({ headless: true, userDataDir: profile, executablePath: edge ? 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe' : 'C:/Program Files/Google/Chrome/Application/chrome.exe', args: ['--mute-audio', ...FAST_CARD], defaultViewport: { width: 1280, height: 800 } })
/** @param {import('puppeteer-core').Page} page */
const shown = async (page, ms = 20000) => {
  for (const end = performance.now() + ms; performance.now() < end; await wait(50)) if (await page.evaluate(() => document.getElementById('app')?.classList.contains('in'))) return true
  return false
}
const says = (/** @type {import('puppeteer-core').Page} */ page) => page.evaluate(() => ['title', 'lead', 'main', 'says'].map((id) => /** @type {HTMLElement} */ (document.getElementById(id))).filter((e) => !e.hidden).map((e) => e.textContent).filter(Boolean).join(' / '))
/** The page, with the browser's answer about the folder put in place. @param {import('puppeteer-core').Browser} browser @param {'granted' | 'yes' | 'no'} answer @param {string} [from] */
async function visit(browser, answer, from = '') {
  const page = await browser.newPage()
  page.on('pageerror', (e) => console.log('ERROR', String(e).slice(0, 200)))
  await page.evaluateOnNewDocument((how) => {
    const all = /** @type {any} */ (window)
    all.showDirectoryPicker = async () => (await navigator.storage.getDirectory()).getDirectoryHandle('Mine')
    if (how === 'granted') return
    let now = 'prompt'
    const hold = /** @type {any} */ (FileSystemHandle.prototype)
    hold.queryPermission = async () => now
    // As in the browser: with no tap just before, there is no question.
    hold.requestPermission = async () => { if (!navigator.userActivation.isActive) throw new DOMException('no tap', 'SecurityError'); return (now = how === 'yes' ? 'granted' : 'denied') }
  }, answer)
  await page.goto(address + from)
  return page
}
let good = true
const check = (/** @type {string} */ what, /** @type {boolean} */ is, more = '') => { good &&= is; console.log(is ? 'ok ' : 'BAD', what, more) }

let browser = await start()
try {
  const page = await visit(browser, 'granted', '?de=x')
  const field = /** @type {import('puppeteer-core').ElementHandle<HTMLInputElement>} */ (await page.evaluateHandle(() => Object.assign(document.createElement('input'), { type: 'file', multiple: true })))
  await field.uploadFile(...files)
  await page.evaluate(async (input, places) => {
    const top = await (await navigator.storage.getDirectory()).getDirectoryHandle('Mine', { create: true })
    for (const [i, file] of [...(input.files ?? [])].entries()) {
      const parts = places[i].split('/')
      let at = top
      for (const part of parts.slice(0, -1)) at = await at.getDirectoryHandle(part, { create: true })
      const out = await (await at.getFileHandle(/** @type {string} */ (parts.at(-1)), { create: true })).createWritable()
      await out.write(file)
      await out.close()
    }
  }, field, files.map((f) => relative(folder, f).replaceAll('\\', '/')))
  await page.click('#main')
  check('first day, on the shelf', await shown(page))
  await wait(1500)
  const second = await visit(browser, 'granted')
  await wait(500)
  check('a second tab says so and opens nothing', !(await shown(second, 500)), await says(second))
  await browser.close()

  if (!process.argv.includes('leave')) { // `leave`: only the last part, that of leaving nothing behind
    browser = await start()
    let from = performance.now()
    let back = await visit(browser, 'granted')
    check('allowed on every visit: opens with no tap', await shown(back), `${Math.round(performance.now() - from)} ms from the address`)
    await wait(2500)
    await browser.close()
  
    browser = await start()
    back = await visit(browser, 'yes')
    await wait(400)
    const told = await says(back)
    check('asked each time: waits for the tap, and says all there was', !(await shown(back, 300)) && / 14 /.test(told), told)
    from = performance.now()
    await back.click('#main')
    check('one tap and the shelf is there', await shown(back), `${Math.round(performance.now() - from)} ms from the tap`)
    await browser.close()
  
    browser = await start()
    back = await visit(browser, 'no')
    await wait(400)
    await back.click('#main')
    await wait(400)
    check('a no is told, and it can be tried again', !(await shown(back, 300)) && await back.evaluate(() => !document.getElementById('main')?.hidden), await says(back))
    await browser.close()
  }
  const before = await counted()

  browser = await start()
  const quiet = await visit(browser, 'granted')
  check('opens again', await shown(quiet))
  await wait(800)
  const app = /** @type {import('puppeteer-core').Frame} */ (quiet.frames().find((f) => f.url().includes('/app.html')))
  // The page starts again, and takes with it the frame this is said in.
  await Promise.all([quiet.waitForNavigation(), app.evaluate(() => { setTimeout(() => /** @type {any} */ (parent).forget()) }).catch(() => {})])
  await wait(800)
  const left = await quiet.evaluate(async () => JSON.stringify({ databases: (await indexedDB.databases()).map((d) => d.name), local: Object.keys(localStorage), shelf: await new Promise((done) => { const q = indexedDB.open('mine'); q.onsuccess = () => { const r = q.result.transaction('shelf').objectStore('shelf').count(); r.onsuccess = () => done(r.result) } }) }))
  check('forget: back to the first day', /"shelf":0/.test(left) && !/shelfworn/.test(left), `${left} ${await says(quiet)}`)
  console.log('counted before forgetting:', before)

  const was = await counted()
  await quiet.setExtraHTTPHeaders({ 'sec-gpc': '1' })
  await quiet.reload()
  await quiet.setExtraHTTPHeaders({ dnt: '1' })
  await quiet.reload()
  await wait(300)
  check('Global Privacy Control and Do Not Track are not counted', await counted() === was, was)
} finally {
  await browser.close().catch(() => {})
  server.close()
  await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }).catch(() => {})
}
process.exit(good ? 0 : 1)
