import assert from 'node:assert/strict'
import { mkdtemp, rm, symlink, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { rangeOf } from '../server/app.mjs'
import { farEnd, isStray } from '../server/library/scan.mjs'
import { completed } from '../server/library/identify.mjs'

test('empty audio has no valid range', () => {
  assert.equal(rangeOf(undefined, 0), null)
  assert.equal(rangeOf('bytes=0-', 0), null)
})

test('a dangling junction is not treated as a safe file', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'shelf-links-'))
  try {
    const link = join(dir, 'link')
    await symlink(join(dir, 'missing'), link, 'junction')
    assert.equal(await isStray(link, [dir]), true)
  } finally { await rm(dir, { recursive: true, force: true }) }
})

test('a chain that is too long does not look safe', async () => {
  const root = 'C:\\music'
  const result = await farEnd(join(root, '0'), async (path) => {
    const n = Number(path.split(/[\\/]/).at(-1))
    if (!Number.isInteger(n)) throw Error('not a link')
    return join(root, String(n + 1))
  })
  assert.ok(result)
})

test('a damaged found entry leaves the disc intact', () => {
  const disc = { artist: 'Artist', year: 2000, tracks: [{ id: 'a', named: false, number: null }] }
  assert.doesNotThrow(() => completed(/** @type {any} */ (disc), /** @type {any} */ ({ tracks: null })))
})


test('picture dimensions are checked before an image is returned', async () => {
  const { imageDimensions } = await import('../server/images.mjs')
  const png = Buffer.alloc(24)
  Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex').copy(png)
  png.writeUInt32BE(20000, 16)
  png.writeUInt32BE(20000, 20)
  assert.equal(imageDimensions(png), null)
  png.writeUInt32BE(200, 16)
  png.writeUInt32BE(100, 20)
  assert.deepEqual(imageDimensions(png), { width: 200, height: 100 })
})

test('a malformed library record does not erase valid records', async () => {
  const { openLibrary } = await import('../server/library/library.mjs')
  const { writeFile, readdir } = await import('node:fs/promises')
  const dir = await mkdtemp(join(tmpdir(), 'shelf-damaged-'))
  try {
    const root = join(dir, 'music')
    const valid = { root, path: join(root, 'Album', '1.flac'), kind: 'audio', size: 1, mtime: 1 }
    await writeFile(join(dir, 'settings.json'), JSON.stringify({ folders: [root], lookupConsent: 'answered' }))
    await writeFile(join(dir, 'library.json'), JSON.stringify({ reader: 3, files: [null, valid] }))
    const library = await openLibrary({ data: dir })
    assert.equal(library.albums.length, 1)
    await library.refresh()
    assert.ok((await readdir(dir)).some((name) => name.startsWith('library.json.') && name.endsWith('.backup')))
  } finally { await rm(dir, { recursive: true, force: true }) }
})

test('stalled cover reads release their turns', async () => {
  const { createApp } = await import('../server/app.mjs')
  const server = createApp({ albums: [], tracks: () => [], audio: async () => null, cover: async (id) => id === 'good' ? { bytes: Buffer.from('good'), type: 'image/png' } : new Promise(() => {}) }, { coverTimeout: 40 })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(undefined)))
  const address = /** @type {import('node:net').AddressInfo} */ (server.address())
  const base = `http://127.0.0.1:${address.port}`
  try {
    const stalled = Array.from({ length: 4 }, (_, i) => fetch(`${base}/api/cover/${i}`))
    await new Promise((resolve) => setTimeout(resolve, 20))
    const good = await fetch(`${base}/api/cover/good`, { signal: AbortSignal.timeout(600) })
    assert.equal(good.status, 200)
    await Promise.all(stalled)
  } finally { server.closeAllConnections(); server.close() }
})

test('syntactically damaged settings are copied before they can be replaced', async () => {
  const { openLibrary } = await import('../server/library/library.mjs')
  const { writeFile, readdir } = await import('node:fs/promises')
  const dir = await mkdtemp(join(tmpdir(), 'shelf-settings-'))
  try {
    await writeFile(join(dir, 'settings.json'), '{broken')
    const library = await openLibrary({ data: dir })
    await library.setFolders([])
    assert.ok((await readdir(dir)).some((name) => name.startsWith('settings.json.') && name.endsWith('.backup')))
    assert.equal(library.status().recovering, true)
    await library.setFolders([join(dir, 'joined')])
    assert.equal((await openLibrary({ data: dir })).status().recovering, true, 'a folder that joins by itself does not end it, nor a restart')
    await library.setFolders([join(dir, 'joined')], true)
    assert.equal(library.status().recovering, undefined)
    assert.equal((await openLibrary({ data: dir })).status().recovering, undefined)
  } finally { await rm(dir, { recursive: true, force: true }) }
})

