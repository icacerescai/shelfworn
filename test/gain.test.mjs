// How loud a file says it is (ReplayGain, and Opus's own): read from made-up files of each kind, kept in the
// collection, and asked of the files that an earlier version had read.
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, before, test } from 'node:test'
import { openLibrary } from '../server/library/library.mjs'
import { readTags } from '../server/library/tags.mjs'
import { flacFile } from '../tools/made.mjs'

const le = (/** @type {number} */ n) => { const b = Buffer.alloc(4); b.writeUInt32LE(n); return b }
const be = (/** @type {number} */ n) => { const b = Buffer.alloc(4); b.writeUInt32BE(n); return b }
const latin = (/** @type {string} */ s) => Buffer.from(s, 'latin1')

/** @type {string} */
let root
before(async () => { root = await mkdtemp(join(tmpdir(), 'shelfworn-gain-')) })
after(() => rm(root, { recursive: true, force: true }))
/** What is read of a file with these bytes. @param {string} name @param {Buffer} bytes */
async function said(name, bytes) {
  await writeFile(join(root, name), bytes)
  return (await readTags(join(root, name))).gain
}

const ALL = { REPLAYGAIN_TRACK_GAIN: '-7.50 dB', REPLAYGAIN_TRACK_PEAK: '0.988553', REPLAYGAIN_ALBUM_GAIN: '+2.10 dB', REPLAYGAIN_ALBUM_PEAK: '1.012000' }
const READ = { track: -7.5, trackPeak: 0.988553, album: 2.1, albumPeak: 1.012 }

/** @param {Record<string, string>} lines */
const comments = (lines) => Buffer.concat([le(4), latin('made'), le(Object.keys(lines).length), ...Object.entries(lines).flatMap(([k, v]) => [le(k.length + 1 + v.length), latin(`${k}=${v}`)])])
/** One packet to a page. @param {Buffer[]} packets */
const oggFile = (...packets) => Buffer.concat(packets.map((packet) => {
  const lacing = [...Array(Math.floor(packet.length / 255)).fill(255), packet.length % 255]
  const head = Buffer.alloc(27)
  head.write('OggS', 'latin1')
  head[26] = lacing.length
  return Buffer.concat([head, Buffer.from(lacing), packet])
}))
const vorbis = (/** @type {Record<string, string>} */ lines) => oggFile(Buffer.concat([latin('\x01vorbis'), le(0), Buffer.from([2]), le(44100), Buffer.alloc(14)]), Buffer.concat([latin('\x03vorbis'), comments(lines)]))
const opus = (/** @type {Record<string, string>} */ lines) => oggFile(Buffer.concat([latin('OpusHead'), Buffer.from([1, 2, 0, 0]), le(48000), Buffer.alloc(3)]), Buffer.concat([latin('OpusTags'), comments(lines)]))

/** @param {Record<string, string>} frames @param {boolean} wide written in UTF-16 */
function mp3(frames, wide) {
  const text = (/** @type {string} */ s) => (wide ? Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(s, 'utf16le')]) : latin(s))
  const body = Buffer.concat(Object.entries(frames).map(([name, value]) => {
    const inside = Buffer.concat([Buffer.from([wide ? 1 : 0]), text(name), Buffer.alloc(wide ? 2 : 1), text(value)])
    return Buffer.concat([latin('TXXX'), be(inside.length), Buffer.alloc(2), inside])
  }))
  const size = Buffer.from([21, 14, 7, 0].map((s) => (body.length >> s) & 127))
  return Buffer.concat([latin('ID3\x03\0\0'), size, body, sound()])
}
const sound = () => Buffer.concat([Buffer.from([0xff, 0xfb, 0x90, 0]), Buffer.alloc(413)])
/** @param {Record<string, string>} items */
function ape(items) {
  const body = Buffer.concat(Object.entries(items).map(([k, v]) => Buffer.concat([le(v.length), le(0), latin(`${k}\0${v}`)])))
  return Buffer.concat([sound(), body, latin('APETAGEX'), le(2000), le(body.length + 32), le(Object.keys(items).length), Buffer.alloc(12)])
}
/** @param {Record<string, string>} names */
function m4a(names) {
  const box = (/** @type {string} */ type, /** @type {Buffer[]} */ ...what) => { const body = Buffer.concat(what); return Buffer.concat([be(body.length + 8), latin(type), body]) }
  const items = Object.entries(names).map(([name, value]) => box('----', box('mean', be(0), latin('com.apple.iTunes')), box('name', be(0), latin(name)), box('data', be(1), be(0), latin(value))))
  return Buffer.concat([box('ftyp', latin('M4A '), be(0)), box('moov', box('udta', box('meta', be(0), box('ilst', ...items))))])
}
const lower = Object.fromEntries(Object.entries(ALL).map(([k, v]) => [k.toLowerCase(), v]))

