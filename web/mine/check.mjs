// node web/mine/check.mjs [start|desk|phone|menu|unable]: somebody opens a folder of their own at /mine/ of web/dist, in a hidden Chrome, with a
// made-up collection. SOFT=1: without a graphics card, as on GitHub. The browser's own windows, to choose a folder and to let it be
// read again, no tool can answer: what they would give is put in their place, and that is what is NOT proved here.
import assert from 'node:assert/strict'
import { mkdir, readdir, writeFile } from 'node:fs/promises'
import { join, relative, resolve } from 'node:path'
import sharp from 'sharp'
import { visit } from '../tools/visit.mjs'
import { made } from './made.mjs'
import { MINE } from './says.js'

/** @typedef {Awaited<ReturnType<typeof visit>>} Visit */
/** @typedef {import('puppeteer-core').Page} Page */
const SHOTS = resolve('shots/mine')
await mkdir(SHOTS, { recursive: true })
const SLOW = 90000 // milliseconds: without a card each picture takes up to a second and a half
const parts = ['start', 'desk', 'phone', 'menu', 'unable'].filter((p) => process.argv.includes(p))
const does = (/** @type {string} */ part) => !parts.length || parts.includes(part)
const fill = (/** @type {string} */ text, /** @type {Record<string, string>} */ what) => text.replace(/\{(\w+)\}/g, (_, k) => what[k])
const says = (/** @type {Page} */ page, /** @type {string} */ id) => page.$eval(`#${id}`, (e) => (/** @type {HTMLElement} */ (e).checkVisibility() ? e.textContent?.trim() ?? '' : ''))
const until = (/** @type {Page} */ page, /** @type {string} */ id, /** @type {string} */ text) => page.waitForFunction((id, text) => document.getElementById(id)?.textContent?.trim() === text, { timeout: SLOW }, id, text)
const ok = (/** @type {string} */ what) => console.log(`ok ${what}`)

