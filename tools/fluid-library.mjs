// Made-up collections as large as a person's, for tools/fluid.mjs: nobody's music, comics or books. They stay in stages/fluid.
//   home: 70 discs with covers of up to 3 MB, 190 comics of which six are over 300 MB, 20 books.   many: 500 discs.
//
//   node tools/fluid-library.mjs [home|many]
import './own-folder.mjs'
import { Buffer } from 'node:buffer'
import { execFileSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { mkdir, mkdtemp, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'
import { makeHeavy } from './comics/heavy.mjs'
import { soundingFlac } from './made.mjs'
import { BOOKS, pageOf } from './reader/draw.mjs'
import { zipOf } from './reader/zip.mjs'

const STAGES = fileURLToPath(new URL('../stages/fluid/', import.meta.url))
const two = (/** @type {number} */ n) => String(n).padStart(2, '0')

/** A cover with a grain, as a scan has: it is what makes one heavy. @param {number} i @param {number} side @param {number} quality */
async function coverOf(i, side, quality) {
  const hue = (i * 47) % 360
  const drawn = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${side}" height="${side}" viewBox="0 0 100 100"><rect width="100" height="100" fill="hsl(${hue} 45% 38%)"/><circle cx="${20 + (i * 13) % 60}" cy="${25 + (i * 7) % 50}" r="${14 + i % 17}" fill="hsl(${(hue + 150) % 360} 70% 62%)"/><path d="M0 ${60 + i % 20}L100 ${50 + i % 30}V100H0z" fill="hsl(${(hue + 40) % 360} 40% 22%)"/><text x="8" y="92" font-size="11" font-family="sans-serif" fill="#fff">Record ${i + 1}</text></svg>`)
  const { data, info } = await sharp(drawn).flatten().toColourspace('srgb').raw().toBuffer({ resolveWithObject: true })
  const grain = randomBytes(side * side)
  for (let p = 0; p < grain.length; p++) for (let c = 0, by = (grain[p] & 31) - 16; c < info.channels; c++) data[p * info.channels + c] = Math.max(0, Math.min(255, data[p * info.channels + c] + by))
  return sharp(data, { raw: info }).jpeg({ quality }).toBuffer()
}

/** @param {string} to @param {number} discs @param {(i: number) => [number, number]} cover its side and its quality @param {number} [long] how many discs have songs as long and as heavy as real ones */
async function makeMusic(to, discs, cover, long = 0) {
  const tone = await readFile(new URL('../test/tone.flac', import.meta.url))
  let song = tone
  if (long) {
    const path = join(to, 'song.flac')
    execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'anoisesrc=d=240:c=pink:a=0.05:r=44100', '-f', 'lavfi', '-i', 'sine=f=220:d=240:r=44100', '-filter_complex', '[0][1]amix=2,aformat=channel_layouts=stereo', '-sample_fmt', 's16', '-map_metadata', '-1', path])
    song = await readFile(path)
    await rm(path)
  }
  let heaviest = 0
  for (let i = 0; i < discs; i++) {
    const artist = `${'ABCDEFGHIJKLMNOPQRSTUVWXYZ'[Math.floor(i / 3) % 26]}omebody ${Math.floor(i / 3) + 1}`
    const dir = join(to, artist, `${1960 + (i % 60)} - Record ${i + 1}`)
    await mkdir(dir, { recursive: true })
    const picture = await coverOf(i, ...cover(i))
    heaviest = Math.max(heaviest, picture.length)
    await writeFile(join(dir, 'cover.jpg'), picture)
    for (let n = 1; n <= (i < long ? 3 : 10); n++) await writeFile(join(dir, `${two(n)} Song.flac`), soundingFlac(i < long ? song : tone, { title: `Song ${n}`, artist, album: `Record ${i + 1}`, number: n, year: 1960 + (i % 60) }))
  }
  console.log(`${discs} discs, the heaviest cover ${(heaviest / 1e6).toFixed(1)} MB`)
}

