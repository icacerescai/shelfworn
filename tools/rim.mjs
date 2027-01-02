// The disc of the Translucent look carries the same tiny line round its rim as in 0.3.2. The print of now and the one that
// version makes, from its own source, are the same in every pixel: over light, dark, middling and busy covers, for a plain
// album, one without a year, one with long names and the two discs of a double one. In a hidden browser, with no graphics card.
//
//   node tools/rim.mjs [--shots]      --shots leaves both in shots/rim/. It needs the tag: git fetch --depth 1 origin tag v0.3.2
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { posix } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { build } from 'esbuild'
import puppeteer from 'puppeteer-core'
import { CHROME, onlyHere } from './browser.mjs'

const { values } = parseArgs({ options: { shots: { type: 'boolean' } } })
const ROOT = fileURLToPath(new URL('..', import.meta.url))
const THEN = 'v0.3.2'

/** The files of that version, as git has them. @type {import('esbuild').Plugin} */
const before = {
  name: 'before',
  setup(at) {
    at.onResolve({ filter: /^before:/ }, ({ path }) => ({ path: path.slice(7), namespace: 'before' }))
    at.onResolve({ filter: /^\./, namespace: 'before' }, ({ path, importer }) => ({ path: posix.join(posix.dirname(importer), path), namespace: 'before' }))
    at.onLoad({ filter: /.*/, namespace: 'before' }, ({ path }) => ({ contents: execFileSync('git', ['show', `${THEN}:${path}`], { cwd: ROOT, encoding: 'utf8' }) }))
  }
}

const inside = `
import { discPrint as now } from './src/art.js'
import { discPrint as then } from 'before:src/art.js'
import { loadFaces } from './src/lettering.js'

const flat = (colour) => (g) => { g.fillStyle = colour; g.fillRect(0, 0, 600, 600) }
let seed = 7
const chance = () => (seed = (seed * 48271) % 2147483647) / 2147483647
const COVERS = {
  light: flat('#f4f0e6'),
  dark: flat('#0c0c12'),
  grey: flat('#7f7f7f'),
  split: (g) => { flat('#eadcb4')(g); g.fillStyle = '#2a1e50'; g.fillRect(300, 0, 300, 600) },
  busy: (g) => { for (let y = 0; y < 600; y += 24) for (let x = 0; x < 600; x += 24) { g.fillStyle = 'hsl(' + chance() * 360 + ' 80% ' + (8 + chance() * 84) + '%)'; g.fillRect(x, y, 24, 24) } }
}
const album = (more) => ({ id: 's000000000001', artist: 'The Midnight Harbour', title: 'Letters from the Salt Road', year: 1974, tracks: 9, discs: 1, hasCover: true, ...more })
const ALBUMS = {
  plain: [album({})],
  undated: [album({ id: 's000000000002', artist: 'Norberto Aguilar', title: 'Vals para nadie', year: null, tracks: 1 })],
  long: [album({ id: 's000000000003', artist: 'Ilse Varga Quartet with the Harbour Chamber Orchestra', title: 'Rain on the Skylight and Other Pieces for a Winter Evening, Recorded Live in the Old Customs House' })],
  double: [album({ id: 's000000000004', tracks: 20, discs: 2 }), { number: 1, tracks: 11 }],
  second: [album({ id: 's000000000004', tracks: 20, discs: 2 }), { number: 2, tracks: 9 }]
}
addEventListener('message', async ({ data: { real, shots } }) => {
  await loadFaces()
  const covers = Object.entries(COVERS).map(([name, draw]) => { const c = new OffscreenCanvas(600, 600); draw(c.getContext('2d')); return [name, c] })
  for (const name of real) covers.push([name.replace('.webp', ''), await createImageBitmap(await (await fetch('/covers/' + name)).blob())])
  const results = [], pictures = []
  for (const [cover, image] of covers) for (const [kind, [of, part]] of Object.entries(ALBUMS)) for (const size of [512, 1024]) {
    const both = [then(image, of, size, 1, part), now(image, of, size, part)]
    const [a, b] = both.map((c) => c.getContext('2d').getImageData(0, 0, size, size).data)
    // What the line is, against the cover with none: a print with nothing written on it would be the same as another.
    const bare = then(image, { ...of, artist: '', title: '' }, size, 1, part).getContext('2d').getImageData(0, 0, size, size).data
    let differ = 0, most = 0, line = 0
    for (let i = 0; i < a.length; i += 4) {
      const by = Math.max(Math.abs(a[i] - b[i]), Math.abs(a[i + 1] - b[i + 1]), Math.abs(a[i + 2] - b[i + 2]), Math.abs(a[i + 3] - b[i + 3]))
      if (by) differ++
      most = Math.max(most, by)
      if (a[i] !== bare[i] || a[i + 1] !== bare[i + 1] || a[i + 2] !== bare[i + 2]) line++
    }
    results.push({ what: cover + ' ' + kind + ' ' + size, differ, most, line })
    if (shots && size === 1024) pictures.push([cover + '-' + kind + '-then', await both[0].convertToBlob()], [cover + '-' + kind + '-now', await both[1].convertToBlob()])
  }
  postMessage({ results, pictures })
})`

const script = (await build({ stdin: { contents: inside, resolveDir: ROOT }, bundle: true, write: false, format: 'iife', logLevel: 'warning', plugins: [before] })).outputFiles[0].contents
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
  if (values.shots) {
    await mkdir(`${ROOT}/shots/rim`, { recursive: true })
    for (const [what, url] of /** @type {[string, string][]} */ (pictures)) await writeFile(`${ROOT}/shots/rim/${what}.png`, Buffer.from(url.split(',')[1], 'base64'))
  }
  /** @type {{ what: string, differ: number, most: number, line: number }[]} */
  const all = results
  assert.ok(all.every((r) => r.line > 200), `no line found: ${all.filter((r) => r.line <= 200).map((r) => r.what)}`)
  const off = all.filter((r) => r.differ)
  console.log(`${off.length ? 'FAIL' : 'ok '} ${all.length} translucent discs against ${THEN}: ${off.length} differ${off.length ? `, among them ${off.slice(0, 4).map((r) => `${r.what} in ${r.differ} pixels, by up to ${r.most}`).join('; ')}` : ' in any pixel'}; the line of each takes ${Math.min(...all.map((r) => r.line))} pixels or more`)
  assert.equal(off.length, 0, `the disc is not as it was in ${THEN}`)
} finally {
  await browser.close()
  server.close()
}
