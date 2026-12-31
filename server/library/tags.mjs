// What an audio file says about itself: names, numbers, length, and where its cover lies. Only its
// tags and headers are read, never its sound, and nothing is ever written. A file that lies in the
// cloud must not come here: opening it would download it. The ID3, FLAC and MP4 readers come from
// B-Side (MIT, see LICENSE in this folder).
import { open } from 'node:fs/promises'
import { extname } from 'node:path'
import { bestOf, MOST, syltOf, usltOf } from './lyrics.mjs'

/**
 * @typedef {{ offset: number, length: number } | { packed: true, index?: number }} Picture where an image lies in its file; `packed`: written as text among the tags
 * @typedef {{ track?: number, trackPeak?: number, album?: number, albumPeak?: number }} Gain how loud the file says it is: decibels
 *   to add, and its highest sample, where 1 is full scale
 * @typedef {{
 *   codec: string, title: string, artist: string, albumArtist: string, album: string,
 *   number: number | null, disc: number | null, year: number | null, compilation: boolean,
 *   sampleRate: number | null, channels: number | null, bits: number | null, durationMs: number | null,
 *   picture: Picture | null, discPicture?: Picture | null, cue: string, releaseId?: string, gain?: Gain, broken?: true, words?: (import('./lyrics.mjs').Said | { sylt: Buffer })[]
 * }} Tags `broken`: nothing in it says there is sound; `words`: only where they are asked for, what it brings of the song's; `cue`: a whole disc in one file can say where its tracks begin
 * @typedef {(pos: number, len: number) => Promise<Buffer>} Read
 */

const HEAD = 64 * 1024 // read at once from the start
const TEXT = 4096 // one name, at most
const TAG = 16 * 1024 * 1024 // a block of tags, at most
const PARTS = 8192 // pages, blocks, frames or boxes gone through: a file can be made of empty ones

/** The formats by their files' names. @type {Record<string, string>} */
const CODECS = {
  flac: 'FLAC', mp3: 'MP3', m4a: 'AAC', m4b: 'AAC', mp4: 'AAC', aac: 'AAC', alac: 'ALAC', ogg: 'Vorbis', oga: 'Vorbis', opus: 'Opus', wav: 'WAV', aif: 'AIFF', aiff: 'AIFF', aifc: 'AIFF',
  m4p: 'AAC', w64: 'Wave64', mp2: 'MP2', mka: 'Matroska', ac3: 'AC-3', dts: 'DTS', caf: 'CAF', au: 'AU', shn: 'Shorten', ra: 'RealAudio',
  dsf: 'DSD', dff: 'DSD', ape: 'APE', wv: 'WavPack', tak: 'TAK', tta: 'TTA', wma: 'WMA', mpc: 'Musepack'
}
/** Those whose headers are read here, so one that says nothing is damaged. */
const READ = new Set(['FLAC', 'MP3', 'AAC', 'ALAC', 'Vorbis', 'Opus', 'WAV', 'AIFF'])
const extOf = (/** @type {string} */ path) => extname(path).slice(1).toLowerCase()
export const codecOf = (/** @type {string} */ path) => CODECS[extOf(path)] ?? ''
export const isAudio = (/** @type {string} */ path) => extOf(path) in CODECS

export const clip = (/** @type {string | undefined} */ s) => (s ?? '').replace(/\0+$/, '').trim().slice(0, TEXT)
/** "3", "3/12", "03 of 12" are 3. @param {string} v */
export const numberIn = (v) => Number(/^\s*(\d{1,4})/.exec(v)?.[1]) || null
/** The year of "2003-05-01". @param {string} v */
export const yearIn = (v) => Number(/(\d{4})/.exec(v)?.[1]) || null

/** Puts on `out` what says something. @param {Tags} out @param {Partial<Tags>} more */
const add = (out, more) => Object.assign(out, Object.fromEntries(Object.entries(more).filter(([, v]) => v !== '' && v !== null && v !== undefined && v !== false)))

// --- How loud it is: ReplayGain, under the same names everywhere, and Opus's own -----------------------

/** What of it can be believed. A peak goes only with its own gain. @param {any} said @returns {Gain | undefined} */
export function cleanGain(said) {
  /** @type {Gain} */
  const out = {}
  for (const which of /** @type {const} */ (['track', 'album'])) {
    const [db, peak] = [said?.[which], said?.[`${which}Peak`]]
    if (!Number.isFinite(db) || Math.abs(db) > 60) continue
    out[which] = db
    if (Number.isFinite(peak) && peak > 0 && peak <= 16) out[`${which}Peak`] = peak
  }
  return out.track === undefined && out.album === undefined ? undefined : out
}
const numberOf = (/** @type {string | undefined} */ text) => (text?.trim() ? Number(text) : NaN)
/** @param {(name: string) => string | undefined} said */
function replayGain(said) {
  const db = (/** @type {string} */ name) => numberOf(said(name)?.replace(/\s*dB\s*$/i, ''))
  return cleanGain({ track: db('REPLAYGAIN_TRACK_GAIN'), trackPeak: numberOf(said('REPLAYGAIN_TRACK_PEAK')), album: db('REPLAYGAIN_ALBUM_GAIN'), albumPeak: numberOf(said('REPLAYGAIN_ALBUM_PEAK')) })
}
/** Opus's: whole 256ths of a decibel, towards -23 LUFS, and ReplayGain aims 5 dB above that. No peak. @param {(name: string) => string | undefined} said */
function r128(said) {
  const db = (/** @type {string} */ name) => {
    const text = said(name)?.trim() ?? ''
    return /^[+-]?\d{1,5}$/.test(text) && Math.abs(Number(text)) <= 32768 ? Number(text) / 256 + 5 : NaN
  }
  return cleanGain({ track: db('R128_TRACK_GAIN'), album: db('R128_ALBUM_GAIN') })
}

