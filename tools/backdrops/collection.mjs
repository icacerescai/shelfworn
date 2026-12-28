// A made-up collection for the pictures of what is behind the shelf: discs with the covers drawn for the site, and comics and books
// with covers drawn here. No published work, nobody's brand.
import { cp, mkdir, mkdtemp, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { extname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import puppeteer from 'puppeteer-core'
import sharp from 'sharp'
import { CHROME, onlyHere } from '../browser.mjs'
import { flacFile } from '../made.mjs'
import { zipOf } from '../reader/zip.mjs'

const ROOT = fileURLToPath(new URL('../../', import.meta.url))
const DRAWN = join(ROOT, 'web/discs/covers')

/** @type {[string, string][]} */
const NAMES = [
  ['The Slow Ferries', 'Yellow Hours'], ['Marta Quill', 'Coast Road'], ['Linen Radio', 'Grey Weather'], ['Oru & Lamps', 'Magenta Room'], ['Night Buses', 'Last Line Home'], ['Paper Sundial', 'Noon'], ['Low Tide Club', 'Skylight'],
  ['Summer Tapes', 'Side A'], ['Roller Avenue', 'Big Arch'], ['Salt & Compass', 'White Desert'], ['Fern Machine', 'Greenhouse'], ['One Window', 'Still Awake'], ['Pie Chart Trio', 'Seven Tenths'], ['Pink Shelf', 'Take One Out'],
  ['Old Doorways', 'Tales'], ['Kind Strangers', 'Thanks'], ['Blue Parabola', 'Waltz for Wires']
]
export const namesOf = (/** @type {number} */ i) => {
  const [artist, title] = NAMES[i % NAMES.length]
  return [artist, i < NAMES.length ? title : `${title}, vol. ${Math.floor(i / NAMES.length) + 1}`]
}

/** @type {[string, string, string, string, string][]} title, author, cloth, ink, what is on it */
const BOOKS = [
  ['The Lamplighter', 'Inés Arrieta', '#1f3b3a', '#e8cf9a', 'lamp'], ['A House of Paper', 'Tomas Weil', '#8c3426', '#f3e3c4', 'house'], ['North by Rain', 'Greta Holm', '#24344f', '#d9e1e8', 'rain'], ['The Orchard Book', 'Lucía Ferrer', '#5d6b34', '#f2e6c0', 'fruit'],
  ['Small Tides', 'Anwar Said', '#d8c39a', '#29394a', 'waves'], ['Moth Season', 'Clara Voss', '#3a2440', '#e7b8c4', 'moon'], ['Letters to a Bridge', 'Joan Pla i Roca', '#b8743a', '#22160f', 'arch'], ['The Winter Index', 'P. Okonkwo', '#c9d1cf', '#3a2a2a', 'lines'],
  ['Salt and Thread', 'Mina Aoki', '#6f2436', '#f1d9b5', 'fruit'], ['The Glass Hour', 'Olof Berg', '#2c5560', '#f0e2c2', 'moon']
]
function bookCover(/** @type {typeof BOOKS[number]} */ [title, author, cloth, ink, what]) {
  const words = title.split(' ')
  const lines = words.reduce((/** @type {string[]} */ all, w) => (all.length && `${all[all.length - 1]} ${w}`.length < 12 ? [...all.slice(0, -1), `${all[all.length - 1]} ${w}`] : [...all, w]), [])
  /** @type {Record<string, string>} */
  const drawn = {
    lamp: '<path d="M300 560l-90 150h180z"/><path d="M294 710h12v170h-12z"/><path d="M230 880h140v14H230z"/>',
    house: '<path d="M160 740l140-130 140 130v150H160z" fill="none" stroke-width="12"/><path d="M265 890V790h70v100"/>',
    rain: Array.from({ length: 26 }, (_, i) => `<path d="M${120 + ((i * 97) % 380)} ${560 + ((i * 61) % 290)}l-14 52" stroke-width="7"/>`).join(''),
    fruit: '<circle cx="250" cy="760" r="74"/><circle cx="372" cy="730" r="56"/><path d="M250 690q20-90 110-110" fill="none" stroke-width="9"/>',
    waves: Array.from({ length: 6 }, (_, i) => `<path d="M110 ${600 + i * 52}q48-44 95 0t95 0 95 0 95 0" fill="none" stroke-width="10"/>`).join(''),
    moon: '<path d="M370 610a130 130 0 1 0 40 210a150 150 0 0 1-40-210z"/>',
    arch: '<path d="M110 860V760q190-220 380 0v100h-60q-130-150-260 0z"/>',
    lines: Array.from({ length: 9 }, (_, i) => `<path d="M130 ${590 + i * 34}h${150 + ((i * 83) % 190)}" stroke-width="9"/>`).join('')
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="920"><rect width="600" height="920" fill="${cloth}"/><rect x="36" y="36" width="528" height="848" fill="none" stroke="${ink}" stroke-width="4" opacity=".7"/>
  <g fill="${ink}" font-family="Georgia, serif" text-anchor="middle">${lines.map((l, i) => `<text x="300" y="${170 + i * 76}" font-size="66">${l}</text>`).join('')}<text x="300" y="${190 + lines.length * 76}" font-size="30" font-style="italic">${author}</text></g>
  <g fill="${ink}" stroke="${ink}" stroke-linecap="round" transform="translate(0 -40)" opacity=".92">${drawn[what]}</g></svg>`
}

/** The covers of tools/volume/artwork.js, drawn by the processor in a hidden browser. @returns {Promise<{ series: string, number: number, title: string, rtl: boolean, png: Buffer }[]>} */
async function comicCovers() {
  /** @type {Record<string, string>} */
  const kinds = { '.js': 'text/javascript', '.woff2': 'font/woff2' }
  const server = createServer(async (req, res) => {
    const path = decodeURIComponent((req.url ?? '/').split('?')[0])
    if (path === '/') return void res.writeHead(200, { 'content-type': 'text/html' }).end(`<!doctype html><style>${[['Schibsted Grotesk', 'schibsted-grotesk', '400 900'], ['Atkinson Hyperlegible', 'atkinson-hyperlegible-400', '400'], ['Atkinson Hyperlegible', 'atkinson-hyperlegible-700', '700'], ['Syne', 'syne-700', '700'], ['Space Mono', 'space-mono-700', '700']].map(([name, file, weight]) => `@font-face { font-family: "${name}"; src: url("/public/font/${file}.woff2"); font-weight: ${weight}; }`).join('')}</style>
<script type="importmap">{ "imports": { "three": "/node_modules/three/build/three.module.js", "three/addons/": "/node_modules/three/examples/jsm/" } }</script>
<script type="module">import { SAMPLE_VOLUMES, drawFrontCover } from '/tools/volume/artwork.js'
await Promise.allSettled([...document.fonts].map((f) => f.load()))
window.made = SAMPLE_VOLUMES.map((v) => ({ series: v.series, number: v.number, title: v.title, rtl: v.rtl, png: drawFrontCover(v, 720).toDataURL('image/png').split(',')[1] }))</script>`)
    const file = resolve(ROOT, `.${path}`)
    if (!file.startsWith(resolve(ROOT))) return void res.writeHead(403).end()
    await readFile(file).then((data) => res.writeHead(200, { 'content-type': kinds[extname(file)] ?? 'application/octet-stream' }).end(data), () => res.writeHead(404).end())
  })
  await new Promise((r) => server.listen(0, '127.0.0.1', () => r(null)))
  const profile = await mkdtemp(join(tmpdir(), 'shelfworn-covers-'))
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, userDataDir: profile, args: ['--disable-gpu', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', onlyHere()] })
  try {
    const page = await browser.newPage()
    page.on('pageerror', (e) => console.error(String(e)))
    await page.goto(`http://127.0.0.1:${/** @type {import('node:net').AddressInfo} */ (server.address()).port}/`)
    await page.waitForFunction(() => /** @type {any} */ (window).made, { timeout: 30000 })
    const made = await page.evaluate(() => /** @type {any} */ (window).made)
    return made.map((/** @type {any} */ v) => ({ ...v, png: Buffer.from(v.png, 'base64') }))
  } finally {
    await Promise.race([browser.close(), new Promise((r) => setTimeout(r, 3000))])
    browser.process()?.kill()
    server.close()
    await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(() => {})
  }
}

/** @param {string} to @returns {Promise<{ music: string, comics: string }>} the folders, made once */
export async function makeCollection(to) {
  const [music, comics] = [join(to, 'Music'), join(to, 'Comics')]
  if (await stat(join(to, 'made.txt')).catch(() => null)) return { music, comics: await otherBooks(comics) }
  const paper = await sharp({ create: { width: 720, height: 1080, channels: 3, background: '#efe8da' } }).webp().toBuffer()
  const covers = await readdir(DRAWN)
  await Promise.all(Array.from({ length: 34 }, async (_, i) => {
    const [artist, title] = namesOf(i)
    const dir = join(music, artist, title)
    await mkdir(dir, { recursive: true })
    await cp(join(DRAWN, covers[i % covers.length]), join(dir, 'cover.webp'))
    for (let n = 1; n <= 4; n++) await writeFile(join(dir, `0${n}.flac`), flacFile({ artist, album: title, title: `Song ${n}`, number: n, year: 1976 + i }, { seconds: 180 }))
  }))
  const pack = async (/** @type {string} */ folder, /** @type {string} */ name, /** @type {Buffer} */ cover, /** @type {string} */ says, pages = 24) => {
    await mkdir(join(comics, folder), { recursive: true })
    await writeFile(join(comics, folder, `${name}.cbz`), zipOf([['001.webp', cover], ...Array.from({ length: pages }, (_, i) => /** @type {[string, Buffer]} */ ([`${String(i + 2).padStart(3, '0')}.webp`, paper])), ['ComicInfo.xml', Buffer.from(`<?xml version="1.0"?><ComicInfo>${says}</ComicInfo>`)]]))
  }
  for (const [i, v] of (await comicCovers()).entries()) {
    const cover = await sharp(v.png).webp({ quality: 90 }).toBuffer()
    await pack('Comics', `${v.series} ${String(v.number).padStart(2, '0')}`, cover, `<Series>${v.series}</Series><Number>${v.number}</Number><Title>${v.title.replace('&', '&amp;')}</Title><Manga>${v.rtl ? 'YesAndRightToLeft' : 'No'}</Manga>`, v.rtl ? 150 : 30 + i * 4)
  }
  for (const book of BOOKS) await pack('Books', book[0], await sharp(Buffer.from(bookCover(book))).webp({ quality: 90 }).toBuffer(), `<Series>${book[0]}</Series><Title>${book[0]}</Title><Writer>${book[1]}</Writer>`, 220)
  await writeFile(join(to, 'made.txt'), 'made up by tools/backdrops/collection.mjs')
  return { music, comics: await otherBooks(comics) }
}

/** Books as most people have them, which do not give their cover as a file of pages does: one of text with its cover, one of text with none, and a PDF. @param {string} comics @returns {Promise<string>} */
async function otherBooks(comics) {
  const there = (/** @type {string} */ name) => stat(join(comics, 'Books', name)).then(() => true, () => false)
  await mkdir(join(comics, 'Books'), { recursive: true })
  const words = 'The lamps along the quay were lit one after another, and nobody in the town could say who had started the custom. On the third evening the ferry came in late, with its deck full of oranges and a piano that belonged to no one.'
  const chapter = `<html xmlns="http://www.w3.org/1999/xhtml"><head><title>One</title></head><body><h1>One</h1>${`<p>${words}</p>`.repeat(14)}</body></html>`
  const text = async (/** @type {string} */ author, /** @type {string} */ title, /** @type {Buffer | null} */ cover) => {
    if (await there(`${author} - ${title}.epub`)) return
    await writeFile(join(comics, 'Books', `${author} - ${title}.epub`), zipOf(/** @type {[string, Buffer][]} */ ([
      ['mimetype', 'application/epub+zip'],
      ['META-INF/container.xml', '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>'],
      ['content.opf', `<?xml version="1.0" encoding="utf-8"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>${title}</dc:title><dc:creator>${author}</dc:creator></metadata><manifest>${cover ? '<item id="c" href="c.jpg" media-type="image/jpeg" properties="cover-image"/>' : ''}<item id="a" href="a.xhtml" media-type="application/xhtml+xml"/><item id="b" href="b.xhtml" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="a"/><itemref idref="b"/></spine></package>`],
      ...(cover ? [['c.jpg', cover]] : []), ['a.xhtml', chapter], ['b.xhtml', chapter]
    ]).map(([name, what]) => [name, Buffer.from(what)])))
  }
  const drawn = async (/** @type {typeof BOOKS[number]} */ book) => /** @type {Buffer<ArrayBuffer>} */ (await sharp(Buffer.from(bookCover(book))).jpeg({ quality: 90 }).toBuffer())
  await text('Sol Ibarra', 'Violet Hours', await drawn(['Violet Hours', 'Sol Ibarra', '#5a2f8c', '#f0dff5', 'moon']))
  await text('Nadia Brandt', 'Plain Cloth', null)
  if (!await there('The Green Atlas.pdf')) {
    const cover = await drawn(['The Green Atlas', 'Ute Karlsen', '#1f7a4a', '#f3ecc8', 'waves'])
    /** @type {Buffer[]} */
    const parts = [Buffer.from('%PDF-1.4\n')]
    /** @type {number[]} */
    const at = []
    const size = () => parts.reduce((n, p) => n + p.length, 0)
    const object = (/** @type {string} */ head, /** @type {Buffer} */ body = Buffer.alloc(0)) => {
      at.push(size())
      parts.push(Buffer.from(`${at.length} 0 obj\n${head}`), ...(body.length ? [Buffer.from('\nstream\n'), body, Buffer.from('\nendstream')] : []), Buffer.from('\nendobj\n'))
    }
    const PAGES = 60
    const paints = Buffer.from('q 600 0 0 920 0 0 cm /Im0 Do Q')
    object('<< /Type /Catalog /Pages 2 0 R >>')
    object(`<< /Type /Pages /Count ${PAGES} /Kids [${Array.from({ length: PAGES }, (_, i) => `${i + 5} 0 R`).join(' ')}] >>`)
    object(`<< /Type /XObject /Subtype /Image /Width 600 /Height 920 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${cover.length} >>`, cover)
    object(`<< /Length ${paints.length} >>`, paints)
    for (let i = 0; i < PAGES; i++) object(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 600 920] /Resources << /XObject << /Im0 3 0 R >> >>${i ? '' : ' /Contents 4 0 R'} >>`)
    const start = size()
    parts.push(Buffer.from(`xref\n0 ${at.length + 1}\n0000000000 65535 f \n${at.map((n) => `${String(n).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${at.length + 1} /Root 1 0 R >>\nstartxref\n${start}\n%%EOF\n`))
    await writeFile(join(comics, 'Books', 'The Green Atlas.pdf'), Buffer.concat(parts))
  }
  return comics
}
