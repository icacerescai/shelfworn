import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { followDrive, moved, portableAt } from '../desktop/portable.mjs'
import { ownDrive, pathId, pathKey } from '../server/library/model.mjs'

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
