// CBR (RAR4 and RAR5, non-solid and solid) reader.
// Scans headers strictly by ranges (a few KB per book), extracts non-solid pages by slicing only that single
// compressed entry into Shelfworn's streaming libarchive 3.8.12 WASM, and streams large solid volumes once into a bounded temp cache.
import { open, stat } from 'node:fs/promises'
import { decodeName, fail, isInfo, isSafePath, LIMITS, ordered, PICTURE, range, skipped } from './common.mjs'
import { assertFits, hasCachedArchive, readUnpacked, SOLID_INLINE_LIMIT } from './unpack-cache.mjs'
import { extractFromBuffer } from './wasm-archive.mjs'

const RAR4_SIG = Buffer.from([0x52, 0x61, 0x72, 0x21, 0x1a, 0x07, 0x00])
const RAR5_SIG = Buffer.from([0x52, 0x61, 0x72, 0x21, 0x1a, 0x07, 0x01, 0x00])
const RAR5_END = Buffer.from([0x1d, 0x77, 0x56, 0x51, 0x03, 0x05, 0x04, 0x00])
const RAR4_END = Buffer.from([0xc4, 0x3d, 0x7b, 0x00, 0x40, 0x07, 0x00])

/** @typedef {{ name: string, pos: number, len: number, packed: number, unpacked: number, solid: boolean, index: number }} RarEntry */
/** @typedef {{ version: 4 | 5, archiveSolid: boolean, mainBlock: { pos: number, len: number }, endBlock: { pos: number, len: number } | null, entries: RarEntry[], allFiles: { pos: number, len: number, solid: boolean }[], strangers: number }} RarScan */

/** Whether `head` begins with a RAR4 or RAR5 signature. @param {Buffer} head */
export const looksRar = (head) =>
  (head.length >= 8 && head.subarray(0, 8).equals(RAR5_SIG)) ||
  (head.length >= 7 && head.subarray(0, 7).equals(RAR4_SIG))

/** Reads a RAR5 variable-length unsigned integer (up to 53-bit safe integer). @param {Buffer} buf @param {number} off */
function readVint(buf, off) {
  let val = 0n, shift = 0n, pos = off
  while (pos < buf.length && shift < 63n) {
    const b = buf[pos++]
    val |= BigInt(b & 0x7f) << shift
    if ((b & 0x80) === 0) return { val: Number(val), next: pos }
    shift += 7n
  }
  fail('invalid_archive')
}

