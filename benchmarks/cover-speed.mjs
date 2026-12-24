/* global process, window, sessionStorage, console, setTimeout, URL, Buffer, performance, requestAnimationFrame */
// Headless cover benchmark. Run one instance at a time: node benchmarks/cover-speed.mjs
// Results are JSON lines so individual runs, not just their aggregates, can be audited.
import { createServer } from 'node:http'
import { readFile, writeFile, readdir, stat, mkdtemp, rm } from 'node:fs/promises'
import { closeSync, openSync, unlinkSync, writeSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, extname, dirname, basename, resolve } from 'node:path'
import { execFileSync } from 'node:child_process'
import puppeteer from 'puppeteer-core'
import sharp from 'sharp'
import { fileFor } from '../server/app.mjs'
import { processMemory } from '../tools/card.mjs'

const root = process.cwd()
async function removeTemp(path) {
  const full = resolve(path)
  if (dirname(full) !== resolve(tmpdir()) || !basename(full).startsWith('shelfworn-cover-')) throw new Error(`Refusing to remove ${full}`)
  await rm(full, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
}
const lockPath = join(tmpdir(), 'shelfworn-cover-speed.lock')
let lock
try { lock = openSync(lockPath, 'wx'); writeSync(lock, String(process.pid)) }
catch { throw new Error(`Another cover benchmark may be running. Check its PID in ${lockPath} before removing a stale lock.`) }
process.once('exit', () => { try { closeSync(lock); unlinkSync(lockPath) } catch { /* already gone */ } })
process.once('SIGINT', () => process.exit(130))
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.glb': 'model/gltf-binary', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' }
const sizes = { small: 375, large: 2030 }
const windows = process.argv.includes('--windows')
const software = process.argv.includes('--software')
const frameProbe = process.argv.includes('--frames')
const images = process.argv.includes('--small-only') ? ['small'] : process.argv.includes('--large-only') ? ['large'] : ['small', 'large']
const chosen = process.argv.find(arg => arg.startsWith('--case='))?.slice(7).split(',')
const repeats = Number(process.argv.find(arg => arg.startsWith('--repeats='))?.slice(10) ?? 5)
if (chosen && (!['40', '500'].includes(chosen[0]) || !['small', 'large'].includes(chosen[1]) || !['4', '6'].includes(chosen[2]) || !Number.isInteger(repeats) || repeats < 1)) throw new Error('Invalid --case or --repeats')
const selected = chosen ? [{ n: Number(chosen[0]), image: chosen[1], slow: Number(chosen[2]), repeat: repeats }] : process.argv.includes('--smoke') ? [{ n: 40, image: process.argv.includes('--large') ? 'large' : 'small', slow: process.argv.includes('--six') ? 6 : 4, repeat: 1 }] : windows ? [{ n: 40, image: 'large', slow: 4, repeat: 5 }] : [40, 500].flatMap(n => images.flatMap(image => [4, 6].map(slow => ({ n, image, slow, repeat: 5 }))))

