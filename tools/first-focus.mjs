// Where the keys are when somebody opens it for the first time: on the heading while there is nothing to confirm,
// with no language or picker under Enter, and on «See the collection» once there is something to see.
//
//   node tools/first-focus.mjs
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { openLibrary } from '../server/library/library.mjs'
import { openComics } from '../server/library/comics/shelf.mjs'
import { openPage } from './browser.mjs'
import { flacFile } from './made.mjs'
import { plugPad, pulsePad } from './pad.mjs'
import { addFolder } from './folders.mjs'

/** @type {[string, number, number, boolean][]} */
const SCREENS = [['desktop', 1280, 800, false], ['phone', 393, 780, true]]

for (const [screen, width, height, mobile] of SCREENS) {
  for (const language of ['en', 'es']) {
    const data = await mkdtemp(join(tmpdir(), 'shelfworn-focus-'))
    const library = await openLibrary({ data, before: '', find: async () => [] })
    const comics = await openComics({ data })
    const app = await openPage({ width, height, mobile, gpu: false, query: 'light', first: true, library, comics, before: (page) => page.evaluateOnNewDocument((lang) => { try { localStorage.setItem('language', lang) } catch { /* the blank document has no storage */ } }, language) })
    try {
      await app.page.waitForSelector('#music[open]')
      await app.page.waitForFunction(() => !/** @type {HTMLButtonElement} */ (document.getElementById('choose')).disabled, { timeout: 30000 })
      assert.equal(await app.page.evaluate(() => document.activeElement?.id), 'music-title', `${screen} ${language}: initial focus`)
      // Nothing is pressed there: a box round the title would pass for a field to write in.
      assert.equal(await app.page.$eval('#music-title', (e) => getComputedStyle(e).outlineStyle), 'none', `${screen} ${language}: a box round the heading`)
      assert.equal(await app.page.$eval('#music', (e) => e.getAttribute('aria-labelledby')), 'music-title')
      await app.page.keyboard.press('Enter')
      assert.equal(await app.page.evaluate(() => document.documentElement.lang), language, 'Enter changes language')
      assert.equal(await app.page.$eval('#music', (e) => /** @type {HTMLDialogElement} */ (e).open), true, 'Enter closes the panel')
      await plugPad(app.page, 'Test pad')
      await pulsePad(app.page, 'button', 0)
      await new Promise((resolve) => setTimeout(resolve, 300))
      assert.equal(await app.page.evaluate(() => document.documentElement.lang), language, 'controller accept changes language')
      assert.equal(await app.page.evaluate(() => document.activeElement?.id), 'music-title', 'controller accept moved focus')
      await app.page.keyboard.press('Tab')
      assert.ok(await app.page.evaluate(() => document.activeElement instanceof HTMLButtonElement), 'Tab cannot reach the controls')
      // All that is seen is gone about, and what is folded is not in the way.
      const been = new Set([await app.page.evaluate(() => document.activeElement?.id || document.activeElement?.tagName)])
      for (let n = 0; n < 6; n++) {
        await pulsePad(app.page, 'button', 13)
        been.add(await app.page.evaluate(() => document.activeElement?.id || document.activeElement?.tagName))
      }
      assert.deepEqual(['browse', 'SUMMARY'].filter((e) => !been.has(e)), [], `the controller went to ${[...been]}`)
      console.log(`ok ${screen} ${language}: heading focus, safe Enter, keyboard navigation`)
    } finally {
      await app.close()
      await rm(data, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
    }
  }
}

// A folder is chosen, and what is in it can be seen: the keys go to what shows it, and one press does.
for (const [screen, width, height, mobile] of SCREENS) {
  for (const [language, by] of [['en', 'keyboard'], ['es', 'controller']]) {
    const data = await mkdtemp(join(tmpdir(), 'shelfworn-focus-'))
    const music = join(data, 'Music')
    await mkdir(music)
    await writeFile(join(music, '01.flac'), flacFile({ artist: 'Example', album: 'Paper Moon', title: 'One', number: 1 }))
    const library = await openLibrary({ data: join(data, 'index'), before: '', find: async () => [] })
    const comics = await openComics({ data: join(data, 'index') })
    const app = await openPage({ width, height, mobile, gpu: false, query: 'light', first: true, library, comics, choose: async () => music, before: (page) => page.evaluateOnNewDocument((lang) => { try { localStorage.setItem('language', lang) } catch { /* the blank document has no storage */ } }, language) })
    try {
      const { page } = app
      await addFolder(page, { go: false })
      assert.equal(await page.evaluate(() => document.activeElement?.id), 'done', `${screen} ${language}: focus once there is something to see`)
      if (by === 'keyboard') await page.keyboard.press('Enter')
      else {
        await plugPad(page, 'Test pad')
        void pulsePad(page, 'button', 0).catch(() => {}) // the page starts again before it is let go of
      }
      await page.waitForFunction(() => /** @type {any} */ (window).cds?.begun && /** @type {any} */ (window).cds.albums.length === 1, { timeout: 60000 })
      console.log(`ok ${screen} ${language}: a folder with music, one ${by} press shows it`)
    } finally {
      await app.close()
      await rm(data, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
    }
  }
}
