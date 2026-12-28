// node tools/comics/big.mjs: a series of 43 volumes of 500 MB each, as people have them. It counts each byte that is read of the
// files, and the memory: the shelf has to read only their lists of pages and the covers in sight, and a volume that is opened
// only the pages that are seen. There is one file on the disk at a time, with the name of each volume in turn; it is deleted at the end.
import assert from 'node:assert/strict'
import { Buffer } from 'node:buffer'
import { randomBytes } from 'node:crypto'
import { mkdir, mkdtemp, open, rename, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import process from 'node:process'
import { crc32 } from 'node:zlib'
import sharp from 'sharp'
import { openComics } from '../../server/library/comics/shelf.mjs'
import { zipOf } from '../reader/zip.mjs'
import { openApp, settled, wait } from './app.mjs'

const MB = 1e6
const [VOLUMES, PAGES] = [43, 200]
const root = await mkdtemp(join(tmpdir(), 'shelfworn-big-'))
const folder = join(root, 'Manga', 'The Long Series')
const nameOf = (/** @type {number} */ n) => join(folder, `The Long Series ${String(n).padStart(2, '0')}.cbz`)
let ended = false
process.on('exit', () => { if (!ended) console.error(`It broke: look for ${root}`) })

/** What is read of files from here on, in bytes. */
const count = { bytes: 0, most: 0, counts: false }
async function watchReads() {
  const file = await open(process.argv[1])
  const kind = Object.getPrototypeOf(file)
  await file.close()
  const { read } = kind
  kind.read = async function (/** @type {any[]} */ ...how) {
    const got = await read.apply(this, how)
    if (count.counts) {
      count.bytes += got.bytesRead
      count.most = Math.max(count.most, got.bytesRead)
    }
    return got
  }
}
/** What was read while something was done. @param {() => Promise<unknown>} act */
async function reads(act) {
  Object.assign(count, { bytes: 0, most: 0, counts: true })
  let top = 0
  const before = process.memoryUsage().rss
  const timer = setInterval(() => { top = Math.max(top, process.memoryUsage().rss - before) }, 10)
  const began = performance.now()
  await act()
  clearInterval(timer)
  count.counts = false
  return { mb: +(count.bytes / MB).toFixed(1), most: +(count.most / MB).toFixed(1), memory: Math.round(top / MB), ms: Math.round(performance.now() - began) }
}

try {
  await mkdir(folder, { recursive: true })
  // A page as heavy as a scan is: grain, that does not get smaller.
  const [w, h] = [1500, 2200]
  const page = await sharp(Buffer.from(randomBytes(w * h).map((v) => 128 + (v >> 1))), { raw: { width: w, height: h, channels: 1 } }).composite([{ input: Buffer.from(`<svg width="${w}" height="${h}"><rect x="200" y="300" width="1100" height="1500" fill="#b33"/></svg>`) }]).jpeg({ quality: 97, chromaSubsampling: '4:4:4' }).toBuffer()
  const body = Buffer.concat([page, Buffer.alloc(Math.max(0, 2.5 * MB - page.length))]) // up to 2.5 MB, the rest nothing
  // Written as it comes, so that this tool does not hold it either.
  const list = zipOf(Array.from({ length: PAGES }, (_, i) => /** @type {[string, Buffer]} */ ([`${String(i + 1).padStart(3, '0')}.jpg`, Buffer.alloc(0)])))
  const file = await open(nameOf(1), 'w')
  const directory = Buffer.from(list.subarray(list.readUInt32LE(list.length - 6)))
  const crc = crc32(body)
  let at = 0
  for (let i = 0, line = 0; i < PAGES; i++) {
    const name = Buffer.from(`${String(i + 1).padStart(3, '0')}.jpg`)
    const own = Buffer.alloc(30)
    own.writeUInt32LE(0x04034b50, 0)
    own.writeUInt16LE(20, 4)
    own.writeUInt32LE(crc, 14)
    own.writeUInt32LE(body.length, 18)
    own.writeUInt32LE(body.length, 22)
    own.writeUInt16LE(name.length, 26)
    directory.writeUInt32LE(crc, line + 16)
    directory.writeUInt32LE(body.length, line + 20)
    directory.writeUInt32LE(body.length, line + 24)
    directory.writeUInt32LE(at, line + 42)
    await file.write(Buffer.concat([own, name]))
    await file.write(body)
    at += 30 + name.length + body.length
    line += 46 + name.length
  }
  directory.writeUInt32LE(at, directory.length - 6)
  await file.write(directory)
  await file.close()
  const { size } = await stat(nameOf(1))
  console.log(`one volume: ${(size / MB).toFixed(0)} MB, ${PAGES} pages of ${(body.length / MB).toFixed(1)} MB`)
  assert.ok(size > 490 * MB)
  await watchReads()

  // The 43 of them, one after another: each is a file the shelf has not seen.
  let [all, most] = [0, 0]
  const began = performance.now()
  for (let n = 1; n <= VOLUMES; n++) {
    if (n > 1) await rename(nameOf(n - 1), nameOf(n))
    const comics = await openComics({ data: join(root, 'data') })
    const { mb, memory } = await reads(async () => {
      if (n === 1) await comics.setFolders([join(root, 'Manga')])
      else void comics.refresh()
      await comics.settled()
    })
    assert.equal(comics.volumes.length, 1)
    assert.deepEqual([comics.volumes[0].number, comics.volumes[0].pages, comics.volumes[0].rtl], [n, PAGES, true])
    all += mb
    most = Math.max(most, memory)
  }
  console.log(`the lists of pages of ${VOLUMES} volumes (${((size * VOLUMES) / 1e9).toFixed(1)} GB): ${all.toFixed(1)} MB read, at most ${most} MB more of memory, ${Math.round(performance.now() - began)} ms`)
  assert.ok(all < 10)
  await rename(nameOf(VOLUMES), nameOf(1))

  for (const phone of [false, true]) {
    const where = phone ? 'phone' : 'pc'
    const app = await openApp({ phone, discs: 4, folders: [phone ? root : join(root, 'Manga')] })
    try {
      const { page } = app
      if (phone) {
        await page.evaluate(() => { /** @type {any} */ (window).cds.settings.open('general'); /** @type {HTMLElement} */ (document.querySelector('[data-set=comicFolders]')).click() })
        await wait(400)
        await page.click('#comics .choose')
        await wait(300)
      }
      const shelf = await reads(async () => {
        if (phone) await page.click('#comics > .row .main')
        await page.waitForFunction(() => /** @type {any} */ (window).cds?.comics?.items.length === 1, { timeout: 20000 })
        await page.evaluate(() => /** @type {any} */ (window).cds.showCollection('comics'))
        await page.waitForFunction(() => /** @type {any} */ (window).cds.collection === 'comics', { timeout: 9000 })
        await settled(app)
      })
      const read = await reads(async () => {
        await page.evaluate(() => /** @type {any} */ (window).cds.choose(0))
        await page.waitForFunction(() => /** @type {any} */ (window).cds.comics.state().out?.phase === 'held', { timeout: 10000 })
        await page.evaluate(() => /** @type {any} */ (window).cds.comics.open())
        await page.waitForFunction(() => { const s = /** @type {any} */ (window).cds.comics.state().reader; return s?.sharp && !s.moves }, { timeout: 30000 })
      })
      const goes = await reads(async () => {
        await page.evaluate(() => /** @type {any} */ (window).cds.comics.reader().goTo(120))
        await page.waitForFunction(() => { const s = /** @type {any} */ (window).cds.comics.state().reader; return s?.page >= 119 && s.sharp && !s.moves }, { timeout: 30000 })
      })
      const heap = /** @type {{ JSHeapUsedSize?: number }} */ (await page.metrics()).JSHeapUsedSize ?? 0
      console.log(`${where}: the shelf ${JSON.stringify(shelf)}; opening it ${JSON.stringify(read)}; to page 121 ${JSON.stringify(goes)}; the page's own memory ${Math.round(heap / MB)} MB`)
      assert.ok(shelf.mb < 12 && read.mb < 60 && goes.mb < 60, 'too much of the file is read')
      assert.ok(Math.max(shelf.most, read.most, goes.most) < 3, 'more than a page at once')
      await page.evaluate(() => /** @type {any} */ (window).cds.comics.reader().close())
      await wait(300)
      // The next start: the cover is kept, and the file only looked at.
      const again = await reads(async () => {
        await page.reload()
        await page.waitForFunction(() => /** @type {any} */ (window).cds?.begun && /** @type {any} */ (window).cds.collection === 'comics', { timeout: 30000 })
        await settled(app)
      })
      console.log(`${where}: starting again reads ${again.mb} MB of files; covers made ${await page.evaluate(() => /** @type {any} */ (window).cds.comics.state().made)}`)
      assert.deepEqual(app.wrong, [])
    } finally {
      await app.close()
    }
  }
} finally {
  await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 })
  ended = true
  console.log('the file is deleted')
}
process.exit(0)
