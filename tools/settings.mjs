// Settings in a real page, over music, comics and books: everything that can be set is found and does what it says, by mouse,
// finger, keyboard and controller; what is chosen is there the next time; the shelf rests meanwhile; and on each screen, in
// every language, nothing is cut. A hidden browser, on the processor's own drawing.
//
//   node tools/settings.mjs [--only pc,pc-keys,pc-sizes,phone,phone-sizes] [--shots folder]
import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import { openApp, settled, wait } from './comics/app.mjs'
import { makeShelves } from './made-shelves.mjs'

const { values } = parseArgs({ options: { only: { type: 'string' }, shots: { type: 'string' } } })
if (values.shots) await mkdir(values.shots, { recursive: true })
const step = (/** @type {string} */ text) => console.log(`ok  ${text} (${(performance.now() / 1000).toFixed(0)} s)`)
const SECTIONS = ['general', 'appearance', 'sound', 'reading', 'controls', 'updates', 'support', 'about']

/** What the program puts there, which a browser does not: a version, a way out, and who brings new versions. */
const program = (/** @type {import('puppeteer-core').Page} */ page) => page.evaluateOnNewDocument(() => {
  const state = { at: 'idle', daily: true }
  Object.assign(window, { asked: [], shelfworn: { version: '0.5.2', build: null, quit() { /** @type {any} */ (window).asked.push('quit') }, updates: { listen() {}, ask: async (/** @type {string} */ what) => { if (what === 'on' || what === 'off') state.daily = what === 'on'; /** @type {any} */ (window).asked.push(what); return { ...state } } } } })
  window.open = (url) => (/** @type {any} */ (window).asked.push(String(url)), null)
})

/** @param {import('puppeteer-core').Page} page @param {boolean} finger */
function hands(page, finger) {
  const row = (/** @type {string} */ id) => `#settings [data-set="${id}"]`
  const press = async (/** @type {string} */ at) => {
    await page.$eval(at, (e) => e.scrollIntoView({ block: 'nearest' }))
    if (finger) await page.tap(at)
    else await page.click(at)
    await wait(60)
  }
  const look = () => page.evaluate(() => {
    const panel = /** @type {HTMLDialogElement} */ (document.querySelector('#settings'))
    const place = /** @type {HTMLElement | null} */ (panel.querySelector('.set-place:not([hidden])'))
    return { open: panel.open, narrow: panel.classList.contains('narrow'), listed: panel.classList.contains('listed'), place: place?.dataset.place ?? null, focus: document.activeElement instanceof HTMLElement ? document.activeElement.dataset.section ?? document.activeElement.closest('[data-set]')?.getAttribute('data-set') ?? document.activeElement.className : null }
  })
  return {
    row, press, look,
    openMenu: async () => {
      await page.evaluate(() => /** @type {any} */ (window).cds.hud.come(60000))
      await wait(200)
      await press('#more')
      await page.waitForSelector('#menu[open]')
      await wait(450)
    },
    async openIt() {
      await this.openMenu()
      await press('#menu .settings-row')
      await page.waitForSelector('#settings[open]')
      await wait(350)
    },
    /** To a section, from wherever it is. @param {string} id */
    async section(id) {
      const { narrow, listed } = await look()
      if (narrow && !listed) while (!(await look()).listed) await press('#settings .set-back')
      await press(`#settings [data-section="${id}"]`)
      await wait(300)
    },
    kept: (/** @type {string} */ name) => page.evaluate((name) => localStorage.getItem(name), name),
    /** What the reader keeps, asked of its own place. @param {string} name */
    read: (name) => page.evaluate((name) => new Promise((done, failed) => {
      const asked = indexedDB.open('shelfworn-reader', 1)
      asked.onerror = () => failed(asked.error)
      asked.onsuccess = () => {
        const got = asked.result.transaction('kept').objectStore('kept').get(name)
        got.onsuccess = () => { asked.result.close(); done(got.result) }
      }
    }), name),
    shot: async (/** @type {string} */ name) => void (values.shots && (await page.screenshot({ path: join(values.shots, `${name}.png`) }))),
    /** What does not fit where it is, or is too small for a finger. */
    cut: () => page.evaluate((finger) => {
      const panel = /** @type {HTMLElement} */ (document.querySelector('#settings'))
      const whole = panel.getBoundingClientRect()
      const wrong = []
      if (whole.left < -0.5 || whole.right > innerWidth + 0.5 || whole.top < -0.5 || whole.bottom > innerHeight + 0.5) wrong.push(`the window is ${whole.left},${whole.top} to ${whole.right},${whole.bottom}`)
      for (const e of /** @type {NodeListOf<HTMLElement>} */ (panel.querySelectorAll('*'))) {
        const r = e.getBoundingClientRect()
        if (!r.width || !r.height || e.closest('svg')) continue
        const says = `${e.className || e.tagName} «${(e.textContent ?? '').slice(0, 30)}»`
        if (r.left < whole.left - 0.5 || r.right > whole.right + 0.5) wrong.push(`${says} goes out at the side`)
        if (e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).display !== 'inline' && getComputedStyle(e).overflowX !== 'visible') wrong.push(`${says} is cut`)
        if (finger && e.matches('button, a, input') && Math.min(r.width, r.height) < 44) wrong.push(`${says} is ${Math.round(r.width)} x ${Math.round(r.height)}`)
      }
      // One word goes in one line.
      for (const e of /** @type {NodeListOf<HTMLElement>} */ (panel.querySelectorAll('.choice button'))) {
        const word = document.createRange()
        word.selectNodeContents(e)
        const says = e.textContent?.trim() ?? ''
        if (says && !/\s/.test(says) && new Set([...word.getClientRects()].map((r) => Math.round(r.top))).size > 1) wrong.push(`«${says}» is broken in two`)
      }
      // What is brought into view, as a key or the controller does, is clear of what a browser draws over the page.
      const low = innerHeight - (parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--safe-bottom')) || 0)
      for (const e of /** @type {NodeListOf<HTMLElement>} */ (panel.querySelectorAll('button, a, input'))) {
        if (!e.checkVisibility()) continue
        e.scrollIntoView({ block: 'nearest' })
        const { bottom, height } = e.getBoundingClientRect()
        const under = bottom - low
        const pane = e.closest('.set-pages, .set-list')
        const edges = pane && getComputedStyle(pane)
        const room = pane && edges ? pane.clientHeight - (parseFloat(edges.scrollPaddingTop) || 0) - (parseFloat(edges.scrollPaddingBottom) || 0) : low
        // With very large letters a row can be higher than all the room there is: it is read by moving it.
        if (under > 1 && height <= room) wrong.push(`«${(e.textContent ?? '').slice(0, 30)}» stays ${Math.round(under)} px under the bar over the page`)
      }
      return [...new Set(wrong)]
    }, finger)
  }
}
/** @typedef {ReturnType<typeof hands>} Hands */

