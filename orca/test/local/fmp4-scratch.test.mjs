// SPDX-License-Identifier: GPL-3.0-or-later
// Automated tests for fragmented .m4a (fMP4: moov+mvex + moof/mdat) audio files:
// - Local forward & reverse audible scratch of synthetic fMP4 through built
//   orca/panel/feeder-worker.js + upstream src/players/reel.js AudioWorklet
// - Zero modifications to any source audio file (before/after SHA-256)
// - Read-only Node duration probe (fmp4-meta.mjs) + local-library.mjs indexing
// - Bounds/amplification security hardening for crafted fMP4 inputs

import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { createLocalBridge } from '../../panel/src/local/bridge.js'
import { openMp4 } from '../../panel/src/local/fmp4.js'
import { probeFmp4DurationSeconds } from '../../worker/fmp4-meta.mjs'
import { registerLocal } from '../../worker/local-bridge.mjs'
import { BLOCK, createBuiltFeederHarness, startTrack, wait } from '../helpers/built-feeder-harness.mjs'

const PANEL = { id: 'fmp4-scratch-panel', surface: 'panel', contributionId: 'local-library' }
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

/** @param {number} i @param {number} ch */
function pcmSample(i, ch) {
  const t = i / RATE
  const f = ch === 0 ? 220 + 140 * t : 330 + 90 * t
  const raw = Math.sin(2 * Math.PI * f * t) + 0.3 * Math.sin(4 * Math.PI * f * t)
  const asym = raw >= 0 ? raw * 0.55 : raw * 0.30
  return Math.max(-32768, Math.min(32767, Math.round(asym * 32767)))
}

/** @param {string} type @param {...Buffer} parts */
function mp4Box(type, ...parts) {
  const body = Buffer.concat(parts)
  const out = Buffer.alloc(8 + body.length)
  out.writeUInt32BE(out.length, 0)
  out.write(type, 4, 4, 'latin1')
  body.copy(out, 8)
  return out
}

/** @param {string} type @param {number} version @param {number} flags @param {...Buffer} parts */
function mp4FullBox(type, version, flags, ...parts) {
  const head = Buffer.alloc(4)
  head[0] = version
  head[1] = (flags >> 16) & 0xff
  head[2] = (flags >> 8) & 0xff
  head[3] = flags & 0xff
  return mp4Box(type, head, ...parts)
}

/** @param {string} type @param {number} dataType @param {Buffer} payload */
function itunesAtom(type, dataType, payload) {
  const head = Buffer.alloc(8)
  head.writeUInt32BE(dataType, 0)
  return mp4Box(type, mp4Box('data', head, payload))
}

/**
 * Build a deterministic synthetic fragmented MP4 (.m4a fMP4):
 * - ftyp (dash / iso6 / mp41 / M4A )
 * - moov with mvhd.duration = 0, mvex/trex, empty stsz/stsc/stco/stts
 * - multiple moof (mfhd + traf [tfhd default-base-is-moof + tfdt + trun data_offset + sizes]) + mdat fragments
 * @param {{ codec: string, codecBox: Buffer, packets: Array<{ bytes: Buffer, samples: number }>, samplesPerPacket: number, meta: { title: string, artist: string, album: string, track: number }, packetsPerFrag?: number, includeSidx?: boolean }} opts
 */
