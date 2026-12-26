// Hardened, range-based generic ZIP reader (shared by EPUB and FB2.zip) for Node 24 and Android WebView workers.
import { open } from 'node:fs/promises'
import { ComicError, crc32, decodeName, fail, isSafePath, LIMITS, range } from './common.mjs'

/** @typedef {{ name: string, method: number, crc: number, packed: number, unpacked: number, local: number, raw: Buffer }} ZipEntry */

/** Streams raw DEFLATE decompression with strict size enforcement against zip bombs. @param {Buffer} packed @param {number} unpacked */
async function inflateRaw(packed, unpacked) {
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

/**
 * Opens any ZIP archive strictly by reading its central directory by ranges.
 * Never loads the full archive into memory; enforces all Shelfworn safety limits.
 * @param {string} path
 */
export async function openZipContainer(path) {
  const fh = await open(path, 'r')
  /** @type {Map<string, ZipEntry>} */
  const byPath = new Map()
  /** @type {Map<string, ZipEntry>} */
  const byLower = new Map()
  /** @type {ZipEntry[]} */
  const list = []
  try {
    const { size } = await fh.stat()
    if (size < 22) fail('invalid_zip')
    const tailLen = Math.min(size, 65557)
    const tail = await range(fh, size - tailLen, tailLen)
    let end = tail.length - 22
    while (end >= 0 && !(tail.readUInt32LE(end) === 0x06054b50 && end + 22 + tail.readUInt16LE(end + 20) === tail.length)) end--
    if (end < 0) fail('invalid_zip')
    const count = tail.readUInt16LE(end + 10)
    const length = tail.readUInt32LE(end + 12)
    const offset = tail.readUInt32LE(end + 16)
    if (count > LIMITS.entries) fail('too_many_entries')
    if (length > LIMITS.directory) fail('directory_too_large')
    if (tail.readUInt16LE(end + 4) || tail.readUInt16LE(end + 6) || tail.readUInt16LE(end + 8) !== count || offset === 0xffffffff) fail('unsupported_zip')
    if (offset + length > size - tail.length + end) fail('truncated')
    const directory = await range(fh, offset, length)
    let at = 0
    for (let i = 0; i < count; i++) {
      if (at + 46 > length || directory.readUInt32LE(at) !== 0x02014b50) fail('invalid_zip')
      const n = directory.readUInt16LE(at + 28)
      const next = at + 46 + n + directory.readUInt16LE(at + 30) + directory.readUInt16LE(at + 32)
      if (next > length) fail('invalid_zip')
      const raw = directory.subarray(at + 46, at + 46 + n)
      const flags = directory.readUInt16LE(at + 8)
      const name = decodeName(raw, Boolean(flags & 0x800)).replaceAll('\\', '/').replace(/^\.\//, '')
      if (!isSafePath(name)) fail('unsafe_path')
      if (flags & 1) fail('encrypted')
      if (!name.endsWith('/')) {
        const method = directory.readUInt16LE(at + 10)
        const packed = directory.readUInt32LE(at + 20)
        const unpacked = directory.readUInt32LE(at + 24)
        const local = directory.readUInt32LE(at + 42)
        if (method !== 0 && method !== 8) fail('unsupported_compression')
        if (packed > LIMITS.page || unpacked > LIMITS.page) fail('page_too_large')
        if (unpacked > (1 << 20) && unpacked > packed * LIMITS.ratio) fail('zip_bomb')
        if (local + 30 + n + packed > offset) fail('invalid_zip')
        /** @type {ZipEntry} */
        const entry = { name, method, crc: directory.readUInt32LE(at + 16), packed, unpacked, local, raw }
        list.push(entry)
        byPath.set(name, entry)
        byLower.set(name.toLowerCase(), entry)
      }
      at = next
    }
    if (at !== length) fail('invalid_zip')
  } finally {
    await fh.close()
  }

  /** Finds an entry by exact or case-insensitive normalized path. @param {string} name */
  const find = (name) => {
    const clean = name.replaceAll('\\', '/').replace(/^\.\//, '')
    return byPath.get(clean) ?? byLower.get(clean.toLowerCase()) ?? null
  }

  /** Reads and verifies a single entry by ranges, bounded to `most` bytes. @param {ZipEntry} entry @param {number} [most] */
  async function readEntry(entry, most = LIMITS.page) {
    if (entry.unpacked > most) fail(most === LIMITS.xml ? 'metadata_too_large' : 'page_too_large')
    const file = await open(path, 'r')
    try {
      const header = await range(file, entry.local, 30 + entry.raw.length)
      if (header.readUInt32LE(0) !== 0x04034b50 || header.readUInt16LE(8) !== entry.method || header.readUInt16LE(26) !== entry.raw.length || !header.subarray(30).equals(entry.raw)) fail('invalid_zip')
      if (header.readUInt16LE(6) & 1) fail('encrypted')
      const packed = await range(file, entry.local + header.length + header.readUInt16LE(28), entry.packed)
      if (entry.method === 0 && entry.packed !== entry.unpacked) fail('invalid_zip')
      const bytes = entry.method === 0 ? packed : await inflateRaw(packed, entry.unpacked)
      if (crc32(bytes) !== entry.crc) fail('bad_crc')
      return bytes
    } finally {
      await file.close()
    }
  }

  return {
    entries: list,
    has: (/** @type {string} */ name) => Boolean(find(name)),
    get: find,
    /** @param {string} name @param {number} [most] */
    async read(name, most = LIMITS.page) {
      const entry = find(name)
      if (!entry) return null
      return readEntry(entry, most)
    },
    readEntry
  }
}
