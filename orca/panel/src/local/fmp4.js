// SPDX-License-Identifier: GPL-3.0-or-later
// Read-only fragmented MP4 (fMP4: moov+mvex + moof/mdat) audio reader for
// Shelfworn's Orca feeder worker, delegating standard MP4 (.m4a) files directly
// to upstream src/sounds/mp4.js. Supports random-access seeking and audible
// forward/reverse scratching through src/players/reel.js AudioWorklet.

import { alacConfig, alacDecoder } from '../../../../src/sounds/alac.js'
import { text, view, whole } from '../../../../src/sounds/bytes.js'
import { openMp4 as upstreamOpenMp4 } from '../../../../src/sounds/mp4.js'

const PIECE = 1 << 20
const TABLES = 128 << 20
const MAX_MOOF = 16 << 20
const PACKET = 16 << 20
const SAMPLES = 1 << 16
const PACKETS = 1 << 24
const TOGETHER = 4096
const BOXES = 8192
const MAX_TOP_BOXES = 32768
const RATES = [96000, 88200, 64000, 48000, 44100, 32000, 24000, 22050, 16000, 12000, 11025, 8000, 7350]

/** @typedef {{ type: string, from: number, to: number }} Box */
/** @typedef {{ defaultDuration: number, defaultSize: number }} TrexDefaults */
/** @typedef {{ offset: number, size: number, duration: number }} FragmentSample */

/** @param {Uint8Array} b @param {number} from @param {number} to @returns {Box[]} */
function boxes(b, from, to) {
  const v = view(b)
  const out = []
  for (let p = from; p + 8 <= to && out.length < BOXES;) {
    const long = v.getUint32(p) === 1
    if (long && p + 16 > to) break
    const size = long ? Number(v.getBigUint64(p + 8)) : v.getUint32(p) || to - p
    if (size < (long ? 16 : 8) || p + size > to) break
    out.push({ type: text(b, p + 4, p + 8), from: p + (long ? 16 : 8), to: p + size })
    p += size
  }
  return out
}

/** @param {Uint8Array} b @param {Box | undefined} box @param {string} path @returns {Box | undefined} */
const inside = (b, box, path) =>
  path.split('/').reduce((/** @type {Box | undefined} */ at, type) => at && boxes(b, at.from, at.to).find((x) => x.type === type), box)

/** @param {Uint8Array<ArrayBuffer>} b an `esds` payload */
function aacConfig(b) {
  let p = 4
  const tag = () => {
    if (p >= b.length) throw new Error('unreadable')
    const id = b[p++]
    let size = 0
    for (let more = 128, n = 0; more;) {
      if (p >= b.length || n >= 4) throw new Error('unreadable')
      more = b[p] & 128
      size = size * 128 + (b[p++] & 127)
      n++
    }
    return { id, size }
  }
  tag()
  if (p + 3 > b.length) throw new Error('unreadable')
  const flags = b[p + 2]
  if (flags & 64) {
    if (p + 4 > b.length) throw new Error('unreadable')
  }
  p += 3 + (flags & 128 ? 2 : 0) + (flags & 64 ? 1 + b[p + 3] : 0) + (flags & 32 ? 2 : 0)
  if (p >= b.length) throw new Error('unreadable')
  tag()
  if (p + 13 > b.length) throw new Error('unreadable')
  if (b[p] !== 0x40 && b[p] !== 0x67) throw new Error('format')
  p += 13
  const { size } = tag()
  if (size < 2 || p + size > b.length) throw new Error('unreadable')
  const description = b.slice(p, p + size)
  let at = 0
  const bits = (/** @type {number} */ n) => {
    if (at + n > description.length * 8) throw new Error('unreadable')
    let out = 0
    for (; n; n--, at++) out = out * 2 + ((description[at >> 3] >> (7 - (at & 7))) & 1)
    return out
  }
  const rateOf = () => {
    const i = bits(4)
    return i === 15 ? bits(24) : (RATES[i] ?? 0)
  }
  const object = bits(5)
  const rate = rateOf()
  const channels = bits(4)
  const out = object === 5 || object === 29 ? rateOf() : rate
  const resolvedChannels = object === 29 ? 2 : channels === 7 ? 8 : channels
  if (!(rate > 0) || !(out > 0) || !(resolvedChannels > 0 && resolvedChannels <= 8)) {
    throw new Error('unreadable')
  }
  return {
    description,
    object,
    rate: out,
    times: out / rate,
    channels: resolvedChannels
  }
}

