import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import crypto from 'node:crypto'
import { mkdir, mkdtemp, open, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { after, before, test } from 'node:test'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { buildPage, bundleLibrary, version } from '../android/web/build.mjs'
import { createHash } from '../android/web/node/crypto.js'
import * as own from '../android/web/node/path.js'
import { OWN } from '../android/web/words.js'
import { openLibrary } from '../server/library/library.mjs'
import { reportAddress } from '../src/report.js'
import { WORDS } from '../src/words.js'
import { flacFile, JPEG } from '../tools/made.mjs'
import { zipOf } from '../tools/reader/zip.mjs'
import { makeClassicPdf } from './fixtures/comics-kit.mjs'

const { join } = path
const HERE = fileURLToPath(new URL('.', import.meta.url))
/** @type {string} */
let root
/** @type {typeof import('./fixtures/android-library.js')} */
let phone
before(async () => {
  root = await mkdtemp(join(tmpdir(), 'shelfworn-phone-'))
  await bundleLibrary(join(HERE, 'fixtures/android-library.js'), join(root, 'library.mjs'))
  phone = await import(pathToFileURL(join(root, 'library.mjs')).href)
})
after(() => rm(root, { recursive: true, force: true }))

const settled = async (/** @type {{ status: () => { phase: string } }} */ library) => {
  while (library.status().phase !== 'ready') await new Promise((resolve) => setTimeout(resolve, 5))
}

/** The Android half's files, out of a folder of this PC. `gone`: its card was taken out; `shut`: Android forgot the permission. */
function files(/** @type {string} */ folder) {
  const says = async (/** @type {string} */ at) => {
    const s = await stat(at)
    return { dir: s.isDirectory(), size: s.isDirectory() ? 0 : s.size, mtime: Math.round(s.mtimeMs) }
  }
  const files = {
    gone: false, shut: false, reads: 0,
    real(/** @type {string} */ at) {
      if (files.gone) throw phone.trouble('ENODEV', at)
      if (files.shut) throw phone.trouble('EACCES', at)
      return join(folder, at)
    },
    async list(/** @type {string} */ at) {
      const dir = files.real(at)
      return Promise.all((await readdir(dir)).map(async (name) => ({ name, ...await says(join(dir, name)) })))
    },
    stat: async (/** @type {string} */ at) => says(files.real(at)),
    async read(/** @type {string} */ at, /** @type {number} */ from, /** @type {number} */ length) {
      files.reads++
      const file = await open(files.real(at))
      try {
        const bytes = new Uint8Array(length)
        const { bytesRead } = await file.read(bytes, 0, length, from)
        return { bytes: bytes.subarray(0, bytesRead), size: (await file.stat()).size }
      } finally {
        await file.close()
      }
    }
  }
  return files
}
function memory() {
  /** @type {Map<string, Uint8Array | string>} */
  const kept = new Map()
  return {
    kept,
    get: async (/** @type {string} */ at) => kept.get(at),
    put: async (/** @type {string} */ at, /** @type {Uint8Array | string} */ what) => void kept.set(at, what),
    async move(/** @type {string} */ from, /** @type {string} */ to) {
      kept.set(to, /** @type {string} */ (kept.get(from)))
      kept.delete(from)
    },
    remove: async (/** @type {string} */ at) => void kept.delete(at)
  }
}

test('the library gives on a telephone the discs it gives on the PC, and remembers them', async () => {
  const music = join(root, 'pc', 'Music')
  const put = async (/** @type {string} */ at, /** @type {Buffer | string} */ what) => {
    await mkdir(path.dirname(join(music, at)), { recursive: true })
    await writeFile(join(music, at), what)
  }
  await put('東京 & Café/1999 - Qué/CD1/01.flac', flacFile({ artist: '東京 & Café', album: '¿Qué?', title: 'Uno', number: 1, picture: JPEG, more: { LYRICS: '[00:01.00]hola' } }))
  await put('東京 & Café/1999 - Qué/CD2/01 - Dos.flac', flacFile({}))
  await put('AC-DC/Live/song.flac', flacFile({ artist: 'AC/DC', album: 'Live', title: 'Song', number: 1 }))
  await put('AC-DC/Live/song.lrc', 'beside')
  await put('AC-DC/Live/cover.jpg', JPEG)
  await put('Whole/whole.flac', flacFile({}, { seconds: 600 }))
  await put('Whole/whole.cue', 'PERFORMER "W"\nTITLE "Whole"\nFILE "D:\\rip\\whole.wav" WAVE\n  TRACK 01 AUDIO\n    TITLE "A"\n    INDEX 01 00:00:00\n  TRACK 02 AUDIO\n    TITLE "B"\n    INDEX 01 05:00:00\n')
  await put('.hidden/no.flac', flacFile({ title: 'no' }))

  const pc = await openLibrary({ data: join(root, 'data') })
  await pc.setFolders([music])
  const [from, store] = [files(join(root, 'pc')), memory()]
  phone.use({ music: from, store })
  const here = await phone.openLibrary({ data: '/data' })
  await here.setFolders(['/Music'])
  await Promise.all([settled(pc), settled(here)])

  /** @param {typeof pc} library */
  const all = async (library) => Promise.all(library.albums.map(async ({ id, was, ...album }) => ({
    ...album, renamed: Boolean(was), cover: (await library.cover(id))?.type ?? null,
    tracks: await Promise.all(library.tracks(id).map(async ({ id, ...track }) => ({ ...track, lyrics: await library.lyrics(id) })))
  })))
  const said = await all(/** @type {any} */ (here))
  assert.equal(said.length, 3)
  assert.deepEqual(said, await all(pc))
  assert.equal(here.status().online, false, 'lookups are off until somebody turns them on')

  // Another day: at once, and without opening again what did not change.
  const { reads } = from
  const again = await phone.openLibrary({ data: '/data' })
  assert.deepEqual(again.albums, here.albums)
  await again.refresh()
  assert.equal(from.reads, reads)
  // The card is taken out: its discs stay, and say why they do not play.
  from.gone = true
  await again.look()
  assert.equal(again.status().folders[0].trouble, 'away')
  assert.equal(again.albums.length, 3)
  assert.equal(again.tracks(again.albums[0].id)[0].trouble, 'away')
})

test('a folder whose permission is gone says so, keeps all it had, and goes on once it is chosen again', async () => {
  const folder = join(root, 'shut')
  await mkdir(join(folder, 'All/Disc'), { recursive: true })
  await mkdir(join(folder, 'All/Comics'), { recursive: true })
  for (const n of [1, 2]) await writeFile(join(folder, `All/Disc/0${n}.flac`), flacFile({ artist: 'A', album: 'Disc', title: `T${n}`, number: n }))
  await writeFile(join(folder, 'All/Comics/One 1.cbz'), zipOf([['1.jpg', JPEG], ['2.jpg', JPEG]]))
  const [from, store] = [files(folder), memory()]
  phone.use({ music: from, store })
  const open = async () => {
    const [library, comics] = [await phone.openLibrary({ data: '/data' }), await phone.openComics({ data: '/data' })]
    return { library, comics }
  }
  const first = await open()
  await first.library.setFolders(['/All'])
  await first.comics.setFolders(['/All'])
  await Promise.all([settled(first.library), first.comics.settled()])
  const [discs, volumes] = [first.library.albums, first.comics.volumes]
  assert.deepEqual([discs.length, volumes.length], [1, 1])
  const [song, other] = first.library.tracks(discs[0].id)

  // It goes while the app is open.
  from.shut = true
  await first.library.look()
  assert.equal(first.library.status().folders[0].trouble, 'closed')

  // And it is gone when the app is opened.
  const { library, comics } = await open()
  await library.refresh()
  await comics.refresh()
  assert.deepEqual([library.albums, comics.volumes], [discs, volumes])
  assert.deepEqual([library.status().folders[0].trouble, comics.status().folders[0].trouble], ['closed', 'closed'])
  assert.equal(library.tracks(discs[0].id)[0].trouble, 'closed')
  const { reads } = from
  await library.look()
  assert.equal(library.status().phase, 'ready', 'it goes through a folder that is still closed again and again')

  // Chosen again: nothing had to be read anew.
  from.shut = false
  await library.look()
  await settled(library)
  await comics.refresh()
  assert.deepEqual([library.albums, comics.volumes], [discs, volumes])
  assert.deepEqual([library.status().folders[0].trouble, comics.status().folders[0].trouble], [null, null])
  assert.equal(from.reads, reads)

  // One song that was deleted is another thing.
  await rm(join(folder, 'All/Disc/01.flac'))
  await new Promise((resolve) => setTimeout(resolve, 3100)) // a listing answers for its files that long
  assert.equal((await library.audio(song.id))?.missing, 'file_gone')
  assert.equal((await library.audio(other.id))?.missing, null)
  from.shut = true
  assert.equal((await library.audio(other.id))?.missing, 'closed', 'the song was said to be gone')
})

test('a telephone’s own sounds are not music in a wide folder, and are when they are what was chosen', async () => {
  const folder = join(root, 'wide')
  const put = async (/** @type {string} */ at, /** @type {Buffer | string} */ what) => {
    await mkdir(path.dirname(join(folder, at)), { recursive: true })
    await writeFile(join(folder, at), what)
  }
  const song = (/** @type {string} */ at, seconds = 200) => put(`Phone/${at}.flac`, flacFile({ title: at, artist: 'A', album: path.dirname(at) }, { seconds }))
  const music = ['Music/Ana/One/Song', 'Music/Beto/Alarms/An album of that name', 'Music/Beto/Recordings/Another', 'Download/Bought', 'WhatsApp/Media/WhatsApp Audio/Sent by a friend']
  const voice = 'Android/media/com.whatsapp/WhatsApp/Media/WhatsApp Voice Notes'
  const sounds = [
    'Ringtones/Ring', 'Notifications/Ping', 'Alarms/Wake', 'Ringtones/An app/Ring', 'Music/Notifications/Ping', 'media/audio/notifications/Ping', 'media/audio/ringtones/Ring',
    'Recordings/Voice Recorder/Memo', 'MIUI/sound_recorder/call_rec/Call', 'Music/Recordings/Standard Recordings/Memo', `${voice}/202601/Note`, 'Telegram/Telegram Audio/Note', 'Game/sounds/Jump'
  ]
  for (const at of [...music, ...sounds]) await song(at)
  await song('Music/Ana/One/Interlude', 1)
  // What an app hides. Android pays no attention to the one in Music, and many keep comics in a folder with one.
  for (const at of ['Game', 'Telegram/Telegram Audio', voice, `${voice}/202601`, 'Music', 'Comics']) await put(`Phone/${at}/.nomedia`, '')
  await put('Phone/Comics/One 1.cbz', zipOf([['1.jpg', JPEG], ['2.jpg', JPEG]]))

  const from = files(folder)
  const read = async (/** @type {string} */ chosen, store = memory()) => {
    phone.use({ music: from, store })
    const library = await phone.openLibrary({ data: '/data' })
    await library.setFolders([chosen])
    await settled(library)
    return { library, store }
  }
  const titles = (/** @type {Awaited<ReturnType<typeof read>>['library']} */ library) => library.albums.flatMap(({ id }) => library.tracks(id).map(({ title }) => title)).sort()
  const { library, store } = await read('/Phone')
  assert.deepEqual(titles(library), [...music, 'Music/Ana/One/Interlude'].sort())

  // An index of a version that took them for music: they go the next time the folder is read, and the rest is as it was.
  const index = JSON.parse(String(store.kept.get('/data/library.json')))
  const [one] = index.files
  index.files.push(...sounds.map((at) => ({ ...one, path: `/Phone/${at}.flac`, tags: { ...one.tags, title: at, album: path.dirname(at) } })))
  store.kept.set('/data/library.json', JSON.stringify(index))
  const updated = await phone.openLibrary({ data: '/data' })
  assert.equal(titles(updated).length, music.length + 1 + sounds.length)
  const { reads } = from
  await updated.refresh()
  assert.deepEqual(updated.albums, library.albums)
  assert.equal(from.reads, reads)

  const comics = await phone.openComics({ data: '/data' })
  await comics.setFolders(['/Phone'])
  await comics.settled()
  assert.equal(comics.volumes.length, 1)

  for (const [chosen, ...has] of [
    ['Notifications', 'Notifications/Ping'], ['Ringtones/An app', 'Ringtones/An app/Ring'], ['Recordings', 'Recordings/Voice Recorder/Memo'],
    [voice, `${voice}/202601/Note`], ['Telegram/Telegram Audio', 'Telegram/Telegram Audio/Note'], ['Game/sounds', 'Game/sounds/Jump']
  ]) assert.deepEqual(titles((await read(`/Phone/${chosen}`)).library), has, chosen)
})

test('a telephone’s own photos are not comics in a wide folder, and are when they are what was chosen', async () => {
  const folder = join(root, 'photos')
  const put = async (/** @type {string} */ at, /** @type {Buffer | string} */ what) => {
    await mkdir(path.dirname(join(folder, 'Phone', at)), { recursive: true })
    await writeFile(join(folder, 'Phone', at), what)
  }
  const pages = async (/** @type {string} */ at) => { for (const n of [1, 2]) await put(`${at}/${n}.jpg`, JPEG) }
  const media = 'Android/media/com.whatsapp/WhatsApp/Media'
  const photos = [
    'DCIM/Camera', 'DCIM/Screenshots', 'DCIM/Trip', 'Pictures', 'Pictures/Screenshots', 'Pictures/Instagram', 'Pictures/Telegram', `${media}/WhatsApp Images`, `${media}/WhatsApp Images/Sent`,
    `${media}/WhatsApp Images/Private`, `${media}/WhatsApp Documents`, 'Telegram/Telegram Images', 'Telegram/Telegram Documents', 'Copied/WhatsApp Images/Private'
  ]
  for (const at of [...photos, 'Pictures/Drawn by me', 'Download/Found', 'Comics/Private', 'Comics/Album/Pictures']) await pages(at)
  // It says nothing of comics: many keep them in a folder with one.
  for (const at of ['Comics', `${media}/WhatsApp Images/Private`]) await put(`${at}/.nomedia`, '')
  for (const at of ['Comics/Lamp 1', 'Telegram/Telegram Documents/Lamp 2']) await put(`${at}.cbz`, zipOf([['1.jpg', JPEG], ['2.jpg', JPEG]]))
  await put(`${media}/WhatsApp Documents/Novel.pdf`, makeClassicPdf(2))
  await put('Download/Work.zip', zipOf([['a.txt', Buffer.from('x')]]))

  const read = async (/** @type {string[]} */ chosen, /** @type {Record<string, 'comic' | 'book'>} */ only = {}) => {
    const store = memory()
    phone.use({ music: files(folder), store })
    const comics = await phone.openComics({ data: '/data' })
    await comics.setFolders(chosen, false, only)
    await comics.settled()
    return { comics, store }
  }
  const series = (/** @type {Awaited<ReturnType<typeof read>>['comics']} */ comics) => comics.volumes.map((v) => v.series).sort()
  const { comics, store } = await read(['/Phone'])
  assert.deepEqual(series(comics), ['Drawn by me', 'Found', 'Lamp', 'Lamp', 'Novel', 'Pictures', 'Private'])
  assert.deepEqual(comics.status().folders[0].left, [{ name: 'Download/Work.zip', why: 'others' }])

  // What another version took for a comic goes the next time, and the real ones keep what was said of them.
  const mine = comics.volumes.find((v) => v.series === 'Found')?.id ?? ''
  await comics.setKind(mine, 'book')
  const index = JSON.parse(String(store.kept.get('/data/comics-index.json')))
  for (const at of photos) index.files[`/Phone/${at}`] = index.files['/Phone/Download/Found']
  store.kept.set('/data/comics-index.json', JSON.stringify(index))
  const updated = await phone.openComics({ data: '/data' })
  await updated.refresh()
  await updated.settled()
  assert.deepEqual(updated.volumes, comics.volumes)
  assert.equal(updated.volumes.find((v) => v.id === mine)?.kind, 'book')
  assert.deepEqual(Object.keys(JSON.parse(String(store.kept.get('/data/comics-index.json'))).files).filter((at) => photos.includes(at.slice('/Phone/'.length))), [])

  for (const [chosen, ...has] of [
    ['DCIM/Camera', 'Camera'], ['DCIM', 'Camera', 'Screenshots', 'Trip'], ['Pictures/Instagram', 'Instagram'], [`${media}/WhatsApp Images/Private`, 'Private'], ['Pictures', 'Drawn by me', 'Pictures']
  ]) assert.deepEqual(series((await read([`/Phone/${chosen}`])).comics), has, chosen)
  // One loose picture makes a volume of all that is under it, and the photos do not go into it either.
  await put('Loose.jpg', JPEG)
  const whole = (await read(['/Phone'])).comics
  const phoneItself = whole.volumes.find((v) => v.series === 'Phone')
  assert.equal(phoneItself?.pages, 1 + 2 * ['Pictures/Drawn by me', 'Download/Found', 'Comics/Private', 'Comics/Album/Pictures'].length)
  await rm(join(folder, 'Phone/Loose.jpg'))
  // Given to comics alone, inside the wide one: it was chosen too.
  const both = (await read(['/Phone', '/Phone/DCIM/Trip'], { '/Phone/DCIM/Trip': 'comic' })).comics
  assert.deepEqual(series(both), [...series(comics), 'Trip'])
})

test('a cover larger than one request to the Android half is read whole, out of its folder and out of a song', async () => {
  // What `MusicFiles.read` gives at once, and refuses past: the same number, out of it.
  const kotlin = await readFile(join(HERE, '../android/app/src/main/java/dev/shelfworn/android/MusicFiles.kt'), 'utf8')
  const most = Number(/length in 0\.\.\((\d+) \* 1024 \* 1024\)/.exec(kotlin)?.[1]) * 1024 * 1024
  assert.ok(most > 0)
  const folder = join(root, 'large')
  const cover = Buffer.concat([JPEG, Buffer.alloc(most + (1 << 20))])
  for (const [at, what] of /** @type {const} */ ([['Music/Beside/01.flac', flacFile({ artist: 'A', album: 'Beside', title: 'One' })], ['Music/Beside/cover.jpg', cover], ['Music/Inside/01.flac', flacFile({ artist: 'A', album: 'Inside', title: 'One', picture: cover })]])) {
    await mkdir(path.dirname(join(folder, at)), { recursive: true })
    await writeFile(join(folder, at), what)
  }
  const from = files(folder)
  const { read } = from
  from.read = async (at, start, length) => {
    if (length > most) throw phone.trouble('EIO', at)
    return read(at, start, length)
  }
  phone.use({ music: from, store: memory() })
  const library = await phone.openLibrary({ data: '/data' })
  await library.setFolders(['/Music'])
  await settled(library)
  assert.equal(library.albums.length, 2)
  for (const { id, title } of library.albums) assert.equal((await library.cover(id))?.bytes.length, cover.length, title)
})

test('a path is what it is in Node, for all that the library asks of one', () => {
  const paths = ['/', '/Music', '/Music/', '/Internal storage/Music/AC\\DC/01. a.b.flac', '/a//b/./c/../d.FLAC', '/a/.hidden', '/a/b.', '/SD card/Música/東京.mp3', '/a\\b/c\\', '/a/b c /d']
  for (const p of paths) {
    for (const what of /** @type {const} */ (['normalize', 'basename', 'dirname', 'extname', 'isAbsolute'])) assert.equal(own[what](p), path.posix[what](p), `${what} ${p}`)
    for (const what of /** @type {const} */ (['normalize', 'basename', 'dirname'])) assert.equal(own.win32[what](p), path.win32[what](p), `win32 ${what} ${p}`)
    assert.equal(own.join(p, '..', 'x'), path.posix.join(p, '..', 'x'))
    assert.equal(own.resolve(p, '../y'), path.posix.resolve(p, '../y'))
    assert.equal(own.win32.join(p, 'x'), path.win32.join(p, 'x'))
    for (const other of paths) assert.equal(own.win32.relative(p, other), path.win32.relative(p, other), `${p} to ${other}`)
  }
  assert.equal(own.win32.basename('D:\\rip\\whole.wav'), 'whole.wav')
  assert.equal(own.win32.basename('D:whole.wav'), 'whole.wav')
})

test('a disc has the same name for the same thing: the hash is Node’s', () => {
  for (const text of ['', 'abc', '東京|¿qué?', 'x'.repeat(55), 'x'.repeat(56), 'x'.repeat(64), 'y'.repeat(1000)]) {
    for (const how of /** @type {const} */ (['hex', 'base64url'])) assert.equal(createHash('sha1').update(text).digest(how), crypto.createHash('sha1').update(text).digest(how))
  }
})

test('every language says the telephone’s own things, and nothing the page says speaks of a PC', () => {
  for (const own of Object.values(OWN)) assert.deepEqual(Object.keys(own).sort(), Object.keys(OWN.en).sort())
  for (const language of /** @type {const} */ (['en', 'es', 'ja'])) {
    const words = { ...WORDS[language], ...OWN[language] }
    /** Texts of what a telephone does not show: AIMP, the box to write a place, the page away from the PC, a gamepad's lines. */
    const unseen = /^(bside_closed|no_seek|or_write|whole_path|from_pc|browse_|consent_|help_(?!how|view)|menu_test_build)/
    const wrong = Object.entries(words).filter(([key, text]) => !unseen.test(key) && /\bPCs?\b|Windows|OneDrive|\bkeys?\b|\bteclas?\b|(?<!十字)キー(?!ボード)/i.test(text))
    assert.deepEqual(wrong, [], language)
  }
})

test('the page made for Android asks for nothing outside, and carries the licences of what is in it', async () => {
  const web = join(root, 'web')
  const inside = await buildPage(web)
  const html = await readFile(join(web, 'index.html'), 'utf8')
  assert.match(html, /content-security-policy" content="default-src 'none'/)
  assert.doesNotMatch(html, /importmap|https?:\/\//)
  for (const file of ['src/main.js', 'src/painter.js', 'library.js', 'vendor/shelfworn-archive.wasm', 'vendor/pdfjs/build/pdf.min.mjs', 'vendor/pdfjs/build/pdf.worker.min.mjs', 'vendor/pdfjs/wasm/openjpeg.wasm', 'vendor/pdfjs/cmaps/UniJIS-UTF16-H.bcmap', 'models/case.glb', 'models/double.glb', 'font/schibsted-grotesk.woff2', 'font/literata-latin.woff2']) assert.ok((await stat(join(web, file))).size > 1000, file)
  assert.doesNotMatch(await readFile(join(web, 'src/main.js'), 'utf8'), /stages print/, 'it carries the log of a build made to be measured')
  const licences = await readFile(join(web, 'licences.txt'), 'utf8')
  assert.ok(licences.startsWith(`Shelfworn ${version}\n`))
  for (const what of [/GNU GENERAL PUBLIC LICENSE/, /three\.js authors/i, /Feross/, /libarchive 3\.8\.12/i, /XZ Utils/i, /zlib 1\.4/i, /bzip2 1\.0\.6/i, /OpenJPEG/i, /PDFium/i, /Denis Pushkarev/, /SIL OPEN FONT LICENSE/i, /Apache License/, /B-Side contributors/, /LIBERATION FONT SOFTWARE/, /Liberation Sans 1\.07\.4.*https:\/\/packages\.debian\.org\//, /Foxit.*https:\/\/pdfium\.googlesource\.com\//, /Copyright 2014 PDFium Authors/, /Copyright 1990-2009 Adobe Systems/, /Emscripten authors/, /Rich Felker/, /Apple Inc/, /Checker Framework developers/]) assert.match(licences, what)
  // Whatever else esbuild puts in one day has to be named there too.
  assert.deepEqual(inside, ['base64-js', 'buffer', 'ieee754', 'three'])
})

test('a PDF opens where the WebView is behind: on Android 8 and 9 it stays at 138', async () => {
  const web = join(root, 'web-behind')
  await buildPage(web)
  const at = (/** @type {string} */ file) => JSON.stringify(pathToFileURL(join(web, 'vendor/pdfjs/build', file)).href)
  // In a process of its own, without what came to V8 after 138, whatever this Node has.
  const { status, stdout, stderr } = spawnSync(process.execPath, ['--input-type=module', '-e', `
    for (const [of, names] of [[Map.prototype, ['getOrInsert', 'getOrInsertComputed']], [WeakMap.prototype, ['getOrInsert', 'getOrInsertComputed']], [Uint8Array.prototype, ['toHex', 'toBase64', 'setFromHex', 'setFromBase64']], [Uint8Array, ['fromHex', 'fromBase64']], [Math, ['sumPrecise']]]) for (const name of names) delete of[name]
    globalThis.DOMMatrix ??= class {}
    const objects = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>', '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 90 120] /Contents 4 0 R >>', '<< /Length 13 >>\\nstream\\n0 0 9 9 re f \\nendstream']
    const pdf = await import(${at('pdf.min.mjs')})
    pdf.GlobalWorkerOptions.workerSrc = ${at('pdf.worker.min.mjs')}
    const data = new TextEncoder().encode('%PDF-1.4\\n' + objects.map((o, i) => (i + 1) + ' 0 obj\\n' + o + '\\nendobj\\n').join('') + 'trailer\\n<< /Size 5 /Root 1 0 R >>\\n%%EOF')
    const book = await pdf.getDocument({ data, verbosity: 0 }).promise
    const page = await book.getPage(1)
    console.log(book.numPages, page.view.join(' '), (await page.getOperatorList()).fnArray.length > 0)
    process.exit(0)
  `], { encoding: 'utf8' })
  assert.equal(status, 0, stderr.slice(-800))
  assert.match(stdout, /^1 0 0 90 120 true$/m)
})

test('a report from a telephone says Android, and one from the PC says Windows', () => {
  const now = { version: '1', card: 'x', light: true, discs: 1, track: null }
  const say = (/** @type {object} */ more) => new URL(reportAddress({ ...now, ...more }, WORDS.en)).searchParams.get('body') ?? ''
  assert.match(say({ android: '15 (API 35)' }), /- Android: 15 \(API 35\)\n/)
  assert.doesNotMatch(say({ android: '15 (API 35)' }), /Windows/)
  assert.match(say({ windows: 'Windows 11' }), /- Windows: Windows 11\n/)
})

test('what the browser does not deliver between the page and its library is asked for again, and done once', async () => {
  const calls = '../android/web/calls.js'
  const real = globalThis.BroadcastChannel
  /** @type {BroadcastChannel[]} */
  const all = []
  /** What is lost on its way, each once. @type {((data: any) => boolean)[]} */
  let loses = []
  globalThis.BroadcastChannel = /** @type {any} */ (class extends real {
    constructor(/** @type {string} */ name) {
      super(name)
      all.push(this)
    }
    addEventListener(/** @type {string} */ type, /** @type {any} */ then) {
      super.addEventListener(type, (/** @type {any} */ event) => {
        const lost = loses.find((is) => is(event.data))
        if (!lost) return then(event)
        loses = loses.filter((is) => is !== lost)
      })
    }
  })
  try {
    const [page, library] = await Promise.all(['loses', 'answers'].map((who) => import(`${calls}?${who}`)))
    /** @type {string[]} */
    const done = []
    // It was asked before the library was there, and the word that it came is lost: the page would never start.
    loses = [(data) => 'ready' in data]
    const early = page.ask('/api/albums', 'GET', '')
    await new Promise((resolve) => setTimeout(resolve, 20))
    library.serve(async (/** @type {{ url: string }} */ { url }) => {
      done.push(url)
      return { body: new Uint8Array(1000).fill(7), type: 'image/jpeg' }
    })
    assert.equal((await early).status, 200)
    // The answer is lost, and what was asked for changes something: it is not to be done again.
    loses = [(data) => 'answer' in data]
    const { body, type } = await page.ask('/api/comics/folders', 'POST', '{}')
    assert.deepEqual([body.length, body[0], type], [1000, 7, 'image/jpeg'])
    assert.deepEqual([loses.length, done], [0, ['/api/albums', '/api/comics/folders']])
    // It is kept until the page says that it came, and no longer: a large picture would stay in memory.
    const [api, answers] = [new globalThis.BroadcastChannel('api'), new globalThis.BroadcastChannel('api check')]
    let heard = 0
    answers.onmessage = () => void heard++
    const again = async () => {
      api.postMessage({ ask: 'check 1', url: '/api/comic/1/0', method: 'GET', body: '' })
      await new Promise((resolve) => setTimeout(resolve, 20))
      return [heard, done.filter((url) => url === '/api/comic/1/0').length]
    }
    assert.deepEqual([await again(), await again()], [[1, 1], [2, 1]])
    api.postMessage({ came: 'check 1' })
    assert.deepEqual(await again(), [3, 2])
    api.postMessage({ came: 'check 1' })
    await new Promise((resolve) => setTimeout(resolve, 20))
  } finally {
    for (const one of all) one.close()
    globalThis.BroadcastChannel = real
  }
})

test('a picture that the library gives is heard only by who asked for it', async () => {
  const calls = '../android/web/calls.js'
  const real = globalThis.BroadcastChannel
  // They stay open for as long as the page does: here the check would never end.
  /** @type {BroadcastChannel[]} */
  const all = []
  globalThis.BroadcastChannel = /** @type {any} */ (class extends real {
    constructor(/** @type {string} */ name) {
      super(name)
      all.push(this)
    }
  })
  const beside = new real('api')
  try {
    const [asks, idle, library] = await Promise.all(['asks', 'idle', 'library'].map((who) => import(`${calls}?${who}`)))
    assert.ok(idle.ask)
    /** @type {string[]} */
    const heard = []
    beside.onmessage = (/** @type {any} */ { data }) => heard.push(Object.keys(data)[0])
    library.serve(async () => ({ body: new Uint8Array(1000).fill(7), type: 'image/jpeg' }))
    const { body, type, status } = await asks.ask('/api/cover/1', 'GET', '')
    assert.deepEqual([body.length, body[0], type, status], [1000, 7, 'image/jpeg', 200])
    await new Promise((resolve) => setTimeout(resolve, 20))
    assert.ok(heard.includes('ask') && !heard.includes('answer'), `it heard ${heard}`)
  } finally {
    for (const one of [beside, ...all]) one.close()
    globalThis.BroadcastChannel = real
  }
})
