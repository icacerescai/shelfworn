// The first look at the covers after an update: each file is opened once more for its pictures, and that is all. Neither
// the collection is worked out again nor its index written for each disc: with thousands of them the app would stand still.
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'
import fs from 'node:fs/promises'
import { registerHooks, syncBuiltinESMExports } from 'node:module'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { after, before, mock, test } from 'node:test'
import { readTags } from '../server/library/tags.mjs'
import { dsfFile, flacFile, JPEG } from '../tools/made.mjs'

const [DISCS, SONGS] = [24, 3]
// Large enough to take room of their own on the disk: a tiny file that takes none passes for one that is only in the cloud.
const FRONT = Buffer.concat([JPEG, Buffer.alloc(4096, 'front')])
const DISC = Buffer.concat([JPEG, Buffer.alloc(4096, 'disc')])
const be = (/** @type {number} */ n) => { const b = Buffer.alloc(4); b.writeUInt32BE(n); return b }
/** @param {{ artist: string, album: string, title: string, number: number }} tags @param {[number, Buffer][]} pictures */
function song(tags, pictures) {
  const base = flacFile(tags)
  const blocks = pictures.map(([type, image]) => {
    const body = Buffer.concat([be(type), be(10), Buffer.from('image/jpeg'), be(0), Buffer.alloc(16), be(image.length), image])
    return Buffer.concat([Buffer.from([6]), be(body.length).subarray(1), body])
  })
  return Buffer.concat([base.subarray(0, 42), ...blocks, base.subarray(42)])
}

/** What is counted: the times that the whole collection was worked out, and those that its index was written. */
const count = { builds: 0, saves: 0 }
let full = false
const g = /** @type {any} */ (globalThis)
g.__builds = (/** @type {number} */ files) => { if (files >= DISCS * SONGS) count.builds++ }
const MODEL = new URL('../server/library/model.mjs', import.meta.url).href
const hooks = registerHooks({
  resolve(specifier, context, next) {
    const to = next(specifier, context)
    return to.url === MODEL && context.parentURL?.endsWith('/library/library.mjs') ? { ...to, url: `${MODEL}?counted`, shortCircuit: true } : to
  },
  load(url, context, next) {
    if (url !== `${MODEL}?counted`) return next(url, context)
    return { format: 'module', shortCircuit: true, source: `export * from ${JSON.stringify(MODEL)}\nimport { buildModel as of } from ${JSON.stringify(MODEL)}\nexport const buildModel = (files) => (globalThis.__builds(files.length), of(files))` }
  }
})
const write = fs.writeFile
mock.method(fs, 'writeFile', async (/** @type {any[]} */ ...how) => {
  if (basename(String(how[0])).startsWith('library.json')) {
    if (full) throw Object.assign(new Error('no room'), { code: 'ENOSPC' })
    count.saves++
  }
  return write(.../** @type {Parameters<typeof write>} */ (how))
})
syncBuiltinESMExports()
const { openLibrary } = await import('../server/library/library.mjs')

/** @type {string} */
let root
/** @type {string} */
let index
before(async () => {
  root = await mkdtemp(join(tmpdir(), 'shelfworn-upgrade-'))
  /** @type {any[]} */
  const files = []
  for (let d = 0; d < DISCS; d++) {
    const dir = join(root, 'music', `Artist ${d % 5}`, `Album ${d}`)
    await mkdir(dir, { recursive: true })
    for (let n = 1; n <= SONGS; n++) {
      const path = join(dir, `${n}.flac`)
      // One in three brings its disc's picture first: 0.5.0 took that one for the cover.
      const bytes = song({ artist: `Artist ${d % 5}`, album: `Album ${d}`, title: `Song ${n}`, number: n }, d % 3 ? [[3, FRONT]] : [[6, DISC], ...(d % 2 ? [] : /** @type {[number, Buffer][]} */ ([[3, FRONT]]))])
      await writeFile(path, bytes)
      const { discPicture, ...tags } = await readTags(path)
      const { size, mtimeMs } = await stat(path)
      files.push({ path, root: join(root, 'music'), size, mtime: mtimeMs, kind: 'audio', tags: { ...tags, picture: tags.picture ?? discPicture } })
    }
  }
  index = JSON.stringify({ reader: 3, files })
})
after(async () => {
  mock.restoreAll()
  syncBuiltinESMExports()
  hooks.deregister()
  await rm(root, { recursive: true, force: true })
})

