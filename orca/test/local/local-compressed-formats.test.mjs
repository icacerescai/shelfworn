// SPDX-License-Identifier: GPL-3.0-or-later
// Automated verification of compressed audio format support for Shelfworn Local:
// indexing, MIME propagation, bounded byte-range streaming, HTTP 416 EOF handling,
// >1 MiB MP4 moov reading, embedded cover art in >4 MiB audio files, container
// demuxing, AudioDecoderConfig generation, seeking, and reverse-buffer feeding
// across FLAC, MP4/ALAC, MP4/AAC, ADTS AAC, Ogg/Opus, Ogg/Vorbis, MP3, AIFF, and WAV.

import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { openSound } from '../../../src/sounds/open.js'
import { blocks } from '../../../src/players/decode.js'
import { MAX_TRANSFER_BYTES } from '../../worker/local-library.mjs'
import { registerLocal } from '../../worker/local-bridge.mjs'
import { createLocalBridge } from '../../panel/src/local/bridge.js'
import { parseClampedRangeHeader, audioErrorResponse, isAudioMime, MAX_FETCH_RANGE_BYTES } from '../../panel/src/local/protocol.js'
import { coverPng, wavBytes } from '../../tools/make-fixture.mjs'
import { BLOCK, createBuiltFeederHarness, HZ, startTrack, wait } from '../helpers/built-feeder-harness.mjs'

const PANEL = { id: 'compressed-formats-panel', surface: 'panel', contributionId: 'local-library' }
const zero = () => new AbortController().signal
const RATE = 48000
const CHANNELS = 2

class MsbBitWriter {
  constructor() {
    /** @type {number[]} */
    this.bytes = []
    this.cur = 0
    this.bits = 0
  }
  /** @param {number} val @param {number} n */
  write(val, n) {
    for (let i = n - 1; i >= 0; i--) {
      this.cur = (this.cur << 1) | ((val >>> i) & 1)
      if (++this.bits === 8) { this.bytes.push(this.cur); this.cur = 0; this.bits = 0 }
    }
  }
  /** @param {number} val @param {number} n */
  writeSigned(val, n) { this.write(val & (n === 32 ? 0xffffffff : ((1 << n) - 1)), n) }
  toBuffer() {
    if (this.bits > 0) this.write(0, 8 - this.bits)
    return Buffer.from(this.bytes)
  }
}

const FLAC_CRC8 = Uint8Array.from({ length: 256 }, (_, i) => {
  let c = i; for (let k = 0; k < 8; k++) c = c & 0x80 ? ((c << 1) ^ 0x07) & 0xff : (c << 1) & 0xff; return c
})
const FLAC_CRC16 = Uint16Array.from({ length: 256 }, (_, i) => {
  let c = i << 8; for (let k = 0; k < 8; k++) c = c & 0x8000 ? ((c << 1) ^ 0x8005) & 0xffff : (c << 1) & 0xffff; return c
})
const OGG_CRC = Uint32Array.from({ length: 256 }, (_, i) => {
  let r = i << 24
  for (let k = 0; k < 8; k++) r = (r & 0x80000000) ? ((r << 1) ^ 0x04c11db7) >>> 0 : (r << 1) >>> 0
  return r >>> 0
})
/** @param {Buffer} buf */
function oggCrc(buf) {
  let crc = 0
  for (let i = 0; i < buf.length; i++) crc = ((crc << 8) ^ OGG_CRC[((crc >>> 24) ^ buf[i]) & 0xff]) >>> 0
  return crc >>> 0
}
/** @param {number} n */
function utf8Num(n) {
  if (n < 0x80) return [n]
  if (n < 0x800) return [0xc0 | (n >> 6), 0x80 | (n & 0x3f)]
  return [0xe0 | (n >> 12), 0x80 | ((n >> 6) & 0x3f), 0x80 | (n & 0x3f)]
}
/** @param {number} i @param {number} ch */
function pcmSample(i, ch) {
  const t = i / RATE
  const f = ch === 0 ? 220 + 140 * t : 330 + 90 * t
  const raw = Math.sin(2 * Math.PI * f * t) + 0.3 * Math.sin(4 * Math.PI * f * t)
  const asym = raw >= 0 ? raw * 0.55 : raw * 0.30
  const val = Math.max(-32768, Math.min(32767, Math.round(asym * 32767)))
  return val === 0 ? 0 : val
}
/** @param {Record<string, string>} tags */
function vorbisComments(tags) {
  const vendor = Buffer.from('shelfworn-test', 'utf8')
  const entries = Object.entries(tags).map(([k, v]) => Buffer.from(`${k}=${v}`, 'utf8'))
  const parts = []
  const h = Buffer.alloc(4); h.writeUInt32LE(vendor.length, 0); parts.push(h, vendor)
  const c = Buffer.alloc(4); c.writeUInt32LE(entries.length, 0); parts.push(c)
  for (const e of entries) { const l = Buffer.alloc(4); l.writeUInt32LE(e.length, 0); parts.push(l, e) }
  return Buffer.concat(parts)
}

