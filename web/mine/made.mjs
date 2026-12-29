// node web/mine/made.mjs <files> [folder]: a collection that is nobody's, with so many files: songs with their tags and covers,
// comics, books and PDF, drawn and sounded here.
import { mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { execFile } from 'node:child_process'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import sharp from 'sharp'
import { id3Tag } from '../../tools/made.mjs'
import { zipOf } from '../../tools/reader/zip.mjs'

const ROOT = fileURLToPath(new URL('../..', import.meta.url))
const HUES = ['#e0568f', '#3f7fbf', '#d99a2b', '#3d9a6d', '#8a5bd0', '#c8553d', '#2aa5a0', '#6b7a8f']
const NOUNS = ['Harbour', 'Lantern', 'Paper', 'Tin', 'Orchard', 'Signal', 'Velvet', 'Gravel', 'Winter', 'Copper', 'Meadow', 'Static']
const name = (/** @type {number} */ i) => `${NOUNS[i % 12]} ${NOUNS[(i * 5 + Math.floor(i / 12) + 3) % 12]}`
/** One piece of grain for all: what makes a drawing weigh as a photograph. */
const GRAIN = await sharp(Buffer.from(Array.from({ length: 256 * 256 }, (_, i) => [0, 0, 0, ((i * 7919) ^ (i >> 3) * 104729) % 50]).flat().map((v) => v & 255)), { raw: { width: 256, height: 256, channels: 4 } }).png().toBuffer()
/** @param {number} i @param {string} title @param {string} by @param {number} w @param {number} h */
const drawn = (i, title, by, w, h) => sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect width="100%" height="100%" fill="${HUES[i % 8]}"/><circle cx="${w * (0.25 + (i % 5) * 0.12)}" cy="${h * (0.4 + (i % 3) * 0.12)}" r="${w * (0.2 + (i % 4) * 0.05)}" fill="${HUES[(i * 3 + 2) % 8]}"/><rect y="${h * 0.7}" width="100%" height="${h * 0.04}" fill="#f5ebdd"/><text x="${w * 0.07}" y="${h * 0.14}" font-family="Arial" font-weight="700" font-size="${w * 0.09}" fill="#fff">${title}</text><text x="${w * 0.07}" y="${h * 0.93}" font-family="Arial" font-size="${w * 0.055}" fill="#fff">${by}</text></svg>`)).composite([{ input: GRAIN, tile: true }]).jpeg({ quality: 88 }).toBuffer()

/** @param {string} title @param {string} by @param {number} pages */
function pdf(title, by, pages) {
  const objects = ['<< /Type /Catalog /Pages 2 0 R >>', `<< /Type /Pages /Kids [${Array.from({ length: pages }, (_, i) => `${5 + i * 2} 0 R`).join(' ')}] /Count ${pages} >>`, `<< /Title (${title}) /Author (${by}) >>`, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>']
  for (let i = 0; i < pages; i++) {
    const draw = `0.${2 + (i % 6)} 0.35 0.55 rg 0 0 595 842 re f 1 1 1 rg BT /F1 40 Tf 50 700 Td (${i ? `Page ${i + 1}` : title}) Tj ET`
    objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents ${6 + i * 2} 0 R >>`, `<< /Length ${draw.length} >>\nstream\n${draw}\nendstream`)
  }
  let text = '%PDF-1.4\n'
  const at = objects.map((o, i) => { const was = text.length; text += `${i + 1} 0 obj\n${o}\nendobj\n`; return was })
  const table = text.length
  return Buffer.from(`${text}xref\n0 ${at.length + 1}\n0000000000 65535 f \n${at.map((n) => `${String(n).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${at.length + 1} /Root 1 0 R /Info 3 0 R >>\nstartxref\n${table}\n%%EOF\n`, 'latin1')
}
/** @param {string} title @param {string} by @param {Buffer} cover */
function epub(title, by, cover) {
  const chapters = [1, 2, 3, 4]
  const text = (/** @type {string} */ s) => Buffer.from(s)
  return zipOf([['mimetype', text('application/epub+zip')],
    ['META-INF/container.xml', text('<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="O/c.opf" media-type="application/oebps-package+xml"/></rootfiles></container>')],
    ['O/c.opf', text(`<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>${title}</dc:title><dc:creator>${by}</dc:creator></metadata><manifest><item id="i" href="cover.jpg" media-type="image/jpeg" properties="cover-image"/>${chapters.map((n) => `<item id="c${n}" href="c${n}.xhtml" media-type="application/xhtml+xml"/>`).join('')}</manifest><spine>${chapters.map((n) => `<itemref idref="c${n}"/>`).join('')}</spine></package>`)],
    ['O/cover.jpg', cover],
    ...chapters.map((n) => /** @type {[string, Buffer]} */ ([`O/c${n}.xhtml`, text(`<html xmlns="http://www.w3.org/1999/xhtml"><body><h1>Chapter ${n}</h1>${'<p>Nobody wrote this before today. It fills the page so that there is something to turn, and says the same on every line of it, which is all a made-up book has to do.</p>'.repeat(30)}</body></html>`)]))])
}
/** @param {[string, Buffer][]} files */
function tar(files) {
  return Buffer.concat([...files.flatMap(([file, body]) => {
    const head = Buffer.alloc(512)
    head.write(file, 0); head.write('0000644\0', 100); head.write(`${body.length.toString(8).padStart(11, '0')}\0`, 124); head.write('0', 156); head.write('ustar\x0000', 257); head.fill(32, 148, 156)
    head.write(`${head.reduce((a, b) => a + b, 0).toString(8).padStart(6, '0')}\0 `, 148)
    return [head, body, Buffer.alloc((512 - (body.length % 512)) % 512)]
  }), Buffer.alloc(1024)])
}

/** @param {number} n files in all @param {string} [to] */
export async function made(n, to = join(ROOT, `dist/mine-made/${n}`)) {
  if (await stat(join(to, '../', `${n}.done`)).catch(() => null)) return to
  await rm(to, { recursive: true, force: true })
  await mkdir(to, { recursive: true })
  const sound = join(to, '../tune.mp3')
  if (!(await stat(sound).catch(() => null))) await promisify(execFile)('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', "aevalsrc='0.12*sin(2*PI*(220+55*floor(mod(t,4)))*t)*(1-mod(t,1)*0.8)|0.12*sin(2*PI*(330+55*floor(mod(t,8)))*t)*(1-mod(t,0.5))':d=60:s=44100", '-b:a', '128k', '-id3v2_version', '0', '-write_xing', '0', sound])
  const tune = await readFile(sound)
  const volumes = Math.max(6, Math.round(n * 0.2))
  const songs = n - volumes
  const jobs = []
  for (let at = 0, album = 0; at < songs; album++) {
    const count = Math.min(10, songs - at)
    at += count
    jobs.push(async () => {
      const [title, artist] = [name(album), `The ${name(Math.floor(album / 2) + 40)}s`]
      const picture = await drawn(album, title, artist, 1000, 1000)
      const folder = join(to, 'Music', artist, title)
      await mkdir(folder, { recursive: true })
      for (let i = 1; i <= count; i++) await writeFile(join(folder, `${String(i).padStart(2, '0')} ${NOUNS[i]}.mp3`), Buffer.concat([id3Tag({ title: `${NOUNS[i]} ${i}`, artist, albumArtist: artist, album: title, number: i, year: 1970 + (album % 50), picture }), tune]))
    })
  }
  const pages = await Promise.all(Array.from({ length: 12 }, (_, i) => drawn(i + 3, `Page ${i + 2}`, 'made up', 1000, 1500)))
  const packed = await Promise.all(['rar5-comp.cbr', 'cb7-lzma.cb7'].map((f) => readFile(join(ROOT, 'test/fixtures/archives', f))))
  for (let i = 0; i < volumes; i++) jobs.push(async () => {
    const [series, by] = [name(i + 70), `A. ${NOUNS[(i * 7) % 12]}`]
    const cover = await drawn(i + 100, series, by, 1000, 1500)
    const all = /** @type {[string, Buffer][]} */ ([['001.jpg', cover], ...pages.map((p, k) => /** @type {[string, Buffer]} */ ([`${String(k + 2).padStart(3, '0')}.jpg`, p]))])
    const [folder, file, bytes] = i === 3 ? ['Comics', `${series}.cbt`, tar(all)] : i === 4 ? ['Comics', `${series}.cbr`, packed[0]] : i === 5 ? ['Comics', `${series}.cb7`, packed[1]]
      : i % 4 === 1 ? ['Books', `${series} (${i}).epub`, epub(series, by, cover)] : i % 4 === 2 ? ['Books', `${series} (${i}).pdf`, pdf(series, by, 8)] : ['Comics', `${series} ${String((i % 9) + 1).padStart(2, '0')} (${i}).cbz`, zipOf(all)]
    await mkdir(join(to, folder), { recursive: true })
    await writeFile(join(to, folder, file), bytes)
  })
  await Promise.all(Array.from({ length: 4 }, async () => { for (let job; (job = jobs.shift());) await job() }))
  await writeFile(join(to, '../', `${n}.done`), '')
  return to
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) console.log(await made(Number(process.argv[2]) || 50))
