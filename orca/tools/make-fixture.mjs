// Deterministic, non-musical synthetic Shelfworn sample album generator.
// SPDX-License-Identifier: GPL-3.0-or-later
//
// Generates a small local album of 16-bit stereo 48 kHz WAV tracks with an
// asymmetric chirp (positive and negative halves have different amplitude), so
// scratch direction and sign can be told apart, plus one synthetic PNG cover.
// No third-party audio, artwork or metadata is used.
//
// Usage: node orca/tools/make-fixture.mjs <output-root> [--sample]

import { mkdir, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { deflateSync } from 'node:zlib'

export const TRACK_RATE = 48000
export const TRACK_CHANNELS = 2
export const TRACKS = [
  { name: '01 - Asymmetric Sweep.wav', seconds: 8, seed: 1 },
  { name: '02 - Reverse Counter.wav', seconds: 6, seed: 2 },
  { name: '03 - Hold Tone.wav', seconds: 5, seed: 3 }
]
/** Compact deterministic sample album staged inside packaged plugins when no user folder is set yet. */
export const SAMPLE_TRACKS = [
  { name: '01 - Asymmetric Sweep.wav', seconds: 4, seed: 1 },
  { name: '02 - Reverse Counter.wav', seconds: 3, seed: 2 },
  { name: '03 - Hold Tone.wav', seconds: 2, seed: 3 }
]

/**
 * Compute one floating-point synthetic sample in [-1, 1]. Asymmetric on purpose: the positive
 * half is louder than the negative half, and a slow chirp means forward and reverse do not
 * match. The waveform is smooth enough that linear interpolation is a fair independent oracle.
 * @param {number} index
 * @param {number} seed
 * @param {number} [channel]
 */
export function fixtureSample(index, seed, channel = 0) {
  const t = index / TRACK_RATE
  const carrier = 110 + seed * 17
  const phase = 2 * Math.PI * carrier * t + 0.35 * Math.sin(2 * Math.PI * (0.6 + seed * 0.1) * t) + channel * Math.PI * 0.5
  const base = Math.sin(phase)
  const asymmetric = base >= 0 ? 0.62 * base : 0.24 * base
  const counter = 0.10 * Math.sin(2 * Math.PI * (2 * carrier) * t + seed)
  const chirp = 0.06 * Math.sin(2 * Math.PI * (1.5 + seed) * t)
  return Math.max(-1, Math.min(1, asymmetric + counter + chirp))
}

/**
 * Canonical 16-bit PCM value written to the WAV file (never negative zero).
 * @param {number} index
 * @param {number} seed
 * @param {number} [channel]
 */
export function fixturePcm16(index, seed, channel = 0) {
  const value = Math.round(fixtureSample(index, seed, channel) * 32767)
  return value === 0 ? 0 : value
}

/** @param {number} seconds @param {number} seed */
export function wavBytes(seconds, seed) {
  const frames = Math.round(seconds * TRACK_RATE)
  const dataBytes = frames * TRACK_CHANNELS * 2
  const bytes = Buffer.alloc(44 + dataBytes)
  bytes.write('RIFF', 0, 'latin1')
  bytes.writeUInt32LE(36 + dataBytes, 4)
  bytes.write('WAVE', 8, 'latin1')
  bytes.write('fmt ', 12, 'latin1')
  bytes.writeUInt32LE(16, 16)
  bytes.writeUInt16LE(1, 20) // PCM
  bytes.writeUInt16LE(TRACK_CHANNELS, 22)
  bytes.writeUInt32LE(TRACK_RATE, 24)
  bytes.writeUInt32LE(TRACK_RATE * TRACK_CHANNELS * 2, 28)
  bytes.writeUInt16LE(TRACK_CHANNELS * 2, 32)
  bytes.writeUInt16LE(16, 34)
  bytes.write('data', 36, 'latin1')
  bytes.writeUInt32LE(dataBytes, 40)
  for (let i = 0; i < frames; i++) {
    const at = 44 + i * 4
    bytes.writeInt16LE(fixturePcm16(i, seed, 0), at)
    bytes.writeInt16LE(fixturePcm16(i, seed, 1), at + 2)
  }
  return bytes
}

const CRC_TABLE = (() => {
  const table = new Uint32Array(256)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    table[n] = c >>> 0
  }
  return table
})()

/** @param {Uint8Array} bytes */
function crc32(bytes) {
  let c = 0xffffffff
  for (const b of bytes) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

/** @param {string} type @param {Buffer} body */
function chunk(type, body) {
  const head = Buffer.alloc(8)
  head.writeUInt32BE(body.length, 0)
  head.write(type, 4, 'latin1')
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), body])), 0)
  return Buffer.concat([head, body, crc])
}

/** A synthetic, non-photographic 256x256 RGB PNG cover. */
export function coverPng(size = 256) {
  const raw = Buffer.alloc((size * 3 + 1) * size)
  for (let y = 0; y < size; y++) {
    const row = y * (size * 3 + 1)
    raw[row] = 0 // filter: none
    for (let x = 0; x < size; x++) {
      const dx = x - size * 0.5
      const dy = y - size * 0.42
      const inDisc = dx * dx + dy * dy < (size * 0.27) ** 2
      const inHole = dx * dx + dy * dy < (size * 0.055) ** 2
      const band = ((x + y) % 64) < 10
      let r = 22 + ((x * 3) >> 2)
      let g = 34 + (y >> 1)
      let b = 58 + ((x + y) >> 2)
      if (band) { r = 196; g = 148; b = 76 }
      if (inDisc) { r = 232; g = 226; b = 210 }
      if (inHole) { r = 14; g = 16; b = 22 }
      const at = row + 1 + x * 3
      raw[at] = r & 255
      raw[at + 1] = g & 255
      raw[at + 2] = b & 255
    }
  }
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(size, 0)
  ihdr.writeUInt32BE(size, 4)
  ihdr[8] = 8 // bit depth
  ihdr[9] = 2 // RGB
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0))
  ])
}

/**
 * @param {string} root
 * @param {{ tracks?: { name: string, seconds: number, seed: number }[] }} [options]
 */
export async function makeFixture(root, { tracks = TRACKS } = {}) {
  const target = resolve(root)
  const albumDir = join(target, 'Fixture Composer', 'Synthetic Study')
  await mkdir(albumDir, { recursive: true })
  const written = []
  for (const track of tracks) {
    const file = join(albumDir, track.name)
    await writeFile(file, wavBytes(track.seconds, track.seed))
    written.push(file)
  }
  const cover = join(albumDir, 'cover.png')
  await writeFile(cover, coverPng())
  written.push(cover)
  return { root: target, albumDir, files: written }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const out = process.argv[2]
  if (!out) throw new Error('usage: node orca/tools/make-fixture.mjs <output-root> [--sample]')
  const made = await makeFixture(out, process.argv.includes('--sample') ? { tracks: SAMPLE_TRACKS } : {})
  console.log(JSON.stringify({ root: made.root, files: made.files.map((file) => file.slice(made.root.length + 1)) }, null, 2))
}