function buildSyntheticFragmentedM4a({ codec, codecBox, packets, samplesPerPacket, meta, packetsPerFrag = 4, includeSidx = false }) {
  const ftyp = mp4Box('ftyp', Buffer.from('M4A \x00\x00\x00\x00M4A iso6dashmp41', 'latin1'))

  // Empty sample tables inside moov (signature of fragmented fMP4)
  const sampleEntry = Buffer.alloc(28)
  sampleEntry.writeUInt16BE(1, 6)
  sampleEntry.writeUInt16BE(CHANNELS, 16)
  sampleEntry.writeUInt16BE(16, 18)
  sampleEntry.writeUInt32BE((RATE << 16) >>> 0, 24)
  const stsdEntry = mp4Box(codec, sampleEntry, codecBox)
  const stsdCount = Buffer.alloc(4); stsdCount.writeUInt32BE(1, 0)
  const stsd = mp4FullBox('stsd', 0, 0, stsdCount, stsdEntry)
  const stts = mp4FullBox('stts', 0, 0, Buffer.alloc(4))
  const stsc = mp4FullBox('stsc', 0, 0, Buffer.alloc(4))
  const stsz = mp4FullBox('stsz', 0, 0, Buffer.alloc(8))
  const stco = mp4FullBox('stco', 0, 0, Buffer.alloc(4))

  // mvhd with duration = 0 (real duration lives in fragments)
  const mvhdBuf = Buffer.alloc(96)
  mvhdBuf.writeUInt32BE(RATE, 8)
  mvhdBuf.writeUInt32BE(0, 12)
  mvhdBuf.writeUInt32BE(2, 92)
  const mvhd = mp4FullBox('mvhd', 0, 0, mvhdBuf)

  const tkhdBuf = Buffer.alloc(80)
  tkhdBuf.writeUInt32BE(1, 8)
  const tkhd = mp4FullBox('tkhd', 0, 3, tkhdBuf)

  const mdhdBuf = Buffer.alloc(20)
  mdhdBuf.writeUInt32BE(RATE, 8)
  mdhdBuf.writeUInt32BE(0, 12)
  const mdhd = mp4FullBox('mdhd', 0, 0, mdhdBuf)

  const hdlr = mp4FullBox('hdlr', 0, 0, Buffer.alloc(4), Buffer.from('soun', 'latin1'), Buffer.alloc(16))
  const stbl = mp4Box('stbl', stsd, stts, stsc, stsz, stco)
  const trak = mp4Box('trak', tkhd, mp4Box('mdia', mdhd, hdlr, mp4Box('minf', stbl)))

  const trexBuf = Buffer.alloc(20)
  trexBuf.writeUInt32BE(1, 0)
  trexBuf.writeUInt32BE(1, 4)
  trexBuf.writeUInt32BE(samplesPerPacket, 8)
  trexBuf.writeUInt32BE(0, 12)
  const mvex = mp4Box('mvex', mp4FullBox('trex', 0, 0, trexBuf))

  const trkn = Buffer.alloc(8); trkn.writeUInt16BE(meta.track, 2)
  const ilst = mp4Box('ilst',
    itunesAtom('\xa9nam', 1, Buffer.from(meta.title, 'utf8')),
    itunesAtom('\xa9ART', 1, Buffer.from(meta.artist, 'utf8')),
    itunesAtom('\xa9alb', 1, Buffer.from(meta.album, 'utf8')),
    itunesAtom('trkn', 0, trkn)
  )
  const udta = mp4Box('udta', mp4FullBox('meta', 0, 0, mp4FullBox('hdlr', 0, 0, Buffer.alloc(4), Buffer.from('mdir', 'latin1'), Buffer.alloc(12)), ilst))
  const moov = mp4Box('moov', mvhd, trak, mvex, udta)

  /** @type {Buffer[]} */
  const fragments = []
  let seq = 1
  let decodeTime = 0
  for (let i = 0; i < packets.length; i += packetsPerFrag) {
    const slice = packets.slice(i, i + packetsPerFrag)
    const mfhdBuf = Buffer.alloc(4); mfhdBuf.writeUInt32BE(seq++, 0)
    const mfhd = mp4FullBox('mfhd', 0, 0, mfhdBuf)

    const tfhdBuf = Buffer.alloc(4); tfhdBuf.writeUInt32BE(1, 0)
    const tfhd = mp4FullBox('tfhd', 0, 0x020000, tfhdBuf)

    const tfdtBuf = Buffer.alloc(4); tfdtBuf.writeUInt32BE(decodeTime >>> 0, 0)
    const tfdt = mp4FullBox('tfdt', 0, 0, tfdtBuf)

    /** @param {number} dataOffset */
    const buildMoof = (dataOffset) => {
      const trunBody = Buffer.alloc(8 + slice.length * 8)
      trunBody.writeUInt32BE(slice.length, 0)
      trunBody.writeInt32BE(dataOffset, 4)
      for (let k = 0; k < slice.length; k++) {
        trunBody.writeUInt32BE(slice[k].samples, 8 + k * 8)
        trunBody.writeUInt32BE(slice[k].bytes.length, 12 + k * 8)
      }
      const trun = mp4FullBox('trun', 0, 0x000301, trunBody)
      return mp4Box('moof', mfhd, mp4Box('traf', tfhd, tfdt, trun))
    }

    const moofSize = buildMoof(0).length
    const moof = buildMoof(moofSize + 8)
    const mdat = mp4Box('mdat', ...slice.map((s) => s.bytes))
    fragments.push(moof, mdat)
    for (const s of slice) decodeTime += s.samples
  }

  let sidx = Buffer.alloc(0)
  if (includeSidx) {
    const sidxBody = Buffer.alloc(20 + 12)
    sidxBody.writeUInt32BE(1, 0)
    sidxBody.writeUInt32BE(RATE, 4)
    sidxBody.writeUInt16BE(1, 18)
    sidxBody.writeUInt32BE(decodeTime, 24)
    sidx = mp4FullBox('sidx', 0, 0, sidxBody)
  }

  return Buffer.concat([ftyp, moov, sidx, ...fragments])
}