/** @param {number} totalSamples @param {{ title: string, artist: string, album: string, track: number }} meta @param {{ coverPng?: Buffer | null, paddingBytes?: number }} [opts] */
function makeFlac(totalSamples, meta, { coverPng: png = null, paddingBytes = 0 } = {}) {
  const blockSize = 4096
  const si = Buffer.alloc(34)
  si.writeUInt16BE(blockSize, 0)
  si.writeUInt16BE(blockSize, 2)
  si[10] = (RATE >> 12) & 0xff
  si[11] = (RATE >> 4) & 0xff
  si[12] = ((RATE & 0xf) << 4) | (((CHANNELS - 1) & 7) << 1)
  si[13] = (15 << 4)
  si.writeUInt32BE(totalSamples >>> 0, 14)

  const blocksList = [{ type: 0, data: si }]
  blocksList.push({
    type: 4,
    data: vorbisComments({ TITLE: meta.title, ARTIST: meta.artist, ALBUM: meta.album, TRACKNUMBER: String(meta.track) })
  })
  if (png) {
    const mime = Buffer.from('image/png', 'latin1')
    const pic = Buffer.alloc(4 + 4 + mime.length + 4 + 16 + 4 + png.length)
    pic.writeUInt32BE(3, 0)
    pic.writeUInt32BE(mime.length, 4)
    mime.copy(pic, 8)
    const afterDesc = 8 + mime.length + 4
    pic.writeUInt32BE(png.length, afterDesc + 16)
    png.copy(pic, afterDesc + 20)
    blocksList.push({ type: 6, data: pic })
  }
  if (paddingBytes > 0) {
    blocksList.push({ type: 1, data: Buffer.alloc(paddingBytes) })
  }
  const metaBufs = blocksList.map((blk, idx) => {
    const last = idx === blocksList.length - 1
    const len = blk.data.length
    return Buffer.concat([Buffer.from([(last ? 0x80 : 0) | blk.type, (len >> 16) & 0xff, (len >> 8) & 0xff, len & 0xff]), blk.data])
  })

  const frames = []
  for (let pos = 0, fi = 0; pos < totalSamples; pos += blockSize, fi++) {
    const n = Math.min(blockSize, totalSamples - pos)
    const bsCode = n === 4096 ? 0x0c : 0x07
    const hdr = [0xff, 0xf8, (bsCode << 4) | 0x0a, (0x01 << 4) | (0x04 << 1), ...utf8Num(fi)]
    if (bsCode === 0x07) hdr.push(((n - 1) >> 8) & 0xff, (n - 1) & 0xff)
    let crc8 = 0
    for (const b of hdr) crc8 = FLAC_CRC8[crc8 ^ b]
    hdr.push(crc8)
    const bw = new MsbBitWriter()
    for (let c = 0; c < CHANNELS; c++) {
      bw.write(0, 1); bw.write(1, 6); bw.write(0, 1)
      for (let i = 0; i < n; i++) bw.writeSigned(pcmSample(pos + i, c), 16)
    }
    const body = Buffer.concat([Buffer.from(hdr), bw.toBuffer()])
    let crc16 = 0
    for (let i = 0; i < body.length; i++) crc16 = ((crc16 << 8) & 0xffff) ^ FLAC_CRC16[(crc16 >> 8) ^ body[i]]
    frames.push(body, Buffer.from([(crc16 >> 8) & 0xff, crc16 & 0xff]))
  }
  return Buffer.concat([Buffer.from('fLaC', 'latin1'), ...metaBufs, ...frames])
}

/** @param {string} type @param {...Buffer} parts */
function mp4Box(type, ...parts) {
  const payload = Buffer.concat(parts)
  const h = Buffer.alloc(8)
  h.writeUInt32BE(8 + payload.length, 0)
  h.write(type, 4, 4, 'latin1')
  return Buffer.concat([h, payload])
}
/** @param {string} type @param {number} version @param {number} flags @param {...Buffer} parts */
function mp4FullBox(type, version, flags, ...parts) {
  const vf = Buffer.alloc(4)
  vf.writeUInt32BE(((version & 0xff) << 24) | (flags & 0xffffff), 0)
  return mp4Box(type, vf, ...parts)
}
/** @param {string} atom @param {number} dataType @param {Buffer} payload */
function itunesAtom(atom, dataType, payload) {
  const dt = Buffer.alloc(8); dt.writeUInt32BE(dataType, 0)
  return mp4Box(atom, mp4Box('data', dt, payload))
}
/** @param {{ codec: string, codecBox: Buffer, packets: Buffer[], samplesPerPacket: number, totalSamples: number, meta: { title: string, artist: string, album: string, track: number }, extraMoovBytes?: number, moovAtEnd?: boolean }} opts */
function makeMp4({ codec, codecBox, packets, samplesPerPacket, totalSamples, meta, extraMoovBytes = 0, moovAtEnd = false }) {
  const ftyp = mp4Box('ftyp', Buffer.from('M4A \x00\x00\x00\x00M4A mp42isom', 'latin1'))
  const se = Buffer.alloc(28)
  se.writeUInt16BE(1, 6); se.writeUInt16BE(CHANNELS, 16); se.writeUInt16BE(16, 18); se.writeUInt32BE((RATE << 16) >>> 0, 24)
  const stsd = mp4FullBox('stsd', 0, 0, Buffer.from([0, 0, 0, 1]), mp4Box(codec, se, codecBox))

  const full = Math.floor(totalSamples / samplesPerPacket)
  const rem = totalSamples - full * samplesPerPacket
  const sttsRows = rem ? [[full, samplesPerPacket], [1, rem]] : [[packets.length, samplesPerPacket]]
  const sttsBuf = Buffer.alloc(4 + sttsRows.length * 8)
  sttsBuf.writeUInt32BE(sttsRows.length, 0)
  sttsRows.forEach(([c, d], i) => { sttsBuf.writeUInt32BE(c, 4 + i * 8); sttsBuf.writeUInt32BE(d, 8 + i * 8) })
  const stts = mp4FullBox('stts', 0, 0, sttsBuf)

  const stscBuf = Buffer.alloc(16)
  stscBuf.writeUInt32BE(1, 0); stscBuf.writeUInt32BE(1, 4); stscBuf.writeUInt32BE(packets.length, 8); stscBuf.writeUInt32BE(1, 12)
  const stsc = mp4FullBox('stsc', 0, 0, stscBuf)

  const stszBuf = Buffer.alloc(8 + packets.length * 4)
  stszBuf.writeUInt32BE(0, 0); stszBuf.writeUInt32BE(packets.length, 4)
  packets.forEach((p, i) => stszBuf.writeUInt32BE(p.length, 8 + i * 4))
  const stsz = mp4FullBox('stsz', 0, 0, stszBuf)

  /** @param {number} mdatOffset */
  const buildMoov = (mdatOffset) => {
    const stcoBuf = Buffer.alloc(8); stcoBuf.writeUInt32BE(1, 0); stcoBuf.writeUInt32BE(mdatOffset, 4)
    const stco = mp4FullBox('stco', 0, 0, stcoBuf)
    const mvhdBuf = Buffer.alloc(96); mvhdBuf.writeUInt32BE(RATE, 8); mvhdBuf.writeUInt32BE(totalSamples, 12); mvhdBuf.writeUInt32BE(2, 92)
    const mvhd = mp4FullBox('mvhd', 0, 0, mvhdBuf)
    const mdhdBuf = Buffer.alloc(20); mdhdBuf.writeUInt32BE(RATE, 8); mdhdBuf.writeUInt32BE(totalSamples, 12)
    const mdhd = mp4FullBox('mdhd', 0, 0, mdhdBuf)
    const hdlr = mp4FullBox('hdlr', 0, 0, Buffer.alloc(4), Buffer.from('soun', 'latin1'), Buffer.alloc(16))
    const stbl = mp4Box('stbl', stsd, stts, stsc, stsz, stco)
    const trak = mp4Box('trak', mp4Box('mdia', mdhd, hdlr, mp4Box('minf', stbl)))
    const trkn = Buffer.alloc(8); trkn.writeUInt16BE(meta.track, 2)
    const ilst = mp4Box('ilst',
      itunesAtom('\xa9nam', 1, Buffer.from(meta.title, 'utf8')),
      itunesAtom('\xa9ART', 1, Buffer.from(meta.artist, 'utf8')),
      itunesAtom('\xa9alb', 1, Buffer.from(meta.album, 'utf8')),
      itunesAtom('trkn', 0, trkn)
    )
    const udta = mp4Box('udta', mp4FullBox('meta', 0, 0, mp4FullBox('hdlr', 0, 0, Buffer.alloc(4), Buffer.from('mdir', 'latin1'), Buffer.alloc(12)), ilst))
    const extra = extraMoovBytes > 0 ? mp4Box('free', Buffer.alloc(extraMoovBytes)) : Buffer.alloc(0)
    return mp4Box('moov', mvhd, trak, udta, extra)
  }

  const mdat = mp4Box('mdat', ...packets)
  if (moovAtEnd) {
    const moov = buildMoov(ftyp.length + 8)
    return Buffer.concat([ftyp, mdat, moov])
  }
  const moovLen = buildMoov(0).length
  const moov = buildMoov(ftyp.length + moovLen + 8)
  return Buffer.concat([ftyp, moov, mdat])
}