test('ReplayGain is read from each kind of tag that keeps it', async () => {
  assert.deepEqual(await said('a.flac', flacFile({ more: ALL })), READ, 'FLAC')
  assert.deepEqual(await said('a.ogg', vorbis(ALL)), READ, 'Ogg Vorbis')
  assert.deepEqual(await said('a.mp3', mp3(ALL, false)), READ, 'ID3v2, in one byte a letter')
  assert.deepEqual(await said('b.mp3', mp3(lower, true)), READ, 'ID3v2, in UTF-16 and with small letters')
  assert.deepEqual(await said('a.m4a', m4a(lower)), READ, 'MP4')
  assert.deepEqual(await said('c.mp3', ape(ALL)), READ, 'APEv2')
})

test('Opus says it in 256ths of a decibel towards -23 LUFS, and has no peak', async () => {
  assert.deepEqual(await said('a.opus', opus({ R128_TRACK_GAIN: '-3072', R128_ALBUM_GAIN: '512' })), { track: -7, album: 7 })
  assert.equal(await said('b.opus', opus({ R128_TRACK_GAIN: '-3.5 dB' })), undefined, 'a whole number or nothing')
  assert.equal(await said('b.flac', flacFile({ more: { R128_TRACK_GAIN: '-3072' } })), undefined, 'only Opus has these')
})

test('what cannot be believed is left out, and a file that says nothing says nothing', async () => {
  assert.equal(await said('c.flac', flacFile({ title: 'Plain' })), undefined)
  assert.equal(await said('d.flac', flacFile({ more: { REPLAYGAIN_TRACK_GAIN: 'loud', REPLAYGAIN_ALBUM_GAIN: '+900 dB', REPLAYGAIN_TRACK_PEAK: '0.5' } })), undefined, 'a peak alone is of no use')
  assert.equal(await said('e.flac', flacFile({ more: { REPLAYGAIN_TRACK_GAIN: ' dB' } })), undefined)
  assert.deepEqual(await said('f.flac', flacFile({ more: { REPLAYGAIN_TRACK_GAIN: '-6 dB', REPLAYGAIN_TRACK_PEAK: '32767', REPLAYGAIN_ALBUM_GAIN: 'Infinity' } })), { track: -6 })
})

/** Large enough to take room of their own on the disk: a tiny file that takes none passes for one only in the cloud. */
const song = (/** @type {number} */ number, /** @type {Record<string, string>} */ more = {}) => Buffer.concat([flacFile({ artist: 'Ana', album: 'Hours', title: `Song ${number}`, number, more }), Buffer.alloc(8192, 1)])

test('the collection keeps it, asks it of what an earlier version read, and drops what was damaged', async () => {
  const music = join(root, 'music')
  const dir = join(music, 'Ana', 'Hours')
  const data = join(root, 'data')
  await mkdir(dir, { recursive: true })
  await mkdir(data, { recursive: true })
  await writeFile(join(dir, '1.flac'), song(1, ALL))
  await writeFile(join(dir, '2.flac'), song(2))
  await writeFile(join(data, 'settings.json'), JSON.stringify({ folders: [music], online: false, lookupConsent: 'answered' }))
  const index = join(data, 'library.json')
  let reads = 0
  const open = () => openLibrary({ data, calm: 0, read: (path) => (reads++, readTags(path)) })
  /** @param {Awaited<ReturnType<typeof openLibrary>>} library */
  const gains = (library) => library.tracks(library.albums[0].id).map((t) => [t.title, t.gain])
  const right = [['Song 1', READ], ['Song 2', undefined]]
  const until = async (/** @type {() => boolean | Promise<boolean>} */ so) => { for (let i = 0; i < 500 && !(await so()); i++) await new Promise((resolve) => setTimeout(resolve, 10)) }

  const first = await open()
  await first.refresh()
  assert.deepEqual(gains(first), right)
  await first.settle()

  // As 0.5.3 left it: nothing of how loud, and no word that it was ever asked.
  const old = JSON.parse(await readFile(index, 'utf8'))
  delete old.gains
  for (const f of old.files) delete f.tags.gain
  await writeFile(index, JSON.stringify(old))
  reads = 0
  const again = await open()
  const [{ id }] = again.albums
  assert.deepEqual(again.tracks(id).map((t) => t.title), ['Song 1', 'Song 2'], 'the shelf is there at once')
  await again.refresh()
  assert.deepEqual(again.tracks(id).map((t) => t.title), ['Song 1', 'Song 2'], 'and stays as it was while they are asked')
  await until(() => Boolean(again.tracks(id)[0].gain))
  await until(() => reads === 2)
  assert.deepEqual(gains(again), right)
  await again.settle()
  await until(async () => !(await readFile(index, 'utf8')).includes('gainOwed'))
  assert.equal(reads, 2, 'each file once')

  reads = 0
  const third = await open()
  await third.refresh()
  assert.deepEqual(gains(third), right)
  assert.equal(reads, 0, 'and never again')

  const damaged = JSON.parse(await readFile(index, 'utf8'))
  damaged.files.find((/** @type {any} */ f) => f.path.endsWith('1.flac')).tags.gain = { track: 1e9, album: -3, albumPeak: 'high' }
  await writeFile(index, JSON.stringify(damaged))
  assert.deepEqual(gains(await open()), [['Song 1', { album: -3 }], ['Song 2', undefined]])
})