/** Each thing there is to set, set, and what is kept of it. @param {import('puppeteer-core').Page} page @param {Hands} at */
async function everything(page, at) {
  const { row, press, section, kept } = at
  const slide = async (/** @type {string} */ id, /** @type {number} */ to) => {
    await page.$eval(`${row(id)} input`, (e, to) => {
      const input = /** @type {HTMLInputElement} */ (e)
      input.value = String(to)
      input.dispatchEvent(new Event('input', { bubbles: true }))
    }, to)
    await wait(60)
  }
  const pick = (/** @type {string} */ id, /** @type {string} */ option) => press(`${row(id)} [data-key="${option}"]`)
  await section('appearance')
  await pick('look_theme', 'light')
  assert.equal(await kept('theme'), 'light')
  assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), 'light', 'the page changes at once')
  await pick('skin', 'classic')
  assert.equal(await kept('skin'), 'classic')
  await slide('wornLevel', 1)
  await press(row('worn'))
  assert.deepEqual(JSON.parse(String(await kept('worn'))), { on: false, level: 1 })
  assert.equal(await page.$eval(`${row('wornLevel')} input`, (e) => /** @type {HTMLInputElement} */ (e).disabled), true, 'without it, how much waits')
  await press(row('guides'))
  assert.equal(await kept('guides'), 'on')
  assert.deepEqual([await page.$eval(row('zoomViews'), (e) => e.getAttribute('aria-checked')), await kept('zoom-views')], ['false', null], 'the views keep their framing until it is asked for')
  await press(row('zoomViews'))
  assert.deepEqual([await page.$eval(row('zoomViews'), (e) => e.getAttribute('aria-checked')), await kept('zoom-views')], ['true', 'on'])
  await pick('preset', 'low')
  assert.equal(JSON.parse(String(await kept('video'))).preset, 'low')
  await press(row('fine'))
  await wait(300)
  assert.equal((await at.look()).place, 'fine')
  await pick('cap', '30')
  const video = JSON.parse(String(await kept('video')))
  assert.deepEqual([video.preset, video.values.cap, video.values.aa], ['custom', 30, 2], 'one changed leaves the others, and makes it the person’s own')
  await press('#settings .set-back')
  await wait(300)
  assert.equal((await at.look()).place, 'appearance', 'and back is one step')
  await section('sound')
  assert.equal(await page.$eval(row('vibration'), (e) => e.getClientRects().length), 0, 'how strong it vibrates is only for the Android app')
  await slide('touchLevel', 0.4)
  await press(row('opening'))
  assert.deepEqual([await kept('opening-sound'), await kept('touches')], ['off', null], 'the opening alone is silent')
  await press(row('touches'))
  assert.deepEqual([await kept('touches'), await kept('touch-volume')], ['off', '0.4'])
  assert.equal(await page.$eval(row('opening'), (e) => /** @type {HTMLButtonElement} */ (e).disabled), true, 'with all of them off, that of the opening waits')
  await section('reading')
  await slide('light', 0.2)
  await slide('sound', 0)
  await press(`${row('textSize')} .closer`)
  await pick('font', 'sans')
  await pick('margin', 'wide')
  await pick('theme', 'dark')
  await wait(200)
  assert.deepEqual(await at.read('tastes'), { light: 0.2, sound: 0 })
  assert.deepEqual(await at.read('text-tastes'), { size: 21, margin: 'wide', leading: 1.62, font: 'sans', theme: 'dark' })
  await section('updates')
  await press('#settings .update-daily')
  await press('#settings .update-btn')
  assert.deepEqual((await page.evaluate(() => /** @type {any} */ (window).asked)).filter((/** @type {string} */ a) => a === 'off' || a === 'look'), ['off', 'look'])
  await section('about')
  assert.equal(await page.$eval(`${row('version')} .fact`, (e) => e.textContent), '0.5.2')
  await press(row('report'))
  assert.match(await page.evaluate(() => /** @type {any} */ (window).asked.at(-1)), /^https:\/\/github\.com\/icacerescai\/shelfworn\/issues\/new\?/)
  await section('general')
  await pick('language', 'es')
  assert.deepEqual([await kept('language'), await page.evaluate(() => document.documentElement.lang)], ['es', 'es'])
  // `rgb(` and not `rgba(` or `rgb( / `: a colour that lets nothing through.
  const thin = await page.evaluate(() => [...document.querySelectorAll('body > dialog:not(#search-panel), #search-panel .search-card, #note, #tutorial')].filter((e) => {
    const { backgroundColor, backgroundImage, backdropFilter } = getComputedStyle(e)
    return !/^rgb\([^/]*\)$/.test(backgroundColor) || backgroundImage !== 'none' || backdropFilter !== 'none'
  }).map((e) => e.id || e.className))
  assert.deepEqual(thin, [], 'nothing is seen through what is read or asked')
  for (const [id, dialog] of [['folders', '#music']]) {
    await press(row(id))
    await page.waitForSelector(`${dialog}[open]`)
    await wait(500)
    await at.shot(`${page.viewport()?.isMobile ? 'phone' : 'pc'}-${id}`)
    const panel = await page.$eval(dialog, (e) => {
      const shows = (/** @type {Element} */ one) => one.getClientRects().length > 0
      return {
        page: e.parentElement?.closest('[data-place]')?.getAttribute('data-place'), open: document.querySelectorAll('dialog:modal').length, back: shows(/** @type {Element} */ (document.querySelector('#settings .set-back'))),
        quit: [...e.querySelectorAll('button')].some((b) => shows(b) && ['Quit', 'Salir'].includes(b.textContent.trim())),
        pickers: [...e.querySelectorAll('#choose, #browse')].filter(shows).length,
        wide: e.scrollWidth - e.clientWidth
      }
    })
    assert.deepEqual(panel, { page: id, open: 1, back: true, quit: false, pickers: 1, wide: 0 }, `${id}: it is a page of Settings with its way back, there is one way to choose a folder, and none to quit`)
    if (id === 'folders') {
      const more = '#lookups summary'
      const ticked = () => page.$eval('#online', (e) => /** @type {HTMLInputElement} */ (e).checked)
      const was = await ticked()
      await press(more)
      assert.deepEqual([await page.$eval('#lookups details', (e) => /** @type {HTMLDetailsElement} */ (e).open), await ticked()], [true, was], 'what is sent is one tap away, and the tap turns nothing on')
      await at.shot(`${page.viewport()?.isMobile ? 'phone' : 'pc'}-${id}-more`)
    }
    await press('#settings .set-back')
    await wait(200)
    assert.equal(await page.$eval(dialog, (e) => /** @type {HTMLDialogElement} */ (e).open), false, `${id}: it is closed`)
    assert.equal((await at.look()).place, 'general', `${id}: closing its own window leaves Settings where it was`)
  }
  await pick('language', 'en')
}

