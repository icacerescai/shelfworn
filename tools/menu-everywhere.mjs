// The button of the menu is on every screen: in its corner on the shelf, in the row at the bottom with something in the hand (a disc,
// shut, open and sounding, a comic, a book), and in the bar of the reader over their pages. It lies over nothing that is looked at, and
// it goes and comes with what it is in. The menu and Settings leave the person
// where they were, also from a page that is being read, one step for each Back, and what is changed there is seen on that page.
// On a telephone Settings stays where it is whatever is chosen, and is there again if Android ended the page under it.
// All made up, off screen. The pictures are left in shots/menu-everywhere/.
//
//   node tools/menu-everywhere.mjs [--only pc|phone|stays]
import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { openApp, wait } from './comics/app.mjs'
import { SEE } from './folders.mjs'
import { openPhone } from './made-phone.mjs'
import { makeShelves } from './made-shelves.mjs'
import { plugPad } from './pad.mjs'

/** @typedef {import('puppeteer-core').Page} Page */
const only = process.argv[2] === '--only' ? process.argv[3] : null
const shots = 'shots/menu-everywhere'
await mkdir(shots, { recursive: true })
const ok = (/** @type {string} */ text) => console.log(`ok: ${text}`)
const [COMIC, BOOK] = ['Salt Lantern', 'Minor Weather']

/** A telephone with discs, comics and books, once its shelf is there. */
async function openMade() {
  const it = await openPhone({ discs: 12, beside: await makeShelves() })
  await it.page.goto(`http://127.0.0.1:${it.port}/`)
  await shelfOf(it.page, true)
  return it
}
/** @param {Page} page @param {boolean} [first] whether its folder is still to be chosen */
async function shelfOf(page, first = false) {
  if (first) {
    await page.waitForSelector('#music[open]', { timeout: 60000 })
    await page.tap('#choose')
    await page.waitForSelector(SEE, { timeout: 90000 })
    await page.tap('#done')
  }
  await page.waitForFunction(() => /** @type {any} */ (window).cds?.begun && /** @type {any} */ (window).cds.shown(), { timeout: 60000 })
  await page.waitForFunction(() => /** @type {any} */ (window).cds.comics?.items.length > 12, { timeout: 60000 })
}

/** Where the person is: what is out, whether it is open, and the page. @param {Page} page */
const place = (page) => page.evaluate(() => {
  const { cds } = /** @type {any} */ (window)
  const comics = cds.comics?.state()
  const { chosen } = cds.state
  return JSON.stringify({ disc: chosen?.album.id ?? null, open: chosen?.opening ?? null, holds: comics?.holds ?? null, page: comics?.reader?.page ?? null, chapter: comics?.reader?.place ?? null })
})
const open = (/** @type {Page} */ page) => page.evaluate(() => [...document.querySelectorAll('dialog[open]')].map((e) => e.id).join())
/** The button, where a finger would find it: which of the three, whether it is in line with Back, at the other end of the bar, and whether it lies over what is out. @param {Page} page */
const button = (page) => page.evaluate(() => {
  const seen = (/** @type {Element} */ e) => e.checkVisibility({ visibilityProperty: true, opacityProperty: true })
  const all = /** @type {HTMLElement[]} */ ([...document.querySelectorAll('#more, #row-menu, .reader-menu')]).filter(seen)
  const [it] = all
  if (!it) return { there: false, x: 0, y: 0, which: '', alone: true, row: true, over: false }
  const { left, top, width, height, bottom, right } = it.getBoundingClientRect()
  const [x, y] = [left + width / 2, top + height / 2]
  const row = [...document.querySelectorAll('#back')].filter((e) => it.id === 'row-menu' && seen(e)).every((e) => {
    const r = e.getBoundingClientRect()
    return Math.abs(r.top - top) < 1 && Math.abs(r.bottom - bottom) < 1
  })
  const { cds } = /** @type {any} */ (window)
  const out = it.id === 'row-menu' ? cds.placed()[cds.state.chosen ? 0 : cds.slots().findIndex((/** @type {number} */ slot) => cds.comics?.isOut(slot))] : null
  const over = Boolean(out) && [[left, top], [right, top], [x, y], [left, bottom], [right, bottom]].some(([x, y]) => cds.stage.covers(out, x, y))
  const drawn = it.querySelector('svg')?.getBoundingClientRect().width ?? 0
  return { there: it.contains(document.elementFromPoint(x, y)) && drawn >= 14 && Math.abs(width - height) <= 4, x: Math.round(x), y: Math.round(y), which: it.id || 'reader', alone: all.length === 1, row, over }
})

