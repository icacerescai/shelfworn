// node web/tools/comics.mjs: draws the website's three made-up sample volumes (two manga, one comic):
// front covers from tools/volume/artwork.js and interior sample pages from tools/reader/draw.mjs.
// Uses software rendering only (never GPU).
import { createServer } from 'node:http'
import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, extname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import puppeteer from 'puppeteer-core'
import sharp from 'sharp'
import { BOOKS, pageOf } from '../../tools/reader/draw.mjs'

const WEB = dirname(fileURLToPath(import.meta.url))
const ROOT = resolve(WEB, '../..')
const COVERS_DIR = join(ROOT, 'web/comics/covers')
const PAGES_DIR = join(ROOT, 'web/comics/pages')
const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe'
/** @type {Record<string, string>} */
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.woff2': 'font/woff2' }

/** Halftone dots matching tools/reader/draw.mjs for crisp B&W manga pages. @type {Map<number, [number, number]>} */
const TONES = new Map([[0xcc, [11, 2.7]], [0x88, [11, 4.2]]])
/** @param {Buffer} pixels @param {number} width */
function mangaDots(pixels, width) {
  const greys = Uint8Array.from(pixels)
  for (let i = 0; i < pixels.length; i++) {
    const tone = TONES.get(pixels[i])
    if (!tone || (greys[i - 1] !== greys[i] && greys[i + 1] !== greys[i])) continue
    const [apart, size] = tone
    const [x, y] = [i % width, (i / width) | 0]
    const row = Math.floor(y / apart)
    const [dx, dy] = [((x + (row % 2) * (apart / 2)) % apart) - apart / 2, (y % apart) - apart / 2]
    pixels[i] = dx * dx + dy * dy < size * size ? 0x20 : 0xff
  }
  return pixels
}

/** @type {{ id: string, series: string, number: number, title: string, author: string, pages: number, rtl: boolean, kind: 'manga' | 'comic', samplePages: number }[]} */
const samples = JSON.parse(await readFile(join(ROOT, 'web/data/comics.json'), 'utf8'))
await mkdir(COVERS_DIR, { recursive: true })
await mkdir(PAGES_DIR, { recursive: true })

// 1. Interior pages from tools/reader/draw.mjs (pure Node + sharp, no browser)
// Distinct page slices so the two manga have different spreads and the comic is full colour.
const PAGE_SETS = {
  'manga-solar-07': { book: BOOKS[0], indices: [2, 3, 5, 6, 7, 8] },
  'manga-kiri-01': { book: BOOKS[0], indices: [9, 10, 11, 12, 14, 15] },
  'comic-orbital-14': { book: BOOKS[1], indices: [1, 2, 3, 4, 5, 6] }
}

for (const vol of samples) {
  const plan = PAGE_SETS[/** @type {keyof typeof PAGE_SETS} */ (vol.id)]
  for (let i = 0; i < plan.indices.length; i++) {
    const { svg: rawSvg, width, height } = pageOf(plan.book, plan.indices[i])
    const svg = rawSvg.replace(/<text x="[^"]*" y="[^"]*" text-anchor="middle" font-family="Georgia, serif" font-size="38" fill="#111">\d+<\/text>/, '')
    const out = join(PAGES_DIR, `${vol.id}-${i + 1}.webp`)
    const drawn = sharp(Buffer.from(svg))
    if (vol.kind === 'manga') {
      const raw = await drawn.flatten({ background: '#ffffff' }).toColourspace('b-w').raw().toBuffer()
      await sharp(mangaDots(raw, width), { raw: { width, height, channels: 1 } })
        .resize(840)
        .webp({ quality: 78, effort: 6 })
        .toFile(out)
    } else {
      await drawn
        .resize(840)
        .webp({ quality: 80, effort: 6 })
        .toFile(out)
    }
    console.log(`web/comics/pages/${vol.id}-${i + 1}.webp`)
  }
}

// 2. Front covers from tools/volume/artwork.js (software Chrome with local fonts)
const server = createServer(async (req, res) => {
  const path = decodeURIComponent((req.url || '/').split('?')[0])
  if (path === '/draw') {
    const html = `<!doctype html><html><head><meta charset="utf-8"><style>
      @font-face { font-family: "Schibsted Grotesk"; src: url("/public/font/schibsted-grotesk.woff2") format("woff2"); font-weight: 400 900; font-display: block; }
      @font-face { font-family: "Atkinson Hyperlegible"; src: url("/public/font/atkinson-hyperlegible-400.woff2") format("woff2"); font-weight: 400; font-display: block; }
      @font-face { font-family: "Atkinson Hyperlegible"; src: url("/public/font/atkinson-hyperlegible-700.woff2") format("woff2"); font-weight: 700; font-display: block; }
      @font-face { font-family: "Syne"; src: url("/public/font/syne-700.woff2") format("woff2"); font-weight: 700; font-display: block; }
      @font-face { font-family: "Space Mono"; src: url("/public/font/space-mono-700.woff2") format("woff2"); font-weight: 700; font-display: block; }
      body { margin: 0; background: #000; }
    </style></head><body><script type="module">
      import { SAMPLE_VOLUMES, drawFrontCover } from '/tools/volume/artwork.js'
      window.renderCover = async (id, width) => {
        await document.fonts.ready
        const vol = SAMPLE_VOLUMES.find((v) => v.id === id)
        if (!vol) throw new Error('missing sample volume: ' + id)
        const c = drawFrontCover(vol, width)
        return c.toDataURL('image/png')
      }
      window.ready = true
    </script></body></html>`
    return res.writeHead(200, { 'content-type': MIME['.html'] }).end(html)
  }
  const file = resolve(ROOT, path.replace(/^\/+/, ''))
  if (!file.startsWith(ROOT)) return res.writeHead(403).end()
  try {
    const data = await readFile(file)
    res.writeHead(200, { 'content-type': MIME[extname(file)] || 'application/octet-stream' }).end(data)
  } catch {
    res.writeHead(404).end()
  }
})
await new Promise((r) => server.listen(0, '127.0.0.1', () => r(null)))
const port = /** @type {import('node:net').AddressInfo} */ (server.address()).port
const profile = await mkdtemp(join(tmpdir(), 'shelfworn-web-comics-'))
const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: true,
  userDataDir: profile,
  args: ['--disable-gpu', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--disable-gpu-compositing', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']
})

try {
  const page = await browser.newPage()
  await page.goto(`http://127.0.0.1:${port}/draw`, { waitUntil: 'networkidle0' })
  await page.waitForFunction(() => Boolean(/** @type {any} */ (window).ready))
  for (const vol of samples) {
    const dataUrl = await page.evaluate((id) => /** @type {any} */ (window).renderCover(id, 768), vol.id)
    const png = Buffer.from(dataUrl.replace(/^data:image\/png;base64,/, ''), 'base64')
    const out = join(COVERS_DIR, `${vol.id}.webp`)
    await sharp(png).webp({ quality: 84, effort: 6 }).toFile(out)
    console.log(`web/comics/covers/${vol.id}.webp`)
  }
  await page.close()
} finally {
  await Promise.race([browser.close(), new Promise((r) => setTimeout(r, 3000))])
  browser.process()?.kill()
  server.close()
  server.closeAllConnections()
  await rm(profile, { recursive: true, force: true, maxRetries: 4, retryDelay: 200 }).catch(() => {})
}
