// A phone-shaped picture of the Android page with a made-up comic, without a screen or sound.
import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { COMICS, openPhone, wait } from './made-phone.mjs'
import { makeComics } from './comics/made.mjs'
import { addFolder, tapFolder } from './folders.mjs'

const comics = await makeComics()
const { page, phone, port, close } = await openPhone({ discs: 2, comics })
try {
  await page.goto(`http://127.0.0.1:${port}/`)
  await tapFolder(page)
  await page.waitForFunction(() => /** @type {any} */ (window).cds?.begun, { timeout: 60000 })
  phone.picks = COMICS
  await addFolder(page)
  await page.evaluate(() => /** @type {any} */ (window).cds.showCollection('comics'))
  await page.waitForFunction(() => { const c = /** @type {any} */ (window).cds; return c.collection === 'comics' && c.shown() && c.comics?.items.length }, { timeout: 60000 })
  await page.evaluate(() => { const c = /** @type {any} */ (window).cds; c.choose(Math.round(c.state.goal)) })
  await page.waitForFunction(() => /** @type {any} */ (window).cds.comics.holds() === 'hand', { timeout: 30000 })
  await page.evaluate(() => /** @type {any} */ (window).cds.comics.open())
  await page.waitForFunction(() => document.body.classList.contains('reading'), { timeout: 30000 })
  await wait(1500)
  await page.evaluate(() => /** @type {HTMLElement} */ (document.querySelector('.reader-menu')).click())
  await page.waitForSelector('#menu[open] .still')
  await wait(800)
  await page.click('#menu .still')
  await page.waitForFunction(() => document.querySelector('#menu .still')?.getAttribute('aria-pressed') === 'true')
  await wait(700)
  await mkdir('shots', { recursive: true })
  await page.screenshot({ path: join('shots', 'reading-do-not-disturb.png') })
} finally {
  await close()
}
