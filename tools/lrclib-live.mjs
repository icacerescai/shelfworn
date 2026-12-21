// The lyrics that come from the internet, as somebody sees them: three real albums with no lyrics of their own,
// asked of the real LRCLIB (so it needs internet), shown in a hidden browser that sounds nothing.
//
//   node tools/lrclib-live.mjs [--shots folder]
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import { openLibrary } from '../server/library/library.mjs'
import { createLrclib } from '../server/library/lrclib.mjs'
import { openPage } from './browser.mjs'
import { flacFile } from './made.mjs'

const { values } = parseArgs({ options: { shots: { type: 'string' } } })
/** Real tracks, with the length they have on the record. */
const ALBUMS = [
  { artist: 'Pink Floyd', album: 'The Dark Side of the Moon', title: 'Time', seconds: 414, at: 80 },
  { artist: 'Queen', album: 'A Night at the Opera', title: 'Bohemian Rhapsody', seconds: 355, at: 100 },
  { artist: 'Radiohead', album: 'Pablo Honey', title: 'Creep', seconds: 239, at: 60 }
]
const wait = (/** @type {number} */ ms) => new Promise((resolve) => setTimeout(resolve, ms))
const dir = await mkdtemp(join(tmpdir(), 'shelfworn-lrclib-'))
for (const { artist, album, title, seconds } of ALBUMS) {
  const at = join(dir, 'music', artist, album)
  await mkdir(at, { recursive: true })
  await writeFile(join(at, `01 ${title}.flac`), flacFile({ artist, album, title, number: 1 }, { seconds }))
}
const library = await openLibrary({ data: join(dir, 'data') })
await library.setFolders([join(dir, 'music')])
await library.setOnline(true)
const real = createLrclib({ get: async (url, init) => {
  const res = await fetch(url, init)
  console.log(`LRCLIB ${res.status} ${decodeURIComponent(String(url).replace(/^.*\?/, ''))}`)
  return res
} })
library.useLyrics(real)
while (library.status().phase !== 'ready') await wait(50)
const { page, close } = await openPage({ width: 1366, height: 768, gpu: false, query: 'light&sharp=0.2', library })
try {
  await page.evaluate(() => {
    const seen = /** @type {any} */ (window)
    seen.at = 0
    seen.cds.player.position = () => ({ at: seen.at, of: 400 })
    seen.cds.freeze(false)
  })
  for (const [i, { artist, album, title, at }] of ALBUMS.entries()) {
    const index = await page.evaluate((album) => /** @type {any} */ (window).cds.albums.findIndex((/** @type {any} */ a) => a.title === album), album)
    assert.ok(index >= 0, `${album} is in the collection`)
    const id = library.albums.find((a) => a.title === album)?.id ?? ''
    const track = library.tracks(id)[0]
    assert.equal(track.title, title)
    await page.evaluate((index) => void /** @type {any} */ (window).cds.choose(index), index)
    await page.waitForFunction(() => /** @type {any} */ (window).cds.state.chosen?.list && /** @type {any} */ (window).cds.state.since > 2, { timeout: 25000 })
    await page.evaluate(async (id, album) => {
      const { cds } = /** @type {any} */ (window)
      Object.assign(cds.now, { playing: true, albumId: album, trackId: id })
      await cds.lyrics.follow(id)
      cds.wake()
    }, track.id, id)
    if (i === 0) await page.keyboard.press('l') // they stay on for the next albums
    await page.evaluate((s) => void (/** @type {any} */ (window).at = s), at)
    await page.waitForFunction(() => /** @type {any} */ (window).cds.state.chosen?.words > 0.99, { timeout: 25000 })
    await wait(800)
    const lit = await page.evaluate(() => {
      const lines = [.../** @type {NodeListOf<HTMLElement>} */ (document.querySelectorAll('#lyrics p'))]
      return lines.reduce((a, b) => (Number(b.style.opacity) > Number(a.style.opacity) ? b : a)).textContent
    })
    const words = await library.lyrics(track.id)
    assert.ok(words?.times && words.lines.length > 5, `${title} has synced lyrics`)
    if (values.shots) await page.screenshot({ path: join(values.shots, `${i + 1}-${artist.replace(/\W+/g, '-')}.png`) })
    console.log(`ok  ${artist}: ${album}: ${title} — ${words.lines.length} synced lines, at ${at}s: “${lit}”`)
    await page.evaluate(() => void /** @type {any} */ (window).cds.leave())
    await wait(900)
  }
} finally {
  await close()
  await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
}
process.exit()