/** @param {number} totalSamples @param {{ title: string, artist: string, album: string, track: number }} meta @param {{ extraMoovBytes?: number, moovAtEnd?: boolean }} [opts] */
function makeAlacMp4(totalSamples, meta, opts = {}) {
  const perPacket = 4096
  const packets = []
  for (let pos = 0; pos < totalSamples; pos += perPacket) {
    const n = Math.min(perPacket, totalSamples - pos)
    const bw = new MsbBitWriter()
    bw.write(1, 3); bw.write(0, 16); bw.write(n !== perPacket ? 1 : 0, 1); bw.write(0, 2); bw.write(1, 1)
    if (n !== perPacket) bw.write(n, 32)
    for (let i = 0; i < n; i++) { bw.writeSigned(pcmSample(pos + i, 0), 16); bw.writeSigned(pcmSample(pos + i, 1), 16) }
    bw.write(7, 3)
    packets.push(bw.toBuffer())
  }
  const cookie = Buffer.alloc(24)
  cookie.writeUInt32BE(perPacket, 0); cookie[5] = 16; cookie[6] = 40; cookie[7] = 10; cookie[8] = 14; cookie[9] = CHANNELS; cookie.writeUInt32BE(RATE, 20)
  return makeMp4({ codec: 'alac', codecBox: mp4FullBox('alac', 0, 0, cookie), packets, samplesPerPacket: perPacket, totalSamples, meta, ...opts })
}

/** @param {number} packetCount @param {{ title: string, artist: string, album: string, track: number }} meta */
function makeAacMp4(packetCount, meta) {
  const asc = Buffer.from([0x11, 0x90])
  const decSpec = Buffer.concat([Buffer.from([0x05, asc.length]), asc])
  const decCfgBody = Buffer.concat([Buffer.from([0x40, 0x15, 0, 0, 0, 0, 1, 0xf4, 0, 0, 1, 0xf4, 0]), decSpec])
  const esBody = Buffer.concat([Buffer.from([0, 1, 0, 0x04, decCfgBody.length]), decCfgBody, Buffer.from([0x06, 1, 2])])
  const esds = mp4FullBox('esds', 0, 0, Buffer.from([0x03, esBody.length]), esBody)
  const packets = Array.from({ length: packetCount }, (_, i) => Buffer.from([0x21, i & 0xff, (i >> 8) & 0xff, 0, 0, 0, 0, 0]))
  return makeMp4({ codec: 'mp4a', codecBox: esds, packets, samplesPerPacket: 1024, totalSamples: packetCount * 1024, meta })
}

/** @param {number} frameCount */
function makeAdtsAac(frameCount) {
  const frames = []
  for (let i = 0; i < frameCount; i++) {
    const len = 16
    const f = Buffer.alloc(len)
    f[0] = 0xff; f[1] = 0xf1
    f[2] = (1 << 6) | (3 << 2) | 0
    f[3] = (2 << 6) | ((len >> 11) & 3)
    f[4] = (len >> 3) & 0xff
    f[5] = ((len & 7) << 5) | 0x1f
    f[6] = 0xfc
    f[7] = i & 0xff
    frames.push(f)
  }
  return Buffer.concat(frames)
}

