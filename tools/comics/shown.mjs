// node tools/comics/shown.mjs: a folder of comics is added to a shelf of music and the person asks to see them. The server
// tells of them before it has read them all, and the page's own code for them comes late: the shelf goes to them all the same.
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import process from 'node:process'
import { openComics } from '../../server/library/comics/shelf.mjs'
import { openLibrary } from '../../server/library/library.mjs'
import { openPage } from '../browser.mjs'
import { writeReading } from '../update-reading.mjs'
import { makeMusic, wait } from './app.mjs'

const root = await mkdtemp(join(tmpdir(), 'shelfworn-shown-'))
const [music, reading, data] = ['music', 'reading', 'data'].map((name) => join(root, name))
await makeMusic(music, 6)
await writeReading(reading)
const library = await openLibrary({ data, before: '', find: async () => [] })
await library.setFolders([music])
await library.refresh()
const comics = await openComics({ data })
// As a large folder does: some volumes are there, and it goes on reading for a while.
const status = comics.status
let since = 0
comics.status = /** @returns {ReturnType<typeof status>} */ () => {
  const now = status()
  if (!now.volumes) return now
  since ||= performance.now()
  return now.phase === 'ready' && performance.now() - since < 1500 ? { ...now, phase: 'reading', read: 1, total: 2 } : now
}
const { page, close } = await openPage({ width: 1200, height: 700, gpu: false, query: 'light', library, comics, first: true, choose: async () => reading })
try {
  await page.waitForFunction(() => /** @type {any} */ (window).cds?.begun && /** @type {any} */ (window).cds.shown(), { timeout: 90000 })
  await page.evaluate(() => /** @type {any} */ (window).cds.tutorial.skip())
  await wait(800)
  const cdp = await page.createCDPSession()
  let late = 0
  cdp.on('Fetch.requestPaused', ({ requestId }) => {
    late++
    setTimeout(() => void cdp.send('Fetch.continueRequest', { requestId }).catch(() => {}), 4000)
  })
  await cdp.send('Fetch.enable', { patterns: [{ urlPattern: '*/src/comics.js*' }] })
  await page.click('#more')
  await page.waitForSelector('#menu[open]')
  await wait(500)
  await page.click('#menu .settings-row')
  await page.waitForSelector('#settings[open]')
  await wait(400)
  await page.click('#settings [data-set=comicFolders]')
  await page.waitForFunction(() => !(/** @type {HTMLButtonElement} */ (document.querySelector('#comics .choose')).disabled))
  await page.click('#comics .choose')
  await page.waitForFunction(() => document.querySelectorAll('#comics .folders li').length === 1 && !(/** @type {HTMLButtonElement} */ (document.querySelector('#comics > .row .main')).disabled))
  await page.click('#comics > .row .main')
  await page.waitForFunction(() => document.querySelectorAll('#media:not([hidden]) button:not([hidden])').length === 4, { timeout: 30000 })
  assert.equal(late, 1, 'the code of the comics did not come late: nothing was tried')
  await page.waitForFunction(() => /** @type {any} */ (window).cds.collection === 'comics', { timeout: 10000 }).catch(async () => {
    throw new Error(`the comics are there and the person asked to see them, but the shelf stays on ${await page.evaluate(() => /** @type {any} */ (window).cds.collection)}`)
  })
  console.log('ok  the shelf goes to the comics that were asked for, though their code comes late')
} finally {
  await close()
  await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(() => {})
}
process.exit()