/** @param {number} totalSamples @param {{ title: string, artist: string, album: string, track: number }} meta */
function makeSyntheticFmp4Alac(totalSamples, meta) {
  const perPacket = 4096
  const packets = []
  for (let pos = 0; pos < totalSamples; pos += perPacket) {
    const n = Math.min(perPacket, totalSamples - pos)
    const bw = new MsbBitWriter()
    bw.write(1, 3); bw.write(0, 16); bw.write(n !== perPacket ? 1 : 0, 1); bw.write(0, 2); bw.write(1, 1)
    if (n !== perPacket) bw.write(n, 32)
    for (let i = 0; i < n; i++) { bw.writeSigned(pcmSample(pos + i, 0), 16); bw.writeSigned(pcmSample(pos + i, 1), 16) }
    bw.write(7, 3)
    packets.push({ bytes: bw.toBuffer(), samples: n })
  }
  const cookie = Buffer.alloc(24)
  cookie.writeUInt32BE(perPacket, 0); cookie[5] = 16; cookie[6] = 40; cookie[7] = 10; cookie[8] = 14; cookie[9] = CHANNELS; cookie.writeUInt32BE(RATE, 20)
  return buildSyntheticFragmentedM4a({ codec: 'alac', codecBox: mp4FullBox('alac', 0, 0, cookie), packets, samplesPerPacket: perPacket, meta })
}

/** @param {number} packetCount @param {{ title: string, artist: string, album: string, track: number }} meta */
function makeSyntheticFmp4Aac(packetCount, meta) {
  const asc = Buffer.from([0x11, 0x90])
  const decSpec = Buffer.concat([Buffer.from([0x05, asc.length]), asc])
  const decCfgBody = Buffer.concat([Buffer.from([0x40, 0x15, 0, 0, 0, 0, 1, 0xf4, 0, 0, 1, 0xf4, 0]), decSpec])
  const esBody = Buffer.concat([Buffer.from([0, 1, 0, 0x04, decCfgBody.length]), decCfgBody, Buffer.from([0x06, 1, 2])])
  const esds = mp4FullBox('esds', 0, 0, Buffer.from([0x03, esBody.length]), esBody)
  const packets = Array.from({ length: packetCount }, (_, i) => ({
    bytes: Buffer.from([0x21, i & 0xff, (i >> 8) & 0xff, 0, 0, 0, 0, 0]),
    samples: 1024
  }))
  return buildSyntheticFragmentedM4a({ codec: 'mp4a', codecBox: esds, packets, samplesPerPacket: 1024, meta, includeSidx: true })
}

