// Streaming, memory-bounded wrapper over Shelfworn's custom libarchive 3.8.12 + liblzma 5.8.5 + zlib + bzip2 WASM.
// Works identically on Windows (Node) and Android (WebView Worker) without loading large archives whole into RAM.
import { closeSync, openSync, readSync } from 'node:fs'
import { stat } from 'node:fs/promises'
import { ComicError, fail, isInfo, isSafePath, LIMITS, PICTURE, skipped } from './common.mjs'
import createArchiveModule from './vendor/shelfworn-archive.mjs'

/**
 * @typedef {{
 *   HEAPU8: Uint8Array,
 *   UTF8ToString: (ptr: number) => string,
 *   _malloc: (size: number) => number,
 *   _free: (ptr: number) => void,
 *   _sw_open_stream: (handle: number, totalSize: number) => number,
 *   _sw_open_memory: (ptr: number, len: number) => number,
 *   _sw_next_entry: (ctx: number) => number,
 *   _sw_entry_pathname: (ctx: number) => number,
 *   _sw_entry_size: (ctx: number) => number,
 *   _sw_entry_filetype: (ctx: number) => number,
 *   _sw_entry_is_encrypted: (ctx: number) => number,
 *   _sw_read_data: (ctx: number, outPtr: number, maxLen: number) => number,
 *   _sw_skip_data: (ctx: number) => number,
 *   _sw_has_encrypted: (ctx: number) => number,
 *   _sw_error_string: (ctx: number) => number,
 *   _sw_version_details: () => number,
 *   _sw_close: (ctx: number) => void,
 *   _swRead?: ((handle: number, bufPtr: number, maxLen: number, pos: number) => number) | null
 * }} ArchiveModule
 * @typedef {(path: string, from: number, length: number) => Uint8Array | null} SyncFileReader
 */

const AE_IFMT = 0o170000
const AE_IFREG = 0o100000
const READ_CHUNK = 256 << 10
const RECYCLE_AFTER = 64 << 20

/** @type {Promise<ArchiveModule> | null} */
let cached = null
let bytesOut = 0
let activeOps = 0
/** @type {Promise<void>} */
let lockChain = Promise.resolve()

/** @type {(() => Promise<Uint8Array>) | null} */
let customWasmLoader = null
/** @type {SyncFileReader | null} */
let customSyncReader = null

/** Optional override for tests that run the Android bundle inside Node. @param {(() => Promise<Uint8Array>) | null} loader */
export function setWasmBinaryLoader(loader) {
  customWasmLoader = loader
  cached = null
  bytesOut = 0
}

/** Optional synchronous range reader override for Android-bundle tests in Node. @param {SyncFileReader | null} reader */
export function setSyncFileReader(reader) {
  customSyncReader = reader
}

/** Serializes WASM calls so `_swRead` handles and module recycling never race across streams. @template T @param {() => Promise<T>} fn @returns {Promise<T>} */
async function withLock(fn) {
  const prev = lockChain
  /** @type {() => void} */
  let release = () => {}
  lockChain = new Promise((resolve) => { release = resolve })
  await prev
  activeOps++
  try {
    return await fn()
  } finally {
    activeOps--
    release()
  }
}

/** Loads (or recycles) the custom libarchive 3.8.12 WASM module. */
async function loadLibarchive() {
  if (!cached) {
    /** @type {{ instantiateWasm?: (imports: WebAssembly.Imports, receive: (inst: WebAssembly.Instance, mod: WebAssembly.Module) => void) => Record<string, unknown>, locateFile?: () => string }} */
    const opts = {}
    if (customWasmLoader) {
      const binary = (await customWasmLoader()).slice()
      opts.instantiateWasm = (imports, receive) => {
        void WebAssembly.instantiate(binary, imports).then((out) => receive(out.instance, out.module))
        return {}
      }
    } else if ('WorkerGlobalScope' in globalThis || 'window' in globalThis) {
      opts.locateFile = () => '/vendor/shelfworn-archive.wasm'
    }
    cached = /** @type {Promise<ArchiveModule>} */ (createArchiveModule(opts)).catch((error) => {
      cached = null
      throw error
    })
  }
  return cached
}

