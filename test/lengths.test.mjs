// How long each song lasts when its first bytes do not say it, on a PC and on a telephone: counted after the shelf is
// there, kept, and right also for a collection that was read before with an estimate. All the files are made up here.
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, open, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, before, test } from 'node:test'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { bundleLibrary } from '../android/web/build.mjs'
import { lengthOf } from '../server/library/length.mjs'
import { openLibrary } from '../server/library/library.mjs'

const u32 = (/** @type {number[]} */ ...all) => Buffer.concat(all.map((n) => { const b = Buffer.alloc(4); b.writeUInt32BE(n); return b }))
const box = (/** @type {string} */ type, /** @type {Buffer[]} */ ...what) => { const body = Buffer.concat(what); return Buffer.concat([u32(body.length + 8), Buffer.from(type), body]) }

/** Quiet first and loud after, as a song that comes in slowly: 400 small frames and 1100 large ones. @type {<T>(quiet: T, loud: T) => T[]} */
const song = (quiet, loud) => [...Array(400).fill(quiet), ...Array(1100).fill(loud)]
const mp3Frame = (/** @type {number} */ index, /** @type {number} */ size) => Buffer.concat([Buffer.from([0xff, 0xfb, index << 4, 0xc4]), Buffer.alloc(size - 4)])
const mp3 = () => Buffer.concat(song(mp3Frame(1, 104), mp3Frame(14, 1044)))
const aacFrame = (/** @type {number} */ size) => Buffer.concat([Buffer.from([0xff, 0xf1, 0x50, 0x80 | (size >> 11), (size >> 3) & 255, ((size & 7) << 5) | 0x1f, 0xfc]), Buffer.alloc(size - 7)])
const aac = () => Buffer.concat(song(aacFrame(20), aacFrame(700)))
/** Three fragments of 500 samples: the first says how long each sample is, the second how long all of its own are, and the last leaves it to the start. */
function fragments() {
  const said = (/** @type {Buffer} */ tfhd, /** @type {Buffer} */ trun) => Buffer.concat([box('moof', box('mfhd', u32(0, 1)), box('traf', tfhd, trun)), box('mdat', Buffer.alloc(3000))])
  const moov = box('moov',
    box('mvhd', u32(0, 0, 0, 1000, 0), Buffer.alloc(80)),
    box('trak', box('tkhd', u32(0, 0, 0, 1, 0), Buffer.alloc(64)), box('mdia', box('mdhd', u32(0, 0, 0, 44100, 0, 0)), box('hdlr', u32(0, 0), Buffer.from('soun'), Buffer.alloc(13)),
      box('minf', box('stbl', box('stsd', u32(0, 1), box('mp4a', Buffer.alloc(16), Buffer.from([0, 2, 0, 16]), u32(0, 44100 * 65536))), box('stsz', u32(0, 0, 0)))))),
    box('mvex', box('trex', u32(0, 1, 1, 1024, 0, 0))))
  return Buffer.concat([box('ftyp', Buffer.from('iso5'), u32(0)), moov,
    said(box('tfhd', u32(0x20000, 1)), box('trun', u32(0x100, 500), u32(...Array(500).fill(1024)))),
    said(box('tfhd', u32(0x20008, 1, 1024)), box('trun', u32(0, 500))),
    said(box('tfhd', u32(0x20000, 1)), box('trun', u32(0, 500)))])
}
/** The tone made for the tests, as one that was written while it was heard: without its total. */
async function live() {
  const b = await readFile(new URL('./tone.flac', import.meta.url))
  const seconds = ((b[21] & 15) * 2 ** 32 + b.readUInt32BE(22)) / ((b[18] << 12) | (b[19] << 4) | (b[20] >> 4))
  b[21] &= 0xf0
  b.writeUInt32BE(0, 22)
  return { bytes: b, seconds }
}