/** Scans RAR5 headers by seeking past each compressed data payload. @param {import('node:fs/promises').FileHandle} fh @param {number} size @returns {Promise<RarScan>} */
async function scanRar5(fh, size) {
  let pos = 8, count = 0, strangers = 0, archiveSolid = false
  /** @type {{ pos: number, len: number } | null} */
  let mainBlock = null
  /** @type {{ pos: number, len: number } | null} */
  let endBlock = null
  /** @type {RarEntry[]} */
  const entries = []
  /** @type {{ pos: number, len: number, solid: boolean }[]} */
  const allFiles = []

  while (pos + 7 <= size) {
    if (++count > LIMITS.entries) fail('too_many_entries') // of any kind: each has to be read to reach the next
    const probeLen = Math.min(512, size - pos)
    const probe = await range(fh, pos, probeLen)
    const hs = readVint(probe, 4)
    if (hs.val <= 0 || hs.val > (2 << 20)) fail('invalid_archive')
    const headEnd = hs.next + hs.val
    if (pos + headEnd > size) fail('truncated')
    const hdr = headEnd <= probe.length ? probe : await range(fh, pos, headEnd)
    let p = hs.next
    const hType = readVint(hdr, p); p = hType.next
    const hFlags = readVint(hdr, p); p = hFlags.next
    let extraSize = 0, dataSize = 0
    if (hFlags.val & 0x0001) {
      const ex = readVint(hdr, p); extraSize = ex.val; p = ex.next
    }
    if (hFlags.val & 0x0002) {
      const ds = readVint(hdr, p); dataSize = ds.val; p = ds.next
    }
    const blockLen = headEnd + dataSize
    if (blockLen <= 0 || pos + blockLen > size) fail('truncated')

    if (hType.val === 4) fail('encrypted') // Archive encryption header
    if (hType.val === 1) {
      const aFlags = readVint(hdr, p)
      if (aFlags.val & 0x0001) fail('unsupported_archive') // Multi-volume
      archiveSolid = Boolean(aFlags.val & 0x0004)
      mainBlock = { pos, len: blockLen }
    } else if (hType.val === 2) {
      if (hFlags.val & 0x0008 || hFlags.val & 0x0010) fail('unsupported_archive') // Split before/after
      const fFlags = readVint(hdr, p); p = fFlags.next
      const unpSize = readVint(hdr, p); p = unpSize.next
      p = readVint(hdr, p).next // attributes
      if (fFlags.val & 0x0002) p += 4 // mtime
      if (fFlags.val & 0x0004) p += 4 // data CRC32
      const compInfo = readVint(hdr, p); p = compInfo.next
      p = readVint(hdr, p).next // host OS
      const nameLen = readVint(hdr, p); p = nameLen.next
      if (nameLen.val <= 0 || p + nameLen.val > headEnd) fail('invalid_archive')
      const name = hdr.subarray(p, p + nameLen.val).toString('utf8').replaceAll('\\', '/').replace(/^\.\//, '')
      p += nameLen.val

      // Inspect extra area for file encryption record (type 0x01) or redirection/symlink (type 0x05)
      let isSymlink = false
      const extraEnd = Math.min(headEnd, p + extraSize)
      while (extraSize > 0 && p < extraEnd) {
        const recSize = readVint(hdr, p); p = recSize.next
        const recEnd = p + recSize.val
        if (recEnd > extraEnd) break
        const recType = readVint(hdr, p)
        if (recType.val === 0x01) fail('encrypted')
        if (recType.val === 0x05) isSymlink = true
        p = recEnd
      }

      if (!isSafePath(name)) fail('unsafe_path')
      const isDir = Boolean(fFlags.val & 0x0001)
      const solid = Boolean(compInfo.val & 0x0040)
      const fileIndex = allFiles.length
      if (!isDir && !isSymlink) {
        allFiles.push({ pos, len: blockLen, solid })
        if ((PICTURE.test(name) || isInfo(name)) && !skipped(name)) {
          if (dataSize > LIMITS.page || unpSize.val > LIMITS.page) fail('page_too_large')
          if (unpSize.val > (1 << 20) && dataSize > 0 && unpSize.val > dataSize * LIMITS.ratio) fail('zip_bomb')
          entries.push({ name, pos, len: blockLen, packed: dataSize, unpacked: unpSize.val, solid, index: fileIndex })
        } else if (!name.endsWith('/') && !skipped(name)) {
          strangers++
        }
      }
    } else if (hType.val === 5) {
      endBlock = { pos, len: blockLen }
      break
    }
    pos += blockLen
  }
  if (!mainBlock) fail('invalid_archive')
  return { version: 5, archiveSolid, mainBlock, endBlock, entries, allFiles, strangers }
}

/** Scans RAR4 headers by seeking past each compressed data payload. @param {import('node:fs/promises').FileHandle} fh @param {number} size @returns {Promise<RarScan>} */
async function scanRar4(fh, size) {
  let pos = 7, count = 0, strangers = 0, archiveSolid = false
  /** @type {{ pos: number, len: number } | null} */
  let mainBlock = null
  /** @type {{ pos: number, len: number } | null} */
  let endBlock = null
  /** @type {RarEntry[]} */
  const entries = []
  /** @type {{ pos: number, len: number, solid: boolean }[]} */
  const allFiles = []

  while (pos + 7 <= size) {
    if (++count > LIMITS.entries) fail('too_many_entries') // of any kind: each has to be read to reach the next
    const probeLen = Math.min(512, size - pos)
    const probe = await range(fh, pos, probeLen)
    const hType = probe[2]
    const hFlags = probe.readUInt16LE(3)
    const hSize = probe.readUInt16LE(5)
    if (hSize < 7 || pos + hSize > size) fail('truncated')
    const hdr = hSize <= probe.length ? probe : await range(fh, pos, hSize)
    let addSize = (hFlags & 0x8000) || hType === 0x74 ? hdr.readUInt32LE(7) : 0

    if (hType === 0x73) {
      if (hFlags & 0x0080) fail('encrypted') // MHD_PASSWORD (encrypted headers)
      if (hFlags & 0x0001) fail('unsupported_archive') // MHD_VOLUME (multi-volume)
      archiveSolid = Boolean(hFlags & 0x0008)
      mainBlock = { pos, len: hSize }
    } else if (hType === 0x74) {
      if (hSize < 32) fail('invalid_archive')
      if (hFlags & 0x0004) fail('encrypted') // LHD_PASSWORD
      if (hFlags & 0x0001 || hFlags & 0x0002) fail('unsupported_archive') // LHD_SPLIT_BEFORE / AFTER
      let packSize = hdr.readUInt32LE(7)
      let unpSize = hdr.readUInt32LE(11)
      const nameSize = hdr.readUInt16LE(26)
      let nameOff = 32
      if (hFlags & 0x0100) {
        if (hSize < 40) fail('invalid_archive')
        packSize += hdr.readUInt32LE(32) * 2 ** 32
        unpSize += hdr.readUInt32LE(36) * 2 ** 32
        nameOff = 40
      }
      addSize = packSize
      if (pos + hSize + packSize > size) fail('truncated')
      if (nameOff + nameSize > hSize) fail('invalid_archive')
      const rawName = hdr.subarray(nameOff, nameOff + nameSize)
      // In RAR4 with LHD_UNICODE (0x0200), a zero byte separates ASCII fallback from encoded Unicode.
      const nul = (hFlags & 0x0200) ? rawName.indexOf(0) : -1
      const name = decodeName(nul >= 0 ? rawName.subarray(0, nul) : rawName, false).replaceAll('\\', '/').replace(/^\.\//, '')
      if (!isSafePath(name)) fail('unsafe_path')

      const isDir = (hFlags & 0x00e0) === 0x00e0
      const solid = Boolean(hFlags & 0x0010)
      const fileIndex = allFiles.length
      if (!isDir) {
        allFiles.push({ pos, len: hSize + packSize, solid })
        if ((PICTURE.test(name) || isInfo(name)) && !skipped(name)) {
          if (packSize > LIMITS.page || unpSize > LIMITS.page) fail('page_too_large')
          if (unpSize > (1 << 20) && packSize > 0 && unpSize > packSize * LIMITS.ratio) fail('zip_bomb')
          entries.push({ name, pos, len: hSize + packSize, packed: packSize, unpacked: unpSize, solid, index: fileIndex })
        } else if (!name.endsWith('/') && !skipped(name)) {
          strangers++
        }
      }
    } else if (hType === 0x7b) {
      endBlock = { pos, len: hSize }
      break
    }
    pos += hSize + addSize
  }
  if (!mainBlock) fail('invalid_archive')
  return { version: 4, archiveSolid, mainBlock, endBlock, entries, allFiles, strangers }
}

/**
 * Opens a CBR (RAR4 or RAR5, solid or non-solid).
 * @param {string} path
 * @returns {Promise<import('./common.mjs').BookSource>}
 */
export async function openRar(path) {
  const fh = await open(path, 'r')
  /** @type {RarScan} */
  let scan
  try {
    const { size } = await fh.stat()
    if (size < 14) fail('invalid_archive')
    const head = await range(fh, 0, Math.min(size, 8))
    if (head.length >= 8 && head.subarray(0, 8).equals(RAR5_SIG)) scan = await scanRar5(fh, size)
    else if (head.length >= 7 && head.subarray(0, 7).equals(RAR4_SIG)) scan = await scanRar4(fh, size)
    else fail('invalid_archive')
  } finally {
    await fh.close()
  }

  const infoStat = await stat(path)
  const sorted = scan.entries.sort(ordered)
  const pages = sorted.filter((e) => PICTURE.test(e.name))
  if (!pages.length) fail('no_pages')
  const info = sorted.filter((e) => isInfo(e.name)).sort((a, b) => a.name.split('/').length - b.name.split('/').length)[0]

  /** @type {Map<string, { slot: string, most: number }>} */
  const wanted = new Map()
  pages.forEach((p, idx) => wanted.set(p.name, { slot: `p${idx}`, most: LIMITS.page }))
  if (info) wanted.set(info.name, { slot: 'meta', most: LIMITS.xml })
  /** @type {import('./unpack-cache.mjs').Unpackable} */
  const volume = { path, size: infoStat.size, mtime: infoStat.mtimeMs, wanted, total: pages.reduce((s, p) => s + p.unpacked, 0) + (info?.unpacked ?? 0) }

  let reset = scan.allFiles[0].pos
  /** Where the files each one is unpacked after begin: at itself, unless it is solid. */
  const starts = scan.allFiles.map((file) => (reset = file.solid ? reset : file.pos))
  const spanOf = (/** @type {RarEntry} */ entry) => entry.pos + entry.len - starts[entry.index]
  if (pages.some((page) => page.solid && spanOf(page) > SOLID_INLINE_LIMIT)) assertFits(volume)

  /** Extracts one entry by slicing ONLY that entry (non-solid), small solid chain, or bounded streaming temp cache. @param {RarEntry} entry @param {string} slot @param {number} most */
  async function readEntry(entry, slot, most) {
    if (entry.unpacked > most) fail(most === LIMITS.xml ? 'metadata_too_large' : 'page_too_large')
    if (entry.solid && await hasCachedArchive(path, infoStat.size, infoStat.mtimeMs)) return readUnpacked(volume, slot, most)
    const file = await open(path, 'r')
    try {
      const sig = scan.version === 5 ? RAR5_SIG : RAR4_SIG
      const mainBuf = await range(file, scan.mainBlock.pos, scan.mainBlock.len)
      const endBuf = scan.endBlock ? await range(file, scan.endBlock.pos, scan.endBlock.len) : (scan.version === 5 ? RAR5_END : RAR4_END)

      if (!entry.solid) {
        // Self-contained entry: read ONLY this single entry's bytes from disk!
        const entryBuf = await range(file, entry.pos, entry.len)
        const slice = Buffer.concat([sig, mainBuf, entryBuf, endBuf])
        return await extractFromBuffer(slice, null, most)
      }

      // Solid entry: from the nearest non-solid reset entry (or entry 0).
      if (spanOf(entry) > SOLID_INLINE_LIMIT) return await readUnpacked(volume, slot, most)
      const spanBuf = await range(file, starts[entry.index], spanOf(entry))
      const slice = Buffer.concat([sig, mainBuf, spanBuf, endBuf])
      return await extractFromBuffer(slice, entry.name, most)
    } finally {
      await file.close()
    }
  }

  return {
    format: 'cbr',
    mode: 'pages',
    pages: pages.length,
    strangers: scan.strangers,
    async page(number) {
      if (!Number.isInteger(number) || number < 0 || number >= pages.length) fail('page_not_found')
      return readEntry(pages[number], `p${number}`, LIMITS.page)
    },
    metadata: async () => (info ? readEntry(info, 'meta', LIMITS.xml) : null)
  }
}
