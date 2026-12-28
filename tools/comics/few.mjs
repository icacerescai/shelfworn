// node tools/comics/few.mjs [menu|few|phone]: what the menu says is shown is what is shown, at once; one, two or three volumes
// stand on the shelf as one, two or three, in the six views; and the first hints on a telephone speak of comics. One hidden
// Chrome at a time, without the graphics card.
import assert from 'node:assert/strict'
import { copyFile, mkdir, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import process from 'node:process'
import { VIEWS } from '../../src/views/index.js'
import { openApp, settled, wait } from './app.mjs'
import { makeComics } from './made.mjs'

const asked = process.argv.slice(2)
const on = (/** @type {string} */ what) => !asked.length || asked.includes(what)
const shots = join(process.cwd(), 'shots', 'few')
await mkdir(shots, { recursive: true })
const root = await mkdtemp(join(tmpdir(), 'shelfworn-few-'))
let bad = 0
/** Each is told by itself: one that fails does not hide the next. @param {string} what @param {() => Promise<unknown>} act */
async function check(what, act) {
  const began = performance.now()
  try {
    await act()
    console.log(`  ok  ${what} (${Math.round(performance.now() - began)} ms)`)
  } catch (error) {
    bad++
    console.log(`  BAD ${what}: ${error instanceof Error ? error.message : error}`)
  }
}
/** A folder with so many volumes of one series. @param {number} n */
async function folderOf(n) {
  const to = join(root, `${n}`, 'Comics', 'Bolt and Biscuit')
  await mkdir(to, { recursive: true })
  for (let i = 1; i <= n; i++) await copyFile(join(await makeComics(), 'Comics', 'Bolt and Biscuit', `Bolt and Biscuit 0${i}.cbz`), join(to, `Bolt and Biscuit 0${i}.cbz`))
  return join(root, `${n}`)
}

/** What the menu says is shown, and the orders it offers. @param {import('puppeteer-core').Page} page */
const said = (page) => page.evaluate(() => ({
  shows: [...document.querySelectorAll('#menu .shows [aria-pressed=true]')].map((e) => /** @type {HTMLElement} */ (e).dataset.key).join(),
  sorts: [...document.querySelectorAll('#menu .order-choice button')].filter((e) => /** @type {HTMLElement} */ (e).offsetParent).map((e) => /** @type {HTMLElement} */ (e).dataset.key).join(),
  shelf: /** @type {any} */ (window).cds.collection
}))
/** Every volume there is in the picture or near it, one by one. @param {import('puppeteer-core').Page} page */
const standing = (page) => page.evaluate(() => /** @type {any} */ (window).cds.placed().map((/** @type {any} */ p) => p.album).filter((/** @type {string} */ id) => id.startsWith('comic:')).sort())

try {
  if (on('menu')) {
    const app = await openApp({ discs: 12 })
    const { page } = app
    await page.waitForFunction(() => /** @type {any} */ (window).cds?.begun && /** @type {any} */ (window).cds.comics?.items.length, { timeout: 30000 })
    await settled(app)
    await page.click('#more')
    await wait(400)
    const [ofDiscs, ofComics] = ['artist,album,year,recent', 'artist,author,year,recent']
    for (const [key, sorts] of /** @type {const} */ ([['comics', ofComics], ['all', ofDiscs], ['music', ofDiscs]])) {
      await check(`menu: with the mouse, Show ${key} is marked at once and stays so, and it is sorted by ${sorts}`, async () => {
        await page.click(`#menu .shows [data-key=${key}]`)
        const at = await said(page)
        assert.deepEqual([at.shows, at.sorts], [key, sorts], 'at once')
        await wait(1200)
        assert.deepEqual(await said(page), { shows: key, sorts, shelf: key }, 'later')
      })
    }
    await check('menu: a change of mind before the shelf has changed is followed', async () => {
      await page.click('#menu .shows [data-key=comics]')
      await page.click('#menu .shows [data-key=all]')
      await wait(1200)
      assert.deepEqual(await said(page), { shows: 'all', sorts: ofDiscs, shelf: 'all' })
    })
    assert.deepEqual(app.wrong, [])
    await app.close()
  }

  if (on('few')) {
    const app = await openApp({ discs: 5, folders: [await folderOf(1)] })
    const { page } = app
    for (const n of [1, 2, 3]) {
      if (n > 1) {
        await app.comics?.setFolders([await folderOf(n)])
        await app.comics?.settled()
        await page.reload()
      }
      await page.waitForFunction((n) => /** @type {any} */ (window).cds?.begun && /** @type {any} */ (window).cds.comics?.items.length === n, { timeout: 30000 }, n)
      await page.evaluate(() => /** @type {any} */ (window).cds.showCollection('comics'))
      await page.waitForFunction(() => /** @type {any} */ (window).cds.collection === 'comics' && !/** @type {any} */ (window).cds.state.then)
      await settled(app)
      for (const { id } of VIEWS) {
        await check(`few: ${n} in ${id}`, async () => {
          await page.evaluate((id) => /** @type {any} */ (window).cds.show(id), id)
          await wait(1100)
          await settled(app)
          if (n !== 2) await page.screenshot({ path: join(shots, `${n}-${id}.png`) })
          assert.equal((await standing(page)).length, n)
        })
      }
      await check(`few: ${n}, seen from as far as it goes, and gone along to both ends`, async () => {
        for (let i = 0; i < 12; i++) await page.keyboard.press('-')
        await wait(700)
        assert.equal((await standing(page)).length, n, 'from far')
        for (const [key, end] of /** @type {const} */ ([['ArrowRight', n - 1], ['ArrowLeft', 0]])) {
          for (let i = 0; i < 5; i++) await page.keyboard.press(key)
          await wait(900)
          assert.equal(Math.abs(await page.evaluate(() => /** @type {any} */ (window).cds.state.goal)), end, key)
        }
        for (const [by, end] of [[400, n - 1], [-400, 0]]) {
          await page.mouse.move(700, 400)
          for (let i = 0; i < 5; i++) await page.mouse.wheel({ deltaY: by })
          await wait(1100)
          assert.equal(Math.abs(await page.evaluate(() => /** @type {any} */ (window).cds.state.scroll)), end, `wheel ${by}`)
        }
        assert.equal((await standing(page)).length, n)
      })
    }
    await check('few: with five discs, all together, each volume is there once', async () => {
      await page.evaluate(() => /** @type {any} */ (window).cds.showCollection('all'))
      await wait(1200)
      await settled(app)
      for (const { id } of VIEWS) {
        await page.evaluate((id) => /** @type {any} */ (window).cds.show(id), id)
        await wait(900)
        const them = await standing(page)
        assert.equal(new Set(them).size, them.length, id)
      }
    })
    await check('few: the discs by themselves go round as they did', async () => {
      await page.evaluate(() => /** @type {any} */ (window).cds.showCollection('music'))
      await wait(1200)
      await settled(app)
      const discs = await page.evaluate(() => /** @type {any} */ (window).cds.placed().length)
      assert.ok(discs > 20, `${discs} cases`)
    })
    assert.deepEqual(app.wrong, [])
    await app.close()
  }

  if (on('phone')) {
    const app = await openApp({ phone: true, discs: 8, folders: [await folderOf(1)] })
    const { page } = app
    const hint = () => page.evaluate(() => (/** @type {HTMLElement} */ (document.getElementById('tutorial')).hidden ? '' : document.querySelector('#tutorial .tut-msg')?.textContent ?? ''))
    await page.waitForFunction(() => /** @type {any} */ (window).cds?.tutorial.active(), { timeout: 15000 })
    await check('phone: with the discs, the first hint is the one it was', async () => assert.equal(await hint(), 'Drag to browse your discs'))
    await page.evaluate(() => {
      const click = (/** @type {string} */ what) => /** @type {HTMLElement} */ (document.querySelector(what)).click()
      ;/** @type {any} */ (window).cds.settings.open('general')
      click('[data-set=comicFolders]')
    })
    await page.waitForFunction(() => !document.querySelector('#comics .choose[disabled]'))
    await page.click('#comics .choose')
    await wait(300)
    await page.click('#comics > .row .main')
    await page.waitForFunction(() => /** @type {any} */ (window).cds.collection === 'comics' && !/** @type {any} */ (window).cds.state.then, { timeout: 15000 })
    await page.evaluate(() => /** @type {HTMLDialogElement} */ (document.getElementById('menu')).close())
    await wait(600)
    await settled(app)
    await check('phone: a single volume stands alone', async () => assert.equal((await standing(page)).length, 1))
    await check('phone: dragged past its ends in every view, it comes back and is still one', async () => {
      const cdp = await page.createCDPSession()
      const send = (/** @type {'touchStart' | 'touchMove' | 'touchEnd'} */ type, /** @type {number[][]} */ points) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map(([x, y], id) => ({ x, y, id })) })
      const step = await page.evaluate(() => /** @type {any} */ (window).cds.tutorial.step())
      for (const { id } of VIEWS) {
        await page.evaluate((id) => /** @type {any} */ (window).cds.show(id), id)
        await wait(500)
        for (const [dx, dy] of [[-22, 0], [22, 0], [0, -30], [0, 30]]) {
          await send('touchStart', [[196, 430]])
          for (let i = 1; i <= 8; i++) {
            await wait(12)
            await send('touchMove', [[196 + dx * i, 430 + dy * i]])
          }
          await send('touchEnd', [])
          await wait(120)
        }
        await wait(1300)
        const at = await page.evaluate(() => ({ goal: Math.abs(/** @type {any} */ (window).cds.state.goal), scroll: Math.abs(/** @type {any} */ (window).cds.state.scroll), side: Math.abs(/** @type {any} */ (window).cds.state.side), holds: /** @type {any} */ (window).cds.comics.state().holds }))
        assert.deepEqual(at, { goal: 0, scroll: 0, side: 0, holds: false }, id)
        assert.equal((await standing(page)).length, 1, id)
      }
      assert.equal(step, 0)
      assert.equal(await page.evaluate(() => /** @type {any} */ (window).cds.tutorial.step()), 1, 'having tried to go along is enough')
      await page.evaluate(() => {
        const { cds } = /** @type {any} */ (window)
        cds.show('skewed')
        cds.tutorial.start({ manual: true, hasDiscs: true, blocked: false })
      })
      await wait(700)
    })
    await check('phone: with the comics the first hints speak of them, in both languages', async () => {
      await page.screenshot({ path: join(shots, 'phone.png') })
      assert.match(await hint(), /comics/)
      await page.evaluate(() => /** @type {any} */ (window).cds.speak('es'))
      assert.match(await hint(), /cómics/)
      await page.evaluate(() => /** @type {any} */ (window).cds.tutorial.done('browse'))
      assert.match(await hint(), /cómic/)
      await page.evaluate(() => /** @type {any} */ (window).cds.speak('en'))
      assert.match(await hint(), /comic/)
      assert.doesNotMatch(await hint(), /disc|case/)
    })
    await check('phone: a volume opened and closed takes the hints to the last one', async () => {
      await page.evaluate(() => /** @type {any} */ (window).cds.choose(0))
      await page.waitForFunction(() => /** @type {any} */ (window).cds.comics.state().out?.phase === 'held', { timeout: 10000 })
      assert.equal(await page.evaluate(() => /** @type {any} */ (window).cds.tutorial.step()), 2)
      assert.doesNotMatch(await hint(), /disc|case|track/)
      await page.evaluate(() => /** @type {any} */ (window).cds.comics.open())
      await page.waitForFunction(() => /** @type {any} */ (window).cds.comics.state().reader?.ready, { timeout: 20000 })
      await wait(500)
      await /** @type {any} */ (app).tellPage({ event: 'back' })
      await page.waitForFunction(() => /** @type {any} */ (window).cds.comics.state().holds === 'hand', { timeout: 10000 })
      await /** @type {any} */ (app).tellPage({ event: 'back' })
      await page.waitForFunction(() => !/** @type {any} */ (window).cds.comics.state().holds, { timeout: 10000 })
      assert.equal(await page.evaluate(() => /** @type {any} */ (window).cds.tutorial.step()), 3)
      assert.doesNotMatch(await hint(), /disc|case/)
    })
    await app.close()
  }
} finally {
  await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(() => {})
}
console.log(bad ? `${bad} bad` : 'all well')
process.exit(bad ? 1 : 0)