/**
 * Read a top-level box header without reading its payload.
 * @param {import('../../../../src/sounds/bytes.js').Bytes} file
 * @param {number} at
 */
async function topHeader(file, at) {
  if (at + 8 > file.total) return null
  const head = await whole(file, at, Math.min(16, file.total - at))
  if (head.length < 8) return null
  const v = view(head)
  const raw = v.getUint32(0)
  let size = raw
  let headerSize = 8
  if (raw === 1) {
    if (head.length < 16) return null
    size = Number(v.getBigUint64(8))
    headerSize = 16
  } else if (raw === 0) {
    size = file.total - at
  }
  if (size < headerSize || at + size > file.total) return null
  return { type: text(head, 4, 8), at, size, headerSize, payloadAt: at + headerSize }
}

/**
 * Find the first `moov` box and check whether it is fragmented (stsz.count === 0 or mvex present).
 * @param {import('../../../../src/sounds/bytes.js').Bytes} file
 */
async function readMoov(file) {
  for (let at = 0, n = 0; at + 8 <= file.total && n < 128; n++) {
    const h = await topHeader(file, at)
    if (!h) break
    if (h.type === 'moov') {
      if (h.size > TABLES) break
      const bytes = await whole(file, h.at, h.size)
      return { bytes, end: h.at + h.size }
    }
    at += h.size
  }
  throw new Error('unreadable')
}

/**
 * @param {Uint8Array<ArrayBuffer>} b
 * @param {Box} moov
 */
