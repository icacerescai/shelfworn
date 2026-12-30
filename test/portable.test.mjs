import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { followHome, namesOf, portableAt } from '../desktop/portable.mjs'
import { readFileSync } from 'node:fs'
import { openComics } from '../server/library/comics/shelf.mjs'
import { buildModel, namePlaces, pathId, pathKey } from '../server/library/model.mjs'
import { idsOf } from './fixtures/ids.mjs'

/** The names of a portable that was never anywhere else: the drive it is on. @param {string} drive */
const ownDrive = (drive) => namePlaces(namesOf({ home: drive && `${drive}\\` }))

test('a portable is told by where it runs, and keeps everything beside the file that was opened', () => {
  assert.deepEqual(portableAt('E:\\Music\\Shelfworn-data\\app\\0.5.2-0123456789ab\\Shelfworn.exe', { SHELFWORN_LAUNCHER: 'E:\\Music\\My Shelfworn.exe' }),
    { home: 'E:\\Music\\', data: 'E:\\Music\\Shelfworn-data', launcher: 'E:\\Music\\My Shelfworn.exe' })
  assert.deepEqual(portableAt('E:\\Shelfworn-data\\app\\1\\Shelfworn.exe', {}), { home: 'E:\\', data: 'E:\\Shelfworn-data', launcher: null })
  assert.equal(portableAt('\\\\nas\\music\\Shelfworn-data\\app\\1\\Shelfworn.exe', {})?.data, '\\\\nas\\music\\Shelfworn-data')
})

test('an installed one is never taken for a portable, whatever it was opened from', () => {
  const env = { SHELFWORN_LAUNCHER: 'E:\\Shelfworn-Portable.exe', PORTABLE_EXECUTABLE_DIR: 'E:\\' }
  assert.equal(portableAt('C:\\Users\\her\\AppData\\Local\\Programs\\shelfworn\\Shelfworn.exe', env), null)
  assert.equal(portableAt('C:\\work\\dist\\win-unpacked\\Shelfworn.exe', env), null)
})

test('a portable opened from another one does not take that one for its own', () => {
  assert.equal(portableAt('F:\\Shelfworn-data\\app\\1\\Shelfworn.exe', { SHELFWORN_LAUNCHER: 'E:\\Shelfworn-Portable.exe' })?.launcher, null)
})

test('on a drive that gets another letter, what is kept follows it, and what is on other drives stays', async (t) => {
  const data = await mkdtemp(join(tmpdir(), 'shelfworn-portable-'))
  t.after(() => rm(data, { recursive: true, force: true }))
  await mkdir(data, { recursive: true })
  const put = (/** @type {string} */ name, /** @type {any} */ value) => writeFile(join(data, name), JSON.stringify(value))
  const get = async (/** @type {string} */ name) => JSON.parse(await readFile(join(data, name), 'utf8'))
  await put('settings.json', { folders: ['E:\\Music', 'C:\\Users\\her\\Music'], online: true })
  await put('library.json', { reader: 3, files: [{ path: 'E:\\Music\\a.flac', root: 'E:\\Music', tags: { title: 'E:\\ is a letter' } }] })
  await put('comics.json', { folders: ['e:\\Comics'], kinds: { abc: 'book' } })
  await put('comics-index.json', { files: { 'E:\\Comics\\1.cbz': { size: 1 } } })
  await put('comics-only.json', { only: { 'E:\\Comics': 'book', 'E:\\Comics\\Bolt': 'comic' } })
  let writes = 0
  const write = (/** @type {string} */ path, /** @type {string} */ text) => (path.endsWith('drive.json') || writes++, writeFile(path, text))

  await followHome(data, 'E:\\', write)
  assert.equal(writes, 0, 'the first time there is nothing to follow')
  assert.deepEqual((await get('settings.json')).folders, ['E:\\Music', 'C:\\Users\\her\\Music'])
  await followHome(data, 'F:\\', write)
  assert.deepEqual(await get('settings.json'), { folders: ['F:\\Music', 'C:\\Users\\her\\Music'], online: true })
  assert.deepEqual((await get('library.json')).files, [{ path: 'F:\\Music\\a.flac', root: 'F:\\Music', tags: { title: 'E:\\ is a letter' } }])
  assert.deepEqual(await get('comics.json'), { folders: ['F:\\Comics'], kinds: { abc: 'book' } })
  assert.deepEqual(await get('comics-index.json'), { files: { 'F:\\Comics\\1.cbz': { size: 1 } } })
  assert.deepEqual(await get('comics-only.json'), { only: { 'F:\\Comics': 'book', 'F:\\Comics\\Bolt': 'comic' } })
  writes = 0
  await followHome(data, 'F:\\', write)
  assert.equal(writes, 0, 'and only once')
})

