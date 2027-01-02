// Whether the small print reads: the spines, over light, dark, middling and busy covers, and the plain silver discs.
// Every small square that holds letters has to tell them from what is round them by 4.5 to 1, as WCAG 2 counts it. The
// tiny line round a translucent disc is not there to be read, and is not asked: tools/rim.mjs keeps it as it was. Drawn
// by the app's own painter in a hidden browser, with no graphics card.
//
//   node tools/contrast.mjs [--shots]      --shots leaves the spines and discs in shots/contrast/
import assert from 'node:assert/strict'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { build } from 'esbuild'
import puppeteer from 'puppeteer-core'
import { CHROME, onlyHere } from './browser.mjs'

const { values } = parseArgs({ options: { shots: { type: 'boolean' } } })
const ROOT = fileURLToPath(new URL('..', import.meta.url))
const LEAST = 4.5

/** What runs beside the painter, in a worker like the app's. */
const inside = `
import { silverDisc, spineLabel } from './src/art.js'
import { loadFaces } from './src/lettering.js'

// Where the letters are: whatever is written is written again, in black, on a sheet of its own.
const sheets = new Map()
const paint = OffscreenCanvasRenderingContext2D.prototype.fillText
OffscreenCanvasRenderingContext2D.prototype.fillText = function (...what) {
  let sheet = sheets.get(this.canvas)
  if (!sheet) sheets.set(this.canvas, sheet = new OffscreenCanvas(this.canvas.width, this.canvas.height).getContext('2d', { willReadFrequently: true }))
  sheet.setTransform(this.getTransform())
  Object.assign(sheet, { font: this.font, textAlign: this.textAlign, textBaseline: this.textBaseline, fillStyle: '#000' })
  paint.apply(sheet, what)
  return paint.apply(this, what)
}

const flat = (colour) => (g) => { g.fillStyle = colour; g.fillRect(0, 0, 600, 600) }
const dot = (g, colour, x, y, r) => { g.fillStyle = colour; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill() }
let seed = 7
const chance = () => (seed = (seed * 48271) % 2147483647) / 2147483647
const COVERS = {
  light: (g) => { flat('#f4f0e6')(g); dot(g, '#ead9c6', 380, 260, 200) },
  dark: (g) => { flat('#0c0c12')(g); dot(g, '#1d2444', 200, 380, 220) },
  grey: flat('#7f7f7f'),
  red: (g) => { flat('#b8323c')(g); dot(g, '#e2604a', 300, 90, 180) },
  coral: (g) => { const up = g.createLinearGradient(0, 0, 0, 600); up.addColorStop(0, '#f2a074'); up.addColorStop(1, '#8e3d7a'); flat(up)(g); dot(g, '#2c2148', 560, 420, 260); dot(g, '#f2dfae', 260, 220, 120) },
  split: (g) => { flat('#eadcb4')(g); g.fillStyle = '#2a1e50'; g.beginPath(); g.moveTo(600, 0); g.lineTo(600, 600); g.lineTo(0, 600); g.fill(); dot(g, '#eadcb4', 420, 520, 90) },
  moss: (g) => { flat('#7b8570')(g); for (let i = 0; i < 1400; i++) dot(g, chance() < 0.5 ? '#5f6a58' : '#98a08a', chance() * 600, chance() * 600, 4 + chance() * 16) },
  busy: (g) => { for (let y = 0; y < 600; y += 24) for (let x = 0; x < 600; x += 24) { g.fillStyle = 'hsl(' + chance() * 360 + ' 80% ' + (8 + chance() * 84) + '%)'; g.fillRect(x, y, 24, 24) } }
}

const linear = (v) => (v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
const lightness = (d, i) => 0.2126 * linear(d[i]) + 0.7152 * linear(d[i + 1]) + 0.0722 * linear(d[i + 2])
const at = (list, share) => list[Math.min(list.length - 1, Math.floor(list.length * share))]

/** The worst square of one print: its letters' middle tone against the tenth of what is round them that is nearest to it. */
function worst(canvas) {
  const { width: w, height: h } = canvas
  const seen = canvas.getContext('2d').getImageData(0, 0, w, h).data
  const letters = sheets.get(canvas).getImageData(0, 0, w, h).data
  // How many pixels each one is from a letter, up to the farthest that is looked at.
  const away = new Uint8Array(w * h).fill(9)
  let edge = []
  for (let p = 0; p < w * h; p++) if (letters[p * 4 + 3] > 8) { away[p] = 0; edge.push(p) }
  for (let step = 1; step <= 4; step++) {
    const next = []
    for (const p of edge) for (const q of [p - 1, p + 1, p - w, p + w, p - w - 1, p - w + 1, p + w - 1, p + w + 1]) if (q >= 0 && q < w * h && away[q] > step) { away[q] = step; next.push(q) }
    edge = next
  }
  const SIDE = 16
  let least = { contrast: 21 }
  let squares = 0
  for (let y = 0; y < h; y += SIDE) for (let x = 0; x < w; x += SIDE) {
    const ink = [], round = []
    for (let v = Math.max(0, y - 4); v < Math.min(h, y + SIDE + 4); v++) for (let u = Math.max(0, x - 4); u < Math.min(w, x + SIDE + 4); u++) {
      const p = v * w + u
      if (seen[p * 4 + 3] < 250) continue
      if (letters[p * 4 + 3] > 242 && u >= x && u < x + SIDE && v >= y && v < y + SIDE) ink.push(lightness(seen, p * 4))
      else if (away[p] >= 2 && away[p] <= 4) round.push(lightness(seen, p * 4))
    }
    if (ink.length < 8 || round.length < 8) continue
    squares++
    const sorted = (list) => list.sort((a, b) => a - b)
    const own = at(sorted(ink), 0.5)
    sorted(round)
    const contrast = own < at(round, 0.5) ? (at(round, 0.1) + 0.05) / (own + 0.05) : (own + 0.05) / (at(round, 0.9) + 0.05)
    if (contrast < least.contrast) least = { contrast, x, y }
  }
  return { ...least, squares }
}

addEventListener('message', async ({ data: { real, shots } }) => {
  await loadFaces()
  const covers = Object.entries(COVERS).map(([name, draw]) => { const c = new OffscreenCanvas(600, 600); draw(c.getContext('2d')); return [name, c] })
  for (const name of real) covers.push([name, await createImageBitmap(await (await fetch('/covers/' + name)).blob())])
  const results = []
  const pictures = []
  const take = async (what, canvas) => {
    results.push({ what, ...worst(canvas) })
    if (shots) pictures.push([what, await canvas.convertToBlob()])
  }
  const names = [['The Midnight Harbour', 'Letters from the Salt Road'], ['Ilse Varga Quartet', 'Rain on the Skylight'], ['Paper Lanterns', 'Stay Awake a Little'], ['Norberto Aguilar', 'Waltz for Nobody']]
  for (let n = 0; n < 6; n++) {
    const [artist, title] = names[n % names.length]
    const album = { id: 's' + String(n).padStart(12, '0'), artist, title, year: 1971 + n, tracks: 9, discs: 1, hasCover: true }
    await take('silver ' + n, silverDisc(album, 1024))
    for (const [name, cover] of covers) {
      await take('spine ' + name + ' ' + n, spineLabel(cover, album, 128))
    }
  }
  postMessage({ results, pictures })
})`