// --- Vorbis comments: FLAC, Ogg, Opus; and the same names in APE tags ---------------------------------

/** @param {Buffer} b @returns {Record<string, string[]>} */
function comments(b) {
  /** @type {Record<string, string[]>} */
  const out = {}
  try {
    let p = 4 + b.readUInt32LE(0)
    const n = b.readUInt32LE(p)
    p += 4
    for (let i = 0; i < n && p + 4 <= b.length; i++) {
      const len = b.readUInt32LE(p)
      p += 4
      if (len > b.length - p) break
      const s = b.toString('utf8', p, p + len)
      p += len
      const eq = s.indexOf('=')
      if (eq > 0) (out[s.slice(0, eq).toUpperCase()] ??= []).push(s.slice(eq + 1))
    }
  } catch {
    // Cut short: what was read counts.
  }
  return out
}

/** Where those who write names leave a song's words. */
const WORDS = ['SYNCEDLYRICS', 'LYRICS', 'UNSYNCEDLYRICS', 'UNSYNCED LYRICS']
/** @param {Tags} out @param {Record<string, string[]>} tags */
const sung = (out, tags) => void out.words?.push(...WORDS.flatMap((k) => tags[k] ?? []).map((text) => ({ text })))

/** @param {Record<string, string[]>} tags @returns {Partial<Tags>} */
function named(tags) {
  const first = (/** @type {string[]} */ ...keys) => clip(keys.map((k) => tags[k]?.[0]).find(Boolean))
  return {
    title: first('TITLE'), artist: first('ARTIST'), album: first('ALBUM'),
    albumArtist: first('ALBUMARTIST', 'ALBUM ARTIST', 'ALBUM_ARTIST'),
    number: numberIn(first('TRACKNUMBER', 'TRACK')), disc: numberIn(first('DISCNUMBER', 'DISC')),
    year: yearIn(first('DATE', 'YEAR', 'ORIGINALDATE')), compilation: first('COMPILATION') === '1',
    cue: (tags.CUESHEET?.[0] ?? '').slice(0, 1 << 16), releaseId: first('MUSICBRAINZ_ALBUMID', 'MUSICBRAINZ_RELEASEID'),
    gain: replayGain((name) => tags[name]?.[0])
  }
}

// --- FLAC -----------------------------------------------------------------------------------------------

/** A picture's header, in FLAC and in Ogg: which one it is, and where its data starts. @param {Buffer} b */
function pictureHead(b) {
  try {
    const mimeLength = b.readUInt32BE(4)
    if (mimeLength > 256) return null
    const at = 12 + mimeLength + b.readUInt32BE(8 + mimeLength) + 16
    const length = b.readUInt32BE(at)
    if (!length || b.toString('latin1', 8, 8 + mimeLength) === '-->') return null // an address, not a picture
    return { type: b.readUInt32BE(0), offset: at + 4, length }
  } catch {
    return null
  }
}

/** The picture for the case: the front, or the one that says nothing of itself, or any other but the disc's own. @template {{ type: number } | null} T @param {T[]} pictures */
const coverOf = (pictures) => pictures.find((x) => x?.type === 3) ?? pictures.find((x) => x?.type === 0) ?? pictures.find((x) => x && x.type !== 6)

/** @param {Read} read @param {number} start @param {Tags} out */
async function flac(read, start, out) {
  if ((await read(start, 4)).toString('latin1') !== 'fLaC') return false
  out.codec = 'FLAC'
  /** @type {{ type: number, offset: number, length: number }[]} */
  const pictures = []
  for (let p = start + 4, last = false, n = 0; !last && p < start + 4 * TAG && n < PARTS; n++) {
    const h = await read(p, 4)
    if (h.length < 4 || (h[0] & 127) === 127) break
    last = h[0] > 127
    const type = h[0] & 127
    const size = h.readUIntBE(1, 3)
    p += 4
    if (type === 0) {
      const b = await read(p, 34)
      if (b.length >= 18) {
        const rate = (b[10] << 12) | (b[11] << 4) | (b[12] >> 4)
        const samples = (b[13] & 15) * 2 ** 32 + b.readUInt32BE(14)
        Object.assign(out, { sampleRate: rate || null, channels: ((b[12] >> 1) & 7) + 1, bits: (((b[12] & 1) << 4) | (b[13] >> 4)) + 1, durationMs: rate && samples ? Math.round((samples * 1000) / rate) : null })
      }
    } else if (type === 4 && size <= 4 * MOST.bytes) {
      const tags = comments(await read(p, size))
      add(out, named(tags))
      sung(out, tags)
    } else if (type === 6) {
      const pic = pictureHead(await read(p, Math.min(size, HEAD)))
      if (pic && pic.offset + pic.length <= size) pictures.push({ ...pic, offset: p + pic.offset })
    }
    p += size
  }
  const pic = coverOf(pictures)
  if (pic) out.picture = { offset: pic.offset, length: pic.length }
  const disc = pictures.find((x) => x.type === 6)
  if (disc) out.discPicture = { offset: disc.offset, length: disc.length }
  return true
}

