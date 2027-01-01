// The pages a large volume is unpacked into for a while: volumes read at the same time leave each other's alone.
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'
import { closeSync, openSync, readSync } from 'node:fs'
import { mkdir, mkdtemp, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { promisify } from 'node:util'
import { crc32, gzipSync } from 'node:zlib'
import sharp from 'sharp'
import { bundleLibrary } from '../android/web/build.mjs'
import { BUILT } from '../tools/build-libarchive-wasm.mjs'

const root = await mkdtemp(join(tmpdir(), 'shelfworn-unpack-'))
// Its own folder for what is temporary: an open Shelfworn may have volumes in the real one.
process.env.TEMP = process.env.TMP = root
const { openBook } = await import('../server/library/comics/volume.mjs')
after(() => rm(root, { recursive: true, force: true, maxRetries: 5 }))

test('the unpacker that is kept is the one its recipe makes', async () => {
  for (const [name, hash] of Object.entries(BUILT)) {
    const bytes = await readFile(new URL(`../server/library/comics/vendor/${name}`, import.meta.url))
    // Git may write the ends of the lines as Windows does.
    const made = name.endsWith('.mjs') ? bytes.toString('utf8').replaceAll('\r\n', '\n') : bytes
    assert.equal(createHash('sha256').update(made).digest('hex'), hash, `${name}: make it again with tools/build-libarchive-wasm.mjs`)
  }
})

const jpg = await sharp({ create: { width: 40, height: 60, channels: 3, background: '#e0c8a8' } }).jpeg().toBuffer()

/** @param {string} name @param {number} size */
function tarHead(name, size) {
  const head = Buffer.alloc(512)
  head.write(name)
  head.write('0000644\0', 100)
  head.write(`${size.toString(8).padStart(11, '0')}\0`, 124)
  head.write('0', 156)
  head.write('ustar\0', 257)
  head.write('00', 263)
  head.fill(' ', 148, 156)
  head.write(`${head.reduce((sum, byte) => sum + byte, 0).toString(8).padStart(6, '0')}\0 `, 148)
  return head
}
/** @param {[string, Buffer][]} items */
const tar = (items) => Buffer.concat([...items.flatMap(([name, data]) => [tarHead(name, data.length), data, Buffer.alloc((512 - (data.length % 512)) % 512)]), Buffer.alloc(1024)])

/** A compressed volume large enough to be unpacked whole. Its pages are a picture with noise after it. @param {string} name */
async function large(name, pages = 6, megabytes = 3) {
  const made = Array.from({ length: pages }, () => Buffer.concat([jpg, randomBytes(megabytes << 20)]))
  const path = join(root, name)
  await writeFile(path, gzipSync(tar(made.map((bytes, i) => [`${String(i + 1).padStart(3, '0')}.jpg`, bytes])), { level: 1 }))
  return { path, pages: made }
}

/** Reads two late pages of each of three volumes, all asked for at once. @param {typeof import('../server/library/comics/volume.mjs').openBook} open @param {string} [from] what the paths begin with */
async function together(open, from = root) {
  const made = await Promise.all(['one.cbt', 'two.cbt', 'three.cbt'].map((name) => large(name)))
  const books = await Promise.all(['one.cbt', 'two.cbt', 'three.cbt'].map((name) => open(`${from}/${name}`, name)))
  const read = await Promise.allSettled(books.flatMap((book) => [book.page(5), book.page(4)]))
  assert.deepEqual(read.map((r) => (r.status === 'fulfilled' ? 'read' : r.reason.code ?? String(r.reason))), Array(6).fill('read'))
  for (const [i, r] of read.entries()) if (r.status === 'fulfilled') assert.ok(made[i >> 1].pages[i % 2 ? 4 : 5].equals(r.value.bytes), `page of volume ${i >> 1}`)
}

test('large volumes opened at the same time are all unpacked', () => together(openBook))

/** A solid RAR5 as its headers say it is: what is packed is nothing. @param {string} name @param {number} pages @param {number} packed @param {number} unpacked bytes of each page */
async function solidRar(name, pages, packed, unpacked) {
  const number = (/** @type {number} */ n) => {
    const bytes = []
    for (; n > 127; n = Math.floor(n / 128)) bytes.push((n % 128) | 128)
    return Buffer.from([...bytes, n])
  }
  const block = (/** @type {(number | string)[]} */ ...fields) => {
    const body = Buffer.concat(fields.map((f) => (typeof f === 'string' ? Buffer.from(f) : number(f))))
    const sized = Buffer.concat([number(body.length), body])
    const sum = Buffer.alloc(4)
    sum.writeUInt32LE(crc32(sized))
    return Buffer.concat([sum, sized])
  }
  const parts = [Buffer.from('Rar!\x1a\x07\x01\x00', 'latin1'), block(1, 0, 4)]
  for (let i = 0; i < pages; i++) {
    const page = `${String(i + 1).padStart(3, '0')}.jpg`
    parts.push(block(2, 2, packed, 0, unpacked, 0, (i ? 0x40 : 0) | (3 << 7), 1, page.length, page), Buffer.alloc(packed))
  }
  await writeFile(join(root, name), Buffer.concat([...parts, block(5, 0, 0)]))
  return join(root, name)
}

/** A compressed volume of blank pages, in as many pieces of the same megabyte. @param {string} name @param {number} pages @param {number} megabytes of each */
async function blank(name, pages, megabytes) {
  const none = gzipSync(Buffer.alloc(1 << 20)), noise = gzipSync(tar([['a.txt', randomBytes(17 << 20)]]).subarray(0, -1024), { level: 0 })
  const heads = Array.from({ length: pages }, (_, i) => gzipSync(tarHead(`${String(i + 1).padStart(3, '0')}.jpg`, megabytes << 20)))
  await writeFile(join(root, name), Buffer.concat([noise, ...heads.flatMap((head) => [head, ...Array(megabytes).fill(none)]), gzipSync(Buffer.alloc(1024))]))
  return join(root, name)
}

test('a volume that takes more than there is room for is told when it is listed, not some pages later', async () => {
  const large = { name: 'ComicError', code: 'archive_too_large' }
  await assert.rejects(openBook(await solidRar('huge.cbr', 10, 2 << 20, 60 << 20), 'x'), large)
  await assert.rejects(openBook(await blank('huge.cbt', 9, 60), 'x'), large)
  // As many bytes, where no page needs the others.
  assert.equal((await openBook(await solidRar('small.cbr', 10, 1 << 20, 60 << 20), 'x')).volume.pages, 10)
  assert.equal((await openBook(await solidRar('fits.cbr', 8, 3 << 20, 60 << 20), 'x')).volume.pages, 8)
})

/** A Shelfworn of its own that reads a page of a large volume and then ends in one of four ways; `stuck`: half way, and what it was writing never ends. @param {string} folder @param {'closed' | 'half way' | 'stuck' | 'fell'} how */
async function session(folder, how) {
  const code = `
    import { openComics } from ${JSON.stringify(new URL('../server/library/comics/shelf.mjs', import.meta.url).href)}
    import { createDiskBackend, setCacheBackend } from ${JSON.stringify(new URL('../server/library/comics/unpack-cache.mjs', import.meta.url).href)}
    import { existsSync, readdirSync } from 'node:fs'
    const [folder, data, pages, how] = process.argv.slice(1)
    const kept = () => (existsSync(pages) ? readdirSync(pages, { recursive: true }).length : 0)
    let writing = false
    if (how === 'stuck') {
      const disk = createDiskBackend()
      setCacheBackend({ ...disk, stage: async (key) => ({ ...await disk.stage(key), write: () => { writing = true; return new Promise(() => {}) } }) })
    }
    const comics = await openComics({ data })
    await comics.setFolders([folder])
    await comics.settled()
    const { id } = comics.volumes[0]
    const page = comics.page(id, 5).then(() => 'read', (error) => error.code)
    if (how === 'half way') while (!comics.progress(id).done) await new Promise((next) => setImmediate(next))
    else if (how === 'stuck') while (!writing) await new Promise((next) => setImmediate(next))
    else await page
    const during = kept()
    if (how === 'stuck') {
      const asked = performance.now()
      const closed = await Promise.race([comics.close().then(() => true), new Promise((late) => setTimeout(late, 8000, false))])
      console.log(JSON.stringify({ closed, ms: performance.now() - asked, during: during > 0 }))
      process.exit()
    }
    if (how !== 'fell') await comics.close()
    const after = kept()
    const late = how === 'fell' ? 'read' : await comics.page(id, 5).then(() => 'read', () => 'refused')
    console.log(JSON.stringify({ page: await page, during: during > 0, after, late, end: kept() }))
    process.exit()`
  const { stdout } = await promisify(execFile)(process.execPath, ['--input-type=module', '-e', code, folder, join(root, `data ${how}`), PAGES, how])
  return JSON.parse(stdout)
}
const PAGES = join(root, 'shelfworn-volume-cache')

test('what was unpacked goes when Shelfworn closes, half way too, and what a fall left goes the next time', async () => {
  const folder = join(root, 'shelf')
  await mkdir(folder)
  await rename((await large('closing.cbt')).path, join(folder, 'closing.cbt'))
  await rm(PAGES, { recursive: true, force: true })
  assert.deepEqual(await session(folder, 'closed'), { page: 'read', during: true, after: 0, late: 'refused', end: 0 })
  assert.deepEqual(await session(folder, 'half way'), { page: 'closed', during: true, after: 0, late: 'refused', end: 0 })
  const fell = await session(folder, 'fell')
  assert.ok(fell.end > 0, 'it left nothing: there is nothing to look at')
  const alive = join(PAGES, `p${process.pid}`)
  await mkdir(alive, { recursive: true })
  await session(folder, 'closed')
  assert.deepEqual(await readdir(PAGES), [`p${process.pid}`], 'only what belongs to one that is open stays')
})

test('closing waits only a moment for a volume that does not stop unpacking, and the next time nothing is left of it', async () => {
  const folder = join(root, 'stuck shelf')
  await mkdir(folder)
  await rename((await large('stuck.cbt')).path, join(folder, 'stuck.cbt'))
  await rm(PAGES, { recursive: true, force: true })
  const { closed, ms, during } = await session(folder, 'stuck')
  assert.ok(during, 'it was not unpacking')
  assert.ok(closed && ms < 5000, `after ${Math.round(ms)} ms it had ${closed ? '' : 'not '}closed`)
  await session(folder, 'closed')
  assert.deepEqual(await readdir(PAGES).catch(() => []), [])
})

/** What a WebView keeps files in, as far as the library asks of it. */
function folderInMemory() {
  /** @type {Map<string, any>} */
  const inside = new Map()
  const gone = () => { throw new DOMException('gone', 'NotFoundError') }
  let removed = false
  /** @type {any} */
  const folder = {
    kind: 'directory',
    remove() { removed = true; for (const one of inside.values()) one.remove() },
    entries: async function* () { yield* [...inside] },
    async getDirectoryHandle(/** @type {string} */ name, { create = false } = {}) {
      if (!inside.has(name) && create && !removed) inside.set(name, folderInMemory())
      return inside.get(name) ?? gone()
    },
    async getFileHandle(/** @type {string} */ name, { create = false } = {}) {
      if (!inside.has(name) && create && !removed) {
        let bytes = new Uint8Array()
        inside.set(name, {
          kind: 'file', remove() {}, getFile: async () => new Blob([bytes]),
          createWritable: async () => ({ write: async (/** @type {Uint8Array} */ all) => void (bytes = Uint8Array.from(all)), close: async () => {} })
        })
      }
      return inside.get(name) ?? gone()
    },
    async removeEntry(/** @type {string} */ name) {
      (inside.get(name) ?? gone()).remove()
      inside.delete(name)
    }
  }
  return folder
}

test('on Android too', async () => {
  const outfile = join(root, 'phone.mjs')
  await bundleLibrary(fileURLToPath(new URL('fixtures/comics-library.js', import.meta.url)), outfile)
  /** @type {typeof import('./fixtures/comics-library.js')} */
  const phone = await import(pathToFileURL(outfile).href)
  const wasm = new Uint8Array(await readFile(new URL('../server/library/comics/vendor/shelfworn-archive.wasm', import.meta.url)))
  phone.setWasmBinaryLoader(async () => wasm)
  phone.setSyncFileReader((path, from, length) => {
    const file = openSync(join(root, path), 'r')
    try {
      const bytes = Buffer.alloc(length)
      return bytes.subarray(0, readSync(file, bytes, 0, length, from))
    } finally {
      closeSync(file)
    }
  })
  phone.use({
    store: { get: async () => undefined, put: async () => {}, move: async () => {}, remove: async () => {} },
    music: {
      list: async () => [],
      stat: async (path) => stat(join(root, path)).then((s) => ({ dir: false, size: s.size, mtime: Math.round(s.mtimeMs) })),
      read: async (path, from, length) => {
        const all = await readFile(join(root, path))
        return { bytes: new Uint8Array(all.subarray(from, from + length)), size: all.length }
      }
    }
  })
  const files = folderInMemory()
  Object.defineProperty(globalThis.navigator, 'storage', { configurable: true, value: { getDirectory: async () => files } })
  await together(/** @type {any} */ (phone.openBook), '')
})
