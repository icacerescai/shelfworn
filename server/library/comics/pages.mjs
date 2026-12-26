// The pages of a person's own CBZ or folder of pictures. Nothing is written, and only what is asked for is read, by ranges.
import { open, readdir, realpath, stat } from 'node:fs/promises'
import { join } from 'node:path'

/** Bytes, but for `entries`, `ratio` and `depth`. A bigger or stranger comic than this is refused. */
export const LIMITS = Object.freeze({ entries: 10000, directory: 8 << 20, page: 64 << 20, ratio: 200, depth: 24, xml: 256 << 10 })

/** `code` says what is wrong, and is what to look at. */
export class ComicError extends Error {
  constructor(/** @type {string} */ code) {
    super(code)
    this.name = 'ComicError'
    this.code = code
  }
}
/** @returns {never} */
const fail = (/** @type {string} */ code) => {
  throw new ComicError(code)
}

/** @typedef {{ name: string, method: number, crc: number, packed: number, unpacked: number, local: number, raw: Buffer }} Packed a file inside a CBZ */
/** @typedef {{ name: string, path: string }} Loose a file of a folder; `path` is where it really was when listed */

const PICTURE = /\.(?:jpe?g|png|webp|gif|avif)$/i
const isInfo = (/** @type {string} */ name) => /(?:^|\/)comicinfo\.xml$/i.test(name)
/** Hidden files, what macOS and Windows leave behind, and thumbnails. */
const skipped = (/** @type {string} */ name) => name.split('/').some((part) => (part.startsWith('.') && part !== '.') || /^(?:__macosx|thumbs?|thumbnails?)(?:\.\w+)?$/i.test(part))

const collator = new Intl.Collator('en', { numeric: true })
/** Natural order, folder by folder: 2 before 10. */
function ordered(/** @type {{ name: string }} */ a, /** @type {{ name: string }} */ b) {
  const x = a.name.split('/'), y = b.name.split('/')
  for (let i = 0; i < x.length && i < y.length; i++) {
    const by = collator.compare(x[i], y[i])
    if (by) return by
  }
  return x.length - y.length || (a.name < b.name ? -1 : 1)
}

const CRC = Uint32Array.from({ length: 256 }, (_, n) => {
  for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1
  return n
})
/** node:zlib has one, but not the telephone. */
function crc32(/** @type {Uint8Array} */ bytes) {
  let c = -1
  for (let i = 0; i < bytes.length; i++) c = CRC[(c ^ bytes[i]) & 255] ^ (c >>> 8)
  return (c ^ -1) >>> 0
}

/** @param {import('node:fs/promises').FileHandle} file @param {number} from @param {number} length */
async function range(file, from, length) {
  const bytes = Buffer.alloc(length)
  for (let done = 0; done < length;) {
    const { bytesRead } = await file.read(bytes, done, length - done, from + done)
    if (!bytesRead) fail('truncated')
    done += bytesRead
  }
  return bytes
}

/**
 * A name as it was written: in UTF-8 when the entry says so or when it reads as that; else in CP932, as Japanese Windows writes it, where
 * it fits; else a letter for each byte, so that none is lost. It is decoded before it is split: in CP932 a `\` byte may be half a letter.
 */
function nameOf(/** @type {Buffer} */ raw, /** @type {number} */ flags) {
  if (flags & 0x800) return raw.toString('utf8')
  for (const encoding of ['utf-8', 'shift_jis']) {
    try {
      return new TextDecoder(encoding, { fatal: true }).decode(raw)
    } catch {
      // not in this one
    }
  }
  return raw.toString('latin1')
}