test('device network destinations are detected without opening them', { skip: process.platform !== 'win32' && 'only Windows reads such places so' }, async () => {
  for (const destination of ['\\\\?\\GLOBALROOT\\Device\\Mup\\host\\share', '\\\\?\\Global\\UNC\\host\\share']) {
    /** @type {string[]} */
    const visited = []
    const got = await farEnd('C:\\music\\link\\song.flac', async (path) => {
      visited.push(path)
      if (path === 'C:\\music\\link') return destination
      throw Error('not a link')
    })
    assert.ok(got?.startsWith(destination))
    assert.ok(visited.every((path) => !path.startsWith('\\\\')))
  }
})

test('sidecar lookup checks links before asking for file attributes', async () => {
  const source = await readFile(new URL('../server/library/library.mjs', import.meta.url), 'utf8')
  const body = source.slice(source.indexOf('async function besides(path)'), source.indexOf('async function besides(path)') + 500)
  assert.ok(body.indexOf('isStray(path, folders)') < body.indexOf('await stat(path)'))
})

test('empty audio requests terminate both with and without a range', async () => {
  const { createApp } = await import('../server/app.mjs')
  const server = createApp({ albums: [], tracks: () => [], cover: async () => null, audio: async () => ({ path: '', size: 0, missing: null }) })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(undefined)))
  const base = `http://127.0.0.1:${/** @type {import('node:net').AddressInfo} */ (server.address()).port}`
  try {
    for (const headers of [new Headers(), new Headers({ range: 'bytes=0-' })]) {
      const response = await fetch(`${base}/api/audio/empty`, { headers, signal: AbortSignal.timeout(1000) })
      assert.equal(response.status, 416)
      await response.arrayBuffer()
    }
  } finally { server.closeAllConnections(); server.close() }
})

test('a stalled source cannot accumulate new cover reads', async () => {
  const { createApp } = await import('../server/app.mjs')
  let calls = 0
  /** @type {(() => void)[]} */
  const release = []
  const server = createApp({ albums: [], tracks: () => [], audio: async () => null,
    coverSource: (/** @type {string} */ id) => id === 'good' ? 'local' : 'stalled',
    cover: async (id) => {
      if (id === 'good') return { bytes: Buffer.from('good'), type: 'image/png' }
      calls++
      await new Promise((resolve) => release.push(() => resolve(undefined)))
      return null
    }
  }, { coverTimeout: 30 })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(undefined)))
  const base = `http://127.0.0.1:${/** @type {import('node:net').AddressInfo} */ (server.address()).port}`
  try {
    await Promise.all(Array.from({ length: 4 }, (_, i) => fetch(`${base}/api/cover/${i}`)))
    for (let i = 4; i < 24; i++) await fetch(`${base}/api/cover/${i}`)
    assert.equal(calls, 4)
    assert.equal((await fetch(`${base}/api/cover/good`)).status, 200)
  } finally { release.forEach((done) => done()); server.closeAllConnections(); server.close() }
})

test('damaged nested index fields preserve other valid metadata and a copy of the original', async () => {
  const { openLibrary } = await import('../server/library/library.mjs')
  const { writeFile, readdir } = await import('node:fs/promises')
  const dir = await mkdtemp(join(tmpdir(), 'shelf-nested-'))
  try {
    const root = join(dir, 'music')
    const original = JSON.stringify({ reader: 3, files: [
      { root, path: join(root, 'Album', '1.flac'), kind: 'audio', size: 1, mtime: 1, tags: { artist: 45, album: 'Good album', title: 'Good title' }, sheet: { files: [null] } }
    ] })
    await writeFile(join(dir, 'settings.json'), JSON.stringify({ folders: [root], lookupConsent: 'answered' }))
    await writeFile(join(dir, 'library.json'), original)
    const library = await openLibrary({ data: dir })
    assert.equal(library.albums[0].title, 'Good album')
    assert.equal(library.tracks(library.albums[0].id)[0].title, 'Good title')
    const copy = (await readdir(dir)).find((name) => name.startsWith('library.json.') && name.endsWith('.backup'))
    assert.ok(copy)
    assert.equal(await readFile(join(dir, copy), 'utf8'), original)
  } finally { await rm(dir, { recursive: true, force: true }) }
})