/** An app that 0.5.0 left closed. @param {string} name */
async function left(name) {
  const data = join(root, name)
  await mkdir(data, { recursive: true })
  await writeFile(join(data, 'settings.json'), JSON.stringify({ folders: [join(root, 'music')], online: false, lookupConsent: 'answered' }))
  await write(join(data, 'library.json'), index)
  return data
}
/** Counts the files opened. @param {string} data */
async function opened(data) {
  const reads = { files: 0 }
  const library = await openLibrary({ data, read: (path) => (reads.files++, readTags(path)) })
  Object.assign(count, { builds: 0, saves: 0 })
  return { library, reads }
}
/** What the page asks for as the whole shelf goes by, four at a time. @param {Awaited<ReturnType<typeof openLibrary>>} library */
async function lookAtAll(library) {
  const ids = library.albums.map((a) => a.id)
  const got = new Map()
  for (let i = 0; i < ids.length; i += 4) {
    await Promise.all(ids.slice(i, i + 4).map(async (id) => {
      const cover = await library.cover(id)
      got.set(id, { cover: cover?.bytes ?? null, disc: (await library.discArt(id))?.bytes ?? null })
    }))
  }
  return got
}
/** @param {Awaited<ReturnType<typeof openLibrary>>} library @param {Map<string, { cover: Buffer | null, disc: Buffer | null }>} got */
function allRight(library, got) {
  assert.equal(got.size, DISCS)
  for (const { id, title, hasCover, hasDiscArt } of library.albums) {
    const d = Number(title.slice(6))
    const [front, disc] = [d % 3 !== 0 || d % 2 === 0, d % 3 === 0]
    assert.deepEqual(got.get(id), { cover: front ? FRONT : null, disc: disc ? DISC : null }, title)
    assert.deepEqual([hasCover, hasDiscArt], [front, disc], title)
  }
}

test('seeing every cover after an update neither works out the collection again nor writes its index for each disc', async () => {
  const data = await left('many')
  const { library, reads } = await opened(data)
  const got = await lookAtAll(library)
  assert.deepEqual({ builds: count.builds, manySaves: count.saves > 1 ? count.saves : 0 }, { builds: 0, manySaves: 0 }, `worked out again and written once per disc, of ${DISCS}`)
  allRight(library, got)
  assert.equal(reads.files, DISCS * SONGS - 2 * Math.ceil(DISCS / 6), 'each file once, and none past the picture of a disc')
  await library.settle()
  assert.equal(count.saves, 1)

  // What was done is kept: the next time nothing is opened, and everything is the same.
  const again = await opened(data)
  allRight(again.library, await lookAtAll(again.library))
  assert.equal(again.reads.files, 0)
  await again.library.settle()
  assert.deepEqual(count, { builds: 0, saves: 0 }, 'with nothing new there is nothing to write')
})

