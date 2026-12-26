// Where the keys are when somebody opens it for the first time: on the heading while there is nothing to confirm,
// with no language or picker under Enter, and on «Show my collection» once music is found.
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
      console.log(`ok ${screen} ${language}: heading focus, safe Enter, keyboard navigation`)
    } finally {
      await app.close()
      await rm(data, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
    }
  }
}

// Music already on the PC: the keys go to what confirms it, and one press shows it.
for (const [screen, width, height, mobile] of SCREENS) {
  for (const [language, by] of [['en', 'keyboard'], ['es', 'controller']]) {
    const data = await mkdtemp(join(tmpdir(), 'shelfworn-focus-'))
    const music = join(data, 'Music')
    await mkdir(music)
    await writeFile(join(music, '01.flac'), flacFile({ artist: 'Example', album: 'Paper Moon', title: 'One', number: 1 }))
    const library = await openLibrary({ data: join(data, 'index'), before: '', find: async () => [{ path: music, discs: 1, more: false }] })
    const comics = await openComics({ data: join(data, 'index') })
    const app = await openPage({ width, height, mobile, gpu: false, query: 'light', first: true, library, comics, before: (page) => page.evaluateOnNewDocument((lang) => { try { localStorage.setItem('language', lang) } catch { /* the blank document has no storage */ } }, language) })
    try {
      const { page } = app
      await page.waitForFunction(() => document.querySelectorAll('#folders label').length === 1 && !/** @type {HTMLButtonElement} */ (document.getElementById('done')).disabled, { timeout: 30000 })
      assert.equal(await page.evaluate(() => document.activeElement?.id), 'done', `${screen} ${language}: focus once music is found`)
      if (by === 'keyboard') await page.keyboard.press('Enter')
      else {
        await plugPad(page, 'Test pad')
        await pulsePad(page, 'button', 0)
      }
      await page.waitForFunction(() => /** @type {any} */ (window).cds?.begun && /** @type {any} */ (window).cds.albums.length === 1, { timeout: 60000 })
      console.log(`ok ${screen} ${language}: found music, one ${by} press shows it`)
    } finally {
      await app.close()
      await rm(data, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
    }
  }
}

// The comics panel opens over the first one: a controller goes about the one in front, and back goes back from it.
{
  const data = await mkdtemp(join(tmpdir(), 'shelfworn-focus-'))
  const library = await openLibrary({ data, before: '', find: async () => [] })
  const comics = await openComics({ data })
  const app = await openPage({ width: 1280, height: 800, gpu: false, query: 'light', first: true, library, comics })
  try {
    const { page } = app
    const pad = async (/** @type {number} */ button) => {
      await pulsePad(page, 'button', button)
      await new Promise((resolve) => setTimeout(resolve, 300))
    }
    const at = () => page.evaluate(() => ({ inside: Boolean(document.activeElement?.closest('#comics')), says: document.activeElement?.textContent }))
    await page.waitForSelector('#to-comics')
    await plugPad(page, 'Test pad')
    await page.focus('#to-comics')
    await pad(0)
    await page.waitForSelector('#comics[open] .add input:not([disabled])')
    const first = await at()
    assert.ok(first.inside, 'the comics panel does not take the focus')
    await pad(15)
    const next = await at()
    assert.ok(next.inside && next.says !== first.says, `the controller does not move in the comics panel: ${JSON.stringify([first, next])}`)
    await pad(1)
    assert.deepEqual(await page.evaluate(() => [/** @type {HTMLDialogElement} */ (document.getElementById('comics')).open, /** @type {HTMLDialogElement} */ (document.getElementById('music')).open]), [false, true], 'back leaves the wrong panel')
    console.log('ok a controller goes about the comics panel and back from it')
  } finally {
    await app.close()
    await rm(data, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
  }
}