/** Drops the cached WASM instance once enough bytes have passed through it and no stream is active. @param {number} bytes */
function noteBytes(bytes) {
  bytesOut += bytes
  if (bytesOut >= RECYCLE_AFTER && activeOps <= 1) {
    cached = null
    bytesOut = 0
  }
}

/** Returns the compiled libarchive/liblzma/zlib/bzip2 version string from WASM. */
export async function archiveVersion() {
  const mod = await loadLibarchive()
  return mod.UTF8ToString(mod._sw_version_details())
}

/** Maps libarchive error/encryption flags to Shelfworn's ComicError codes. @param {ArchiveModule} mod @param {number} ctx */
function checkArchiveError(mod, ctx) {
  const hasEnc = mod._sw_has_encrypted(ctx)
  const msg = mod.UTF8ToString(mod._sw_error_string(ctx)) || ''
  if (hasEnc > 0 || /encrypt|passphrase|password/i.test(msg)) fail('encrypted')
  if (/truncated|premature|end of file|short read|damaged/i.test(msg)) fail('truncated')
  if (/crc|checksum|corrupt|bad/i.test(msg)) fail('bad_crc')
  if (msg) fail('invalid_archive')
}

/** Opens a synchronous chunk reader for `path` (Node fd on desktop, sync XHR in Android Web Worker, or test hook). @param {string} path */
function openSyncHandle(path) {
  if (customSyncReader) {
    const reader = customSyncReader
    return {
      /** @param {number} pos @param {number} len */
      read: (pos, len) => reader(path, pos, len),
      close: () => {}
    }
  }
  if (process.platform === 'android') {
    return {
      /** @param {number} pos @param {number} len */
      read(pos, len) {
        const xhr = new XMLHttpRequest()
        xhr.open('GET', `/native/file?${new URLSearchParams({ path, from: String(pos), length: String(len) })}`, false)
        xhr.responseType = 'arraybuffer'
        xhr.send()
        if (xhr.status !== 200 || !(xhr.response instanceof ArrayBuffer)) return null
        return new Uint8Array(xhr.response)
      },
      close: () => {}
    }
  }
  const fd = openSync(path, 'r')
  const scratch = Buffer.allocUnsafe(READ_CHUNK)
  return {
    /** @param {number} pos @param {number} len */
    read(pos, len) {
      const want = Math.min(len, scratch.length)
      const got = readSync(fd, scratch, 0, want, pos)
      return scratch.subarray(0, got)
    },
    close() {
      closeSync(fd)
    }
  }
}

/** Milliseconds of unpacking in a row: whatever else the program does waits for them. */
const AT_ONCE = 12
let since = 0
/** Lets everything else go on, when it has waited for long. */
async function breathe() {
  if (performance.now() - since < AT_ONCE) return
  await new Promise((resolve) => (globalThis.setImmediate ?? setTimeout)(() => resolve(undefined)))
  since = performance.now()
}

/**
 * Counts what is unpacked of an archive, pages or not, and refuses one that holds a lot in very little, or more than a
 * volume may take. Each entry of a tar goes by to reach the next; of a large 7z, only those that are asked for.
 * @param {number} fileSize @param {boolean} tar
 */
function createBudget(fileSize, tar) {
  let total = 0
  return (/** @type {number} */ bytes) => {
    total += bytes
    if (total > (1 << 20) && total > fileSize * LIMITS.ratio) fail('zip_bomb')
    if (total > LIMITS.unpacked && (tar || fileSize <= LIMITS.inline)) fail('archive_too_large')
  }
}

/**
 * Goes past an entry. To skip one of a compressed tar is to unpack it: a piece at a time, so that it can be stopped.
 * @param {ArchiveModule} mod @param {number} ctx @param {boolean} tar @param {(bytes: number) => void} spend
 */