/** What the central directory at the end of a ZIP says it holds. @param {string} path @returns {Promise<{ entries: Packed[], strangers: number }>} */
async function archive(path) {
  const file = await open(path, 'r')
  try {
    const { size } = await file.stat()
    const tail = await range(file, size - Math.min(size, 65557), Math.min(size, 65557))
    let end = tail.length - 22
    while (end >= 0 && !(tail.readUInt32LE(end) === 0x06054b50 && end + 22 + tail.readUInt16LE(end + 20) === tail.length)) end--
    if (end < 0) {
      const start = (await range(file, 0, Math.min(size, 4))).toString('latin1')
      fail(start === 'PK\x03\x04' ? 'truncated' : /^(?:Rar!|7z)/.test(start) ? 'unsupported_format' : 'invalid_zip')
    }
    const count = tail.readUInt16LE(end + 10), length = tail.readUInt32LE(end + 12), offset = tail.readUInt32LE(end + 16)
    // A ZIP64 says 65535 here when it holds more than this format can count.
    if (count > LIMITS.entries) fail('too_many_entries')
    if (length > LIMITS.directory) fail('directory_too_large')
    if (tail.readUInt16LE(end + 4) || tail.readUInt16LE(end + 6) || tail.readUInt16LE(end + 8) !== count || offset === 0xffffffff) fail('unsupported_zip')
    if (offset + length > size - tail.length + end) fail('truncated')
    const directory = await range(file, offset, length)
    /** @type {Packed[]} */
    const entries = []
    let [at, strangers] = [0, 0]
    for (let i = 0; i < count; i++) {
      if (at + 46 > length || directory.readUInt32LE(at) !== 0x02014b50) fail('invalid_zip')
      const n = directory.readUInt16LE(at + 28)
      const next = at + 46 + n + directory.readUInt16LE(at + 30) + directory.readUInt16LE(at + 32)
      if (next > length) fail('invalid_zip')
      const raw = directory.subarray(at + 46, at + 46 + n)
      const flags = directory.readUInt16LE(at + 8)
      // Some Windows programs write `\`. Nothing is ever unpacked to a path, but one that goes out says what made the file.
      const name = nameOf(raw, flags).replaceAll('\\', '/')
      if (/^\/|^[a-z]:|(?:^|\/)\.\.(?:\/|$)|\0/i.test(name)) fail('unsafe_path')
      if (flags & 1) fail('encrypted')
      if ((PICTURE.test(name) || isInfo(name)) && !skipped(name)) {
        const method = directory.readUInt16LE(at + 10), packed = directory.readUInt32LE(at + 20), unpacked = directory.readUInt32LE(at + 24), local = directory.readUInt32LE(at + 42)
        if (method !== 0 && method !== 8) fail('unsupported_compression')
        if (packed > LIMITS.page || unpacked > LIMITS.page) fail('page_too_large')
        if (unpacked > 1 << 20 && unpacked > packed * LIMITS.ratio) fail('zip_bomb')
        if (local + 30 + n + packed > offset) fail('invalid_zip')
        entries.push({ name, method, crc: directory.readUInt32LE(at + 16), packed, unpacked, local, raw })
      } else if (!name.endsWith('/') && !skipped(name)) strangers++
      at = next
    }
    if (at !== length) fail('invalid_zip')
    return { entries, strangers }
  } finally {
    await file.close()
  }
}

/** Inflates a little at a time: a WebView would otherwise unpack all that a lying entry holds before anyone could stop it. */
async function inflate(/** @type {Buffer} */ packed, /** @type {number} */ unpacked) {
  let at = 0
  const source = new ReadableStream({
    pull(to) {
      if (at >= packed.length) return to.close()
      to.enqueue(packed.subarray(at, (at += 16 << 10)))
    }
  })
  const reader = source.pipeThrough(new DecompressionStream('deflate-raw')).getReader()
  const bytes = Buffer.alloc(unpacked)
  let size = 0
  try {
    for (;;) {
      const { value, done } = await reader.read()
      if (done) break
      if (size + value.length > unpacked) {
        void reader.cancel().catch(() => {})
        fail('zip_bomb')
      }
      bytes.set(value, size)
      size += value.length
    }
  } catch (error) {
    if (error instanceof ComicError) throw error
    fail('invalid_compression')
  }
  if (size !== unpacked) fail('truncated')
  return bytes
}

