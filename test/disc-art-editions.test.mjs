import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { test } from 'node:test'
import { bundleLibrary } from '../android/web/build.mjs'
import { caaExtras, findDiscArt, isCdFormat, isCdRelease, isKnownNonCdRelease, MAX_MEDIUM_EDITIONS, rankCdEditions } from '../server/library/identify.mjs'
import { openLibrary } from '../server/library/library.mjs'
import { buildModel } from '../server/library/model.mjs'
import { Away, createOnline, discNumberOf, pickMediumImages } from '../server/library/online.mjs'
import { flacFile, JPEG } from '../tools/made.mjs'
import { tidy } from '../tools/tidy.mjs'

/** Deterministic MusicBrainz-like UUID for a fixture name. @param {string} name */
const uuid = (name) => createHash('md5').update(name).digest('hex').replace(/^(.{8})(.{4})(.{4})(.{4})/, '$1-$2-$3-$4-')
/** Distinct valid JPEG buffers so tests can tell disc 1, disc 2 and different editions apart. @param {number} tag */
const jpeg = (tag) => Buffer.concat([JPEG, Buffer.from([tag])])
const pause = (ms = 5) => new Promise((resolve) => setTimeout(resolve, ms))
/** Waits until the background lookup finishes and `found.json` satisfies `done`, without hammering `found.json` on Windows during atomic renames. @param {Awaited<ReturnType<typeof openLibrary>>} library @param {string} data @param {(saved: any) => boolean} done */
async function waitFound(library, data, done) {
  for (let i = 0; i < 200; i++) {
    await pause(25)
    if (library.status().asking > 0) continue
    const saved = await readFile(join(data, 'found.json'), 'utf8').then(JSON.parse).catch(() => null)
    if (done(saved)) return saved
  }
  return await readFile(join(data, 'found.json'), 'utf8').then(JSON.parse).catch(() => null)
}

const LENGTHS = [201, 184, 322, 95]
const TITLES = ['Dawn', 'Noon', 'Dusk', 'Night']

/**
 * Builds a MusicBrainz release fixture.
 * @param {string} name
 * @param {{
 *   title?: string, artist?: string, group?: string, year?: string,
 *   media?: { format?: string | null, title?: string, tracks?: [string, number][], trackCount?: number }[],
 *   caa?: { artwork?: boolean, count?: number, front?: boolean, back?: boolean, darkened?: boolean } | null
 * }} [how]
 */
function release(name, {
  title = 'Hours',
  artist = 'Ana',
  group = `g-${title}-${artist}`,
  year = '1981-05-02',
  media = [{ format: 'CD', tracks: TITLES.map((t, i) => [t, LENGTHS[i]]) }],
  caa = { artwork: true, count: 3, front: true, back: true, darkened: false }
} = {}) {
  const builtMedia = media.map((m, index) => {
    const list = m.tracks ?? TITLES.map((t, i) => [t, LENGTHS[i]])
    return {
      position: index + 1,
      format: m.format,
      ...(m.title ? { title: m.title } : {}),
      'track-count': m.trackCount ?? list.length,
      tracks: list.map(([t, s]) => ({ title: t, length: s * 1000, 'artist-credit': [{ name: artist }] }))
    }
  })
  return {
    id: uuid(name),
    title,
    'artist-credit': [{ name: artist }],
    'track-count': builtMedia.reduce((n, m) => n + m['track-count'], 0),
    ...(caa ? { 'cover-art-archive': caa } : {}),
    'release-group': { id: uuid(group), title, 'first-release-date': year, 'artist-credit': [{ name: artist }] },
    media: builtMedia
  }
}

/**
 * Fixed-answer HTTP mock for MusicBrainz + Cover Art Archive (zero network).
 * @param {ReturnType<typeof release>[]} editions
 * @param {Record<string, { images?: any[], files?: Record<string, Buffer> }>} caaById
 */
function fixedNetwork(editions, caaById) {
  /** @type {string[]} */
  const urls = []
  /** @type {string[]} */
  const caaReleases = []
  /** @type {typeof fetch} */
  const get = async (input) => {
    const url = String(input)
    urls.push(url)
    if (url.startsWith('https://musicbrainz.org/ws/2/')) {
      const parsed = new URL(url)
      const path = parsed.pathname.replace(/^\/ws\/2\//, '')
      const byId = /^release\/([\da-f-]+)$/i.exec(path)
      if (byId) {
        const hit = editions.find((e) => e.id === byId[1])
        return hit ? Response.json(hit) : new Response(null, { status: 404 })
      }
      const rg = parsed.searchParams.get('release-group')
      if (path === 'release' && rg) {
        return Response.json({ releases: editions.filter((e) => e['release-group'].id === rg) })
      }
      const query = parsed.searchParams.get('query') ?? ''
      const [, title = ''] = /release(?:group)?:"([^"]+)"/.exec(query) ?? []
      const artist = /artist:"([^"]+)"/.exec(query)?.[1]
      const count = Number(/tracks:(\d+)/.exec(query)?.[1])
      const found = editions.filter((e) =>
        e.title.toLowerCase().includes(title.toLowerCase()) &&
        (!artist || e['artist-credit'][0].name === artist) &&
        (!count || e['track-count'] === count || e.media.some((m) => m['track-count'] === count))
      )
      if (path.startsWith('release-group')) {
        return Response.json({ 'release-groups': [...new Map(found.map((e) => [e['release-group'].id, e['release-group']])).values()] })
      }
      return Response.json({ releases: found })
    }
    const caaList = /^https:\/\/coverartarchive\.org\/release\/([\da-f-]+)$/i.exec(url)
    if (caaList) {
      caaReleases.push(caaList[1])
      const entry = caaById[caaList[1]]
      return entry ? Response.json({ images: entry.images ?? [] }) : new Response(null, { status: 404 })
    }
    for (const entry of Object.values(caaById)) {
      if (entry.files && Object.hasOwn(entry.files, url)) return new Response(new Uint8Array(entry.files[url]), { status: 200, headers: { 'content-type': 'image/jpeg' } })
    }
    return new Response(null, { status: 404 })
  }
  return { get, urls, caaReleases, online: createOnline({ get, wait: async () => {} }) }
}

/** @param {string} root @param {string} folder @param {{ disc?: number, title?: string, releaseId?: string, seconds?: number }[]} tracks */
async function writeAlbum(root, folder, tracks, { artist = 'Ana', album = 'Hours', year = 1981 } = {}) {
  for (const [i, t] of tracks.entries()) {
    const dir = t.disc ? join(root, folder, `CD ${t.disc}`) : join(root, folder)
    await mkdir(dir, { recursive: true })
    await writeFile(
      join(dir, `${String(i + 1).padStart(2, '0')}.flac`),
      flacFile(
        { artist, album, title: t.title ?? TITLES[i % TITLES.length], number: i + 1, year, picture: JPEG, ...(t.releaseId ? { more: { MUSICBRAINZ_ALBUMID: t.releaseId } } : {}) },
        { seconds: t.seconds ?? LENGTHS[i % LENGTHS.length] }
      )
    )
  }
}