test('a disc whose pictures changed comes out as it does from the whole collection', async () => {
  const music = join(root, 'odd')
  const data = join(root, 'odd-data')
  await mkdir(data, { recursive: true })
  /** @type {any[]} */
  const files = []
  /** @param {string} path @param {Buffer} bytes @param {'audio' | 'image'} [kind] */
  const put = async (path, bytes, kind = 'audio') => {
    const at = join(music, path)
    await mkdir(join(at, '..'), { recursive: true })
    await writeFile(at, bytes)
    const { size, mtimeMs } = await stat(at)
    if (kind === 'image') return void files.push({ path: at, root: music, size, mtime: mtimeMs, kind })
    const { discPicture, ...tags } = await readTags(at)
    files.push({ path: at, root: music, size, mtime: mtimeMs, kind, tags: { ...tags, picture: tags.picture ?? discPicture } })
  }
  for (let n = 1; n <= 2; n++) {
    // Two CDs in folders of their own: a picture of the back on the first, which was its cover before too, and the disc's on the second.
    for (const cd of [1, 2]) await put(`Ana/Two/CD${cd}/${n}.flac`, song({ artist: 'Ana', album: 'Two', title: `Song ${cd}${n}`, number: n }, cd === 2 ? [[6, DISC]] : [[4, FRONT]]))
    // The same one in two formats and two folders, and only the lesser copy has its pictures.
    await put(`Ana/Both/${n}.flac`, song({ artist: 'Ana', album: 'Both', title: `Song ${n}`, number: n }, []))
    await put(`Ana/Both (DSD)/${n}.dsf`, dsfFile({ artist: 'Ana', album: 'Both', title: `Song ${n}`, number: n, picture: FRONT }, { seconds: 200 }))
    // Its disc's picture is only in the file; its cover, in a folder of scans.
    await put(`Eva/Scans/${n}.flac`, song({ artist: 'Eva', album: 'Scanned', title: `Song ${n}`, number: n }, [[6, DISC]]))
    // Two albums in one folder.
    for (const of of ['One', 'Other']) await put(`Mixed/${of} ${n}.flac`, song({ artist: 'Leo', album: of, title: `${of} ${n}`, number: n }, of === 'One' ? [[6, DISC]] : [[3, FRONT]]))
  }
  await put('Eva/Scans/Artwork/back.jpg', FRONT, 'image')
  await writeFile(join(data, 'settings.json'), JSON.stringify({ folders: [music], online: false, lookupConsent: 'answered' }))
  await write(join(data, 'library.json'), JSON.stringify({ reader: 3, files }))
  const { library } = await opened(data)
  const { version } = library.status()
  const look = async (/** @type {typeof library} */ from) => {
    const got = []
    const named = (/** @type {{ bytes: Buffer } | null} */ image) => image && (image.bytes.equals(FRONT) ? 'front' : image.bytes.equals(DISC) ? 'disc' : 'another')
    for (const { id, title } of from.albums) got.push([title, named(await from.cover(id)), named(await from.discArt(id, 1)), named(await from.discArt(id, 2))])
    return got
  }
  await look(library)
  const [seen, albums] = [await look(library), library.albums]
  assert.deepEqual(Object.fromEntries(seen.map(([title, ...pictures]) => [title, pictures])), {
    Two: ['front', null, 'disc'], Both: ['front', null, null], Scanned: ['front', 'disc', null], One: [null, 'disc', null], Other: ['front', null, null]
  })
  assert.equal(library.status().version, version, 'the shelf is not another one')
  await library.settle()
  const again = await opened(data)
  assert.deepEqual(again.library.albums, albums)
  assert.deepEqual(await look(again.library), seen)
})

test('what was seen is kept by itself, a little after', async () => {
  const data = await left('alone')
  const { library } = await opened(data)
  await library.cover(library.albums[0].id)
  const marked = async () => JSON.parse(await readFile(join(data, 'library.json'), 'utf8')).files.filter((/** @type {any} */ f) => f.artRead).length
  const end = Date.now() + 15000
  while (!(await marked()) && Date.now() < end) await new Promise((r) => setTimeout(r, 100))
  assert.equal(await marked(), 1)
  assert.equal(count.saves, 1)
})

test('a cover is shown though its index cannot be written, and it is written once there is room', async () => {
  const data = await left('full')
  const { library } = await opened(data)
  const said = mock.method(console, 'error', () => {})
  full = true
  try {
    allRight(library, await lookAtAll(library))
    await library.settle()
    assert.equal(count.saves, 0)
  } finally {
    full = false
    said.mock.restore()
  }
  await library.settle()
  assert.equal(count.saves, 1)
  const again = await opened(data)
  await lookAtAll(again.library)
  assert.equal(again.reads.files, 0)
})