/** The shelf is open, and there is something to see on it: the app says it is ready before its covers have come down. @param {Visit} v @param {string} name */
async function onShelf(v, name) {
  const { page } = v
  await page.waitForFunction(() => document.getElementById('app')?.classList.contains('in'), { timeout: SLOW })
  const { width, height } = /** @type {{ width: number, height: number }} */ (page.viewport())
  const clip = { x: width * 0.3, y: height * 0.35, width: width * 0.4, height: height * 0.3 }
  for (const end = performance.now() + SLOW; ;) {
    const { channels } = await sharp(await page.screenshot({ clip })).stats()
    if (Math.max(...channels.slice(0, 3).map((c) => c.mean)) > 20) break
    assert.ok(performance.now() < end, 'the shelf is black')
    await v.wait(200)
  }
  await page.screenshot({ path: join(SHOTS, `${name}.png`) })
  const app = page.frames().find((f) => f.url().endsWith('/app.html'))
  assert.ok(app)
  return app
}
/** Everything is asked of this site, and of the folder of this page in it. @param {Visit} v */
function quiet(v) {
  assert.deepEqual(v.outside, [], 'it asked somebody else')
  assert.deepEqual(v.errors, [], 'the browser complained')
  const strange = v.sent.map(([path]) => path).filter((path) => !/^\/(es\/)?mine\//.test(path) && path !== '/favicon.ico')
  assert.deepEqual(strange, [], 'it asked for what is not its own')
}
const folder = await made(20)
const files = (await readdir(folder, { recursive: true, withFileTypes: true })).filter((e) => e.isFile()).map((e) => join(e.parentPath, e.name))
await mkdir('dist/mine-made/odd', { recursive: true })
await Promise.all([writeFile('dist/mine-made/odd/notes.txt', 'nothing for a shelf'), writeFile('dist/mine-made/odd/broken.cbz', 'this is not a comic')])

/** Folders of the browser's own store, which it lets a page read, stand for those of the person; and `answers` for what is said in its windows. */
async function standIn(/** @type {Page} */ page) {
  await page.evaluateOnNewDocument(() => {
    const store = () => navigator.storage.getDirectory()
    const all = /** @type {any} */ (window)
    const answers = { choose: sessionStorage.getItem('choose') ?? 'Mine', may: sessionStorage.getItem('may') ?? 'granted' }
    Object.assign(window, { answers })
    all.showDirectoryPicker = async () => {
      if (!answers.choose) throw new DOMException('closed', 'AbortError')
      return (await store()).getDirectoryHandle(answers.choose)
    }
    const hold = /** @type {any} */ (FileSystemHandle.prototype)
    hold.queryPermission = async () => (answers.may === 'granted' ? 'granted' : 'prompt')
    // As in the browser: with no tap just before, there is no question.
    hold.requestPermission = async () => {
      if (!navigator.userActivation.isActive) throw new DOMException('no tap', 'SecurityError')
      return answers.may === 'no' ? 'denied' : 'granted'
    }
  })
}
/** Settings, by its own buttons, at one of its sections. @param {import('puppeteer-core').Frame} app @param {string} section */
async function openSettings(app, section) {
  const press = (/** @type {string} */ what) => app.$eval(what, (e) => /** @type {HTMLElement} */ (e).click())
  if (!(await app.$('#settings[open]'))) {
    if (!(await app.$('#menu[open]'))) await press('#more')
    await app.waitForSelector('#menu[open]', { timeout: SLOW })
    await press('#menu .settings-row')
    await app.waitForSelector('#settings[open]', { timeout: SLOW })
  }
  // With one column, the list comes before each section.
  if (await app.$('#settings.narrow:not(.listed)')) await press('#settings .set-back')
  await press(`#settings [data-section="${section}"]`)
  await app.waitForSelector(`#settings [data-place="${section}"]:not([hidden])`, { timeout: SLOW })
}
/** Puts files in that store. @param {Page} page @param {string} name @param {string[]} paths @param {string[]} places */
async function lay(page, name, paths, places) {
  const field = /** @type {import('puppeteer-core').ElementHandle<HTMLInputElement>} */ (await page.evaluateHandle(() => Object.assign(document.createElement('input'), { type: 'file', multiple: true })))
  if (paths.length) await field.uploadFile(...paths.map((p) => resolve(p)))
  await page.evaluate(async (input, name, places) => {
    const top = await (await navigator.storage.getDirectory()).getDirectoryHandle(name, { create: true })
    for (const [i, file] of [...(input.files ?? [])].entries()) {
      const parts = places[i].split('/')
      let at = top
      for (const part of parts.slice(0, -1)) at = await at.getDirectoryHandle(part, { create: true })
      const out = await (await at.getFileHandle(/** @type {string} */ (parts.at(-1)), { create: true })).createWritable()
      await out.write(file)
      await out.close()
    }
  }, field, name, places)
}
const answer = (/** @type {Page} */ page, /** @type {Record<string, string>} */ what) => page.evaluate((what) => {
  for (const [k, v] of Object.entries(what)) sessionStorage.setItem(k, v)
  Object.assign(/** @type {any} */ (window).answers, what)
}, what)

/** How something beats: the movement, its time and its curve. Nothing, if it is still. @param {Page} page @param {string} what */
const beat = (page, what) => page.$eval(what, (e) => e.getAnimations().filter((a) => 'animationName' in a).map((a) => {
  const { duration, iterations, easing } = /** @type {AnimationEffect} */ (a.effect).getTiming()
  return { name: /** @type {CSSAnimation} */ (a).animationName, state: a.playState, duration, iterations: String(iterations), easing, steps: /** @type {KeyframeEffect} */ (a.effect).getKeyframes().map((k) => `${k.offset} ${k.easing} ${String(k.transform).replace(/rotate\(.*?\)+ /, '')}`) }
}))
if (does('start')) {
  const door = await visit({ path: '/', screen: 'desk' })
  await door.page.waitForSelector('#enter .box')
  const theirs = await beat(door.page, '#enter .box')
  await door.close()
  assert.equal(theirs[0]?.state, 'running', 'the door of the site does not beat')
  for (const lang of /** @type {const} */ (['en', 'es'])) for (const screen of /** @type {const} */ (['phone', 'desk'])) {
    const t = MINE[lang]
    const v = await visit({ path: lang === 'en' ? '/mine/' : '/es/mine/', screen })
    const { page } = v
    try {
      await page.waitForSelector('#main:enabled', { timeout: SLOW })
      const words = (await page.evaluate(() => document.body.innerText)).split(/\s*\n\s*|(?<=\S) (?=Windows|Android|Privac|Español|English)/).map((w) => w.trim()).filter(Boolean)
      // On a telephone nothing is dropped.
      assert.deepEqual(words, [t.title, t.lead, t.choose, ...(screen === 'desk' ? [t.drop] : []), t.made, t.other_language, 'Windows', 'Android', t.privacy])
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth && document.documentElement.scrollHeight <= innerHeight), 'it does not fit')
      if (screen === 'desk') assert.equal(await page.$$eval('#ways a', (all) => new Set(all.map((a) => a.getBoundingClientRect().top)).size), 1, 'the last row is broken in two')
      await page.screenshot({ path: join(SHOTS, `start-${lang}-${screen}.png`) })
      assert.deepEqual(await beat(page, '#main'), theirs, 'it does not beat as the door of the site')
      if (screen === 'desk') {
        const box = await (await page.$('#main'))?.boundingBox()
        assert.ok(box)
        await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
        await page.mouse.down()
        assert.equal((await beat(page, '#main'))[0]?.state, 'paused', 'it beats under the finger')
        await page.mouse.move(2, 2)
        await page.mouse.up()
        await page.$eval('#main', (e) => e.setAttribute('disabled', ''))
        assert.deepEqual(await beat(page, '#main'), [], 'it beats before it can answer')
        await page.$eval('#main', (e) => e.removeAttribute('disabled'))
        await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }])
        assert.deepEqual(await beat(page, '#main'), [], 'it beats for who asked for less movement')
      }
      assert.deepEqual([v.outside, v.errors], [[], []])
      ok(`the start page, ${lang}, ${screen}: its few words, and the button beats as the door of the site`)
    } finally {
      await v.close()
    }
  }
}