test('another CD edition in the release group supplies disc art, preferring matched, then same format/discs/tracks, then the rest', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'shelfworn-editions-'))
  const running = tidy(t, dir)
  const music = join(dir, 'music')
  await writeAlbum(music, 'Ana/Hours', LENGTHS.map((seconds, i) => ({ title: TITLES[i], seconds })))

  // Matched release has no Medium scan; release group also has a vinyl (rejected), a 5-track bonus CD, and an exact-match 4-track CD.
  const matched = release('matched', { caa: { artwork: true, count: 3, front: true, back: true } })
  const vinyl = release('vinyl', { media: [{ format: '12" Vinyl' }], caa: { artwork: true, count: 10, front: true, back: true } })
  const bonus = release('bonus', { media: [{ format: 'CD', trackCount: 5 }], caa: { artwork: true, count: 12, front: true, back: true } })
  const exact = release('exact', { media: [{ format: 'CD', trackCount: 4 }], caa: { artwork: true, count: 4, front: true, back: true } })
  const shm = release('shm', { media: [{ format: 'SHM-CD', trackCount: 4 }], caa: { artwork: true, count: 8, front: true, back: true } })

  // Verify ranking order directly: matched -> same format/discs/tracks -> same discs/tracks -> same discs/format -> rest.
  const ranked = rankCdEditions([vinyl, bonus, shm, exact, matched], { matched: matched.id, format: 'cd', discTracks: [4] })
  assert.deepEqual(ranked.map((r) => r.id), [matched.id, exact.id, shm.id, bonus.id])

  const exactImg = jpeg(11)
  const bonusImg = jpeg(22)
  const vinylImg = jpeg(99)
  const net = fixedNetwork([matched, vinyl, bonus, shm, exact], {
    [matched.id]: { images: [{ types: ['Front'], image: 'https://archive.org/m-front.jpg' }] },
    [vinyl.id]: { images: [{ types: ['Medium'], image: 'https://archive.org/vinyl.jpg' }], files: { 'https://archive.org/vinyl.jpg': vinylImg } },
    [exact.id]: { images: [{ types: ['Medium'], image: 'https://archive.org/exact.jpg' }], files: { 'https://archive.org/exact.jpg': exactImg } },
    [bonus.id]: { images: [{ types: ['Medium'], image: 'https://archive.org/bonus.jpg' }], files: { 'https://archive.org/bonus.jpg': bonusImg } }
  })

  const library = await openLibrary({ data: join(dir, 'data') })
  await library.setFolders([music])
  await library.setOnline(true)
  while (library.status().phase !== 'ready') await pause()
  const album = library.albums[0]
  const stop = running(library.complete(net.online, { wait: () => pause() }))

  assert.equal(await library.discArt(album.id), null)
  for (let i = 0; i < 300 && !(await library.discArt(album.id)); i++) await pause()
  await stop()

  assert.deepEqual((await library.discArt(album.id))?.bytes, exactImg, 'uses the best-fitting CD edition from the release group')
  assert.ok(!net.caaReleases.includes(vinyl.id), 'vinyl edition is never asked at Cover Art Archive')
  assert.deepEqual(net.caaReleases, [matched.id, exact.id], 'matched release is tried first, then exact format/disc/track match')
})

test('non-CD formats (vinyl, cassette, DVD, Blu-ray, digital, mixed CD+DVD) and matrix undersides are rejected', async (t) => {
  for (const ok of ['CD', 'Enhanced CD', 'SHM-CD', 'HDCD', 'CD-R', 'Blu-spec CD2', 'Hybrid SACD']) assert.equal(isCdFormat(ok), true, ok)
  for (const bad of ['12" Vinyl', 'Vinyl', 'Cassette', 'DVD', 'DVD-Video', 'DVD-Audio', 'DualDisc', 'Blu-ray', 'Digital Media', 'Data CD', '', null, undefined]) assert.equal(isCdFormat(bad), false, String(bad))
  assert.equal(isCdRelease({ media: [{ format: 'CD' }, { format: 'DVD-Video' }] }), false, 'mixed CD+DVD is rejected')
  assert.equal(isCdRelease({ media: [{ format: 'CD' }, { format: 'Enhanced CD' }] }), true)

  // Matrix/Runout types and matrix/non-CD comments are filtered out of CAA images.
  assert.deepEqual(pickMediumImages([
    { types: ['Medium', 'Matrix/Runout'], image: 'https://archive.org/matrix.jpg' },
    { types: ['Medium', 'Front'], image: 'https://archive.org/front.jpg' },
    { types: ['Medium'], comment: 'Front cover', image: 'https://archive.org/cover.jpg' },
    { types: ['Medium'], comment: 'Matrix', image: 'https://archive.org/matrix2.jpg' },
    { types: ['Medium'], comment: 'Bonus DVD', image: 'https://archive.org/dvd.jpg' },
    { types: ['Medium'], comment: 'CD face', image: 'https://archive.org/cd.jpg' }
  ], 1), ['https://archive.org/cd.jpg'])

  // End-to-end: release group with only Vinyl, Cassette, DVD, Digital, and CD+DVD produces zero CAA requests and leaves the disc plain.
  const dir = await mkdtemp(join(tmpdir(), 'shelfworn-noncd-'))
  const running = tidy(t, dir)
  const music = join(dir, 'music')
  const vinylRel = release('only-vinyl', { media: [{ format: '12" Vinyl' }], caa: { artwork: true, count: 6, front: true, back: true } })
  const tapeRel = release('only-tape', { media: [{ format: 'Cassette' }], caa: { artwork: true, count: 6, front: true, back: true } })
  const dvdRel = release('only-dvd', { media: [{ format: 'DVD-Video' }], caa: { artwork: true, count: 6, front: true, back: true } })
  const mixedRel = release('mixed', { media: [{ format: 'CD' }, { format: 'DVD-Video' }], caa: { artwork: true, count: 6, front: true, back: true } })
  await writeAlbum(music, 'Ana/Hours', LENGTHS.map((seconds, i) => ({ title: TITLES[i], seconds, releaseId: vinylRel.id })))

  const net = fixedNetwork([vinylRel, tapeRel, dvdRel, mixedRel], {
    [vinylRel.id]: { images: [{ types: ['Medium'], image: 'https://archive.org/vinyl.jpg' }], files: { 'https://archive.org/vinyl.jpg': jpeg(1) } },
    [tapeRel.id]: { images: [{ types: ['Medium'], image: 'https://archive.org/tape.jpg' }], files: { 'https://archive.org/tape.jpg': jpeg(2) } },
    [dvdRel.id]: { images: [{ types: ['Medium'], image: 'https://archive.org/dvd.jpg' }], files: { 'https://archive.org/dvd.jpg': jpeg(3) } },
    [mixedRel.id]: { images: [{ types: ['Medium'], image: 'https://archive.org/mixed.jpg' }], files: { 'https://archive.org/mixed.jpg': jpeg(4) } }
  })

  const library = await openLibrary({ data: join(dir, 'data') })
  await library.setFolders([music])
  await library.setOnline(true)
  while (library.status().phase !== 'ready') await pause()
  const album = library.albums[0]
  const stop = running(library.complete(net.online, { wait: () => pause() }))

  await library.discArt(album.id)
  await waitFound(library, join(dir, 'data'), (s) => Boolean(s?.discs?.[album.id]?.mediumChecked))
  await stop()

  assert.equal(await library.discArt(album.id), null)
  assert.equal(library.albums[0].hasDiscArt, false)
  assert.deepEqual(net.caaReleases, [], 'non-CD editions must never be fetched from Cover Art Archive')
})

