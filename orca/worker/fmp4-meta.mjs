// SPDX-License-Identifier: GPL-3.0-or-later
// Strictly read-only fragmented MP4 (fMP4) duration probe for Node worker
// indexing when mvhd.duration is 0 (as in DASH / fragmented .m4a files).
// Never writes or modifies any file.

import { open } from 'node:fs/promises'

const MAX_BOXES = 8192
const MAX_TOP_BOXES = 32768
const MAX_MOOV_BYTES = 16 * 1024 * 1024
const MAX_MOOF_BYTES = 4 * 1024 * 1024

/** @typedef {{ type: string, from: number, to: number }} Box */

/** @param {Buffer} buf @param {number} [from] @param {number} [to] @returns {Box[]} */
function boxes(buf, from = 0, to = buf.length) {
  /** @type {Box[]} */
  const out = []
  for (let p = from; p + 8 <= to && out.length < MAX_BOXES;) {
    let size = buf.readUInt32BE(p)
    const type = buf.toString('latin1', p + 4, p + 8)
    let head = 8
    if (size === 1) {
      if (p + 16 > to) break
      size = Number(buf.readBigUInt64BE(p + 8))
      head = 16
    } else if (size === 0) {
      size = to - p
    }
    if (size < head || p + size > to) break
    out.push({ type, from: p + head, to: p + size })
    p += size
  }
  return out
}

/** @param {Buffer} buf @param {Box | undefined} box @param {string} path @returns {Box | undefined} */
const inside = (buf, box, path) =>
  path.split('/').reduce((/** @type {Box | undefined} */ at, type) => at && boxes(buf, at.from, at.to).find((c) => c.type === type), box)

/** @param {import('node:fs/promises').FileHandle} handle @param {number} pos @param {number} len @param {number} total */
async function readRange(handle, pos, len, total) {
  const take = Math.max(0, Math.min(len, total - pos))
  if (!take) return Buffer.alloc(0)
  const buf = Buffer.alloc(take)
  const { bytesRead } = await handle.read(buf, 0, take, pos)
  return buf.subarray(0, bytesRead)
}

/**
 * Probe the duration in seconds of a fragmented MP4 (.m4a/.mp4) file read-only.
 * Checks mvex/mehd -> sidx -> sum of moof/traf/trun durations.
 * Returns null if not a valid fMP4 or duration cannot be determined.
 * @param {string} filePath
 * @returns {Promise<number | null>}
 */
