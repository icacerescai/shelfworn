import assert from 'node:assert/strict'
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { createApp } from '../server/app.mjs'
import { openLibrary } from '../server/library/library.mjs'
import { discsOf } from '../server/library/model.mjs'
import { flacFile, JPEG } from '../tools/made.mjs'

const release = '01234567-89ab-cdef-0123-456789abcdef'
const pause = () => new Promise((resolve) => setTimeout(resolve, 5))

test('how many discs a case holds is read from its tracks', () => {
  assert.deepEqual(discsOf([{ disc: 1 }, { disc: 1 }]), { discs: 1 })
  assert.deepEqual(discsOf([{ disc: 2 }, { disc: 1 }, { disc: 1 }, { disc: 2 }, { disc: 2 }]), { discs: 2, discTracks: [2, 3] })
})

test('an album with CD 1 and CD 2 is one case with two discs, and each disc plays its own tracks', async () => {
  const root = await mkdtemp(join(tmpdir(), 'shelfworn-double-'))
  try {
    const music = join(root, 'music', 'Artist', 'Twice')
    for (const [disc, count] of [[1, 3], [2, 2]]) {
      await mkdir(join(music, `CD ${disc}`), { recursive: true })
      for (let n = 1; n <= count; n++) await writeFile(join(music, `CD ${disc}`, `${n}.flac`), flacFile({ artist: 'Artist', album: 'Twice', title: `D${disc} T${n}`, number: n, more: { MUSICBRAINZ_ALBUMID: release } }))
    }
    // and one album of a single disc beside it
    await mkdir(join(root, 'music', 'Artist', 'Once'), { recursive: true })
    await writeFile(join(root, 'music', 'Artist', 'Once', '1.flac'), flacFile({ artist: 'Artist', album: 'Once', title: 'Only', number: 1 }))
    const library = await openLibrary({ data: join(root, 'data') })
    await library.setOnline(true) // looking up is off until somebody turns it on
    await library.setFolders([join(root, 'music')])
    while (library.status().phase !== 'ready') await pause()

    assert.equal(library.albums.length, 2, 'one case for the two discs, one for the single')
    const twice = /** @type {NonNullable<typeof library.albums[number]>} */ (library.albums.find((a) => a.title === 'Twice'))
    assert.equal(twice.discs, 2)
    assert.deepEqual(twice.discTracks, [3, 2])
    assert.equal(twice.tracks, 5)
    assert.equal(library.albums.find((a) => a.title === 'Once')?.discs, 1)

    const tracks = library.tracks(twice.id)
    assert.deepEqual(tracks.map((t) => [t.disc, t.number, t.title]), [[1, 1, 'D1 T1'], [1, 2, 'D1 T2'], [1, 3, 'D1 T3'], [2, 1, 'D2 T1'], [2, 2, 'D2 T2']])

    // The page asks for the discs' art with `?disc=`: each has its own, or the second has none.
    const stop = library.complete({ ask: async () => ({}), picture: async () => null, medium: async () => JPEG, media: async (_, most) => [JPEG, Buffer.from(JPEG)].slice(0, most) }, { wait: pause })
    for (let i = 0; i < 300 && (!(await library.discArt(twice.id, 2)) || library.status().asking); i++) await pause()
    await stop()
    assert.deepEqual((await library.discArt(twice.id, 1))?.bytes, JPEG)
    assert.deepEqual((await library.discArt(twice.id, 2))?.bytes, JPEG)

    const server = createApp(library, { library })
    await new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(null)))
    try {
      const at = `http://127.0.0.1:${/** @type {import('node:net').AddressInfo} */ (server.address()).port}`
      const listed = await (await fetch(`${at}/api/albums`)).json()
      assert.equal(listed.filter((/** @type {{ title: string }} */ a) => a.title === 'Twice').length, 1)
      assert.equal((await fetch(`${at}/api/disc-art/${twice.id}?disc=2`)).status, 200)
      assert.equal((await fetch(`${at}/api/disc-art/${library.albums.find((a) => a.title === 'Once')?.id}`)).status, 404, 'a disc without its picture says so, and the page prints plain silver')
    } finally {
      server.close()
      server.closeAllConnections()
    }
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
