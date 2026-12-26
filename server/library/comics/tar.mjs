// CBT (TAR) reader: pure JavaScript, read strictly by ranges, supporting POSIX/USTAR, GNU LongName and PAX headers.
import { open } from 'node:fs/promises'
import { decodeName, fail, isInfo, isSafePath, LIMITS, ordered, PICTURE, range, skipped } from './common.mjs'
import { openWasmArchive } from './wasm-archive.mjs'

/** @typedef {{ name: string, offset: number, size: number }} TarEntry */

/** Checks whether a 512-byte header block is all zeros. @param {Buffer} block */
const isZeroBlock = (block) => block.every((b) => b === 0)

/** Verifies the tar header checksum (unsigned or signed). @param {Buffer} block */
function validChecksum(block) {
  const field = block.toString('latin1', 148, 156).replace(/\0.*$/, '').trim()
  if (!/^[0-7]+$/.test(field)) return false
  const expected = parseInt(field, 8)
  let unsigned = 0, signed = 0
  for (let i = 0; i < 512; i++) {
    const b = i >= 148 && i < 156 ? 32 : block[i]
    unsigned += b
    signed += b > 127 ? b - 256 : b
  }
  return expected === unsigned || expected === signed
}

/** Parses an octal or GNU base-256 numeric header field. @param {Buffer} block @param {number} from @param {number} len */
function parseSize(block, from, len) {
  if (block[from] & 0x80) {
    let v = 0n
    for (let i = from + 1; i < from + len; i++) v = (v << 8n) | BigInt(block[i])
    return Number(v)
  }
  const text = block.toString('latin1', from, from + len).replace(/\0.*$/, '').trim()
  if (!text) return 0
  if (!/^[0-7]+$/.test(text)) fail('invalid_tar')
  return parseInt(text, 8)
}

/** Extracts `path` and `size` records from a PAX extended header payload. @param {Buffer} data */
function parsePax(data) {
  const text = data.toString('utf8')
  /** @type {{ path?: string, size?: number }} */
  const out = {}
  let at = 0
  while (at < text.length) {
    const space = text.indexOf(' ', at)
    if (space <= at) break
    const recLen = Number(text.slice(at, space))
    if (!Number.isInteger(recLen) || recLen <= 0) break
    const rec = text.slice(space + 1, at + recLen).replace(/\n$/, '')
    const eq = rec.indexOf('=')
    if (eq > 0) {
      const k = rec.slice(0, eq), v = rec.slice(eq + 1)
      if (k === 'path') out.path = v
      else if (k === 'size' && /^\d+$/.test(v)) out.size = Number(v)
    }
    at += recLen
  }
  return out
}

/** Whether `head` looks like a compressed stream wrapping a tar (gzip, bzip2, xz, zstd). @param {Buffer} head */
const isCompressed = (head) =>
  (head.length >= 2 && head[0] === 0x1f && head[1] === 0x8b) ||
  (head.length >= 3 && head[0] === 0x42 && head[1] === 0x5a && head[2] === 0x68) ||
  (head.length >= 6 && head[0] === 0xfd && head[1] === 0x37 && head[2] === 0x7a && head[3] === 0x58 && head[4] === 0x5a && head[5] === 0x00) ||
  (head.length >= 4 && head[0] === 0x28 && head[1] === 0xb5 && head[2] === 0x2f && head[3] === 0xfd)

/** Whether a 512-byte head looks like a tar archive header. @param {Buffer} head */
export function looksTar(head) {
  if (head.length >= 263 && (head.toString('latin1', 257, 262) === 'ustar' || head.toString('latin1', 257, 263) === 'ustar ')) return true
  if (head.length >= 512 && !isZeroBlock(head.subarray(0, 512)) && validChecksum(head.subarray(0, 512))) return true
  return false
}

/**
 * Opens a CBT (uncompressed TAR by ranges, or compressed TAR via libarchive-wasm).
 * @param {string} path
 * @returns {Promise<import('./common.mjs').BookSource>}
 */