function parseAudioTrackInit(b, moov) {
  const v = view(b)
  const mvex = boxes(b, moov.from, moov.to).find((x) => x.type === 'mvex')
  /** @type {Map<number, TrexDefaults>} */
  const trexByTrack = new Map()
  if (mvex) {
    for (const trex of boxes(b, mvex.from, mvex.to).filter((x) => x.type === 'trex')) {
      if (trex.to - trex.from < 24) continue
      const trackId = v.getUint32(trex.from + 4)
      trexByTrack.set(trackId, {
        defaultDuration: v.getUint32(trex.from + 12),
        defaultSize: v.getUint32(trex.from + 16)
      })
    }
  }

  for (const trak of boxes(b, moov.from, moov.to).filter((x) => x.type === 'trak')) {
    const stbl = inside(b, trak, 'mdia/minf/stbl')
    const stsd = inside(b, stbl, 'stsd')
    const kind = stsd && stsd.to - stsd.from >= 16 ? text(b, stsd.from + 12, stsd.from + 16) : ''
    if (!stsd || (kind !== 'mp4a' && kind !== 'alac')) continue

    const tkhd = inside(b, trak, 'tkhd')
    const mdhd = inside(b, trak, 'mdia/mdhd')
    const stsz = inside(b, stbl, 'stsz')
    const stszCount = stsz && stsz.to - stsz.from >= 12 ? v.getUint32(stsz.from + 8) : 0
    if (stszCount > 0) return /** @type {const} */ ({ fragmented: false })

    // Audio sample entry requires >= 8-byte stsd header + 36-byte AudioSampleEntry (44 bytes minimum)
    if (stsd.to - stsd.from < 44) throw new Error('unreadable')
    const entry = stsd.from + 8
    const entrySize = v.getUint32(entry)
    if (entrySize < 36) throw new Error('unreadable')
    const entryEnd = Math.min(stsd.to, entry + entrySize)
    const more = v.getUint16(entry + 16) === 1 ? 16 : 0
    if (entry + 36 + more > entryEnd) throw new Error('unreadable')
    const own = boxes(b, entry + 36 + more, entryEnd)
    const describes = kind === 'alac' ? 'alac' : 'esds'
    const said = own.find((x) => x.type === describes) ?? inside(b, own.find((x) => x.type === 'wave'), describes)
    if (!said) throw new Error('unreadable')

    const cookie = kind === 'alac' ? alacConfig(b.subarray(said.from, said.to)) : null
    if (cookie && !(cookie.perPacket > 0 && cookie.perPacket <= SAMPLES && cookie.channels > 0 && cookie.channels <= 8)) {
      throw new Error('unreadable')
    }
    const decode = cookie ? alacDecoder(cookie) : null
    const { description, object, rate, times, channels } = cookie
      ? { ...cookie, description: undefined, object: 0, times: 1 }
      : aacConfig(b.slice(said.from, said.to))

    const trackId = tkhd && tkhd.to - tkhd.from >= 24
      ? (b[tkhd.from] === 1 ? v.getUint32(tkhd.from + 20) : v.getUint32(tkhd.from + 12))
      : 1
    const mdhdScale = mdhd && mdhd.to - mdhd.from >= 24
      ? (b[mdhd.from] === 1 ? v.getUint32(mdhd.from + 20) : v.getUint32(mdhd.from + 12))
      : rate
    const trex = trexByTrack.get(trackId) ?? { defaultDuration: 0, defaultSize: 0 }

    let before = 0
    const elst = inside(b, trak, 'edts/elst')
    if (elst && elst.to - elst.from >= 20 && v.getUint32(elst.from + 4) === 1) {
      before = Math.max(0, b[elst.from] === 1 ? Number(v.getBigInt64(elst.from + 16)) : v.getInt32(elst.from + 12)) * times
    }
    const note = new TextDecoder('latin1').decode(b)
    const added = /iTunSMPB.{0,32}? [0-9A-F]{8} ([0-9A-F]{8}) ([0-9A-F]{8}) ([0-9A-F]{16})/s.exec(note)
    const explicitSamples = added && parseInt(added[3], 16) ? parseInt(added[3], 16) : 0
    if (added && explicitSamples) before = parseInt(added[1], 16)

    return /** @type {const} */ ({
      fragmented: true,
      trackId,
      mdhdScale: mdhdScale || rate,
      trex,
      decode,
      description,
      object,
      rate,
      times,
      channels,
      before,
      explicitSamples
    })
  }
  throw new Error('format')
}

/**
 * @param {Uint8Array<ArrayBuffer>} moofBytes
 * @param {number} moofOffset
 * @param {number | null} nextMdatPayloadAt
 * @param {number} trackId
 * @param {TrexDefaults} trex
 * @param {number} fileTotal
 * @param {number} remainingBudget
 * @returns {FragmentSample[]}
 */