/** @param {{ serial: number, seq: number, granule: number, bos?: boolean, eos?: boolean, packets: Buffer[] }} opts */
function oggPage({ serial, seq, granule, bos = false, eos = false, packets }) {
  const lacing = []
  for (const pkt of packets) {
    let rem = pkt.length
    while (rem >= 255) { lacing.push(255); rem -= 255 }
    lacing.push(rem)
  }
  const head = Buffer.alloc(27 + lacing.length)
  head.write('OggS', 0, 4, 'latin1')
  head[5] = (bos ? 2 : 0) | (eos ? 4 : 0)
  head.writeBigInt64LE(BigInt(granule), 6)
  head.writeUInt32LE(serial >>> 0, 14)
  head.writeUInt32LE(seq >>> 0, 18)
  head[26] = lacing.length
  lacing.forEach((v, i) => { head[27 + i] = v })
  const page = Buffer.concat([head, ...packets])
  page.writeUInt32LE(oggCrc(page), 22)
  return page
}

/** @param {number} packetCount @param {{ title: string, artist: string, album: string, track: number }} meta */
function makeOggOpus(packetCount, meta, { channels = 2, preSkip = 312 } = {}) {
  const serial = 0x20320001
  const head = Buffer.alloc(channels > 2 ? 27 : 19)
  head.write('OpusHead', 0, 8, 'latin1')
  head[8] = 1; head[9] = channels; head.writeUInt16LE(preSkip, 10); head.writeUInt32LE(RATE, 12)
  if (channels > 2) { head[18] = 1; head[19] = 4; head[20] = 2 }
  const tags = Buffer.concat([Buffer.from('OpusTags', 'latin1'), vorbisComments({ TITLE: meta.title, ARTIST: meta.artist, ALBUM: meta.album, TRACKNUMBER: String(meta.track) })])
  const pages = [
    oggPage({ serial, seq: 0, granule: 0, bos: true, packets: [head] }),
    oggPage({ serial, seq: 1, granule: 0, packets: [tags] })
  ]
  let seq = 2, granule = 0
  for (let i = 0; i < packetCount; i += 5) {
    const count = Math.min(5, packetCount - i)
    const pkts = Array.from({ length: count }, (_, k) => Buffer.from([0xfc, (i + k) & 0xff, 0, 0, 0, 0, 0, 0]))
    granule += count * 960
    const last = i + count >= packetCount
    pages.push(oggPage({ serial, seq: seq++, granule, eos: last, packets: pkts }))
  }
  return Buffer.concat(pages)
}

/** @param {number} packetCount @param {{ title: string, artist: string, album: string, track: number }} meta */
function makeOggVorbis(packetCount, meta) {
  const serial = 0x20320002
  const id = Buffer.alloc(30)
  id[0] = 1; id.write('vorbis', 1, 6, 'latin1'); id[11] = CHANNELS; id.writeUInt32LE(RATE, 12); id[28] = 0x88; id[29] = 1
  const comment = Buffer.concat([Buffer.from([3]), Buffer.from('vorbis', 'latin1'), vorbisComments({ TITLE: meta.title, ARTIST: meta.artist, ALBUM: meta.album, TRACKNUMBER: String(meta.track) }), Buffer.from([1])])
  const setup = Buffer.concat([Buffer.from([5]), Buffer.from('vorbis', 'latin1'), Buffer.alloc(32, 0x01)])
  const pages = [
    oggPage({ serial, seq: 0, granule: 0, bos: true, packets: [id] }),
    oggPage({ serial, seq: 1, granule: 0, packets: [comment, setup] })
  ]
  let seq = 2, granule = 0
  for (let i = 0; i < packetCount; i += 20) {
    const count = Math.min(20, packetCount - i)
    const pkts = Array.from({ length: count }, (_, k) => Buffer.from([0, (i + k) & 0xff, 1, 2, 3, 4]))
    granule += (i === 0 ? count - 1 : count) * 128
    const last = i + count >= packetCount
    pages.push(oggPage({ serial, seq: seq++, granule, eos: last, packets: pkts }))
  }
  return Buffer.concat(pages)
}

/** @param {number} frameCount */
function makeMp3(frameCount, { withXing = false } = {}) {
  const frameSize = 384
  const frames = []
  if (withXing) {
    const xing = Buffer.alloc(frameSize)
    xing[0] = 0xff; xing[1] = 0xfb; xing[2] = 0x94; xing[3] = 0x00
    xing.write('Xing', 36, 4, 'latin1')
    xing[43] = 1
    xing.writeUInt32BE(frameCount, 44)
    xing.write('LAME3.100', 48, 9, 'latin1')
    const gaps = (576 << 12) | 1152
    xing[48 + 21] = (gaps >> 16) & 0xff
    xing[48 + 22] = (gaps >> 8) & 0xff
    xing[48 + 23] = gaps & 0xff
    frames.push(xing)
  }
  for (let i = 0; i < frameCount; i++) {
    const f = Buffer.alloc(frameSize)
    f[0] = 0xff; f[1] = 0xfb; f[2] = 0x94; f[3] = 0x00
    f[36] = i & 0xff
    frames.push(f)
  }
  return Buffer.concat(frames)
}

/** @param {number} totalSamples */
function makeAiff(totalSamples) {
  const comm = Buffer.alloc(18)
  comm.writeUInt16BE(CHANNELS, 0); comm.writeUInt32BE(totalSamples, 2); comm.writeUInt16BE(16, 6)
  comm.writeUInt16BE(0x400e, 8); comm.writeUInt32BE(0xbb800000, 10)
  const pcm = Buffer.alloc(8 + totalSamples * 4)
  for (let i = 0; i < totalSamples; i++) { pcm.writeInt16BE(pcmSample(i, 0), 8 + i * 4); pcm.writeInt16BE(pcmSample(i, 1), 8 + i * 4 + 2) }
  /** @param {string} id @param {Buffer} b */
  const ck = (id, b) => Buffer.concat([Buffer.from(id, 'latin1'), Buffer.from([(b.length >>> 24) & 255, (b.length >>> 16) & 255, (b.length >>> 8) & 255, b.length & 255]), b])
  return ck('FORM', Buffer.concat([Buffer.from('AIFF', 'latin1'), ck('COMM', comm), ck('SSND', pcm)]))
}

