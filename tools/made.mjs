// Made-up music files, nobody's: for the tests and the tools. The ones ffmpeg cannot write are put together here.

/** @param {string} s */
const ascii = (s) => Buffer.from(s, 'latin1')
const u32 = (/** @type {number} */ n, big = false) => {
  const b = Buffer.alloc(4)
  if (big) b.writeUInt32BE(n)
  else b.writeUInt32LE(n)
  return b
}
const u64 = (/** @type {number} */ n, big = false) => {
  const b = Buffer.alloc(8)
  if (big) b.writeBigUInt64BE(BigInt(n))
  else b.writeBigUInt64LE(BigInt(n))
  return b
}
export const JPEG = Buffer.from('/9j/4AAQSkZJRgABAQEAYABgAAD/2wBDAAMCAgMCAgMDAwMEAwMEBQgFBQQEBQoHBwYIDAoMDAsKCwsNDhIQDQ4RDgsLEBYQERMUFRUVDA8XGBYUGBIUFRT/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AKp//2Q==', 'base64')

/** @typedef {{ title?: string, artist?: string, albumArtist?: string, album?: string, number?: number, disc?: number, year?: number, compilation?: boolean, cue?: string, picture?: Buffer, more?: Record<string, string> }} Says `more`: other names, as they are written in a FLAC */