test('double album maps disc 1 and disc 2 accurately and leaves uncertain discs plain', async (t) => {
  // Comment and disc-title parser checks.
  assert.equal(discNumberOf('CD 1'), 1)
  assert.equal(discNumberOf('disc2'), 2)
  assert.equal(discNumberOf('Disc One'), 1)
  assert.equal(discNumberOf('Disc Two'), 2)
  assert.equal(discNumberOf('Volume I'), 1)
  assert.equal(discNumberOf('Volume II'), 2)
  assert.equal(discNumberOf('Book 1'), 1)
  assert.equal(discNumberOf('Book 2'), 2)
  assert.equal(discNumberOf('Disc 1 of 2'), 1)
  assert.equal(discNumberOf('Disc 2/2'), 2)
  assert.equal(discNumberOf('Disc 1 & Disc 2'), null)
  assert.equal(discNumberOf('Disc 3'), 0)
  assert.equal(discNumberOf('Left', ['Left', 'Right']), 1)
  assert.equal(discNumberOf('Right', ['Left', 'Right']), 2)

  // Two unlabelled Medium images on a 2-CD release cannot be trusted to be in upload order: leave plain.
  assert.deepEqual(pickMediumImages([
    { types: ['Medium'], comment: '', image: 'https://archive.org/maybe-d2.jpg' },
    { types: ['Medium'], comment: '', image: 'https://archive.org/maybe-d1.jpg' }
  ], 2, { discs: 2 }), [])

  // Unlabelled multi-disc fallback for a 1-CD album is also left plain; explicit Disc 1 is accepted.
  assert.deepEqual(pickMediumImages([
    { types: ['Medium'], comment: '', image: 'https://archive.org/a.jpg' },
    { types: ['Medium'], comment: '', image: 'https://archive.org/b.jpg' }
  ], 1, { discs: 2 }), [])
  assert.deepEqual(pickMediumImages([
    { types: ['Medium'], comment: 'Disc 2', image: 'https://archive.org/b.jpg' },
    { types: ['Medium'], comment: 'Disc 1', image: 'https://archive.org/a.jpg' }
  ], 1, { discs: 2 }), ['https://archive.org/a.jpg'])

  // Reversed CAA order with explicit comments maps each to its own disc.
  assert.deepEqual(pickMediumImages([
    { types: ['Medium'], comment: 'CD 2', image: 'https://archive.org/d2.jpg' },
    { types: ['Medium'], comment: 'CD 1', image: 'https://archive.org/d1.jpg' }
  ], 2, { discs: 2 }), ['https://archive.org/d1.jpg', 'https://archive.org/d2.jpg'])

  // Matrix/Runout scans interspersed with named discs (e.g. Left / Right) are excluded.
  assert.deepEqual(pickMediumImages([
    { types: ['Medium'], comment: 'Left', image: 'https://archive.org/left.jpg' },
    { types: ['Medium', 'Matrix/Runout'], comment: 'Left', image: 'https://archive.org/left-matrix.jpg' },
    { types: ['Medium'], comment: 'Right', image: 'https://archive.org/right.jpg' },
    { types: ['Medium', 'Matrix/Runout'], comment: 'Right', image: 'https://archive.org/right-matrix.jpg' }
  ], 2, { discs: 2, titles: ['Left', 'Right'] }), ['https://archive.org/left.jpg', 'https://archive.org/right.jpg'])

  // A single unlabeled Medium image on a 2-CD edition is uncertain: both discs stay plain.
  assert.deepEqual(pickMediumImages([
    { types: ['Medium'], comment: '', image: 'https://archive.org/unknown.jpg' }
  ], 2, { discs: 2 }), [])

  // Three unlabeled Medium images on a 2-CD edition are also uncertain.
  assert.deepEqual(pickMediumImages([
    { types: ['Medium'], comment: '', image: 'https://archive.org/a.jpg' },
    { types: ['Medium'], comment: '', image: 'https://archive.org/b.jpg' },
    { types: ['Medium'], comment: '', image: 'https://archive.org/c.jpg' }
  ], 2, { discs: 2 }), [])

  // End-to-end: 2-CD album skips a 1-CD edition and an uncertain 2-CD edition, taking a properly labeled 2-CD edition.
  const dir = await mkdtemp(join(tmpdir(), 'shelfworn-double-editions-'))
  const running = tidy(t, dir)
  const music = join(dir, 'music')
  const matched = release('double-matched', {
    title: 'Twice',
    media: [
      { format: 'CD', tracks: [['D1A', 120], ['D1B', 140]] },
      { format: 'CD', tracks: [['D2A', 160], ['D2B', 180]] }
    ],
    caa: { artwork: true, count: 2, front: true, back: true } // extras === 0, skipped without CAA hit
  })
  const singleCd = release('double-1cd', {
    title: 'Twice',
    media: [{ format: 'CD', trackCount: 4 }],
    caa: { artwork: true, count: 10, front: true, back: true }
  })
  const uncertain = release('double-uncertain', {
    title: 'Twice',
    media: [{ format: 'CD', trackCount: 2 }, { format: 'CD', trackCount: 2 }],
    caa: { artwork: true, count: 9, front: true, back: true }
  })
  const unlabelledPair = release('double-unlabelled-pair', {
    title: 'Twice',
    media: [{ format: 'CD', trackCount: 2 }, { format: 'CD', trackCount: 2 }],
    caa: { artwork: true, count: 8, front: true, back: true }
  })
  const labeled = release('double-labeled', {
    title: 'Twice',
    media: [{ format: 'CD', trackCount: 2 }, { format: 'CD', trackCount: 2 }],
    caa: { artwork: true, count: 5, front: true, back: true }
  })
  await writeAlbum(music, 'Ana/Twice', [
    { disc: 1, title: 'D1A', seconds: 120, releaseId: matched.id },
    { disc: 1, title: 'D1B', seconds: 140, releaseId: matched.id },
    { disc: 2, title: 'D2A', seconds: 160, releaseId: matched.id },
    { disc: 2, title: 'D2B', seconds: 180, releaseId: matched.id }
  ], { album: 'Twice' })

  const img1 = jpeg(31)
  const img2 = jpeg(32)
  const net = fixedNetwork([matched, singleCd, uncertain, unlabelledPair, labeled], {
    [singleCd.id]: { images: [{ types: ['Medium'], image: 'https://archive.org/1cd.jpg' }], files: { 'https://archive.org/1cd.jpg': jpeg(90) } },
    [uncertain.id]: { images: [{ types: ['Medium'], comment: '', image: 'https://archive.org/ambiguous.jpg' }], files: { 'https://archive.org/ambiguous.jpg': jpeg(91) } },
    [unlabelledPair.id]: {
      images: [
        { types: ['Medium'], comment: '', image: 'https://archive.org/swapped-d2.jpg' },
        { types: ['Medium'], comment: '', image: 'https://archive.org/swapped-d1.jpg' }
      ],
      files: { 'https://archive.org/swapped-d2.jpg': jpeg(92), 'https://archive.org/swapped-d1.jpg': jpeg(93) }
    },
    [labeled.id]: {
      images: [
        { types: ['Medium'], comment: 'CD 2', image: 'https://archive.org/disc2.jpg' },
        { types: ['Medium'], comment: 'CD 1', image: 'https://archive.org/disc1.jpg' }
      ],
      files: { 'https://archive.org/disc1.jpg': img1, 'https://archive.org/disc2.jpg': img2 }
    }
  })

  const library = await openLibrary({ data: join(dir, 'data') })
  await library.setFolders([music])
  await library.setOnline(true)
  while (library.status().phase !== 'ready') await pause()
  const album = library.albums[0]
  const stop = running(library.complete(net.online, { wait: () => pause() }))

  await library.discArt(album.id, 1)
  for (let i = 0; i < 300 && !(await library.discArt(album.id, 2)); i++) await pause()
  await stop()

  assert.deepEqual((await library.discArt(album.id, 1))?.bytes, img1, 'disc 1 receives CD 1 art from labelled edition')
  assert.deepEqual((await library.discArt(album.id, 2))?.bytes, img2, 'disc 2 receives CD 2 art from labelled edition')
  assert.ok(net.caaReleases.includes(unlabelledPair.id), 'unlabelled 2-CD pair was inspected and skipped')
  assert.ok(!net.caaReleases.includes(singleCd.id), '1-CD edition is never used for a 2-CD album')
  assert.ok(!net.caaReleases.includes(matched.id), 'extras===0 matched release skips CAA')

  // Double album whose only 2-CD edition has two unlabelled Medium images stays plain silver on both discs.
  const dirUnlabelled = await mkdtemp(join(tmpdir(), 'shelfworn-double-unlabelled-'))
  const runningUnlabelled = tidy(t, dirUnlabelled)
  const onlyUnlabelled = release('only-unlabelled-2cd', {
    title: 'Mystery',
    group: 'g-mystery',
    media: [{ format: 'CD', trackCount: 2 }, { format: 'CD', trackCount: 2 }],
    caa: { artwork: true, count: 4, front: true, back: true }
  })
  await writeAlbum(join(dirUnlabelled, 'music'), 'Ana/Mystery', [
    { disc: 1, title: 'A', seconds: 120, releaseId: onlyUnlabelled.id },
    { disc: 1, title: 'B', seconds: 140, releaseId: onlyUnlabelled.id },
    { disc: 2, title: 'C', seconds: 160, releaseId: onlyUnlabelled.id },
    { disc: 2, title: 'D', seconds: 180, releaseId: onlyUnlabelled.id }
  ], { album: 'Mystery' })
  const netUnlabelled = fixedNetwork([onlyUnlabelled], {
    [onlyUnlabelled.id]: {
      images: [
        { types: ['Medium'], comment: '', image: 'https://archive.org/u1.jpg' },
        { types: ['Medium'], comment: '', image: 'https://archive.org/u2.jpg' }
      ],
      files: { 'https://archive.org/u1.jpg': jpeg(61), 'https://archive.org/u2.jpg': jpeg(62) }
    }
  })
  const libU = await openLibrary({ data: join(dirUnlabelled, 'data') })
  await libU.setFolders([join(dirUnlabelled, 'music')])
  await libU.setOnline(true)
  while (libU.status().phase !== 'ready') await pause()
  const stopU = runningUnlabelled(libU.complete(netUnlabelled.online, { wait: () => pause() }))
  const uId = libU.albums[0].id
  await libU.discArt(uId, 1)
  await waitFound(libU, join(dirUnlabelled, 'data'), (s) => s?.discs?.[uId]?.mediumVersion === 4)
  await stopU()
  assert.equal(await libU.discArt(uId, 1), null, 'unlabelled 2-CD edition leaves disc 1 plain')
  assert.equal(await libU.discArt(uId, 2), null, 'unlabelled 2-CD edition leaves disc 2 plain')
  assert.equal(libU.albums[0].hasDiscArt, false)

  // Partial double: only disc 2 is explicitly labeled -> disc 1 stays plain, disc 2 shows its own art.
  const dir2 = await mkdtemp(join(tmpdir(), 'shelfworn-double-partial-'))
  const running2 = tidy(t, dir2)
  const partialRel = release('double-partial', {
    title: 'HalfDouble',
    group: 'g-halfdouble',
    media: [{ format: 'CD', trackCount: 2 }, { format: 'CD', trackCount: 2 }],
    caa: { artwork: true, count: 4, front: true, back: true }
  })
  await writeAlbum(join(dir2, 'music'), 'Ana/HalfDouble', [
    { disc: 1, title: 'A', seconds: 120, releaseId: partialRel.id },
    { disc: 1, title: 'B', seconds: 140, releaseId: partialRel.id },
    { disc: 2, title: 'C', seconds: 160, releaseId: partialRel.id },
    { disc: 2, title: 'D', seconds: 180, releaseId: partialRel.id }
  ], { album: 'HalfDouble' })
  const only2 = jpeg(42)
  const net2 = fixedNetwork([partialRel], {
    [partialRel.id]: {
      images: [{ types: ['Medium'], comment: 'Disc 2', image: 'https://archive.org/only2.jpg' }],
      files: { 'https://archive.org/only2.jpg': only2 }
    }
  })
  const lib2 = await openLibrary({ data: join(dir2, 'data') })
  await lib2.setFolders([join(dir2, 'music')])
  await lib2.setOnline(true)
  while (lib2.status().phase !== 'ready') await pause()
  const stop2 = running2(lib2.complete(net2.online, { wait: () => pause() }))
  await lib2.discArt(lib2.albums[0].id, 1)
  for (let i = 0; i < 300 && !(await lib2.discArt(lib2.albums[0].id, 2)); i++) await pause()
  await stop2()
  assert.equal(await lib2.discArt(lib2.albums[0].id, 1), null, 'uncertain/missing disc 1 stays plain silver')
  assert.deepEqual((await lib2.discArt(lib2.albums[0].id, 2))?.bytes, only2, 'certain disc 2 gets its own art')
})

