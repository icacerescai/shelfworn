// node web/tools/edge.mjs: in a real Edge, in full screen on the largest screen there is, what is at the top answers a
// click, and with F11 it is lower than Edge's own bar, which comes over the page when the mouse goes up there. It is on a
// Windows desktop nobody sees: edge.py. Needs Windows and Python.
import '../../tools/own-folder.mjs'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { fileURLToPath } from 'node:url'
import puppeteer from 'puppeteer-core'
import { serve } from './serve.mjs'

const EDGE = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
const F11 = 0x7a
/** How high that bar is, its tabs and its address, in the screen's points: measured with it out, in Edge 159. */
const BAR = 80
const wait = (/** @type {number} */ ms) => new Promise((resolve) => setTimeout(resolve, ms))

/** @param {number} zoom the page's, as 1.25 @param {'F11' | 'page'} way who asked for the full screen */
async function look(zoom, way) {
  const server = serve()
  await new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(null)))
  const url = `http://127.0.0.1:${/** @type {import('node:net').AddressInfo} */ (server.address()).port}/`
  const profile = await mkdtemp(join(tmpdir(), 'shelfworn-edge-'))
  await mkdir(join(profile, 'Default'))
  await writeFile(join(profile, 'Default/Preferences'), JSON.stringify({ partition: { default_zoom_level: { x: Math.log(zoom) / Math.log(1.2) } } }))
  const port = 9500 + Math.floor(Math.random() * 400)
  const hand = spawn('python', [fileURLToPath(new URL('edge.py', import.meta.url)), EDGE, String(port), url, profile], { stdio: ['pipe', 'pipe', 'inherit'] })
  const said = createInterface({ input: hand.stdout })[Symbol.asyncIterator]()
  const next = async () => JSON.parse(String((await said.next()).value))
  const tell = (/** @type {(string | number)[]} */ ...what) => {
    hand.stdin.write(`${JSON.stringify(what)}\n`)
    return next()
  }
  const pid = await next()
  /** @type {import('puppeteer-core').Browser | undefined} */
  let browser
  try {
    for (let tries = 0; tries < 80 && !browser; tries++) {
      await wait(250)
      browser = await puppeteer.connect({ browserURL: `http://127.0.0.1:${port}`, defaultViewport: null }).catch(() => undefined)
    }
    assert.ok(browser, 'Edge did not open')
    const page = await (await browser.waitForTarget((t) => t.type() === 'page' && t.url().startsWith(url), { timeout: 15000 })).page()
    assert.ok(page)
    const out = await browser.newPage()
    await assert.rejects(out.goto('https://example.com', { timeout: 8000 }), /ERR_PROXY_CONNECTION_FAILED/, 'this Edge can reach the outside')
    await out.close()
    await page.bringToFront()
    const [left, top, right, bottom] = /** @type {number[][]} */ (await tell('screens')).sort((a, b) => (b[2] - b[0]) * (b[3] - b[1]) - (a[2] - a[0]) * (a[3] - a[1]))[0]
    await tell('place', left + 80, top + 80, (right - left) * 0.8 | 0, (bottom - top) * 0.8 | 0)
    await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }])
    await page.waitForSelector('#enter.ready', { timeout: 60000 })
    await page.evaluate(() => {
      for (const draw of /** @type {const} */ (['drawArrays', 'drawElements', 'drawArraysInstanced', 'drawElementsInstanced', 'blitFramebuffer'])) WebGL2RenderingContext.prototype[draw] = () => {} // nobody looks at the discs
      document.getElementById('enter')?.click()
      Object.assign(window, { clicked: [] })
      addEventListener('click', (e) => /** @type {any} */ (window).clicked.push(/** @type {Element} */ (e.target).closest('button')?.id || /** @type {Element} */ (e.target).closest('button')?.dataset.tab || 'the discs'), true)
    })
    await page.waitForSelector('#enter', { hidden: true, timeout: 30000 })
    if (way === 'F11') await tell('key', F11)
    else await (await page.createCDPSession()).send('Runtime.evaluate', { expression: 'document.documentElement.requestFullscreen()', userGesture: true, awaitPromise: true })
    await wait(2500)
    /** @type {string[]} */
    const wrong = []
    const { screen, all } = await page.evaluate(() => ({
      screen: `${innerWidth}x${innerHeight} at ${devicePixelRatio}`,
      all: ['[data-tab=support]', '[data-tab=download]', '[data-tab=collection]', '#other', '#more'].map((which) => {
        const b = /** @type {HTMLElement} */ (document.querySelector(which))
        const range = document.createRange()
        range.selectNodeContents(b)
        const r = range.getBoundingClientRect()
        return { name: b.id || String(b.dataset.tab), x: r.left + r.width / 2, top: r.top, bottom: r.bottom, ratio: devicePixelRatio, zoom: outerWidth / innerWidth }
      })
    }))
    for (const { name, x, top, bottom, ratio, zoom } of all) {
      if (way === 'F11' && (top - 2) * zoom < BAR) wrong.push(`${name} begins at ${Math.round(top * zoom)}, and Edge's bar comes down to ${BAR}`)
      for (const [where, y] of /** @type {const} */ ([['over it', top - 4], ['its foot', bottom - 1]])) {
        await page.evaluate('window.clicked.length = 0')
        await tell('click', Math.round(x * ratio), Math.round(y * ratio))
        await wait(250)
        const got = await page.evaluate('window.clicked.join()')
        if (got !== name) wrong.push(`${name}, ${where} (${Math.round(y)}): ${got || 'nobody'}`)
        await page.evaluate(() => document.querySelectorAll('dialog').forEach((d) => d.close()))
      }
    }
    const { account_info: accounts = [] } = JSON.parse(await readFile(join(profile, 'Default/Preferences'), 'utf8'))
    assert.deepEqual(accounts, [], 'this Edge has signed in')
    return { screen, wrong }
  } finally {
    await Promise.race([browser?.close().catch(() => {}), wait(4000)])
    try {
      process.kill(pid)
    } catch {
      // it has closed by itself
    }
    hand.stdin.end('["quit"]\n')
    server.close()
    server.closeAllConnections()
    await wait(400)
    await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }).catch(() => {})
  }
}

for (const [way, zoom] of /** @type {const} */ ([['F11', 1], ['F11', 1.5], ['page', 1]])) {
  const { screen, wrong } = await look(zoom, way)
  console.log(wrong.length ? 'NO ' : 'ok ', `full screen by ${way === 'F11' ? 'F11' : 'the page'}, ${screen}`, wrong.length ? `\n      ${wrong.join('\n      ')}` : ': all that is at the top answers')
  if (wrong.length) process.exitCode = 1
}
process.exit()