test('what could not be read when the letter changed follows it the next time, whatever the letter is by then', async (t) => {
  const data = await mkdtemp(join(tmpdir(), 'shelfworn-portable-'))
  t.after(() => rm(data, { recursive: true, force: true }))
  const put = (/** @type {string} */ name, /** @type {any} */ value) => writeFile(join(data, name), JSON.stringify(value))
  const get = async (/** @type {string} */ name) => JSON.parse(await readFile(join(data, name), 'utf8'))
  const write = (/** @type {string} */ path, /** @type {string} */ text) => writeFile(path, text)
  /** Says that one is held, however many times it is asked. @param {string} name */
  const held = (name) => async (/** @type {string} */ path) => {
    if (path === join(data, name)) throw Object.assign(new Error('held'), { code: 'EBUSY' })
    return readFile(path, 'utf8')
  }
  await put('settings.json', { folders: ['E:\\Music'] })
  await put('comics.json', { folders: ['E:\\Comics'] })
  await followHome(data, 'E:\\', write)

  await followHome(data, 'F:\\', write, held('comics.json'))
  assert.deepEqual([(await get('settings.json')).folders, (await get('comics.json')).folders], [['F:\\Music'], ['E:\\Comics']])
  await followHome(data, 'G:\\', write)
  assert.deepEqual([(await get('settings.json')).folders, (await get('comics.json')).folders], [['G:\\Music'], ['G:\\Comics']])

  // The one that says which letter it had is no different: until it is read, nothing is taken for done.
  await followHome(data, 'H:\\', write, held('drive.json'))
  assert.deepEqual((await get('settings.json')).folders, ['G:\\Music'])
  await followHome(data, 'H:\\', write)
  assert.deepEqual([(await get('settings.json')).folders, (await get('comics.json')).folders], [['H:\\Music'], ['H:\\Comics']])
})

test('what a person said a volume is, a book or a comic, is still so with another letter', { skip: process.platform !== 'win32' }, async (t) => {
  const data = await mkdtemp(join(tmpdir(), 'shelfworn-portable-'))
  t.after(async () => { ownDrive(''); await rm(data, { recursive: true, force: true }) })
  const write = (/** @type {string} */ path, /** @type {string} */ text) => writeFile(path, text)
  /** The shelf of a portable that is opened on a drive, as main.mjs opens it. @param {string} drive @param {boolean} [own] */
  const opened = async (drive, own = true) => {
    const names = await followHome(data, `${drive}\\`, write)
    namePlaces(own ? names : [])
    const path = `${drive}\\Comics\\Tomo 01.cbz`
    const comics = await openComics({ data, scan: async (/** @type {string} */ root) => ({ files: [{ path, root, size: 5, mtime: 7, kind: 'audio' }], closed: [], away: false, skipped: [] }) })
    await comics.refresh()
    await comics.settled()
    return comics
  }
  await writeFile(join(data, 'comics.json'), JSON.stringify({ folders: ['E:\\Comics'] }))
  await writeFile(join(data, 'comics-index.json'), JSON.stringify({ reader: READER, files: { 'E:\\Comics\\Tomo 01.cbz': { size: 5, mtime: 7, series: 'Tomo', number: 1, title: '', pages: 3, rtl: null, kind: 'comic' } } }))
  const before = await opened('E:')
  assert.equal(before.volumes[0].kind, 'comic')
  await before.setKind(before.volumes[0].id, 'book')
  await before.close()
  const after = await opened('F:')
  assert.deepEqual(after.volumes.map((/** @type {any} */ v) => [v.id, v.kind]), [[before.volumes[0].id, 'book']])
  await after.close()
  const lost = await opened('G:', false)
  assert.equal(lost.volumes[0].kind, 'comic', 'made of the letter too, the id would be another: this check sees it')
  await lost.close()
})

