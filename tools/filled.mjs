// What the files do not say, filled in while somebody looks: covers that arrive on their own, the
// names of an open disc, and the switch that turns it off. MusicBrainz is a pretend one.
//
//   node tools/filled.mjs [--gpu] [--shots folder]
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import { openLibrary } from '../server/library/library.mjs'
import { openPage } from './browser.mjs'
import { flacFile } from './made.mjs'

const { values } = parseArgs({ options: { gpu: { type: 'boolean' }, shots: { type: 'string' } } })
const dir = await mkdtemp(join(tmpdir(), 'shelfworn-filled-'))
const wait = (/** @type {number} */ ms) => new Promise((resolve) => setTimeout(resolve, ms))
const step = (/** @type {string} */ text) => console.log(`ok  ${text}`)
const TITLES = ['Morning', 'A Long Walk', 'Rain on Tin', 'The Last Bus']
const DISCS = Array.from({ length: 9 }, (_, i) => ({ title: `Record ${'ABCDEFGHI'[i]}`, artist: `Band ${(i % 3) + 1}`, lengths: TITLES.map((_, t) => 120 + i * 17 + t * 31) }))
for (const { title, artist, lengths } of DISCS) {
  const at = join(dir, 'music', artist, title)
  await mkdir(at, { recursive: true })
  for (const [t, seconds] of lengths.entries()) await writeFile(join(at, `Track 0${t + 1}.flac`), flacFile({}, { seconds }))
}
const gate = { open: false }
const group = (/** @type {typeof DISCS[number]} */ d) => ({ id: d.title, title: d.title, 'first-release-date': '1984', 'artist-credit': [{ name: d.artist }] })
const out = {
  /** @param {string} path @returns {Promise<any>} */
  async ask(path) {
    while (!gate.open) await wait(20)
    await wait(60)
    const text = decodeURIComponent(path)
    const some = DISCS.filter((d) => text.includes(d.title))
    if (path.startsWith('release-group')) return { 'release-groups': some.map(group) }
    const editions = some.map((d) => ({ id: d.title, title: d.title, 'track-count': 4, 'artist-credit': [{ name: d.artist }], 'release-group': group(d), media: [{ tracks: TITLES.map((title, t) => ({ title, length: d.lengths[t] * 1000 })) }] }))
    return path.includes('?inc') ? editions[0] : { releases: editions }
  },
  async picture(/** @type {string[]} */ urls) {
    const i = DISCS.findIndex((d) => urls[0].includes(d.title))
    const file = join(dir, `${i}.jpg`)
    execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', `testsrc2=s=600x600:d=1,hue=h=${i * 40}`, '-frames:v', '1', file], { windowsHide: true })
    return readFile(file)
  }
}
const library = await openLibrary({ data: join(dir, 'data') })
await library.setFolders([join(dir, 'music')])
while (library.status().phase !== 'ready') await wait(20)
const stop = library.complete(out)
const { page, close } = await openPage({ width: 1302, height: 882, gpu: Boolean(values.gpu), library })
const picture = async (/** @type {string} */ name) => void (values.shots && (await page.screenshot({ path: join(values.shots, `${name}.png`) })))
/** @param {string} what @param {number} [ms] */
const until = (what, ms = 30000) => page.waitForFunction(`(() => { const { albums, skins, state, now } = window.cds; return ${what} })()`, { timeout: ms, polling: 100 })
try {
  await page.evaluate(() => /** @type {any} */ (window).cds.freeze(false))
  await until('window.cds.ready()')
  await page.evaluate(() => /** @type {any} */ (window).cds.choose(0))
  await until('state.chosen?.list')
  await page.evaluate(() => /** @type {any} */ (window).cds.toggleLid())
  await wait(2500)
  assert.equal(await page.evaluate(() => /** @type {any} */ (window).cds.state.chosen.list.tracks[0].title), 'Track 01')
  await picture('1-before')
  gate.open = true
  await until('albums.every((a) => a.hasCover) && [...skins.values()].every((s) => s.skin && !s.skin.blind)')
  await until("state.chosen.list.tracks.map((t) => t.title).join() === 'Morning,A Long Walk,Rain on Tin,The Last Bus'")
  await wait(1500)
  await picture('2-after')
  step('the covers and the names of the open disc come while it is looked at, without starting again')
  assert.equal(await page.evaluate(() => document.getElementById('fresh')?.hidden), false)
  await page.evaluate(() => /** @type {any} */ (window).cds.leave())
  await wait(1500)
  await picture('3-row')
  step('a year changes the order, so that is offered and not done')

  await page.evaluate(() => /** @type {HTMLElement} */ (document.querySelector('#settings [data-set=folders]')).click())
  await page.waitForSelector('#music[open]')
  await wait(400)
  await picture('4-switch')
  assert.equal(await page.$eval('#online', (e) => /** @type {HTMLInputElement} */ (e).checked), true)
  await page.click('#online')
  await page.waitForFunction(() => fetch('/api/library', { method: 'POST' }).then((r) => r.json()).then((s) => !s.online))
  await page.keyboard.press('Escape')
  await until('albums.every((a) => !a.hasCover) && [...skins.values()].every((s) => s.skin && !s.skin.blind)')
  assert.equal(library.tracks(library.albums[0].id)[0].title, 'Track 01')
  step('switched off, the collection is as its files say')
} finally {
  stop()
  await close()
  await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
}
process.exit()