function parseMoofSamples(moofBytes, moofOffset, nextMdatPayloadAt, trackId, trex, fileTotal, remainingBudget) {
  const v = view(moofBytes)
  const [moof] = boxes(moofBytes, 0, moofBytes.length)
  if (!moof) return []
  /** @type {FragmentSample[]} */
  const samples = []
  let budget = remainingBudget

  for (const traf of boxes(moofBytes, moof.from, moof.to).filter((x) => x.type === 'traf')) {
    const trafBoxes = boxes(moofBytes, traf.from, traf.to)
    const tfhd = trafBoxes.find((x) => x.type === 'tfhd')
    if (!tfhd || tfhd.to - tfhd.from < 8) continue
    const tfhdFlags = (moofBytes[tfhd.from + 1] << 16) | (moofBytes[tfhd.from + 2] << 8) | moofBytes[tfhd.from + 3]
    const tfhdTrackId = v.getUint32(tfhd.from + 4)
    if (tfhdTrackId !== trackId) continue

    let p = tfhd.from + 8
    /** @type {number | null} */
    let baseDataOffset = null
    let defDuration = trex.defaultDuration
    let defSize = trex.defaultSize
    if (tfhdFlags & 0x000001) {
      if (p + 8 > tfhd.to) continue
      baseDataOffset = Number(v.getBigUint64(p))
      p += 8
    }
    if (tfhdFlags & 0x000002) p += 4
    if (tfhdFlags & 0x000008) {
      if (p + 4 > tfhd.to) continue
      defDuration = v.getUint32(p)
      p += 4
    }
    if (tfhdFlags & 0x000010) {
      if (p + 4 > tfhd.to) continue
      defSize = v.getUint32(p)
      p += 4
    }
    if (tfhdFlags & 0x000020) p += 4
    const defaultBaseIsMoof = Boolean(tfhdFlags & 0x020000)

    let cursor = baseDataOffset ?? (defaultBaseIsMoof ? moofOffset : (nextMdatPayloadAt ?? moofOffset))
    for (const trun of trafBoxes.filter((x) => x.type === 'trun')) {
      if (trun.to - trun.from < 8) continue
      const tFlags = (moofBytes[trun.from + 1] << 16) | (moofBytes[trun.from + 2] << 8) | moofBytes[trun.from + 3]
      const count = v.getUint32(trun.from + 4)
      let tp = trun.from + 8
      if (tFlags & 0x000001) {
        if (tp + 4 > trun.to) throw new Error('unreadable')
        const dataOffset = v.getInt32(tp)
        tp += 4
        const anchor = baseDataOffset ?? moofOffset
        cursor = anchor + dataOffset
      }
      if (tFlags & 0x000004) {
        if (tp + 4 > trun.to) throw new Error('unreadable')
        tp += 4
      }

      const hasDur = Boolean(tFlags & 0x000100)
      const hasSize = Boolean(tFlags & 0x000200)
      const hasFlags = Boolean(tFlags & 0x000400)
      const hasCto = Boolean(tFlags & 0x000800)
      const entryBytes = (hasDur ? 4 : 0) + (hasSize ? 4 : 0) + (hasFlags ? 4 : 0) + (hasCto ? 4 : 0)
      if (count > budget || count > PACKETS) throw new Error('unreadable')
      if (entryBytes > 0 && tp + count * entryBytes > trun.to) throw new Error('unreadable')
      if (!hasSize && count > 0) {
        if (!(defSize > 0) || defSize > PACKET || cursor < 0 || cursor + count * defSize > fileTotal) {
          throw new Error('unreadable')
        }
      }

      budget -= count
      for (let i = 0; i < count; i++) {
        const dur = hasDur ? v.getUint32(tp) : defDuration
        if (hasDur) tp += 4
        const size = hasSize ? v.getUint32(tp) : defSize
        if (hasSize) tp += 4
        if (hasFlags) tp += 4
        if (hasCto) tp += 4
        if (!(size > 0) || size > PACKET || cursor < 0 || cursor + size > fileTotal) throw new Error('unreadable')
        samples.push({ offset: cursor, size, duration: dur })
        cursor += size
      }
    }
  }
  return samples
}

/** @param {Float64Array} starts @param {number} target */
function findPacketIndex(starts, target) {
  let lo = 0
  let hi = starts.length - 2
  while (lo < hi) {
    const mid = (lo + hi + 1) >>> 1
    if (starts[mid] <= target) lo = mid
    else hi = mid - 1
  }
  return lo
}

/**
 * Open either a standard MP4 (.m4a) via upstream openMp4 or a fragmented MP4 (fMP4)
 * via read-only moof/mdat fragment indexing.
 * @param {import('../../../../src/sounds/bytes.js').Bytes} file
 * @returns {Promise<import('../../../../src/sounds/bytes.js').Sound>}
 */