/** @param {any} bridge @param {string} trackId @param {number} total @param {Array<{ from: number, length: number, type: string }>} log */
function makeBridgeFile(bridge, trackId, total, log) {
  return {
    total,
    read: async (/** @type {number} */ from, size = MAX_TRANSFER_BYTES) => {
      if (from >= total) return new Uint8Array(0)
      const length = Math.min(size, MAX_TRANSFER_BYTES, total - from)
      const res = await bridge.audio(trackId, from, length)
      log.push({ from, length, type: res.type })
      return res.bytes
    }
  }
}

/** @param {any} t @param {(cfg: any, chunk: any, idx: number) => number} framesPerPacketFor */
function installMockWebCodecs(t, framesPerPacketFor) {
  const g = /** @type {any} */ (globalThis)
  const prev = { AudioDecoder: g.AudioDecoder, EncodedAudioChunk: g.EncodedAudioChunk }
  /** @type {any[]} */
  const configured = []
  g.EncodedAudioChunk = class MockEncodedAudioChunk {
    /** @param {{ type: string, timestamp: number, data: ArrayBufferView | ArrayBuffer }} init */
    constructor(init) { this.type = init.type; this.timestamp = init.timestamp; this.data = new Uint8Array(/** @type {any} */ (init.data)) }
  }
  g.AudioDecoder = class MockAudioDecoder {
    /** @param {any} config */
    static async isConfigSupported(config) {
      const ok = ['flac', 'opus', 'vorbis', 'mp3', 'mp4a.40.2'].includes(config.codec)
      return { supported: ok, config }
    }
    /** @param {{ output: (frame: any) => void, error: (e: any) => void }} init */
    constructor({ output, error }) {
      this._output = output
      this._error = error
      this.state = 'unconfigured'
      this.decodeQueueSize = 0
      this.ondequeue = null
      /** @type {any} */
      this._config = null
      this._pktIndex = 0
    }
    /** @param {any} config */
    configure(config) {
      this._config = config
      this.state = 'configured'
      configured.push(config)
    }
    /** @param {any} chunk */
    decode(chunk) {
      if (this.state !== 'configured') throw new Error('closed')
      const n = framesPerPacketFor(this._config, chunk, this._pktIndex++)
      const chs = this._config.numberOfChannels
      const rate = this._config.sampleRate
      if (n <= 0) return
      const planes = Array.from({ length: chs }, (_, c) => {
        const arr = new Float32Array(n)
        for (let i = 0; i < n; i++) arr[i] = ((c + 1) * 0.1) + ((i % 64) / 1000)
        return arr
      })
      this._output({
        sampleRate: rate,
        numberOfChannels: chs,
        numberOfFrames: n,
        copyTo(/** @type {Float32Array} */ dest, { planeIndex = 0, frameOffset = 0, frameCount = n }) {
          dest.set(planes[planeIndex].subarray(frameOffset, frameOffset + frameCount))
        },
        close() {}
      })
    }
    async flush() {}
    close() { this.state = 'closed' }
  }
  t.after(() => {
    if (prev.AudioDecoder === undefined) delete g.AudioDecoder
    else g.AudioDecoder = prev.AudioDecoder
    if (prev.EncodedAudioChunk === undefined) delete g.EncodedAudioChunk
    else g.EncodedAudioChunk = prev.EncodedAudioChunk
  })
  return { configured }
}

test('protocol: clamped range headers, audio MIME validation, and HTTP 416 / trouble error mapping', () => {
  assert.equal(isAudioMime('audio/flac'), true)
  assert.equal(isAudioMime('audio/mp4'), true)
  assert.equal(isAudioMime('audio/ogg'), true)
  assert.equal(isAudioMime('audio/mpeg'), true)
  assert.equal(isAudioMime('audio/aac'), true)
  assert.equal(isAudioMime('application/octet-stream'), true)
  assert.equal(isAudioMime('text/html'), false)
  assert.equal(isAudioMime('image/png'), false)

  assert.deepEqual(
    parseClampedRangeHeader('bytes=32-1572895', MAX_FETCH_RANGE_BYTES),
    { offset: 32, length: MAX_FETCH_RANGE_BYTES, requestedLength: 1572864 }
  )
  assert.deepEqual(
    parseClampedRangeHeader('bytes=0-4095', MAX_FETCH_RANGE_BYTES),
    { offset: 0, length: 4096, requestedLength: 4096 }
  )
  assert.throws(() => parseClampedRangeHeader('bytes=10-5'), { code: 'invalid_params' })
  assert.throws(() => parseClampedRangeHeader('bytes=-10'), { code: 'invalid_params' })

  const r416 = audioErrorResponse(Object.assign(new Error('range_out_of_bounds'), { code: 'invalid_params' }))
  assert.equal(r416.status, 416)
  const rFormat = audioErrorResponse(Object.assign(new Error('format'), { code: 'invalid_params' }))
  assert.equal(rFormat.status, 404)
  assert.deepEqual(rFormat.headers.get('content-type'), 'application/json')
  const rRate = audioErrorResponse(Object.assign(new Error('too_many_requests'), { code: 'rate_limited' }))
  assert.equal(rRate.status, 429)
})