// The measured code is instrumented in transit, never changed on disk. Clocks use timeOrigin
// so that jobs sent by the page and received by its worker can be compared.
const baseline = process.argv.includes('--baseline')
const visibleCovers = (desktop, settled) => {
  const cds = window.cds
  if (!cds || (settled && Math.abs(cds.state.scroll - cds.state.goal) >= 0.1)) return false
  if (desktop) return cds.shown()
  const visible = cds.placed().filter(p => cds.stage.inFrame(p, 0))
  return visible.length > 0 && visible.every(p => cds.skins.get(p.album)?.skin)
}
const drawn = () => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
const source = async path => baseline ? execFileSync('git', ['show', `origin/main:${path}`], { encoding: 'utf8', windowsHide: true }) : readFile(join(root, path), 'utf8')
const main = ((windows ? '' : "import { fetch, EventSource } from '/bench/fetch.js'; new Worker('/bench/library.js', { type: 'module' });\n") + await source('src/main.js'))
  .replace("const painter = new Worker('/src/painter.js', { type: 'module' })", "window.__coverTimes = []; window.__coverSeen = new Map(); const painter = new Worker('/src/painter.js', { type: 'module' })")
  .replace('wanted = [...new Set([...(snake.on ? inSnake() : []), ...nearest.map(({ album }) => album)])]', 'wanted = [...new Set([...(snake.on ? inSnake() : []), ...nearest.map(({ album }) => album)])]; for (const album of wanted) if (!window.__coverSeen.has(album.id)) window.__coverSeen.set(album.id, performance.timeOrigin + performance.now()); for (const id of window.__coverSeen.keys()) if (!wanted.some(a => a.id === id)) window.__coverSeen.delete(id)')
  .replace('jobs.get(data.job)?.(data)', "if (data.measure) window.__coverTimes.push(data.measure); jobs.get(data.job)?.(data)")
  .replace('const job = jobs.get(data.job)', 'if (data.measure) window.__coverTimes.push(data.measure); const job = jobs.get(data.job)')
  .replace('painter.postMessage({ job: lastJob, album, small: away, ...how })', 'painter.postMessage({ job: lastJob, album, small: away, submitted: performance.timeOrigin + performance.now(), seen: window.__coverSeen.get(album.id), ...how })')
  .replace("painter.postMessage({ job, album, small: away || output === 'android', ...how })", "painter.postMessage({ job, album, small: away || output === 'android', submitted: performance.timeOrigin + performance.now(), seen: window.__coverSeen.get(album.id), ...how })")
  .replace('const { print, print2, front, spine, native, blind } = await paint(album, { least: size, most: size, label: spineWide, skin: style })', 'const { print, print2, front, spine, native, blind, measure } = await paint(album, { least: size, most: size, label: spineWide, skin: style }); const uploadStart = performance.now()')
  .replace(/ {2}return skin\r?\n}/, "  if (measure) measure.upload = performance.now() - uploadStart; return skin\n}")
const painter = ((windows ? '' : "import { fetch } from '/bench/fetch.js';\n") + await source('src/painter.js'))
  .replace('async function cover(album, size, reduced) {', 'async function cover(album, size, reduced, t) {\n  let mark = performance.now()')
  .replace('  const image = await createImageBitmap(await res.blob())', '  const blob = await res.blob(); t.read = performance.now() - mark; mark = performance.now(); const image = await createImageBitmap(blob); t.decode = performance.now() - mark; mark = performance.now()')
  .replace(/(const small = await createImageBitmap\(image, \{[^\n]+\}\))/, '$1; t.resize = performance.now() - mark')
  .replace("  const { job, album, least, most, label, titles, quiet, wide, small = false, skin = 'translucent', discs } = data", "  const { job, album, least, most, label, titles, quiet, wide, small = false, skin = 'translucent', discs } = data; const measure = { job, schedule: data.seen === undefined ? null : Math.max(0, data.submitted - data.seen), queue: performance.timeOrigin + performance.now() - data.submitted, read: 0, decode: 0, resize: 0, paint: 0, upload: null }")
  .replace('await cover(album, most, small)', 'await cover(album, most, small, measure)')
  .replace('  if (titles) {', '  const paintStart = performance.now(); if (titles) {')
  .replace('  postMessage({ job, print, print2, front, spine, native, blind },', '  measure.paint = performance.now() - paintStart; postMessage({ job, print, print2, front, spine, native, blind, measure },')

if (!main.includes('measure.upload =') || !main.includes('submitted: performance.timeOrigin') || !main.includes('window.__coverTimes.push') || !main.includes('window.__coverSeen.set') || !painter.includes('t.resize =') || !painter.includes('measure.paint =')) throw new Error('Measurement hooks no longer match the sources')