export async function openMp4(file) {
  const { bytes: moovBytes } = await readMoov(file)
  const [moov] = boxes(moovBytes, 0, moovBytes.length)
  if (!moov) throw new Error('unreadable')
  const init = parseAudioTrackInit(moovBytes, moov)
  if (!init.fragmented) {
    return upstreamOpenMp4(file)
  }

  /** @type {FragmentSample[]} */
  const allSamples = []
  /** @type {{ at: number, bytes: Uint8Array<ArrayBuffer> } | null} */
  let pendingMoof = null

  /** @param {number | null} nextMdatPayloadAt */
  const flushMoof = (nextMdatPayloadAt) => {
    if (!pendingMoof) return
    const parsed = parseMoofSamples(
      pendingMoof.bytes,
      pendingMoof.at,
      nextMdatPayloadAt,
      init.trackId,
      init.trex,
      file.total,
      PACKETS - allSamples.length
    )
    for (const s of parsed) {
      if (allSamples.length >= PACKETS) throw new Error('unreadable')
      allSamples.push(s)
    }
    pendingMoof = null
  }

  for (let at = 0, n = 0; at + 8 <= file.total && n < MAX_TOP_BOXES; n++) {
    const h = await topHeader(file, at)
    if (!h) break
    if (h.type === 'moof') {
      flushMoof(null)
      if (h.size > MAX_MOOF) throw new Error('unreadable')
      const moofBytes = await whole(file, h.at, h.size)
      pendingMoof = { at: h.at, bytes: moofBytes }
    } else if (h.type === 'mdat' && pendingMoof) {
      flushMoof(h.payloadAt)
    }
    at += h.size
  }
  flushMoof(null)

  const count = allSamples.length
  if (count === 0) throw new Error('unreadable')

  const places = new Float64Array(count)
  const sizes = new Uint32Array(count)
  const starts = new Float64Array(count + 1)
  const scaleToOutput = init.rate / init.mdhdScale
  const fallbackFrameSamples = init.decode ? (init.trex.defaultDuration || 4096) : (1024 * init.times)

  let acc = 0
  for (let i = 0; i < count; i++) {
    const item = allSamples[i]
    places[i] = item.offset
    sizes[i] = item.size
    starts[i] = acc
    const durSamples = item.duration > 0 ? item.duration * scaleToOutput : fallbackFrameSamples
    acc += durSamples
  }
  starts[count] = acc

  const totalSamples = init.explicitSamples || Math.max(0, Math.round(acc) - Math.round(init.before))
  if (!(totalSamples > 0)) throw new Error('unreadable')

  const packets = async function* (/** @type {number} */ i) {
    while (i < count) {
      let end = i + 1
      while (end < count && end - i < TOGETHER && places[end] === places[end - 1] + sizes[end - 1] &&
          places[end] + sizes[end] - places[i] <= PIECE) {
        end++
      }
      const from = places[i]
      const bytes = await whole(file, from, places[end - 1] + sizes[end - 1] - from)
      const some = []
      for (; i < end; i++) some.push(bytes.slice(places[i] - from, places[i] - from + sizes[i]))
      const full = some.filter((packet) => packet.length)
      if (init.decode) {
        for (let k = 0; k < full.length; k += 8) yield full.slice(k, k + 8).map(init.decode)
      } else {
        yield full
      }
    }
  }

  return {
    rate: init.rate,
    channels: init.channels,
    samples: totalSamples,
    config: init.decode
      ? null
      : {
        codec: `mp4a.40.${init.object}`,
        sampleRate: init.rate,
        numberOfChannels: init.channels,
        description: init.description
      },
    async from(sample) {
      const target = sample + init.before
      const idx = findPacketIndex(starts, target)
      const first = Math.max(0, idx - (init.decode ? 0 : 2))
      return { early: Math.max(0, Math.round(target - starts[first])), pieces: packets(first) }
    }
  }
}
