// node web/tools/shelf-check.mjs [phone|desk] [--shots]: comes in by the door of web/dist, opens a disc, a comic, a book
// and a PDF, takes a folder of one's own, goes home by the logo and loads the page again. The browser's picker is stood
// in for by a folder of its own store with made-up files.
import assert from 'node:assert/strict'
import { mkdir, readdir } from 'node:fs/promises'
import { join, relative, resolve } from 'node:path'
import { made } from '../mine/made.mjs'
import { visit } from './visit.mjs'

const screens = /** @type {('phone' | 'desk')[]} */ (process.argv.slice(2).filter((a) => a === 'phone' || a === 'desk'))
const shots = process.argv.includes('--shots')
const SLOW = 120000
const folder = await made(8)
const files = (await readdir(folder, { recursive: true, withFileTypes: true })).filter((e) => e.isFile()).map((e) => join(e.parentPath, e.name))
if (shots) await mkdir('shots/shelf', { recursive: true })

let failures = 0
for (const screen of screens.length ? screens : /** @type {const} */ (['desk', 'phone'])) {
  const v = await visit({
    screen, before: async (page) => {
      await page.evaluateOnNewDocument(() => {
        Object.assign(window, { showDirectoryPicker: async () => (await navigator.storage.getDirectory()).getDirectoryHandle('Mine') })
      })
    }
  })
  const { page } = v
  let step = ''
  let n = 0
  const ok = async (/** @type {string} */ what) => {
    console.log(`ok ${screen}: ${what}`)
    if (shots) await page.screenshot({ path: `shots/shelf/${screen}-${++n}-${step}.png` })
  }
  const touch = (/** @type {string} */ what) => (screen === 'phone' ? page.tap(what) : page.click(what))
  const until = (/** @type {string} */ what) => page.waitForFunction(`(({ comics, state, rows, albums }) => ${what})(window.cds)`, { timeout: SLOW })
  const inside = () => page.waitForFunction(() => !document.getElementById('door') && !document.body.classList.contains('outside') && !document.body.classList.contains('arriving') && /** @type {any} */ (window).cds?.shown(), { timeout: SLOW })
  /** Takes out what stands at a place of the shelf. @param {string} of */
  const take = async (of) => {
    await until(`rows.placeOf('${of}') >= 0 && !state.chosen && !state.then`)
    await page.evaluate((of) => { const { cds } = /** @type {any} */ (window); cds.state.goal = cds.state.scroll = cds.rows.placeOf(of); cds.wake() }, of)
    await until('Number.isInteger(state.goal)')
    await v.wait(900)
    await page.evaluate(() => { const { cds } = /** @type {any} */ (window); cds.choose(Math.round(cds.state.goal)) })
  }
  /** Back to the shelf, whatever is out or open. */
  const back = async () => {
    for (let i = 0; i < 6; i++) {
      if (await page.evaluate(() => { const { cds } = /** @type {any} */ (window); return !cds.state.chosen && !cds.state.then && !cds.comics?.state().out && !document.querySelector('.text-reader.open') })) return
      await page.keyboard.press('Escape')
      await v.wait(1500)
    }
    await until('!state.chosen && !state.then && !comics?.state().out')
  }
  try {
    await page.waitForSelector('#enter.ready', { timeout: SLOW })
    step = 'entrar'
    // What is on the shelf as it first shows: the comics and the books land with the discs.
    await page.evaluate(() => {
      new MutationObserver((_, seen) => {
        if (document.body.classList.contains('outside')) return
        Object.assign(window, { landed: /** @type {any} */ (window).cds?.comics?.state().volumes ?? 0 })
        seen.disconnect()
      }).observe(document.body, { attributes: true })
    })
    await touch('#enter')
    await inside()
    assert.ok(Number(await page.evaluate('window.landed')) > 0, 'the shelf landed with discs only')
    await ok('in by the door, with the signature')

    step = 'privacidad'
    const foot = await page.$eval('#privacy', (e) => { const r = e.getBoundingClientRect(); return { shown: getComputedStyle(e).display !== 'none', height: r.height, width: r.width, left: r.left, below: innerHeight - r.bottom } })
    if (screen === 'desk') assert.ok(foot.shown && foot.height >= 44 && foot.width >= 44 && foot.left < 80 && foot.below < 80, `the word at the foot's left: ${JSON.stringify(foot)}`)
    else assert.ok(!foot.shown && (await page.$('#menu .privacy-row[href="/privacy/"]')), 'on a telephone it is in the menu')

    step = 'disco'
    await take('open-goldberg')
    await until("state.chosen?.album.id === 'open-goldberg'")
    await v.wait(1500)
    await ok('a disc is out')
    await back()

    step = 'comic'
    await take('comic:comic-little-nemo')
    await until("comics.state().out?.phase === 'held'")
    await touch('#read')
    await until('comics.state().reader?.ready && !comics.state().reader.moves')
    await ok('a comic is open')
    await back()

    step = 'libro'
    await take('comic:book-don-quijote')
    await until("comics.state().out?.phase === 'held'")
    await touch('#read')
    await page.waitForSelector('.text-reader.open', { timeout: SLOW })
    await v.wait(1500)
    await ok('a book is open')
    await back()

    step = 'pdf'
    await take('comic:book-little-pig')
    await until("comics.state().out?.phase === 'held'")
    await touch('#read')
    await until('comics.state().reader?.ready && !comics.state().reader.moves')
    await ok('a PDF is open')
    await back()

    step = 'carpeta'
    const field = /** @type {import('puppeteer-core').ElementHandle<HTMLInputElement>} */ (await page.evaluateHandle(() => Object.assign(document.createElement('input'), { type: 'file', multiple: true })))
    await field.uploadFile(...files.map((f) => resolve(f)))
    await page.evaluate(async (input, places) => {
      const top = await (await navigator.storage.getDirectory()).getDirectoryHandle('Mine', { create: true })
      for (const [i, file] of [...(input.files ?? [])].entries()) {
        const parts = places[i].split('/')
        let at = top
        for (const part of parts.slice(0, -1)) at = await at.getDirectoryHandle(part, { create: true })
        const out = await (await at.getFileHandle(/** @type {string} */ (parts.at(-1)), { create: true })).createWritable()
        await out.write(file)
        await out.close()
      }
    }, field, files.map((f) => relative(folder, f).replaceAll('\\', '/')))
    await Promise.all([page.waitForNavigation({ timeout: SLOW }), touch('#own')])
    assert.equal(new URL(page.url()).pathname, '/mine/')
    await page.waitForSelector('#app.in', { timeout: SLOW })
    const app = page.frames().find((f) => f.url().endsWith('/app.html'))
    assert.ok(app, 'the app')
    await app.waitForSelector('#more', { visible: true, timeout: SLOW })
    await v.wait(2000)
    // The controls hide when nothing moves: the mouse, or a touch at the bottom edge, brings them back.
    const room = /** @type {{ width: number, height: number }} */ (page.viewport())
    if (screen === 'phone') await page.touchscreen.tap(room.width / 2, room.height - 8)
    else for (const x of [0.4, 0.5]) await page.mouse.move(room.width * x, room.height / 2)
    await v.wait(1200)
    await ok("one's own folder is on the shelf, picked from the front page")
    // One line at the top: the logo, the types and the circles, none over another, and the logo as big as the menu's button.
    // A telephone held upright has no room for the logo: there the way home is in the menu.
    const bar = await app.evaluate(() => ['home', 'media', 'search-button', 'more'].map((id) => { const r = /** @type {Element} */ (document.getElementById(id)).getBoundingClientRect(); return { id, left: r.left, right: r.right, middle: (r.top + r.bottom) / 2, width: r.width } }).filter((r) => r.width))
    assert.ok(bar.every((r, i) => (!i || r.left >= bar[i - 1].right) && Math.abs(r.middle - bar[0].middle) < 1), `the bar: ${JSON.stringify(bar)}`)
    assert.deepEqual(bar.map((r) => r.id), screen === 'phone' ? ['media', 'search-button', 'more'] : ['home', 'media', 'search-button', 'more'])
    if (screen === 'desk') assert.ok(Math.abs(bar[0].width - /** @type {{ width: number }} */ (bar.at(-1)).width) < 1, `the logo and the menu's button: ${JSON.stringify(bar)}`)
    assert.deepEqual(await app.$$eval('#menu .sheet-foot a.row-action', (all) => all.map((a) => a.getAttribute('href'))), ['/#look', '/#download', '/#support', '/privacy/'])

    if (screen === 'phone') {
      await app.$eval('#more', (e) => /** @type {HTMLElement} */ (e).click())
      await v.wait(900)
      const first = await app.$$eval('#menu .sheet-foot > a', (all) => all.filter((e) => e.checkVisibility()).sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top || a.getBoundingClientRect().left - b.getBoundingClientRect().left).map((e) => /** @type {HTMLElement} */ (e).innerText.trim())[0])
      assert.equal(first, 'Home', 'the way home is the first of the pages at the foot of the menu')
      await ok('the way home is in the menu')
    }

    step = 'inicio'
    await Promise.all([page.waitForNavigation({ timeout: SLOW }), app.$eval(screen === 'phone' ? '#menu .sheet-foot a[href="/#look"]' : '#home', (a) => /** @type {HTMLElement} */ (a).click())])
    assert.equal(new URL(page.url()).pathname, '/')
    await inside()
    await ok(`home by the ${screen === 'phone' ? 'menu' : 'logo'}, with no door`)

    step = 'recargar'
    await page.reload()
    await page.waitForSelector('#enter.ready', { timeout: SLOW })
    await v.wait(500)
    await ok('loaded again, the door is back')
    await Promise.all([page.waitForNavigation({ timeout: SLOW }), touch('#enter')])
    assert.equal(new URL(page.url()).pathname, '/mine/')
    await page.waitForSelector('#app.in', { timeout: SLOW })
    await v.wait(2000)
    await ok('and the pink piece goes to the folder that was kept')

    for (const [path, word] of [['/privacy/', 'Privacy'], ['/es/privacy/', 'Privacidad']]) {
      step = word.toLowerCase()
      await page.goto(new URL(path, page.url()).href)
      assert.equal(await page.$eval('h1', (e) => e.textContent), word)
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'wider than the screen')
      // The switch is there, and what is chosen with it stays.
      await page.waitForSelector('#count input', { visible: true, timeout: SLOW })
      const was = await page.$eval('#count input', (e) => /** @type {HTMLInputElement} */ (e).checked)
      await touch('#count input')
      await page.reload()
      await page.waitForSelector('#count input', { visible: true, timeout: SLOW })
      assert.equal(await page.$eval('#count input', (e) => /** @type {HTMLInputElement} */ (e).checked), !was, 'the choice was not kept')
      await ok(`what is counted, ${path}`)
    }

    assert.deepEqual(v.outside, [], 'the page asked somebody else')
    assert.deepEqual(v.errors.filter((e) => !/cloudflareinsights/.test(e)), [], 'the browser complained')
  } catch (error) {
    failures++
    console.error(`FAIL ${screen} at ${step}:`, error, v.errors.slice(0, 8))
    if (shots) await page.screenshot({ path: `shots/shelf/${screen}-fallo-${step}.png` }).catch(() => {})
  } finally {
    await v.close()
  }
}
if (failures) process.exitCode = 1
process.exit()
