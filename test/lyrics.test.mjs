// The words of a song, from each kind of file that brings them. All these words were invented here.
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import { createApp } from '../server/app.mjs'
import { openLibrary } from '../server/library/library.mjs'
import { bestOf, lyricsIn, MOST, syltOf, usltOf } from '../server/library/lyrics.mjs'
import { readLyrics, readTags } from '../server/library/tags.mjs'
import { apeFile, flacFile, id3Tag } from '../tools/made.mjs'

const dir = await mkdtemp(join(tmpdir(), 'shelfworn-lyrics-'))
after(() => rm(dir, { recursive: true, force: true }))

const LRC = '[ar:Nobody]\n[offset:+500]\n[00:10.50]The kettle hums in blue\n[00:14]Ñandú, añil y café\n[00:20.00]\n[01:02.345]Paper boats again'
const TIMED = { lines: ['The kettle hums in blue', 'Ñandú, añil y café', '', 'Paper boats again'], times: [10, 13.5, 19.5, 61.845] }
const PLAIN = 'The kettle hums in blue\r\nÑandú, añil y café\r\n\r\n\r\nPaper boats again\r\n'
const UNTIMED = { lines: ['The kettle hums in blue', 'Ñandú, añil y café', '', 'Paper boats again'], times: null }

const ascii = (/** @type {string} */ s) => Buffer.from(s, 'latin1')
const be = (/** @type {number} */ n) => Buffer.from([n >>> 24, (n >> 16) & 255, (n >> 8) & 255, n & 255])
const le = (/** @type {number} */ n) => Buffer.from(be(n)).reverse()
/** How text is written in ID3: 0 to 3. @param {string} s @param {number} how */
const written = (s, how) => (how === 0 ? ascii(s) : how === 3 ? Buffer.from(s) : how === 1 ? Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(s, 'utf16le')]) : Buffer.from(s, 'utf16le').swap16())
const nothing = (/** @type {number} */ how) => Buffer.alloc(how === 1 || how === 2 ? 2 : 1)
const uslt = (/** @type {string} */ text, how = 3, about = '') => Buffer.concat([Buffer.from([how]), ascii('eng'), written(about, how), nothing(how), written(text, how)])
const sylt = (/** @type {[number, string][]} */ at, { how = 3, unit = 2, kind = 1 } = {}) => Buffer.concat([Buffer.from([how]), ascii('eng'), Buffer.from([unit, kind]), written('', how), nothing(how), ...at.flatMap(([time, text]) => [written(text, how), nothing(how), be(time)])])
/** An MP3 with these frames besides its name, as the versions of ID3 write them. @param {Record<string, Buffer>} frames @param {2 | 3 | 4} [version] */
function mp3(frames, version = 3) {
  const size = (/** @type {number} */ n) => (version === 4 ? Buffer.from([21, 14, 7, 0].map((s) => (n >> s) & 127)) : version === 3 ? be(n) : be(n).subarray(1))
  const body = Buffer.concat(Object.entries({ ...(version === 2 ? { TT2: uslt('').subarray(0, 1) } : {}), ...frames }).map(([id, b]) => Buffer.concat([ascii(id), size(b.length), version === 2 ? Buffer.alloc(0) : Buffer.alloc(2), b])))
  return Buffer.concat([ascii('ID3'), Buffer.from([version, 0, 0]), Buffer.from([21, 14, 7, 0].map((s) => (body.length >> s) & 127)), body, Buffer.from([0xff, 0xfb, 0x90, 0]), Buffer.alloc(2000)])
}
const box = (/** @type {string} */ type, /** @type {Buffer[]} */ ...inside) => Buffer.concat([be(8 + inside.reduce((n, b) => n + b.length, 0)), ascii(type), ...inside])
const m4a = (/** @type {string} */ text) => Buffer.concat([box('ftyp', ascii('M4A ')), box('moov', box('udta', box('meta', be(0), box('ilst', box('\xa9lyr', box('data', be(1), be(0), Buffer.from(text)))))))])
/** @param {Record<string, string>} says */
function ogg(says) {
  const lines = Object.entries(says).map(([k, v]) => Buffer.from(`${k}=${v}`))
  const first = Buffer.concat([ascii('\x01vorbis'), be(0), Buffer.from([2]), le(44100), Buffer.alloc(14)])
  const second = Buffer.concat([ascii('\x03vorbis'), le(0), le(lines.length), ...lines.flatMap((l) => [le(l.length), l])])
  const page = (/** @type {Buffer} */ packet) => {
    const lacing = [...Array(Math.floor(packet.length / 255)).fill(255), packet.length % 255]
    return Buffer.concat([ascii('OggS'), Buffer.alloc(22), Buffer.from([lacing.length]), Buffer.from(lacing), packet])
  }
  return Buffer.concat([page(first), page(second)])
}
let n = 0
/** @param {string} ext @param {Buffer} bytes */
async function read(ext, bytes) {
  const path = join(dir, `${++n}.${ext}`)
  await writeFile(path, bytes)
  return readLyrics(path)
}