/** @param {'pc' | 'phone'} where */
async function everywhere(where) {
  const phone = where === 'phone'
  const it = phone ? await openMade() : await openApp({ discs: 12, playable: true, folders: [await makeShelves()] })
  const { page, wrong } = it
  const until = (/** @type {string} */ what, /** @type {string} */ name, ms = 20000) => page.waitForFunction(what, { polling: 40, timeout: ms }).catch(async () => assert.fail(`${where}: ${name}: ${await place(page)}, open: ${await open(page)}`))
  const back = () => ('tellPage' in it ? it.tellPage({ event: 'back' }) : page.keyboard.press('Escape'))
  try {
    if (!phone) await shelfOf(page)
    await page.evaluate(() => {
      const { cds } = /** @type {any} */ (window)
      cds.tutorial.skip()
      if (cds.collection !== 'all') cds.showCollection('all')
    })
    await until("window.cds.collection === 'all' && !window.cds.state.then", 'the shelf does not show all')
    const { width, height } = /** @type {{ width: number, height: number }} */ (page.viewport())
    let side = 0
    /** As a person brings it: a mouse that moves, or a finger in the middle of a page and at the foot of the shelf. */
    const bring = async (/** @type {boolean} */ reading) => {
      if (phone) return reading ? page.touchscreen.tap(width / 2, height * 0.45) : page.touchscreen.tap(width / 2, height - 6) // higher up there can be a case, and it would come out
      if (reading) return page.mouse.click(width / 2, height * 0.45)
      side = side ? 0 : 60
      await page.mouse.move(width * 0.2 + side, height * 0.5)
      await page.mouse.move(width * 0.2 + side + 30, height * 0.5, { steps: 4 })
    }
    /** @param {string} name @param {boolean} [reading] */
    async function has(name, reading = false) {
      const was = await place(page)
      const seen = async () => {
        let got = await button(page)
        for (let i = 0; i < 4 && !got.there; i++) {
          await bring(reading)
          await wait(500)
          got = await button(page)
        }
        return got
      }
      let got = await seen()
      assert.ok(got.there, `${where}, ${name}: there is no button of the menu: ${JSON.stringify(got)}`)
      assert.deepEqual([got.which, got.alone, got.row, got.over], [reading ? 'reader' : name === 'the shelf' ? 'more' : 'row-menu', true, true, false], `${where}, ${name}: it is not where it should: ${JSON.stringify(got)}`)
      await page.screenshot({ path: `${shots}/${where}-${name.replaceAll(' ', '-')}.png` })
      // On a slow machine it can go by itself between the look and the press: then the press was not on it, and is given again. One that was on it has to open the menu.
      for (let on = false, i = 0; !on && i < 4; i++) {
        got = await seen()
        await page.evaluate(() => {
          const w = /** @type {any} */ (window)
          w.pressedOn = null
          addEventListener('click', (e) => { w.pressedOn = /** @type {Element} */ (e.target).closest('#more, #row-menu, .reader-menu') !== null }, { capture: true, once: true })
        })
        if (phone) await page.touchscreen.tap(got.x, got.y)
        else await page.mouse.click(got.x, got.y)
        await wait(400)
        on = await page.evaluate(() => /** @type {any} */ (window).pressedOn === true)
        if (!on) console.log(`${where}, ${name}: the press was not on the button`)
      }
      await until("document.querySelector('#menu[open]')", `${name}: it does not open the menu`)
      await wait(250)
      await back()
      await until("!document.querySelector('dialog[open]')", `${name}: the menu does not close`)
      await wait(150)
      assert.equal(await place(page), was, `${where}, ${name}: the menu left the person somewhere else`)
      ok(`${where}, ${name}: the menu is there, and leaves all as it was`)
    }
    /**
     * The room between the letters of the tabs and the first box is the room between the last box and the buttons, as it
     * is seen: from the foot of the letters, and to the edge of a button, not to what a finger is given.
     */
    async function even() {
      await page.keyboard.press('o')
      await until("document.querySelector('#menu[open]')", 'O does not open the menu')
      await wait(600)
      const got = await page.evaluate(() => {
        const menu = /** @type {HTMLElement} */ (document.querySelector('#menu'))
        const seen = (/** @type {string} */ of) => /** @type {HTMLElement[]} */ ([...menu.querySelectorAll(of)]).filter((e) => e.checkVisibility())
        const word = /** @type {Element} */ (menu.querySelector('.shows button[aria-pressed="true"] span'))
        // A thing of no size that stands on the line the letters stand on.
        const foot = Object.assign(document.createElement('i'), { style: 'display: inline-block; width: 0; height: 0' })
        word.append(foot)
        const baseline = foot.getBoundingClientRect().bottom
        foot.remove()
        const list = /** @type {HTMLElement} */ (menu.querySelector('.menu-pages'))
        // The views are on the pill at the foot of the shelf.
        const again = seen('.view-block').length
        const boxes = seen('.menu-pages > section')
        list.scrollTop = 0
        const top = boxes[0].getBoundingClientRect().top - baseline
        list.scrollTop = list.scrollHeight
        const bottom = seen('.sheet-foot button')[0].getBoundingClientRect().top - /** @type {Element} */ (boxes.at(-1)).getBoundingClientRect().bottom
        list.scrollTop = 0
        return { top, bottom, tab: /** @type {Element} */ (word.parentElement).getBoundingClientRect().height, again }
      })
      await page.screenshot({ path: `${shots}/${where}-menu-gaps.png` })
      console.log(`${where}: from the letters of the tabs to the first box ${got.top.toFixed(1)} px, from the last box to the buttons ${got.bottom.toFixed(1)} px`)
      assert.equal(got.again, 0, `${where}: the views are in the menu again`)
      assert.ok(Math.abs(got.top - got.bottom) <= 1.5, `${where}: the two gaps of the menu differ: ${JSON.stringify(got)}`)
      if (phone) assert.ok(got.tab >= 44, `${where}: a tab is ${got.tab} px high`)
      await back()
      await until("!document.querySelector('dialog[open]')", 'the menu does not close')
      await wait(200)
    }
    /** What is over the shelf leaves and returns whole, a button with its glass, also where each picture takes longer than the button does. */
    async function together() {
      const glass = () => page.evaluate(() => /** @type {any} */ (window).cds.glass.draw())
      const clear = () => page.evaluate(() => Number(getComputedStyle(/** @type {HTMLElement} */ (document.getElementById('more'))).opacity))
      /** @param {string} what is pressed */
      const late = async (what) => {
        await page.evaluate(async (what) => {
          /** @type {HTMLElement} */ (document.querySelector(what)).click()
          for (let i = 0; i < 5; i++) await new Promise((next) => requestAnimationFrame(() => {
            for (const from = performance.now(); performance.now() - from < 500;);
            next(null)
          }))
        }, what)
        await wait(1200)
      }
      await page.evaluate(() => /** @type {any} */ (window).cds.hud.come(3000))
      await wait(1200)
      const before = await glass()
      assert.ok(before > 0 && await clear() === 1, `${where}: there is no glass over the shelf`)
      await late('#more')
      assert.deepEqual([await clear(), await glass()], [0, 0], `${where}: the glass stays where a button left`)
      await late('#menu .look-btn')
      assert.deepEqual([await clear(), await glass()], [0, 0], `${where}: the glass comes back with the theme`)
      await late('#menu .look-btn')
      await back()
      await until("!document.querySelector('dialog[open]')", 'the menu does not close')
      await page.evaluate(() => /** @type {any} */ (window).cds.hud.come(3000))
      await wait(1200)
      assert.deepEqual([await clear(), await glass()], [1, before], `${where}: not all of it returns`)
      ok(`${where}: what is over the shelf leaves and returns with its glass`)
    }
    /** Light and dark from the menu, with one press: it is seen at once, the menu stays, and nothing else moves. @param {string} name @param {boolean} [again] whether the page is opened again in between, to see that it is kept */
    async function turns(name, again = false) {
      const was = await place(page)
      const how = () => page.evaluate(() => {
        const b = /** @type {HTMLElement} */ (document.querySelector('#menu .look-btn'))
        const options = [...document.querySelectorAll('.reader-panel input')].map((e) => /** @type {HTMLInputElement} */ (e).value)
        return { light: document.documentElement.dataset.theme === 'light', says: b.textContent, ground: getComputedStyle(/** @type {HTMLElement} */ (document.getElementById('menu'))).backgroundColor, kept: localStorage.getItem('theme'), options: options.join() }
      })
      const comes = async () => {
        await page.keyboard.press('o')
        await until("document.querySelector('#menu[open]')", `${name}: O does not open the menu`)
        await wait(400)
      }
      const press = async () => {
        const it = /** @type {import('puppeteer-core').ElementHandle<HTMLElement>} */ (await page.$('#menu .look-btn'))
        if (phone) await it.tap()
        else {
          await it.focus()
          await page.keyboard.press('Enter')
        }
        await wait(400)
        assert.equal(await open(page), 'menu', `${where}, ${name}: the menu closes with the theme`)
      }
      await comes()
      const before = await how()
      await press()
      let after = await how()
      assert.deepEqual([before.says, after.says], before.light ? ['Dark mode', 'Light mode'] : ['Light mode', 'Dark mode'], `${where}, ${name}: it does not say what a press gives`)
      assert.deepEqual([after.light, after.kept, after.options], [!before.light, before.light ? 'dark' : 'light', before.options], `${where}, ${name}: what a press does`)
      assert.notEqual(after.ground, before.ground, `${where}, ${name}: the change is not seen`)
      await page.screenshot({ path: `${shots}/${where}-${name.replaceAll(' ', '-')}-light.png` })
      if (again) {
        await page.reload()
        await shelfOf(page)
        await wait(500)
        await comes()
        after = await how()
        assert.deepEqual([after.light, after.says], [!before.light, before.says === 'Dark mode' ? 'Light mode' : 'Dark mode'], `${where}, ${name}: it is not kept`)
      }
      await press()
      assert.equal((await how()).light, before.light, `${where}, ${name}: it does not turn back`)
      await page.screenshot({ path: `${shots}/${where}-${name.replaceAll(' ', '-')}-dark.png` })
      await back()
      await until("!document.querySelector('dialog[open]')", `${name}: the menu does not close`)
      await wait(150)
      assert.equal(await place(page), was, `${where}, ${name}: the theme left the person somewhere else`)
      ok(`${where}, ${name}: light and dark from the menu${again ? ', and it is kept' : ''}`)
    }
    const goes = (/** @type {string} */ name) => until("![...document.querySelectorAll('#more, #row-menu, .reader-menu')].some((e) => e.checkVisibility({ visibilityProperty: true, opacityProperty: true }))", `${name}: the button never goes`)

    await has('the shelf')
    await even()
    await turns('the shelf', true)
    await together()
    await page.evaluate(() => {
      const { cds } = /** @type {any} */ (window)
      const at = cds.rows.row().findIndex((/** @type {any} */ a) => !a.volume)
      cds.state.goal = cds.state.scroll = at
      cds.choose(at)
    })
    await until('window.cds.state.chosen && window.cds.state.near > 0.99', 'a disc does not come to the hand')
    await has('a disc shut')
    if (!phone) await page.mouse.move(width * 0.2, height * 0.6)
    await goes('a disc shut')
    await page.evaluate(() => /** @type {any} */ (window).cds.toggleLid())
    await until('window.cds.state.chosen.open > 0.99', 'its lid does not open')
    await has('a disc open')
    await turns('a disc open')
    await page.evaluate(() => document.getElementById('play')?.click())
    await until('window.cds.now.playing', 'it does not sound')
    await has('a disc that sounds')
    await page.evaluate(() => { /** @type {any} */ (window).cds.leave() })
    await until('!window.cds.state.chosen && window.cds.state.near < 0.01 && !window.cds.state.back.length', 'the disc does not go back')

    for (const [kind, title] of [['a comic', COMIC], ['a book', BOOK]]) {
      await page.evaluate((title) => {
        const { cds } = /** @type {any} */ (window)
        const at = cds.rows.row().findIndex((/** @type {any} */ a) => a.volume && `${a.title} ${a.artist}`.includes(title))
        cds.state.goal = cds.state.scroll = at
        cds.choose(at)
      }, title)
      await until("window.cds.comics.holds() === 'hand'", `${kind} does not come to the hand`)
      await wait(700)
      await has(`${kind} in the hand`)
      await page.evaluate(() => /** @type {any} */ (window).cds.comics.open())
      await until("document.querySelector('.reader.open, .text-reader.open')", `${kind} does not open`, 40000)
      await wait(700)
      await page.keyboard.press('ArrowRight')
      await wait(900)
      assert.equal((await button(page)).there, false, `${where}, ${kind}: a page turned by a key brings the button over it`)
      await has(`${kind} being read`, true)
      await turns(`${kind} being read`)
      if (phone) await fits(kind)
      await options(kind)
      if (!phone) await page.mouse.move(width * 0.2, height * 0.3) // on the bar, a mouse holds it
      await goes(`${kind} being read`)
      if (kind === 'a comic' ? !phone : phone) await settingsOver(kind)
      if (!phone && kind === 'a comic') await byPad()
      await page.evaluate(() => /** @type {any} */ (window).cds.comics.back())
      if (await page.evaluate(() => /** @type {any} */ (window).cds.comics.holds() === 'reading' && document.body.classList.contains('reading'))) await page.evaluate(() => /** @type {any} */ (window).cds.comics.back())
      await until("!['reading', 'moving'].includes(window.cds.comics.holds())", `${kind} does not close`)
      if (await page.evaluate(() => /** @type {any} */ (window).cds.comics.holds() === 'hand')) await wait(1200) // in the hand it learns the pages it was left at: a book of text has none to be asked for
      await page.evaluate(() => { const { comics } = /** @type {any} */ (window).cds; if (comics.holds() === 'hand') comics.back() })
      await until('!window.cds.comics.holds() && !window.cds.comics.outAt().length', `${kind} does not go back`)
    }

    /** On a narrow telephone, in both languages, the bar has no line more than it had, and nothing of it is out. @param {string} kind */
    async function fits(kind) {
      for (const [across, language] of /** @type {const} */ ([[393, 'es'], [360, 'es'], [360, 'en']])) {
        await page.evaluate((to) => { const { cds } = /** @type {any} */ (window); cds.speak(to); cds.comics.speak() }, language)
        await page.setViewport({ width: across, height, isMobile: true, hasTouch: true })
        await wait(500)
        for (let i = 0; i < 3 && !(await button(page)).there; i++) {
          await page.touchscreen.tap(across / 2, height * 0.45)
          await wait(400)
        }
        const got = await page.evaluate(() => {
          const line = /** @type {HTMLElement} */ (document.querySelector('.reader-bar .reader-line, .text-reader-bar .reader-line'))
          const bar = /** @type {HTMLElement} */ (line.parentElement).getBoundingClientRect()
          const all = [...line.children].filter((e) => e.checkVisibility()).map((e) => ({ of: e.className || e.tagName, says: e.textContent, ...e.getBoundingClientRect().toJSON() }))
          const names = [...line.children].filter((e) => e.tagName === 'BUTTON' && e.checkVisibility()).map((e) => e.ariaLabel || e.textContent)
          return { names, rows: new Set(all.map((r) => Math.round(r.y + r.height / 2))).size, out: all.filter((r) => r.left < bar.left || r.right > bar.right).map((r) => r.says || r.of) }
        })
        await page.screenshot({ path: `${shots}/${where}-${kind.replaceAll(' ', '-')}-bar-${language}-${across}.png` })
        const spanish = language === 'es'
        const [{ names, ...room }, book] = [got, kind !== 'a comic']
        assert.deepEqual(names.map((name) => name.split('. ')[0]), [
          spanish ? 'Cerrar' : 'Close', ...(book ? [] : [spanish ? 'Tomo siguiente' : 'Next volume']), spanish ? 'Pausar la música' : 'Pause the music', ...(book ? [spanish ? 'Capítulos' : 'Chapters'] : []), spanish ? 'Opciones de lectura' : 'Reading options',
          spanish ? 'Menú' : 'Menu'
        ], `${where}, ${kind}: what the bar has in ${language}`)
        assert.deepEqual(room, { rows: 2, out: [] }, `${where}, ${kind}: the bar at ${across} px in ${language}`)
      }
      // All a bar can have at once: this book has none beside it, so their buttons are put in.
      if (kind === 'a book') for (const across of [393, 375, 360, 320]) {
        await page.setViewport({ width: across, height, isMobile: true, hasTouch: true })
        await wait(500)
        const full = await page.evaluate(() => {
          const line = /** @type {HTMLElement} */ (document.querySelector('.text-reader-bar .reader-line'))
          const back = /** @type {HTMLElement} */ (line.querySelector('.reader-back'))
          const beside = ['reader-before', 'reader-after'].map((name) => Object.assign(/** @type {HTMLElement} */ (back.cloneNode(true)), { className: name }))
          back.after(...beside)
          const all = [...line.querySelectorAll('button')].filter((e) => e.getClientRects().length).map((e) => e.getBoundingClientRect())
          for (const e of beside) e.remove()
          return { buttons: all.length, rows: new Set(all.map((r) => Math.round(r.y + r.height / 2))).size, over: all.slice(1).filter((r, i) => r.left < all[i].right - 0.5).length }
        })
        assert.deepEqual(full, { buttons: 7, rows: 1, over: 0 }, `${where}: the fullest bar of a book at ${across} px`)
      }
      await page.evaluate(() => { const { cds } = /** @type {any} */ (window); cds.speak('en'); cds.comics.speak() })
      await page.setViewport({ width, height, isMobile: true, hasTouch: true })
      await wait(500)
      ok(`${where}, ${kind}: the bar fits in both languages, down to 360 px`)
    }
    /** The button of the reading options: the same name and the same end of the panel in a comic and in a book, where only the chapters come before it. @param {string} kind */
    async function options(kind) {
      // The bar goes by itself after a while, and what is out of sight cannot take the focus.
      for (let i = 0; i < 4 && !(await button(page)).there; i++) {
        await bring(true)
        await wait(500)
      }
      const got = await page.evaluate(() => {
        const button = /** @type {HTMLButtonElement} */ (document.querySelector('.reader-line > [aria-label="Reading options"]'))
        button.click()
        const panel = /** @type {HTMLElement} */ ([...document.querySelectorAll('.reader-panel')].find((e) => e.checkVisibility()))
        const { top, bottom } = panel.getBoundingClientRect()
        const bar = /** @type {HTMLElement} */ (panel.parentElement).getBoundingClientRect()
        const ends = [...panel.querySelectorAll('.group, output'), ...(innerWidth < 681 ? document.querySelectorAll('.reader-line > input, .reader-title > :last-child') : [])].filter((e) => e.checkVisibility()).map((e) => Math.round(bar.right - e.getBoundingClientRect().right))
        const starts = [...panel.querySelectorAll('h2, label > span')].map((e) => Math.round(e.getBoundingClientRect().left - bar.left))
        return {
          margins: [...new Set([...starts, ...ends])],
          next: button.nextElementSibling?.className, hint: button.title, sign: button.textContent, title: panel.querySelector('h2')?.textContent,
          lines: [...panel.querySelectorAll('label > span')].map((e) => e.textContent), inside: top >= 0 && bottom <= innerHeight
        }
      })
      await wait(300)
      // On a telephone held upright all of a page of a comic is seen over them, and under what the telephone has at the top; on a PC it fills the height.
      const over = () => page.evaluate(() => {
        const { bounds, seat } = /** @type {any} */ (window).cds.comics.reader().state()
        const dots = Math.min(3, devicePixelRatio), middle = innerHeight / 2
        const [top, bottom] = [bounds.top, bounds.bottom].map((y) => (y / dots - middle) * seat.size + middle + seat.y / dots)
        return { moved: seat.size !== 1 || seat.y !== 0, whole: top > 0 && bottom < /** @type {HTMLElement} */ (document.querySelector('.reader-bar')).getBoundingClientRect().top }
      })
      if (kind === 'a comic') assert.deepEqual(await over(), { moved: phone, whole: phone }, `${where}: the page and its options`)
      await page.screenshot({ path: `${shots}/${where}-options-${kind.replaceAll(' ', '-')}.png` })
      assert.deepEqual(got, { margins: [24], next: 'reader-menu', hint: 'Reading options', sign: kind === 'a book' ? 'Aa' : '', title: 'Reading options', lines: ['Warm light', 'Paper sound'], inside: true }, `${where}, ${kind}: the reading options`)
      // A choice is left with the focus on it: with the keys the next one is beside it.
      if (kind !== 'a comic') assert.equal(await page.evaluate(() => { const b = /** @type {HTMLElement} */ (document.querySelector('.reader-opt [aria-pressed=false]')); b.focus(); b.click(); return document.activeElement === b && b.ariaPressed === 'true' }), true, `${where}, ${kind}: a choice loses the focus`)
      await page.evaluate(() => /** @type {HTMLElement} */ (document.querySelector('.reader-line > [aria-label="Reading options"]')).click())
      if (kind === 'a comic') {
        // It goes back in a movement: how long that takes is the machine's.
        for (const end = performance.now() + 5000; (await over()).moved && performance.now() < end;) await wait(100)
        assert.equal((await over()).moved, false, `${where}: the page does not come back once the options are shut`)
      }
      ok(`${where}, ${kind}: the reading options are one button and one panel`)
    }
    /** From the page to Settings and back, a step for each Back, with what is changed there seen on the page. @param {string} kind */
    async function settingsOver(kind) {
      const was = await place(page)
      const looks = () => page.evaluate(() => {
        const sheet = document.querySelector('.text-reader-sheet')
        const flow = document.querySelector('.text-reader-flow')
        return JSON.stringify([sheet && getComputedStyle(sheet).backgroundColor, flow && getComputedStyle(flow).fontSize, document.documentElement.dataset.theme ?? null])
      })
      const before = await looks()
      await page.keyboard.press('o')
      await until("document.querySelector('#menu[open]')", `${kind}: O does not open the menu`)
      await page.evaluate(() => /** @type {HTMLElement} */ (document.querySelector('#menu .settings-row')).click())
      await until("document.querySelector('#settings[open]')", `${kind}: Settings does not open over the page`)
      await page.evaluate(() => {
        const { settings } = /** @type {any} */ (window).cds
        if (settings.at() === null) /** @type {HTMLElement} */ (document.querySelector('#settings [data-place=list] [data-go=reading], #settings [data-section=reading]'))?.click()
      })
      await page.evaluate(() => {
        const all = (/** @type {string} */ id) => /** @type {NodeListOf<HTMLElement>} */ (document.querySelectorAll(`#settings [data-set="${id}"] button`))
        all('look_theme')[1]?.click()
        ;[...all('theme')].at(-1)?.click()
        ;[...all('textSize')].at(-1)?.click()
      })
      await wait(400)
      // The keys of the page are not for it now.
      await page.keyboard.press('PageDown')
      await wait(200)
      assert.match(await open(page), /settings/, `${where}, ${kind}: Settings left by itself`)
      await page.screenshot({ path: `${shots}/${where}-settings-over-${kind.replace(' ', '-')}.png` })
      for (let i = 0; i < 4 && await open(page); i++) {
        assert.equal(await place(page), was, `${where}, ${kind}: a Back in Settings moved the page`)
        await back()
        await wait(300)
      }
      assert.equal(await open(page), '', `${where}, ${kind}: Settings does not close`)
      assert.equal(await place(page), was, `${where}, ${kind}: Settings left the person on another page`)
      assert.notEqual(await looks(), before, `${where}, ${kind}: what was changed is not seen on the page`)
      await page.screenshot({ path: `${shots}/${where}-after-settings-${kind.replace(' ', '-')}.png` })
      ok(`${where}, ${kind}: Settings opens over the page, and leaves it there with what was changed`)
    }
    /** The button of the menu of a controller: once for the bar, again for the menu; Circle is only for what is over the page. */
    async function byPad() {
      const was = await place(page)
      await plugPad(page, 'Vendor: 054c')
      /** Held until all that listen have read it. @param {number} i */
      const press = async (i) => {
        const read = await page.evaluate((i) => { const w = /** @type {any} */ (window); w.fakePad.buttons[i].pressed = true; return w.padPolls }, i)
        await page.waitForFunction((read) => /** @type {any} */ (window).padPolls > read + 6, { timeout: 30000 }, read)
        await page.evaluate((i) => { /** @type {any} */ (window).fakePad.buttons[i].pressed = false }, i)
        await wait(150)
      }
      await wait(300)
      await press(9)
      await until("document.body.classList.contains('reader-bar-on')", 'the bar does not come with a controller')
      await press(9)
      await until("document.querySelector('#menu[open]')", 'a controller does not reach the menu from a page')
      const light = () => page.evaluate(() => document.documentElement.dataset.theme === 'light')
      const onIt = () => page.evaluate(() => document.activeElement?.classList.contains('look-btn'))
      const before = await light()
      for (let i = 0; i < 20 && !await onIt(); i++) await press(13)
      assert.ok(await onIt(), 'a controller does not reach light and dark')
      await press(0)
      assert.deepEqual([await light(), await onIt()], [!before, true], 'a controller does not turn light and dark')
      await press(0)
      assert.equal(await light(), before, 'a controller does not turn it back')
      await press(1)
      await until("!document.querySelector('#menu[open]')", 'Circle does not close the menu')
      await wait(300)
      assert.equal(await place(page), was, 'Circle in the menu was for the page too')
      ok(`${where}: a controller goes from the page to the menu and back`)
    }
    // A book with no cover in its file answers so, and the page draws one.
    assert.deepEqual(wrong.filter((each) => !/404 .*\/api\/comic\/\w+\/0$/.test(each)), [], `${where}: the page complained`)
  } finally {
    await it.close()
  }
}