/** Each place, measured in every language; with `--shots`, seen as well. @param {import('puppeteer-core').Page} page @param {Hands} at @param {string} name */
async function seen(page, at, name) {
  /** @type {string[]} */
  const wrong = []
  for (const language of ['en', 'es', 'ja']) {
    for (const [i, id] of ['list', ...SECTIONS, 'fine', 'unopened'].entries()) {
      await page.evaluate((language, id) => {
        const { cds } = /** @type {any} */ (window)
        const panel = /** @type {HTMLElement} */ (document.querySelector('#settings'))
        const press = (/** @type {string} */ what) => /** @type {HTMLElement} */ (panel.querySelector(what)).click()
        cds.speak(language)
        while (panel.classList.contains('narrow') && !panel.classList.contains('listed')) press('.set-back')
        if (id !== 'list') press(`[data-section="${id === 'fine' ? 'appearance' : id === 'unopened' ? 'general' : id}"]`)
        if (id === 'fine' || id === 'unopened') press(`[data-set="${id}"]`)
        for (const moves of panel.getAnimations({ subtree: true })) moves.finish()
      }, language, id)
      wrong.push(...(await at.cut()).map((w) => `${language} ${id}: ${w}`))
      if (values.shots) await wait(300)
      await at.shot(`${name}-${language}-${i}-${id}`)
    }
  }
  await page.evaluate(() => /** @type {any} */ (window).cds.speak('en'))
  assert.deepEqual(wrong, [], `${name}: all of it fits`)
}

