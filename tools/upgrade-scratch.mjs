// Open the same two songs before and after the installer, with what the person had chosen and what had been looked up, then
// move between them by turning the disc in the installed window. Called by upgrade.ps1.
import assert from 'node:assert/strict'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { SECONDS_PER_TURN } from '../src/dj-feel.js'
import { openProgram } from './app.mjs'
import { aroundDisc, discNow } from './hand.mjs'
import { JPEG, wavFile } from './made.mjs'

assert.equal(process.env.GITHUB_ACTIONS, 'true', 'only on a disposable GitHub Actions runner')
assert.ok(process.env.LOCALAPPDATA && process.env.RUNNER_TEMP)
const [program, phase, from] = process.argv.slice(2)
assert.ok(program && (phase === 'after' || (phase === 'before' && from)))
const music = join(process.env.RUNNER_TEMP, 'shelfworn-upgrade-music')
const data = join(process.env.LOCALAPPDATA, 'Shelfworn')
const snapshot = join(process.env.RUNNER_TEMP, 'shelfworn-songs.json')
const seconds = 20
if (phase === 'before') {
  await mkdir(join(music, 'Album'), { recursive: true })
  await writeFile(join(music, 'Album', '01 First.wav'), wavFile(seconds, 220, 48000))
  await writeFile(join(music, 'Album', '02 Second.wav'), wavFile(seconds, 330, 48000))
}
const app = await openProgram({ program, flags: ['--disable-gpu', '--enable-unsafe-swiftshader'] })
const { page } = app
let album = ''
try {
  const config = await page.evaluate(async () => (await fetch('/api/config')).json())
  const candidate = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8')).version
  assert.equal(config.about.version, phase === 'before' ? from : candidate)
  if (phase === 'before') {
    await page.waitForSelector('#music[open]')
    await page.waitForSelector('#choose:enabled')
    await page.type('#path', music)
    await page.keyboard.press('Enter')
    await page.waitForFunction((path) => [...document.querySelectorAll('#folders label')].some((l) => l.textContent?.includes(path)), {}, music)
    await page.evaluate(() => { for (const [what, is] of [['volume', '0.375'], ['language', 'es'], ['order', 'year']]) localStorage.setItem(what, is) })
    await page.click('#done')
  }
  await page.waitForFunction(() => {
    const { cds } = /** @type {any} */ (window)
    return cds?.ready() && !document.getElementById('signature') && cds.state.since > 1
  }, { timeout: 90000 })
  const songs = await page.evaluate(async () => {
    const { cds } = /** @type {any} */ (window)
    const status = await (await fetch('/api/library', { method: 'POST', body: '{}' })).json()
    const album = cds.albums[0]
    const tracks = await (await fetch('/api/tracks/' + album.id)).json()
    return { folder: status.folders[0].path, online: status.online, consent: status.needsOnlineConsent, volume: cds.sound.level, language: localStorage.getItem('language'), order: localStorage.getItem('order'),
      discs: cds.albums.length, album: album.id, ids: tracks.map((/** @type {any} */ t) => t.id) }
  })
  assert.equal(songs.folder.toLowerCase(), music.toLowerCase())
  assert.equal(songs.online, false)
  assert.equal(songs.consent, false)
  assert.equal(songs.volume, 0.375)
  assert.equal(songs.language, 'es')
  assert.equal(songs.order, 'year')
  assert.equal(songs.discs, 1)
  assert.equal(songs.ids.length, 2)
  assert.notEqual(songs.ids[0], songs.ids[1])
  console.log('ok installed', config.about.version, songs)
  album = songs.album
  if (phase === 'before') await writeFile(snapshot, JSON.stringify(songs))
  else {
    assert.deepEqual(songs, JSON.parse(await readFile(snapshot, 'utf8')))
    const kept = await page.evaluate(async () => {
      const { cds } = /** @type {any} */ (window)
      const [disc] = cds.albums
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
      await cds.bringClose(cds.albums[0], { open: 1, opening: true })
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