if (does('desk')) {
  const t = MINE.en
  const v = await visit({ path: '/mine/', screen: 'desk', reduced: true, before: standIn })
  const { page } = v
  try {
    await until(page, 'drop', t.drop)
    assert.equal(await says(page, 'main'), t.choose)
    assert.equal(await page.$eval('#made', (e) => e.getAttribute('href')), '/')
    await lay(page, 'Mine', files, files.map((f) => relative(folder, f).replaceAll('\\', '/')))
    await lay(page, 'Notes', ['dist/mine-made/odd/notes.txt'], ['notes.txt'])
    await lay(page, 'Broken', ['dist/mine-made/odd/broken.cbz'], ['broken.cbz'])

    await answer(page, { choose: '' })
    await page.click('#main')
    await until(page, 'says', t.unchosen)
    ok('nobody chose: it says so, and it can be tried again')
    for (const [name, why] of /** @type {const} */ ([['Notes', 'none'], ['Broken', 'unread']])) {
      await answer(page, { choose: name })
      await page.click('#main')
      await until(page, 'says', fill(t[why], { folder: name }))
      assert.equal(await says(page, 'main'), t.choose)
      ok(`${name}: ${why}`)
    }

    await answer(page, { choose: 'Mine' })
    await page.click('#main')
    await page.waitForFunction(() => { const main = /** @type {HTMLElement} */ (document.getElementById('main')); return main.hidden && !main.getAnimations().length }, { timeout: SLOW })
    let app = await onShelf(v, 'desk-shelf')
    ok('a folder was chosen, and its covers are on the shelf')
    await app.waitForFunction(() => { const { cds } = /** @type {any} */ (window); return cds.albums.length === 2 && cds.comics.items.length === 6 }, { timeout: SLOW })
    // Each kind of file is opened from the folder: CBZ, CBT, CBR, CB7 and EPUB by the library. The PDF is, by the page.
    const pages = await app.evaluate(async () => {
      const { cds } = /** @type {any} */ (window)
      return cds.comics.items.map((/** @type {any} */ i) => `${i.volume.kind} ${i.volume.mode ?? ''} ${i.volume.pages > 0}`)
    })
    assert.ok(pages.every((/** @type {string} */ p) => p.endsWith('true')), pages.join())
    ok(`what was in the folder is there: 2 discs, ${pages.length} volumes`)

    await app.evaluate(() => {
      const { cds } = /** @type {any} */ (window)
      cds.tutorial.skip()
      void cds.player.play(cds.albums[0].id)
    })
    await app.waitForFunction(() => { const { cds } = /** @type {any} */ (window); return cds.now.playing && cds.player.position()?.at > 0.3 }, { timeout: SLOW })
    ok('a disc plays from the folder')

    // What is behind the shelf is a picture that is asked for only when it is chosen: `quiet` sees where, and whether it was there.
    const pictures = v.sent.length
    await app.evaluate(() => { const { cds } = /** @type {any} */ (window); cds.theme.set('light'); cds.backdrop.set('room') })
    await app.waitForFunction(() => /** @type {any} */ (window).cds.backdrop.settled(), { timeout: SLOW })
    assert.ok(v.sent.slice(pictures).some(([path]) => /^\/mine\/\w+\/backdrops\/day-/.test(path)), 'the picture of the room was not brought')
    await app.evaluate(() => { const { cds } = /** @type {any} */ (window); cds.theme.set('dark'); cds.backdrop.set('plain') })
    ok('the room by day is behind it, from this page\'s own files')

    // The one that needs another file of the reader's: a PDF, which the page draws by itself.
    await app.evaluate(() => /** @type {any} */ (window).cds.showCollection('all'))
    const find = () => {
      const { cds } = /** @type {any} */ (window)
      return cds.collection === 'all' && !cds.state.then ? cds.rows.row().findIndex((/** @type {any} */ a) => a.volume?.mode === 'pdf') : -1
    }
    await app.waitForFunction(`(${find})() >= 0`, { timeout: SLOW })
    const slot = await app.evaluate(find)
    await app.evaluate((slot) => { const { cds } = /** @type {any} */ (window); Object.assign(cds.state, { goal: slot, scroll: slot }); cds.wake() }, slot)
    await app.waitForFunction(() => { const { cds } = /** @type {any} */ (window); return cds.shown() && cds.comics.state().ready }, { timeout: SLOW })
    await app.evaluate((slot) => /** @type {any} */ (window).cds.choose(slot), slot)
    await app.waitForFunction(() => { const { comics } = /** @type {any} */ (window).cds; return comics.holds() === 'hand' && comics.state().out?.phase === 'held' }, { timeout: SLOW })
    await app.evaluate(() => void /** @type {any} */ (window).cds.comics.open())
    await app.waitForFunction(() => {
      /** @type {HTMLElement | null} */ (document.querySelector('dialog.comic-ask[open] .ways button:last-child'))?.click()
      const { comics } = /** @type {any} */ (window).cds
      return comics.holds() === 'reading' && comics.reader()?.state().ready
    }, { timeout: SLOW, polling: 500 })
    await page.screenshot({ path: join(SHOTS, 'desk-pdf.png') })
    await app.waitForFunction(() => {
      const { comics } = /** @type {any} */ (window).cds
      if (/^(hand|reading)$/.test(comics.holds())) void comics.back()
      return !comics.holds()
    }, { timeout: SLOW, polling: 500 })
    ok('a PDF of the folder is read')

    // Another tab of the same shelf would write over what this one keeps.
    const second = await page.browser().newPage()
    await second.goto(page.url())
    await until(second, 'cannot', t.twice)
    assert.equal(await says(second, 'main'), '')
    await second.close()
    ok('a second tab says that the shelf is open in the other')

    // Another day.
    await page.bringToFront()
    await page.waitForFunction(async () => {
      const db = await new Promise((done) => { const q = indexedDB.open('mine'); q.onsuccess = () => done(q.result) })
      const was = await new Promise((done) => { const q = db.transaction('shelf').objectStore('shelf').get('shelf'); q.onsuccess = () => done(q.result) })
      db.close()
      return was.n === 8
    }, { timeout: SLOW, polling: 500 })
    await answer(page, { may: 'no' })
    await page.reload()
    await until(page, 'main', t.open)
    assert.equal(await says(page, 'lead'), fill(t.back_says, { n: '8', folders: 'Mine' }))
    await page.click('#main')
    await until(page, 'says', t.denied)
    assert.equal(await says(page, 'main'), t.open)
    ok('leave to read it was refused: it says so, and the shelf is still there to open')
    await answer(page, { may: 'yes' })
    await page.click('#main')
    await onShelf(v, 'desk-back')
    ok('one tap and the shelf is back')
    await answer(page, { may: 'granted' })
    await page.reload()
    app = await onShelf(v, 'desk-again')
    ok('with leave for every visit it opens by itself')

    await app.click('#more')
    await app.waitForSelector('#menu a[target="_top"]', { visible: true, timeout: SLOW })
    assert.equal(await app.$eval('#menu a[target="_top"]', (e) => e.getAttribute('href')), '/')
    await v.wait(600)
    const [foot, ...rows] = await app.$$eval('#menu .sheet-foot, #menu .sheet-foot > .row-action:not([hidden])', (all) => all.map((e) => e.getBoundingClientRect().width))
    assert.ok(rows.length > 1 && rows.every((w) => w > foot * 0.8), `the rows at the foot of the menu are squeezed: ${rows} of ${foot}`)
    await page.screenshot({ path: join(SHOTS, 'desk-menu.png') })
    await page.keyboard.press('Escape')
    await openSettings(app, 'about')
    await app.waitForSelector('#settings .in-app button', { visible: true, timeout: SLOW })
    await page.screenshot({ path: join(SHOTS, 'desk-about.png') })
    ok('the way back to the made-up shelf is in the menu, and forgetting is in Settings, About')
    const kept = () => page.evaluate(async () => {
      const pages = await (await navigator.storage.getDirectory()).getDirectoryHandle('shelfworn-volume-cache').then(() => ['pages'], () => [])
      return [...(await indexedDB.databases()).map((d) => d.name), ...pages].sort()
    })
    const before = await kept()
    for (const name of ['mine', 'prints', 'shelfworn', 'shelfworn-reader']) assert.ok(before.includes(name), `${name} is not where the shelf is kept: ${before}`)
    // Small covers and the pages of a large comic are not always there: they are put, so that it is seen that they go.
    await page.evaluate(async () => {
      await (await navigator.storage.getDirectory()).getDirectoryHandle('shelfworn-volume-cache', { create: true })
      await new Promise((done) => { const q = indexedDB.open('glimpses'); q.onsuccess = () => done(q.result.close()) })
    })
    await Promise.all([page.waitForNavigation({ timeout: SLOW }), app.$eval('#settings .in-app button', (e) => { setTimeout(() => /** @type {HTMLElement} */ (e).click()) }).catch(() => {})])
    await until(page, 'main', t.choose)
    assert.deepEqual(await page.evaluate(() => Object.keys(localStorage)), ['language'])
    // The page is making its own store again, and it may not be there yet. It has to be empty.
    assert.deepEqual((await kept()).filter((name) => name !== 'mine'), [], 'something of the shelf is still kept')
    assert.deepEqual(await page.evaluate(() => new Promise((done, failed) => {
      const asked = indexedDB.open('mine', 1)
      asked.onupgradeneeded = () => asked.result.createObjectStore('shelf')
      asked.onerror = () => failed(asked.error)
      asked.onsuccess = () => {
        const has = asked.result.transaction('shelf').objectStore('shelf').get('shelf')
        has.onsuccess = () => { asked.result.close(); done(has.result?.roots ?? []) }
      }
    })), [], 'the folder is still kept')
    ok('forgotten: it is the first day again')
    quiet(v)
    ok('it asked nobody for anything but its own files')
  } catch (error) {
    await page.screenshot({ path: join(SHOTS, 'desk-failed.png') }).catch(() => {})
    console.error(await page.evaluate(() => document.body.innerText).catch(String), v.errors)
    throw error
  } finally {
    await v.close()
  }
}

