// node web/tools/shelf-books.mjs <folder of sources>: makes the whole books of the sample shelf (web/books) and the
// pictures of Little Nemo (web/comics) from what was downloaded. Their licences are in web/CREDITS.md. The folder holds:
//   quijote-pg.epub      https://www.gutenberg.org/ebooks/2000.epub3.images
//   dore/plate.jpg       the first plate of Doré for Don Quixote, from Wikimedia Commons
//   alice/               a clone of github.com/standardebooks/lewis-carroll_alices-adventures-in-wonderland_john-tenniel
//   crane-pages/<n>.jpg  https://archive.org/download/thislittlepighi00cran/page/n<n>_w1000.jpg
//   Little_Nemo_*.jpg    the four Sunday pages of 1905, from Wikimedia Commons
import assert from 'node:assert/strict'
import { Buffer } from 'node:buffer'
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'
import { openZipContainer } from '../../server/library/comics/zip-raw.mjs'
import { zipOf } from '../../tools/reader/zip.mjs'

const [from] = process.argv.slice(2)
if (!from) throw new Error('which folder of sources?')
const WEB = fileURLToPath(new URL('../', import.meta.url))
const [BOOKS, COVERS, PAGES] = [join(WEB, 'books'), join(WEB, 'comics/covers'), join(WEB, 'comics/pages')]
await mkdir(BOOKS, { recursive: true })