test('indexing, MIME propagation, 416 EOF and trouble reporting across all compressed and PCM formats', async (t) => {
  const base = await mkdtemp(join(tmpdir(), 'shelfworn-orca-index-'))
  const sampleRoot = join(base, 'sample')
  const albumDir = join(sampleRoot, 'Format Lab', 'All Formats')
  await mkdir(albumDir, { recursive: true })
  const artist = 'Format Lab', album = 'All Formats'

  /** @type {Array<[string, Buffer, string, string | null]>} */
  const files = [
    ['01 - Track FLAC.flac', makeFlac(96000, { title: 'Track FLAC', artist, album, track: 1 }), 'FLAC', 'audio/flac'],
    ['02 - Track ALAC.m4a', makeAlacMp4(96000, { title: 'Track ALAC', artist, album, track: 2 }), 'ALAC', 'audio/mp4'],
    ['03 - Track AAC.m4a', makeAacMp4(94, { title: 'Track AAC', artist, album, track: 3 }), 'AAC', 'audio/mp4'],
    ['04 - Track ADTS.aac', makeAdtsAac(94), 'AAC', 'audio/aac'],
    ['05 - Track Opus.opus', makeOggOpus(100, { title: 'Track Opus', artist, album, track: 5 }), 'Opus', 'audio/ogg'],
    ['06 - Track Vorbis.ogg', makeOggVorbis(750, { title: 'Track Vorbis', artist, album, track: 6 }), 'Vorbis', 'audio/ogg'],
    ['07 - Track MP3.mp3', makeMp3(84), 'MP3', 'audio/mpeg'],
    ['08 - Track AIFF.aiff', makeAiff(96000), 'AIFF', 'audio/aiff'],
    ['09 - Track WAV.wav', wavBytes(2, 1), 'WAV', 'audio/wav'],
    ['10 - Unsupported.wma', Buffer.alloc(256, 0xaa), 'WMA', null]
  ]
  for (const [name, buf] of files) await writeFile(join(albumDir, name), buf)

  /** @type {Map<string, any>} */
  const handlers = new Map()
  const stop = registerLocal({
    panels: { handle(name, handler) { handlers.set(name, handler); return { dispose: () => {} } } }
  }, { sampleRoot, dataDir: join(base, 'data') })
  t.after(async () => { await stop(); await rm(base, { recursive: true, force: true }) })

  /** @param {string} name @param {unknown} input */
  const call = (name, input) => handlers.get(name)(input, { panel: PANEL, signal: zero() })
  const bridge = createLocalBridge((name, input) => call(name, input))
  const listed = await bridge.library()
  assert.equal(listed.albums.length, 1)
  const tracks = await bridge.tracks(listed.albums[0].id)
  assert.equal(tracks.length, files.length)

  for (let i = 0; i < files.length; i++) {
    const [, buf, expectedCodec, expectedMime] = files[i]
    const track = tracks[i]
    assert.equal(track.codec, expectedCodec, `track ${i + 1} codec`)
    if (expectedMime === null) {
      assert.equal(track.trouble, 'format')
      const res = await bridge.localFetch(`/api/audio/${track.id}`, { headers: { range: 'bytes=0-15' } })
      assert.equal(res.status, 404)
      assert.deepEqual(await res.json(), { error: 'format' })
      continue
    }
    assert.equal(track.trouble, null)
    assert.ok(track.seconds > 0)

    const raw = await call('local.audio', { trackId: track.id, offset: 0, length: Math.min(64, buf.length) })
    assert.equal(raw.type, expectedMime)
    assert.deepEqual(Buffer.from(raw.base64, 'base64'), buf.subarray(0, raw.length))

    const fetched = await bridge.localFetch(`/api/audio/${track.id}`, { headers: { range: 'bytes=0-31' } })
    assert.equal(fetched.status, 206)
    assert.equal(fetched.headers.get('content-type'), expectedMime)
    assert.equal(fetched.headers.get('content-range'), `bytes 0-31/${buf.length}`)

    const eof = await bridge.localFetch(`/api/audio/${track.id}`, { headers: { range: `bytes=${buf.length}-${buf.length + 15}` } })
    assert.equal(eof.status, 416)
  }
})

test('embedded cover art in a compressed FLAC file > 4 MiB is served safely while oversized standalone covers remain rejected', async (t) => {
  const base = await mkdtemp(join(tmpdir(), 'shelfworn-orca-cover-'))
  const sampleRoot = join(base, 'sample')
  const embeddedDir = join(sampleRoot, 'Format Lab', 'Embedded Art Album')
  const hugeCoverDir = join(sampleRoot, 'Format Lab', 'Huge Cover Album')
  await mkdir(embeddedDir, { recursive: true })
  await mkdir(hugeCoverDir, { recursive: true })

  const png = coverPng(32)
  const flacWithArt = makeFlac(4096, { title: 'Art Track', artist: 'Format Lab', album: 'Embedded Art Album', track: 1 }, {
    coverPng: png,
    paddingBytes: 4 * 1024 * 1024 + 64 * 1024
  })
  assert.ok(flacWithArt.length > 4 * 1024 * 1024)
  await writeFile(join(embeddedDir, '01 - Art Track.flac'), flacWithArt)

  await writeFile(join(hugeCoverDir, '01 - Plain.wav'), wavBytes(1, 1))
  await writeFile(join(hugeCoverDir, 'cover.png'), Buffer.concat([png, Buffer.alloc(4 * 1024 * 1024 + 1024)]))

  /** @type {Map<string, any>} */
  const handlers = new Map()
  const stop = registerLocal({
    panels: { handle(name, handler) { handlers.set(name, handler); return { dispose: () => {} } } }
  }, { sampleRoot, dataDir: join(base, 'data') })
  t.after(async () => { await stop(); await rm(base, { recursive: true, force: true }) })

  /** @param {string} name @param {unknown} input */
  const call = (name, input) => handlers.get(name)(input, { panel: PANEL, signal: zero() })
  const albums = (await call('local.library', {})).albums
  const embeddedAlbum = albums.find((/** @type {any} */ a) => a.title === 'Embedded Art Album')
  const hugeAlbum = albums.find((/** @type {any} */ a) => a.title === 'Huge Cover Album')
  assert.ok(embeddedAlbum && embeddedAlbum.hasCover)
  assert.ok(hugeAlbum && hugeAlbum.hasCover)

  const got = await call('local.cover', { albumId: embeddedAlbum.id })
  assert.equal(got.mime, 'image/png')
  assert.equal(got.bytes, png.length)
  assert.deepEqual(Buffer.from(got.dataUrl.split(',')[1], 'base64'), png)

  const rejected = await call('local.cover', { albumId: hugeAlbum.id })
  assert.equal(rejected.dataUrl, null)
})

