import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readdir, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { openLibrary } from '../server/library/library.mjs'
import { createLrclib } from '../server/library/lrclib.mjs'
import { AGENT, Away } from '../server/library/online.mjs'
import { flacFile } from '../tools/made.mjs'

const pause = () => new Promise((resolve) => setTimeout(resolve, 5))
const SYNCED = '[00:01.00]hello\n[00:05.50]world'
/** Every file under a folder with what says it was touched. @param {string} dir @returns {Promise<string[]>} */
const listing = async (dir) => (await readdir(dir, { withFileTypes: true, recursive: true })).filter((e) => e.isFile()).map((e) => `${e.parentPath}/${e.name}`).sort()
const stamps = async (/** @type {string} */ dir) => Promise.all((await listing(dir)).map(async (f) => `${f} ${(await stat(f)).size} ${(await stat(f)).mtimeMs}`))

/** A collection of one disc, and a LRCLIB that is only a counter. @param {{ tags?: Record<string, string>, sidecar?: string, answer?: () => Promise<import('../server/library/lrclib.mjs').Words | null> }} [how] */
async function made({ tags, sidecar, answer = async () => ({ synced: SYNCED, plain: 'hello\nworld' }) } = {}) {
  const root = await mkdtemp(join(tmpdir(), 'shelfworn-lyrics-'))
  const music = join(root, 'music', 'Ana', 'Hours')
  const data = join(root, 'data')
  await mkdir(music, { recursive: true })
  await writeFile(join(music, '01 Dawn.flac'), flacFile({ artist: 'Ana', album: 'Hours', title: 'Dawn', number: 1, more: tags }, { seconds: 200.4 }))
  if (sidecar) await writeFile(join(music, '01 Dawn.lrc'), sidecar)
  /** @type {import('../server/library/lrclib.mjs').Track[]} */
  const asked = []
  /** @param {{ online?: boolean }} [open] */
  const open = async ({ online = true } = {}) => {
    const library = await openLibrary({ data })
    await library.setFolders([join(root, 'music')])
    await library.setOnline(online)
    library.useLyrics(async (track) => (asked.push(track), answer()))
    while (library.status().phase !== 'ready') await pause()
    return { library, track: library.tracks(library.albums[0].id)[0].id }
  }
  return { root, music: join(root, 'music'), data, asked, open, done: () => rm(root, { recursive: true, force: true }) }
}

test('with the internet option off, nobody is asked for the words; on, a track with none gets its synced ones', async () => {
  const m = await made()
  try {
    const { library, track } = await m.open({ online: false })
    assert.equal(await library.lyrics(track), null)
    assert.equal(m.asked.length, 0, 'nothing went out')
    await library.setOnline(true)
    assert.deepEqual(await library.lyrics(track), { lines: ['hello', 'world'], times: [1, 5.5] })
    assert.deepEqual(m.asked, [{ title: 'Dawn', artist: 'Ana', album: 'Hours', seconds: m.asked[0].seconds }])
    assert.ok(Math.abs(m.asked[0].seconds - 200.4) < 0.5)
  } finally {
    await m.done()
  }
})

test('the words in the files, or beside them, win over those of the internet, and the internet is not even asked', async () => {
  for (const how of [{ tags: { LYRICS: 'plain words of the file' } }, { sidecar: 'plain words beside it' }]) {
    const m = await made(how)
    try {
      const { library, track } = await m.open()
      assert.deepEqual(await library.lyrics(track), { lines: [how.tags ? 'plain words of the file' : 'plain words beside it'], times: null })
      assert.equal(m.asked.length, 0)
    } finally {
      await m.done()
    }
  }
})

test('the second time a track is opened, even after closing the program, the kept words are used', async () => {
  const m = await made()
  try {
    const first = await m.open()
    const got = await first.library.lyrics(first.track)
    assert.deepEqual(await first.library.lyrics(first.track), got)
    const again = await m.open()
    assert.deepEqual(await again.library.lyrics(again.track), got)
    assert.equal(m.asked.length, 1, 'asked once for the three openings')
    await again.library.setOnline(false)
    assert.equal(await again.library.lyrics(again.track), null, 'turned off, what was kept is not used either')
  } finally {
    await m.done()
  }
})