if (does('phone')) {
  // A browser that gives no lasting hold of a folder, as Firefox, Safari and most telephones: its field for one is filled.
  const t = MINE.es
  const v = await visit({ path: '/es/mine/', screen: 'phone', reduced: true, language: 'es-AR', before: async (page) => { await page.evaluateOnNewDocument(() => { delete (/** @type {any} */ (window)).showDirectoryPicker }) } })
  const { page } = v
  try {
    assert.equal(await says(page, 'main'), t.choose)
    assert.equal(await page.$eval('#made', (e) => e.getAttribute('href')), '/es/')
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'it is wider than the screen')
    await page.screenshot({ path: join(SHOTS, 'phone-start.png') })
    // A tap before the page can answer would be lost: until then the button is not one.
    await page.waitForSelector('#main:not([disabled])', { timeout: SLOW })
    const choose = async () => {
      const [chooser] = await Promise.all([page.waitForFileChooser(), page.click('#main')])
      await chooser.accept([folder])
    }
    await choose()
    const app = await onShelf(v, 'phone-shelf')
    assert.equal(await app.evaluate(() => document.documentElement.lang), 'es')
    ok('on a telephone, with a field for the folder and in Spanish, the shelf is there')
    await v.wait(2500)
    await page.reload()
    await until(page, 'main', fill(t.again, { folders: '20' }))
    await choose()
    await onShelf(v, 'phone-back')
    ok('the same folder chosen again brings it back')
    quiet(v)
  } catch (error) {
    await page.screenshot({ path: join(SHOTS, 'phone-failed.png') }).catch(() => {})
    console.error(await page.evaluate(() => document.body.innerText).catch(String), v.errors)
    throw error
  } finally {
    await v.close()
  }
}

