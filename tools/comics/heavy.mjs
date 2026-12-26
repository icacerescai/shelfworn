// Made-up volumes as heavy as people have them: 220 pages of 1810 x 2560, some double, JPEG and PNG of 2 to 7 MB, pressed
// inside the CBZ. A few files are written and each has several names, so that a collection of 12 GB takes little of the disk.
import { Buffer } from 'node:buffer'
import { randomBytes } from 'node:crypto'
import { link, mkdir, open, rm, statfs, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { crc32, deflateRaw } from 'node:zlib'
import sharp from 'sharp'
import { BOOKS, pageOf } from '../reader/draw.mjs'
import { zipOf } from '../reader/zip.mjs'

const press = promisify(deflateRaw)
const PAGES = 220
const [WIDTH, HEIGHT] = [1810, 2560]
const DOUBLE = { width: 3618, height: 2558 }
const doubles = new Set([5, 62, 129])

/** A page with the grain of a scan, which is what makes it heavy. @param {number} n @param {{ width: number, height: number }} size @param {boolean} png @param {number} volume */
async function drawn(n, { width, height }, png, volume) {
  const book = /** @type {typeof BOOKS[number]} */ (BOOKS.find((b) => b.id === 'manga'))
  const { svg } = pageOf({ ...book, number: volume, doubles: width > height ? [n] : [] }, n)
  const { data, info } = await sharp(Buffer.from(svg)).resize(width, height, { fit: 'fill' }).flatten({ background: '#fff' }).toColourspace('srgb').raw().toBuffer({ resolveWithObject: true })
  const noise = randomBytes(width * height)
  const grain = png ? 7 : 63
  for (let i = 0; i < noise.length; i++) for (let c = 0, by = (noise[i] & grain) - (grain >> 1); c < info.channels; c++) data[i * info.channels + c] = Math.max(0, Math.min(255, data[i * info.channels + c] + by))
  const picture = sharp(data, { raw: info })
  return png ? picture.png({ compressionLevel: 1 }).toBuffer() : picture.jpeg({ quality: 93 }).toBuffer()
}

/** @typedef {{ name: string, body: Buffer, size: number, crc: number }} Page */
/** @param {string} path @param {Page[]} pages @returns {Promise<number>} its size */
async function writeVolume(path, pages) {
  const file = await open(path, 'w')
  const lines = /** @type {Buffer[]} */ ([])
  let at = 0
  try {
    for (const { name, body, size, crc } of pages) {
      const own = Buffer.alloc(30 + name.length)
      own.writeUInt32LE(0x04034b50, 0)
      own.writeUInt16LE(20, 4)
      own.writeUInt16LE(8, 8)
      own.writeUInt32LE(crc, 14)
      own.writeUInt32LE(body.length, 18)
      own.writeUInt32LE(size, 22)
      own.writeUInt16LE(name.length, 26)
      own.write(name, 30)
      const line = Buffer.alloc(46 + name.length)
      line.writeUInt32LE(0x02014b50, 0)
      own.copy(line, 6, 4, 30)
      line.writeUInt32LE(at, 42)
      line.write(name, 46)
      lines.push(line)
      await file.write(own)
      await file.write(body)
      at += own.length + body.length
    }
    const directory = Buffer.concat(lines)
    const end = Buffer.alloc(22)
    end.writeUInt32LE(0x06054b50, 0)
    end.writeUInt16LE(pages.length, 8)
    end.writeUInt16LE(pages.length, 10)
    end.writeUInt32LE(directory.length, 12)
    end.writeUInt32LE(at, 16)
    await file.write(Buffer.concat([directory, end]))
    return at + directory.length + 22
  } finally {
    await file.close()
  }
}

/** @param {string} to an empty folder @param {{ volumes?: number, files?: number }} [how] `files`: how many of them are really on the disk */
export async function makeHeavy(to, { volumes = 25, files = 2 } = {}) {
  const { bavail, bsize } = await statfs(to)
  if (bavail * bsize < files * 8e8 + 5e9) throw new Error('There is little room on the disk')
  const folder = join(to, 'Manga', 'The Heavy Series')
  await mkdir(folder, { recursive: true })
  const nameOf = (/** @type {number} */ n) => join(folder, `The Heavy Series ${String(n).padStart(2, '0')}.cbz`)
  const page = async (/** @type {number} */ n, /** @type {{ width: number, height: number }} */ size, /** @type {boolean} */ png, volume = 1) => {
    const whole = await drawn(n, size, png, volume)
    return { body: await press(whole, { level: 1 }), size: whole.length, crc: crc32(whole), png }
  }
  const single = { width: WIDTH, height: HEIGHT }
  const [some, wide] = await Promise.all([Promise.all(Array.from({ length: 8 }, (_, i) => page(i + 7, single, i % 4 === 3))), page(5, DOUBLE, false)])
  let size = 0
  for (let f = 1; f <= files; f++) {
    // Each file has a cover of its own, one a JPEG and the next a PNG.
    const cover = await page(0, single, f % 2 === 0, f)
    const pages = Array.from({ length: PAGES }, (_, i) => {
      const { png, ...is } = i === 0 ? cover : doubles.has(i) ? wide : some[i % some.length]
      return { ...is, name: `${String(i + 1).padStart(3, '0')}.${png ? 'png' : 'jpg'}` }
    })
    size = await writeVolume(nameOf(f), pages)
    console.log(`one file: ${(size / 1e6).toFixed(0)} MB, ${PAGES} pages, the cover ${(cover.size / 1e6).toFixed(1)} MB, pages of ${some.map((p) => (p.size / 1e6).toFixed(1)).join(', ')}, a double one ${(wide.size / 1e6).toFixed(1)}`)
  }
  for (let n = files + 1; n <= volumes; n++) await link(nameOf(((n - 1) % files) + 1), nameOf(n))
  return { folder, nameOf, size }
}
export const unmake = (/** @type {string} */ to) => rm(to, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 })
/**
 * The ones that go wrong: a file cut short, one whose cover is larger than any that is opened, one whose cover is cut short,
 * and two with covers as large as may be, of 49 million pixels. @param {string} folder
 */
export async function addStrange(folder) {
  const flat = (/** @type {number} */ side) => sharp({ create: { width: side, height: side, channels: 3, background: '#8a5a3c' } })
  const [large, png, huge] = await Promise.all([flat(7000).jpeg().toBuffer(), flat(7000).png({ compressionLevel: 1 }).toBuffer(), flat(9000).jpeg().toBuffer()])
  await Promise.all(/** @type {[number, Buffer][]} */ ([
    [90, Buffer.concat([Buffer.from('PK\x03\x04', 'latin1'), randomBytes(4096)])],
    [91, zipOf([['1.jpg', huge]])],
    [92, zipOf([['1.jpg', Buffer.concat([large.subarray(0, 700), randomBytes(300)])]])],
    [93, zipOf([['1.jpg', large]])],
    [94, zipOf([['1.png', png]])]
  ]).map(([n, bytes]) => writeFile(join(folder, `The Strange Series ${n}.cbz`), bytes)))
}