test('what is on the drive of a portable keeps its id with another letter, and on a PC nothing changes', (t) => {
  t.after(() => ownDrive(''))
  assert.equal(pathId('E:\\Music\\A'), pathKey('E:\\Music\\A'))
  ownDrive('e:')
  const id = pathId('E:\\Music\\A')
  const other = pathId('C:\\Music\\A')
  ownDrive('f:')
  assert.equal(pathId('F:\\Music\\A'), id)
  assert.equal(pathId('C:\\Music\\A'), other)
  assert.notEqual(id, other)
})

/**
 * A portable and its PC, by paths alone: which files there are, and what the portable keeps. `mark`: what drive.json says at first.
 * @param {import('node:test').TestContext} t @param {{ music: string[], comics?: string[], files: string[], mark?: unknown }} it
 */
async function madeUp(t, { music, comics = [], files, mark }) {
  const data = await mkdtemp(join(tmpdir(), 'shelfworn-portable-'))
  t.after(async () => { namePlaces([]); await rm(data, { recursive: true, force: true }) })
  const disk = new Set(files)
  const put = (/** @type {string} */ name, /** @type {unknown} */ value) => writeFile(join(data, name), JSON.stringify(value))
  const get = async (/** @type {string} */ name) => JSON.parse(await readFile(join(data, name), 'utf8'))
  const inAny = (/** @type {string[]} */ roots) => files.flatMap((path) => roots.filter((root) => path.startsWith(root)).map((root) => ({ path, root })))
  await put('settings.json', { folders: music })
  await put('library.json', { files: inAny(music) })
  await put('comics.json', { folders: comics })
  await put('comics-index.json', { files: Object.fromEntries(inAny(comics).map(({ path }) => [path, { size: 1 }])) })
  if (mark) await put('drive.json', mark)
  /** @type {(path: string) => boolean} */
  let held = () => false
  const no = (/** @type {string} */ path) => { if (held(path)) throw Object.assign(new Error('held'), { code: 'EBUSY' }) }
  return {
    disk, get, hold(/** @type {(name: string) => boolean} */ which) { held = (path) => which(path.slice(data.length + 1)) },
    /** What it has, once opened from there. @param {string} home */
    async open(home) {
      namePlaces(await followHome(data, home, async (path, text) => { no(path); await writeFile(path, text) }, async (path) => { no(path); return readFile(path, 'utf8') },
        async (path) => [...disk].some((file) => pathKey(file) === pathKey(path) || pathKey(file).startsWith(pathKey(`${path}\\`)))))
      const { folders } = await get('settings.json'), { files: songs } = await get('library.json')
      return { folders, songs: songs.map((/** @type {any} */ f) => f.path), roots: [...new Set(songs.map((/** @type {any} */ f) => f.root))], comics: (await get('comics.json')).folders, volumes: Object.keys((await get('comics-index.json')).files) }
    },
    /** All that is in a folder is in another one, and in the first one too if it is a copy. @param {string} from @param {string} to @param {boolean} [copy] */
    carry(from, to, copy = false) {
      for (const file of [...disk]) if (file.startsWith(from)) { disk.add(to + file.slice(from.length)); if (!copy) disk.delete(file) }
    }
  }
}
const OUT = 'C:\\Users\\her\\Music'

for (const [how, to, copy] of /** @type {[string, string, boolean][]} */ ([['renamed', 'E:\\Mi música & más\\', false], ['moved deeper', 'E:\\Shelf\\One\\Two\\', false], ['moved up', 'E:\\', false], ['copied beside itself', 'E:\\Copy\\', true], ['copied to another drive', 'C:\\Apps\\Shelf\\', true], ['copied to a network', '\\\\nas\\us\\Shelf\\', true]])) {
  test(`a portable that is ${how} takes the folders inside it, leaves the ones outside, and all keep their ids`, async (t) => {
    const it = await madeUp(t, { music: ['E:\\Shelf\\Music', 'E:\\Others', OUT], comics: ['E:\\Shelf\\Comics'], files: ['E:\\Shelf\\Music\\A\\1.flac', 'E:\\Others\\B\\1.flac', `${OUT}\\C\\1.flac`, 'E:\\Shelf\\Comics\\1.cbz'], mark: { drive: 'e:' } })
    const first = await it.open('E:\\Shelf\\')
    const ids = first.songs.concat(first.volumes).map(pathId)
    it.carry('E:\\Shelf\\', to, copy)
    const now = await it.open(to)
    assert.deepEqual(now, { folders: [`${to}Music`, 'E:\\Others', OUT], roots: [`${to}Music`, 'E:\\Others', OUT], songs: [`${to}Music\\A\\1.flac`, 'E:\\Others\\B\\1.flac', `${OUT}\\C\\1.flac`], comics: [`${to}Comics`], volumes: [`${to}Comics\\1.cbz`] })
    assert.deepEqual(now.songs.concat(now.volumes).map(pathId), ids)
    assert.equal(ids[0], 'own:\\shelf\\music\\a\\1.flac', 'as the first portable called it')
    assert.deepEqual(await it.open(to), now, 'and only once')
    assert.deepEqual(now.songs.concat(now.volumes).map(pathId), ids, 'the next time too')
    // What is put later where it was is another thing, and what is chosen again in it is the same one.
    assert.ok(!ids.includes(pathId('E:\\Shelf\\Music\\A\\1.flac')))
    assert.equal(pathId(`${to}More\\1.flac`), 'own:\\shelf\\more\\1.flac')
    for (const inside of ['Music', 'Comics']) it.carry(`${to}${inside}`, `E:\\Shelf\\${inside}`)
    if (!copy) assert.deepEqual([await it.open('E:\\Shelf\\'), first.songs.concat(first.volumes).map(pathId)], [first, ids], 'and back')
  })
}

