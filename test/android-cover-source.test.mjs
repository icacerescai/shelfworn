import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import { test } from 'node:test'
import { openLibrary } from '../server/library/library.mjs'
import { flacFile, JPEG } from '../tools/made.mjs'

test('direct cover locations select exactly the same embedded or sidecar bytes as the library', async () => {
  const root = await mkdtemp(join(tmpdir(), 'shelfworn-cover-source-'))
  try {
    const music = join(root, 'music')
    const large = Buffer.concat([JPEG, Buffer.alloc(129 * 1024)])
    for (const dir of ['Embedded', 'Sidecar', 'Small']) await mkdir(join(music, dir), { recursive: true })
    await writeFile(join(music, 'Embedded', 'song.flac'), flacFile({ artist: 'A', album: 'Embedded', title: 'Song', picture: large }))
    await writeFile(join(music, 'Sidecar', 'song.flac'), flacFile({ artist: 'B', album: 'Sidecar', title: 'Song' }))
    await writeFile(join(music, 'Sidecar', 'cover.jpg'), large)
    await writeFile(join(music, 'Small', 'song.flac'), flacFile({ artist: 'C', album: 'Small', title: 'Song', picture: JPEG }))
    const library = await openLibrary({ data: join(root, 'data') })
    await library.setFolders([music])
    const until = Date.now() + 10000
    while (library.status().phase !== 'ready' && Date.now() < until) await new Promise(resolve => setTimeout(resolve, 10))
    assert.equal(library.status().phase, 'ready')
    assert.equal(library.albums.length, 3)
    for (const album of library.albums) {
      const source = await library.coverLocation(album.id)
      if (album.title === 'Small') { assert.equal(source, null, 'small covers keep the normal read path'); continue }
      assert.ok(source)
      const bytes = await readFile(source.path)
      assert.equal(source.fileSize, bytes.length)
      assert.ok(Number.isInteger(source.mtime))
      assert.deepEqual(bytes.subarray(source.offset, source.offset + source.length), (await library.cover(album.id))?.bytes)
    }
    assert.equal(await library.coverLocation('missing'), null)
  } finally {
    assert.equal(dirname(resolve(root)), resolve(tmpdir()))
    assert.ok(basename(root).startsWith('shelfworn-cover-source-'))
    await rm(root, { recursive: true, force: true })
  }
})