/** @param {Buffer} buf */
function sha256(buf) {
  return createHash('sha256').update(buf).digest('hex')
}

/** @param {any} reel @param {number} count */
function renderReelBlocks(reel, count) {
  const left = new Float32Array(count * BLOCK)
  const right = new Float32Array(count * BLOCK)
  for (let i = 0; i < count; i++) {
    const out = [new Float32Array(BLOCK), new Float32Array(BLOCK)]
    reel.process([], [out])
    left.set(out[0], i * BLOCK)
    right.set(out[1], i * BLOCK)
  }
  return [left, right]
}

/** @param {Float32Array} samples */
const rms = (samples) => Math.sqrt(samples.reduce((acc, s) => acc + s * s, 0) / Math.max(1, samples.length))

test('synthetic fragmented .m4a (fMP4 ALAC + AAC) indexes duration read-only, plays, seeks, scratches forward & backward audibly in Reel, with zero file modification', async (t) => {
  const base = await mkdtemp(join(tmpdir(), 'shelfworn-fmp4-test-'))
  t.after(() => rm(base, { recursive: true, force: true }))
  const albumDir = join(base, 'music', 'Synthetic Downloads', 'Fragmented Study')
  await mkdir(albumDir, { recursive: true })

  // 2.0 seconds of asymmetric ALAC fMP4 + 64 frames of AAC fMP4
  const alacPath = join(albumDir, '01 - Fragmented Scratch.m4a')
  const aacPath = join(albumDir, '02 - Fragmented AAC.m4a')
  const alacBuf = makeSyntheticFmp4Alac(RATE * 2, { title: 'Fragmented Scratch', artist: 'Synthetic Downloads', album: 'Fragmented Study', track: 1 })
  const aacBuf = makeSyntheticFmp4Aac(64, { title: 'Fragmented AAC', artist: 'Synthetic Downloads', album: 'Fragmented Study', track: 2 })
  await writeFile(alacPath, alacBuf)
  await writeFile(aacPath, aacBuf)

  const alacBeforeHash = sha256(await readFile(alacPath))
  const aacBeforeHash = sha256(await readFile(aacPath))

  // 1. Read-only Node duration probe works when mvhd.duration === 0
  const alacDur = await probeFmp4DurationSeconds(alacPath)
  const aacDur = await probeFmp4DurationSeconds(aacPath)
  assert.ok(alacDur !== null && Math.abs(alacDur - 2.0) < 0.02, `expected ~2.0s ALAC fMP4, got ${alacDur}`)
  assert.ok(aacDur !== null && Math.abs(aacDur - (64 * 1024) / RATE) < 0.02, `expected ~1.365s AAC fMP4, got ${aacDur}`)

  // 2. Direct fMP4 AAC reader returns valid WebCodecs AudioDecoderConfig + random-access packet seeking
  const aacSound = await openMp4({
    total: aacBuf.length,
    read: async (from, size = 1 << 17) => new Uint8Array(aacBuf.subarray(from, Math.min(aacBuf.length, from + size)))
  })
  assert.equal(aacSound.rate, RATE)
  assert.equal(aacSound.channels, CHANNELS)
  assert.equal(aacSound.samples, 64 * 1024)
  assert.equal(aacSound.config?.codec, 'mp4a.40.2')
  const seeked = await aacSound.from(32 * 1024)
  const firstBatch = (await seeked.pieces[Symbol.asyncIterator]().next()).value
  assert.ok(Array.isArray(firstBatch) && firstBatch.length > 0)

  // 3. Full local-bridge + built feeder-worker.js + Reel AudioWorklet forward & backward audible scratch
  /** @type {Map<string, Function>} */
  const handlers = new Map()
  const stop = registerLocal({
    panels: {
      handle(/** @type {string} */ name, /** @type {Function} */ handler) {
        handlers.set(name, handler)
        return { dispose: () => handlers.delete(name) }
      }
    }
  }, { sampleRoot: join(base, 'music'), dataDir: join(base, 'data') })
  t.after(stop)

  const bridge = createLocalBridge((name, input) => {
    const fn = handlers.get(name)
    assert.ok(fn)
    return fn(input, { panel: PANEL, signal: zero() })
  })
  const lib = await bridge.library()
  assert.equal(lib.albums.length, 1)
  const tracks = await bridge.tracks(lib.albums[0].id)
  assert.equal(tracks.length, 2)
  const alacTrack = tracks.find((/** @type {any} */ tr) => tr.title === 'Fragmented Scratch')
  const aacTrack = tracks.find((/** @type {any} */ tr) => tr.title === 'Fragmented AAC')
  assert.ok(alacTrack && alacTrack.seconds > 1.9, `indexed ALAC fMP4 duration should be ~2s, got ${alacTrack?.seconds}`)
  assert.ok(aacTrack && aacTrack.seconds > 1.3, `indexed AAC fMP4 duration should be ~1.36s, got ${aacTrack?.seconds}`)

  const env = await createBuiltFeederHarness(t)
  const run = await startTrack(env, { bridge, trackId: alacTrack.id })
  t.after(() => { run.quit(); run.close() })

  await run.waitForFrames(RATE)
  assert.equal(env.workerMessages.some((/** @type {any} */ m) => m.broken), false, 'fMP4 must decode with zero broken messages')

  // Forward playback (0.5s)
  const [fwdL] = renderReelBlocks(run.reel, Math.floor((RATE * 0.5) / BLOCK))
  assert.ok(rms(fwdL) > 0.1, 'forward playback produces audible PCM')
  const afterFwdPos = run.reel.played
  assert.ok(afterFwdPos > RATE * 0.45, `expected played > 0.45s, got ${afterFwdPos}`)

  /** @param {Record<string, unknown>} msg */
  const sendReel = (msg) => run.reel.port.onmessage?.(new MessageEvent('message', { data: { session: run.reel.session, ...msg } }))

  // Grab disc & scratch backward (-1.5x over several 10ms pointer moves)
  sendReel({ grab: true })
  let stamp = 100
  const revChunks = []
  for (let i = 0; i < 12; i++) {
    stamp += 10
    sendReel({ deltaSeconds: -0.015, atMilliseconds: stamp })
    const [blk] = renderReelBlocks(run.reel, 4)
    revChunks.push(blk)
  }
  const revL = Float32Array.from(revChunks.flatMap((c) => Array.from(c)))
  assert.ok(rms(revL) > 0.08, `backward scratch produces audible reversed PCM (rms=${rms(revL)})`)
  assert.ok(run.reel.played < afterFwdPos - RATE * 0.05, `needle must move backward during reverse scratch (${run.reel.played} < ${afterFwdPos})`)

  // Hold disc still -> settles to silence
  renderReelBlocks(run.reel, 25)
  const [holdL] = renderReelBlocks(run.reel, 10)
  assert.ok(rms(holdL) < 0.01, `holding disc still settles to silence (rms=${rms(holdL)})`)

  // Forward scratch (+1.8x speed)
  const heldPos = run.reel.played
  const fastChunks = []
  for (let i = 0; i < 12; i++) {
    stamp += 10
    sendReel({ deltaSeconds: 0.018, atMilliseconds: stamp })
    const [blk] = renderReelBlocks(run.reel, 4)
    fastChunks.push(blk)
  }
  const fastFwdL = Float32Array.from(fastChunks.flatMap((c) => Array.from(c)))
  assert.ok(rms(fastFwdL) > 0.08, `forward scratch produces audible PCM (rms=${rms(fastFwdL)})`)
  assert.ok(run.reel.played > heldPos + 48 * BLOCK * 1.2, `forward scratch advances faster than 1x (${run.reel.played} > ${heldPos})`)

  // Release -> smoothly returns to 1.0x forward playback with audible PCM
  sendReel({ release: true })
  renderReelBlocks(run.reel, 40)
  const [relL] = renderReelBlocks(run.reel, 40)
  assert.ok(rms(relL) > 0.1, `release resumes audible forward playback (rms=${rms(relL)})`)
  assert.ok(Math.abs(run.reel.rate - 1) < 0.05, `release converges to ~1.0x rate (got ${run.reel.rate})`)
  await wait(20)

  // Zero modifications to any source audio file
  assert.equal(sha256(await readFile(alacPath)), alacBeforeHash, 'ALAC fMP4 source file SHA-256 unchanged')
  assert.equal(sha256(await readFile(aacPath)), aacBeforeHash, 'AAC fMP4 source file SHA-256 unchanged')
})