/** @type {string} */
let root
/** @type {typeof import('./fixtures/android-library.js')} */
let phone
/** By its file's name, how long it really lasts. @type {Record<string, number>} */
const LASTS = { '1 variable.mp3': (1500 * 1152) / 44100, '2 bare.aac': (1500 * 1024) / 44100, '3 fragments.m4a': (1500 * 1024) / 44100 }
before(async () => {
  root = await mkdtemp(join(tmpdir(), 'shelfworn-lengths-'))
  const dir = join(root, 'Music/Somebody/Songs')
  await mkdir(dir, { recursive: true })
  const { bytes, seconds } = await live()
  LASTS['4 live.flac'] = seconds
  for (const [name, what] of Object.entries({ '1 variable.mp3': mp3(), '2 bare.aac': aac(), '3 fragments.m4a': fragments(), '4 live.flac': bytes })) await writeFile(join(dir, name), what)
  await writeFile(join(dir, '5 damaged.flac'), Buffer.concat([bytes.subarray(0, 42), Buffer.alloc(9000, 7)]))
  await bundleLibrary(fileURLToPath(new URL('./fixtures/android-library.js', import.meta.url)), join(root, 'phone.mjs'))
  phone = await import(pathToFileURL(join(root, 'phone.mjs')).href)
})
after(() => rm(root, { recursive: true, force: true }))

/** What Android gives of a folder of this PC. */
function music() {
  const at = (/** @type {string} */ path) => join(root, path)
  const says = async (/** @type {string} */ path) => stat(at(path)).then((s) => ({ dir: s.isDirectory(), size: s.isDirectory() ? 0 : s.size, mtime: Math.round(s.mtimeMs) }))
  return {
    stat: says,
    list: async (/** @type {string} */ path) => Promise.all((await readdir(at(path))).map(async (name) => ({ name, ...await says(`${path}/${name}`) }))),
    async read(/** @type {string} */ path, /** @type {number} */ from, /** @type {number} */ length) {
      const file = await open(at(path))
      try {
        const bytes = new Uint8Array(length)
        return { bytes: bytes.subarray(0, (await file.read(bytes, 0, length, from)).bytesRead), size: (await file.stat()).size }
      } finally {
        await file.close()
      }
    }
  }
}
function memory() {
  /** @type {Map<string, any>} */
  const kept = new Map()
  return {
    kept,
    get: async (/** @type {string} */ at) => kept.get(at),
    put: async (/** @type {string} */ at, /** @type {any} */ what) => void kept.set(at, what),
    move: async (/** @type {string} */ from, /** @type {string} */ to) => void (kept.set(to, kept.get(from)), kept.delete(from)),
    remove: async (/** @type {string} */ at) => void kept.delete(at)
  }
}

/** @param {Awaited<ReturnType<typeof openLibrary>>} library */
const lengths = (library) => Object.fromEntries(library.tracks(library.albums[0].id).map((t) => [t.number, t.seconds]))
const ready = async (/** @type {Awaited<ReturnType<typeof openLibrary>>} */ library) => {
  while (library.status().phase !== 'ready') await new Promise((resolve) => setTimeout(resolve, 5))
}
/** @param {Awaited<ReturnType<typeof openLibrary>>} library */
async function counted(library) {
  await ready(library)
  for (let i = 0; i < 1000 && Object.values(lengths(library)).filter(Boolean).length < 4; i++) await new Promise((resolve) => setTimeout(resolve, 10))
  return lengths(library)
}
/** @param {Record<string, number>} said */
function right(said) {
  for (const [name, lasts] of Object.entries(LASTS)) assert.ok(Math.abs(said[name[0]] - lasts) < 0.001, `${name}: ${said[name[0]]} s, and it lasts ${lasts}`)
  assert.equal(said[5], 0, 'a damaged one says nothing')
}