test('container demuxing, AudioDecoderConfig, seeking, and reverse-buffer feeding across compressed formats', async (t) => {
  const base = await mkdtemp(join(tmpdir(), 'shelfworn-orca-demux-'))
  const sampleRoot = join(base, 'sample')
  const albumDir = join(sampleRoot, 'Format Lab', 'Demux Suite')
  await mkdir(albumDir, { recursive: true })
  const artist = 'Format Lab', album = 'Demux Suite'

  const totalSamples = 120000
  const entries = [
    { name: '01 - FLAC.flac', buf: makeFlac(totalSamples, { title: 'FLAC', artist, album, track: 1 }), codec: 'flac', hasDesc: true, pureJs: false },
    { name: '02 - ALAC.m4a', buf: makeAlacMp4(totalSamples, { title: 'ALAC', artist, album, track: 2 }), codec: null, hasDesc: false, pureJs: true },
    { name: '03 - ALAC EndMoov.m4a', buf: makeAlacMp4(totalSamples, { title: 'ALAC EndMoov', artist, album, track: 3 }, { moovAtEnd: true }), codec: null, hasDesc: false, pureJs: true },
    { name: '04 - AAC.m4a', buf: makeAacMp4(118, { title: 'AAC', artist, album, track: 4 }), codec: 'mp4a.40.2', hasDesc: true, pureJs: false },
    { name: '05 - ADTS.aac', buf: makeAdtsAac(118), codec: 'mp4a.40.2', hasDesc: false, pureJs: false },
    { name: '06 - Opus.opus', buf: makeOggOpus(126, { title: 'Opus', artist, album, track: 6 }), codec: 'opus', hasDesc: false, pureJs: false },
    { name: '07 - Vorbis.ogg', buf: makeOggVorbis(940, { title: 'Vorbis', artist, album, track: 7 }), codec: 'vorbis', hasDesc: true, pureJs: false },
    { name: '08 - MP3 CBR.mp3', buf: makeMp3(105), codec: 'mp3', hasDesc: false, pureJs: false },
    { name: '09 - MP3 Xing.mp3', buf: makeMp3(105, { withXing: true }), codec: 'mp3', hasDesc: false, pureJs: false }
  ]
  for (const e of entries) await writeFile(join(albumDir, e.name), e.buf)

  /** @type {Map<string, any>} */
  const handlers = new Map()
  const stop = registerLocal({
    panels: { handle(name, handler) { handlers.set(name, handler); return { dispose: () => {} } } }
  }, { sampleRoot, dataDir: join(base, 'data') })
  t.after(async () => { await stop(); await rm(base, { recursive: true, force: true }) })

  const bridge = createLocalBridge((name, input) => handlers.get(name)(input, { panel: PANEL, signal: zero() }))
  const albumInfo = (await bridge.library()).albums[0]
  const tracks = await bridge.tracks(albumInfo.id)

  const { configured } = installMockWebCodecs(t, (cfg, chunk, idx) => {
    if (cfg.codec === 'flac') {
      const bsCode = chunk.data[2] >> 4
      if (bsCode === 0x0c) return 4096
      if (bsCode === 0x07) {
        let p = 4
        if (chunk.data[p] & 0x80) p += Math.clz32(~(chunk.data[p] << 24))
        else p += 1
        return ((chunk.data[p] << 8) | chunk.data[p + 1]) + 1
      }
      return 4096
    }
    if (cfg.codec === 'mp4a.40.2') return 1024
    if (cfg.codec === 'opus') return 960
    if (cfg.codec === 'vorbis') return idx === 0 ? 0 : 128
    if (cfg.codec === 'mp3') return 1152
    return 1024
  })

  for (let i = 0; i < entries.length; i++) {
    const spec = entries[i]
    const track = tracks[i]
    /** @type {Array<{ from: number, length: number, type: string }>} */
    const log = []
    const file = makeBridgeFile(bridge, track.id, spec.buf.length, log)
    const sound = await openSound(file)
    assert.equal(sound.rate, RATE, spec.name)
    assert.equal(sound.channels, CHANNELS, spec.name)
    assert.ok(sound.samples > 48000)

    if (spec.pureJs) {
      assert.equal(sound.config, null)
    } else {
      assert.ok(sound.config)
      assert.equal(sound.config.codec, spec.codec)
      assert.equal(sound.config.sampleRate, RATE)
      assert.equal(sound.config.numberOfChannels, CHANNELS)
      assert.equal(Boolean(sound.config.description), spec.hasDesc)
      if (spec.codec === 'flac') {
        const desc = /** @type {Uint8Array} */ (sound.config.description)
        assert.equal(desc.length, 42)
        assert.equal(Buffer.from(desc.subarray(0, 4)).toString('latin1'), 'fLaC')
        assert.equal(desc[4], 0x80)
      }
      if (spec.codec === 'vorbis') {
        const desc = /** @type {Uint8Array} */ (sound.config.description)
        assert.equal(desc[0], 2)
      }
    }

    let fwdCount = 0
    for await (const block of blocks(sound, 0, 24000, () => true)) fwdCount += block[0].length
    assert.equal(fwdCount, 24000)

    let seekCount = 0
    for await (const block of blocks(sound, 48000, 72000, () => true)) seekCount += block[0].length
    assert.equal(seekCount, 24000)

    for (const [revStart, revEnd] of [[72000, 96000], [48000, 72000]]) {
      let revCount = 0
      const parts = []
      for await (const block of blocks(sound, revStart, revEnd, () => true)) {
        revCount += block[0].length
        parts.push(block)
      }
      assert.equal(revCount, revEnd - revStart)
      if (spec.pureJs) {
        assert.equal(parts[0][0][0], pcmSample(revStart, 0) / 32768)
      }
    }
    assert.ok(log.every((r) => r.length >= 1 && r.length <= MAX_TRANSFER_BYTES))
  }
  assert.ok(configured.length >= 7)
})