test('a failed picture write leaves the previous picture whole', async () => {
  const { saveBytes } = await import('../server/library/library.mjs')
  const { writeFile, readdir } = await import('node:fs/promises')
  const dir = await mkdtemp(join(tmpdir(), 'shelf-picture-'))
  try {
    const target = join(dir, 'cover')
    await writeFile(target, 'old')
    await assert.rejects(saveBytes(target, Buffer.from('replacement'), { write: async (path) => { await writeFile(path, 'part'); throw Error('disk full') } }))
    assert.equal(await readFile(target, 'utf8'), 'old')
    assert.deepEqual(await readdir(dir), ['cover'])
  } finally { await rm(dir, { recursive: true, force: true }) }
})

test('damaged found metadata keeps valid track names and preserves a copy', async () => {
  const { openLibrary } = await import('../server/library/library.mjs')
  const { writeFile, readdir } = await import('node:fs/promises')
  const dir = await mkdtemp(join(tmpdir(), 'shelf-found-'))
  try {
    const root = join(dir, 'music')
    await writeFile(join(dir, 'settings.json'), JSON.stringify({ folders: [root], lookupConsent: 'answered' }))
    await writeFile(join(dir, 'library.json'), JSON.stringify({ reader: 3, files: [{ root, path: join(root, 'Album', '1.flac'), kind: 'audio', size: 1, mtime: 1 }] }))
    const first = await openLibrary({ data: dir })
    const album = first.albums[0]
    const track = first.tracks(album.id)[0]
    const original = JSON.stringify({ discs: { [album.id]: { asked: 123, about: 'x', cover: false, found: { artist: 5, year: 'bad', tracks: { [track.id]: { title: 'Named', place: 0 }, broken: null }, art: 4 } } } })
    await writeFile(join(dir, 'found.json'), original)
    const library = await openLibrary({ data: dir })
    assert.equal(typeof library.albums[0].artist, 'string')
    assert.equal(library.tracks(album.id)[0].title, 'Named')
    const copy = (await readdir(dir)).find((name) => name.startsWith('found.json.') && name.endsWith('.backup'))
    assert.ok(copy)
    assert.equal(await readFile(join(dir, copy), 'utf8'), original)
  } finally { await rm(dir, { recursive: true, force: true }) }
})

test('ordinary JPEG and WebP variants remain usable as covers', async () => {
  const sharp = (await import('sharp')).default
  const { openLibrary } = await import('../server/library/library.mjs')
  const { mkdir, writeFile, stat } = await import('node:fs/promises')
  const dir = await mkdtemp(join(tmpdir(), 'shelf-pictures-'))
  try {
    const root = join(dir, 'music')
    const image = sharp({ create: { width: 17, height: 11, channels: 4, background: { r: 17, g: 42, b: 80, alpha: 0.5 } } })
    const variants = [await image.clone().jpeg().toBuffer(), await image.clone().jpeg({ progressive: true }).toBuffer(), await image.clone().webp().toBuffer(), await image.clone().webp({ lossless: true }).toBuffer(), await image.clone().webp().withMetadata().toBuffer()]
    await writeFile(join(dir, 'settings.json'), JSON.stringify({ folders: [root], lookupConsent: 'answered' }))
    for (let i = 0; i < variants.length; i++) {
      const album = join(root, `Album ${i}`)
      await mkdir(album, { recursive: true })
      const audio = join(album, '1.flac')
      const cover = join(album, `cover.${i < 2 ? 'jpg' : 'webp'}`)
      await writeFile(audio, 'x'); await writeFile(cover, variants[i])
    }
    const files = []
    for (let i = 0; i < variants.length; i++) for (const name of ['1.flac', `cover.${i < 2 ? 'jpg' : 'webp'}`]) {
      const path = join(root, `Album ${i}`, name)
      const info = await stat(path)
      files.push({ root, path, kind: name.endsWith('.flac') ? 'audio' : 'image', size: info.size, mtime: Math.round(info.mtimeMs), sure: true })
    }
    await writeFile(join(dir, 'library.json'), JSON.stringify({ reader: 3, files }))
    const library = await openLibrary({ data: dir })
    assert.equal(library.albums.length, variants.length)
    for (const album of library.albums) assert.ok(await library.cover(album.id), album.title)
  } finally { await rm(dir, { recursive: true, force: true }) }
})