const script = (await build({ stdin: { contents: inside, resolveDir: ROOT }, bundle: true, write: false, format: 'iife', logLevel: 'warning' })).outputFiles[0].contents
const server = createServer(async (req, res) => {
  const path = new URL(req.url ?? '/', 'http://here').pathname
  const file = path.startsWith('/font/') ? `public${path}` : path.startsWith('/covers/') ? `web/discs${path}` : null
  if (path === '/inside.js') return void res.writeHead(200, { 'content-type': 'text/javascript' }).end(script)
  if (file) return void res.writeHead(200).end(await readFile(`${ROOT}/${file}`))
  res.writeHead(200, { 'content-type': 'text/html' }).end('<body></body>')
})
await new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(null)))
const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: [onlyHere(), '--disable-gpu'], protocolTimeout: 600000 })
try {
  const page = await browser.newPage()
  /** @type {string[]} */
  const wrong = []
  page.on('console', (m) => wrong.push(m.text()))
  const { port } = /** @type {import('node:net').AddressInfo} */ (server.address())
  await page.goto(`http://127.0.0.1:${port}/`)
  const { results, pictures } = await page.evaluate((shots) => new Promise((resolve, reject) => {
    const worker = new Worker('/inside.js')
    worker.onerror = (e) => reject(new Error(e.message))
    worker.onmessage = async ({ data }) => {
      const pictures = await Promise.all(data.pictures.map((/** @type {[string, Blob]} */ [what, blob]) => new Promise((done) => {
        const reader = new FileReader()
        reader.onload = () => done([what, reader.result])
        reader.readAsDataURL(blob)
      })))
      resolve({ results: data.results, pictures })
    }
    worker.postMessage({ real: ['salt-road.webp', 'rain-skylight.webp', 'stay-awake.webp', 'waltz.webp'], shots })
  }), Boolean(values.shots))
  assert.deepEqual(wrong, [], 'the painter complained')
  if (values.shots) {
    await mkdir(`${ROOT}/shots/contrast`, { recursive: true })
    for (const [what, url] of /** @type {[string, string][]} */ (pictures)) await writeFile(`${ROOT}/shots/contrast/${what.replaceAll(' ', '-').replace('.webp', '')}.png`, Buffer.from(url.split(',')[1], 'base64'))
  }
  /** @type {{ what: string, contrast: number, x: number, y: number, squares: number }[]} */
  const all = results
  assert.ok(all.every((r) => r.squares > 3), `no letters found: ${all.filter((r) => r.squares <= 3).map((r) => r.what)}`)
  for (const kind of ['spine', 'silver']) {
    const of = all.filter((r) => r.what.startsWith(kind)).sort((a, b) => a.contrast - b.contrast)
    const failing = of.filter((r) => r.contrast < LEAST)
    console.log(`${failing.length ? 'FAIL' : 'ok '} ${kind}: ${of.length} prints, the worst square ${of[0].contrast.toFixed(2)} to 1${failing.length ? `; ${failing.length} under ${LEAST}, among them ${failing.slice(0, 4).map((r) => `${r.what} ${r.contrast.toFixed(2)} at ${r.x},${r.y}`).join('; ')}` : ''}`)
  }
  assert.equal(all.filter((r) => r.contrast < LEAST).length, 0, 'small print that does not read')
} finally {
  await browser.close()
  server.close()
}
