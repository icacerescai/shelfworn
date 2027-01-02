// node tools/bar-groups.mjs [--gpu] [--shots folder] [--only phone,pc]: the bar has a group at each end, with one same space in both, in the hand and while
// reading. What leaves, and beside it the volumes there are: on the first of a series only the next, on the last only the one before. At the right
// what is done and opened, with the menu last. Nothing lies over anything down to 320 px, in Spanish. And the chapters, which are the first row of the menu.
import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import { openApp, settled, wait } from './comics/app.mjs'
import { makeIllustrated, makeShelves } from './made-shelves.mjs'

const { values } = parseArgs({ options: { gpu: { type: 'boolean' }, shots: { type: 'string' }, only: { type: 'string' } } })
if (values.shots) await mkdir(values.shots, { recursive: true })
const ok = (/** @type {string} */ what) => console.log(`ok  ${what}`)

/** What is pressed in the bar that is seen, from left to right, and what is wrong with where it is. @param {import('puppeteer-core').Page} page @param {boolean} reads */
const measured = (page, reads) => page.evaluate((reads) => {
  const bar = /** @type {HTMLElement} */ (reads ? [...document.querySelectorAll('.reader-bar, .text-reader-bar')].find((e) => e.matches('.shown')) : document.getElementById('close-up'))
  const named = (/** @type {Element} */ e) => ({ 'row-menu': 'menu', 'volume-play': 'music' })[e.id] ?? (e.id.replace('volume-', '') || (/reader-(\w+)/.exec(e.className)?.[1] ?? (e.ariaExpanded ? 'options' : e.textContent ?? '')))
  const all = [...bar.querySelectorAll('button')].filter((e) => e.getClientRects().length && !e.closest('.reader-panel')).map((e) => ({ is: named(e), r: e.getBoundingClientRect() })).sort((a, b) => a.r.left - b.r.left)
  const [names, box, wrong] = [all.map((e) => e.is), bar.getBoundingClientRect(), /** @type {string[]} */ ([])]
  const left = all.filter((e) => ['back', 'before', 'after'].includes(e.is)), right = all.filter((e) => !left.includes(e))
  const gaps = [left, right].flatMap((group) => group.slice(1).map((e, i) => e.r.left - group[i].r.right))
  if (Math.max(...gaps) - Math.min(...gaps) > 1 || Math.min(...gaps) < 3.5 || Math.max(...gaps) > 16.5) wrong.push(`they are ${gaps.map((g) => g.toFixed(1))} px from each other`)
  if (new Set(all.map((e) => Math.round(e.r.top + e.r.height / 2))).size > 1) wrong.push('they are not in one line')
  if (all.some((e) => e.r.left < box.left + 3 || e.r.right > box.right - 3)) wrong.push('one of them is out of the bar')
  if (right[0].r.left - left[left.length - 1].r.right < Math.min(...gaps) - 1) wrong.push('the two groups lie over each other')
  const ends = [all[0].r.left - box.left, box.right - all[all.length - 1].r.right]
  if (Math.abs(ends[0] - ends[1]) > 1) wrong.push(`back is ${ends[0].toFixed(1)} px from the end of the bar, and the menu ${ends[1].toFixed(1)}`)
  return { names, wrong }
}, reads)

