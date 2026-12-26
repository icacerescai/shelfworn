// Safe, memory-bounded wrapper over libarchive-wasm (MIT + libarchive BSD-2-Clause) for Node and Android WebView workers.
import { open } from 'node:fs/promises'
import { ArchiveReader, libarchiveWasm } from 'libarchive-wasm'
import { ComicError, fail, isInfo, isSafePath, LIMITS, ordered, PICTURE, range, skipped } from './common.mjs'

/** @typedef {Awaited<ReturnType<typeof libarchiveWasm>>} LibarchiveInstance */

const isPhone = () => process.platform === 'android'
/** Maximum whole-archive bytes allowed in WASM linear memory at once. */
export const solidMemoryLimit = () => (isPhone() ? LIMITS.solidPhone : LIMITS.solidDesktop)

/** @type {Promise<LibarchiveInstance> | null} */
let cached = null
let bytesFed = 0
const RECYCLE_AFTER = 24 << 20

/** @type {(() => Promise<Uint8Array>) | null} */
let customWasmLoader = null

/** Optional override for tests that run the Android bundle inside Node. @param {(() => Promise<Uint8Array>) | null} loader */
export function setWasmBinaryLoader(loader) {
  customWasmLoader = loader
  cached = null
  bytesFed = 0
}

/** Loads (or recycles) the libarchive WASM module so linear memory never stays bloated on small phones. */
export async function loadLibarchive() {
  if (!cached) {
    /** @type {Record<string, unknown>} */
    const opts = {}
    if (customWasmLoader) {
      opts.wasmBinary = await customWasmLoader()
    } else if ('WorkerGlobalScope' in globalThis || 'window' in globalThis) {
      opts.locateFile = () => '/vendor/libarchive.wasm'
    }
    cached = libarchiveWasm(opts).catch((error) => {
      cached = null
      throw error
    })
  }
  return cached
}

/** Drops the cached WASM instance once enough bytes have passed through it so linear memory can be reclaimed. @param {number} bytes */
function noteBytes(bytes) {
  bytesFed += bytes
  if (bytesFed >= RECYCLE_AFTER) {
    cached = null
    bytesFed = 0
  }
}

/** @param {LibarchiveInstance} mod @param {number} archive */
function checkArchiveError(mod, archive) {
  const hasEnc = mod.read_has_encrypted_entries(archive)
  const msg = mod.error_string(archive) || ''
  if (hasEnc > 0 || /encrypt|passphrase|password/i.test(msg)) fail('encrypted')
  if (/truncated|premature|end of file|short read/i.test(msg)) fail('truncated')
  if (/crc|checksum|corrupt|damaged|bad/i.test(msg)) fail('bad_crc')
  if (msg) fail('invalid_archive')
}

/**
 * Extracts one named entry (or the first matching entry when `targetName` is null) from a libarchive-compatible buffer.
 * Enforces `most` byte limit and checks encryption/corruption errors.
 * @param {Uint8Array} bytes @param {string | null} targetName @param {number} most
 * @returns {Promise<Buffer>}
 */