test('no result caches cleanly and the per-album request limit caps Cover Art Archive lookups', async (t) => {
  assert.equal(caaExtras({ 'cover-art-archive': { artwork: false, count: 0 } }), -1)
  assert.equal(caaExtras({ 'cover-art-archive': { artwork: true, darkened: true, count: 5 } }), -1)
  assert.equal(caaExtras({ 'cover-art-archive': { artwork: true, count: 2, front: true, back: true } }), 0)
  assert.equal(caaExtras({ 'cover-art-archive': { artwork: true, count: 1, front: false, back: false } }), 1)

  const dir = await mkdtemp(join(tmpdir(), 'shelfworn-limit-'))
  const running = tidy(t, dir)
  const music = join(dir, 'music')
  // 20 CD editions with extra CAA images (e.g. booklets) but NO Medium art, plus 5 front-only editions.
  const many = Array.from({ length: 20 }, (_, i) =>
    release(`ed-${i}`, { caa: { artwork: true, count: 5 + i, front: true, back: true } })
  )
  const frontOnly = Array.from({ length: 5 }, (_, i) =>
    release(`front-${i}`, { caa: { artwork: true, count: 1, front: true, back: false } })
  )
  await writeAlbum(music, 'Ana/Hours', LENGTHS.map((seconds, i) => ({ title: TITLES[i], seconds, releaseId: many[0].id })))

  /** @type {Record<string, { images: any[] }>} */
  const caaMap = Object.fromEntries([...many, ...frontOnly].map((r) => [r.id, { images: [{ types: ['Booklet'], image: 'https://archive.org/booklet.jpg' }] }]))
  const net = fixedNetwork([...many, ...frontOnly], caaMap)

  const library = await openLibrary({ data: join(dir, 'data') })
  await library.setFolders([music])
  await library.setOnline(true)
  while (library.status().phase !== 'ready') await pause()
  const album = library.albums[0]
  const stop = running(library.complete(net.online, { wait: () => pause() }))

  await library.discArt(album.id)
  await waitFound(library, join(dir, 'data'), (s) => Boolean(s?.discs?.[album.id]?.mediumChecked))
  await pause(40)
  await stop()

  assert.equal(await library.discArt(album.id), null)
  assert.equal(net.caaReleases.length, MAX_MEDIUM_EDITIONS, `capped at ${MAX_MEDIUM_EDITIONS} CAA edition checks per album`)
  for (const r of frontOnly) assert.ok(!net.caaReleases.includes(r.id), 'front-only editions skip CAA')

  // Direct unit check on findDiscArt custom maxEditions bound.
  const discObj = buildModel(LENGTHS.map((seconds, i) => ({ path: `D:\\Music\\Ana\\Hours\\${i + 1}.flac`, root: 'D:\\Music', size: 1, mtime: 1, kind: 'audio', tags: { artist: 'Ana', album: 'Hours', title: TITLES[i], number: i + 1, durationMs: seconds * 1000 } })))[0]
  let calls = 0
  const none = await findDiscArt(
    discObj,
    { found: { release: many[0].id, group: many[0]['release-group'].id, artist: 'Ana', title: 'Hours', year: 1981, tracks: {}, art: [] } },
    async () => ({ releases: many }),
    async () => { calls++; return [] },
    { maxEditions: 3 }
  )
  assert.deepEqual(none, { media: [], matchedNonCd: false })
  assert.equal(calls, 3)
})

