// node web/mine/try.mjs [chrome|edge|firefox] [50|1000] [phone] [again]: uses the trial as a person would, over a made-up
// collection, in a hidden browser with a profile of its own, and says how long each thing took. FIREFOX: where firefox.exe is.
import { mkdir, mkdtemp, readdir, rm } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { execFile } from 'node:child_process'
import { homedir, tmpdir } from 'node:os'
import { promisify } from 'node:util'
import { dirname, join, relative, resolve } from 'node:path'
import puppeteer from 'puppeteer-core'
import sharp from 'sharp'
import { FAST_CARD } from '../../tools/browser.mjs'
import { made } from './made.mjs'
import { serveMine } from './serve.mjs'

if (existsSync(join(homedir(), '.config/escritorio/modo-juego.on'))) throw new Error('A game has the card')
const has = (/** @type {string} */ word) => process.argv.includes(word)
const which = ['chrome', 'edge', 'firefox'].find(has) ?? 'chrome'
const n = has('1000') ? 1000 : 50
const phone = has('phone')
const SHOTS = resolve('shots/mine')
await mkdir(SHOTS, { recursive: true })
const folder = await made(n)
const PATHS = { chrome: 'C:/Program Files/Google/Chrome/Application/chrome.exe', edge: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', firefox: process.env.FIREFOX }
const profile = await mkdtemp(join(tmpdir(), 'mine-'))
let sent = 0
/** @type {[string, number][]} */
const files = []
const server = serveMine({ gave: (path, bytes) => { sent += bytes; files.push([path, bytes]) }, totals: join(profile, 'totals.json') })
await new Promise((done) => server.listen(0, '127.0.0.1', () => done(null)))
const address = `http://127.0.0.1:${/** @type {any} */ (server.address()).port}/`
const start = () => puppeteer.launch({
  browser: which === 'firefox' ? 'firefox' : 'chrome', executablePath: PATHS[/** @type {'chrome'} */ (which)], headless: true, userDataDir: profile,
  args: which === 'firefox' ? [] : ['--mute-audio', '--autoplay-policy=user-gesture-required', ...FAST_CARD],
  extraPrefsFirefox: { 'media.volume_scale': '0.0' },
  defaultViewport: phone ? { width: 390, height: 844, deviceScaleFactor: 2, isMobile: which !== 'firefox', hasTouch: which !== 'firefox' } : { width: 1280, height: 800 }
})
const wait = (/** @type {number} */ ms) => new Promise((done) => setTimeout(done, ms))
const name = `${which}-${n}${phone ? '-phone' : ''}`
/** @type {string[]} */
const wrong = []
/** @param {import('puppeteer-core').Browser} browser */
async function opened(browser) {
  const page = (await browser.pages())[0] ?? await browser.newPage()
  page.on('console', (m) => { if (['error', 'warn'].includes(m.type()) || process.env.LOUD) wrong.push(m.text().slice(0, 500)) })
  page.on('pageerror', (e) => wrong.push(String(e).slice(0, 200)))
  if (has('picker')) await page.evaluateOnNewDocument(() => { Object.assign(window, { showDirectoryPicker: undefined }) })
  const from = performance.now()
  await page.goto(address, { waitUntil: 'load' })
  console.log(`${name}: start page ${Math.round(performance.now() - from)} ms, ${Math.round(sent / 1024)} KB sent`)
  return page
}
const until = async (/** @type {() => Promise<any>} */ what, ms = 60000, says = 'something') => {
  for (const end = performance.now() + ms; performance.now() < end; await wait(50)) {
    const got = await what().catch(() => null)
    if (got) return got
  }
  throw new Error(`waited for ${says}`)
}
/** @param {import('puppeteer-core').Page} page */
const inApp = async (page) => /** @type {import('puppeteer-core').Frame} */ (await until(async () => page.frames().find((f) => f.url().includes('/app.html')), 60000, 'the app'))
/** @param {import('puppeteer-core').Page} page */
const shown = (page) => until(() => page.evaluate(() => document.getElementById('app')?.classList.contains('in')), 30000, 'the shelf')
/** @param {import('puppeteer-core').Page} page */
const times = (page) => page.evaluate(() => {
  const at = (/** @type {string} */ what) => performance.getEntriesByName(what)[0]?.startTime ?? NaN
  return Object.fromEntries(['first cover', 'whole read', 'shelf shown'].map((w) => [w, Math.round(at(w) - at('given'))]))
})
/** When there are covers in the middle of the screen, from the pixels: the app says it is ready before they have come down. @param {import('puppeteer-core').Page} page */
async function seen(page) {
  const [w, h] = phone ? [390, 844] : [1280, 800]
  const clip = { x: w * 0.3, y: h * 0.35, width: w * 0.4, height: h * 0.3 }
  return until(async () => {
    const at = await page.evaluate(() => performance.now() - performance.getEntriesByName('given')[0].startTime)
    const { channels } = await sharp(await page.screenshot({ clip })).stats()
    return Math.max(...channels.slice(0, 3).map((c) => c.mean)) > 25 && Math.round(at)
  }, 20000, 'covers on the screen')
}
/** Presses the button and fills the field that the browser's own window fills. @param {import('puppeteer-core').Page} page */
async function giveFolder(page) {
  // Firefox lets a tool give files and not a folder: they are given one by one, each with the place a folder would give it.
  const files = which === 'firefox' ? (await readdir(folder, { recursive: true, withFileTypes: true })).filter((e) => e.isFile()).map((e) => join(e.parentPath, e.name)) : []
  if (files.length) await page.evaluate((places) => {
    const field = /** @type {HTMLInputElement} */ (document.getElementById('folder'))
    field.removeAttribute('webkitdirectory')
    addEventListener('cancel', (e) => e.stopImmediatePropagation(), { capture: true, once: true }) // the window that a tool holds back counts as closed
    addEventListener('change', () => [...(field.files ?? [])].forEach((f, i) => Object.defineProperty(f, 'webkitRelativePath', { value: places[i] })), { capture: true, once: true })
  }, files.map((f) => relative(dirname(folder), f).replaceAll('\\', '/')))
  const [chooser] = await Promise.all([page.waitForFileChooser(), page.click('#main')])
  await chooser.accept(files.length ? files : [folder])
}
/** What the whole of this browser holds, in all its processes: private memory, as Windows counts it. @param {string} when */
async function memory(when) {
  const root = browser.process()?.pid
  const { stdout } = await promisify(execFile)('powershell', ['-NoProfile', '-Command', `$all = Get-CimInstance Win32_Process | Select-Object ProcessId, ParentProcessId, PrivatePageCount, CommandLine; $ids = @(${root}); do { $n = $ids.Count; $ids += @($all | Where-Object { $ids -contains $_.ParentProcessId -and $ids -notcontains $_.ProcessId } | ForEach-Object ProcessId) } while ($ids.Count -gt $n); $mine = $all | Where-Object { $ids -contains $_.ProcessId }; "$([math]::Round(($mine | Measure-Object PrivatePageCount -Sum).Sum / 1MB)) MB: " + (($mine | Sort-Object PrivatePageCount -Descending | Select-Object -First 4 | ForEach-Object { "$(if ($_.CommandLine -match '--type=([a-z-]+)') { $Matches[1] } else { 'main' }) $([math]::Round($_.PrivatePageCount / 1MB))" }) -join ', ')`])
  console.log(`${name}: memory ${when} ${stdout.trim()}`)
}
const shot = (/** @type {import('puppeteer-core').Page} */ page, /** @type {string} */ what) => page.screenshot({ path: join(SHOTS, `${name}-${what}.png`) })

let browser = await start()
try {
  let page = await opened(browser)
  await shot(page, '1-start')
  await memory('at the start page')
  if (which === 'firefox' || has('picker')) {
    // The window to choose a folder is the browser's: here the folder is put in the same field that it fills.
    await giveFolder(page)
  } else {
    const cdp = await page.createCDPSession()
    const data = { items: [], files: [folder], dragOperationsMask: 1 }
    for (const type of /** @type {const} */ (['dragEnter', 'dragOver', 'drop'])) await cdp.send('Input.dispatchDragEvent', { type, x: 300, y: 300, data })
  }
  await until(() => page.evaluate(() => performance.getEntriesByName('first cover').length), 15000, 'a cover')
  await shot(page, '2-coming')
  await shown(page)
  const there = await seen(page)
  console.log(`${name}:`, JSON.stringify({ ...await times(page), 'covers in front': there }))
  await wait(1200)
  await shot(page, '3-shelf')
  let app = await inApp(page)
  const cds = (/** @type {string} */ what) => app.evaluate(`(async () => { const cds = window.cds; return ${what} })()`)
  console.log(`${name}: on the shelf`, await cds('JSON.stringify({ discs: cds.albums.length, collection: localStorage.getItem("collection") })'))
  await memory('on the shelf')
  Object.assign(globalThis, { page, app, cds })
  if (!has('quick')) await (await import('./try-use.mjs')).use({ page, app, cds, wait, until, shot, name })
  console.log(`${name}: ${Math.round(sent / 1024)} KB sent so far; the largest:`, files.sort((a, b) => b[1] - a[1]).slice(0, 6).map(([p, b]) => `${p} ${Math.round(b / 1024)}`).join(', '))
  await browser.close()

  if (has('once')) { console.log([...new Set(wrong)].slice(0, 6)); await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }).catch(() => {}); process.exit() }
  // The next day.
  browser = await start()
  page = await opened(browser)
  await wait(600)
  await shot(page, '5-back')
  const says = await page.evaluate(() => [document.getElementById('title')?.textContent, document.getElementById('main')?.textContent])
  console.log(`${name}: back`, says.join(' / '))
  if (!(await page.evaluate(() => document.getElementById('app')?.hidden === false))) {
    if (which === 'firefox') {
      await giveFolder(page)
    } else await page.click('#main')
  }
  await shown(page)
  console.log(`${name}: back on the shelf`, JSON.stringify(await times(page)))
  await wait(1000)
  await shot(page, '6-back-shelf')
} catch (error) {
  console.log(error)
  const page = (await browser.pages().catch(() => []))[0]
  if (page) console.log(await page.evaluate(() => [document.getElementById('says')?.textContent, document.getElementById('main')?.textContent, `${/** @type {any} */ (document.getElementById('folder')).files.length} files in the field, first ${/** @type {any} */ (document.getElementById('folder')).files[0]?.webkitRelativePath}`, performance.getEntriesByType('mark').map((m) => m.name).join()]).catch(String))
  if (page) await shot(page, 'failed').catch(() => {})
} finally {
  console.log(`${name}: errors`, [...new Set(wrong)])
  await browser.close().catch(() => {})
  server.close()
  await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }).catch(() => {})
}
process.exit()