/** A collection of its own in each place, read from nothing. @type {Record<string, Promise<Awaited<ReturnType<typeof openLibrary>>>>} */
const read = {}
for (const where of ['PC', 'telephone']) for (const name of ['1 variable.mp3', '2 bare.aac', '3 fragments.m4a', '4 live.flac']) test(`${name.slice(2)} says how long it lasts on a ${where}`, async () => {
  const library = await (read[where] ??= (async () => {
    if (where !== 'PC') phone.use({ music: music(), store: memory() })
    const library = await (where === 'PC' ? openLibrary : /** @type {typeof openLibrary} */ (phone.openLibrary))({ data: where === 'PC' ? join(root, 'each') : '/data', calm: 0 })
    await library.setFolders([where === 'PC' ? join(root, 'Music') : '/Music'])
    await ready(library)
    return library
  })())
  const off = () => Math.abs(lengths(library)[name[0]] - LASTS[name])
  for (let i = 0; i < 200 && off() > 0.001; i++) await new Promise((resolve) => setTimeout(resolve, 10))
  assert.ok(off() < 0.001, `${lengths(library)[name[0]]} s, and it lasts ${LASTS[name]}`)
  await library.settle()
})

for (const where of ['PC', 'telephone']) test(`on a ${where} the shelf comes first, then the lengths, and they are counted once`, async () => {
  const [data, store] = [where === 'PC' ? join(root, 'data') : '/data', memory()]
  if (where !== 'PC') phone.use({ music: music(), store })
  /** @type {string[]} */
  const opened = []
  const start = (calm = 50) => (where === 'PC' ? openLibrary : /** @type {typeof openLibrary} */ (phone.openLibrary))({ data, calm, count: async (path) => (opened.push(path), where === 'PC' ? lengthOf(path) : phone.lengthOf(path)) })
  const library = await start()
  await library.setFolders([where === 'PC' ? join(root, 'Music') : '/Music'])
  await ready(library)
  assert.deepEqual(lengths(library), { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 }, 'nothing is said until it is known')
  assert.equal(opened.length, 0, 'the shelf waited for them')
  const { art } = library.status()
  right(await counted(library))
  assert.ok(library.status().art > art, 'an open case does not hear of it')
  while (opened.length < 5) await new Promise((resolve) => setTimeout(resolve, 5))
  await library.settle()

  const again = await start(0)
  right(lengths(again))
  await again.refresh()
  await new Promise((resolve) => setTimeout(resolve, 100))
  assert.equal(opened.length, 5, 'one was counted twice')
})

test('a collection that was read before gets them, without reading again what was right', async () => {
  const data = join(root, 'before')
  const first = await openLibrary({ data, calm: 0 })
  await first.setFolders([join(root, 'Music')])
  await counted(first)
  await first.settle()
  // As 0.5.2 left it: an estimate, which looks like any other length, and nothing that says so.
  const index = join(data, 'library.json')
  const was = JSON.parse(await readFile(index, 'utf8'))
  delete was.lengths
  for (const f of was.files) {
    if (/[12] /.test(f.path)) f.tags.durationMs = 201219
    if (/[35] /.test(f.path)) (f.tags.durationMs = 0, delete f.length)
    if (/4 /.test(f.path)) f.tags.durationMs = 3000 // the file does say these on other days: they are not looked at again
  }
  await writeFile(index, JSON.stringify(was))
  const [opened, seen] = [/** @type {string[]} */ ([]), /** @type {string[]} */ ([])]
  const { readTags } = await import('../server/library/tags.mjs')
  const library = await openLibrary({ data, calm: 50, read: async (path) => (opened.push(path), readTags(path)), count: async (path) => (seen.push(path), lengthOf(path)) })
  assert.deepEqual([1, 2].map((n) => lengths(library)[n]), [0, 0], 'the estimate was shown')
  await library.refresh()
  const said = await counted(library)
  right({ ...said, 4: LASTS['4 live.flac'] })
  assert.equal(said[4], 3)
  await library.settle()
  assert.ok(opened.every((path) => /[12] /.test(path)) && !seen.some((path) => /4 /.test(path)), `${opened} ${seen}`)
})
