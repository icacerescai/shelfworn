// First start with generated files: each medium alone, plus the empty panel, at both sizes and languages.
//
//   node tools/first-matrix.mjs     leaves the empty panel in shots/first-matrix/
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { openLibrary } from '../server/library/library.mjs'
import { openComics } from '../server/library/comics/shelf.mjs'
import { openPage } from './browser.mjs'
import { flacFile } from './made.mjs'
import { makeComics } from './comics/made.mjs'

/** @type {[string, number, number, boolean][]} */
const SCREENS = [['desktop', 1280, 800, false], ['phone', 393, 780, true]]

const comicFolder = await makeComics()
for (const [screen, width, height, mobile] of SCREENS) {
  for (const language of ['en', 'es']) {
    for (const medium of ['empty', 'comics', 'music']) {
      const root = await mkdtemp(join(tmpdir(), 'shelfworn-matrix-'))
      const music = join(root, 'Music')
      await mkdir(music, { recursive: true })
      await writeFile(join(music, '01.flac'), flacFile({ artist: 'Example', album: 'Paper Moon', title: 'One', number: 1 }))
      const data = join(root, 'data')
      const library = await openLibrary({ data, before: '', find: async () => [] })
      const comics = await openComics({ data })
      const app = await openPage({ width, height, mobile, gpu: false, query: 'light', first: true, library, comics, before: (page) => page.evaluateOnNewDocument((lang) => { try { localStorage.setItem('language', lang) } catch { /* the blank document has no storage */ } }, language) })
      try {
        const { page } = app
        await page.waitForSelector('#music[open]', { timeout: 30000 })
        await page.waitForFunction(() => !/** @type {HTMLButtonElement} */ (document.getElementById('choose')).disabled, { timeout: 30000 })
        if (medium === 'empty') {
          assert.equal(await page.$eval('#done', (e) => /** @type {HTMLButtonElement} */ (e).disabled), true)
          assert.ok(await page.$eval('#to-comics', (e) => e.getClientRects().length > 0), 'comics entry missing')
          const panel = await page.$eval('#music', (e) => ({ scrollable: e.scrollHeight > e.clientHeight, overflow: getComputedStyle(e).overflowY, visible: e.clientHeight }))
          assert.ok(panel.visible > 0 && (!panel.scrollable || ['auto', 'scroll'].includes(panel.overflow)), JSON.stringify(panel))
          await mkdir('shots/first-matrix', { recursive: true })
          await new Promise((resolve) => setTimeout(resolve, 900))
          await page.screenshot({ path: `shots/first-matrix/${screen}-${language}-top.png` })
          await page.$eval('#music', (e) => { e.scrollTop = e.scrollHeight })
          await page.screenshot({ path: `shots/first-matrix/${screen}-${language}-bottom.png` })
        } else if (medium === 'music') {
          await page.type('#path', music)
          await page.keyboard.press('Enter')
          await page.waitForFunction(() => !/** @type {HTMLButtonElement} */ (document.getElementById('done')).disabled)
          await page.click('#done')
          await page.waitForFunction(() => /** @type {any} */ (window).cds?.begun && /** @type {any} */ (window).cds.albums.length === 1 && !/** @type {HTMLDialogElement} */ (document.getElementById('music')).open, { timeout: 60000 })
        } else {
          await page.click('#to-comics')
          await page.waitForSelector('#comics[open] .add input:not([disabled])')
          await page.type('#comics .add input', comicFolder)
          await page.keyboard.press('Enter')
          await page.waitForFunction(() => !/** @type {HTMLButtonElement} */ (document.querySelector('#comics > .row .main')).disabled)
          await page.click('#comics > .row .main')
          await page.waitForFunction(() => document.querySelector('#comics .folders small.wrong')?.textContent && !/** @type {HTMLButtonElement} */ (document.querySelector('#comics > .row .main')).disabled, { timeout: 60000 })
          // Read, with something left out to be told: the panel stays. It is gone on from there, or left with Escape, and
          // then the first panel's own button shows what was read.
          if (language === 'es') {
            await page.keyboard.press('Escape')
            await page.waitForFunction(() => !/** @type {HTMLDialogElement} */ (document.getElementById('comics')).open)
            await page.waitForFunction(() => !/** @type {HTMLButtonElement} */ (document.getElementById('done')).disabled, { timeout: 10000 })
            await page.click('#done')
          } else await page.click('#comics > .row .main')
          await page.waitForFunction(() => /** @type {any} */ (window).cds?.comics?.items.length === 23 && !/** @type {HTMLDialogElement} */ (document.getElementById('music')).open, { timeout: 60000 })
          assert.equal(await page.evaluate(() => /** @type {any} */ (window).cds.collection), 'comics')
        }
        console.log(`ok ${screen} ${language} ${medium}`)
      } catch (error) {
        await mkdir('shots/first-matrix', { recursive: true })
        await app.page.screenshot({ path: `shots/first-matrix/${screen}-${language}-${medium}-failure.png` }).catch(() => {})
        throw error
      } finally {
        await app.close()
        await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
      }
    }
  }
}