/** @param {string} to */
async function makeComics(to) {
  await mkdir(to, { recursive: true })
  const heavy = await makeHeavy(to, { volumes: 6, files: 2 })
  console.log(`6 comics of ${(heavy.size / 1e6).toFixed(0)} MB`)
  const pages = await Promise.all(BOOKS.map((book) => Promise.all(Array.from({ length: 24 }, async (_, n) => sharp(Buffer.from(pageOf(book, n + 1).svg)).jpeg({ quality: 88 }).toBuffer()))))
  for (let i = 0; i < 184; i++) {
    const [series, number, which] = [Math.floor(i / 8), (i % 8) + 1, i % 16 < 8 ? 0 : 1]
    const book = BOOKS[which]
    const dir = join(to, which ? 'Comics' : 'Manga', `Series ${two(series + 1)}`)
    await mkdir(dir, { recursive: true })
    const cover = await sharp(Buffer.from(pageOf({ ...book, series: `Series ${series + 1}`, title: 'Made up', number }, 0).svg)).modulate({ hue: (i * 67) % 360 }).jpeg({ quality: 90 }).toBuffer()
    const count = which ? 32 : 190
    await writeFile(join(dir, `Series ${two(series + 1)} ${two(number)}.cbz`), zipOf([['001.jpg', cover], ...Array.from({ length: count - 1 }, (_, n) => /** @type {[string, Buffer]} */ ([`${String(n + 2).padStart(3, '0')}.jpg`, pages[which][n % 24]]))]))
  }
}

/** @param {string} to */
async function makeBooks(to) {
  await mkdir(to, { recursive: true })
  const entry = (/** @type {string} */ name, /** @type {string} */ body) => /** @type {[string, Buffer]} */ ([name, Buffer.from(body)])
  for (let i = 0; i < 20; i++) {
    const chapters = Array.from({ length: 20 }, (_, c) => `c${c}`)
    const cover = await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="1800"><rect width="1200" height="1800" fill="hsl(${i * 53 % 360} 35% 40%)"/><text x="90" y="400" font-size="130" fill="#fff">Book ${i + 1}</text></svg>`)).jpeg().toBuffer()
    await writeFile(join(to, `Book ${two(i + 1)}.epub`), zipOf([
      entry('mimetype', 'application/epub+zip'),
      entry('META-INF/container.xml', '<container><rootfiles><rootfile full-path="book.opf"/></rootfiles></container>'),
      entry('book.opf', `<package><metadata><title>Book ${i + 1}</title><creator>Writer ${i % 7}</creator><meta name="cover" content="cover"/></metadata><manifest><item id="cover" href="cover.jpg" media-type="image/jpeg" properties="cover-image"/>${chapters.map((c) => `<item id="${c}" href="${c}.xhtml" media-type="application/xhtml+xml"/>`).join('')}</manifest><spine>${chapters.map((c) => `<itemref idref="${c}"/>`).join('')}</spine></package>`),
      ['cover.jpg', cover],
      ...chapters.map((c, n) => entry(`${c}.xhtml`, `<html><body><h1>Chapter ${n + 1}</h1>${'<p>Written for this, and for nothing else: a line that is long enough to be broken in two on any screen.</p>'.repeat(120)}</body></html>`))
    ]))
  }
}

/** @param {'home' | 'many'} which @returns {Promise<{ music: string, comics: string | null, books: string | null }>} its folders, made only once */
export async function fluidLibrary(which) {
  const root = join(STAGES, which)
  const at = { music: join(root, 'music'), comics: which === 'home' ? join(root, 'comics') : null, books: which === 'home' ? join(root, 'books') : null }
  if (await stat(root).catch(() => null)) return at
  // Whole or not there: one that was cut short is not taken for made.
  await mkdir(STAGES, { recursive: true })
  const part = await mkdtemp(join(STAGES, 'part-'))
  await mkdir(join(part, 'music'))
  if (which === 'many') await makeMusic(join(part, 'music'), 500, (i) => (i % 5 ? [600, 80] : [1000, 85]))
  else {
    await makeMusic(join(part, 'music'), 70, (i) => (i % 3 === 0 ? [3000, 90] : i % 3 === 1 ? [1500, 85] : [800, 88]), 4)
    await makeComics(join(part, 'comics'))
    await makeBooks(join(part, 'books'))
  }
  await rename(part, root)
  return at
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) console.log(await fluidLibrary(process.argv[2] === 'many' ? 'many' : 'home'))