export async function probeFmp4DurationSeconds(filePath) {
  const handle = await open(filePath, 'r')
  try {
    const info = await handle.stat()
    const total = info.size
    if (total < 24) return null
    const magic = await readRange(handle, 0, 12, total)
    if (magic.length < 12 || magic.toString('latin1', 4, 8) !== 'ftyp') return null

    let mvhdScale = 0
    let mehdDuration = 0
    let audioTrackId = 0
    let mdhdScale = 0
    let trexDefaultDuration = 0
    let sidxSeconds = 0
    let moofDurationTicks = 0

    for (let at = 0, n = 0; at + 8 <= total && n < MAX_TOP_BOXES; n++) {
      const h = await readRange(handle, at, 16, total)
      if (h.length < 8) break
      const type = h.toString('latin1', 4, 8)
      let size = h.readUInt32BE(0)
      let head = 8
      if (size === 1) {
        if (h.length < 16) break
        size = Number(h.readBigUInt64BE(8))
        head = 16
      } else if (size === 0) {
        size = total - at
      }
      if (size < head || at + size > total) break

      if (type === 'moov' && size <= MAX_MOOV_BYTES) {
        const b = await readRange(handle, at, size, total)
        const [moov] = boxes(b)
        if (moov) {
          const mvhd = inside(b, moov, 'mvhd')
          if (mvhd && mvhd.to - mvhd.from >= 24) {
            const long = b[mvhd.from] === 1
            mvhdScale = b.readUInt32BE(mvhd.from + (long ? 20 : 12))
          }
          const mehd = inside(b, moov, 'mvex/mehd')
          if (mehd && mehd.to - mehd.from >= 8) {
            mehdDuration = b[mehd.from] === 1 && mehd.to - mehd.from >= 12
              ? Number(b.readBigUInt64BE(mehd.from + 4))
              : b.readUInt32BE(mehd.from + 4)
            if (mvhdScale > 0 && mehdDuration > 0) return mehdDuration / mvhdScale
          }
          const mvex = boxes(b, moov.from, moov.to).find((c) => c.type === 'mvex')
          /** @type {Map<number, number>} */
          const trexByTrack = new Map()
          if (mvex) {
            for (const trex of boxes(b, mvex.from, mvex.to).filter((c) => c.type === 'trex')) {
              if (trex.to - trex.from >= 20) {
                trexByTrack.set(b.readUInt32BE(trex.from + 4), b.readUInt32BE(trex.from + 12))
              }
            }
          }
          for (const trak of boxes(b, moov.from, moov.to).filter((c) => c.type === 'trak')) {
            const stsd = inside(b, trak, 'mdia/minf/stbl/stsd')
            if (!stsd || stsd.to - stsd.from < 16) continue
            const kind = b.toString('latin1', stsd.from + 12, stsd.from + 16)
            if (kind !== 'mp4a' && kind !== 'alac') continue
            const tkhd = inside(b, trak, 'tkhd')
            const mdhd = inside(b, trak, 'mdia/mdhd')
            audioTrackId = tkhd && tkhd.to - tkhd.from >= 24
              ? (b[tkhd.from] === 1 ? b.readUInt32BE(tkhd.from + 20) : b.readUInt32BE(tkhd.from + 12))
              : 1
            mdhdScale = mdhd && mdhd.to - mdhd.from >= 24
              ? (b[mdhd.from] === 1 ? b.readUInt32BE(mdhd.from + 20) : b.readUInt32BE(mdhd.from + 12))
              : 0
            trexDefaultDuration = trexByTrack.get(audioTrackId) ?? 0
            break
          }
        }
      } else if (type === 'sidx' && size <= MAX_MOOF_BYTES) {
        const b = await readRange(handle, at + head, size - head, total)
        if (b.length >= 20) {
          const ver = b[0]
          const refTrack = b.readUInt32BE(4)
          const timescale = b.readUInt32BE(8)
          const headerLen = ver === 1 ? 28 : 20
          if ((!audioTrackId || refTrack === audioTrackId) && timescale > 0 && b.length >= headerLen + 4) {
            const refCount = b.readUInt16BE(headerLen + 2)
            let p = headerLen + 4
            let ticks = 0
            for (let i = 0; i < refCount && p + 12 <= b.length; i++, p += 12) {
              ticks += b.readUInt32BE(p + 4)
            }
            if (ticks > 0) sidxSeconds += ticks / timescale
          }
        }
      } else if (type === 'moof' && audioTrackId && mdhdScale > 0 && size <= MAX_MOOF_BYTES) {
        const b = await readRange(handle, at, size, total)
        const [moof] = boxes(b)
        if (moof) {
          for (const traf of boxes(b, moof.from, moof.to).filter((c) => c.type === 'traf')) {
            const trafBoxes = boxes(b, traf.from, traf.to)
            const tfhd = trafBoxes.find((c) => c.type === 'tfhd')
            if (!tfhd || tfhd.to - tfhd.from < 8) continue
            const tfhdTrack = b.readUInt32BE(tfhd.from + 4)
            if (tfhdTrack !== audioTrackId) continue
            const tfhdFlags = (b[tfhd.from + 1] << 16) | (b[tfhd.from + 2] << 8) | b[tfhd.from + 3]
            let p = tfhd.from + 8
            let defDur = trexDefaultDuration
            if (tfhdFlags & 0x000001) p += 8
            if (tfhdFlags & 0x000002) p += 4
            if (tfhdFlags & 0x000008) {
              if (p + 4 <= tfhd.to) defDur = b.readUInt32BE(p)
              p += 4
            }
            for (const trun of trafBoxes.filter((c) => c.type === 'trun')) {
              if (trun.to - trun.from < 8) continue
              const tFlags = (b[trun.from + 1] << 16) | (b[trun.from + 2] << 8) | b[trun.from + 3]
              const count = b.readUInt32BE(trun.from + 4)
              if (count > 16_777_216) return null
              if (!(tFlags & 0x000100)) {
                moofDurationTicks += count * defDur
              } else {
                let tp = trun.from + 8
                if (tFlags & 0x000001) tp += 4
                if (tFlags & 0x000004) tp += 4
                const step = 4 + (tFlags & 0x000200 ? 4 : 0) + (tFlags & 0x000400 ? 4 : 0) + (tFlags & 0x000800 ? 4 : 0)
                for (let i = 0; i < count && tp + 4 <= trun.to; i++, tp += step) {
                  moofDurationTicks += b.readUInt32BE(tp)
                }
              }
            }
          }
        }
      }

      at += size
    }

    if (moofDurationTicks > 0 && mdhdScale > 0) return moofDurationTicks / mdhdScale
    if (sidxSeconds > 0) return sidxSeconds
    return null
  } catch {
    return null
  } finally {
    await handle.close()
  }
}
