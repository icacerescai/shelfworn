import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { ownFolder, startingPlaces, xdg } from '../server/linux.mjs'
import { cleanFolders, dataFolder } from '../server/library/library.mjs'
import { buildModel, foldersOf, isIn, pathKey } from '../server/library/model.mjs'
import { likelyFolders, scanFolder } from '../server/library/scan.mjs'
import { reportAddress } from '../src/report.js'
import { placeKey, wholePlace } from '../src/places.js'
import { WORDS } from '../src/words.js'

const skip = process.platform !== 'linux' && 'only a Linux has these files'

/** The rules are chosen by the system, so they can be looked at from any. @template T @param {string} platform @param {() => T} then */
function on(platform, then) {
  const own = /** @type {PropertyDescriptor} */ (Object.getOwnPropertyDescriptor(process, 'platform'))
  Object.defineProperty(process, 'platform', { ...own, value: platform })
  try { return then() } finally { Object.defineProperty(process, 'platform', own) }
}
/** @param {string} path @param {string} root @param {object} [more] */
const file = (path, root, more) => /** @type {import('../server/library/model.mjs').FileRecord} */ ({ path, root, size: 9, mtime: 1, kind: 'audio', tags: { title: 'One', number: 1 }, ...more })

test('the ids that people have on Windows and Android are the ones of always', () => {
  // As 0.5.2 makes them. With others, everybody would lose their covers, the wear of their discs and where they were reading.
  for (const [platform, path, root, disc, track] of [
    ['win32', 'D:\\Music\\Ana\\Album\\01 One.flac', 'D:\\Music', 'lbyCPQ44ByunN', 't3dcZ47_mrxOA'],
    ['win32', 'd:/music/ana/ALBUM/01 one.flac', 'D:\\Music', 'lbyCPQ44ByunN', 't3dcZ47_mrxOA'],
    ['android', '/Internal storage/Music/Ana/Album/01 One.flac', '/Internal storage/Music', 'lYBPSoyQl2JVJ', 'tNUVKv3tWWh2c'],
    ['linux', 'D:\\Music\\Ana\\Album\\01 One.flac', 'D:\\Music', 'lbyCPQ44ByunN', 't3dcZ47_mrxOA']
  ]) {
    const [one] = on(platform, () => buildModel([file(path, root)]))
    assert.deepEqual([one.id, one.tracks[0].id], [disc, track], `${platform} ${path}`)
  }
})

test('on Linux two names are two folders, and a bar the other way is part of one', () => {
  on('linux', () => {
    assert.equal(pathKey('/home/a/Música/Álbum/'), '/home/a/Música/Álbum/')
    assert.notEqual(pathKey('/m/Album'), pathKey('/m/album'))
    assert.ok(isIn('/m/Album/1', '/m/Album') && isIn('/m', '/') && !isIn('/m/Albums', '/m/Album') && !isIn('/m/Album\\1', '/m/Album'))
    const discs = buildModel([file('/m/Ana/Album/1 Uno.flac', '/m', { tags: {} }), file('/m/Ana/album/1 Dos.flac', '/m', { tags: {} }), file('/m/AC\\DC/Ruido/1 Tres.flac', '/m', { tags: {} })])
    assert.deepEqual(discs.map((d) => `${d.artist}/${d.title}`).sort(), ['AC\\DC/Ruido', 'Ana/Album', 'Ana/album'])
    assert.equal(new Set(discs.map((d) => d.id)).size, 3)
  })
})

test('on Linux what goes with a disc is found, with whatever capitals it was written', () => {
  on('linux', () => {
    const [disc] = buildModel([file('/m/Ana/Album/CD1/1 Uno.flac', '/m'), file('/m/Ana/Album/CD2/1 Dos.flac', '/m', { tags: { title: 'Two', number: 1 } }), file('/m/Ana/Album/scans/front.jpg', '/m', { kind: 'image' })])
    assert.equal(disc.tracks.length, 2)
    assert.equal(disc.cover?.file.path, '/m/Ana/Album/scans/front.jpg')
    assert.ok(foldersOf(disc).includes('/m/Ana/Album/scans'))
    const track = (/** @type {number} */ number, /** @type {number} */ start) => ({ number, title: `T${number}`, performer: '', start })
    const sheet = { title: 'Whole', performer: 'Ana', year: null, files: [{ name: 'C:\\Rip\\CDIMAGE.WAV', tracks: [track(1, 0), track(2, 60)] }] }
    const [whole] = buildModel([file('/m/Whole/CDImage.flac', '/m', { tags: { durationMs: 120000 } }), file('/m/Whole/whole.cue', '/m', { kind: 'cue', tags: undefined, sheet })])
    assert.deepEqual(whole.tracks.map((t) => t.title), ['T1', 'T2'])
  })
})