export async function extractFromBuffer(bytes, targetName, most) {
  const mod = await loadLibarchive()
  const input = new Int8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  /** @type {ArchiveReader} */
  let reader
  try {
    reader = new ArchiveReader(mod, input)
  } catch (error) {
    noteBytes(bytes.byteLength)
    const msg = String(error)
    if (/encrypt|passphrase|password/i.test(msg)) fail('encrypted')
    fail('invalid_archive')
  }
  try {
    let seen = 0
    for (;;) {
      const entry = reader.nextEntry()
      if (!entry) break
      if (++seen > LIMITS.entries) {
        entry.free()
        fail('too_many_entries')
      }
      const rawName = entry.getPathname().replaceAll('\\', '/').replace(/^\.\//, '')
      const isEnc = entry.isEncrypted()
      const fileType = entry.getFiletype()
      const declaredSize = entry.getSize()
      if (isEnc) {
        entry.free()
        fail('encrypted')
      }
      if (!isSafePath(rawName)) {
        entry.free()
        fail('unsafe_path')
      }
      if (fileType === 'File' && (targetName === null || rawName === targetName)) {
        if (declaredSize > most) {
          entry.free()
          fail(most === LIMITS.xml ? 'metadata_too_large' : 'page_too_large')
        }
        if (declaredSize > (1 << 20) && bytes.byteLength > 0 && declaredSize > bytes.byteLength * LIMITS.ratio) {
          entry.free()
          fail('zip_bomb')
        }
        const data = entry.readData()
        const errAfter = mod.error_string(reader.archive) || ''
        entry.free()
        if (!data) {
          checkArchiveError(mod, reader.archive)
          fail('invalid_archive')
        }
        if (errAfter) checkArchiveError(mod, reader.archive)
        if (data.byteLength > most) fail(most === LIMITS.xml ? 'metadata_too_large' : 'page_too_large')
        return Buffer.from(data.buffer, data.byteOffset, data.byteLength)
      }
      entry.free()
    }
    checkArchiveError(mod, reader.archive)
    return fail('page_not_found')
  } catch (error) {
    if (error instanceof ComicError) throw error
    const msg = String(error)
    if (/encrypt|passphrase|password/i.test(msg)) return fail('encrypted')
    if (/truncated|premature|short/i.test(msg)) return fail('truncated')
    if (/crc|checksum|corrupt/i.test(msg)) return fail('bad_crc')
    return fail('invalid_archive')
  } finally {
    try { reader.free() } catch { /* already freed */ }
    noteBytes(bytes.byteLength)
  }
}

/**
 * Lists entries of a whole archive buffer through libarchive-wasm, checking encryption, safety, and limits.
 * @param {Uint8Array} bytes
 * @returns {Promise<{ entries: { name: string, size: number }[], strangers: number }>}
 */
export async function listFromBuffer(bytes) {
  const mod = await loadLibarchive()
  const input = new Int8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  /** @type {ArchiveReader} */
  let reader
  try {
    reader = new ArchiveReader(mod, input)
  } catch (error) {
    noteBytes(bytes.byteLength)
    if (/encrypt|passphrase|password/i.test(String(error))) fail('encrypted')
    fail('invalid_archive')
  }
  try {
    /** @type {{ name: string, size: number }[]} */
    const entries = []
    let strangers = 0, count = 0
    for (;;) {
      const entry = reader.nextEntry()
      if (!entry) break
      if (++count > LIMITS.entries) {
        entry.free()
        fail('too_many_entries')
      }
      const name = entry.getPathname().replaceAll('\\', '/').replace(/^\.\//, '')
      const isEnc = entry.isEncrypted()
      const fileType = entry.getFiletype()
      const size = entry.getSize()
      entry.free()
      if (isEnc) fail('encrypted')
      if (!isSafePath(name)) fail('unsafe_path')
      if (fileType !== 'File') continue
      if ((PICTURE.test(name) || isInfo(name)) && !skipped(name)) {
        if (size > LIMITS.page) fail('page_too_large')
        if (size > (1 << 20) && bytes.byteLength > 0 && size > bytes.byteLength * LIMITS.ratio) fail('zip_bomb')
        entries.push({ name, size })
      } else if (!name.endsWith('/') && !skipped(name)) {
        strangers++
      }
    }
    const hasEnc = mod.read_has_encrypted_entries(reader.archive)
    const msg = mod.error_string(reader.archive) || ''
    if (hasEnc > 0 || /encrypt|passphrase|password/i.test(msg)) fail('encrypted')
    if (msg && !entries.length) checkArchiveError(mod, reader.archive)
    if (!entries.length && !strangers && msg) fail('invalid_archive')
    return { entries, strangers }
  } catch (error) {
    if (error instanceof ComicError) throw error
    if (/encrypt|passphrase|password/i.test(String(error))) return fail('encrypted')
    return fail('invalid_archive')
  } finally {
    try { reader.free() } catch { /* already freed */ }
    noteBytes(bytes.byteLength)
  }
}

/**
 * Opens an archive (CB7 or compressed CBT) via libarchive-wasm under a strict memory cap.
 * Reads the file on demand rather than retaining the whole archive buffer permanently in memory.
 * @param {string} path @param {'cb7' | 'cbt' | 'cbr'} format
 * @returns {Promise<import('./common.mjs').BookSource>}
 */
export async function openWasmArchive(path, format) {
  const limit = solidMemoryLimit()
  const fh = await open(path, 'r')
  /** @type {Buffer} */
  let bytes
  try {
    const { size } = await fh.stat()
    if (!size) fail('invalid_archive')
    if (size > limit) fail('archive_too_large')
    bytes = await range(fh, 0, size)
  } finally {
    await fh.close()
  }
  const { entries: found, strangers } = await listFromBuffer(bytes)
  const entries = found.sort(ordered)
  const pages = entries.filter((e) => PICTURE.test(e.name))
  if (!pages.length) fail('no_pages')
  const info = entries.filter((e) => isInfo(e.name)).sort((a, b) => a.name.split('/').length - b.name.split('/').length)[0]
  // Release buffer immediately after scanning; re-read bounded file when a page is requested.
  /** @param {string} name @param {number} most */
  async function readEntry(name, most) {
    const file = await open(path, 'r')
    try {
      const { size } = await file.stat()
      if (size > limit) fail('archive_too_large')
      const whole = await range(file, 0, size)
      return await extractFromBuffer(whole, name, most)
    } finally {
      await file.close()
    }
  }
  return {
    format,
    mode: 'pages',
    pages: pages.length,
    strangers,
    async page(number) {
      if (!Number.isInteger(number) || number < 0 || number >= pages.length) fail('page_not_found')
      return readEntry(pages[number].name, LIMITS.page)
    },
    metadata: async () => (info ? readEntry(info.name, LIMITS.xml) : null)
  }
}