test('chosen network roots and mapped-drive links retain access without a network call', { skip: process.platform !== 'win32' && 'only Windows reads such places so' }, async () => {
  const dir = await mkdtemp(join(tmpdir(), 'shelf-mapped-'))
  const root = join(dir, 'mapped')
  const link = join(dir, 'link')
  const unc = '\\\\chosen-host\\music'
  /** @param {string} path */
  const read = async (path) => {
    if (path === root || path === link) return unc
    throw Error('not a link')
  }
  try {
    assert.equal(await isStray('\\\\chosen-host\\music\\album\\song.flac', ['\\\\chosen-host\\music']), false)
    assert.equal(await isStray(join(link, 'album', 'song.flac'), [root], { read }), false)
    assert.equal(await isStray(join(link, 'album', 'song.flac'), [dir], { read }), true)
  } finally { await rm(dir, { recursive: true, force: true }) }
})


test('the browser refuses only remote destinations that were not selected or offered', async () => {
  const { browseAllowed } = await import('../server/library/scan.mjs')
  const remote = '\\\\chosen-host\\music'
  const other = '\\\\other-host\\share'
  assert.equal(browseAllowed(other, other, [], []), false)
  assert.equal(browseAllowed(`${remote}\\Album`, `${remote}\\Album`, [remote], []), true)
  assert.equal(browseAllowed(other, other, [], [other]), true)
  assert.equal(browseAllowed('C:\\music\\link', other, [], []), false)
  assert.equal(browseAllowed('C:\\music\\link', other, [], ['C:\\music\\link']), true)
  assert.equal(browseAllowed('C:\\music', null, [], []), true)
})


test('invalid settings fields do not discard good folders and are copied', async () => {
  const { openLibrary } = await import('../server/library/library.mjs')
  const { writeFile, readdir } = await import('node:fs/promises')
  const dir = await mkdtemp(join(tmpdir(), 'shelf-settings-fields-'))
  try {
    const root = join(dir, 'music')
    const original = JSON.stringify({ folders: [root, null], online: false, lookupConsent: 'answered' })
    await writeFile(join(dir, 'settings.json'), original)
    const library = await openLibrary({ data: dir })
    assert.deepEqual(library.status().folders.map((f) => f.path), [root])
    const copy = (await readdir(dir)).find((name) => name.startsWith('settings.json.') && name.endsWith('.backup'))
    assert.ok(copy)
    assert.equal(await readFile(join(dir, copy), 'utf8'), original)
  } finally { await rm(dir, { recursive: true, force: true }) }
})

test('browser route uses selected and offered network paths without opening other ones', async () => {
  const { createApp } = await import('../server/app.mjs')
  const root = '\\\\chosen-host\\music'
  const stranger = '\\\\unselected-host\\share'
  /** @type {string[]} */
  const opened = []
  const library = /** @type {any} */ ({ status: () => ({ folders: [] }) })
  const server = createApp({ albums: [], tracks: () => [], audio: async () => null, cover: async () => null }, {
    library,
    folderTarget: async (path) => path.startsWith('\\\\') ? path : null,
    folderBrowser: async (path) => {
      opened.push(path)
      return { path, parent: null, folders: path === '' ? [{ name: 'chosen', path: root }] : [] }
    }
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(undefined)))
  const base = `http://127.0.0.1:${/** @type {import('node:net').AddressInfo} */ (server.address()).port}`
  const browse = async (/** @type {string} */ path, /** @type {string[]} */ selected = []) => (await fetch(`${base}/api/library/browse`, { method: 'POST', headers: { origin: base, 'content-type': 'application/json' }, body: JSON.stringify({ path, selected }) })).json()
  try {
    assert.ok((await browse(stranger)).error)
    assert.deepEqual(opened, [])
    assert.equal((await browse(`${root}\\Album`, [root])).path, `${root}\\Album`)
    await browse('')
    assert.equal((await browse(root)).path, root)
    assert.deepEqual(opened, [`${root}\\Album`, '', root])
  } finally { server.closeAllConnections(); server.close() }
})