/** One file of a CBZ. Its own header has to agree with the directory, and its bytes with their CRC. */
async function unpack(/** @type {string} */ path, /** @type {Packed} */ entry, /** @type {number} */ most) {
  if (entry.unpacked > most) fail('metadata_too_large')
  const file = await open(path, 'r')
  try {
    const header = await range(file, entry.local, 30 + entry.raw.length)
    if (header.readUInt32LE(0) !== 0x04034b50 || header.readUInt16LE(8) !== entry.method || header.readUInt16LE(26) !== entry.raw.length || !header.subarray(30).equals(entry.raw)) fail('invalid_zip')
    if (header.readUInt16LE(6) & 1) fail('encrypted')
    const packed = await range(file, entry.local + header.length + header.readUInt16LE(28), entry.packed)
    if (entry.method === 0 && entry.packed !== entry.unpacked) fail('invalid_zip')
    const bytes = entry.method === 0 ? packed : await inflate(packed, entry.unpacked)
    if (crc32(bytes) !== entry.crc) fail('bad_crc')
    return bytes
  } finally {
    await file.close()
  }
}

// Some disks cannot say where a folder really is: then it is where it seems.
const real = (/** @type {string} */ path) => realpath(path).catch(() => path)

/** The files of a folder and of those inside it. Links are not followed. @param {string} root @returns {Promise<Loose[]>} */
async function folder(root) {
  /** @type {Loose[]} */
  const entries = []
  const pending = [{ path: await real(root), name: '', depth: 0 }]
  let count = 0
  for (let here = pending.pop(); here; here = pending.pop()) {
    for (const entry of await readdir(here.path, { withFileTypes: true })) {
      if (++count > LIMITS.entries) fail('too_many_entries')
      const name = here.name + entry.name
      if (skipped(name) || entry.isSymbolicLink()) continue
      const path = join(here.path, entry.name)
      if (entry.isDirectory()) {
        if (here.depth >= LIMITS.depth) fail('too_deep')
        pending.push({ path, name: `${name}/`, depth: here.depth + 1 })
      } else if (PICTURE.test(name) || isInfo(name)) entries.push({ name, path })
    }
  }
  return entries
}

/** A file of a folder, if it is still the one that was listed: a link put there since could lead anywhere. */
async function loose(/** @type {Loose} */ entry, /** @type {number} */ most) {
  const file = await open(entry.path, 'r')
  try {
    const opened = await file.stat()
    if (await real(entry.path) !== entry.path) fail('changed')
    // A link that was there only while it was opened. The telephone has no links, and no `ino`.
    if (opened.ino !== undefined && (await stat(entry.path)).ino !== opened.ino) fail('changed')
    if (!opened.isFile()) fail('changed')
    if (opened.size > most) fail(most === LIMITS.xml ? 'metadata_too_large' : 'page_too_large')
    return await range(file, 0, opened.size)
  } finally {
    await file.close()
  }
}

/** Opens a CBZ or a folder of pictures. `page` reads that page and no other. @param {string} path */
export async function openComic(path) {
  const isFolder = (await stat(path)).isDirectory()
  const { entries: found, strangers } = isFolder ? { entries: await folder(path), strangers: 0 } : await archive(path)
  const entries = found.sort(ordered)
  const pages = entries.filter((entry) => PICTURE.test(entry.name))
  if (!pages.length) fail('no_pages')
  // The nearest to the top, where there are several.
  const info = entries.filter((entry) => isInfo(entry.name)).sort((a, b) => a.name.split('/').length - b.name.split('/').length)[0]
  const read = (/** @type {Packed | Loose} */ entry, /** @type {number} */ most) => ('path' in entry ? loose(entry, most) : unpack(path, entry, most))
  return {
    pages: pages.map((entry) => entry.name),
    /** Files that are neither pages nor what is always left out. */
    strangers,
    /** @param {number} number from 0 */
    async page(number) {
      if (!Number.isInteger(number) || number < 0 || number >= pages.length) fail('page_not_found')
      return read(pages[number], LIMITS.page)
    },
    /** ComicInfo.xml, or null. */
    metadata: async () => (info ? read(info, LIMITS.xml) : null)
  }
}