// --- ID3: MP3, and whoever borrows it -------------------------------------------------------------------

const syncsafe = (/** @type {Buffer} */ b, /** @type {number} */ o) => (b[o] << 21) | (b[o + 1] << 14) | (b[o + 2] << 7) | b[o + 3]
const isSyncsafe = (/** @type {Buffer} */ b, /** @type {number} */ o) => !((b[o] | b[o + 1] | b[o + 2] | b[o + 3]) & 0x80)
/** Undoes the zeros put after each 0xff. @param {Buffer} b */
function deunsync(b) {
  const out = Buffer.alloc(b.length)
  let n = 0
  for (let i = 0; i < b.length; i++) {
    out[n++] = b[i]
    if (b[i] === 0xff && b[i + 1] === 0) i++
  }
  return out.subarray(0, n)
}
/** @param {Buffer} b a text frame */
function id3Text(b) {
  if (b.length < 2 || b[0] > 3) return ''
  const body = b.subarray(1)
  if (b[0] === 0) return clip(body.toString('latin1').split('\0')[0])
  if (b[0] === 3) return clip(body.toString('utf8').split('\0')[0])
  const big = b[0] === 2 || (body[0] === 0xfe && body[1] === 0xff)
  const marked = (body[0] === 0xfe && body[1] === 0xff) || (body[0] === 0xff && body[1] === 0xfe)
  const raw = Buffer.from(body.subarray(marked ? 2 : 0, body.length & ~1))
  return clip((big ? raw.swap16() : raw).toString('utf16le').split('\0')[0])
}
/** Where the data starts in a picture's frame. @param {Buffer} b @param {boolean} old three letters for its kind instead of a type @returns {{ type: number, start: number } | null} */
function apicHead(b, old) {
  const mime = old ? 4 : b.indexOf(0, 1) + 1
  if (b.length < 8 || b[0] > 3 || mime === 0) return null
  let p = mime + 1
  if (b[0] === 1 || b[0] === 2) {
    while (p + 1 < b.length && (b[p] || b[p + 1])) p += 2
    p += 2
  } else p = b.indexOf(0, p) + 1
  return p > mime && p < b.length ? { type: b[mime], start: p } : null
}
/** The names the oldest version gave its frames. @type {Record<string, string>} */
const OLD = { TT2: 'TIT2', TP1: 'TPE1', TP2: 'TPE2', TAL: 'TALB', TRK: 'TRCK', TPA: 'TPOS', TYE: 'TYER', TCP: 'TCMP', PIC: 'APIC', ULT: 'USLT', SLT: 'SYLT' }