async function passEntry(mod, ctx, tar, spend) {
  if (!tar) {
    spend(Math.max(0, mod._sw_entry_size(ctx)))
    if (mod._sw_skip_data(ctx) >= 0) return
    checkArchiveError(mod, ctx)
    fail('invalid_archive')
  }
  const outPtr = mod._malloc(READ_CHUNK)
  if (!outPtr) fail('invalid_archive')
  try {
    for (;;) {
      const n = mod._sw_read_data(ctx, outPtr, READ_CHUNK)
      if (n === 0) return
      if (n < 0) {
        checkArchiveError(mod, ctx)
        fail('invalid_archive')
      }
      spend(n)
      await breathe()
    }
  } finally {
    mod._free(outPtr)
  }
}

/** Reads the current entry's bytes in 256 KiB chunks, enforcing `most` before allocating full output. @param {ArchiveModule} mod @param {number} ctx @param {number} most @param {number} declaredSize */
async function readCurrentEntry(mod, ctx, most, declaredSize) {
  if (declaredSize > most) fail(most === LIMITS.xml ? 'metadata_too_large' : 'page_too_large')
  const outPtr = mod._malloc(READ_CHUNK)
  if (!outPtr) fail('invalid_archive')
  /** @type {Buffer[]} */
  const chunks = []
  let total = 0
  try {
    for (;;) {
      const n = mod._sw_read_data(ctx, outPtr, READ_CHUNK)
      if (n === 0) break
      if (n < 0) {
        checkArchiveError(mod, ctx)
        fail('invalid_archive')
      }
      total += n
      if (total > most) fail(most === LIMITS.xml ? 'metadata_too_large' : 'page_too_large')
      chunks.push(Buffer.from(mod.HEAPU8.subarray(outPtr, outPtr + n)))
      await breathe()
    }
    const errAfter = mod.UTF8ToString(mod._sw_error_string(ctx)) || ''
    if (errAfter) checkArchiveError(mod, ctx)
    noteBytes(total)
    return chunks.length === 1 ? chunks[0] : Buffer.concat(chunks, total)
  } finally {
    mod._free(outPtr)
  }
}

/** Checks whether an archive entry's POSIX filetype is a regular file. @param {number} filetype */
const isRegularFile = (filetype) => (filetype & AE_IFMT) === AE_IFREG