async function fixture(side) {
  // Seeded fixtures are generated once per scenario; the same image is returned for every album.
  // JPEG content is high-entropy, avoiding misleading compressed blank images.
  const rgb = Buffer.allocUnsafe(side * side * 3)
  let seed = 0x12345678
  for (let i = 0; i < rgb.length; i++) { seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5; rgb[i] = seed & 255 }
  return sharp(rgb, { raw: { width: side, height: side, channels: 3 } }).jpeg({ quality: 85 }).toBuffer()
}

for (const scenario of selected) {
  const image = await fixture(sizes[scenario.image])
  const albums = Array.from({ length: scenario.n }, (_, i) => ({ id: `l${String(i).padStart(12, '0')}`, title: `Record ${i}`, artist: `Artist ${i}`, year: 2000, tracks: 10, discs: 1, hasCover: true }))
  let cacheDir = ''
  let serverSteps = []
  const server = createServer(async (req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1')
    if (url.pathname === '/bench/library.js') {
      res.writeHead(200, { 'content-type': 'text/javascript', 'cache-control': 'no-store' })
      return res.end("import { serve } from './calls.js'; serve(async ({ url, method, body }) => { const res = await globalThis.fetch(url, { method, ...(body ? { body } : {}) }); return { status: res.status, body: await res.blob() } })")
    }
    if (url.pathname === '/bench/fetch.js' || url.pathname === '/bench/calls.js') {
      res.writeHead(200, { 'content-type': 'text/javascript', 'cache-control': 'no-store' })
      return res.end(await readFile(join(root, 'android/web', url.pathname.split('/').pop())))
    }
    if (url.pathname.startsWith('/api/cover/')) {
      const requested = Number(url.searchParams.get('size'))
      if (![512, 1024].includes(requested)) { res.writeHead(200, { 'content-type': 'image/jpeg', 'cache-control': 'no-store' }); return res.end(image) }
      if (image.length <= 128 * 1024 && sizes[scenario.image] <= requested) {
        serverSteps.push({ hit: false, read: 0, transform: 0, bypass: true })
        res.writeHead(200, { 'content-type': 'image/jpeg', 'cache-control': 'no-store' }); return res.end(image)
      }
      const target = join(cacheDir, `${url.pathname.split('/').pop()}-${requested}.webp`)
      const start = performance.now()
      let hit = true
      let result = await readFile(target).catch(() => null)
      const read = performance.now() - start
      let transform = 0
      if (!result) {
        hit = false
        const begin = performance.now()
        result = await sharp(image).resize({ width: requested, height: requested, fit: 'inside', withoutEnlargement: true }).webp({ quality: 85 }).toBuffer()
        transform = performance.now() - begin
        await writeFile(target, result)
      }
      serverSteps.push({ hit, read, transform })
      res.writeHead(200, { 'content-type': result[0] === 0xff ? 'image/jpeg' : 'image/webp', 'cache-control': 'no-store' }); return res.end(result)
    }
    if (url.pathname === '/api/alive') { res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store' }); res.write(': alive\n\n'); return }
    if (url.pathname.startsWith('/api/')) {
      const body = url.pathname === '/api/config' ? { output: windows ? 'direct' : 'android', away: false, library: false, lyrics: false } : url.pathname === '/api/albums' ? albums : url.pathname === '/api/card' ? { free: null } : []
      res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' }); return res.end(JSON.stringify(body))
    }
    try {
      const file = fileFor(url.pathname)
      if (!file) throw new Error('bad path')
      const bytes = url.pathname === '/src/main.js' ? main : url.pathname === '/src/painter.js' ? painter : await readFile(file)
      res.writeHead(200, { 'content-type': types[extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' }); res.end(bytes)
    } catch { res.writeHead(404); res.end() }
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  try {
    for (let repeat = 0; repeat < scenario.repeat; repeat++) {
      const profile = await mkdtemp(join(tmpdir(), 'shelfworn-cover-bench-'))
      cacheDir = await mkdtemp(join(tmpdir(), 'shelfworn-cover-cache-'))
      try {
        for (const opening of ['cold', 'second']) {
          serverSteps = []
          const graphics = software ? ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--disable-gpu-compositing'] : ['--use-angle=d3d11', '--force_low_power_gpu', '--enable-gpu', '--ignore-gpu-blocklist']
          const browser = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, userDataDir: profile, args: [...graphics, '--mute-audio', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'] })
          try {
          const workerThrottles = []
          browser.on('targetcreated', async target => {
            if (target.type() !== 'other') return
            try { await (await target.createCDPSession()).send('Emulation.setCPUThrottlingRate', { rate: scenario.slow }); workerThrottles.push({ url: target.url(), ok: true }) } catch (error) { workerThrottles.push({ url: target.url(), ok: false, error: String(error) }) }
          })
          const page = await browser.newPage()
          await page.setViewport(windows ? { width: 1024, height: 768, deviceScaleFactor: 1, hasTouch: true } : { width: 393, height: 852, deviceScaleFactor: 1, isMobile: true, hasTouch: true })
          const cdp = await page.createCDPSession()
          await cdp.send('Emulation.setCPUThrottlingRate', { rate: scenario.slow })
          await page.evaluateOnNewDocument(() => sessionStorage.setItem('signed', '1'))
          const start = Date.now()
          await page.goto(`http://127.0.0.1:${server.address().port}/?auto`, { waitUntil: 'domcontentloaded' })
          await page.waitForFunction(visibleCovers, { timeout: 90000, polling: 50 }, windows, false)
          await page.evaluate(drawn)
          const opened = Date.now() - start
          const before = await page.evaluate(() => window.__coverTimes.length)
          await page.evaluate(() => { window.cds.frames.length = 0 })
          const swipeFrom = await page.evaluate(() => window.cds.state.scroll)
          const frameSamples = []
          // Four quick swipes exercise the same touch handler and fling as the telephone.
          // Time starts only after the final finger-up event.
          for (let turn = 0; turn < 4; turn++) {
            const [startX, xs, y] = windows ? [860, [720, 580, 440, 300, 160], 400] : [330, [275, 220, 165, 110, 55], 440]
            const began = Date.now() / 1000
            let point = 0
            await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', timestamp: began, touchPoints: [{ x: startX, y }] })
            for (const x of xs) {
              await new Promise(resolve => setTimeout(resolve, 12))
              await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', timestamp: began + (++point * 0.012), touchPoints: [{ x, y }] })
              if (frameProbe) {
                const picture = await page.screenshot({ encoding: 'binary' })
                const { channels } = await sharp(picture).stats()
                frameSamples.push({ black: channels.slice(0, 3).every(channel => channel.max <= 3) })
              }
            }
            await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', timestamp: began + 0.072, touchPoints: [] })
          }
          const swipeStart = Date.now()
          await page.waitForFunction(visibleCovers, { timeout: 90000, polling: 50 }, windows, true)
          await page.evaluate(drawn)
          const swipe = Date.now() - swipeStart
          const motion = await page.evaluate(() => ({ from: 0, to: window.cds.state.scroll, frames: [...window.cds.frames] }))
          motion.from = swipeFrom
          if (Math.abs(motion.to - motion.from) < 1) throw new Error('The synthetic swipes did not move the shelf')
          const times = await page.evaluate(() => window.__coverTimes)
          const card = await page.evaluate(() => window.cds.stage.card)
          const memoryMiB = processMemory(browser.process().pid)
          const diskBytes = (await Promise.all((await readdir(cacheDir)).map(async name => (await stat(join(cacheDir, name))).size))).reduce((a, b) => a + b, 0)
          console.log(JSON.stringify({ ...scenario, windows, software, card, repeat: repeat + 1, opening, bytes: image.length, opened, swipe, memoryMiB, diskBytes, motion, frameSamples, workerThrottles, serverSteps, openingSteps: times.slice(0, before), swipeSteps: times.slice(before) }))
          } finally { await browser.close() }
        }
      } finally { await removeTemp(profile); await removeTemp(cacheDir) }
    }
  } finally { server.close(); server.closeAllConnections() }
}