/** @param {Read} read @param {number} at where the tag would start @param {Tags} out @returns {Promise<number>} its length, or 0 */
async function id3(read, at, out) {
  const h = await read(at, 10)
  if (h.length < 10 || h.toString('latin1', 0, 3) !== 'ID3' || !isSyncsafe(h, 6)) return 0
  const [major, flags] = [h[3], h[5]]
  const size = syncsafe(h, 6)
  const total = 10 + size + (major === 4 && flags & 0x10 ? 10 : 0)
  if (major < 2 || major > 4) return total
  const head = major === 2 ? 6 : 10
  const shifted = (flags & 0x80) !== 0
  let limit = Math.min(size, TAG)
  let part = (/** @type {number} */ pos, /** @type {number} */ len) => read(at + 10 + pos, Math.max(0, Math.min(len, limit - pos)))
  const whole = major < 4 && shifted ? deunsync(await read(at + 10, limit)) : null
  if (whole) {
    limit = whole.length
    part = async (pos, len) => whole.subarray(pos, Math.min(pos + len, limit))
  }
  let p = 0
  if (major > 2 && flags & 0x40) {
    const ext = await part(0, 4)
    if (ext.length < 4) return total
    p = major === 4 ? syncsafe(ext, 0) : 4 + ext.readUInt32BE(0)
  }
  /** @type {Record<string, string>} */
  const text = {}
  /** What has a name of its own making. @type {Record<string, string>} */
  const own = {}
  /** @type {{ type: number, offset: number, length: number }[]} */
  const pictures = []
  for (let n = 0; p + head <= limit && n < PARTS; n++) {
    const f = await part(p, head)
    if (f.length < head) break
    const name = f.toString('latin1', 0, major === 2 ? 3 : 4)
    if (!/^[A-Z0-9]+$/.test(name)) break // padding
    // Some write plain sizes in a 2.4 tag: a high bit gives them away.
    const length = major === 2 ? f.readUIntBE(3, 3) : major === 4 && isSyncsafe(f, 4) ? syncsafe(f, 4) : f.readUInt32BE(4)
    p += head
    if (length > limit - p) break
    const id = OLD[name] ?? name
    const packed = major > 2 && (major === 4 ? f[9] & 0x0c : f[9] & 0xc0)
    const extra = major === 4 && f[9] & 1 ? 4 : 0 // how long it really is, in front
    if (/^T[A-Z0-9]{3}$/.test(id) && id !== 'TXXX' && !packed && length < 4 * TEXT) {
      const body = (await part(p, length)).subarray(extra)
      text[id] ??= id3Text(major === 4 && (shifted || f[9] & 2) ? deunsync(body) : body)
    } else if (id === 'TXXX' && !packed && length < 4 * TEXT) {
      const body = (await part(p, length)).subarray(extra)
      const plain = major === 4 && (shifted || f[9] & 2) ? deunsync(body) : body
      const description = id3Text(plain)
      const wide = plain[0] === 1 || plain[0] === 2
      let at = 1
      if (wide) {
        while (at + 1 < plain.length && (plain[at] || plain[at + 1])) at += 2
        at += 2
      } else at = plain.indexOf(0, 1) + 1
      if (at > 1 && at < plain.length) {
        const hasBom = (plain[at] === 0xff && plain[at + 1] === 0xfe) || (plain[at] === 0xfe && plain[at + 1] === 0xff)
        const bom = wide && plain[0] === 1 && !hasBom ? plain.subarray(1, 3) : Buffer.alloc(0)
        own[description.toUpperCase()] = id3Text(Buffer.concat([plain.subarray(0, 1), bom, plain.subarray(at)]))
        if (/^MusicBrainz (?:Album|Release) Id$/i.test(description)) out.releaseId = own[description.toUpperCase()]
      }
    } else if (out.words && (id === 'USLT' || id === 'SYLT') && !packed && length <= MOST.bytes) {
      const body = (await part(p, length)).subarray(extra)
      const plain = major === 4 && (shifted || f[9] & 2) ? deunsync(body) : body
      const said = id === 'SYLT' ? { sylt: plain } : usltOf(plain) // how long a frame lasts is known further on
      if (said) out.words.push(said)
    } else if (id === 'APIC' && !packed && !whole && !shifted && !(major === 4 && f[9] & 2) && length > 16) {
      const pic = apicHead(await part(p + extra, Math.min(length - extra, 1024)), major === 2)
      if (pic) pictures.push({ type: pic.type, offset: at + 10 + p + extra + pic.start, length: length - extra - pic.start })
    }
    p += length
  }
  const t = (/** @type {string} */ k) => text[k] ?? ''
  add(out, {
    title: t('TIT2'), artist: t('TPE1'), albumArtist: t('TPE2'), album: t('TALB'), number: numberIn(t('TRCK')), disc: numberIn(t('TPOS')),
    year: yearIn(t('TDRC') || t('TYER') || t('TDOR') || t('TORY')), compilation: t('TCMP') === '1',
    gain: replayGain((name) => own[name])
  })
  const pic = coverOf(pictures)
  if (pic) out.picture = { offset: pic.offset, length: pic.length }
  const disc = pictures.find((x) => x.type === 6)
  if (disc) out.discPicture = { offset: disc.offset, length: disc.length }
  return total
}

/** The oldest tag, the last 128 bytes: only for what nothing else says. @param {Read} read @param {number} size @param {Tags} out */
async function id3v1(read, size, out) {
  if (out.title && out.artist && out.album) return
  const b = await read(size - 128, 128)
  if (b.length < 128 || b.toString('latin1', 0, 3) !== 'TAG') return
  const t = (/** @type {number} */ from, /** @type {number} */ to) => clip(b.toString('latin1', from, to).split('\0')[0])
  add(out, { title: out.title || t(3, 33), artist: out.artist || t(33, 63), album: out.album || t(63, 93), year: out.year ?? yearIn(t(93, 97)), number: out.number ?? (b[125] === 0 && b[126] ? b[126] : null) })
}

// --- MP3 and AAC: what their first frame says. How long they are, only if it does: length.mjs counts the others -------------------------------------------------------

const RATES = [
  [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320], // MPEG 1, layer 3
  [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160]
]
/** @param {Buffer} b from the first byte after the tags @param {Tags} out */
function mp3(b, out) {
  for (let p = 0; p + 60 < b.length; p++) {
    if (b[p] !== 0xff || (b[p + 1] & 0xe6) !== 0xe2) continue // layer 3 only
    const version = (b[p + 1] >> 3) & 3
    const [bitrate, rate] = [RATES[version === 3 ? 0 : 1][b[p + 2] >> 4], [44100, 48000, 32000][(b[p + 2] >> 2) & 3]]
    if (version === 1 || !bitrate || !rate) continue
    const channels = b[p + 3] >> 6 === 3 ? 1 : 2
    const x = p + 4 + (version === 3 ? (channels === 1 ? 17 : 32) : channels === 1 ? 9 : 17)
    const sampleRate = rate >> (version === 3 ? 0 : version === 2 ? 1 : 2)
    const frames = /^(Xing|Info)$/.test(b.toString('latin1', x, x + 4)) && b[x + 7] & 1 ? b.readUInt32BE(x + 8) : b.toString('latin1', p + 36, p + 40) === 'VBRI' ? b.readUInt32BE(p + 50) : 0
    Object.assign(out, { sampleRate, channels, durationMs: frames ? Math.round((frames * (version === 3 ? 1152 : 576) * 1000) / sampleRate) : null })
    return
  }
}
const AAC_RATES = [96000, 88200, 64000, 48000, 44100, 32000, 24000, 22050, 16000, 12000, 11025, 8000, 7350]
/** @param {Buffer} b @param {Tags} out */
function adts(b, out) {
  if (b.length > 7 && b[0] === 0xff && (b[1] & 0xf6) === 0xf0) Object.assign(out, { sampleRate: AAC_RATES[(b[2] >> 2) & 15] ?? null, channels: ((b[2] & 1) << 2) | (b[3] >> 6) })
}

