// node web/mine/measure.mjs [chrome|edge|firefox] [files] [phone] [times]: how long somebody waits at /mine/ of web/dist for their own
// shelf, and what the browser takes, with a made-up folder of so many files. FIREFOX: where firefox.exe is. SOFT=1: with no card.
// Times are from when the folder is given. `covers in front` is read from the pixels: the app says it is ready before they come down.
import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdtemp, readdir, rm } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import { dirname, join, relative } from 'node:path'
import { promisify } from 'node:util'
import puppeteer from 'puppeteer-core'
import sharp from 'sharp'
import { FAST_CARD } from '../../tools/browser.mjs'
import { serve } from '../tools/serve.mjs'
import { made } from './made.mjs'

if (existsSync(join(homedir(), '.config/escritorio/modo-juego.on'))) throw new Error('A game has the card')
const has = (/** @type {string} */ word) => process.argv.includes(word)
const which = ['chrome', 'edge', 'firefox'].find(has) ?? 'chrome'
const numbers = process.argv.slice(2).map(Number).filter(Boolean)
const [n = 50, times = 1] = numbers
const phone = has('phone')
const folder = await made(n)
const PATHS = { chrome: 'C:/Program Files/Google/Chrome/Application/chrome.exe', edge: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', firefox: process.env.FIREFOX }
const screen = phone ? { width: 390, height: 844 } : { width: 1280, height: 800 }
const wait = (/** @type {number} */ ms) => new Promise((done) => setTimeout(done, ms))

/** What all the processes of a browser hold: private memory, in MB, and that of its largest ones. @param {number | undefined} root */
async function memory(root) {
  const { stdout } = await promisify(execFile)('powershell', ['-NoProfile', '-Command', `$all = Get-CimInstance Win32_Process | Select-Object ProcessId, ParentProcessId, PrivatePageCount, CommandLine; $ids = @(${root}); do { $n = $ids.Count; $ids += @($all | Where-Object { $ids -contains $_.ParentProcessId -and $ids -notcontains $_.ProcessId } | ForEach-Object ProcessId) } while ($ids.Count -gt $n); $mine = $all | Where-Object { $ids -contains $_.ProcessId }; "$([math]::Round(($mine | Measure-Object PrivatePageCount -Sum).Sum / 1MB)) MB: " + (($mine | Sort-Object PrivatePageCount -Descending | Select-Object -First 3 | ForEach-Object { "$(if ($_.CommandLine -match '--type=([a-z-]+)') { $Matches[1] } else { 'main' }) $([math]::Round($_.PrivatePageCount / 1MB))" }) -join ', ')`])
  return stdout.trim()
}

for (let i = 0; i < times; i++) {
  let sent = 0
  const server = serve((_, bytes) => { sent += bytes })
  await new Promise((done) => server.listen(0, '127.0.0.1', () => done(null)))
  const profile = await mkdtemp(join(tmpdir(), 'mine-'))
  const browser = await puppeteer.launch({
    browser: which === 'firefox' ? 'firefox' : 'chrome', executablePath: PATHS[/** @type {'chrome'} */ (which)], headless: true, userDataDir: profile,
    args: which === 'firefox' ? [] : ['--mute-audio', ...(process.env.SOFT === '1' ? ['--disable-gpu', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] : FAST_CARD)],
    extraPrefsFirefox: { 'media.volume_scale': '0.0' },
    defaultViewport: { ...screen, ...(phone ? { deviceScaleFactor: 2, isMobile: which !== 'firefox', hasTouch: which !== 'firefox' } : {}) }
  })
  try {
    const page = (await browser.pages())[0] ?? await browser.newPage()
    page.on('pageerror', (e) => console.log('ERROR', String(e).slice(0, 300)))
    await page.goto(`http://127.0.0.1:${/** @type {import('node:net').AddressInfo} */ (server.address()).port}/mine/`)
    await page.waitForFunction(() => /** @type {any} */ (document.getElementById('main')).onclick)
    if (which === 'firefox') {
      // It lets a tool give files and not a folder: each with the place that a folder would give it.
      const files = (await readdir(folder, { recursive: true, withFileTypes: true })).filter((e) => e.isFile()).map((e) => join(e.parentPath, e.name))
      await page.evaluate((places) => {
        const field = /** @type {HTMLInputElement} */ (document.getElementById('folder'))
        field.removeAttribute('webkitdirectory')
        addEventListener('cancel', (e) => e.stopImmediatePropagation(), { capture: true, once: true }) // the window that a tool holds back counts as closed
        addEventListener('change', () => [...(field.files ?? [])].forEach((f, i) => Object.defineProperty(f, 'webkitRelativePath', { value: places[i] })), { capture: true, once: true })
      }, files.map((f) => relative(dirname(folder), f).replaceAll('\\', '/')))
      const [chooser] = await Promise.all([page.waitForFileChooser(), page.click('#main')])
      await chooser.accept(files)
    } else {
      const cdp = await page.createCDPSession()
      for (const type of /** @type {const} */ (['dragEnter', 'dragOver', 'drop'])) await cdp.send('Input.dispatchDragEvent', { type, x: 300, y: 300, data: { items: [], files: [folder], dragOperationsMask: 1 } })
    }
    await page.waitForFunction(() => document.getElementById('app')?.classList.contains('in'), { timeout: 90000 })
    const clip = { x: screen.width * 0.3, y: screen.height * 0.35, width: screen.width * 0.4, height: screen.height * 0.3 }
    let front = 0
    for (;;) {
      front = await page.evaluate(() => performance.now() - performance.getEntriesByName('given')[0].startTime)
      const { channels } = await sharp(await page.screenshot({ clip })).stats()
      if (Math.max(...channels.slice(0, 3).map((c) => c.mean)) > 25) break
      if (front > 90000) throw new Error('the shelf is black')
    }
    // Everything there is, on the shelf that is already open.
    const whole = await page.waitForFunction(async () => {
      const { cds } = /** @type {any} */ (document.getElementById('app')).contentWindow
      const [discs, volumes] = [cds.albums.length, cds.comics?.items.length ?? 0]
      const all = /** @type {any} */ (window)
      if (all.were !== discs + volumes) Object.assign(window, { were: discs + volumes, since: performance.now() })
      return performance.now() - all.since > 8000 && { discs, volumes, ms: Math.round(all.since - performance.getEntriesByName('given')[0].startTime) }
    }, { timeout: 120000, polling: 100 }).then((h) => /** @type {Promise<unknown>} */ (h.jsonValue()))
    const first = await page.evaluate(() => Math.round(performance.getEntriesByName('first cover')[0]?.startTime - performance.getEntriesByName('given')[0].startTime))
    await wait(2000)
    console.log(`${which} ${n}${phone ? ' phone' : ''}: ${JSON.stringify({ 'first cover': first, 'covers in front': Math.round(front), 'all of it on the shelf': whole })}, ${Math.round(sent / 1024)} KB, ${await memory(browser.process()?.pid)}`)
    await page.screenshot({ path: `shots/mine/${which}-${n}${phone ? '-phone' : ''}.png` })
  } finally {
    await browser.close().catch(() => {})
    server.close()
    server.closeAllConnections()
    await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }).catch(() => {})
  }
}
process.exit()