test('fmp4.js and fmp4-meta.mjs reject zero-size trun amplification, oversized trun, truncated stsd, and truncated esds cleanly without RangeError or OOM', async (t) => {
  const base = await mkdtemp(join(tmpdir(), 'shelfworn-fmp4-sec-'))
  t.after(() => rm(base, { recursive: true, force: true }))

  /** @param {Buffer} buf */
  const bufReader = (buf) => ({
    total: buf.length,
    read: async (/** @type {number} */ from, size = 1 << 17) => new Uint8Array(buf.subarray(from, Math.min(buf.length, from + size)))
  })

  // 1. Crafted fMP4 with trun tFlags=0, defSize=0, count=200_000 (zero-size OOM amplification)
  const ftyp = mp4Box('ftyp', Buffer.from('M4A \x00\x00\x00\x00M4A iso6dashmp41', 'latin1'))
  const asc = Buffer.from([0x11, 0x90])
  const decSpec = Buffer.concat([Buffer.from([0x05, asc.length]), asc])
  const decCfgBody = Buffer.concat([Buffer.from([0x40, 0x15, 0, 0, 0, 0, 1, 0xf4, 0, 0, 1, 0xf4, 0]), decSpec])
  const esBody = Buffer.concat([Buffer.from([0, 1, 0, 0x04, decCfgBody.length]), decCfgBody, Buffer.from([0x06, 1, 2])])
  const esds = mp4FullBox('esds', 0, 0, Buffer.from([0x03, esBody.length]), esBody)

  const sampleEntry = Buffer.alloc(28)
  sampleEntry.writeUInt16BE(1, 6)
  sampleEntry.writeUInt16BE(2, 16)
  sampleEntry.writeUInt16BE(16, 18)
  sampleEntry.writeUInt32BE((RATE << 16) >>> 0, 24)
  const stsdCount = Buffer.alloc(4); stsdCount.writeUInt32BE(1, 0)
  const validStsd = mp4FullBox('stsd', 0, 0, stsdCount, mp4Box('mp4a', sampleEntry, esds))
  /** @param {Buffer} stsdBox */
  const emptyStbl = (stsdBox) => mp4Box('stbl', stsdBox, mp4FullBox('stts', 0, 0, Buffer.alloc(4)), mp4FullBox('stsc', 0, 0, Buffer.alloc(4)), mp4FullBox('stsz', 0, 0, Buffer.alloc(8)), mp4FullBox('stco', 0, 0, Buffer.alloc(4)))
  /** @param {Buffer} stsdBox @param {number} [defSize] */
  const makeMoov = (stsdBox, defSize = 0) => {
    const mvhdBuf = Buffer.alloc(96); mvhdBuf.writeUInt32BE(RATE, 8); mvhdBuf.writeUInt32BE(2, 92)
    const tkhdBuf = Buffer.alloc(80); tkhdBuf.writeUInt32BE(1, 8)
    const mdhdBuf = Buffer.alloc(20); mdhdBuf.writeUInt32BE(RATE, 8)
    const trexBuf = Buffer.alloc(20); trexBuf.writeUInt32BE(1, 0); trexBuf.writeUInt32BE(1, 4); trexBuf.writeUInt32BE(1024, 8); trexBuf.writeUInt32BE(defSize, 12)
    return mp4Box('moov',
      mp4FullBox('mvhd', 0, 0, mvhdBuf),
      mp4Box('trak', mp4FullBox('tkhd', 0, 3, tkhdBuf), mp4Box('mdia', mp4FullBox('mdhd', 0, 0, mdhdBuf), mp4Box('minf', emptyStbl(stsdBox)))),
      mp4Box('mvex', mp4FullBox('trex', 0, 0, trexBuf))
    )
  }

  /** @param {number} count */
  const makeBadMoof = (count) => {
    const mfhd = mp4FullBox('mfhd', 0, 0, Buffer.from([0, 0, 0, 1]))
    const tfhd = mp4FullBox('tfhd', 0, 0x020000, Buffer.from([0, 0, 0, 1]))
    const trunBody = Buffer.alloc(4); trunBody.writeUInt32BE(count, 0)
    const trun = mp4FullBox('trun', 0, 0, trunBody)
    return mp4Box('moof', mfhd, mp4Box('traf', tfhd, trun))
  }

  const zeroSizeAmplify = Buffer.concat([ftyp, makeMoov(validStsd, 0), makeBadMoof(200_000), mp4Box('mdat', Buffer.alloc(16))])
  await assert.rejects(() => openMp4(bufReader(zeroSizeAmplify)), (err) => err instanceof Error && err.message === 'unreadable')

  // 2. Non-zero defSize where cursor + count * defSize > fileTotal
  const oobDefSize = Buffer.concat([ftyp, makeMoov(validStsd, 64), makeBadMoof(10_000), mp4Box('mdat', Buffer.alloc(16))])
  await assert.rejects(() => openMp4(bufReader(oobDefSize)), (err) => err instanceof Error && err.message === 'unreadable')

  // 3. Corrupt trun count > 16_777_216 in fmp4-meta.mjs returns null safely
  const absurdTrunPath = join(base, 'absurd-trun.m4a')
  await writeFile(absurdTrunPath, Buffer.concat([ftyp, makeMoov(validStsd, 0), makeBadMoof(0x10000001), mp4Box('mdat', Buffer.alloc(16))]))
  assert.equal(await probeFmp4DurationSeconds(absurdTrunPath), null)

  // 4. Truncated 16-byte stsd payload -> fails closed with Error('unreadable'), NOT uncaught RangeError
  const truncStsd = mp4FullBox('stsd', 0, 0, stsdCount, Buffer.from([0, 0, 0, 8, 0x6d, 0x70, 0x34, 0x61]))
  const truncStsdBuf = Buffer.concat([ftyp, makeMoov(truncStsd, 0)])
  await assert.rejects(() => openMp4(bufReader(truncStsdBuf)), (err) => err instanceof Error && !(err instanceof RangeError) && err.message === 'unreadable')

  // 5. Truncated esds inside valid-length mp4a sample entry -> fails closed with Error('unreadable')
  const truncEsds = mp4FullBox('esds', 0, 0, Buffer.from([0x03, 0x80, 0x80]))
  const truncEsdsStsd = mp4FullBox('stsd', 0, 0, stsdCount, mp4Box('mp4a', sampleEntry, truncEsds))
  const truncEsdsBuf = Buffer.concat([ftyp, makeMoov(truncEsdsStsd, 0)])
  await assert.rejects(() => openMp4(bufReader(truncEsdsBuf)), (err) => err instanceof Error && !(err instanceof RangeError) && err.message === 'unreadable')
})
