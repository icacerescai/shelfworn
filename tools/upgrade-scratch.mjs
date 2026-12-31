// Open the same two songs before and after the installer, with what the person had chosen and what had been looked up, then
// move between them by turning the disc in the installed window. Called by upgrade.ps1.
import assert from 'node:assert/strict'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import sharp from 'sharp'
import { SECONDS_PER_TURN } from '../src/dj-feel.js'
import { openProgram } from './app.mjs'
import { aroundDisc, discNow } from './hand.mjs'
import { flacFile, JPEG, wavFile } from './made.mjs'
import { zipOf } from './reader/zip.mjs'
import { writeFolder } from './folders.mjs'
import { opensWhereLeft, readSome, writeReading } from './update-reading.mjs'

assert.equal(process.env.GITHUB_ACTIONS, 'true', 'only on a disposable GitHub Actions runner')
assert.ok(process.env.LOCALAPPDATA && process.env.RUNNER_TEMP)
const [program, phase, from] = process.argv.slice(2)
assert.ok(program && (phase === 'after' || (phase === 'before' && from)))
const music = join(process.env.RUNNER_TEMP, 'shelfworn-upgrade-music')
const data = join(process.env.LOCALAPPDATA, 'Shelfworn')
const snapshot = join(process.env.RUNNER_TEMP, 'shelfworn-songs.json')
const seconds = 20
/** 0.5 is the first of them with comics: their folder, apart from the music's, how worn things look, and what was listened to. And a disc whose cover is inside its song. */
const comics = join(process.env.RUNNER_TEMP, 'shelfworn-upgrade-comics')
const was = phase === 'after' ? JSON.parse(await readFile(snapshot, 'utf8')) : null
const withComics = was ? 'comics' in was : from.startsWith('0.5.')
/** And from 0.5.1 on there are books. */
const withBooks = was ? 'reading' in was : withComics && from !== '0.5.0'
if (phase === 'before') {
  await mkdir(join(music, 'Album'), { recursive: true })
  await writeFile(join(music, 'Album', '01 First.wav'), wavFile(seconds, 220, 48000))
  await writeFile(join(music, 'Album', '02 Second.wav'), wavFile(seconds, 330, 48000))
  if (withComics) {
    const page = await sharp({ create: { width: 400, height: 600, channels: 3, background: '#c8b89a' } }).jpeg().toBuffer()
    await mkdir(comics, { recursive: true })
    await mkdir(join(music, 'Covered'), { recursive: true })
    await writeFile(join(music, 'Covered', '01.flac'), flacFile({ title: 'Covered', artist: 'Upgrade Cover', album: 'Covered', number: 1, year: 2001, picture: page }))
    if (withBooks) await writeReading(comics)
    else await writeFile(join(comics, 'Made Up 01.cbz'), zipOf([['001.jpg', page], ['002.jpg', page], ['003.jpg', page]]))
  }
}
const app = await openProgram({ program, flags: ['--disable-gpu', '--enable-unsafe-swiftshader'] })
const { page } = app
/** @type {import('./update-reading.mjs').Run} */
const inPage = (what, ...args) => page.evaluate(/** @type {any} */ (what), ...args)
let album = ''
/** The comics' folders and what is in them, once they are read, and how worn things are. */
async function comicsRead() {
  for (const end = Date.now() + 60000; Date.now() < end; await new Promise((resolve) => setTimeout(resolve, 250))) {
    const said = await page.evaluate(async () => {
      const { phase, folders, shelf = [] } = await (await fetch('/api/comics', { method: 'POST', body: '{}' })).json()
      return { phase, folders: folders.map((/** @type {any} */ f) => f.path), volumes: shelf.map((/** @type {any} */ v) => ({ id: v.id, series: v.series, number: v.number, pages: v.pages })), worn: JSON.parse(localStorage.getItem('worn') ?? 'null') }
    })
    if (said.phase === 'ready') return { folders: said.folders, volumes: said.volumes, worn: said.worn }
  }
  throw new Error('the comics were not read')
}
try {
  const config = await page.evaluate(async () => (await fetch('/api/config')).json())
  const candidate = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8')).version
  assert.equal(config.about.version, phase === 'before' ? from : candidate)
  if (phase === 'before') {
    await page.waitForSelector('#music[open]')
    await page.waitForSelector('#choose:enabled')
    await writeFolder(page, music)
    await page.evaluate(() => { for (const [what, is] of [['volume', '0.375'], ['language', 'es'], ['order', 'year']]) localStorage.setItem(what, is) })
    if (withComics) await page.evaluate(() => localStorage.setItem('worn', '{"on":true,"level":1}'))
    await page.click('#done')
  }
  await page.waitForFunction(() => {
    const { cds } = /** @type {any} */ (window)
    return cds?.ready() && !document.getElementById('signature') && cds.state.since > 1
  }, { timeout: 90000 })
  if (withComics && phase === 'before') await page.evaluate((folder) => fetch('/api/comics/folders', { method: 'POST', body: JSON.stringify({ folders: [folder] }) }), comics)
  const shelf = withComics ? await comicsRead() : null
  const songs = await page.evaluate(async () => {
    const { cds } = /** @type {any} */ (window)
    const status = await (await fetch('/api/library', { method: 'POST', body: '{}' })).json()
    const album = cds.albums.find((/** @type {any} */ a) => a.title !== 'Covered')
    const tracks = await (await fetch('/api/tracks/' + album.id)).json()
    return { folder: status.folders[0].path, online: status.online, consent: status.needsOnlineConsent, volume: cds.sound.level, language: localStorage.getItem('language'), order: localStorage.getItem('order'),
      discs: cds.albums.length, album: album.id, ids: tracks.map((/** @type {any} */ t) => t.id) }
  })
  if (shelf) {
    // Asked for twice: what an older version knew of it is read again the first time.
    const cover = () => page.evaluate(async () => {
      const { id, hasCover } = /** @type {any} */ (window).cds.albums.find((/** @type {any} */ a) => a.title === 'Covered')
      const answer = await fetch('/api/cover/' + id)
      return { id, hasCover, ok: answer.ok, bytes: (await answer.arrayBuffer()).byteLength }
    })
    const covered = await cover()
    assert.ok(covered.hasCover && covered.ok && covered.bytes > 0, `the cover inside the song: ${JSON.stringify(covered)}`)
    assert.deepEqual(await cover(), covered)
    const listened = await page.evaluate((id, first) => {
      const { uses } = /** @type {any} */ (window).cds
      if (first) uses.listened(id, 77)
      return uses.of(id)
    }, songs.album, phase === 'before')
    assert.equal(listened?.seconds, 77, 'what was listened to')
    Object.assign(songs, { comics: shelf, covered, listened })
    assert.deepEqual(shelf.folders.map((/** @type {string} */ path) => path.toLowerCase()), [comics.toLowerCase()])
    assert.equal(shelf.volumes.length, withBooks ? 2 : 1)
    assert.deepEqual(shelf.worn, { on: true, level: 1 })
  }
  assert.equal(songs.folder.toLowerCase(), music.toLowerCase())
  assert.equal(songs.online, false)
  assert.equal(songs.consent, false)
  assert.equal(songs.volume, 0.375)
  assert.equal(songs.language, 'es')
  assert.equal(songs.order, 'year')
  assert.equal(songs.discs, withComics ? 2 : 1)
  assert.equal(songs.ids.length, 2)
  assert.notEqual(songs.ids[0], songs.ids[1])
  console.log('ok installed', config.about.version, songs)
  album = songs.album
  if (!was) await writeFile(snapshot, JSON.stringify({ ...songs, ...(withBooks ? { reading: await readSome(inPage) } : {}) }))
  else {
    const { reading, ...known } = was
    assert.deepEqual(songs, known)
    const kept = await page.evaluate(async () => {
      const { cds } = /** @type {any} */ (window)
      const disc = cds.albums.find((/** @type {any} */ a) => a.title !== 'Covered')
      return { language: document.documentElement.lang, order: cds.rows.by(), size: cds.zoom.toZ, year: disc.year, cover: (await fetch('/api/cover/' + disc.id)).ok,
        guide: cds.tutorial.active(), asks: document.querySelector('dialog[open]')?.id ?? '' }
    })
    assert.deepEqual(kept, { language: 'es', order: 'year', size: 1, year: 1999, cover: true, guide: false, asks: '' })
    const saved = JSON.parse(await readFile(join(data, 'found.json'), 'utf8')).discs[songs.album]
    assert.equal(saved.medium, true)
    assert.equal(saved.found.year, 1999)
    for (const folder of ['covers', 'media']) assert.deepEqual(await readFile(join(data, folder, songs.album)), JPEG)
    console.log('ok the language, the order, the size and what was looked up are as they were, and no guide is shown')
    await page.evaluate(async () => {
      const { cds } = /** @type {any} */ (window)
      await cds.bringClose(cds.albums.find((/** @type {any} */ a) => a.title !== 'Covered'), { open: 1, opening: true })
      cds.wake()
    })
    await page.waitForFunction(() => /** @type {any} */ (window).cds.placed()[0]?.open === 1)
    const { round } = await aroundDisc(page)
    await page.mouse.move(round[0].x, round[0].y)
    await page.evaluate((album, track) => /** @type {any} */ (window).cds.player.play(album, track), songs.album, songs.ids[1])
    await page.waitForFunction((track) => {
      const { cds } = /** @type {any} */ (window)
      return cds.now.playing && cds.now.trackId === track && cds.player.position().at > 0.2
    }, {}, songs.ids[1])
    await page.mouse.down()
    await page.waitForFunction(() => {
      const p = /** @type {any} */ (window).cds.player.position()
      return p.scratching && p.rate === 0
    })
    const held = await discNow(page)
    const turns = Math.ceil((held.at + 0.2) / SECONDS_PER_TURN)
    const turn = async (/** @type {import('./hand.mjs').Point[]} */ path, /** @type {string} */ track, /** @type {number} */ at) => {
      for (let i = 0; i < turns; i++) for (const { x, y } of path.slice(1)) {
        await page.mouse.move(x, y)
        await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))))
      }
      await page.waitForFunction((id, expected) => {
        const { cds } = /** @type {any} */ (window)
        const p = cds.player.position()
        return p.scratching && cds.now.trackId === id && Math.abs(p.at - expected) < 0.04
      }, {}, track, at)
      console.log('ok still held on', track, await discNow(page))
    }
    await turn(round.toReversed(), songs.ids[0], seconds + held.at - turns * SECONDS_PER_TURN)
    await turn(round, songs.ids[1], held.at)
    await page.mouse.up()
    await page.waitForFunction((at) => {
      const { cds } = /** @type {any} */ (window)
      const p = cds.player.position()
      return cds.now.playing && !p.scratching && p.rate === 1 && p.at > at
    }, {}, held.at)
    console.log('ok playback resumes after scratching back and forth across the track boundary')
    if (reading) {
      await opensWhereLeft(inPage, reading)
      console.log('ok the comic and the book open where they were left')
    }
  }
} finally {
  await app.close()
}
if (phase === 'before') {
  // What lookups had saved, without asking anybody.
  for (const folder of ['covers', 'media']) {
    await mkdir(join(data, folder), { recursive: true })
    await writeFile(join(data, folder, album), JPEG)
  }
  await writeFile(join(data, 'found.json'), JSON.stringify({ discs: { [album]: { asked: Date.now(), about: from, cover: true, mediumChecked: true, medium: true, found: { artist: 'Upgrade Artist', title: 'Upgrade Album', year: 1999, group: 'legacy', release: null, art: [], tracks: {} } } } }))
}
process.exit()