// --- MP4: AAC and Apple's lossless ----------------------------------------------------------------------

/** @typedef {{ type: string, start: number, end: number }} Box */
/** @param {Buffer} b @returns {Box[]} */
function boxes(b, from = 0, to = b.length) {
  const out = []
  for (let p = from; p + 8 <= to && out.length < PARTS; ) {
    let size = b.readUInt32BE(p)
    const type = b.toString('latin1', p + 4, p + 8)
    let head = 8
    if (size === 1) [size, head] = [p + 16 <= to ? Number(b.readBigUInt64BE(p + 8)) : 0, 16]
    else if (size === 0) size = to - p
    if (size < head || p + size > to) break
    out.push({ type, start: p + head, end: p + size })
    p += size
  }
  return out
}
/** @param {Buffer} b @param {Box | undefined} box @param {string} path @returns {Box | undefined} */
const inside = (b, box, path) => path.split('/').reduce((/** @type {Box | undefined} */ at, type) => at && boxes(b, at.start, at.end).find((c) => c.type === type), box)

/** @param {Read} read @param {number} size @param {Tags} out */
async function mp4(read, size, out) {
  let at = 0
  let length = 0
  let found = false
  for (let i = 0; i < 64 && at + 8 <= size; i++) {
    const h = await read(at, 16)
    if (h.length < 8) return
    const type = h.toString('latin1', 4, 8)
    length = h.readUInt32BE(0)
    if (length === 1 && h.length >= 16) length = Number(h.readBigUInt64BE(8))
    else if (length === 0) length = size - at
    if (length < 8) return
    found = type === 'moov'
    if (found) break
    at += length
  }
  if (!found || length > 4 * TAG) return
  const b = await read(at, length)
  const moov = boxes(b)[0]
  const mvhd = inside(b, moov, 'mvhd')
  if (mvhd) {
    const long = b[mvhd.start] === 1
    const scale = b.readUInt32BE(mvhd.start + (long ? 20 : 12))
    if (scale) out.durationMs = Math.round(((long ? Number(b.readBigUInt64BE(mvhd.start + 24)) : b.readUInt32BE(mvhd.start + 16)) * 1000) / scale) || null // one in fragments says none
  }
  for (const trak of moov ? boxes(b, moov.start, moov.end).filter((c) => c.type === 'trak') : []) {
    const stsd = inside(b, trak, 'mdia/minf/stbl/stsd')
    if (!stsd || stsd.end - stsd.start < 44) continue
    const e = stsd.start + 8
    const kind = b.toString('latin1', e + 4, e + 8)
    if (kind === 'drms') Object.assign(out, { codec: 'protected AAC', sampleRate: b.readUInt32BE(e + 32) >>> 16 || null }) // bought long ago, locked to its shop
    if (kind !== 'mp4a' && kind !== 'alac') continue
    Object.assign(out, { codec: kind === 'alac' ? 'ALAC' : 'AAC', channels: b.readUInt16BE(e + 24) || null, sampleRate: b.readUInt32BE(e + 32) >>> 16 || null })
    // Its own box holds the real rate: the other field cannot say 96000.
    const own = kind === 'alac' && boxes(b, e + 36, Math.min(stsd.end, e + b.readUInt32BE(e))).find((c) => c.type === 'alac')
    if (own && own.end - own.start >= 28) Object.assign(out, { bits: b[own.start + 9] || null, channels: b[own.start + 13] || out.channels, sampleRate: b.readUInt32BE(own.start + 24) || out.sampleRate })
    break
  }
  const meta = inside(b, moov, 'udta/meta')
  const list = meta && (boxes(b, meta.start + 4, meta.end).find((c) => c.type === 'ilst') ?? inside(b, meta, 'ilst'))
  /** @type {Record<string, { start: number, end: number }>} */
  const tags = {}
  /** iTunes' own names. @type {Record<string, string>} */
  const own = {}
  for (const item of list ? boxes(b, list.start, list.end) : []) {
    const data = inside(b, item, 'data')
    if (item.type === '----' && data && data.end - data.start >= 8) {
      const mean = inside(b, item, 'mean')
      const name = inside(b, item, 'name')
      const text = (/** @type {{ start: number, end: number } | undefined} */ part) => part && part.end - part.start >= 4 ? b.toString('utf8', part.start + 4, Math.min(part.end, part.start + 4 + TEXT)) : ''
      if (text(mean) === 'com.apple.iTunes') {
        const value = clip(b.toString('utf8', data.start + 8, Math.min(data.end, data.start + 8 + TEXT)))
        own[text(name).toUpperCase()] = value
        if (/^MusicBrainz (?:Album|Release) Id$/i.test(text(name))) out.releaseId = value
      }
    }
    if (data && data.end - data.start >= 8) tags[item.type] = { start: data.start + 8, end: data.end }
  }
  const t = (/** @type {string} */ k) => (tags[k] ? clip(b.toString('utf8', tags[k].start, Math.min(tags[k].end, tags[k].start + TEXT))) : '')
  const n = (/** @type {string} */ k) => (tags[k] && tags[k].end - tags[k].start >= 4 ? b.readUInt16BE(tags[k].start + 2) || null : null)
  add(out, { title: t('\xa9nam'), artist: t('\xa9ART'), albumArtist: t('aART'), album: t('\xa9alb'), number: n('trkn'), disc: n('disk'), year: yearIn(t('\xa9day')), compilation: Boolean(tags.cpil && b[tags.cpil.start]), gain: replayGain((name) => own[name]) })
  const lyr = tags['\xa9lyr']
  if (lyr) out.words?.push({ text: b.toString('utf8', lyr.start, Math.min(lyr.end, lyr.start + MOST.bytes)) })
  if (tags.covr && tags.covr.end > tags.covr.start) out.picture = { offset: at + tags.covr.start, length: tags.covr.end - tags.covr.start }
}