if (does('menu')) for (const screen of /** @type {const} */ (['desk', 'phone'])) {
  const v = await visit({ path: '/mine/', screen, reduced: true, before: async (page) => {
    await page.evaluateOnNewDocument(() => { delete (/** @type {any} */ (window)).showDirectoryPicker; Object.assign(window, { asked: [], open: (/** @type {string} */ url) => void /** @type {any} */ (window).asked.push(String(url)) }) })
  } })
  const { page } = v
  try {
    await page.waitForSelector('#main:enabled', { timeout: SLOW })
    // A browser without a window may refuse to fill the screen to any page. The page outside the shelf tells which it is.
    await page.evaluate(() => addEventListener('click', () => {
      document.documentElement.requestFullscreen().then(() => document.exitFullscreen()).then(() => 'filled', String).then((said) => Object.assign(window, { filling: said }))
    }, { once: true }))
    await page.click('h1')
    const filling = await (await page.waitForFunction(() => /** @type {any} */ (window).filling, { timeout: SLOW })).jsonValue()
    const [chooser] = await Promise.all([page.waitForFileChooser(), page.click('#main')])
    await chooser.accept([folder])
    const app = await onShelf(v, `menu-${screen}-shelf`)
    // The comics may still be coming, and with them their part of Settings.
    await app.waitForFunction(() => /** @type {any} */ (window).cds.comics?.items.length === 6, { timeout: SLOW })
    await openSettings(app, 'general')
    const sections = await app.$$eval('#settings [data-section]', (all) => all.filter((e) => !(/** @type {HTMLElement} */ (e).hidden)).map((e) => String(/** @type {HTMLElement} */ (e).dataset.section)))
    // New versions come with the page: there is nothing to look for.
    assert.deepEqual(sections, ['general', 'appearance', 'sound', 'reading', 'controls', 'support', 'about'])
    const seen = []
    for (const section of sections) {
      await openSettings(app, section)
      await page.screenshot({ path: join(SHOTS, `menu-${screen}-${section}.png`) })
      // Each is used as what it is, and looked at after. What opens a window of its own comes after these.
      const did = await app.evaluate(async (section) => {
        const wait = (/** @type {number} */ ms) => new Promise((done) => setTimeout(done, ms))
        const place = () => /** @type {HTMLElement} */ (document.querySelector('#settings .set-place:not([hidden])'))
        const out = /** @type {string[]} */ ([])
        /** @param {HTMLElement} at */
        const use = async (at) => {
          for (const row of /** @type {HTMLElement[]} */ ([...at.querySelectorAll('[data-set]')])) {
            if (!row.checkVisibility()) continue
            const id = String(row.dataset.set)
            // A browser fills the screen only for a real press.
            if (id === 'full') { out.push('own full'); continue }
            const buttons = /** @type {HTMLButtonElement[]} */ ([...row.querySelectorAll('[data-key]')])
            const was = buttons.find((b) => b.getAttribute('aria-pressed') === 'true')
            let works = true
            if (buttons.length) {
              for (const b of [...buttons.filter((b) => b !== was), was]) {
                if (!b) { works = false; continue }
                b.click()
                await wait(id === 'language' ? 400 : 60)
                works &&= b.getAttribute('aria-pressed') === 'true'
              }
            } else if (row.getAttribute('role') === 'switch') {
              for (let n = 0; n < 2; n++) {
                const on = row.getAttribute('aria-checked')
                row.click()
                await wait(60)
                works &&= row.getAttribute('aria-checked') !== on
              }
            } else if (row.querySelector('input')) {
              const input = /** @type {HTMLInputElement} */ (row.querySelector('input'))
              const was = input.value
              for (const to of [input.max, was]) {
                input.value = to
                input.dispatchEvent(new Event('input', { bubbles: true }))
                await wait(60)
                works &&= input.value === to && !input.disabled
              }
            } else if (row.querySelector('.steps')) {
              const says = () => row.querySelector('.step-value')?.textContent
              const was = says()
              for (const [press, back] of [['.closer', '.farther'], ['.farther', '.closer']]) {
                const b = /** @type {HTMLButtonElement} */ (row.querySelector(press))
                if (b.disabled) continue
                b.click()
                await wait(60)
                works &&= says() !== was
                ;/** @type {HTMLButtonElement} */ (row.querySelector(back)).click()
                await wait(60)
              }
            } else if (row instanceof HTMLAnchorElement) works = row.href.startsWith('https://')
            else if (row.querySelector('.fact')) works = Boolean(row.querySelector('.fact')?.textContent)
            else if (row.tagName !== 'BUTTON') works = Boolean(row.textContent?.trim())
            else if (id === 'fine') {
              row.click()
              await wait(300)
              await use(place())
              ;/** @type {HTMLElement} */ (document.querySelector('#settings .set-back')).click()
              await wait(300)
              works = place().dataset.place === section
            } else out.push(`own ${id}`)
            out.push(`${works ? 'ok' : 'NO'} ${id}`)
          }
        }
        await use(place())
        return out
      }, section)
      seen.push(...did.map((d) => `${section}: ${d}`))
      for (const id of did.filter((d) => d.startsWith('own ')).map((d) => d.slice(4))) {
        await openSettings(app, section)
        if (id === 'full') {
          if (filling !== 'filled') {
            await app.evaluate(() => {
              document.documentElement.requestFullscreen = () => Element.prototype.requestFullscreen.call(document.documentElement).catch((error) => void Object.assign(window, { refused: `${document.fullscreenEnabled} ${error}` }))
            })
            await app.click('#settings [data-set="full"]')
            const refused = await (await app.waitForFunction(() => /** @type {any} */ (window).refused, { timeout: SLOW })).jsonValue()
            assert.equal(refused, `true ${filling}`, 'the shelf is refused what the page outside is not')
            console.log(`full screen: this browser refuses it to the page outside too (${filling}); the shelf asks for it and may`)
            continue
          }
          for (const on of [true, false]) {
            await app.click('#settings [data-set="full"]')
            await app.waitForFunction((on) => Boolean(document.fullscreenElement) === on && document.querySelector('#settings [data-set="full"]')?.getAttribute('aria-checked') === String(on), { timeout: SLOW }, on)
          }
          seen.push('appearance: ok full')
          continue
        }
        await app.$eval(`#settings [data-set="${id}"]`, (e) => /** @type {HTMLElement} */ (e).click())
        const shows = /** @type {Record<string, string>} */ ({ folders: '#music[open]', comicFolders: '#comics[open]', tutorial: '#tutorial, .tutorial' })[id]
        if (id === 'report') assert.match(String(await app.evaluate(() => /** @type {any} */ (window).asked.at(-1))), /^https:\/\/github\.com\/icacerescai\/shelfworn\/issues\/new\?/)
        else {
          assert.ok(shows, `${id} is new, and nobody has said what it does here`)
          await app.waitForSelector(shows, { visible: true, timeout: SLOW })
          await page.screenshot({ path: join(SHOTS, `menu-${screen}-${id}.png`) })
          await app.evaluate(() => { for (const e of document.querySelectorAll('dialog[open]')) /** @type {HTMLDialogElement} */ (e).close() })
        }
      }
    }
    console.log(seen.join('\n'))
    assert.deepEqual(seen.filter((s) => s.includes(' NO ')), [], 'there is something in Settings that does nothing here')
    quiet(v)
    ok(`Settings, ${screen}: each of its ${seen.filter((s) => / ok /.test(s)).length} things does what it says`)
  } catch (error) {
    await page.screenshot({ path: join(SHOTS, `menu-${screen}-failed.png`) }).catch(() => {})
    console.error(v.errors)
    throw error
  } finally {
    await v.close()
  }
}

if (does('unable')) for (const [what, text, how] of /** @type {[string, string, Parameters<typeof visit>[0]][]} */ ([
  ['no 3D', MINE.en.flat, { webgl: false }],
  ['nothing can be kept', MINE.en.unkept, { before: async (page) => { await page.evaluateOnNewDocument(() => { IDBFactory.prototype.open = () => { throw new DOMException('no', 'SecurityError') } }) } }],
  ['the page does not run', MINE.en.cannot, { gate: (path) => !/\/mine\.js$/.test(path) }]
])) {
  const v = await visit({ path: '/mine/', screen: 'desk', ...how })
  try {
    await until(v.page, 'cannot', text)
    await v.page.waitForFunction(() => document.getElementById('cannot')?.checkVisibility(), { timeout: SLOW })
    assert.equal(await says(v.page, 'main'), '', 'there is a button that does nothing')
    assert.ok(await says(v.page, 'made'), 'there is no way to the made-up shelf')
    ok(`${what}: it says so, and the made-up shelf is one tap away`)
  } finally {
    await v.close()
  }
}
process.exit()