test('each format gives its words, with their times when it has them', async () => {
  for (const name of ['LYRICS', 'SYNCEDLYRICS', 'UNSYNCEDLYRICS', 'lyrics']) {
    assert.deepEqual(await read('flac', flacFile({ title: 'One', more: { [name]: LRC } })), TIMED, `FLAC ${name}`)
    assert.deepEqual(await read('ogg', ogg({ [name]: PLAIN })), UNTIMED, `Ogg ${name}`)
  }
  assert.deepEqual(await read('flac', flacFile({ more: { LYRICS: PLAIN, SYNCEDLYRICS: LRC } })), TIMED, 'with times before without')
  assert.deepEqual(await read('m4a', m4a(PLAIN)), UNTIMED)
  assert.deepEqual(await read('m4a', m4a(LRC)), TIMED)
  for (const how of [1, 2, 3]) assert.deepEqual(await read('mp3', mp3({ USLT: uslt(PLAIN, how, 'a note') })), UNTIMED, `USLT written the way ${how}`)
  assert.deepEqual(await read('mp3', mp3({ USLT: uslt('Café\nAñil', 0) }, 4)), { lines: ['Café', 'Añil'], times: null })
  assert.deepEqual(await read('mp3', mp3({ ULT: uslt(PLAIN, 1) }, 2)), UNTIMED, 'the oldest version')
  assert.deepEqual(await read('mp3', Buffer.concat([id3Tag({ title: 'One' }), Buffer.alloc(2000)])), null)
  assert.equal(await read('flac', flacFile({ title: 'One' })), null)
  assert.equal(await read('ape', apeFile({ title: 'One' })), null)
})

test('the times of an MP3: by lines, by syllables and by frames', async () => {
  const at = /** @type {[number, string][]} */ ([[1000, 'A lantern'], [2500, 'and a spoon']])
  const told = { lines: ['A lantern', 'and a spoon'], times: [1, 2.5] }
  for (const how of [1, 2, 3]) assert.deepEqual(await read('mp3', mp3({ USLT: uslt(PLAIN), SYLT: sylt(at, { how }) })), told, `written the way ${how}`)
  assert.deepEqual(await read('mp3', mp3({ SLT: sylt(at, { how: 1 }) }, 2)), told)
  assert.deepEqual(await read('mp3', mp3({ SYLT: sylt([[0, 'A lan'], [400, 'tern'], [2500, '\nand a'], [2900, ' spoon']]) })), { lines: ['A lantern', 'and a spoon'], times: [0, 2.5] })
  assert.deepEqual(await read('mp3', mp3({ SYLT: sylt([[100, 'A lantern'], [200, 'and a spoon']], { unit: 1 }) })), { lines: told.lines, times: [2.612, 5.224] }, 'frames of 1152 samples')
  assert.equal(syltOf(sylt(at, { kind: 5 }), 0), null, 'chords are not words')
})

test('the same line at several times, the times of each word, and an offset', () => {
  assert.deepEqual(lyricsIn('[00:30.00][00:10.00]Again\n[00:20.00]<00:20.10>Once <00:20.90>only'), { lines: ['Again', 'Once only', 'Again'], times: [10, 20, 30] })
  assert.deepEqual(lyricsIn('[offset:-1000]\n[00:10.5]Later')?.times, [11.5])
  assert.deepEqual(lyricsIn('[offset:99999]\n[00:10.5]Never before the start')?.times, [0])
  assert.deepEqual(lyricsIn('[Chorus]\nWords [00:01.00] inside')?.lines, ['[Chorus]', 'Words [00:01.00] inside'])
})