/** Normalizes an archive entry pathname. @param {ArchiveModule} mod @param {number} ctx */
const entryName = (mod, ctx) => mod.UTF8ToString(mod._sw_entry_pathname(ctx)).replaceAll('\\', '/').replace(/^\.\//, '')

/**
 * Extracts one named entry (or the first regular file when `targetName` is null) from a small in-memory slice
 * (used for non-solid RAR4/RAR5 single-entry slices and tiny solid chains).
 * @param {Uint8Array} bytes @param {string | null} targetName @param {number} most
 * @returns {Promise<Buffer>}
 */
export async function extractFromBuffer(bytes, targetName, most) {
  return withLock(async () => {
    const mod = await loadLibarchive()
    const inPtr = mod._malloc(bytes.byteLength)
    if (!inPtr) fail('invalid_archive')
    let ctx = 0
    try {
      mod.HEAPU8.set(bytes, inPtr)
      ctx = mod._sw_open_memory(inPtr, bytes.byteLength)
      if (!ctx) fail('invalid_archive')
      let seen = 0
      for (;;) {
        const step = mod._sw_next_entry(ctx)
        if (step === 0) break
        if (step < 0) {
          checkArchiveError(mod, ctx)
          fail('invalid_archive')
        }
        if (++seen > LIMITS.entries) fail('too_many_entries')
        if (mod._sw_entry_is_encrypted(ctx)) fail('encrypted')
        const rawName = entryName(mod, ctx)
        if (!isSafePath(rawName)) fail('unsafe_path')
        const ft = mod._sw_entry_filetype(ctx)
        const declaredSize = mod._sw_entry_size(ctx)
        if (isRegularFile(ft) && (targetName === null || rawName === targetName)) {
          if (declaredSize > (1 << 20) && bytes.byteLength > 0 && declaredSize > bytes.byteLength * LIMITS.ratio) fail('zip_bomb')
          return await readCurrentEntry(mod, ctx, most, declaredSize)
        }
        if (mod._sw_skip_data(ctx) < 0) {
          checkArchiveError(mod, ctx)
          fail('invalid_archive')
        }
      }
      checkArchiveError(mod, ctx)
      return fail('page_not_found')
    } catch (error) {
      if (error instanceof ComicError) throw error
      const msg = String(error)
      if (/encrypt|passphrase|password/i.test(msg)) return fail('encrypted')
      if (/truncated|premature|short/i.test(msg)) return fail('truncated')
      if (/crc|checksum|corrupt/i.test(msg)) return fail('bad_crc')
      return fail('invalid_archive')
    } finally {
      if (ctx) mod._sw_close(ctx)
      mod._free(inPtr)
      noteBytes(bytes.byteLength)
    }
  })
}

/**
 * Opens `path` as a streaming libarchive context driven by synchronous 256 KiB chunk reads (never loading the archive whole into RAM).
 * @template T
 * @param {string} path
 * @param {(mod: ArchiveModule, ctx: number, fileSize: number) => Promise<T>} body
 * @returns {Promise<T>}
 */
async function withStream(path, body) {
  const { size } = await stat(path)
  if (!size) fail('invalid_archive')
  return withLock(async () => {
    const mod = await loadLibarchive()
    const handle = openSyncHandle(path)
    let ctx = 0
    mod._swRead = (_id, bufPtr, maxLen, pos) => {
      try {
        const chunk = handle.read(pos, maxLen)
        if (!chunk) return -1
        if (chunk.byteLength > 0) mod.HEAPU8.set(chunk, bufPtr)
        return chunk.byteLength
      } catch {
        return -1
      }
    }
    try {
      ctx = mod._sw_open_stream(1, size)
      if (!ctx) fail('invalid_archive')
      return await body(mod, ctx, size)
    } catch (error) {
      if (error instanceof ComicError) throw error
      const msg = String(error)
      if (/encrypt|passphrase|password/i.test(msg)) return fail('encrypted')
      if (/truncated|premature|short/i.test(msg)) return fail('truncated')
      if (/crc|checksum|corrupt/i.test(msg)) return fail('bad_crc')
      return fail('invalid_archive')
    } finally {
      if (ctx) mod._sw_close(ctx)
      mod._swRead = null
      try { handle.close() } catch { /* ignore */ }
    }
  })
}

/**
 * Streams an archive's headers to list safe page and ComicInfo.xml entries without loading the archive into RAM.
 * @param {string} path @param {boolean} [tar] a compressed one
 * @returns {Promise<{ size: number, entries: { name: string, size: number }[], strangers: number }>}
 */
export async function listStream(path, tar = false) {
  return withStream(path, async (mod, ctx, fileSize) => {
    /** @type {{ name: string, size: number }[]} */
    const entries = []
    let strangers = 0, count = 0
    const spend = createBudget(fileSize, tar)
    for (;;) {
      const step = mod._sw_next_entry(ctx)
      if (step === 0) break
      if (step < 0) {
        checkArchiveError(mod, ctx)
        fail('invalid_archive')
      }
      if (++count > LIMITS.entries) fail('too_many_entries')
      if (mod._sw_entry_is_encrypted(ctx)) fail('encrypted')
      const name = entryName(mod, ctx)
      if (!isSafePath(name)) fail('unsafe_path')
      const ft = mod._sw_entry_filetype(ctx)
      const size = Math.max(0, mod._sw_entry_size(ctx))
      if (isRegularFile(ft)) {
        if ((PICTURE.test(name) || isInfo(name)) && !skipped(name)) {
          if (size > LIMITS.page) fail('page_too_large')
          if (size > (1 << 20) && fileSize > 0 && size > fileSize * LIMITS.ratio) fail('zip_bomb')
          entries.push({ name, size })
        } else if (!name.endsWith('/') && !skipped(name)) {
          strangers++
        }
      }
      await passEntry(mod, ctx, tar, spend)
    }
    const hasEnc = mod._sw_has_encrypted(ctx)
    const msg = mod.UTF8ToString(mod._sw_error_string(ctx)) || ''
    if (hasEnc > 0 || /encrypt|passphrase|password/i.test(msg)) fail('encrypted')
    if (msg && !entries.length) checkArchiveError(mod, ctx)
    if (!entries.length && !strangers && msg) fail('invalid_archive')
    return { size: fileSize, entries, strangers }
  })
}

/**
 * Streams `path` and extracts only `targetName` (stopping as soon as it is read).
 * @param {string} path @param {string} targetName @param {number} most @param {boolean} [tar] a compressed one
 * @returns {Promise<Buffer>}
 */
export async function extractStreamEntry(path, targetName, most, tar = false) {
  return withStream(path, async (mod, ctx, fileSize) => {
    let seen = 0
    const spend = createBudget(fileSize, tar)
    for (;;) {
      const step = mod._sw_next_entry(ctx)
      if (step === 0) break
      if (step < 0) {
        checkArchiveError(mod, ctx)
        fail('invalid_archive')
      }
      if (++seen > LIMITS.entries) fail('too_many_entries')
      if (mod._sw_entry_is_encrypted(ctx)) fail('encrypted')
      const name = entryName(mod, ctx)
      if (!isSafePath(name)) fail('unsafe_path')
      const ft = mod._sw_entry_filetype(ctx)
      const declaredSize = mod._sw_entry_size(ctx)
      if (isRegularFile(ft) && name === targetName) {
        if (declaredSize > (1 << 20) && fileSize > 0 && declaredSize > fileSize * LIMITS.ratio) fail('zip_bomb')
        return readCurrentEntry(mod, ctx, most, declaredSize)
      }
      await passEntry(mod, ctx, tar, spend)
    }
    checkArchiveError(mod, ctx)
    return fail('page_not_found')
  })
}

/**
 * Streams `path` once and hands every wanted entry's bytes to `onEntry`, enforcing per-entry and total unpacked limits.
 * @param {string} path
 * @param {{ tar?: boolean, wanted: Map<string, { slot: string, most: number }>, maxTotalBytes: number, onEntry: (slot: string, bytes: Buffer) => Promise<void>, onProgress?: (p: { done: number, total: number, bytes: number }) => void }} opts
 * @returns {Promise<number>} total unpacked bytes written
 */
export async function unpackStream(path, { tar = false, wanted, maxTotalBytes, onEntry, onProgress }) {
  return withStream(path, async (mod, ctx, fileSize) => {
    let seen = 0, totalWritten = 0, doneCount = 0
    const spend = createBudget(fileSize, tar)
    const totalWanted = wanted.size
    for (;;) {
      const step = mod._sw_next_entry(ctx)
      if (step === 0) break
      if (step < 0) {
        checkArchiveError(mod, ctx)
        fail('invalid_archive')
      }
      if (++seen > LIMITS.entries) fail('too_many_entries')
      if (mod._sw_entry_is_encrypted(ctx)) fail('encrypted')
      const name = entryName(mod, ctx)
      if (!isSafePath(name)) fail('unsafe_path')
      const ft = mod._sw_entry_filetype(ctx)
      const declaredSize = mod._sw_entry_size(ctx)
      const target = isRegularFile(ft) ? wanted.get(name) : undefined
      if (target) {
        if (declaredSize > (1 << 20) && fileSize > 0 && declaredSize > fileSize * LIMITS.ratio) fail('zip_bomb')
        const data = await readCurrentEntry(mod, ctx, target.most, declaredSize)
        totalWritten += data.byteLength
        spend(data.byteLength)
        if (totalWritten > maxTotalBytes) fail('archive_too_large')
        await onEntry(target.slot, data)
        doneCount++
        onProgress?.({ done: doneCount, total: totalWanted, bytes: totalWritten })
      } else await passEntry(mod, ctx, tar, spend)
    }
    const hasEnc = mod._sw_has_encrypted(ctx)
    const msg = mod.UTF8ToString(mod._sw_error_string(ctx)) || ''
    if (hasEnc > 0 || /encrypt|passphrase|password/i.test(msg)) fail('encrypted')
    if (msg && totalWritten === 0) checkArchiveError(mod, ctx)
    return totalWritten
  })
}