test('a track they have nothing for is not asked about again; one that could not be asked is not remembered as empty', async () => {
  const none = await made({ answer: async () => null })
  try {
    const first = await none.open()
    assert.equal(await first.library.lyrics(first.track), null)
    const again = await none.open()
    assert.equal(await again.library.lyrics(again.track), null)
    assert.equal(none.asked.length, 1)
  } finally {
    await none.done()
  }
  const away = await made({ answer: async () => { throw new Away('no internet') } })
  try {
    const { library, track } = await away.open()
    assert.equal(await library.lyrics(track), null)
    assert.equal(await library.lyrics(track), null)
    assert.equal(away.asked.length, 1, 'and it is left alone for a while')
    assert.deepEqual(await readdir(join(away.data, 'lyrics')).catch(() => []), [])
  } finally {
    await away.done()
  }
})

test('the music folders are only read: not a file is added, changed or touched, and the words are kept in the app folder', async () => {
  const m = await made()
  try {
    const before = await stamps(m.music)
    const { library, track } = await m.open()
    await library.lyrics(track)
    assert.deepEqual(await stamps(m.music), before)
    assert.equal((await listing(join(m.data, 'lyrics'))).length, 1)
  } finally {
    await m.done()
  }
})

test('a track with no name of its own is not asked about', async () => {
  const m = await made({ tags: {} })
  try {
    await rm(join(m.music, 'Ana', 'Hours', '01 Dawn.flac'))
    await writeFile(join(m.music, 'Ana', 'Hours', 'Track 01.flac'), flacFile({ artist: 'Ana', album: 'Hours' }, { seconds: 200 }))
    const { library, track } = await m.open()
    assert.equal(await library.lyrics(track), null)
    assert.equal(m.asked.length, 0)
  } finally {
    await m.done()
  }
})