/** Whatever is chosen in Settings, it stays; and it comes back with the page. */
async function stays() {
  const it = await openMade()
  const { page, phone, wrong } = it
  const now = () => page.evaluate(() => {
    const { settings } = /** @type {any} */ (window).cds
    return { open: /** @type {HTMLDialogElement} */ (document.getElementById('settings')).open, at: settings.at(), top: Math.round(settings.scrolls().scrollTop) }
  })
  try {
    await page.evaluate(() => /** @type {any} */ (window).cds.tutorial.skip())
    let n = 0
    for (const section of ['general', 'appearance', 'sound', 'reading']) {
      await page.evaluate((section) => /** @type {any} */ (window).cds.settings.open(section), section)
      await wait(300)
      const options = await page.$$('#settings .set-pages [data-set] :is(.choice, .steps) button, #settings .set-pages [data-set]:has(.switch)')
      for (const option of options) {
        if (!await option.evaluate((e) => e.checkVisibility() && !/** @type {HTMLButtonElement} */ (e).disabled)) continue
        await option.evaluate((e) => e.scrollIntoView({ block: 'center' }))
        await wait(40)
        const [was, name] = [await now(), await option.evaluate((e) => `${/** @type {HTMLElement} */ (e.closest('[data-set]')).dataset.set}: ${e.textContent}`)]
        await option.tap()
        await wait(250)
        assert.deepEqual(await now(), was, `Settings is not where it was after ${section}, ${name}`)
        n++
      }
      await page.evaluate(() => /** @type {any} */ (window).cds.settings.close())
      await wait(200)
    }
    ok(`Settings stays where it is after each of ${n} touches`)

    // Android can end the page under it, for its memory, as somebody goes about the looks of the shelf.
    await page.evaluate(() => /** @type {any} */ (window).cds.settings.open('appearance'))
    await wait(300)
    await page.evaluate(() => { /** @type {any} */ (window).cds.settings.scrolls().scrollTop = 90 })
    await wait(500)
    const was = await now()
    phone.returned = true
    await page.reload()
    await shelfOf(page)
    await page.waitForSelector('#settings[open]', { timeout: 5000 }).catch(() => assert.fail('Android ended the page, and the person is out of Settings'))
    await wait(300)
    assert.deepEqual(await now(), was, 'Settings came back somewhere else')
    ok('and is there again, at the same place, if Android ends the page')
    const back = () => it.tellPage({ event: 'back' })
    await back()
    await wait(300)
    assert.deepEqual([(await now()).open, (await now()).at], [true, null], 'Back does not go to the list first')
    await back()
    await wait(300)
    assert.equal((await now()).open, false, 'Back does not close it')
    await page.reload()
    await shelfOf(page)
    await wait(500)
    assert.equal((await now()).open, false, 'Settings that was closed came back')
    ok('and stays closed once the person closed it')
    assert.deepEqual(wrong, [], 'the page complained')
  } finally {
    await it.close()
  }
}

for (const [name, part] of /** @type {const} */ ([['pc', () => everywhere('pc')], ['phone', () => everywhere('phone')], ['stays', stays]])) if (!only || only === name) await part()
process.exit(0)