test('when only the program is moved, the music that stayed where it was is still the music', async (t) => {
  for (const [root, to] of [['E:\\Music', 'E:\\Shelfworn\\'], ['E:\\', 'E:\\Shelfworn\\'], ['E:\\Music', 'C:\\Apps\\']]) {
    const it = await madeUp(t, { music: [root], files: ['E:\\Music\\A\\1.flac'], mark: { drive: 'e:' } })
    const first = await it.open('E:\\')
    const id = pathId(first.songs[0])
    assert.deepEqual(await it.open(to), first)
    assert.equal(pathId(first.songs[0]), id)
    assert.notEqual(pathId(`${to}Music\\A\\1.flac`), id)
  }
})

test('inside a folder that was chosen, a portable that is renamed keeps its ids, with another letter later too, and a copy has others', async (t) => {
  const it = await madeUp(t, { music: ['E:\\'], files: ['E:\\Shelf\\A\\1.flac', 'E:\\B\\1.flac'], mark: { drive: 'e:' } })
  const ids = (await it.open('E:\\Shelf\\')).songs.map(pathId)
  it.carry('E:\\Shelf\\', 'E:\\New\\')
  assert.deepEqual((await it.open('E:\\New\\')).songs, ['E:\\New\\A\\1.flac', 'E:\\B\\1.flac'])
  assert.deepEqual(['E:\\New\\A\\1.flac', 'E:\\B\\1.flac'].map(pathId), ids)
  assert.ok(!ids.includes(pathId('E:\\Shelf\\A\\1.flac')))
  it.carry('E:\\', 'F:\\')
  const other = await it.open('F:\\New\\')
  assert.deepEqual([other.folders, other.songs, other.songs.map(pathId)], [['F:\\'], ['F:\\New\\A\\1.flac', 'F:\\B\\1.flac'], ids])
  it.carry('F:\\New\\', 'F:\\Copy\\', true)
  assert.deepEqual((await it.open('F:\\Copy\\')).songs, other.songs)
  assert.deepEqual(other.songs.map(pathId), ids)
  assert.ok(!ids.includes(pathId('F:\\Copy\\A\\1.flac')))
})

test('a portable whose music is not there now is not lost: it follows, and waits for it', async (t) => {
  const it = await madeUp(t, { music: ['E:\\Shelf\\Music'], files: ['E:\\Shelf\\Music\\A\\1.flac'], mark: { drive: 'e:' } })
  await it.open('E:\\Shelf\\')
  it.disk.clear()
  assert.deepEqual((await it.open('E:\\Shelf\\Deep\\')).folders, ['E:\\Shelf\\Deep\\Music'])
  assert.equal(pathId('E:\\Shelf\\Deep\\Music\\A\\1.flac'), 'own:\\shelf\\music\\a\\1.flac')
})

