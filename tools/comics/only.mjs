// node tools/comics/only.mjs [phone|pc]: someone with comics and no music: from the first panel to a volume open. One hidden
// Chrome at a time, without the graphics card. Pictures of it, and of the menu, in shots/comics.
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import process from 'node:process'
import { openComics } from '../../server/library/comics/shelf.mjs'
import { openLibrary } from '../../server/library/library.mjs'
import { openPage } from '../browser.mjs'
import { COMICS, openPhone } from '../made-phone.mjs'
import { wait } from './app.mjs'
import { makeComics } from './made.mjs'

/** How many small covers the page keeps for the next start. @returns {Promise<number>} */
const kept = () => new Promise((done) => {
  const ask = indexedDB.open('shelfworn-reader')
  ask.onsuccess = () => {
    const count = ask.result.transaction('smalls').objectStore('smalls').count(IDBKeyRange.bound(['cover', ''], ['cover', '\uffff']))
    count.onsuccess = () => {
      ask.result.close()
      done(count.result)
    }
  }
})
const asked = process.argv.slice(2)
const shots = join(process.cwd(), 'shots', 'comics')
await mkdir(shots, { recursive: true })
for (const where of ['phone', 'pc'].filter((w) => !asked.length || asked.includes(w))) {
  const root = await mkdtemp(join(tmpdir(), 'shelfworn-only-'))
  const place = await makeComics()
  /** @type {string[]} */
  const wrong = []
  const phone = where === 'phone' ? await openPhone({ discs: 0, comics: place }) : null
  const it = phone ?? await openPage({
    width: 1440, height: 810, query: 'light', first: true, gpu: false, library: await openLibrary({ data: join(root, 'data'), before: '', find: async () => [] }), comics: await openComics({ data: join(root, 'data') }),
    before: async (page) => void page.on('pageerror', (e) => wrong.push(String(e)))
  })
  const { page } = it
  try {
    if (phone) await page.goto(`http://127.0.0.1:${phone.port}/`)
    await page.waitForFunction(() => /** @type {HTMLDialogElement} */ (document.getElementById('music')).open, { timeout: 15000 })
    await wait(400)
    await page.screenshot({ path: join(shots, `first-${where}.png`) })
    if (phone) phone.phone.picks = COMICS
    await page.click('#to-comics')
    await page.waitForFunction(() => /** @type {HTMLDialogElement | null} */ (document.getElementById('comics'))?.open && !document.querySelector('#comics .choose[disabled]'))
    if (phone) await page.click('#comics .choose')
    else {
      await page.type('#comics input[type=text], #comics input:not([type])', place)
      await page.keyboard.press('Enter')
    }
    await page.waitForFunction(() => /** @type {HTMLButtonElement | null} */ (document.querySelector('#comics > .row .main'))?.disabled === false, { timeout: 15000 })
    const main = '#comics > .row .main'
    await page.click(main)
    // One file was skipped: the panel stays until that is read, and is asked again.
    await page.waitForFunction(() => document.querySelector('#comics .folders small.wrong')?.textContent && document.querySelector('#comics > .row .main:not([disabled])'), { timeout: 15000 })
    await wait(300)
    await page.screenshot({ path: join(shots, `folders-${where}.png`) })
    await page.click(main)
    await page.waitForFunction(() => /** @type {any} */ (window).cds?.comics?.state().objects > 0 && /** @type {any} */ (window).cds.shown(), { timeout: 30000 })
    await wait(800)
    assert.equal(await page.evaluate(() => /** @type {any} */ (window).cds.collection), 'comics')
    assert.equal(await page.evaluate(() => /** @type {HTMLDialogElement} */ (document.getElementById('music')).open), false)
    await page.screenshot({ path: join(shots, `shelf-${where}.png`) })
    // Those that are not in sight are made too, while nobody touches anything: then every one of them is kept.
    await page.waitForFunction(() => { const s = /** @type {any} */ (window).cds.comics.state(); return s.warm && !s.coming && !s.going && s.settled >= s.volumes }, { timeout: 60000 })
    await wait(500) // the last one is being written
    const had = await page.evaluate(kept)
    await page.reload()
    await page.waitForFunction(() => /** @type {any} */ (window).cds?.comics?.state().objects > 0 && /** @type {any} */ (window).cds.shown(), { timeout: 30000 })
    assert.equal(await page.evaluate(() => /** @type {HTMLDialogElement} */ (document.getElementById('music')).open), false, 'the music is asked for again')
    await wait(1000)
    // A cover is made again only for one that was never near before.
    assert.equal(await page.evaluate(() => /** @type {any} */ (window).cds.comics.state().made), (await page.evaluate(kept)) - had, 'a cover that was kept is made again')
    assert.ok(had > 5, `${had} covers were kept`)
    await page.evaluate(() => document.getElementById('more')?.click())
    await wait(700)
    await page.screenshot({ path: join(shots, `menu-${where}.png`) })
    assert.deepEqual(phone ? /** @type {any} */ (phone).wrong ?? [] : wrong, [])
    console.log(`  ok  ${where}: with comics and no music, from the first panel to the shelf, and again after starting`)
  } catch (e) {
    await page.screenshot({ path: join(shots, `wrong-${where}.png`) })
    process.exitCode = 1
    console.log(where, e, wrong, await page.evaluate(() => JSON.stringify({ state: /** @type {any} */ (window).cds?.comics?.state(), shown: /** @type {any} */ (window).cds?.shown(), begun: /** @type {any} */ (window).cds?.begun, open: document.querySelector('dialog[open]')?.id })).catch(String))
  } finally {
    await it.close()
    await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(() => {})
  }
}
