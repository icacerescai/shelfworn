// CB7 (7-Zip) reader: validates the 32-byte 7z header by range first, then streams safely via Shelfworn's libarchive 3.8.12 WASM.
import { open } from 'node:fs/promises'
import { crc32, fail, range } from './common.mjs'
import { openWasmArchive } from './unpack-cache.mjs'

const SEVENZ_SIG = Buffer.from([0x37, 0x7a, 0xbc, 0xaf, 0x27, 0x1c])

/** Whether `head` starts with the 6-byte 7z signature. @param {Buffer} head */
export const looksSevenZ = (head) => head.length >= 6 && head.subarray(0, 6).equals(SEVENZ_SIG)

/**
 * Validates the 32-byte 7z start header before opening the archive via streaming libarchive WASM.
 * @param {string} path
 * @returns {Promise<import('./common.mjs').BookSource>}
 */
export async function openSevenZ(path) {
  const fh = await open(path, 'r')
  try {
    const { size } = await fh.stat()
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
  return openWasmArchive(path, 'cb7')
}