export async function openTar(path) {
  const file = await open(path, 'r')
  /** @type {TarEntry[]} */
  const found = []
  let strangers = 0
  try {
    const { size } = await file.stat()
    if (size < 2) fail('invalid_tar')
    const first = await range(file, 0, Math.min(size, 512))
    if (isCompressed(first)) {
      await file.close()
      return openWasmArchive(path, 'cbt')
    }
    if (size < 512) fail('invalid_tar')
    let pos = 0, count = 0, validBlocks = 0
    /** @type {string | null} */
    let gnuLongName = null
    /** @type {{ path?: string, size?: number } | null} */
    let paxNext = null
    /** @type {{ path?: string, size?: number }} */
    const paxGlobal = {}

    while (pos + 512 <= size) {
      const hdr = pos === 0 ? first : await range(file, pos, 512)
      pos += 512
      if (isZeroBlock(hdr)) break
      if (!validChecksum(hdr)) fail('invalid_tar')
      validBlocks++
      if (++count > LIMITS.entries) fail('too_many_entries')

      const typeflag = String.fromCharCode(hdr[156])
      const rawSize = parseSize(hdr, 124, 12)
      const entrySize = paxNext?.size ?? paxGlobal.size ?? rawSize
      if (!Number.isSafeInteger(entrySize) || entrySize < 0) fail('invalid_tar')
      const padded = Math.ceil(entrySize / 512) * 512
      if (pos + entrySize > size) fail('truncated')

      if (typeflag === 'L') {
        if (entrySize > 65536) fail('invalid_tar')
        const raw = await range(file, pos, entrySize)
        const nul = raw.indexOf(0)
        gnuLongName = decodeName(nul >= 0 ? raw.subarray(0, nul) : raw, false)
        pos += padded
        continue
      }
      if (typeflag === 'x' || typeflag === 'g') {
        if (entrySize > 65536) fail('invalid_tar')
        const pax = parsePax(await range(file, pos, entrySize))
        if (typeflag === 'x') paxNext = pax
        else Object.assign(paxGlobal, pax)
        pos += padded
        continue
      }

      const rawName = hdr.subarray(0, 100)
      const nameEnd = rawName.indexOf(0)
      const baseName = decodeName(nameEnd >= 0 ? rawName.subarray(0, nameEnd) : rawName, false)
      const rawPrefix = hdr.subarray(345, 500)
      const prefixEnd = rawPrefix.indexOf(0)
      const prefix = hdr.toString('latin1', 257, 262) === 'ustar' ? decodeName(prefixEnd >= 0 ? rawPrefix.subarray(0, prefixEnd) : rawPrefix, false) : ''
      const rawPath = (paxNext?.path ?? gnuLongName ?? (prefix ? `${prefix}/${baseName}` : baseName)).replaceAll('\\', '/').replace(/^\.\//, '')
      gnuLongName = null
      paxNext = null

      if (!isSafePath(rawPath)) fail('unsafe_path')
      const isFile = typeflag === '0' || typeflag === '\0'
      if (isFile && (PICTURE.test(rawPath) || isInfo(rawPath)) && !skipped(rawPath)) {
        if (entrySize > LIMITS.page) fail('page_too_large')
        found.push({ name: rawPath, offset: pos, size: entrySize })
      } else if (isFile && !rawPath.endsWith('/') && !skipped(rawPath)) {
        strangers++
      }
      pos += padded
    }
    if (!validBlocks) fail('invalid_tar')
  } finally {
    await file.close().catch(() => {})
  }

  const entries = found.sort(ordered)
  const pages = entries.filter((e) => PICTURE.test(e.name))
  if (!pages.length) fail('no_pages')
  const info = entries.filter((e) => isInfo(e.name)).sort((a, b) => a.name.split('/').length - b.name.split('/').length)[0]

  /** @param {TarEntry} entry @param {number} most */
  async function readEntry(entry, most) {
    if (entry.size > most) fail(most === LIMITS.xml ? 'metadata_too_large' : 'page_too_large')
    const fh = await open(path, 'r')
    try {
      return await range(fh, entry.offset, entry.size)
    } finally {
      await fh.close()
    }
  }

  return {
    format: 'cbt',
    mode: 'pages',
    pages: pages.length,
    strangers,
    async page(number) {
      if (!Number.isInteger(number) || number < 0 || number >= pages.length) fail('page_not_found')
      return readEntry(pages[number], LIMITS.page)
    },
    metadata: async () => (info ? readEntry(info, LIMITS.xml) : null)
  }
}
