// CB7 (7-Zip) reader: validates the 32-byte 7z header by range first, then extracts safely via libarchive-wasm.
import { open } from 'node:fs/promises'
import { crc32, fail, range } from './common.mjs'
import { canDiskCache, openViaDiskCache } from './unpack-cache.mjs'
import { openWasmArchive, solidMemoryLimit } from './wasm-archive.mjs'

const SEVENZ_SIG = Buffer.from([0x37, 0x7a, 0xbc, 0xaf, 0x27, 0x1c])

/** Whether `head` starts with the 6-byte 7z signature. @param {Buffer} head */
export const looksSevenZ = (head) => head.length >= 6 && head.subarray(0, 6).equals(SEVENZ_SIG)

/**
 * Validates the 32-byte 7z start header before reading the archive into libarchive-wasm.
 * @param {string} path
 * @returns {Promise<import('./common.mjs').BookSource>}
 */
export async function openSevenZ(path) {
  const fh = await open(path, 'r')
  let archiveSize = 0
  try {
    const { size } = await fh.stat()
    archiveSize = size
    if (size < 32) fail('invalid_archive')
    const head = await range(fh, 0, 32)
    if (!looksSevenZ(head)) fail('invalid_archive')
    const startHeaderCrc = head.readUInt32LE(8)
    if (crc32(head.subarray(12, 32)) !== startHeaderCrc) fail('bad_crc')
    const nextOffset = Number(head.readBigUInt64LE(12))
    const nextSize = Number(head.readBigUInt64LE(20))
    if (!Number.isSafeInteger(nextOffset) || !Number.isSafeInteger(nextSize) || 32 + nextOffset + nextSize > size) fail('truncated')
  } finally {
    await fh.close()
  }
  if (archiveSize > solidMemoryLimit()) {
    if (await canDiskCache('cb7')) return openViaDiskCache(path, 'cb7')
    fail('archive_too_large')
  }
  return openWasmArchive(path, 'cb7')
}