/** @param {Says} says */
function vorbisComments({ title, artist, albumArtist, album, number, disc, year, compilation, cue, more }) {
  const lines = Object.entries({ TITLE: title, ARTIST: artist, ALBUMARTIST: albumArtist, ALBUM: album, TRACKNUMBER: number, DISCNUMBER: disc, DATE: year, COMPILATION: compilation ? 1 : undefined, CUESHEET: cue, ...more }).flatMap(([k, v]) => (v === undefined ? [] : [Buffer.from(`${k}=${v}`)]))
  return Buffer.concat([u32(4), ascii('made'), u32(lines.length), ...lines.flatMap((l) => [u32(l.length), l])])
}
/** A front cover, as a FLAC carries it. @param {Buffer} jpeg */
const pictureOf = (jpeg) => Buffer.concat([u32(3, true), u32(10, true), ascii('image/jpeg'), u32(0, true), Buffer.alloc(16), u32(jpeg.length, true), jpeg])
/** A FLAC with everything but its sound. @param {Says} says @param {{ rate?: number, seconds?: number, bits?: number }} [how] */
export function flacFile(says, { rate = 44100, seconds = 200, bits = 16 } = {}) {
  const block = (/** @type {number} */ type, /** @type {Buffer} */ body, last = false) => Buffer.concat([Buffer.from([type | (last ? 128 : 0), body.length >> 16, (body.length >> 8) & 255, body.length & 255]), body])
  const info = Buffer.alloc(34)
  info.writeUInt16BE(4096, 0)
  info.writeUInt16BE(4096, 2)
  info.writeUInt32BE(((rate << 12) | (1 << 9) | ((bits - 1) << 4)) >>> 0, 10)
  info.writeUInt32BE(rate * seconds, 14)
  const picture = says.picture && pictureOf(says.picture)
  return Buffer.concat([ascii('fLaC'), block(0, info), ...(picture ? [block(6, picture)] : []), block(4, vorbisComments(says), true), Buffer.alloc(64)])
}
/** @param {Says} says */
export function id3Tag({ title, artist, albumArtist, album, number, disc, year, picture }) {
  const frame = (/** @type {string} */ id, /** @type {Buffer} */ body) => Buffer.concat([ascii(id), u32(body.length, true), Buffer.alloc(2), body])
  const frames = Object.entries({ TIT2: title, TPE1: artist, TPE2: albumArtist, TALB: album, TRCK: number, TPOS: disc, TYER: year }).flatMap(([id, v]) => (v === undefined ? [] : [frame(id, Buffer.concat([Buffer.from([1, 0xff, 0xfe]), Buffer.from(String(v), 'utf16le')]))]))
  if (picture) frames.push(frame('APIC', Buffer.concat([ascii('\0image/jpeg\0\x03\0'), picture])))
  const body = Buffer.concat(frames)
  return Buffer.concat([ascii('ID3\x03\0\0'), Buffer.from([21, 14, 7, 0].map((s) => (body.length >> s) & 127)), body])
}
/** @param {Says} says */
export function dsfFile(says, { rate = 2822400, seconds = 100 } = {}) {
  const tag = id3Tag(says)
  const sound = Buffer.alloc(8192, 0x69)
  const fmt = Buffer.concat([ascii('fmt '), u64(52), u32(1), u32(0), u32(2), u32(2), u32(rate), u32(1), u64(rate * seconds), u32(4096), u32(0)])
  const data = Buffer.concat([ascii('data'), u64(12 + sound.length), sound])
  const at = 28 + fmt.length + data.length
  return Buffer.concat([ascii('DSD '), u64(28), u64(at + tag.length), u64(at), fmt, data, tag])
}
/** @param {Says} says */
export function dffFile(says, { rate = 2822400, size = 70560 } = {}) {
  const chunk = (/** @type {string} */ id, /** @type {Buffer} */ body) => Buffer.concat([ascii(id), u64(body.length, true), body, Buffer.alloc(body.length & 1)])
  const prop = chunk('PROP', Buffer.concat([ascii('SND '), chunk('FS  ', u32(rate, true)), chunk('CHNL', Buffer.concat([Buffer.from([0, 2]), ascii('SLFTSRGT')]))]))
  const body = Buffer.concat([ascii('DSD '), chunk('FVER', u32(0x01050000, true)), prop, chunk('DSD ', Buffer.alloc(size, 0x69)), chunk('ID3 ', id3Tag(says))])
  return chunk('FRM8', body)
}
/** Monkey's Audio, without its sound. @param {Says} says */
export function apeFile({ title, artist, album, number, year, picture }, { rate = 96000, bits = 24, seconds = 100 } = {}) {
  const head = Buffer.alloc(128)
  head.write('MAC ', 'latin1')
  head.writeUInt16LE(3990, 4)
  head.writeUInt32LE(52, 8)
  const h = 52
  const per = 73728
  head.writeUInt32LE(per, h + 4)
  head.writeUInt32LE((rate * seconds) % per, h + 8)
  head.writeUInt32LE(Math.ceil((rate * seconds) / per), h + 12)
  head.writeUInt16LE(bits, h + 16)
  head.writeUInt16LE(2, h + 18)
  head.writeUInt32LE(rate, h + 20)
  const item = (/** @type {string} */ key, /** @type {Buffer} */ body, flags = 0) => Buffer.concat([u32(body.length), u32(flags), ascii(`${key}\0`), body])
  const items = Object.entries({ Title: title, Artist: artist, Album: album, Track: number, Year: year }).flatMap(([k, v]) => (v === undefined ? [] : [item(k, Buffer.from(String(v)))]))
  if (picture) items.push(item('Cover Art (Front)', Buffer.concat([ascii('front.jpg\0'), picture]), 2))
  const body = Buffer.concat(items)
  const foot = (/** @type {number} */ flags) => Buffer.concat([ascii('APETAGEX'), u32(2000), u32(body.length + 32), u32(items.length), u32(flags), Buffer.alloc(8)])
  return Buffer.concat([head, Buffer.alloc(4096), foot(0xa0000000), body, foot(0x80000000)])
}
/** A FLAC that sounds: the frames of test/tone.flac, made for the tests, under other names. @param {Buffer} tone @param {Says} says */
export function soundingFlac(tone, says) {
  let at = 4
  for (let last = false; !last; at += 4 + tone.readUIntBE(at + 1, 3)) last = tone[at] > 127
  const block = (/** @type {number} */ type, /** @type {Buffer} */ body) => Buffer.concat([Buffer.from([type, body.length >> 16, (body.length >> 8) & 255, body.length & 255]), body])
  return Buffer.concat([ascii('fLaC'), tone.subarray(4, 42), ...(says.picture ? [block(6, pictureOf(says.picture))] : []), block(4 | 128, vorbisComments(says)), tone.subarray(at)])
}
/** Words of nobody's song, with the moment of each line or without. @param {boolean} timed */
export const wordsFile = (timed) => Array.from({ length: 28 }, (_, n) => `${timed ? `[00:${String(n * 2).padStart(2, '0')}.00]` : ''}Line ${n + 1} of the words that were made up for this`).join('\n')
/** A quiet note, sixteen bits and one channel. With no hertz it is silence. @param {number} seconds @param {number} [hertz] */
export function wavFile(seconds, hertz = 220, rate = 8000, loud = 6000) {
  const sound = Buffer.alloc(seconds * rate * 2)
  for (let i = 0; i < seconds * rate; i++) sound.writeInt16LE(Math.round(loud * Math.sin((2 * Math.PI * hertz * i) / rate)), i * 2)
  return wavOf(sound, rate)
}
/** The file of those samples, sixteen bits and one channel. @param {Buffer} sound @param {number} rate */
export function wavOf(sound, rate) {
  const u16 = (/** @type {number[]} */ ...n) => Buffer.concat(n.map((v) => Buffer.from([v & 255, v >> 8])))
  return Buffer.concat([ascii('RIFF'), u32(36 + sound.length), ascii('WAVEfmt '), u32(16), u16(1, 1), u32(rate), u32(rate * 2), u16(2, 16), ascii('data'), u32(sound.length), sound])
}