test('a track behind a folder junction inside a chosen folder remains playable', async () => {
  const { openLibrary } = await import('../server/library/library.mjs')
  const { mkdir, writeFile } = await import('node:fs/promises')
  const dir = await mkdtemp(join(tmpdir(), 'shelf-linked-music-'))
  try {
    const root = join(dir, 'music')
    const inside = join(root, 'inside')
    await mkdir(join(inside, 'album'), { recursive: true })
    await writeFile(join(inside, 'album', '1.flac'), 'synthetic')
    await symlink(inside, join(root, 'shortcut'), 'junction')
    const path = join(root, 'shortcut', 'album', '1.flac')
    await writeFile(join(dir, 'settings.json'), JSON.stringify({ folders: [root], lookupConsent: 'answered' }))
    await writeFile(join(dir, 'library.json'), JSON.stringify({ reader: 3, files: [{ root, path, kind: 'audio', size: 9, mtime: 1, sure: true }] }))
    const library = await openLibrary({ data: dir })
    const track = library.tracks(library.albums[0].id)[0]
    const audio = await library.audio(track.id)
    assert.equal(audio?.missing, null)
    assert.equal(await readFile(/** @type {NonNullable<typeof audio>} */ (audio).path, 'utf8'), 'synthetic')
  } finally { await rm(dir, { recursive: true, force: true }) }
})

test('damaged status fields do not hide a good indexed track', async () => {
  const { openLibrary } = await import('../server/library/library.mjs')
  const { writeFile, readdir } = await import('node:fs/promises')
  const dir = await mkdtemp(join(tmpdir(), 'shelf-record-fields-'))
  try {
    const root = join(dir, 'music')
    const original = JSON.stringify({ reader: 3, files: [{ root, path: join(root, 'Album', '1.flac'), kind: 'audio', size: 1, mtime: 1, cloud: { bad: true }, sure: 'yes' }] })
    await writeFile(join(dir, 'settings.json'), JSON.stringify({ folders: [root], lookupConsent: 'answered' }))
    await writeFile(join(dir, 'library.json'), original)
    const library = await openLibrary({ data: dir })
    assert.equal(library.tracks(library.albums[0].id)[0].trouble, null)
    assert.ok((await readdir(dir)).some((name) => name.startsWith('library.json.') && name.endsWith('.backup')))
  } finally { await rm(dir, { recursive: true, force: true }) }
})

test('a disk that cannot report real paths keeps ordinary and linked music accessible', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'shelf-realpath-'))
  const root = join(dir, 'music')
  const link = join(root, 'shortcut')
  const target = join(root, 'inside')
  /** @param {string} path */
  const read = async (path) => { if (path === link) return target; throw Error('not a link') }
  const real = async () => { throw Object.assign(Error('not supported'), { code: 'EINVAL' }) }
  try {
    assert.equal(await isStray(join(root, 'album', 'song.flac'), [root], { read, real }), false)
    assert.equal(await isStray(join(link, 'album', 'song.flac'), [root], { read, real }), false)
    assert.equal(await isStray(join(dir, 'elsewhere', 'song.flac'), [root], { read, real }), true)
  } finally { await rm(dir, { recursive: true, force: true }) }
})

test('healthy older saved data creates no backups, regardless of field order', async () => {
  const { openLibrary } = await import('../server/library/library.mjs')
  const { writeFile, readdir } = await import('node:fs/promises')
  const dir = await mkdtemp(join(tmpdir(), 'shelf-healthy-'))
  try {
    const root = join(dir, 'music')
    const sheet = { files: [{ name: '1.flac', tracks: [{ number: 1, title: 'One', performer: '', start: 0 }, { number: 2, title: 'Two', performer: '', start: 10 }] }], year: null, performer: '', title: 'Disc' }
    await writeFile(join(dir, 'settings.json'), JSON.stringify({ folders: [root], lookupConsent: 'answered' }))
    await writeFile(join(dir, 'library.json'), JSON.stringify({ reader: 3, files: [{ root, path: join(root, 'Album', '1.flac'), kind: 'audio', size: 10, mtime: 1, sheet }] }))
    const first = await openLibrary({ data: dir })
    const id = first.albums[0].id
    await writeFile(join(dir, 'found.json'), JSON.stringify({ discs: { [id]: { asked: 123, about: 'x', cover: false, found: { tracks: {}, art: [] } } } }))
    await openLibrary({ data: dir }); await openLibrary({ data: dir })
    assert.deepEqual((await readdir(dir)).filter((name) => name.endsWith('.backup')), [])
  } finally { await rm(dir, { recursive: true, force: true }) }
})

