// When the pictures kept of the discs are to go because all the music was taken out, and not because it cannot be reached
// for now: src/kept.js, by what the library says of made-up folders. That the page then deletes them is seen in a browser:
// tools/comics/forget-discs.mjs.
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rename, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import { openLibrary } from '../server/library/library.mjs'
import { noMusic } from '../src/kept.js'
import { flacFile } from '../tools/made.mjs'

/** @type {string[]} */
const made = []
after(() => Promise.all(made.map((dir) => rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }))))
async function place() {
  const dir = await mkdtemp(join(tmpdir(), 'shelfworn-gone-'))
  made.push(dir)
  return dir
}
/** A folder with one made-up disc. */
async function music() {
  const dir = await place()
  await mkdir(join(dir, 'Album'))
  await writeFile(join(dir, 'Album', '01.flac'), flacFile({ artist: 'Made Up', album: 'Album', title: 'Song', number: 1 }))
  return dir
}
/** @param {string[]} folders @param {string} [data] */
async function looked(folders, data) {
  const library = await openLibrary({ data: data ?? await place(), before: '' })
  await library.setFolders(folders)
  await library.refresh()
  return library
}
/** @param {Awaited<ReturnType<typeof openLibrary>>} library */
const says = (library) => {
  const { discs, folders } = library.status()
  return { discs, troubles: folders.map((f) => f.trouble), gone: noMusic(library.status()) }
}

test('music that is there is not gone, nor music whose folder cannot be reached for now', async () => {
  const dir = await music()
  const library = await looked([dir])
  assert.deepEqual(says(library), { discs: 1, troubles: [null], gone: false })
  await rename(dir, `${dir}-unplugged`)
  made.push(`${dir}-unplugged`)
  await library.refresh()
  assert.deepEqual(says(library), { discs: 1, troubles: ['away'], gone: false })
  // With nothing remembered of it there is no disc to count, and it is still only away.
  assert.deepEqual(says(await looked([dir])), { discs: 0, troubles: ['away'], gone: false })
})

test('it is gone once its files are deleted, or its folder is taken out of the list', async () => {
  const dir = await music()
  const library = await looked([dir])
  await rm(join(dir, 'Album'), { recursive: true })
  await library.refresh()
  assert.deepEqual(says(library), { discs: 0, troubles: ['empty'], gone: true })
  const other = await looked([await music()])
  await other.setFolders([])
  await other.refresh()
  assert.deepEqual(says(other), { discs: 0, troubles: [], gone: true })
})

test('it is not gone while one of the folders still chosen is away, however empty the others are', async () => {
  const away = join(await place(), 'unplugged')
  assert.deepEqual(says(await looked([await place(), away])), { discs: 0, troubles: ['empty', 'away'], gone: false })
})

test('it is not gone before the folders have been looked through', async () => {
  const [data, dir] = [await place(), await music()]
  await writeFile(join(data, 'settings.json'), JSON.stringify({ folders: [dir], online: false, lookupConsent: 'answered' }))
  assert.deepEqual(says(await openLibrary({ data, before: '' })), { discs: 0, troubles: [null], gone: false })
})

test('it is not gone when the settings that named the folders were damaged', async () => {
  const data = await place()
  await writeFile(join(data, 'settings.json'), JSON.stringify({ folders: 'not a list' }))
  const library = await openLibrary({ data, before: '' })
  await library.refresh()
  assert.deepEqual(says(library), { discs: 0, troubles: [], gone: false })
})