/** Pictures drawn in a second, once what had to move has arrived. @param {import('puppeteer-core').Page} page */
const drawn = async (page) => {
  await wait(1500)
  return page.evaluate(async () => {
    const { cds } = /** @type {any} */ (window)
    cds.frames.length = 0
    await new Promise((resolve) => setTimeout(resolve, 1000))
    return cds.frames.length
  })
}
/** The music sounds, for the page. @param {import('puppeteer-core').Page} page */
const plays = (page) => page.evaluate(() => {
  const { now, albums, player, wake } = /** @type {any} */ (window).cds
  player.position = () => ({ at: 61, of: 200 })
  Object.assign(now, { playing: true, albumId: albums[0].id, trackId: 't' })
  wake()
})

/** The page over all three media, with nothing left of the tutorial. @param {boolean} finger @param {(page: import('puppeteer-core').Page, at: Hands, app: Awaited<ReturnType<typeof openApp>>) => Promise<void>} what */
async function over(finger, what) {
  const app = await openApp({ width: finger ? 360 : 1280, height: finger ? 640 : 760, mobile: finger, scale: values.shots ? 2 : 1, discs: 12, folders: [await makeShelves()], before: program })
  try {
    await settled(app)
    await app.page.evaluate(() => {
      localStorage.setItem('tutorial', 'done')
      ;/** @type {any} */ (window).cds.tutorial.skip()
    })
    await what(app.page, hands(app.page, finger), app)
    assert.deepEqual(app.wrong.filter((what) => !/404 .*\/api\/comic\/\w+\/0$/.test(what)), [], 'and the page complained of nothing') // the made-up books have no cover
  } finally {
    await app.close()
  }
}
/** @param {string} name @param {number[][]} sizes */
const sizes = (name, sizes) => over(name === 'phone', async (page, at) => {
  // A bar over the foot of the page, as a browser says it.
  if (name === 'phone') await page.evaluate(() => document.documentElement.style.setProperty('--safe-bottom', '48px'))
  for (const [width, height] of sizes) {
    await page.setViewport({ width, height, ...(name === 'phone' ? { isMobile: true, hasTouch: true } : {}) })
    await wait(400)
    await page.evaluate(() => /** @type {any} */ (window).cds.settings.open())
    await seen(page, at, `${name}-${width}x${height}`)
    await page.evaluate(() => /** @type {any} */ (window).cds.settings.close())
    await wait(200)
  }
  step(`${name}: ${sizes.map((s) => s.join(' x ')).join(', ')} as well`)
  // Large type, for whoever has it so in their system.
  if (name === 'phone') await page.setViewport({ width: 360, height: 640, isMobile: true, hasTouch: true })
  await page.evaluate(() => document.documentElement.style.setProperty('font-size', '200%', 'important'))
  await wait(400)
  await page.evaluate(() => /** @type {any} */ (window).cds.settings.open())
  await seen(page, at, `${name}-large`)
  step(`${name}: with letters twice as large as well`)
})