const escaped = (/** @type {string} */ s) => s.replace(/&(?!#?\w+;)/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;')
const xhtml = (/** @type {string} */ lang, /** @type {string} */ title, /** @type {string} */ body) => `<?xml version="1.0" encoding="utf-8"?>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" lang="${lang}" xml:lang="${lang}"><head><meta charset="utf-8"/><title>${escaped(title)}</title></head>
<body>
${body}
</body></html>
`

/**
 * @param {string} file
 * @param {{ id: string, lang: string, title: string, author: string, contents: string }} about
 * @param {{ title: string, body: string }[]} chapters
 * @param {[string, Buffer][]} pictures by their name under images/; the first is the cover
 */
async function epub(file, { id, lang, title, author, contents }, chapters, pictures) {
  const names = chapters.map((_, i) => `text/${String(i).padStart(3, '0')}.xhtml`)
  const opf = `<?xml version="1.0" encoding="utf-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id" xml:lang="${lang}">
<metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="id">shelfworn:${id}</dc:identifier><dc:title>${escaped(title)}</dc:title><dc:creator>${escaped(author)}</dc:creator><dc:language>${lang}</dc:language><meta property="dcterms:modified">2026-12-31T00:00:00Z</meta></metadata>
<manifest>
<item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>
${names.map((name, i) => `<item id="c${i}" href="${name}" media-type="application/xhtml+xml"/>`).join('\n')}
${pictures.map(([name], i) => `<item id="p${i}" href="images/${name}" media-type="image/${name.endsWith('.jpg') ? 'jpeg' : 'webp'}"${i ? '' : ' properties="cover-image"'}/>`).join('\n')}
</manifest>
<spine>${names.map((_, i) => `<itemref idref="c${i}"/>`).join('')}</spine>
</package>
`
  const nav = xhtml(lang, contents, `<nav epub:type="toc"><h1>${contents}</h1><ol>\n${chapters.map((c, i) => `<li><a href="${names[i]}">${escaped(c.title)}</a></li>`).join('\n')}\n</ol></nav>`)
  const container = '<?xml version="1.0"?>\n<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>\n'
  const files = /** @type {[string, Buffer][]} */ ([
    ['mimetype', Buffer.from('application/epub+zip')],
    ['META-INF/container.xml', Buffer.from(container)],
    ['OEBPS/content.opf', Buffer.from(opf)],
    ['OEBPS/nav.xhtml', Buffer.from(nav)],
    ...chapters.map((c, i) => /** @type {[string, Buffer]} */ ([`OEBPS/${names[i]}`, Buffer.from(xhtml(lang, c.title, c.body))])),
    ...pictures.map(([name, bytes]) => /** @type {[string, Buffer]} */ ([`OEBPS/images/${name}`, bytes]))
  ])
  await writeFile(join(BOOKS, file), zipOf(files, { pressed: true }))
  console.log(`ok  ${file}: ${chapters.length} chapters, ${pictures.length} pictures`)
}

/** Don Quijote: the prologues and the chapters of both parts, without the name of who typed it and without the papers of the printer. */
async function quijote() {
  const zip = await openZipContainer(join(from, 'quijote-pg.epub'))
  const part = (/** @type {string} */ name) => Number(name.match(/h-(\d+)\.htm/)?.[1])
  let text = ''
  for (const { name } of zip.entries.filter((e) => part(e.name) > 0).sort((a, b) => part(a.name) - part(b.name))) {
    const body = /<body[^>]*>([^]*)<\/body>/.exec((await zip.read(name))?.toString('utf8') ?? '')?.[1] ?? ''
    text += body.split(/<(?:footer|section|div)\b[^>]*pg-boilerplate/)[0]
  }
  text = text.replace(/<div style="text-align:center"\/>/g, '').replace(/<\/?(?:div|a|span)\b[^>]*>/g, '').replace(/<(h[1-4]|p|blockquote)\b[^>]*?(\sclass="verse")?[^>]*>/g, '<$1$2>')
  const chapters = text.split(/(?=<h3>)/).map((body) => ({ title: (/<h3>([^]*?)<\/h3>/.exec(body)?.[1] ?? '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim(), body: body.replace(/<h2>[^]*?<\/h2>/g, '').replace(/<hr[^>]*>/g, '').trim() }))
    .filter(({ title }) => /^(PRÓLOGO|Capítulo)/.test(title))
    .map(({ title, body }) => ({ title: title.startsWith('PRÓLOGO') ? 'Prólogo' : title, body: body.replace(/<h3>/g, '<h2>').replace(/<\/h3>/g, '</h2>') }))
  assert.equal(chapters.length, 2 + 52 + 74, 'two prologues and the chapters of both parts')
  assert.ok(chapters.every((c) => !/gutenberg/i.test(c.body)), 'nobody else is named in the text')
  // The sheet has its caption in English under the engraving, and that is cut off.
  const sheet = await sharp(join(from, 'dore/plate.jpg')).metadata()
  const plate = await sharp(join(from, 'dore/plate.jpg')).extract({ left: 0, top: 0, width: sheet.width, height: Math.round(sheet.height * 0.935) }).greyscale().resize({ width: 760 }).jpeg({ quality: 62, mozjpeg: true }).toBuffer()
  const front = { title: 'Don Quijote de la Mancha', body: '<h1>Don Quijote de la Mancha</h1>\n<p>Miguel de Cervantes Saavedra</p>\n<p><img src="../images/dore.jpg" alt="Don Quijote lee en su sillón, rodeado de caballeros, gigantes y monstruos"/></p>\n<p>Grabado de Gustave Doré, 1863</p>' }
  await epub('don-quijote.epub', { id: 'don-quijote', lang: 'es', title: 'Don Quijote de la Mancha', author: 'Miguel de Cervantes', contents: 'Índice' }, [front, ...chapters], [['dore.jpg', plate]])
}

/** Alice: the text and Tenniel's drawings as Standard Ebooks set them, without their own pages and with each drawing as a small picture on white paper. */
async function alice() {
  const at = join(from, 'alice/src/epub')
  const read = async (/** @type {string} */ name) => /<body[^>]*>([^]*)<\/body>/.exec(await readFile(join(at, 'text', `${name}.xhtml`), 'utf8'))?.[1].trim() ?? ''
  const drawings = (await readdir(join(at, 'images'))).filter((f) => /^illustration-\d+\.svg$/.test(f)).sort((a, b) => Number(a.match(/\d+/)?.[0]) - Number(b.match(/\d+/)?.[0]))
  const pictures = await Promise.all(drawings.map(async (file) => /** @type {[string, Buffer]} */ ([file.replace('.svg', '.webp'), await sharp(join(at, 'images', file)).resize({ width: 640, height: 800, fit: 'inside' }).flatten({ background: '#ffffff' }).greyscale().webp({ quality: 55, effort: 6 }).toBuffer()])))
  const used = (/** @type {string} */ body) => body.replace(/(\.\.\/images\/illustration-\d+)\.svg/g, '$1.webp')
  const chapters = []
  for (let n = 1; n <= 12; n++) {
    const body = used(await read(`chapter-${n}`))
    const title = [...body.matchAll(/<(h2|p)\b[^>]*(?:z3998:roman|title)[^>]*>([^]*?)<\/\1>/g)].map((m) => m[2].replace(/<[^>]*>/g, '').trim()).join('. ')
    assert.ok(title, `the name of chapter ${n}`)
    chapters.push({ title, body })
  }
  const front = { title: 'Alice’s Adventures in Wonderland', body: `<h1>Alice’s Adventures in Wonderland</h1>\n<p>Lewis Carroll, with the drawings of John Tenniel</p>\n${used(await read('frontispiece'))}` }
  const poem = { title: 'All in the golden afternoon', body: used(await read('epigraph')) }
  const first = /illustration-\d+\.webp/.exec(front.body)?.[0]
  assert.ok(first, 'the frontispiece')
  pictures.sort(([a], [b]) => Number(b === first) - Number(a === first))
  // A cover made here: the frontispiece on a card of its own, under the name of the book.
  const card = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="600" height="900"><rect width="600" height="900" fill="#1f4e5a"/><rect x="24" y="24" width="552" height="852" fill="none" stroke="#e8dcc0" stroke-width="3"/><g fill="#f4ecd8" font-family="Georgia" text-anchor="middle"><text x="300" y="118" font-size="54">Alice’s Adventures</text><text x="300" y="178" font-size="54">in Wonderland</text><text x="300" y="842" font-size="32">Lewis Carroll</text></g></svg>')
  const drawn = await sharp(join(at, 'images', first.replace('.webp', '.svg'))).resize({ width: 440, height: 560, fit: 'inside' }).flatten({ background: '#ffffff' }).extend({ top: 14, bottom: 14, left: 14, right: 14, background: '#ffffff' }).png().toBuffer({ resolveWithObject: true })
  await sharp(card).composite([{ input: drawn.data, left: Math.round((600 - drawn.info.width) / 2), top: 220 + Math.round((588 - drawn.info.height) / 2) }]).webp({ quality: 82, effort: 6 }).toFile(join(COVERS, 'book-alice.webp'))
  await epub('alice.epub',{ id: 'alice', lang: 'en', title: 'Alice’s Adventures in Wonderland', author: 'Lewis Carroll', contents: 'Contents' }, [front, poem, ...chapters], pictures)
}

/** A PDF with one picture to the page. @param {{ bytes: Buffer, width: number, height: number }[]} pictures */
function pdfOf(pictures) {
  const parts = /** @type {Buffer[]} */ ([Buffer.from('%PDF-1.4\n%\xff\xff\xff\xff\n', 'latin1')])
  let at = parts[0].length
  const offsets = /** @type {number[]} */ ([])
  const add = (/** @type {number} */ id, /** @type {string} */ says, /** @type {Buffer | null} */ stream = null) => {
    offsets[id] = at
    const all = [Buffer.from(`${id} 0 obj\n${says}\n${stream ? 'stream\n' : ''}`, 'latin1'), ...(stream ? [stream, Buffer.from('\nendstream\n')] : []), Buffer.from('endobj\n')]
    for (const one of all) at += one.length
    parts.push(...all)
  }
  const page = (/** @type {number} */ n) => 3 + n * 3
  add(1, '<< /Type /Catalog /Pages 2 0 R >>')
  add(2, `<< /Type /Pages /Count ${pictures.length} /Kids [${pictures.map((_, n) => `${page(n)} 0 R`).join(' ')}] >>`)
  pictures.forEach(({ bytes, width, height }, n) => {
    const [id, w, h] = [page(n), width * 0.75, height * 0.75]
    const draws = `q ${w} 0 0 ${h} 0 0 cm /P Do Q`
    add(id, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${w} ${h}] /Contents ${id + 1} 0 R /Resources << /XObject << /P ${id + 2} 0 R >> >> >>`)
    add(id + 1, `<< /Length ${draws.length} >>`, Buffer.from(draws))
    add(id + 2, `<< /Type /XObject /Subtype /Image /Width ${width} /Height ${height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${bytes.length} >>`, bytes)
  })
  const table = at
  parts.push(Buffer.from(`xref\n0 ${offsets.length}\n0000000000 65535 f \n${offsets.slice(1).map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${table}\n%%EOF\n`))
  return Buffer.concat(parts)
}

/** This Little Pig, by Walter Crane: the cover, the eight plates and the back, of the 28 pictures of the scan. */
async function littlePig() {
  const scan = (/** @type {number} */ n) => sharp(join(from, `crane-pages/${n}.jpg`))
  const pictures = await Promise.all([5, 9, 10, 13, 15, 16, 18, 21, 22, 7].map(async (n) => {
    const { data, info } = await scan(n).resize({ width: 900 }).toColourspace('srgb').jpeg({ quality: 74 }).toBuffer({ resolveWithObject: true })
    return { bytes: data, width: info.width, height: info.height }
  }))
  await writeFile(join(BOOKS, 'this-little-pig.pdf'), pdfOf(pictures))
  await scan(5).resize({ width: 600 }).webp({ quality: 80, effort: 6 }).toFile(join(COVERS, 'book-little-pig.webp'))
  console.log(`ok  this-little-pig.pdf: ${pictures.length} pages`)
}

/** Little Nemo in Slumberland, by Winsor McCay: four Sunday pages of 1905, the first of them on the cover. */
async function littleNemo() {
  const days = ['1905-10-15', '1905-10-29', '1905-11-05', '1905-12-10']
  for (const [i, day] of days.entries()) await sharp(join(from, `Little_Nemo_${day}.jpg`)).resize({ width: 1200 }).webp({ quality: 65, effort: 6 }).toFile(join(PAGES, `comic-little-nemo-${i + 1}.webp`))
  await sharp(join(from, `Little_Nemo_${days[0]}.jpg`)).resize({ width: 600 }).webp({ quality: 80, effort: 6 }).toFile(join(COVERS, 'comic-little-nemo.webp'))
  console.log(`ok  Little Nemo: ${days.length} pages`)
}

await quijote()
await alice()
await littlePig()
await littleNemo()