// --- Ogg: Vorbis and Opus -------------------------------------------------------------------------------

/** The first packets, put together from their pages. @param {Read} read @param {number} count */
async function packets(read, count) {
  /** @type {Buffer[]} */
  const out = []
  /** @type {Buffer[]} */
  let held = []
  for (let p = 0, bytes = 0, n = 0; out.length < count && bytes < TAG && n < PARTS; n++) {
    const h = await read(p, 27)
    if (h.length < 27 || h.toString('latin1', 0, 4) !== 'OggS') break
    const lacing = await read(p + 27, h[26])
    const body = await read(p + 27 + h[26], lacing.reduce((a, b) => a + b, 0))
    for (let i = 0, at = 0, from = 0; i < lacing.length; i++) {
      at += lacing[i]
      const open = lacing[i] === 255 // the packet goes on
      if (open && i < lacing.length - 1) continue
      held.push(body.subarray(from, at))
      from = at
      if (open) break
      out.push(Buffer.concat(held))
      held = []
    }
    bytes += body.length
    p += 27 + h[26] + body.length
  }
  return out
}
/** Where the comments start in an Ogg file's second packet. @param {Buffer} first */
const commentsAt = (first) => (first.toString('latin1', 0, 8) === 'OpusHead' ? 8 : first.toString('latin1', 1, 7) === 'vorbis' ? 7 : 4)
/** @param {Read} read @param {number} size @param {Tags} out */
async function ogg(read, size, out) {
  const [first, second] = await packets(read, 2)
  if (!first) return
  let early = 0
  if (first.toString('latin1', 0, 8) === 'OpusHead') {
    Object.assign(out, { codec: 'Opus', channels: first[9], sampleRate: 48000 })
    early = first.readUInt16LE(10)
  } else if (first.toString('latin1', 1, 7) === 'vorbis') Object.assign(out, { codec: 'Vorbis', channels: first[11], sampleRate: first.readUInt32LE(12) })
  else if (first.toString('latin1', 1, 5) === 'FLAC') out.codec = 'FLAC in Ogg'
  if (second) {
    const tags = comments(second.subarray(commentsAt(first)))
    add(out, named(tags))
    if (out.codec === 'Opus') add(out, { gain: r128((name) => tags[name]?.[0]) })
    sung(out, tags)
    const pictures = (tags.METADATA_BLOCK_PICTURE ?? []).map((text) => pictureHead(Buffer.from(text.slice(0, 4096), 'base64')))
    const cover = coverOf(pictures)
    const disc = pictures.findIndex((p) => p?.type === 6)
    if (cover) out.picture = { packed: true, index: pictures.indexOf(cover) }
    if (disc >= 0) out.discPicture = { packed: true, index: disc }
  }
  const tail = await read(Math.max(0, size - HEAD), HEAD)
  const last = tail.lastIndexOf('OggS')
  if (last >= 0 && last + 14 <= tail.length && out.sampleRate) out.durationMs = Math.max(0, Math.round(((Number(tail.readBigInt64LE(last + 6)) - early) * 1000) / out.sampleRate)) || null
}

// --- Files made of chunks: WAV, AIFF and DSD ------------------------------------------------------------