test('cut short or held at any moment, what follows is whole the next time, with its ids, and what stays never loses them', async (t) => {
  const NAMES = ['drive.json', 'settings.json', 'library.json', 'comics.json', 'comics-index.json']
  for (const name of NAMES) for (const to of ['E:\\Shelf\\Deep\\', 'C:\\Apps\\Shelf\\']) {
    const it = await madeUp(t, { music: ['E:\\Shelf\\Music', OUT], comics: ['E:\\Shelf\\Comics', 'E:\\Others'], files: ['E:\\Shelf\\Music\\A\\1.flac', `${OUT}\\C\\1.flac`, 'E:\\Shelf\\Comics\\1.cbz', 'E:\\Others\\2.cbz'], mark: { drive: 'e:' } })
    const first = await it.open('E:\\Shelf\\')
    const ids = first.songs.concat(first.volumes).map(pathId)
    it.carry('E:\\Shelf\\', to)
    let asked = 0
    // It can be read, and not written: a full drive.
    it.hold((/** @type {string} */ path) => path === name && ++asked > 1)
    await it.open(to).catch(() => {})
    assert.deepEqual([pathId(first.songs[1]), pathId('E:\\Others\\2.cbz')], [ids[1], ids[3]], `${name}: outside`)
    it.hold(() => false)
    const now = await it.open(to)
    assert.deepEqual(now.songs.concat(now.volumes), [`${to}Music\\A\\1.flac`, `${OUT}\\C\\1.flac`, `${to}Comics\\1.cbz`, 'E:\\Others\\2.cbz'], `${name} ${to}`)
    assert.deepEqual([now.folders, now.comics], [[`${to}Music`, OUT], [`${to}Comics`, 'E:\\Others']])
    assert.deepEqual(now.songs.concat(now.volumes).map(pathId), ids, `${name} ${to}`)
  }
})

// Taken from the code of the published 0.5.1, commit 0577eb6. Covers, wear and reading positions are kept by these.
const IDS_051 = {
  'discs': [
    'lG4ktPUzwWwbS tywOI-_p1ErVp tNyG2SVgoSJuj',
    'lJ2Rm7DKLVzWJ tnfWHhSvNc6pq',
    'ld_X3Q41G22u- toa7n1ZGcf1tE',
    'lduoM8HxvV0Oz twAHEl387BzI_',
    'let2lB0Sxyqe- tOO9-YfYC4ia_ tMU-79_qkAYQm',
    'lh8lyulhUptyF tDv35LtQe47b3',
    'ljP630mtKj50E t7DHZc8ZqDMEr',
    'lm63crU4_bQcV teDkgT8EkA15J tIhEamZEPa6WQ',
    'lnF-bYz6jl-gU tYtFJFMCCAam-',
    'lo2PRmPet6MKs tFLmaFFcLujFY',
    'loISu3fhuCQle tG6J61Df6Ssqj',
    'ltollTcikZFiE tYLTs_z_725Dw tIwEhp1cmkzlc',
    'luQKGqYnhDK0j tC1gu27VggTY8 tlaYTWNtGukyZ',
    'luVj-GuJYjw9P tBk3vck5lwQUN',
    'lz7_4nHjZ9ZZW t25SLaAXXiv7G'
  ],
  'volumes': {
    'C:\\Comics': '3a5712375288aebf',
    'D:\\': 'b2be69ce924bf3f2',
    '\\\\nas\\comics': 'cab80e37139f0074',
    '/storage/emulated/0/Comics': 'a7c090b00f282128'
  }
}
const READER = Number(/^const READER = (\d+)/m.exec(readFileSync(new URL('../server/library/comics/shelf.mjs', import.meta.url), 'utf8'))?.[1])

test('with nothing installed as a portable, every disc, track and volume has the id it had in 0.5.1', async (t) => {
  t.after(() => ownDrive(''))
  const same = async (/** @type {string} */ why) => {
    const { discs, volumes } = await idsOf({ buildModel, openComics, reader: READER })
    assert.deepEqual(discs, IDS_051.discs, why)
    assert.ok(Object.keys(volumes).length > 0)
    for (const [root, id] of Object.entries(volumes)) assert.equal(id, /** @type {Record<string, string>} */ (IDS_051.volumes)[root], `${root}: ${why}`)
  }
  await same('no drive was ever said')
  ownDrive('')
  await same('there is none')
  ownDrive('z:')
  await same('a portable on a drive that has none of it')
  ownDrive('d:')
  const { discs } = await idsOf({ buildModel, openComics, reader: READER })
  assert.equal(discs.filter((id) => !IDS_051.discs.includes(id)).length, 3, 'only what is on the drive of the portable has others: this check sees a change when there is one')
})