for (const way of values.only?.split(',') ?? ['phone', 'pc']) {
  const phone = way === 'phone'
  const [width, height] = phone ? [393, 851] : [1440, 810]
  const app = await openApp({ gpu: values.gpu ? 'integrated' : false, scale: values.gpu ? 2 : 1, width, height, mobile: phone, discs: 3, folders: [await makeShelves(), await makeIllustrated()] })
  const { page } = app
  const until = (/** @type {() => unknown} */ what) => page.waitForFunction(what, { timeout: 40000, polling: 100 })
  const sizes = /** @type {[number, import('../src/words.js').Language][]} */ (phone ? [[393, 'en'], [360, 'es'], [320, 'es'], [320, 'ja']] : [[1440, 'en'], [1440, 'ja']])
  const speak = (/** @type {string} */ to) => page.evaluate((to) => { const { cds } = /** @type {any} */ (window); cds.speak(to); cds.comics.speak() }, to)
  const resize = (/** @type {number} */ to) => page.setViewport({ width: to, height, isMobile: phone, hasTouch: phone, deviceScaleFactor: values.gpu ? 2 : 1 })
  const shown = () => page.$(':is(.reader-bar, .text-reader-bar).shown')
  // With a finger or the mouse: a key would leave its ring on the button it gets to.
  const bring = async () => {
    for (let i = 0; i < 8 && !(await shown()); i++) {
      const [x, y] = [(page.viewport()?.width ?? width) / 2, height * 0.4]
      if (phone) await page.touchscreen.tap(x, y)
      else await page.mouse.click(x, y)
      await wait(500)
    }
    // What is touched in it keeps it.
    await page.evaluate(() => document.querySelector(':is(.reader-bar, .text-reader-bar).shown')?.dispatchEvent(new Event('pointerdown', { bubbles: true })))
    await wait(200)
  }
  async function shot(/** @type {string} */ what, ready = async () => {}) {
    if (!values.shots) return
    for (const theme of ['light', 'dark']) {
      await page.evaluate((to) => /** @type {any} */ (window).cds.theme.set(to), theme)
      await ready()
      await wait(700)
      await ready() // it may have been about to leave
      await page.screenshot({ path: join(/** @type {string} */ (values.shots), `${way}-${what}-${theme}.png`) })
    }
  }
  /** One state of the bar, at each width. @param {string} what @param {boolean} reads @param {string[]} asked */
  async function state(what, reads, asked) {
    const ready = () => (reads ? bring() : page.evaluate(() => void /** @type {any} */ (window).cds.hud.come(20000)))
    for (const [across, language] of sizes) {
      await speak(language)
      if (phone) await resize(across)
      await wait(600)
      await ready()
      assert.deepEqual(await measured(page, reads), { names: asked, wrong: [] }, `${way}, ${what}, ${across} px in ${language}`)
    }
    await speak('en')
    if (phone) await resize(width)
    await wait(500)
    await shot(what, ready)
    ok(`${way}, ${what}: ${asked.join(' ')}`)
  }
  const take = async (/** @type {string} */ series, /** @type {number | null} */ number = null) => {
    await page.evaluate((series, number) => {
      const { cds } = /** @type {any} */ (window)
      const slot = cds.rows.row().findIndex((/** @type {any} */ i) => `${i.volume?.series} ${i.title}`.includes(series) && (number === null || Number(i.volume.number) === number))
      cds.state.scroll = cds.state.goal = slot
      cds.choose(slot)
    }, series, number)
    await until(() => /** @type {any} */ (window).cds.comics.state().out?.phase === 'held')
  }
  const open = async () => {
    await page.evaluate(() => void /** @type {any} */ (window).cds.comics.open())
    await until(() => /** @type {any} */ (window).cds.comics.state().holds === 'reading' && document.querySelector(':is(.reader, .text-reader).open'))
    await wait(500)
  }
  const leave = async () => {
    await page.evaluate(() => /** @type {any} */ (window).cds.comics.reader()?.close())
    await until(() => /** @type {any} */ (window).cds.comics.state().holds === 'hand')
    await page.evaluate(() => /** @type {any} */ (window).cds.comics.back())
    await until(() => !(/** @type {any} */ (window).cds.comics.state().holds))
  }
  /** Music that is on, or none. @param {boolean} on */
  const sounds = (on) => page.evaluate((on) => { const { cds } = /** @type {any} */ (window); Object.assign(cds.now, on ? { trackId: 'made up', albumId: cds.albums[0].id, playing: true } : { trackId: null, albumId: null, playing: false }) }, on)
  /** From the page to the menu, whose first row they are, and to another one. @param {string} what @param {boolean} has */
  async function chapters(what, has) {
    await bring()
    await page.evaluate(() => /** @type {HTMLElement} */ (document.querySelector('.shown .reader-menu')).click())
    await until(() => document.querySelector('#menu[open]'))
    await wait(500)
    const first = () => page.evaluate(() => /** @type {HTMLElement | undefined} */ ([...document.querySelectorAll('#menu .menu-pages button')].find((e) => e.checkVisibility()))?.textContent)
    if (!has) assert.notEqual(await first(), 'Chapters', `${way}: ${what} has no chapters, and the menu offers them`)
    else {
      assert.equal(await first(), 'Chapters', `${way}, ${what}: the first row of the menu`)
      // It is pressed like the one of Settings, and looks it: with its line round it, its sign, its word and the arrow, and on nothing grey. As tall as it asks
      // to be: with a file that could not be opened Settings has a second line, and is drawn taller.
      const [row, settings] = await page.evaluate(() => ['.chapters-btn', '.settings-row'].map((name) => {
        const e = /** @type {HTMLElement} */ (document.querySelector(`#menu ${name}`))
        const [css, word, panel] = [getComputedStyle(e), getComputedStyle(/** @type {Element} */ (e.querySelector(':scope span:not(:has(span))'))), /** @type {HTMLElement} */ (document.getElementById('menu'))]
        const under = []
        for (let up = e.parentElement; up && up !== panel; up = up.parentElement) under.push(getComputedStyle(up).backgroundColor)
        return { line: css.boxShadow, fill: css.backgroundColor, under: under.filter((c) => c !== 'rgba(0, 0, 0, 0)'), round: css.borderRadius, tall: css.minHeight, word: [word.color, word.fontSize, word.fontWeight].join(' '), signs: e.querySelectorAll('svg').length, arrow: e.lastElementChild?.innerHTML }
      }))
      assert.deepEqual(row, settings, `${way}, ${what}: Chapters is not the same row as Settings`)
      // And it is as far from the media over it as from what is under it.
      const [above, below] = await page.evaluate(() => {
        const box = (/** @type {string} */ of) => /** @type {Element} */ ([...document.querySelectorAll(of)].find((e) => e.checkVisibility())).getBoundingClientRect()
        const row = box('#menu .chapters-btn')
        return [row.top - box('#menu .shows button').bottom, box('#menu .menu-pages > section').top - row.bottom]
      })
      assert.ok(below > 3 && Math.abs(above - below) < 1, `${way}, ${what}: Chapters is ${above.toFixed(1)} px from the media over it, and ${below.toFixed(1)} from what is under it`)
      await shot(`${what}-menu`)
      await speak('es')
      assert.equal(await first(), 'Capítulos')
      await speak('en')
      const at = () => page.evaluate(() => { const { place, page } = /** @type {any} */ (window).cds.comics.reader().state(); return `${place} ${page}` })
      const was = await at()
      await page.evaluate(() => /** @type {HTMLElement} */ (document.querySelector('#menu .chapters-btn')).click())
      await wait(400)
      const list = await page.evaluate(() => {
        const panel = /** @type {HTMLElement} */ ([...document.querySelectorAll('.reader-panel')].find((e) => e.checkVisibility()))
        const { top, bottom } = panel.getBoundingClientRect()
        return { menu: /** @type {HTMLDialogElement} */ (document.getElementById('menu')).open, title: panel.querySelector('h2')?.textContent, here: [...panel.querySelectorAll('li button')].map((e) => e.ariaCurrent === 'true'), focus: document.activeElement?.matches('.current'), inside: top >= 0 && bottom <= innerHeight }
      })
      assert.deepEqual(list, { menu: false, title: 'Chapters', here: list.here.map((_, i) => i === 0), focus: true, inside: true }, `${way}, ${what}: the list`)
      await shot(`${what}-chapters`)
      await page.evaluate(() => /** @type {HTMLElement} */ ([...document.querySelectorAll('.reader-panel li button')].filter((e) => e.checkVisibility())[1]).click())
      for (const end = performance.now() + 10000; (await at()) === was && performance.now() < end;) await wait(100)
      assert.notEqual(await at(), was, `${way}, ${what}: another chapter is not gone to`)
      return ok(`${way}, ${what}: its chapters are the first row of the menu, in both languages, and another one is gone to`)
    }
    await page.evaluate(() => /** @type {HTMLDialogElement} */ (document.getElementById('menu')).close())
  }
  try {
    await settled(app)
    await page.waitForFunction(() => /** @type {any} */ (window).cds.comics?.items.length > 20, { timeout: 60000 })
    await page.evaluate(() => { const { cds } = /** @type {any} */ (window); cds.tutorial.skip(); cds.showCollection('all') })
    await until(() => /** @type {any} */ (window).cds.rows.row().some((/** @type {any} */ i) => i.volume))
    await settled(app)
    for (const [number, which, beside] of /** @type {[number, string, string[]][]} */ ([[1, 'first', ['after']], [2, 'middle', ['before', 'after']], [3, 'last', ['before']]])) {
      await sounds(false)
      await take('Salt Lantern', number)
      await state(`${which}-held`, false, ['back', ...beside, 'read', 'menu'])
      if (number === 2) {
        await sounds(true)
        await state(`${which}-held-music`, false, ['back', ...beside, 'music', 'read', 'menu'])
        await open()
        await state(`${which}-music`, true, ['back', ...beside, 'music', 'options', 'menu'])
        await leave()
        await sounds(false)
        await take('Salt Lantern', number)
      }
      await open()
      await state(which, true, ['back', ...beside, 'options', 'menu'])
      if (number === 1) await chapters('a comic', false)
      await leave()
    }
    for (const [title, what] of [['Orchard', 'book'], ['Hills', 'pdf']]) {
      await take(title)
      await state(`${what}-held`, false, ['back', 'read', 'menu'])
      await open()
      await state(what, true, ['back', 'options', 'menu'])
      await chapters(what, true)
      await leave()
    }
  } finally {
    await app.close()
  }
}