test('discs checked before the update without a result get exactly one new look, by themselves', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'shelfworn-recheck-'))
  const running = tidy(t, dir)
  const music = join(dir, 'music')
  const data = join(dir, 'data')
  await writeAlbum(music, 'Ana/FoundNow', LENGTHS.map((seconds, i) => ({ title: TITLES[i], seconds })), { album: 'FoundNow' })
  await writeAlbum(music, 'Ana/StillNone', LENGTHS.map((seconds, i) => ({ title: TITLES[i], seconds })), { album: 'StillNone' })

  const relFoundOld = release('fn-old', { title: 'FoundNow', group: 'g-fn', caa: { artwork: true, count: 1, front: true, back: false } })
  const relFoundNew = release('fn-new', { title: 'FoundNow', group: 'g-fn', caa: { artwork: true, count: 4, front: true, back: true } })
  const relNone = release('sn-old', { title: 'StillNone', group: 'g-sn', caa: { artwork: true, count: 3, front: true, back: true } })

  // Initial scan to get stable album IDs, then seed a pre-update found.json (mediumChecked: true, medium: false, no mediumVersion, asked just now).
  const seed = await openLibrary({ data })
  await seed.setFolders([music])
  await seed.setOnline(true)
  while (seed.status().phase !== 'ready') await pause()
  const foundNow = seed.albums.find((a) => a.title === 'FoundNow')
  const stillNone = seed.albums.find((a) => a.title === 'StillNone')
  assert.ok(foundNow && stillNone)

  const recent = Date.now() - 1000
  await writeFile(join(data, 'found.json'), JSON.stringify({
    discs: {
      [foundNow.id]: {
        asked: recent, about: 'legacy', cover: false, mediumChecked: true, medium: false,
        found: { release: relFoundOld.id, group: relFoundOld['release-group'].id, artist: 'Ana', title: 'FoundNow', year: 1981, tracks: {}, art: [] }
      },
      [stillNone.id]: {
        asked: recent, about: 'legacy', cover: false, mediumChecked: true, medium: false,
        found: { release: relNone.id, group: relNone['release-group'].id, artist: 'Ana', title: 'StillNone', year: 1981, tracks: {}, art: [] }
      }
    }
  }))

  const newArt = jpeg(77)
  const net = fixedNetwork([relFoundOld, relFoundNew, relNone], {
    [relFoundNew.id]: { images: [{ types: ['Medium'], image: 'https://archive.org/fn-new.jpg' }], files: { 'https://archive.org/fn-new.jpg': newArt } },
    [relNone.id]: { images: [{ types: ['Front'], image: 'https://archive.org/sn-front.jpg' }] }
  })

  const library = await openLibrary({ data })
  const stop = running(library.complete(net.online, { wait: () => pause() }))
  await waitFound(library, data, (s) => [foundNow, stillNone].every(({ id }) => s?.discs?.[id]?.mediumVersion === 4))
  assert.deepEqual((await library.discArt(foundNow.id))?.bytes, newArt)
  assert.equal(await library.discArt(stillNone.id), null)
  const callsAfterOneLook = net.urls.length
  await pause(50)
  assert.equal(net.urls.length, callsAfterOneLook, 'a still-missing disc gets only one new look after the update')
  await stop()
})