/** @param {string} name */
const whole = (name) => over(name === 'phone', async (page, at, app) => {
  const finger = name === 'phone'
  await at.openMenu()
  await at.shot(`${name}-menu`)
  await page.evaluate(() => /** @type {any} */ (window).cds.menu.close())
  await wait(300)
  await at.openIt()
  assert.deepEqual(await page.$$eval('#settings .set-item', (all) => all.filter((e) => e.getClientRects().length).map((e) => /** @type {HTMLElement} */ (e).dataset.section)), SECTIONS)
  assert.deepEqual([(await at.look()).narrow, (await at.look()).listed], [finger, finger], finger ? 'the whole screen, the list first' : 'a window with both')
  await plays(page)
  assert.equal(await drawn(page), 0, 'the shelf rests, with music and all')
  step(`${name}: the menu leads to Settings, all its sections are there, and the shelf rests`)
  await seen(page, at, name)
  step(`${name}: nothing is cut nor too small, in every language`)
  // The files that could not be opened: only which and why, with a way back; where the collection is, is another row.
  await at.section('general')
  await at.press(at.row('unopened'))
  await wait(400)
  const files = await page.evaluate(() => ({
    place: /** @type {HTMLElement | null} */ (document.querySelector('#settings .set-place:not([hidden])'))?.dataset.place, folders: Boolean(document.querySelector('#music[open]')), back: Boolean(document.querySelector('#settings .set-back')?.getClientRects().length),
    says: [...document.querySelectorAll('#settings [data-set="left"] section')].map((e) => [e.querySelector('h3')?.textContent, [...e.querySelectorAll('li .row-title')].map((f) => f.textContent)]),
    more: document.querySelectorAll('#settings [data-place="unopened"] :is(button, input, a)').length
  }))
  assert.deepEqual(files, { place: 'unopened', folders: false, back: true, says: [['Could not be read. They may be damaged.', ['Paper Boats 04.cbr']]], more: 0 }, 'it is a notice, and not the panel of the folders')
  await at.press('#settings .set-back')
  await wait(300)
  assert.equal((await at.look()).place, 'general', 'and back is one step')
  step(`${name}: the files that could not be opened are told, each with its reason, and nothing else`)
  await at.section('controls')
  const lists = () => page.$$eval('#settings [data-place="controls"] .set-own', (all) => all.filter((e) => e.getClientRects().length).map((e) => e.getAttribute('data-set')))
  assert.deepEqual(await lists(), [finger ? 'gestures' : 'keys'], 'what is used here')
  if (finger) {
    await page.keyboard.press('ArrowDown')
    assert.deepEqual(await lists(), ['gestures'], 'a remote has arrows, and is no keyboard')
    await page.keyboard.press('j')
    assert.deepEqual(await lists(), ['gestures', 'keys'], 'a key of a keyboard brings the keys')
  }
  step(`${name}: Controls says ${finger ? 'what the fingers do, and the keys once there is a keyboard' : 'the keys'}`)
  await everything(page, at)
  step(`${name}: everything there is to set is set, and kept under the name it had`)
  if (finger) {
    const back = () => page.evaluate(() => {
      const dialog = /** @type {HTMLDialogElement} */ ([...document.querySelectorAll('dialog[open]')].at(-1))
      if (dialog.dispatchEvent(new Event('cancel', { cancelable: true }))) dialog.close()
    })
    await at.section('appearance')
    await at.press(at.row('fine'))
    /** @type {(string | null)[]} */
    const went = []
    for (let i = 0; i < 4 && (await at.look()).open; i++) {
      await back()
      await wait(250)
      const { open, place } = await at.look()
      went.push(open ? place ?? 'list' : 'shelf')
    }
    assert.deepEqual(went, ['appearance', 'list', 'shelf'], 'back is one step each time')
    step('phone: Android’s back goes one step each time, and then to the shelf')
    return
  }
  await page.keyboard.press('Escape')
  await wait(300)
  assert.equal((await at.look()).open, false, 'Escape closes it')
  // Once more from the beginning: it is as it was left.
  await page.evaluate(() => localStorage.setItem('background', 'room')) // as a trial of 0.5.3 left it
  await page.reload()
  await settled(app)
  await page.waitForFunction(() => /** @type {any} */ (window).cds.comics?.state().volumes > 0) // Reading is there once there is something to read
  await at.openIt()
  await at.section('reading')
  const on = (/** @type {string} */ id) => page.$eval(`${at.row(id)} [aria-pressed="true"]`, (e) => /** @type {HTMLElement} */ (e).dataset.key)
  assert.deepEqual([await on('font'), await on('margin'), await on('theme'), await page.$eval(`${at.row('light')} input`, (e) => /** @type {HTMLInputElement} */ (e).value)], ['sans', 'wide', 'dark', '0.2'])
  await at.section('appearance')
  assert.equal(await on('look_theme'), 'light')
  assert.equal(await page.evaluate(() => /** @type {any} */ (window).cds.backdrop.get()), 'plain', 'who had chosen the room has the plain one')
  assert.deepEqual([await on('skin'), await page.$eval(at.row('worn'), (e) => e.getAttribute('aria-checked')), await page.$eval(at.row('guides'), (e) => e.getAttribute('aria-checked')), await page.$eval(at.row('zoomViews'), (e) => e.getAttribute('aria-checked'))], ['classic', 'false', 'true', 'true'])
  step('pc: the next time everything is as it was left')
})
const keys = () => over(false, async (page, at) => {
  // By keys alone: the menu, its last row, and down the list.
  await page.keyboard.press('o')
  await wait(200)
  for (let i = 0; i < 40 && !(await page.evaluate(() => document.activeElement?.classList.contains('settings-row'))); i++) await page.keyboard.press('ArrowDown')
  await page.keyboard.press('Enter')
  await wait(350)
  assert.deepEqual([(await at.look()).open, (await at.look()).focus], [true, 'general'])
  await page.keyboard.press('ArrowDown')
  assert.deepEqual([(await at.look()).place, (await at.look()).focus], ['appearance', 'appearance'], 'the section follows the list')
  await page.keyboard.press('ArrowRight')
  assert.equal((await at.look()).focus, 'look_theme')
  await page.keyboard.press('ArrowDown')
  assert.equal((await at.look()).focus, 'skin')
  // Down goes by every row that can be set, one after another.
  for (const id of ['appearance', 'reading', 'about']) {
    await page.focus(`#settings [data-section="${id}"]`)
    const rows = await page.$$eval(`#settings [data-place="${id}"] [data-set]`, (all) => all.filter((e) => e.getClientRects().length && (e.matches('button, a') || e.querySelector('button:not([disabled]), input:not([disabled])'))).map((e) => e.getAttribute('data-set')))
    const went = []
    await page.keyboard.press('ArrowRight')
    for (let i = 0; i < rows.length; i++) {
      went.push((await at.look()).focus)
      await page.keyboard.press('ArrowDown')
    }
    assert.deepEqual(went, rows, `${id}: none is passed by`)
  }
  await page.focus('#settings [data-section="appearance"]')
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('ArrowLeft')
  assert.deepEqual([(await at.look()).place, (await at.look()).focus], ['appearance', 'appearance'], 'left goes to its own section, not to the one beside it')
  await page.keyboard.press('Escape')
  await wait(300)
  assert.equal((await at.look()).open, false)
  step('pc: by keys alone, there and back')
})

/** Each with a page of its own. @type {Record<string, () => Promise<void>>} */
const PARTS = {
  pc: () => whole('pc'),
  'pc-keys': keys,
  'pc-sizes': () => sizes('pc', [[1024, 600], [800, 500], [1920, 1080]]),
  phone: () => whole('phone'),
  'phone-sizes': () => sizes('phone', [[320, 568], [412, 915], [800, 360]])
}
for (const part of values.only?.split(',') ?? Object.keys(PARTS)) await PARTS[part]()
process.exit()