/** The chunks of a file, without what is in them. @param {Read} read @param {number} size @param {number} from @param {{ big: boolean, wide?: boolean }} how `wide`: eight bytes for a length @returns {Promise<{ id: string, at: number, length: number }[]>} */
async function chunks(read, size, from, { big, wide = false }) {
  const out = []
  const head = wide ? 12 : 8
  for (let p = from; p + head <= size && out.length < 200; ) {
    const h = await read(p, head)
    if (h.length < head) break
    const length = wide ? Number(h.readBigUInt64BE(4)) : big ? h.readUInt32BE(4) : h.readUInt32LE(4)
    out.push({ id: h.toString('latin1', 0, 4), at: p + head, length: Math.min(length, size - p - head) })
    p += head + length + (length & 1)
  }
  return out
}
/** Names in a tag kept in a chunk count before the chunks' own. @param {Read} read @param {{ id: string, at: number }[]} all @param {Tags} out */
async function id3In(read, all, out) {
  const tag = all.find((c) => c.id.toLowerCase() === 'id3 ')
  if (tag) await id3(read, tag.at, out)
}
/** @param {Read} read @param {number} size @param {Tags} out */
async function wav(read, size, out) {
  const all = await chunks(read, size, 12, { big: false })
  const find = (/** @type {string} */ id) => all.find((c) => c.id === id)
  const [fmt, data, list] = [find('fmt '), find('data'), find('LIST')]
  if (fmt && data) {
    const b = await read(fmt.at, 16)
    const [channels, rate, bytes, bits] = [b.readUInt16LE(2), b.readUInt32LE(4), b.readUInt32LE(8), b.readUInt16LE(14)]
    Object.assign(out, { channels, sampleRate: rate, bits, durationMs: bytes ? Math.round((data.length / bytes) * 1000) : null })
  }
  if (list && list.length < 1 << 20) {
    const b = await read(list.at, list.length)
    /** @type {Record<string, string>} */
    const said = {}
    for (let p = 4; p + 8 <= b.length; ) {
      const length = b.readUInt32LE(p + 4)
      said[b.toString('latin1', p, p + 4)] = clip(b.toString('utf8', p + 8, p + 8 + length))
      p += 8 + length + (length & 1)
    }
    add(out, { title: said.INAM, artist: said.IART, album: said.IPRD, year: yearIn(said.ICRD ?? ''), number: numberIn(said.IPRT ?? said.ITRK ?? '') })
  }
  await id3In(read, all, out)
}
/** @param {Read} read @param {number} size @param {Tags} out */
async function aiff(read, size, out) {
  const all = await chunks(read, size, 12, { big: true })
  for (const { id, at, length } of all) {
    if (id === 'COMM') {
      const b = await read(at, 18)
      if (b.length < 18) continue
      const rate = (b.readUInt32BE(10) / 2 ** 31) * 2 ** ((b.readUInt16BE(8) & 0x7fff) - 16383)
      Object.assign(out, { channels: b.readUInt16BE(0), bits: b.readUInt16BE(6), sampleRate: Math.round(rate), durationMs: rate ? Math.round((b.readUInt32BE(2) * 1000) / rate) : null })
    } else if (id === 'NAME') out.title = clip((await read(at, Math.min(length, TEXT))).toString('utf8'))
    else if (id === 'AUTH') out.artist = clip((await read(at, Math.min(length, TEXT))).toString('utf8'))
  }
  await id3In(read, all, out)
}
/** @param {Read} read @param {Tags} out */
async function dsf(read, out) {
  const b = await read(0, 80)
  if (b.length < 80) return
  const rate = b.readUInt32LE(56)
  Object.assign(out, { channels: b.readUInt32LE(52), sampleRate: rate, bits: 1, durationMs: rate ? Math.round((Number(b.readBigUInt64LE(64)) * 1000) / rate) : null })
  const tag = Number(b.readBigUInt64LE(20))
  if (tag) await id3(read, tag, out)
}
/** @param {Read} read @param {number} size @param {Tags} out */
async function dff(read, size, out) {
  const all = await chunks(read, size, 16, { big: true, wide: true })
  const prop = all.find((c) => c.id === 'PROP')
  for (const c of prop ? await chunks(read, prop.at + prop.length, prop.at + 4, { big: true, wide: true }) : []) {
    const b = await read(c.at, 4)
    if (c.id === 'FS  ') out.sampleRate = b.readUInt32BE(0)
    if (c.id === 'CHNL') out.channels = b.readUInt16BE(0)
  }
  const sound = all.find((c) => c.id === 'DSD ')
  out.bits = 1
  if (sound && out.sampleRate && out.channels) out.durationMs = Math.round((sound.length * 8000) / out.channels / out.sampleRate)
  await id3In(read, all, out)
}

// --- APE tags, at the end: Monkey's Audio, WavPack, Musepack, TAK ----------------------------------------

/** @param {Read} read @param {number} size @param {Tags} out */
async function apeTag(read, size, out) {
  for (const end of [size, size - 128]) {
    const foot = await read(end - 32, 32)
    if (foot.length < 32 || foot.toString('latin1', 0, 8) !== 'APETAGEX') continue
    const length = foot.readUInt32LE(12)
    if (length > TAG || length < 32) return
    const from = end - length
    const b = await read(from, length - 32)
    /** @type {Record<string, string[]>} */
    const tags = {}
    for (let p = 0, i = Math.min(PARTS, foot.readUInt32LE(16)); i > 0 && p + 8 < b.length; i--) {
      const [n, flags] = [b.readUInt32LE(p), b.readUInt32LE(p + 4)]
      const stop = b.indexOf(0, p + 8)
      if (stop < 0 || stop + 1 + n > b.length) break
      const key = b.toString('latin1', p + 8, stop).toUpperCase()
      if (((flags >> 1) & 3) === 0) tags[key] = b.toString('utf8', stop + 1, stop + 1 + n).split('\0')
      else if (key.startsWith('COVER ART') && (!out.picture || key.includes('FRONT'))) {
        const name = b.indexOf(0, stop + 1) + 1
        if (name > 0 && name < stop + 1 + n) out.picture = { offset: from + name, length: stop + 1 + n - name }
      }
      p = stop + 1 + n
    }
    add(out, named(tags))
    sung(out, tags)
    return
  }
}
/** @param {Read} read @param {Tags} out */
async function ape(read, out) {
  const b = await read(0, 128)
  if (b.length < 80 || b.toString('latin1', 0, 4) !== 'MAC ' || b.readUInt16LE(4) < 3980) return
  const h = b.readUInt32LE(8)
  if (h + 24 > b.length) return
  const [per, last, frames, rate] = [b.readUInt32LE(h + 4), b.readUInt32LE(h + 8), b.readUInt32LE(h + 12), b.readUInt32LE(h + 20)]
  Object.assign(out, { bits: b.readUInt16LE(h + 16), channels: b.readUInt16LE(h + 18), sampleRate: rate, durationMs: rate && frames ? Math.round((((frames - 1) * per + last) * 1000) / rate) : null })
}
const WV_RATES = [6000, 8000, 9600, 11025, 12000, 16000, 22050, 24000, 32000, 44100, 48000, 64000, 88200, 96000, 192000]
/** @param {Read} read @param {Tags} out */
async function wavpack(read, out) {
  const b = await read(0, 32)
  if (b.length < 32 || b.toString('latin1', 0, 4) !== 'wvpk') return
  const [samples, flags] = [b.readUInt32LE(12), b.readUInt32LE(24)]
  const rate = WV_RATES[(flags >>> 23) & 15]
  Object.assign(out, { sampleRate: rate ?? null, bits: ((flags & 3) + 1) * 8, channels: flags & 4 ? 1 : 2, durationMs: rate && samples !== 0xffffffff ? Math.round((samples * 1000) / rate) : null })
}