test('Android shared library bundle performs the same release-group CD disc art lookup', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'shelfworn-android-art-'))
  const running = tidy(t, dir)
  const bundle = join(dir, 'library.mjs')
  await bundleLibrary(join(process.cwd(), 'test/fixtures/android-library.js'), bundle)
  const phone = await import(pathToFileURL(bundle).href)

  const musicDir = join(dir, 'pc', 'Music', 'Ana', 'Hours')
  await mkdir(musicDir, { recursive: true })
  const flacBytes = LENGTHS.map((seconds, i) => flacFile({ artist: 'Ana', album: 'Hours', title: TITLES[i], number: i + 1, year: 1981, picture: JPEG }, { seconds }))
  const names = LENGTHS.map((_, i) => `0${i + 1}.flac`)
  /** @type {Map<string, Uint8Array | string>} */
  const storeMap = new Map()
  phone.use({
    store: {
      get: async (/** @type {string} */ k) => storeMap.get(k),
      put: async (/** @type {string} */ k, /** @type {Uint8Array | string} */ v) => void storeMap.set(k, v),
      move: async (/** @type {string} */ a, /** @type {string} */ b) => { storeMap.set(b, /** @type {string} */ (storeMap.get(a))); storeMap.delete(a) },
      remove: async (/** @type {string} */ k) => void storeMap.delete(k)
    },
    music: {
      list: async (/** @type {string} */ p) => p === '/Music' ? [{ name: 'Ana', dir: true, size: 0, mtime: 1 }]
        : p === '/Music/Ana' ? [{ name: 'Hours', dir: true, size: 0, mtime: 1 }]
          : names.map((name, i) => ({ name, dir: false, size: flacBytes[i].length, mtime: 1 })),
      stat: async (/** @type {string} */ p) => {
        const idx = names.findIndex((n) => p.endsWith(`/${n}`))
        return idx >= 0 ? { dir: false, size: flacBytes[idx].length, mtime: 1 } : { dir: true, size: 0, mtime: 1 }
      },
      read: async (/** @type {string} */ p, /** @type {number} */ from, /** @type {number} */ len) => {
        const idx = names.findIndex((n) => p.endsWith(`/${n}`))
        const buf = flacBytes[idx]
        return { bytes: buf.subarray(from, from + len), size: buf.length }
      }
    }
  })

  const matched = release('and-matched', { caa: { artwork: true, count: 1, front: true, back: false } })
  const sibling = release('and-sibling', { caa: { artwork: true, count: 4, front: true, back: true } })
  const art = jpeg(55)
  const net = fixedNetwork([matched, sibling], {
    [sibling.id]: { images: [{ types: ['Medium'], image: 'https://archive.org/and-cd.jpg' }], files: { 'https://archive.org/and-cd.jpg': art } }
  })

  const lib = await phone.openLibrary({ data: '/data' })
  await lib.setFolders(['/Music'])
  await lib.setOnline(true)
  while (lib.status().phase !== 'ready') await pause()
  const stop = running(lib.complete(net.online, { wait: () => pause() }))

  const id = lib.albums[0].id
  assert.equal(await lib.discArt(id), null)
  for (let i = 0; i < 300 && !(await lib.discArt(id)); i++) await pause()
  await stop()

  assert.deepEqual(Buffer.from((await lib.discArt(id)).bytes), art)
})

test('switching online lookups off mid-fallback aborts immediately without fetching further editions', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'shelfworn-abort-art-'))
  const running = tidy(t, dir)
  const music = join(dir, 'music')
  const matched = release('ab-matched', { caa: { artwork: true, count: 3, front: true, back: true } })
  const sibling = release('ab-sibling', { caa: { artwork: true, count: 5, front: true, back: true } })
  await writeAlbum(music, 'Ana/Hours', LENGTHS.map((seconds, i) => ({ title: TITLES[i], seconds, releaseId: matched.id })))

  let started = () => {}
  let releaseGate = () => {}
  const hitMatched = new Promise((resolve) => { started = () => resolve(undefined) })
  const gate = new Promise((resolve) => { releaseGate = () => resolve(undefined) })
  const base = fixedNetwork([matched, sibling], {
    [matched.id]: { images: [{ types: ['Front'], image: 'https://archive.org/f.jpg' }] },
    [sibling.id]: { images: [{ types: ['Medium'], image: 'https://archive.org/s.jpg' }], files: { 'https://archive.org/s.jpg': jpeg(88) } }
  })
  const gatedOnline = createOnline({
    wait: async () => {},
    get: async (input, init) => {
      if (String(input).endsWith(`/release/${matched.id}`)) {
        started()
        await gate
      }
      return base.get(input, init)
    }
  })

  const library = await openLibrary({ data: join(dir, 'data') })
  await library.setFolders([music])
  await library.setOnline(true)
  while (library.status().phase !== 'ready') await pause()
  const stop = running(library.complete(gatedOnline, { wait: () => pause() }))

  const id = library.albums[0].id
  await library.discArt(id)
  await hitMatched
  await library.setOnline(false)
  releaseGate()
  await pause(60)
  await stop()

  assert.ok(!base.caaReleases.includes(sibling.id), 'sibling edition must never be queried after setOnline(false)')
  assert.equal(await library.discArt(id), null)
})