test('a place is written as each system writes it', () => {
  assert.equal(wholePlace(' "D:\\Music" ', false), 'D:\\Music')
  assert.equal(wholePlace('d:', false), 'd:\\')
  assert.equal(wholePlace('\\\\nas\\music', false), '\\\\nas\\music')
  for (const said of ['music', '/home/a', '']) assert.equal(wholePlace(said, false), null, said)
  assert.equal(wholePlace('/home/a/Música', true), '/home/a/Música')
  for (const said of ['Music', 'D:\\Music', '~/Music']) assert.equal(wholePlace(said, true), null, said)
  assert.equal(placeKey('D:\\Música', false), placeKey('d:\\música', false))
  assert.notEqual(placeKey('/a/Album', true), placeKey('/a/album', true))
})

test('a report says which Linux it is', () => {
  const now = { linux: 'Debian GNU Linux 13 (trixie) 6.12.57 wayland', card: '', light: false, discs: 1, track: null }
  assert.match(new URL(reportAddress(now, WORDS.en)).searchParams.get('body') ?? '', /\n- Linux: Debian GNU Linux 13 \(trixie\) 6\.12\.57 wayland\n/)
})

test('what it keeps goes where the rules of XDG say', { skip }, () => {
  assert.equal(dataFolder({ HOME: '/home/a' }), '/home/a/.local/share/shelfworn')
  assert.equal(dataFolder({ HOME: '/home/a', XDG_DATA_HOME: '/data' }), '/data/shelfworn')
  assert.equal(xdg('cache', { HOME: '/home/a', XDG_CACHE_HOME: 'not/whole' }), '/home/a/.cache')
  assert.equal(dataFolder({ HOME: '/home/a', SHELFWORN_DATA: '/mine' }), '/mine')
})

test('the folders chosen are kept as they are named', { skip }, () => {
  assert.deepEqual(cleanFolders(['/m/Album/', '/m/album', '/m/album/in', '/m/end\\', 'music']), ['/m/Album', '/m/album', '/m/end\\'])
  assert.deepEqual(cleanFolders(['/', '/m']), ['/'])
})

test('the music is where the home says, in any language', { skip }, async () => {
  const home = await mkdtemp(join(tmpdir(), 'shelfworn-home-'))
  const env = { HOME: home }
  try {
    assert.equal(await ownFolder('MUSIC', env), join(home, 'Music'))
    for (const name of ['.config', 'Música', 'Documentos', 'Mis discos', 'Fotos']) await mkdir(join(home, name))
    await writeFile(join(home, '.config/user-dirs.dirs'), '# made up\nXDG_MUSIC_DIR="$HOME/Música"\nXDG_DOCUMENTS_DIR="$HOME/Documentos"\n')
    assert.equal(await ownFolder('MUSIC', env), join(home, 'Música'))
    assert.deepEqual((await startingPlaces(env)).slice(0, 3), [home, join(home, 'Música'), join(home, 'Documentos')])
    const { HOME, XDG_CONFIG_HOME } = process.env
    process.env.HOME = home
    delete process.env.XDG_CONFIG_HOME
    try { assert.deepEqual((await likelyFolders()).slice(0, 2), [join(home, 'Música'), join(home, 'Mis discos')]) } finally { Object.assign(process.env, { HOME }, XDG_CONFIG_HOME && { XDG_CONFIG_HOME }) }
    await writeFile(join(home, '.config/user-dirs.dirs'), 'XDG_MUSIC_DIR="$HOME/"\n')
    assert.equal(await ownFolder('MUSIC', env), null, 'the whole home is not the music')
  } finally { await rm(home, { recursive: true, force: true }) }
})

test('a disk of Linux is not said to be half closed', { skip }, async () => {
  const disk = await mkdtemp(join(tmpdir(), 'shelfworn-disk-'))
  try {
    await mkdir(join(disk, 'lost+found'), { mode: 0 })
    await mkdir(join(disk, 'AC\\DC'))
    await writeFile(join(disk, 'AC\\DC/1.flac'), 'x')
    const { files, closed } = await scanFolder(disk)
    assert.deepEqual([files.map((f) => f.path), closed], [[join(disk, 'AC\\DC/1.flac')], []])
  } finally { await rm(disk, { recursive: true, force: true }) }
})
