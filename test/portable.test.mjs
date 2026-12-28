import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { followDrive, moved, portableAt } from '../desktop/portable.mjs'
import { readFileSync } from 'node:fs'
import { openComics } from '../server/library/comics/shelf.mjs'
import { buildModel, ownDrive, pathId, pathKey } from '../server/library/model.mjs'
import { idsOf } from './fixtures/ids.mjs'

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
  const write = (/** @type {string} */ path, /** @type {string} */ text) => writeFile(path, text)

  assert.equal(await followDrive(data, 'E:\\', write), false, 'the first time there is nothing to follow')
  assert.deepEqual((await get('settings.json')).folders, ['E:\\Music', 'C:\\Users\\her\\Music'])
  assert.equal(await followDrive(data, 'F:\\', write), true)
  assert.deepEqual(await get('settings.json'), { folders: ['F:\\Music', 'C:\\Users\\her\\Music'], online: true })
  assert.deepEqual((await get('library.json')).files, [{ path: 'F:\\Music\\a.flac', root: 'F:\\Music', tags: { title: 'E:\\ is a letter' } }])
  assert.deepEqual(await get('comics.json'), { folders: ['F:\\Comics'], kinds: { abc: 'book' } })
  assert.deepEqual(await get('comics-index.json'), { files: { 'F:\\Comics\\1.cbz': { size: 1 } } })
  assert.equal(await followDrive(data, 'F:\\', write), false, 'and only once')
  assert.deepEqual(moved(null, 'e:', 'f:'), null)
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