test('old positive art gets one gradual re-check: kept meanwhile, replaced with CD art, removed only when known non-CD, and never lost offline or busy (including disc 2)', async (t) => {
  assert.equal(isKnownNonCdRelease(release('kn-vinyl', { media: [{ format: '12" Vinyl' }] })), true)
  assert.equal(isKnownNonCdRelease(release('kn-mixed', { media: [{ format: 'CD' }, { format: 'DVD-Video' }] })), true)
  assert.equal(isKnownNonCdRelease(release('kn-cd', { media: [{ format: 'CD' }] })), false)
  assert.equal(isKnownNonCdRelease(release('kn-blank', { media: [{ format: '' }] })), false)
  assert.equal(isKnownNonCdRelease(null), false)

  const dir = await mkdtemp(join(tmpdir(), 'shelfworn-old-positives-'))
  const running = tidy(t, dir)
  const music = join(dir, 'music')
  const data = join(dir, 'data')
  const mediaDir = join(data, 'media')

  // 1. Old vinyl positive -> replaced by CD art from release group (single disc).
  await writeAlbum(music, 'Ana/ReplaceMe', LENGTHS.map((seconds, i) => ({ title: TITLES[i], seconds })), { album: 'ReplaceMe' })
  // 2. Old cassette double positive -> replaced by CD disc 1 only -> old cassette disc 2 must be removed.
  await writeAlbum(music, 'Ana/ReplaceDouble', [
    { disc: 1, title: 'D1A', seconds: 120 }, { disc: 1, title: 'D1B', seconds: 140 },
    { disc: 2, title: 'D2A', seconds: 160 }, { disc: 2, title: 'D2B', seconds: 180 }
  ], { album: 'ReplaceDouble' })
  // 3. Old cassette double positive, NO CD art anywhere, old source known Cassette -> BOTH disc 1 and disc 2 removed.
  await writeAlbum(music, 'Ana/RemoveNonCd', [
    { disc: 1, title: 'R1A', seconds: 120 }, { disc: 1, title: 'R1B', seconds: 140 },
    { disc: 2, title: 'R2A', seconds: 160 }, { disc: 2, title: 'R2B', seconds: 180 }
  ], { album: 'RemoveNonCd' })
  // 4. Old CD double positive, NO replacement art found -> old source is CD, so BOTH disc 1 and disc 2 stay.
  await writeAlbum(music, 'Ana/KeepCd', [
    { disc: 1, title: 'K1A', seconds: 120 }, { disc: 1, title: 'K1B', seconds: 140 },
    { disc: 2, title: 'K2A', seconds: 160 }, { disc: 2, title: 'K2B', seconds: 180 }
  ], { album: 'KeepCd' })
  // 5. Old vinyl double positive while service is busy (Away) -> BOTH disc 1 and disc 2 stay untouched.
  await writeAlbum(music, 'Ana/BusyKeep', [
    { disc: 1, title: 'B1A', seconds: 120 }, { disc: 1, title: 'B1B', seconds: 140 },
    { disc: 2, title: 'B2A', seconds: 160 }, { disc: 2, title: 'B2B', seconds: 180 }
  ], { album: 'BusyKeep' })

  const seed = await openLibrary({ data })
  await seed.setFolders([music])
  await seed.setOnline(true)
  while (seed.status().phase !== 'ready') await pause()
  const byTitle = (/** @type {string} */ title) => {
    const a = seed.albums.find((x) => x.title === title)
    assert.ok(a, title)
    return a
  }
  const [aReplace, aReplaceDbl, aRemove, aKeep, aBusy] = ['ReplaceMe', 'ReplaceDouble', 'RemoveNonCd', 'KeepCd', 'BusyKeep'].map(byTitle)

  // MusicBrainz fixtures for each album.
  const rRepOld = release('rep-vinyl', { title: 'ReplaceMe', group: 'g-rep', media: [{ format: '12" Vinyl' }] })
  const rRepCd = release('rep-cd', { title: 'ReplaceMe', group: 'g-rep', media: [{ format: 'CD' }], caa: { artwork: true, count: 4, front: true, back: true } })

  const rDblOld = release('rdbl-tape', { title: 'ReplaceDouble', group: 'g-rdbl', media: [{ format: 'Cassette', trackCount: 2 }, { format: 'Cassette', trackCount: 2 }] })
  const rDblCd = release('rdbl-cd', { title: 'ReplaceDouble', group: 'g-rdbl', media: [{ format: 'CD', trackCount: 2 }, { format: 'CD', trackCount: 2 }], caa: { artwork: true, count: 4, front: true, back: true } })

  const rRemOld = release('rem-tape', { title: 'RemoveNonCd', group: 'g-rem', media: [{ format: 'Cassette', trackCount: 2 }, { format: 'Cassette', trackCount: 2 }] })
  const rRemCdEmpty = release('rem-cd', { title: 'RemoveNonCd', group: 'g-rem', media: [{ format: 'CD', trackCount: 2 }, { format: 'CD', trackCount: 2 }], caa: { artwork: true, count: 1, front: true, back: false } })

  const rKeepOld = release('keep-cd', { title: 'KeepCd', group: 'g-keep', media: [{ format: 'CD', trackCount: 2 }, { format: 'CD', trackCount: 2 }], caa: { artwork: true, count: 4, front: true, back: true } })

  const rBusyOld = release('busy-vinyl', { title: 'BusyKeep', group: 'g-busy', media: [{ format: '12" Vinyl', trackCount: 2 }, { format: '12" Vinyl', trackCount: 2 }] })

  // Seed pre-update saved images and found.json (mediumChecked: true, medium: true, NO mediumVersion).
  const oldVinyl = jpeg(101)
  const oldTape1 = jpeg(102)
  const oldTape2 = jpeg(103)
  const oldCd1 = jpeg(104)
  const oldCd2 = jpeg(105)
  const newCd = jpeg(201)
  const newDblCd1 = jpeg(202)
  await mkdir(mediaDir, { recursive: true })
  await writeFile(join(mediaDir, aReplace.id), oldVinyl)
  await writeFile(join(mediaDir, aReplaceDbl.id), oldTape1)
  await writeFile(join(mediaDir, `${aReplaceDbl.id}.2`), oldTape2)
  await writeFile(join(mediaDir, aRemove.id), oldTape1)
  await writeFile(join(mediaDir, `${aRemove.id}.2`), oldTape2)
  await writeFile(join(mediaDir, aKeep.id), oldCd1)
  await writeFile(join(mediaDir, `${aKeep.id}.2`), oldCd2)
  await writeFile(join(mediaDir, aBusy.id), oldTape1)
  await writeFile(join(mediaDir, `${aBusy.id}.2`), oldTape2)

  const recent = Date.now() - 1000
  /** @param {ReturnType<typeof release>} rel */
  const oldEntry = (rel) => ({
    asked: recent, about: 'legacy', cover: false, mediumChecked: true, medium: true,
    found: { release: rel.id, group: rel['release-group'].id, artist: 'Ana', title: rel.title, year: 1981, tracks: {}, art: [] }
  })
  await writeFile(join(data, 'found.json'), JSON.stringify({
    discs: {
      [aReplace.id]: oldEntry(rRepOld),
      [aReplaceDbl.id]: oldEntry(rDblOld),
      [aRemove.id]: oldEntry(rRemOld),
      [aKeep.id]: oldEntry(rKeepOld),
      [aBusy.id]: oldEntry(rBusyOld)
    }
  }))

  let gateResolve = () => {}
  let startedResolve = () => {}
  const replaceStarted = new Promise((resolve) => { startedResolve = () => resolve(undefined) })
  const replaceGate = new Promise((resolve) => { gateResolve = () => resolve(undefined) })

  const base = fixedNetwork([rRepOld, rRepCd, rDblOld, rDblCd, rRemOld, rRemCdEmpty, rKeepOld, rBusyOld], {
    [rRepCd.id]: { images: [{ types: ['Medium'], image: 'https://archive.org/new-cd.jpg' }], files: { 'https://archive.org/new-cd.jpg': newCd } },
    [rDblCd.id]: { images: [{ types: ['Medium'], comment: 'Disc 1', image: 'https://archive.org/new-d1.jpg' }], files: { 'https://archive.org/new-d1.jpg': newDblCd1 } },
    [rKeepOld.id]: { images: [{ types: ['Front'], image: 'https://archive.org/front.jpg' }] }
  })
  const gatedOnline = createOnline({
    wait: async () => {},
    get: async (input, init) => {
      const url = String(input)
      if (url.includes(rBusyOld['release-group'].id)) throw new Away('service busy')
      if (/release-group=/.test(url)) {
        startedResolve()
        await replaceGate
      }
      return base.get(input, init)
    }
  })

  const library = await openLibrary({ data })
  const stop = running(library.complete(gatedOnline, { wait: () => pause() }))

  // While each is looked at again, what was saved is what is seen.
  await replaceStarted
  assert.deepEqual((await library.discArt(aReplace.id))?.bytes, oldVinyl, 'saved picture stays visible while re-check is in-flight')
  assert.deepEqual((await library.discArt(aReplaceDbl.id, 2))?.bytes, oldTape2)
  assert.deepEqual((await library.discArt(aRemove.id, 1))?.bytes, oldTape1)
  assert.deepEqual((await library.discArt(aKeep.id, 2))?.bytes, oldCd2)
  gateResolve()
  for (let i = 0; i < 400 && library.status().left.art > 1; i++) await pause()
  assert.equal(library.status().left.art, 1, 'only the one whose service is busy is left')

  // 1. Old vinyl gives way to the CD, once.
  assert.deepEqual((await library.discArt(aReplace.id))?.bytes, newCd, 'old vinyl picture is replaced by official CD art')
  const seen = base.urls.length
  await pause(40)
  assert.equal(base.urls.length, seen, 'upgraded positives are not re-checked a second time')

  // 2. The old cassette's disc 2 goes when the new CD art only covers disc 1.
  assert.deepEqual((await library.discArt(aReplaceDbl.id, 1))?.bytes, newDblCd1, 'disc 1 replaced by CD art')
  assert.equal(await library.discArt(aReplaceDbl.id, 2), null, 'old cassette disc 2 removed when new CD art only covers disc 1')

  // 3. A known cassette with no CD art anywhere: both go.
  assert.equal(await library.discArt(aRemove.id, 1), null, 'known non-CD disc 1 removed when no CD art exists')
  assert.equal(await library.discArt(aRemove.id, 2), null, 'known non-CD disc 2 removed when no CD art exists')
  for (let i = 0; i < 1000 && library.albums.find((a) => a.id === aRemove.id)?.hasDiscArt; i++) await pause()
  assert.equal(library.albums.find((a) => a.id === aRemove.id)?.hasDiscArt, false)

  // 4. An old CD with no replacement: both stay.
  assert.deepEqual((await library.discArt(aKeep.id, 1))?.bytes, oldCd1, 'old CD disc 1 is kept when no replacement is found')
  assert.deepEqual((await library.discArt(aKeep.id, 2))?.bytes, oldCd2, 'old CD disc 2 is kept when no replacement is found')
  assert.equal(library.albums.find((a) => a.id === aKeep.id)?.hasDiscArt, true)

  // 5. A busy service and lookups turned off never lose saved pictures (disc 1 or disc 2).
  assert.deepEqual((await library.discArt(aBusy.id, 1))?.bytes, oldTape1, 'busy service never loses saved disc 1')
  assert.deepEqual((await library.discArt(aBusy.id, 2))?.bytes, oldTape2, 'busy service never loses saved disc 2')
  await library.setOnline(false)
  await pause(40)
  await library.setOnline(true)
  assert.deepEqual((await library.discArt(aBusy.id, 1))?.bytes, oldTape1, 'toggling offline never deletes saved disc 1')
  assert.deepEqual((await library.discArt(aBusy.id, 2))?.bytes, oldTape2, 'toggling offline never deletes saved disc 2')
  await stop()
})