test('reopening damaged saved data keeps at most two distinct backups', async () => {
  const { openLibrary } = await import('../server/library/library.mjs')
  const { writeFile, readdir } = await import('node:fs/promises')
  const dir = await mkdtemp(join(tmpdir(), 'shelf-backup-limit-'))
  try {
    const file = join(dir, 'library.json')
    for (const damaged of ['{bad one', '{bad one', '{bad two', '{bad three', '{bad three']) {
      await writeFile(file, damaged)
      await openLibrary({ data: dir })
    }
    const copies = (await readdir(dir)).filter((name) => name.startsWith('library.json.') && name.endsWith('.backup'))
    assert.ok(copies.length > 0 && copies.length <= 2)
    assert.ok((await Promise.all(copies.map((name) => readFile(join(dir, name), 'utf8')))).includes('{bad three'))
  } finally { await rm(dir, { recursive: true, force: true }) }
})

test('when a slow source wakes it signals the page to repaint blank covers', async () => {
  const { createApp } = await import('../server/app.mjs')
  let signal = 0
  /** @type {(() => void) | undefined} */
  let finish
  const collection = { albums: [], tracks: () => [], audio: async () => null, coverSource: () => 'disk',
    coverReadRecovered: () => { signal++ },
    cover: async () => { await new Promise((resolve) => { finish = () => resolve(undefined) }); return { bytes: Buffer.from('cover'), type: 'image/png' } }
  }
  const server = createApp(collection, { coverTimeout: 25 })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(undefined)))
  const base = `http://127.0.0.1:${/** @type {import('node:net').AddressInfo} */ (server.address()).port}`
  try {
    assert.equal((await fetch(`${base}/api/cover/album`)).status, 504)
    assert.equal(signal, 0)
    assert.ok(finish)
    finish()
    await new Promise((resolve) => setTimeout(resolve, 20))
    assert.equal(signal, 1)
  } finally { finish?.(); server.closeAllConnections(); server.close() }
})

test('a repeated link is not a loop and link traversal has a total budget', async () => {
  const root = 'C:\\shelf\\L', real = 'C:\\shelf\\real'
  let reads = 0
  const read = async (/** @type {string} */ path) => {
    reads++
    if (path.toLowerCase() === root.toLowerCase()) return real
    if (path.toLowerCase() === `${real}\\a`.toLowerCase()) return `${root}\\b`
    throw Error('not a link')
  }
  const locate = async () => { throw Object.assign(Error('unsupported'), { code: 'EINVAL' }) }
  assert.equal(await isStray(`${root}\\a\\1.flac`, [root], { read, real: locate }), false)
  assert.ok(reads < 100)
})

test('unreadable state is retried and then protected from writes', async () => {
  const { openLibrary } = await import('../server/library/library.mjs')
  const { writeFile, readFile } = await import('node:fs/promises')
  const dir = await mkdtemp(join(tmpdir(), 'shelf-read-error-'))
  try {
    const file = join(dir, 'settings.json')
    await writeFile(file, '{"folders":[],"lookupConsent":"answered"}')
    let tries = 0
    const stateRead = async (/** @type {string} */ path) => {
      if (path === file && ++tries <= 2) throw Object.assign(Error('busy'), { code: 'EBUSY' })
      return readFile(path, 'utf8')
    }
    await openLibrary({ data: dir, stateRead })
    assert.equal(tries, 3)
    const original = await readFile(file, 'utf8')
    const library = await openLibrary({ data: dir, stateRead: async () => { throw Object.assign(Error('busy'), { code: 'EBUSY' }) } })
    await library.setFolders([])
    assert.equal(await readFile(file, 'utf8'), original)
  } finally { await rm(dir, { recursive: true, force: true }) }
})

test('failed backup leaves damaged state untouched while startup continues', async () => {
  const { openLibrary } = await import('../server/library/library.mjs')
  const { writeFile, readFile } = await import('node:fs/promises')
  const dir = await mkdtemp(join(tmpdir(), 'shelf-backup-error-'))
  try {
    const file = join(dir, 'settings.json')
    await writeFile(file, '{damaged')
    const library = await openLibrary({ data: dir, stateBackup: async () => { throw Error('full') } })
    await library.setFolders([])
    assert.equal(await readFile(file, 'utf8'), '{damaged')
  } finally { await rm(dir, { recursive: true, force: true }) }
})
