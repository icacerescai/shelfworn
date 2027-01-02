import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { copyFile, mkdir, mkdtemp, readdir, readFile, rm, stat, symlink, truncate, utimes, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { after, test } from 'node:test'
import { promisify } from 'node:util'
import { parseCue } from '../server/library/cue.mjs'
import { cleanFolders, openLibrary } from '../server/library/library.mjs'
import { buildModel, fromFolder } from '../server/library/model.mjs'
import { countDiscs, farEnd, findFolders, scanFolder } from '../server/library/scan.mjs'
import { lengthOf } from '../server/library/length.mjs'
import { readPicture, readTags } from '../server/library/tags.mjs'
import { textOf } from '../server/library/written.mjs'
import { programs } from '../server/programs.mjs'
import { apeFile, dffFile, dsfFile, flacFile, id3Tag, JPEG } from '../tools/made.mjs'
import { moved } from '../tools/tidy.mjs'

/** @type {string[]} */
const made = []
after(() => Promise.all(made.map((dir) => rm(dir, { recursive: true, force: true }))))
/** A folder with these files in it. @param {Record<string, Buffer | string>} files */
async function folder(files) {
  const dir = await mkdtemp(join(tmpdir(), 'shelfworn-test-'))
  made.push(dir)
  for (const [name, body] of Object.entries(files)) {
    await mkdir(dirname(join(dir, name)), { recursive: true })
    await writeFile(join(dir, name), body)
  }
  return dir
}
const R = 'D:\\Music'
/** @param {string} path @param {Partial<import('../server/library/tags.mjs').Tags>} [tags] @returns {import('../server/library/model.mjs').FileRecord} */
const audio = (path, tags) => ({ path: `${R}\\${path}`, root: R, size: 1, mtime: 1, kind: 'audio', ...(tags ? { tags } : {}) })
/** @param {string} path @returns {import('../server/library/model.mjs').FileRecord} */
const image = (path) => ({ path: `${R}\\${path}`, root: R, size: 1, mtime: 1, kind: 'image' })
const short = (/** @type {import('../server/library/model.mjs').Disc[]} */ discs) => discs.map((d) => [d.artist, d.title, d.year, d.tracks.length])

test('a folder says what the tags do not', () => {
  /** @type {[string, string, (string | number | null)[]][]} */
  const cases = [
    ['Album', 'Artist', ['Artist', 'Album', null]],
    ['1999 - Album', 'Artist', ['Artist', 'Album', 1999]],
    ['(1999) Album', 'Artist', ['Artist', 'Album', 1999]],
    ['Album (1999)', 'Artist', ['Artist', 'Album', 1999]],
    ['Album (1999) [FLAC 24-96]', 'Artist', ['Artist', 'Album', 1999]],
    ['Artist - Album', '', ['Artist', 'Album', null]],
    ['Artist - 1999 - Album', '', ['Artist', 'Album', 1999]],
    ['Artist - Album', 'Artist', ['Artist', 'Album', null]],
    ['Album - Live', 'Artist', ['Artist', 'Album - Live', null]],
    ['1984', 'Artist', ['Artist', '1984', null]],
    ['2112', '', ['', '2112', null]],
    ['Album', '', ['', 'Album', null]]
  ]
  for (const [name, above, [artist, album, year]] of cases) assert.deepEqual(fromFolder(name, above), { artist, album, year }, `${above}/${name}`)
})

test('a disc’s folder inside another of the same disc is that disc, whichever name goes first', () => {
  for (const [outer, inner, artist, album] of [
    ['Ana - Hours', 'Hours - Ana', 'Ana', 'Hours'], ['Ana - Hours', 'Ana - Hours', 'Ana', 'Hours'],
    ['Ana - Hours (Deluxe) [16Bit-44.1kHz]', 'Hours (Deluxe) - Ana', 'Ana', 'Hours (Deluxe)'], ['Ana - Hours (Deluxe)', 'Hours - Ana [FLAC 24-96]', 'Ana', 'Hours (Deluxe)'],
    ['Ana & Beto - Hours - Live', 'Hours - Live - Ana & Beto', 'Ana & Beto', 'Hours - Live'], ['Ana - Ana', 'Ana - Ana', 'Ana', 'Ana'], ['Ana - ✨', '✨ - Ana', 'Ana', '✨']
  ]) {
    assert.deepEqual(fromFolder(inner, outer), { artist, album, year: null }, `${outer} / ${inner}`)
    const [disc, ...more] = buildModel([1, 2].map((n) => audio(`${outer}\\${inner}\\0${n}. Song.flac`)))
    assert.deepEqual([disc.artist, disc.title, disc.tracks.length, more.length], [artist, album, 2, 0])
  }
  assert.deepEqual(fromFolder('Nights - Beto', 'Ana - Hours'), { artist: 'Ana - Hours', album: 'Nights - Beto', year: null }, 'others are as they were')
  // Its guests are still its artist's, though only the folder says whose it is.
  assert.equal(buildModel([['Ana', 1], ['Ana & Beto', 2], ['Caro', 3]].map(([by, n]) => audio(`Ana - Hours\\Hours - Ana\\${n}.flac`, { artist: String(by), album: 'Hours', title: `S${n}` })))[0].artist, 'Ana')
})

test('a song whose name is only a symbol is as good as any', () => {
  const songs = ['🪐', 'Dawn', 'Noon', '✨', 'Dusk', '❤️', 'Night', 'Again', '🌎', 'Never', '♾️', 'End']
  const all = (/** @type {string} */ kind, /** @type {(song: string, i: number) => object} */ says, dir = 'Ana - Hours') => songs.map((song, i) => audio(`${dir}\\${String(i + 1).padStart(2, '0')}. ${song}.${kind}`, { durationMs: 200000, artist: 'Ana', album: 'Hours', ...says(song, i) }))
  const plain = /[a-z]/i
  for (const says of [(/** @type {string} */ title, /** @type {number} */ i) => ({ title, number: i + 1 }), () => ({}), (/** @type {string} */ title) => (plain.test(title) ? { title } : {})]) {
    const [disc, ...more] = buildModel(all('flac', says))
    assert.equal(more.length, 0)
    assert.deepEqual(disc.tracks.map((t) => t.title), songs)
  }
  // In two formats, all or half of them in each, of one length and with no numbers: each is still itself.
  const one = (/** @type {string} */ title, /** @type {string} */ kind) => audio(`Ana - Hours\\${title}.${kind}`, { durationMs: 200000, artist: 'Ana', album: 'Hours', title })
  for (const files of [songs.flatMap((title) => [one(title, 'flac'), one(title, 'wav')]), songs.map((title, i) => one(title, i % 2 ? 'wav' : 'flac'))]) {
    const [both, ...others] = buildModel(files)
    assert.equal(others.length, 0)
    assert.deepEqual(both.tracks.map((t) => t.title).sort(), [...songs].sort())
  }
  // And so are the discs, and who made them.
  const discs = buildModel(['❤️', '♾️', '✨'].map((album, i) => audio(`All\\${i}.flac`, { artist: 'Ana', album, title: 'S' })))
  assert.deepEqual([discs.length, new Set(discs.map((d) => d.id)).size], [3, 3])
})

test('without tags the folders make the discs, and CD1 and CD2 are one', () => {
  const discs = buildModel([
    audio('Ana\\Uno\\01 - First.flac'), audio('Ana\\Uno\\02 - Second.flac'),
    audio('Ana\\2001 - Dos\\CD1\\01 One.mp3'), audio('Ana\\2001 - Dos\\CD2\\01 Two.mp3'),
    audio('Ana\\Tres (Disc 1)\\01 One.mp3'), audio('Ana\\Tres (Disc 2)\\01 Two.mp3'),
    audio('Beto - Cuatro\\1.ape')
  ])
  assert.deepEqual(short(discs), [['Ana', 'Dos', 2001, 2], ['Ana', 'Tres', null, 2], ['Ana', 'Uno', null, 2], ['Beto', 'Cuatro', null, 1]])
  assert.deepEqual(discs[0].tracks.map((t) => t.title), ['One', 'Two'])
})

test('what the tags say counts more than the folders', () => {
  const tags = { artist: 'Real', album: 'True', year: 1990, title: 'T' }
  assert.deepEqual(short(buildModel([audio('Jazz\\Wrong - Name\\a.flac', tags), audio('Jazz\\Wrong - Name\\b.flac', tags)])), [['Real', 'True', 1990, 2]])
})

test('a disc by several is one disc, and one with guests is still its artist’s', () => {
  const by = (/** @type {string} */ artist, /** @type {number} */ number) => ({ artist, number, title: `T${number}`, album: 'Mix' })
  const several = buildModel([audio('Mix\\1.flac', by('A', 1)), audio('Mix\\2.flac', by('B', 2))])
  assert.deepEqual(short(several), [['Various Artists', 'Mix', null, 2]])
  assert.deepEqual(several[0].tracks.map((t) => t.title), ['A – T1', 'B – T2'])
  assert.deepEqual(short(buildModel([audio('Mix\\1.flac', by('A', 1)), audio('Mix\\2.flac', by('A feat. B', 2))])), [['A', 'Mix', null, 2]])
  assert.deepEqual(short(buildModel([audio('A\\Mix\\1.flac', by('A', 1)), audio('A\\Mix\\2.flac', by('C', 2))])), [['A', 'Mix', null, 2]])
})

test('a disc keeps its ids whatever is known of it later', () => {
  const id = buildModel([audio('Ana\\Uno\\01 - First.flac')])[0].id
  assert.equal(buildModel([audio('Ana\\Uno\\01 - First.flac', { title: 'First', year: 1990 })])[0].id, id)
})

test('a disc says what it was called until its songs were read, for what was kept by that name', () => {
  const [first] = buildModel([audio('Ana\\Uno\\1.flac'), image('Ana\\Uno\\cover.jpg')])
  const [read] = buildModel([audio('Ana\\Uno\\1.flac', { artist: 'Anna', album: 'One' }), image('Ana\\Uno\\cover.jpg')])
  assert.notEqual(read.id, first.id)
  assert.equal(read.was, first.id)
  assert.equal(first.was, undefined)
  assert.equal(buildModel([audio('Ana\\Uno\\1.flac', { artist: 'Ana', album: 'Uno' })])[0].was, undefined, 'it was always called so')
})

test('the cover: the file named so, the one inside the music, or any there is', () => {
  const inside = { offset: 1, length: 2 }
  const cover = (/** @type {import('../server/library/model.mjs').FileRecord[]} */ ...files) => {
    const from = buildModel(files)[0].cover
    return from && [from.file.path.slice(R.length + 1), from.picture]
  }
  const track = audio('A\\B\\1.flac', { picture: inside })
  assert.deepEqual(cover(track, image('A\\B\\back.jpg'), image('A\\B\\Folder.jpg')), ['A\\B\\Folder.jpg', null])
  assert.deepEqual(cover(track, image('A\\B\\back.jpg')), ['A\\B\\1.flac', inside])
  assert.deepEqual(cover(audio('A\\B\\1.flac'), image('A\\B\\a back.jpg'), image('A\\B\\a front.jpg')), ['A\\B\\a front.jpg', null])
  assert.deepEqual(cover(audio('A\\B\\1.flac'), image('A\\B\\Artwork\\x.jpg')), ['A\\B\\Artwork\\x.jpg', null])
  assert.equal(cover(audio('A\\B\\1.flac')), null)
  assert.equal(cover(audio('A\\B\\1.flac'), { ...image('A\\B\\cover.jpg'), cloud: true }), null)
})

const CUE = 'REM DATE 1975\r\nPERFORMER "Ana"\r\nTITLE "Whole"\r\nFILE "Whole.wav" WAVE\r\n  TRACK 01 AUDIO\r\n    TITLE "One"\r\n    INDEX 01 00:00:00\r\n  TRACK 02 AUDIO\r\n    TITLE "Two"\r\n    PERFORMER "Ana"\r\n    INDEX 00 03:00:00\r\n    INDEX 01 03:02:15\r\n'
test('a whole disc in one file has the tracks of its cue', () => {
  const sheet = parseCue(CUE)
  assert.equal(sheet.year, 1975)
  assert.deepEqual(sheet.files[0].tracks.map((t) => [t.number, t.title, t.start]), [[1, 'One', 0], [2, 'Two', 182.2]])
  const disc = audio('Ana - Whole\\Whole.ape', { durationMs: 400000 })
  /** @type {import('../server/library/model.mjs').FileRecord} */
  const cue = { ...audio('Ana - Whole\\Whole.cue'), kind: 'cue', sheet }
  for (const files of [[disc, cue], [{ ...disc, sheet }]]) {
    const [only, ...more] = buildModel(files)
    assert.equal(more.length, 0)
    assert.deepEqual([only.artist, only.title, only.year], ['Ana', 'Whole', 1975])
    assert.deepEqual(only.tracks.map((t) => [t.title, t.from, t.to, Math.round(t.seconds * 10)]), [['One', 0, 182.2, 1822], ['Two', 182.2, undefined, 2178]])
    assert.equal(new Set(only.tracks.map((t) => t.id)).size, 2)
  }
  // One that names each track's own file adds nothing, and one that does not fit is not believed.
  const each = parseCue(CUE.replace('  TRACK 02', 'FILE "2.wav" WAVE\r\n  TRACK 02'))
  assert.equal(buildModel([audio('X\\1.flac'), audio('X\\2.flac'), { ...cue, path: `${R}\\X\\x.cue`, sheet: each }])[0].tracks.length, 2)
  assert.equal(buildModel([{ ...audio('X\\1.flac', { durationMs: 100000 }), sheet }])[0].tracks.length, 1)
  assert.equal(textOf(Buffer.from('Canci\xf3n', 'latin1')), 'Canción')
})

test('a sheet full of spaces, or of tracks, is not read for ever', () => {
  const began = performance.now()
  const gap = ' '.repeat(200000)
  for (const line of [`FILE a${gap}!`, `FILE ${gap}!`, `TITLE a${gap}b${gap}!`, `${gap}TITLE a${gap}`]) parseCue(line)
  assert.ok(performance.now() - began < 500, `${Math.round(performance.now() - began)} ms`)
  assert.deepEqual(parseCue('FILE My disc.wav WAVE\n  TRACK 01 AUDIO\n  INDEX 01 00:00:00  ').files.map((f) => [f.name, f.tracks.length]), [['My disc.wav', 1]])

  const many = parseCue('FILE "a" WAVE\nTRACK 01 AUDIO\nINDEX 01 00:00:00\n'.repeat(20000))
  assert.ok(many.files.length < 1000 && many.files.reduce((sum, f) => sum + f.tracks.length, 0) < 1000)
  assert.ok(parseCue(`TITLE "${'x'.repeat(100000)}"`).title.length < 5000)
})

test('each format says what it is', async () => {
  const says = { title: 'Título', artist: 'Ana', albumArtist: 'Ana y Beto', album: 'Uno', number: 3, disc: 2, year: 1999, picture: JPEG }
  const dir = await folder({
    'a.flac': flacFile(says, { rate: 192000, bits: 24, seconds: 60 }), 'a.dsf': dsfFile(says), 'a.dff': dffFile(says), 'a.ape': apeFile(says),
    'a.mp3': Buffer.concat([id3Tag(says), Buffer.from([0xff, 0xfb, 0x90, 0]), Buffer.alloc(413)]),
    'broken.flac': Buffer.from('fLaC\0\0'), 'empty.mp3': '', 'odd.m4a': 'not music at all', 'short.dsf': 'DSD '
  })
  /** @type {[string, string, number | null, number | null, number | null][]} */
  const cases = [['a.flac', 'FLAC', 192000, 24, 60], ['a.dsf', 'DSD', 2822400, 1, 100], ['a.dff', 'DSD', 2822400, 1, 0.1], ['a.ape', 'APE', 96000, 24, 100], ['a.mp3', 'MP3', 44100, null, 0.026]]
  for (const [name, codec, rate, bits, seconds] of cases) {
    const t = await readTags(join(dir, name))
    assert.deepEqual([t.codec, t.title, t.artist, t.album, t.number, t.year, t.sampleRate, t.bits], [codec, 'Título', 'Ana', 'Uno', 3, 1999, rate, bits], name)
    // A bare MP3 does not say how long it is: its frames are counted apart, and nothing is made up.
    if (codec === 'MP3') assert.equal(t.durationMs, null)
    const ms = t.durationMs ?? await lengthOf(join(dir, name))
    assert.ok(Math.abs((ms ?? 0) / 1000 - Number(seconds)) < 0.01, `${name} lasts ${ms}`)
    assert.ok(t.picture && (await readPicture(join(dir, name), t.picture))?.equals(JPEG), `${name}: its cover`)
  }
  for (const name of ['broken.flac', 'empty.mp3', 'odd.m4a', 'short.dsf']) assert.equal((await readTags(join(dir, name))).title, '', name)
})

test('a file only in the cloud is never opened, and without an answer it counts as one', async () => {
  const dir = await folder({ 'A/B/1.flac': flacFile({}), 'A/B/2.flac': flacFile({}), 'A/B/notes.txt': 'x' })
  // As if neither took any room on this disk.
  const { files } = await scanFolder(dir, { marks: async (paths) => paths.map(() => 0) })
  assert.deepEqual(files.map((f) => [f.path.slice(-6), f.kind]), [['1.flac', 'audio'], ['2.flac', 'audio']])
  /** @type {string[]} */
  const opened = []
  const library = await openLibrary({
    data: join(dir, 'data'),
    scan: async () => ({ files: files.map((f, i) => ({ ...f, root: dir, ...(i ? {} : { cloud: /** @type {const} */ (true) }) })), closed: [], away: false }),
    read: async (path) => (opened.push(path), readTags(path))
  })
  await library.setFolders([dir])
  await until(library)
  assert.deepEqual(opened.map((p) => p.slice(-6)), ['2.flac'])
  const [a, b] = library.tracks(library.albums[0].id)
  assert.deepEqual([a.title, a.trouble, b.trouble], ['1', 'cloud_only', null])
  assert.equal((await library.audio(a.id))?.missing, 'cloud_only')
})

/** @param {import('../server/library/library.mjs').Library} library */
async function until(library) {
  while (library.status().phase !== 'ready') await new Promise((resolve) => setTimeout(resolve, 5))
}

/** The limit only ends a run in which it never happens, however busy the PC is. @param {() => boolean} yes */
async function eventually(yes) {
  for (const end = performance.now() + 60000; !yes() && performance.now() < end;) await new Promise((resolve) => setTimeout(resolve, 15))
}

test('the next time it opens with what it knew, and reads only what changed', async () => {
  const dir = await folder({ 'music/Ana/Uno/1.flac': flacFile({ title: 'Old' }), 'music/Ana/Uno/2.dsf': dsfFile({ title: 'Deep' }), 'music/Beto/Dos/1.flac': flacFile({ title: 'Other' }) })
  const [music, data] = [join(dir, 'music'), join(dir, 'data')]
  const before = await stat(join(music, 'Ana/Uno/1.flac'))
  let reads = 0
  const read = async (/** @type {string} */ path) => (reads++, readTags(path))
  const first = await openLibrary({ data, read })
  assert.equal(first.status().phase, 'new')
  await first.setFolders([music, join(music, 'Ana')]) // one inside the other
  await until(first)
  assert.equal(first.status().folders.length, 1)
  assert.equal(reads, 3)
  const ids = first.albums.map((a) => a.id)
  assert.deepEqual(first.tracks(ids[0]).map((t) => [t.title, t.codec, t.trouble]), [['Old', 'FLAC', null], ['Deep', 'DSD', 'format']])
  assert.equal((await first.audio(first.tracks(ids[0])[1].id))?.missing, 'format')

  const second = await openLibrary({ data, read })
  assert.deepEqual(second.albums, first.albums)
  await second.refresh()
  assert.equal(reads, 3)
  await writeFile(join(music, 'Beto/Dos/1.flac'), flacFile({ title: 'Newer name' }))
  await utimes(join(music, 'Beto/Dos/1.flac'), new Date(), new Date(2001, 1))
  await second.refresh()
  assert.equal(reads, 4)
  assert.equal(second.tracks(ids[1])[0].title, 'Newer name')

  // Its disk is not connected: nothing is lost, and it says why it does not sound.
  await moved(music, `${music}-gone`)
  const third = await openLibrary({ data, read })
  await third.refresh()
  assert.deepEqual(third.albums.map((a) => a.id), ids)
  assert.equal(third.status().folders[0].trouble, 'away')
  assert.equal(third.tracks(ids[1])[0].trouble, 'away')
  assert.equal((await third.audio(third.tracks(ids[1])[0].id))?.missing, 'away')
  await moved(`${music}-gone`, music)
  await third.refresh()
  assert.equal(third.tracks(ids[1])[0].trouble, null)
  assert.equal(reads, 4)

  // A disc that was deleted does go; the music itself was never touched.
  await rm(join(music, 'Beto'), { recursive: true })
  await third.refresh()
  assert.deepEqual(third.albums.map((a) => a.id), [ids[0]])
  assert.equal((await stat(join(music, 'Ana/Uno/1.flac'))).mtimeMs, before.mtimeMs)
  assert.deepEqual((await readdir(data)).sort(), ['library.json', 'settings.json'])
})

test('a disk that goes and comes back while it is open', async () => {
  const dir = await folder({ 'music/Ana/Uno/1.flac': flacFile({ title: 'One' }), 'other/Beto/Dos/1.flac': flacFile({ title: 'Two' }) })
  const [music, other] = [join(dir, 'music'), join(dir, 'other')]
  const library = await openLibrary({ data: join(dir, 'data') })
  await library.setFolders([music, other])
  await until(library)
  const ids = library.albums.map((a) => a.id)
  const troubles = () => ids.map((id) => library.tracks(id)[0].trouble)
  await moved(music, `${music}-gone`)
  await library.look()
  assert.deepEqual(troubles(), ['away', null])
  assert.deepEqual(library.status().folders.map((f) => f.trouble), ['away', null])
  // While it was away somebody put another disc in it.
  await mkdir(join(`${music}-gone`, 'Ana/Tres'), { recursive: true })
  await writeFile(join(`${music}-gone`, 'Ana/Tres/1.flac'), flacFile({ title: 'Three' }))
  await library.look()
  assert.equal(library.albums.length, 2)
  await moved(`${music}-gone`, music)
  await library.look()
  await until(library)
  assert.deepEqual(troubles(), [null, null])
  assert.equal(library.albums.length, 3)

  // It goes in the middle of being gone through: what was seen until then is not all there is.
  await moved(music, `${music}-gone`)
  assert.deepEqual(await scanFolder(music), { files: [], closed: [], away: true })
})

test('music behind a link is found, and each folder is gone through once wherever links lead', async () => {
  const dir = await folder({ 'music/Ana/One/1.flac': 'x', 'music/Ana/Two/1.flac': 'x', 'far/Beto/Three/1.flac': 'x', 'far/Beto/Four/1.flac': 'x' })
  const music = join(dir, 'music')
  const link = (/** @type {string} */ from, /** @type {string} */ to) => symlink(join(dir, to), join(dir, from), 'junction') // needs no permission
  await link('music/A friend', 'far')
  await link('music/Again', 'far/Beto')
  await link('music/Ana/Back', 'music') // two that lead back: every turn through them would double the folders
  await link('far/Round', 'music')
  await link('music/Two too', 'music/Ana/Two')
  await link('music/Nowhere', 'not there')
  const chosen = [music, join(dir, 'far')]
  const { files, closed } = await scanFolder(music, { folders: chosen, marks: async (paths) => paths.map(() => 0) })
  assert.deepEqual(files.map((f) => f.path.slice(music.length + 1)), ['Ana\\One\\1.flac', 'Ana\\Two\\1.flac'])
  assert.deepEqual(closed, [])
  // Time to go through them all, however busy the PC is: with less it says that there are more.
  assert.deepEqual(await countDiscs(music, 120000, chosen), { discs: 4, more: false })
})

test('where links lead is found by what they say, without going there', async () => {
  /** @type {Record<string, string>} */
  const links = { 'D:\\M\\Far': '\\\\pc\\share', 'D:\\M\\Long': '\\\\?\\UNC\\pc\\share\\in', 'D:\\M\\On': 'E:\\Other\\Music', 'E:\\Other': 'D:\\M\\Far', 'D:\\M\\Near': '..\\N', 'D:\\M\\Next': '.\\Far', 'D:\\M\\Own': '\\\\?\\D:\\N', 'D:\\A': 'D:\\B', 'D:\\B': 'D:\\A' }
  /** @type {string[]} */
  const asked = []
  const end = (/** @type {string} */ path) => farEnd(path, async (at) => (asked.push(at), links[at] ?? Promise.reject(new Error('no link'))))
  assert.equal(await end('D:\\M\\Far\\1.flac'), '\\\\pc\\share\\1.flac')
  assert.equal(await end('D:\\M\\Long\\1.flac'), '\\\\?\\UNC\\pc\\share\\in\\1.flac')
  assert.equal(await end('D:\\M\\On\\1.flac'), '\\\\pc\\share\\Music\\1.flac', 'through a folder that is itself a link')
  assert.equal(await end('D:\\M\\Next\\1.flac'), '\\\\pc\\share\\1.flac')
  for (const path of ['D:\\M\\Near\\1.flac', 'D:\\M\\Own\\1.flac', 'D:\\M\\1.flac', 'D:\\A\\1.flac']) assert.equal(await end(path), null, path)
  assert.ok(asked.every((path) => !path.startsWith('\\\\pc') && !/unc/i.test(path)), 'nothing was asked to the other PC')
})

test('a link is not followed to another PC, nor a file’s out of the folders chosen', async (t) => {
  const dir = await folder({ 'music/Ana/One/1.flac': 'x', 'music/Ana/One/cover.jpg': 'x', 'more/Beto/Two/1.flac': 'x', 'private/photo.jpg': 'x', 'private/talk.flac': 'x' })
  const [music, more] = ['music', 'more'].map((name) => join(dir, name))
  const FAR = '\\\\127.0.0.1\\nobody-shares-this'
  try {
    await symlink(join(dir, 'private/photo.jpg'), join(music, 'Ana/One/front.jpg'), 'file')
  } catch {
    return t.skip('this Windows does not let links be made')
  }
  await symlink(join(dir, 'private/talk.flac'), join(music, 'Ana/One/2.flac'), 'file')
  await symlink(join(more, 'Beto/Two/1.flac'), join(music, 'Ana/One/3.flac'), 'file')
  await symlink(`${FAR}\\cover.jpg`, join(music, 'Ana/One/back.jpg'), 'file')
  await symlink(FAR, join(music, 'Far'), 'dir')
  await symlink(join(music, 'Far'), join(dir, 'private/On'), 'junction') // two steps away
  await symlink(join(dir, 'private/On/Inside'), join(music, 'Far too'), 'junction')
  const began = performance.now()
  const { files, closed } = await scanFolder(music, { folders: [music, more], marks: async (paths) => paths.map(() => 0) })
  assert.deepEqual(files.map((f) => f.path.slice(music.length + 1)), ['Ana\\One\\1.flac', 'Ana\\One\\3.flac', 'Ana\\One\\cover.jpg'])
  assert.deepEqual(closed, [], 'nobody tried to open them')
  assert.deepEqual(await countDiscs(music), { discs: 1, more: false })
  assert.ok(performance.now() - began < 2000)

  // Changed for a link after it was found.
  const library = await openLibrary({ data: join(dir, 'data') })
  await library.setFolders([music])
  while (library.status().phase !== 'ready') await new Promise((resolve) => setTimeout(resolve, 5))
  const [disc] = library.albums
  const [first] = library.tracks(disc.id)
  assert.equal((await library.audio(first.id))?.missing, null)
  await rm(join(music, 'Ana/One/1.flac'))
  await symlink(join(dir, 'private/talk.flac'), join(music, 'Ana/One/1.flac'), 'file')
  assert.equal((await library.audio(first.id))?.missing, 'file_gone')
})

test('Windows’ programs are its own, not others of the same name', async () => {
  const dir = await folder({ 'empty/x': '' })
  const system = join(process.env.SystemRoot ?? '', 'System32')
  for (const name of ['powershell.exe', 'taskkill.exe', 'nvidia-smi.exe']) await copyFile(join(system, 'hostname.exe'), join(dir, name))
  const none = { PATH: dir, Path: dir, SystemRoot: join(dir, 'empty'), ProgramFiles: join(dir, 'empty') }
  assert.equal(programs(none).nvidia, null, 'the card’s is not looked for anywhere else')
  const ask = `import { powershell } from ${JSON.stringify(new URL('../server/library/scan.mjs', import.meta.url).href)}; process.stdout.write((await powershell('"it is me"')).text)`
  const { stdout } = await promisify(execFile)(process.execPath, ['--input-type=module', '-e', ask], { cwd: dir, env: { ...process.env, PATH: `${dir};${process.env.PATH}` } })
  assert.equal(stdout.trim(), 'it is me')
})

test('a reading cut half way goes on where it was', async () => {
  const dir = await folder(Object.fromEntries(Array.from({ length: 20 }, (_, i) => [`music/A/B/${i + 1}.flac`, flacFile({ title: `T${i + 1}` })])))
  const data = join(dir, 'data')
  let reads = 0
  const first = await openLibrary({
    data,
    read: async (path) => {
      if (++reads > 12) throw new Error('its disk is gone')
      return readTags(path)
    }
  })
  await first.setFolders([join(dir, 'music')])
  await until(first)
  assert.equal(first.albums[0].tracks, 20, 'what could not be read is there by its name')
  reads = 0
  const second = await openLibrary({ data, read: async (path) => (reads++, readTags(path)) })
  await second.refresh()
  assert.equal(reads, 8)
  assert.ok(second.tracks(second.albums[0].id).every((t) => /^T\d+$/.test(t.title)))
})

test('empty folders, broken indexes, and folders taken from B-Side', async () => {
  const dir = await folder({ 'none/readme.txt': 'x', 'music/A/B/1.flac': flacFile({}), 'bside.json': '', 'bad/library.json': '{"files": [', 'bad/settings.json': '[]' })
  const empty = await openLibrary({ data: join(dir, 'data1') })
  await empty.setFolders([join(dir, 'none'), join(dir, 'nowhere')])
  await until(empty)
  assert.deepEqual(empty.status().folders.map((f) => f.trouble), ['empty', 'away'])
  assert.deepEqual(empty.albums, [])
  await writeFile(join(dir, 'bside.json'), JSON.stringify({ folders: [join(dir, 'music')], files: [] }))
  const heir = await openLibrary({ data: join(dir, 'data2'), before: join(dir, 'bside.json') })
  await heir.refresh()
  assert.equal(heir.albums.length, 1)
  assert.deepEqual(JSON.parse(await readFile(join(dir, 'data2/settings.json'), 'utf8')), { folders: [join(dir, 'music')], online: false, lookupConsent: 'answered' })
  assert.equal((await openLibrary({ data: join(dir, 'data2') })).status().needsOnlineConsent, false)
  assert.equal((await openLibrary({ data: join(dir, 'bad') })).status().phase, 'new')
  assert.deepEqual(cleanFolders(['D:\\Music\\', 'd:\\music', 'D:\\Music\\Jazz', 'E:\\', 'relative', 7, '\\\\nas\\share\\x']), ['d:\\music', 'E:\\', '\\\\nas\\share\\x'])
})

test('the folders found say how many discs each has', async () => {
  const dir = await folder({ 'one/A/B/1.flac': '', 'one/A/C/CD1/1.flac': '', 'one/A/C/CD2/1.flac': '', 'two/x.txt': '' })
  assert.deepEqual(await countDiscs(join(dir, 'one')), { discs: 2, more: false })
  assert.deepEqual((await findFolders(async () => [join(dir, 'two'), join(dir, 'one'), join(dir, 'one')])).map((f) => f.discs), [2, 0])
})

test('a copy of a telephone on the PC has its music and not its sounds, and no disc goes for the .nomedia beside it', async () => {
  const dir = await folder({
    'Music/Ana/One/1.flac': '', 'Music/Ana/One/.nomedia': '', 'Music/Ana/Alarms/1.flac': '', 'DCIM/1.jpg': '', 'Ringtones/1.flac': '', 'Notifications/1.flac': '', 'Recordings/1.flac': '',
    'Band/Recordings/1.flac': '', 'Band/Podcasts/1.flac': ''
  })
  const { files } = await scanFolder(dir)
  assert.deepEqual(files.filter((f) => f.kind === 'audio').map((f) => f.path.slice(dir.length + 1).replaceAll('\\', '/')), ['Band/Podcasts/1.flac', 'Band/Recordings/1.flac', 'Music/Ana/Alarms/1.flac', 'Music/Ana/One/1.flac'])
  assert.equal((await countDiscs(dir)).discs, 4)
})

test('no track goes missing without a word: damaged, empty, oddly named or in a format not played', async () => {
  const odd = 'Café – ¿qué？ 東京 [$&] #1 100%'
  const music = await folder({
    'Ana/Uno/01 First.flac': flacFile({ title: 'First', artist: 'Ana', album: 'Uno', number: 1 }),
    'Ana/Uno/02 Torn.flac': Buffer.from('not a flac at all, though its name says so'),
    'Ana/Uno/03 Cut.flac': flacFile({ title: 'Cut', album: 'Uno' }).subarray(0, 20),
    'Ana/Uno/04 Nothing.mp3': '',
    'Ana/Uno/05 Torn.m4a': Buffer.concat([Buffer.from([0, 0, 0, 8]), Buffer.from('ftyp'), Buffer.from([0x7f, 0xff, 0xff, 0xff]), Buffer.from('moov')]),
    'Ana/Uno/06 Bad tag.mp3': Buffer.concat([Buffer.from('ID3\x03\0\0\x7f\x7f\x7f\x7f'), Buffer.from('TIT2\xff\xff\xff\xff', 'latin1'), Buffer.alloc(300, 0xff)]),
    'Ana/Uno/07 Windows.wma': Buffer.alloc(2000, 3),
    'Ana/Uno/08 Deep.dsf': dsfFile({ title: 'Deep' }),
    'Ana/Uno/09 Shop.m4p': Buffer.alloc(50, 1),
    'Ana/Uno/Track 10.ogg': Buffer.from('OggS and no more'),
    [`Ana/Uno/11 ${odd.replace('？', '')}.flac`]: flacFile({}),
    'Ana/Uno/no number.ape': apeFile({})
  })
  const library = await openLibrary({ data: `${music}-data` })
  made.push(`${music}-data`)
  await library.setFolders([music])
  await until(library)
  assert.equal(library.albums.length, 1)
  const tracks = library.tracks(library.albums[0].id)
  assert.equal(tracks.length, 12)
  const says = Object.fromEntries(tracks.map((t) => [t.title, t.trouble]))
  assert.deepEqual(says, {
    First: null, Torn: 'unreadable', Cut: 'unreadable', Nothing: 'empty_file', 'Bad tag': 'unreadable', Windows: 'format', Deep: 'format', Shop: 'unreadable', 'Track 10': 'unreadable',
    [odd.replace('？', '')]: null, 'no number': 'format'
  })
  for (const t of tracks) assert.equal((await library.audio(t.id))?.size, (await stat((await library.audio(t.id))?.path ?? '')).size)
})

test('one disc in two formats is one disc, with the best copy of each track', () => {
  const kinds = { flac: { codec: 'FLAC', bits: 16, sampleRate: 44100 }, m4a: { codec: 'ALAC', bits: 16, sampleRate: 44100 }, mp3: { codec: 'MP3', sampleRate: 44100 }, dsf: { codec: 'DSD', bits: 1, sampleRate: 2822400 } }
  /** @param {string} dir @param {keyof typeof kinds} kind @param {number[]} numbers @param {Partial<import('../server/library/tags.mjs').Tags>} [more] @param {string} [album] */
  const copy = (dir, kind, numbers, more = {}, album = 'Uno') => numbers.map((n) => audio(`${dir}\\${n}.${kind}`, { artist: 'Ana', album, title: `Song ${n}`, number: n, durationMs: 180000 + n * 7000 + (kind === 'mp3' ? 40 : 0), ...kinds[kind], ...more }))
  const codecs = (/** @type {import('../server/library/model.mjs').FileRecord[]} */ files) => buildModel(files).map((d) => d.tracks.map((t) => t.codec).join())

  assert.deepEqual(codecs([...copy('FLAC\\Uno', 'flac', [1, 2, 3]), ...copy('ALAC\\Uno', 'm4a', [1, 2, 3])]), ['FLAC,FLAC,FLAC'], 'in two folders')
  assert.deepEqual(codecs([...copy('Ana\\Uno', 'flac', [1, 2, 3]), ...copy('Ana\\Uno', 'm4a', [1, 2, 3])]), ['FLAC,FLAC,FLAC'], 'in one')
  assert.deepEqual(codecs([...copy('A\\Uno', 'flac', [1, 3]), ...copy('B\\Uno', 'm4a', [1, 2, 3])]), ['FLAC,ALAC,FLAC'], 'one of them not whole')
  assert.deepEqual(codecs([...copy('A\\Uno', 'flac', [1, 2]), ...copy('B\\Uno', 'm4a', [1, 2], { bits: 24, sampleRate: 96000 })]), ['ALAC,ALAC'], 'the finer')
  assert.deepEqual(codecs([...copy('A\\Uno', 'mp3', [1, 2]), ...copy('B\\Uno', 'dsf', [1, 2])]), ['MP3,MP3'], 'the one that plays')
  assert.deepEqual(codecs([...copy('A\\Uno', 'flac', [1, 2], { broken: true }), ...copy('B\\Uno', 'm4a', [1, 2])]), ['ALAC,ALAC'], 'the one that is whole')
  const [own] = buildModel(copy('A\\Uno', 'flac', [1, 2]))
  assert.equal(buildModel([...copy('A\\Uno', 'flac', [1, 2]), ...copy('B\\Uno', 'm4a', [1, 2])])[0].id, own.id, 'it is still the disc it was')

  // These are different discs.
  assert.equal(codecs([...copy('A\\Uno', 'flac', [1, 2]), ...copy('B\\Uno', 'm4a', [1, 2], { durationMs: 99000 })]).length, 2, 'played at another length')
  assert.equal(codecs([...copy('A\\Uno', 'flac', [1, 2, 4]), ...copy('B\\Uno', 'm4a', [1, 2, 3])]).length, 2, 'each with a track of its own')
  assert.equal(codecs([...copy('A\\Uno', 'flac', [1, 2]), ...copy('B\\Uno', 'm4a', [1, 2], {}, 'Uno (Live)')]).length, 2, 'another name')
  assert.equal(codecs([...copy('A\\Uno', 'flac', [1, 2]), ...copy('B\\Uno', 'flac', [1, 2])]).length, 2, 'two of one format stay as they were')
})

test('a picture too large to be a cover is not read', async () => {
  const dir = await folder({ 'A - One/01 a.flac': flacFile({ title: 'a' }, { rate: 44100, bits: 16, seconds: 60 }), 'A - One/cover.jpg': JPEG })
  const library = await openLibrary({ data: await folder({}) })
  await library.setFolders([dir])
  while (library.status().phase !== 'ready') await new Promise((resolve) => setTimeout(resolve, 10))
  const [{ id }] = library.albums
  assert.equal((await library.cover(id))?.type, 'image/jpeg')
  await truncate(join(dir, 'A - One/cover.jpg'), 65 * 1024 * 1024)
  assert.ok((await library.cover(id)) === null, "it was read whole")
})

test('a file made to be read for ever is left after a while', async () => {
  const name = Buffer.from('TITLE=late')
  const said = Buffer.alloc(12 + name.length)
  said.writeUInt32LE(1, 4)
  said.writeUInt32LE(name.length, 8)
  name.copy(said, 12)
  const page = (/** @type {Buffer} */ body) => Buffer.concat([Buffer.from('OggS'), Buffer.alloc(22), Buffer.from(body.length ? [1, body.length] : [0]), body])
  const head = Buffer.concat([Buffer.from('OpusHead'), Buffer.from([1, 2]), Buffer.alloc(9)])
  const block = (/** @type {number} */ type, /** @type {Buffer} */ body) => Buffer.concat([Buffer.from([type, 0, 0, body.length]), body])
  const frame = (/** @type {string} */ id, /** @type {string} */ says) => Buffer.concat([Buffer.from(id), Buffer.from([0, 0, 0, says.length + 1, 0, 0, 3]), Buffer.from(says)])
  const frames = (/** @type {number} */ n) => Buffer.concat([...Array(n).fill(Buffer.concat([Buffer.from('TXXX'), Buffer.alloc(6)])), frame('TIT2', 'late')])
  const id3 = (/** @type {Buffer} */ body) => Buffer.concat([Buffer.from('ID3'), Buffer.from([3, 0, 0, ...[21, 14, 7, 0].map((s) => (body.length >> s) & 127)]), body])
  const files = (/** @type {number} */ n) => ({
    'a.opus': Buffer.concat([page(head), ...Array(n).fill(page(Buffer.alloc(0))), page(Buffer.concat([Buffer.from('OpusTags'), said]))]),
    'a.flac': Buffer.concat([Buffer.from('fLaC'), ...Array(n).fill(block(1, Buffer.alloc(0))), block(0x84, said)]),
    'a.mp3': id3(frames(n))
  })
  for (const [n, title] of /** @type {[number, string][]} */ ([[200, 'late'], [30000, '']])) {
    const all = files(n)
    const dir = await folder(all)
    for (const file of Object.keys(all)) assert.equal((await readTags(join(dir, file))).title, title, `${file} with ${n} empty parts`)
  }
})

test('directory junctions outside the chosen folders are confined at scan and read time', async () => {
  const dir = await folder({
    'music/Ana/One/1.flac': flacFile({ artist: 'Ana', album: 'One', title: 'Own', number: 1 }),
    'music/Ana/One/1.lrc': '[00:01.00]Own line',
    'private/1.flac': flacFile({ artist: 'Secret', album: 'Private', title: 'Secret', number: 1 }),
    'private/1.lrc': '[00:01.00]Secret line',
    'private/cover.jpg': JPEG
  })
  const [music, secret, data] = ['music', 'private', 'data'].map((name) => join(dir, name))
  await symlink(secret, join(music, 'Ana', 'Escape'), 'junction')
  const { files } = await scanFolder(music, { folders: [music], marks: async (paths) => paths.map(() => 0) })
  assert.ok(!files.some((f) => f.path.includes('Escape')), 'junction pointing outside folders must not be scanned')
  assert.equal((await countDiscs(music)).discs, 1)

  // Post-scan TOCTOU: replacing an indexed album folder with a junction outside folders.
  const library = await openLibrary({ data })
  await library.setFolders([music])
  await until(library)
  const [disc] = library.albums
  const [track] = library.tracks(disc.id)
  assert.equal((await library.audio(track.id))?.missing, null)
  await rm(join(music, 'Ana', 'One'), { recursive: true })
  await symlink(secret, join(music, 'Ana', 'One'), 'junction')
  assert.equal((await library.audio(track.id))?.missing, 'file_gone')
  assert.equal(await library.lyrics(track.id), null)
})

test('concurrent saves of settings and index do not race on temporary files', async () => {
  const dir = await folder({ 'music/Ana/One/1.flac': flacFile({ artist: 'Ana', album: 'One', title: 'One', number: 1 }) })
  const [music, data] = [join(dir, 'music'), join(dir, 'data')]
  const library = await openLibrary({ data })
  await library.setFolders([music])
  await until(library)
  for (let i = 0; i < 15; i++) {
    await Promise.all([library.setOnline(i % 2 === 0), library.setFolders([music])])
  }
  await until(library)
  const saved = JSON.parse(await readFile(join(data, 'settings.json'), 'utf8'))
  assert.deepEqual(saved.folders, [music])
  assert.equal(typeof saved.online, 'boolean')
})

test('skipped linked folders are shown until the target is chosen, without duplicate albums', async () => {
  const dir = await folder({
    'music/Own/1.flac': flacFile({ artist: 'Ana', album: 'Own', title: 'One', number: 1 }),
    'other/More/1.flac': flacFile({ artist: 'Beto', album: 'More', title: 'Two', number: 1 })
  })
  const music = join(dir, 'music'), other = join(dir, 'other'), link = join(music, 'Link')
  await symlink(other, link, 'junction')
  const library = await openLibrary({ data: join(dir, 'data') })
  await library.setFolders([music])
  await until(library)
  assert.deepEqual(library.status().folders[0].skipped, [link])
  assert.deepEqual(library.albums.map((a) => a.title), ['Own'])
  await library.setFolders([music, other])
  await until(library)
  assert.deepEqual(library.status().folders[0].skipped ?? [], [])
  assert.deepEqual(library.albums.map((a) => a.title).sort(), ['More', 'Own'])
  assert.equal(library.albums.find((a) => a.title === 'More')?.tracks, 1)
})

test('watch rests while paused and looks once immediately on return', async (t) => {
  const dir = await folder({ 'music/Ana/Uno/1.flac': flacFile({ title: 'One' }) })
  const [music, data] = [join(dir, 'music'), join(dir, 'data')]
  let scans = 0
  const library = await openLibrary({
    data,
    scan: async (root, how) => (scans++, scanFolder(root, how))
  })
  await library.setFolders([music])
  await until(library)
  assert.equal(scans, 1)

  // Unpaused watch works as before (Android / local server default).
  const watch = library.watch(25)
  t.after(watch)
  await moved(music, `${music}-gone`)
  await eventually(() => library.status().folders[0].trouble === 'away')
  assert.equal(library.status().folders[0].trouble, 'away')

  // Paused while hidden/minimised: does not notice disk return or scan until resumed.
  watch.pause()
  await mkdir(join(`${music}-gone`, 'Ana/Dos'), { recursive: true })
  await writeFile(join(`${music}-gone`, 'Ana/Dos/1.flac'), flacFile({ title: 'Two' }))
  await moved(`${music}-gone`, music)
  const scansBefore = scans
  await new Promise((r) => setTimeout(r, 100))
  assert.equal(scans, scansBefore, 'zero scans while watch is paused')
  assert.equal(library.status().folders[0].trouble, 'away', 'folder stays away while paused')

  // Resuming looks once immediately and picks up the returned disk and its new disc.
  watch.resume()
  await eventually(() => library.albums.length === 2 && library.status().phase === 'ready')
  assert.equal(library.status().folders[0].trouble, null)
  assert.equal(library.albums.length, 2)
  assert.equal(scans, scansBefore + 1)
  watch()
})
