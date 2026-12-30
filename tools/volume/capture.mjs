// Headless capture script for tools/volume/trial.html using SwiftShader (NO GPU, one page at a time, low memory).
// Serves repo files over 127.0.0.1 and writes PNG captures at 1280x720 and 360x800 into shots/volume/.
import '../own-folder.mjs'
import { createServer } from 'node:http'
import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { extname, join, resolve } from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'
import puppeteer from 'puppeteer-core'

const ROOT = resolve(fileURLToPath(new URL('../..', import.meta.url)))
const OUT_DIR = join(ROOT, 'shots', 'volume')
const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe'

/** @type {Record<string, string>} */
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.woff2': 'font/woff2',
  '.glb': 'model/gltf-binary',
  '.svg': 'image/svg+xml',
  '.json': 'application/json'
}

/** Lightweight local static server mapping /src, /vendor/three, /font, /models cleanly. */
function startServer() {
  return createServer(async (req, res) => {
    const pathname = new URL(req.url ?? '/', 'http://127.0.0.1').pathname
    let filePath = ''
    if (pathname === '/' || pathname === '/trial') filePath = join(ROOT, 'tools', 'volume', 'trial.html')
    else if (pathname.startsWith('/vendor/three/')) filePath = join(ROOT, 'node_modules', 'three', pathname.slice('/vendor/three/'.length))
    else if (pathname.startsWith('/font/') || pathname.startsWith('/models/')) filePath = join(ROOT, 'public', pathname.slice(1))
    else filePath = join(ROOT, pathname.slice(1))

    const safe = resolve(filePath)
    if (!safe.startsWith(ROOT)) {
      res.writeHead(403).end()
      return
    }
    try {
      const data = await readFile(safe)
      res.writeHead(200, { 'Content-Type': MIME[extname(safe)] ?? 'application/octet-stream' })
      res.end(data)
    } catch {
      res.writeHead(404).end('not found')
    }
  })
}

const SHOT_PLAN = [
  // Close-up sculptural object studies
  { name: 'hero-front', query: 'mode=hero&angle=front&clean=1' },
  { name: 'hero-spine', query: 'mode=hero&angle=spine&clean=1' },
  { name: 'hero-pages', query: 'mode=hero&angle=pages&clean=1' },
  // All six real views from src/views/ with mixed manga, comics, and CD cases
  { name: 'view-skewed', query: 'mode=views&view=skewed&clean=1' },
  { name: 'view-wave', query: 'mode=views&view=wave&clean=1' },
  { name: 'view-shelf', query: 'mode=views&view=shelf&clean=1' },
  { name: 'view-arc', query: 'mode=views&view=arc&clean=1' },
  { name: 'view-crate', query: 'mode=views&view=crate&clean=1' },
  { name: 'view-floor', query: 'mode=views&view=floor&clean=1' },
  // Taking out and opening sequence (shelf -> turning -> opening -> flat reader handoff)
  { name: 'open-manga-pull', query: 'mode=open&kind=manga&t=0.22&clean=1' },
  { name: 'open-manga-mid', query: 'mode=open&kind=manga&t=0.58&clean=1' },
  { name: 'open-manga-flat', query: 'mode=open&kind=manga&t=1.6&clean=1' },
  { name: 'open-comic-mid', query: 'mode=open&kind=comic&t=0.58&clean=1' },
  { name: 'open-comic-flat', query: 'mode=open&kind=comic&t=1.6&clean=1' },
  // 100-volume long series proposal
  { name: 'series-100-proposal', query: 'mode=series&clean=1' }
]

const args = process.argv.slice(2)
const argVal = (/** @type {string} */ prefix, /** @type {string} */ fallback) => {
  const hit = args.find((a) => a.startsWith(prefix))
  return hit ? hit.slice(prefix.length) : fallback
}
const filter = argVal('--filter=', '')
const round = argVal('--round=', 'final')
const destDir = join(OUT_DIR, round)
await mkdir(destDir, { recursive: true })

const server = startServer()
await new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(null)))
const port = /** @type {import('node:net').AddressInfo} */ (server.address()).port
const profile = await mkdtemp(join(tmpdir(), 'shelfworn-vol-'))

// Headless Chrome with SwiftShader software WebGL (no GPU, single page at a time)
const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: true,
  userDataDir: profile,
  args: [
    '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1',
    '--use-angle=swiftshader',
    '--enable-unsafe-swiftshader',
    '--disable-gpu-compositing',
    '--disable-dev-shm-usage',
    '--no-first-run',
    '--mute-audio'
  ]
})

try {
  const page = await browser.newPage()
  page.on('pageerror', (e) => console.error('PAGEERROR:', String(e)))
  page.on('console', (m) => { if (m.type() === 'error') console.error('CONSOLE:', m.text()) })

  const viewports = [
    { tag: '1280x720', width: 1280, height: 720, isMobile: false },
    { tag: '360x800', width: 360, height: 800, isMobile: true }
  ]

  const shots = SHOT_PLAN.filter((s) => !filter || s.name.includes(filter))

  for (const vp of viewports) {
    await page.setViewport({ width: vp.width, height: vp.height, deviceScaleFactor: 1, isMobile: vp.isMobile })
    // Load once per viewport, then switch modes cleanly inside the same page to save RAM & startup time
    await page.goto(`http://127.0.0.1:${port}/trial?${shots[0].query}`, { waitUntil: 'networkidle0', timeout: 60000 })
    await page.waitForFunction(() => Boolean(/** @type {any} */ (window).volumeTrial?.ready), { timeout: 30000 })

    for (const shot of shots) {
      const sp = new URLSearchParams(shot.query)
      /** @type {Record<string, string | number>} */
      const opts = {}
      for (const [k, v] of sp.entries()) {
        if (k !== 'mode' && k !== 'clean') opts[k] = k === 't' ? Number(v) : v
      }
      const mode = sp.get('mode') ?? 'hero'
      const stats = await page.evaluate((m, o) => /** @type {any} */ (window).volumeTrial.setMode(m, o), mode, opts)
      // Give WebGL two animation frames to flush cleanly
      await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(null)))))
      const outPath = join(destDir, `${shot.name}-${vp.tag}.png`)
      await page.screenshot({ path: outPath })
      console.log(`saved ${outPath} (${stats.triangles} tris, ${stats.geometries} geos, ${stats.textures} texs)`)
    }
    // Verify clean GPU disposal between viewports
    const afterDispose = await page.evaluate(() => /** @type {any} */ (window).volumeTrial.disposeAll())
    console.log(`disposed ${vp.tag}: geos=${afterDispose.geometries}, texs=${afterDispose.textures}`)
  }
} finally {
  await Promise.race([browser.close(), new Promise((r) => setTimeout(r, 3000))])
  browser.process()?.kill()
  server.close()
  server.closeAllConnections()
  await rm(profile, { recursive: true, force: true, maxRetries: 4, retryDelay: 200 }).catch(() => {})
}