test('art saved by the previous lookup stays where the new one finds nothing for it: it may have come from another edition than the matched one', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'shelfworn-second-look-'))
  const running = tidy(t, dir)
  const music = join(dir, 'music')
  const data = join(dir, 'data')
  await writeAlbum(music, 'Ana/SecondLook', [
    { disc: 1, title: 'S1A', seconds: 120 }, { disc: 1, title: 'S1B', seconds: 140 },
    { disc: 2, title: 'S2A', seconds: 160 }, { disc: 2, title: 'S2B', seconds: 180 }
  ], { album: 'SecondLook' })

  const seed = await openLibrary({ data })
  await seed.setFolders([music])
  await seed.setOnline(true)
  while (seed.status().phase !== 'ready') await pause()
  const [album] = seed.albums

  // The matched release is vinyl, but version 2 took its pictures from a CD edition of the group.
  const vinyl = release('second-vinyl', { title: 'SecondLook', group: 'g-second', media: [{ format: '12" Vinyl', trackCount: 2 }, { format: '12" Vinyl', trackCount: 2 }] })
  const cd = release('second-cd', { title: 'SecondLook', group: 'g-second', media: [{ format: 'CD', trackCount: 2 }, { format: 'CD', trackCount: 2 }], caa: { artwork: true, count: 4, front: true, back: true } })
  const [old1, old2, new1] = [jpeg(106), jpeg(107), jpeg(203)]
  await mkdir(join(data, 'media'), { recursive: true })
  await writeFile(join(data, 'media', album.id), old1)
  await writeFile(join(data, 'media', `${album.id}.2`), old2)
  await writeFile(join(data, 'found.json'), JSON.stringify({
    discs: { [album.id]: { asked: Date.now() - 1000, about: 'legacy', cover: false, mediumChecked: true, medium: true, mediumVersion: 2, found: { release: vinyl.id, group: 'g-second', artist: 'Ana', title: 'SecondLook', year: 1981, tracks: {}, art: [] } } }
  }))

  const net = fixedNetwork([vinyl, cd], {
    [cd.id]: { images: [{ types: ['Medium'], comment: 'Disc 1', image: 'https://archive.org/second-d1.jpg' }], files: { 'https://archive.org/second-d1.jpg': new1 } }
  })
  const library = await openLibrary({ data })
  const stop = running(library.complete(net.online, { wait: () => pause() }))
  await waitFound(library, data, (s) => s?.discs?.[album.id]?.mediumVersion === 4)
  await stop()
  assert.deepEqual((await library.discArt(album.id, 1))?.bytes, new1)
  assert.deepEqual((await library.discArt(album.id, 2))?.bytes, old2)
})