test('what comes out is plain lines, few and short, whatever went in', () => {
  const tag = '<img src=x onerror=alert(1)><b>bold</b>'
  assert.deepEqual(lyricsIn(`[00:01.00]${tag}`)?.lines, [tag], 'it is text, and stays text')
  assert.deepEqual(lyricsIn('a\u0000b\u001b[31mc\u202edef\u2066')?.lines, ['a b [31mc def'])
  for (const text of ['', ' \n\n\t\n', '[00:01.00]\n[00:02.00]  ', '[ar:Nobody]\n[by:x]', '\0\0\0']) assert.equal(lyricsIn(text), null, JSON.stringify(text))
  // What the reading costs, not how long the PC takes to get round to it.
  const began = process.cpuUsage()
  const huge = lyricsIn('[00:01.00]line\n'.repeat(400000))
  assert.ok(huge && huge.lines.length <= MOST.lines && huge.times?.length === huge.lines.length)
  assert.equal(lyricsIn('x'.repeat(5e6))?.lines[0].length, MOST.letters)
  for (const bad of ['[00:01.00]'.repeat(200000), '['.repeat(1e6), '<00:01'.repeat(200000), `[a:${' '.repeat(1e6)}`, ' '.repeat(1e6), `${'\n'.repeat(1e6)}end`]) lyricsIn(bad)
  const { user, system } = process.cpuUsage(began)
  assert.ok(user + system < 2_000_000, `${(user + system) / 1000} ms of work`)
})

test('broken and cut frames say nothing, or what they can', async () => {
  for (const b of [Buffer.alloc(0), Buffer.from([9, 1, 2, 3, 4, 5, 6, 7]), Buffer.from([1, 101, 110, 103]), Buffer.alloc(6)]) {
    assert.ok(!usltOf(b) || !bestOf([/** @type {import('../server/library/lyrics.mjs').Said} */ (usltOf(b))]))
    assert.equal(syltOf(b, 0), null)
  }
  const whole = sylt([[1000, 'A lantern'], [2500, 'and a spoon']], { how: 1 })
  for (let cut = 0; cut < whole.length; cut++) {
    const said = syltOf(whole.subarray(0, cut), 0)
    if (said) bestOf([said])
  }
  const file = mp3({ USLT: uslt(PLAIN, 1), SYLT: whole })
  for (let cut = 10; cut < 300; cut += 7) await read('mp3', file.subarray(0, cut))
  assert.equal(await read('mp3', mp3({ USLT: uslt('y'.repeat(MOST.bytes + 10)) })), null, 'larger than any song')
  assert.equal(await read('m4a', m4a(PLAIN).subarray(0, 70)), null)
})

test('the index does not carry them, and they are asked for by the track’s id', async () => {
  const music = join(dir, 'music', 'Nobody', 'Boats')
  await mkdir(music, { recursive: true })
  const says = (/** @type {number} */ number, more = {}) => flacFile({ artist: 'Nobody', album: 'Boats', title: `Song ${number}`, number, more })
  await writeFile(join(music, '1.flac'), says(1, { LYRICS: PLAIN }))
  await writeFile(join(music, '1.lrc'), '[00:01.00]From beside it')
  await writeFile(join(music, '2.flac'), says(2, { SYNCEDLYRICS: LRC }))
  await writeFile(join(music, '2.lrc'), 'Without times')
  await writeFile(join(music, '3.flac'), says(3))
  await writeFile(join(music, '3.lrc'), Buffer.concat([Buffer.from([0xfe, 0xff]), Buffer.from('Añil', 'utf16le').swap16()]))
  await writeFile(join(music, '4.flac'), says(4))
  await writeFile(join(music, '4.lrc'), Buffer.alloc(MOST.bytes + 1, 97))
  assert.equal((await readTags(join(music, '1.flac'))).words, undefined)
  const library = await openLibrary({ data: join(dir, 'data') })
  await library.setFolders([join(dir, 'music')])
  while (library.status().phase !== 'ready') await new Promise((resolve) => setTimeout(resolve, 5))
  const server = createApp(library)
  await new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(null)))
  after(() => server.close())
  const { port } = /** @type {import('node:net').AddressInfo} */ (server.address())
  const ask = async (/** @type {string} */ id) => (await fetch(`http://127.0.0.1:${port}/api/lyrics/${id}`)).json()
  const all = await Promise.all(library.tracks(library.albums[0].id).map(({ id }) => ask(id)))
  assert.deepEqual(all, [{ lines: ['From beside it'], times: [1] }, { lines: ['Without times'], times: null }, { lines: ['Añil'], times: null }, null])
  assert.equal(await ask('nobody'), null)
})