// --- One file -------------------------------------------------------------------------------------------

/** A reader that gives the start of the file from memory. @param {import('node:fs/promises').FileHandle} file @returns {Promise<Read>} */
async function reader(file) {
  const { size } = await file.stat()
  const head = Buffer.alloc(HEAD)
  const { bytesRead } = await file.read(head, 0, HEAD, 0)
  return async (pos, len) => {
    if (len <= 0 || pos < 0 || pos >= size) return Buffer.alloc(0)
    if (pos + len <= bytesRead) return head.subarray(pos, pos + len)
    const b = Buffer.alloc(Math.min(len, 4 * TAG, size - pos)) // not what it says, but what there is
    return b.subarray(0, (await file.read(b, 0, b.length, pos)).bytesRead)
  }
}

/** @param {string} path @param {Partial<Tags>} [asked] @returns {Promise<Tags>} what is not there is empty; a damaged file says as much as it can */
export async function readTags(path, asked = {}) {
  const ext = extOf(path)
  /** @type {Tags} */
  const out = { codec: codecOf(path), title: '', artist: '', albumArtist: '', album: '', number: null, disc: null, year: null, compilation: false, sampleRate: null, channels: null, bits: null, durationMs: null, picture: null, cue: '', ...asked }
  const file = await open(path, 'r')
  try {
    const { size } = await file.stat()
    const read = await reader(file)
    const front = (await read(0, Math.min(size, 12))).toString('latin1')
    if (front.startsWith('OggS')) await ogg(read, size, out)
    else if (/^(RIFF|RF64|BW64)/.test(front)) await wav(read, size, out)
    else if (front.startsWith('FORM')) await aiff(read, size, out)
    else if (front.startsWith('DSD ')) await dsf(read, out)
    else if (front.startsWith('FRM8')) await dff(read, size, out)
    else if (front.slice(4, 8) === 'ftyp') await mp4(read, size, out)
    else if (['flac', 'mp3', 'aac', 'ape', 'wv', 'tak', 'tta', 'mpc'].includes(ext)) {
      const start = await id3(read, 0, out)
      if (!(await flac(read, start, out))) {
        const sound = await read(start, Math.min(HEAD, size - start))
        if (ext === 'mp3') mp3(sound, out)
        else if (ext === 'aac') adts(sound, out)
        else if (ext === 'ape') await ape(read, out)
        else if (ext === 'wv') await wavpack(read, out)
        if (ext !== 'flac') await apeTag(read, size, out)
        await id3v1(read, size, out)
      }
    }
  } catch {
    // Damaged: what was read counts, and its folder says the rest.
  } finally {
    await file.close()
  }
  if (READ.has(out.codec) && !out.sampleRate) out.broken = true
  return out
}

/** The words of the song in a file, read again when somebody is going to see them: the index does not keep them. @param {string} path @returns {Promise<import('./lyrics.mjs').Lyrics | null>} */
export async function readLyrics(path) {
  const { words = [], sampleRate } = await readTags(path, { words: [] })
  const frame = sampleRate ? (sampleRate >= 32000 ? 1152 : 576) / sampleRate : 0 // of layer 3
  return bestOf(words.flatMap((one) => ('sylt' in one ? (syltOf(one.sylt, frame) ?? []) : one)))
}

/** A cover out of the file it lies in. @param {string} path @param {Picture} picture @returns {Promise<Buffer | null>} */
export async function readPicture(path, picture) {
  const file = await open(path, 'r')
  try {
    if ('offset' in picture) {
      const b = Buffer.alloc(Math.max(0, Math.min(picture.length, 4 * TAG, (await file.stat()).size - picture.offset)))
      return b.subarray(0, (await file.read(b, 0, b.length, picture.offset)).bytesRead)
    }
    const [first, second] = await packets(await reader(file), 2)
    if (!second) return null
    const all = (comments(second.subarray(commentsAt(first))).METADATA_BLOCK_PICTURE ?? []).map((text) => Buffer.from(text, 'base64'))
    const heads = all.map(pictureHead)
    const i = picture.index ?? Math.max(0, heads.findIndex((h) => h?.type === 3))
    const head = heads[i]
    return head ? all[i].subarray(head.offset, head.offset + head.length) : null
  } finally {
    await file.close()
  }
}