test('built feeder-worker.js plays MP4/ALAC with a >1.3 MiB moov box cleanly through clamped transfers into Reel', { timeout: 30_000 }, async (t) => {
  const base = await mkdtemp(join(tmpdir(), 'shelfworn-orca-largemoov-'))
  const sampleRoot = join(base, 'sample')
  const albumDir = join(sampleRoot, 'Format Lab', 'Large Moov Album')
  await mkdir(albumDir, { recursive: true })

  const totalSamples = 96000
  const alacBytes = makeAlacMp4(totalSamples, { title: 'Large Moov ALAC', artist: 'Format Lab', album: 'Large Moov Album', track: 1 }, {
    extraMoovBytes: 1_300_000
  })
  assert.ok(alacBytes.length > 1_500_000)
  await writeFile(join(albumDir, '01 - Large Moov ALAC.m4a'), alacBytes)

  /** @type {Map<string, any>} */
  const handlers = new Map()
  const stop = registerLocal({
    panels: { handle(name, handler) { handlers.set(name, handler); return { dispose: () => {} } } }
  }, { sampleRoot, dataDir: join(base, 'data') })
  t.after(async () => { await stop(); await rm(base, { recursive: true, force: true }) })

  const bridge = createLocalBridge((name, input) => handlers.get(name)(input, { panel: PANEL, signal: zero() }))
  const album = (await bridge.library()).albums[0]
  const track = (await bridge.tracks(album.id))[0]
  assert.equal(track.codec, 'ALAC')

  const env = await createBuiltFeederHarness(t)
  const run = await startTrack(env, { bridge, trackId: track.id })
  await run.waitForFrames(HZ)

  assert.ok(run.audioRequests.length >= 10)
  assert.ok(run.audioRequests.every((r) => r.length >= 1 && r.length <= MAX_TRANSFER_BYTES))

  const out = [new Float32Array(BLOCK), new Float32Array(BLOCK)]
  for (let i = 0; i < 100; i++) {
    out[0].fill(0); out[1].fill(0)
    run.reel.process([], [out])
  }
  for (let i = 0; i < BLOCK; i++) {
    const at = 99 * BLOCK + i
    assert.equal(out[0][i], pcmSample(at, 0) / 32768)
    assert.equal(out[1][i], pcmSample(at, 1) / 32768)
  }

  run.reel.port.onmessage?.(new MessageEvent('message', { data: { session: 1, grab: true } }))
  const before = run.reel.played
  let stamp = 0
  for (let i = 0; i < 20; i++) {
    stamp += 8
    run.reel.port.onmessage?.(new MessageEvent('message', { data: { session: 1, deltaSeconds: -0.008, atMilliseconds: stamp } }))
    run.reel.process([], [out])
    run.reel.process([], [out])
    run.reel.process([], [out])
  }
  assert.ok(run.reel.played < before - 1000)
  assert.ok(run.reel.rate < -0.5)

  run.quit()
  await wait(50)
  run.close()
})

test('built feeder-worker.js feeds FLAC through AudioDecoder into Reel cleanly', { timeout: 30_000 }, async (t) => {
  const base = await mkdtemp(join(tmpdir(), 'shelfworn-orca-flac-feeder-'))
  const sampleRoot = join(base, 'sample')
  const albumDir = join(sampleRoot, 'Format Lab', 'FLAC Feeder')
  await mkdir(albumDir, { recursive: true })
  const flacBytes = makeFlac(96000, { title: 'Feeder FLAC', artist: 'Format Lab', album: 'FLAC Feeder', track: 1 })
  await writeFile(join(albumDir, '01 - Feeder FLAC.flac'), flacBytes)

  /** @type {Map<string, any>} */
  const handlers = new Map()
  const stop = registerLocal({
    panels: { handle(name, handler) { handlers.set(name, handler); return { dispose: () => {} } } }
  }, { sampleRoot, dataDir: join(base, 'data') })
  t.after(async () => { await stop(); await rm(base, { recursive: true, force: true }) })

  const { configured } = installMockWebCodecs(t, (_cfg, chunk) => {
    const bsCode = chunk.data[2] >> 4
    if (bsCode === 0x0c) return 4096
    let p = 4
    if (chunk.data[p] & 0x80) p += Math.clz32(~(chunk.data[p] << 24))
    else p += 1
    return ((chunk.data[p] << 8) | chunk.data[p + 1]) + 1
  })

  const bridge = createLocalBridge((name, input) => handlers.get(name)(input, { panel: PANEL, signal: zero() }))
  const album = (await bridge.library()).albums[0]
  const track = (await bridge.tracks(album.id))[0]
  assert.equal(track.codec, 'FLAC')

  const env = await createBuiltFeederHarness(t)
  const run = await startTrack(env, { bridge, trackId: track.id })
  await run.waitForFrames(HZ)

  assert.ok(configured.some((c) => c.codec === 'flac' && c.sampleRate === RATE && c.numberOfChannels === CHANNELS && c.description?.length === 42))
  assert.ok(run.receivedByReel.some((m) => m.at === 0 && m.sound))
  assert.ok(run.audioRequests.every((r) => r.length <= MAX_TRANSFER_BYTES))

  run.quit()
  await wait(50)
  run.close()
})