test('folder and file names without tags are never sent to LRCLIB', async () => {
  const root = await mkdtemp(join(tmpdir(), 'shelfworn-lyrics-untagged-'))
  try {
    const music = join(root, 'music')
    await mkdir(join(music, 'PrivateFolder', 'VoiceMemo'), { recursive: true })
    await writeFile(join(music, 'PrivateFolder', 'VoiceMemo', '01 DoctorNote.flac'), flacFile({}, { seconds: 120 }))
    await mkdir(join(music, 'SecretFolder', 'SecretAlbum'), { recursive: true })
    await writeFile(join(music, 'SecretFolder', 'SecretAlbum', '01 Tagged.flac'), flacFile({ artist: 'Ana', title: 'Dawn' }, { seconds: 200 }))
    /** @type {import('../server/library/lrclib.mjs').Track[]} */
    const asked = []
    const library = await openLibrary({ data: join(root, 'data') })
    await library.setFolders([music])
    await library.setOnline(true)
    library.useLyrics(async (track) => (asked.push(track), null))
    while (library.status().phase !== 'ready') await pause()
    for (const album of library.albums) for (const track of library.tracks(album.id)) await library.lyrics(track.id)
    // Only the tagged track is asked, and without the folder-only album name.
    assert.equal(asked.length, 1)
    assert.deepEqual({ title: asked[0].title, artist: asked[0].artist, album: asked[0].album }, { title: 'Dawn', artist: 'Ana', album: '' })
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

// --- The way out itself ------------------------------------------------------------------------------------

const TRACK = { title: 'Dawn', artist: 'Ana', album: 'Hours (Deluxe)', seconds: 200.4 }
/** @param {Response[]} answers */
function pretend(answers) {
  /** @type {{ url: URL, headers: Record<string, string>, redirect?: string }[]} */
  const sent = []
  /** @type {number[]} */
  const waits = []
  const ask = createLrclib({ wait: async (ms) => void waits.push(ms), get: async (url, init) => (sent.push({ url: new URL(String(url)), headers: /** @type {Record<string, string>} */ (init?.headers), redirect: init?.redirect }), /** @type {Response} */ (answers.shift())) })
  return { ask, sent, waits }
}

test('LRCLIB is asked with the artist, title, album and length, and who asks, and nothing else', async () => {
  const { ask, sent } = pretend([Response.json({ id: 1, trackName: 'Dawn', syncedLyrics: SYNCED, plainLyrics: 'hello\nworld', instrumental: false })])
  assert.deepEqual(await ask(TRACK), { synced: SYNCED, plain: 'hello\nworld' })
  const [{ url, headers, redirect }] = sent
  assert.equal(`${url.origin}${url.pathname}`, 'https://lrclib.net/api/get')
  assert.deepEqual([...url.searchParams].sort(), [['album_name', 'Hours (Deluxe)'], ['artist_name', 'Ana'], ['duration', '200'], ['track_name', 'Dawn']])
  assert.equal(headers['user-agent'], AGENT)
  assert.match(AGENT, /^Shelfworn\/\S+ \( https:\/\/shelfworn\.dev \)$/)
  assert.equal(redirect, 'manual')
})

test('LRCLIB: not found and instrumental are nothing; busy is waited for as it says, then Away; a move is Away', async () => {
  assert.equal(await pretend([new Response(null, { status: 404 })]).ask(TRACK), null)
  assert.equal(await pretend([Response.json({ instrumental: true, plainLyrics: null, syncedLyrics: null })]).ask(TRACK), null)
  const busy = pretend([new Response(null, { status: 429, headers: { 'retry-after': '7' } }), Response.json({ plainLyrics: 'la la' }), Response.json([])])
  assert.deepEqual(await busy.ask(TRACK), { synced: null, plain: 'la la' })
  assert.ok(busy.waits.some((ms) => ms >= 7000 && ms <= 7000 * 1.3 + 1), `waited ${busy.waits}`)
  const always = pretend(Array.from({ length: 9 }, () => new Response(null, { status: 503 })))
  await assert.rejects(always.ask(TRACK), Away)
  await assert.rejects(pretend([new Response(null, { status: 302, headers: { location: 'https://elsewhere.example/' } })]).ask(TRACK), Away)
})

test('LRCLIB: words without times are looked for with them once more, and only the same recording will do', async () => {
  const live = { ...TRACK, title: 'Dawn (Live at the Pier, Leith / May 1975)', seconds: 334 }
  const plain = Response.json({ plainLyrics: 'hello\nworld', syncedLyrics: null })
  const one = { trackName: 'Dawn - Live At The Pier, Leith / May 1975', artistName: 'Ana', duration: 332.77, syncedLyrics: SYNCED }
  const got = async (/** @type {unknown} */ found) => {
    const { ask, sent } = pretend([plain.clone(), Response.json(found)])
    const words = await ask(live)
    assert.deepEqual([sent[1].url.pathname, [...sent[1].url.searchParams.keys()].sort()], ['/api/search', ['artist_name', 'track_name']])
    return words
  }
  assert.deepEqual(await got([one]), { synced: SYNCED, plain: 'hello\nworld' })
  for (const [why, other] of /** @type {[string, object][]} */ ([
    ['the times can be those of the record', { trackName: 'Dawn' }], ['another night', { duration: 338 }], ['somebody else', { artistName: 'Eva' }],
    ['other words', { syncedLyrics: '[00:01.00]hello\n[00:05.50]moon' }], ['no times', { syncedLyrics: null }]
  ])) assert.deepEqual(await got([{ ...one, ...other }]), { synced: null, plain: 'hello\nworld' }, why)
  assert.deepEqual(await got({ not: 'a list' }), { synced: null, plain: 'hello\nworld' })
  const cut = pretend([plain.clone(), new Response(null, { status: 302 })])
  assert.deepEqual(await cut.ask(live), { synced: null, plain: 'hello\nworld', owed: true }, 'the words are there all the same')
})

test('words kept without times are asked about once more, and are there meanwhile', async () => {
  const now = { answer: async () => /** @type {import('../server/library/lrclib.mjs').Words | null} */ ({ synced: null, plain: 'hello\nworld', owed: true }) }
  const m = await made({ answer: () => now.answer() })
  try {
    const { library, track } = await m.open()
    const plain = { lines: ['hello', 'world'], times: null }
    assert.deepEqual(await library.lyrics(track), plain)
    now.answer = async () => { throw new Away('no internet') }
    assert.deepEqual(await library.lyrics(track), plain)
    now.answer = async () => ({ synced: SYNCED, plain: 'hello\nworld' })
    const again = await m.open()
    assert.deepEqual(await again.library.lyrics(again.track), { lines: ['hello', 'world'], times: [1, 5.5] })
    const asked = m.asked.length
    assert.deepEqual(await again.library.lyrics(again.track), { lines: ['hello', 'world'], times: [1, 5.5] })
    assert.equal(m.asked.length, asked)
  } finally {
    await m.done()
  }
})

test('LRCLIB: questions go one after another, each at least 700 ms after the last', async () => {
  let open = 0
  let most = 0
  const times = /** @type {number[]} */ ([])
  const ask = createLrclib({ get: async () => { times.push(performance.now()); most = Math.max(most, ++open); await pause(); open--; return Response.json({ syncedLyrics: '[00:01.00]x' }) } })
  await Promise.all([ask(TRACK), ask({ ...TRACK, title: 'Noon' }), ask({ ...TRACK, title: 'Dusk' })])
  assert.equal(most, 1)
  assert.ok(times[1] - times[0] >= 690 && times[2] - times[1] >= 690, `${times}`)
})

test('turning lookups off aborts in-flight LRCLIB lookup and drops queued ones', async () => {
  const root = await mkdtemp(join(tmpdir(), 'shelfworn-lyrics-cancel-'))
  try {
    const music = join(root, 'music', 'Ana', 'Hours')
    await mkdir(music, { recursive: true })
    await writeFile(join(music, '01 Dawn.flac'), flacFile({ artist: 'Ana', album: 'Hours', title: 'Dawn', number: 1 }, { seconds: 200 }))
    await writeFile(join(music, '02 Noon.flac'), flacFile({ artist: 'Ana', album: 'Hours', title: 'Noon', number: 2 }, { seconds: 210 }))
    let inFlight = () => {}
    const arrived = new Promise((resolve) => { inFlight = () => resolve(undefined) })
    /** @type {string[]} */
    const fetched = []
    let firstAborted = false
    const lrclib = createLrclib({
      wait: async () => {},
      get: async (url, init) => {
        fetched.push(String(url))
        inFlight()
        await new Promise((resolve) => {
          if (init?.signal?.aborted) return resolve(undefined)
          init?.signal?.addEventListener('abort', () => { firstAborted = true; resolve(undefined) }, { once: true })
          setTimeout(resolve, 200)
        })
        if (init?.signal?.aborted) throw new Error('aborted')
        return Response.json({ plainLyrics: 'should not be used' })
      }
    })
    const library = await openLibrary({ data: join(root, 'data') })
    await library.setFolders([join(root, 'music')])
    await library.setOnline(true)
    library.useLyrics(lrclib)
    while (library.status().phase !== 'ready') await pause()
    const [t1, t2] = library.tracks(library.albums[0].id)
    const p1 = library.lyrics(t1.id)
    const p2 = library.lyrics(t2.id)
    await arrived
    await library.setOnline(false)
    const [r1, r2] = await Promise.all([p1, p2])
    assert.equal(r1, null)
    assert.equal(r2, null)
    assert.equal(firstAborted, true, 'in-flight LRCLIB fetch was aborted')
    assert.equal(fetched.length, 1, 'queued second track must never fire after setOnline(false)')
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('a compilation asks LRCLIB for the tagged title without the displayed artist prefix', async () => {
  const root = await mkdtemp(join(tmpdir(), 'shelfworn-compilation-'))
  try {
    const music = join(root, 'music')
    await mkdir(join(music, 'Mix'), { recursive: true })
    for (const [i, artist] of ['Ana', 'Beto'].entries()) {
      await writeFile(join(music, 'Mix', `${i + 1}.flac`), flacFile({ artist, albumArtist: 'Various Artists', album: 'Mix', title: `Song ${i + 1}`, number: i + 1 }))
    }
    const asked = /** @type {import('../server/library/lrclib.mjs').Track[]} */ ([])
    const library = await openLibrary({ data: join(root, 'data') })
    await library.setFolders([music])
    await library.setOnline(true)
    library.useLyrics(async (track) => (asked.push(track), null))
    while (library.status().phase !== 'ready') await pause()
    const tracks = library.tracks(library.albums[0].id)
    assert.match(tracks[0].title, /^Ana /)
    await library.lyrics(tracks[0].id)
    assert.equal(asked[0].artist, 'Ana')
    assert.equal(asked[0].title, 'Song 1')
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
