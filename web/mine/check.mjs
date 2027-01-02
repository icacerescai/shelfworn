// node web/mine/check.mjs [start|wait|desk|phone|unable]: somebody opens a folder of their own at /mine/ of web/dist, in a hidden Chrome, with a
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
const parts = ['start', 'wait', 'desk', 'phone', 'unable'].filter((p) => process.argv.includes(p))
const does = (/** @type {string} */ part) => !parts.length || parts.includes(part)
const fill = (/** @type {string} */ text, /** @type {Record<string, string>} */ what) => text.replace(/\{(\w+)\}/g, (_, k) => what[k])
const says = (/** @type {Page} */ page, /** @type {string} */ id) => page.$eval(`#${id}`, (e) => (/** @type {HTMLElement} */ (e).checkVisibility() ? e.textContent?.trim() ?? '' : ''))
/** The two ways in, in the order they are seen, and which is full. */
const ways = (/** @type {Page} */ page) => page.$$eval('#main, #sample', (all) => all.map((e) => `${e.id}${e.classList.contains('plain') ? '' : ' full'}`))
const until = (/** @type {Page} */ page, /** @type {string} */ id, /** @type {string} */ text) => page.waitForFunction((id, text) => document.getElementById(id)?.textContent?.trim() === text, { timeout: SLOW }, id, text)
const ok = (/** @type {string} */ what) => console.log(`ok ${what}`)

/** The shelf is open, and there is something to see on it: the app says it is ready before its covers have come down. @param {Visit} v @param {string} name */
async function onShelf(v, name) {
  const { page } = v
  await page.waitForFunction(() => document.getElementById('app')?.classList.contains('in'), { timeout: SLOW })
  assert.equal(await page.evaluate(() => /** @type {any} */ (window).letInBare), false, 'it was let in with nothing on its shelf: black for a moment')
  const { width, height } = /** @type {{ width: number, height: number }} */ (page.viewport())
  const clip = { x: width * 0.3, y: height * 0.35, width: width * 0.4, height: height * 0.3 }
  for (const end = performance.now() + SLOW; ;) {
    const { channels } = await sharp(await page.screenshot({ clip })).stats()
    if (Math.max(...channels.slice(0, 3).map((c) => c.mean)) > 34) break // the ground alone is 26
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

/** Remembers whether the app had something on its shelf at the moment it was let in: with nothing it is black, in either light. */
const watchDoor = (/** @type {Page} */ page) => page.evaluateOnNewDocument(() => {
  addEventListener('DOMContentLoaded', () => {
    const app = /** @type {HTMLIFrameElement | null} */ (document.getElementById('app'))
    if (app) new MutationObserver(() => { if (app.classList.contains('in')) /** @type {any} */ (window).letInBare ??= app.contentDocument?.body.classList.contains('bare') }).observe(app, { attributeFilter: ['class'] })
  })
})

/** Folders of the browser's own store, which it lets a page read, stand for those of the person; and `answers` for what is said in its windows. */
async function standIn(/** @type {Page} */ page) {
  await watchDoor(page)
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
      // On a telephone there is seldom a folder to choose: there the sample shelf is the first and the strong one.
      assert.deepEqual(words, [t.title, t.lead, ...(screen === 'desk' ? [t.choose, t.drop, t.made] : [t.made, t.choose]), t.other_language, 'Windows', 'Android', t.privacy])
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth && document.documentElement.scrollHeight <= innerHeight), 'it does not fit')
      const tops = await page.$$eval('#ways a', (all) => all.map((a) => Math.round(a.getBoundingClientRect().top)))
      assert.deepEqual([...new Set(tops)].map((top) => tops.filter((t) => t === top).length), screen === 'desk' ? [4] : [2, 2], 'a pill is left alone at the foot')
      assert.deepEqual(await page.evaluate(() => ['main', 'sample'].map((id) => document.getElementById(id)?.classList.contains('plain'))), screen === 'phone' ? [true, false] : [false, true])
      const strong = screen === 'phone' ? '#sample' : '#main'
      assert.deepEqual(await beat(page, screen === 'phone' ? '#main' : '#sample'), [], 'both beat')
      await page.screenshot({ path: join(SHOTS, `start-${lang}-${screen}.png`) })
      assert.deepEqual(await beat(page, strong), theirs, 'it does not beat as the door of the site')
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

/** @typedef {{ what: string, box: number[] }} Piece */
/** What is seen of the start page, and where each piece of it is: a sheet over the whole window is seen too. @param {Page} page */
const seen = (page) => page.evaluate(() => ({
  words: /** @type {string} */ (document.body.innerText).split('\n').map((w) => w.trim()).filter(Boolean),
  places: [...document.querySelectorAll('main, main *')].filter((e) => e.checkVisibility({ visibilityProperty: true })).map((e) => {
    const { x, y, width, height } = e.getBoundingClientRect()
    return { what: `${e.id || e.tagName} ${getComputedStyle(e).fontSize}`, box: [x, y, width, height] }
  })
}))
/** The same pieces, each where it was: the browser's own rounding is not a move. @param {Piece[]} now @param {Piece[]} was */
function still(now, was) {
  assert.deepEqual(now.map((p) => p.what), was.map((p) => p.what))
  for (const [i, { what, box }] of now.entries()) assert.ok(box.every((n, j) => Math.abs(n - was[i].box[j]) < 0.5), `${what} moved from ${was[i].box} to ${box}`)
}
// A folder held over the page: one sentence, said by the button itself, and nothing else moves.
if (does('start')) {
  for (const lang of /** @type {const} */ (['en', 'es'])) for (const screen of /** @type {const} */ (['desk', 'tablet'])) for (const theme of ['light', 'dark']) {
    const t = MINE[lang]
    const v = await visit({ path: lang === 'en' ? '/mine/' : '/es/mine/', screen, reduced: true, before: (page) => page.evaluateOnNewDocument((theme) => localStorage.setItem('theme', theme), theme).then(() => {}) })
    const { page } = v
    try {
      await page.waitForSelector('#main:enabled', { timeout: SLOW })
      const before = await seen(page)
      const cdp = await page.createCDPSession()
      const data = { items: [], files: [resolve('dist/mine-made/odd')], dragOperationsMask: 1 }
      const drag = (/** @type {'dragEnter' | 'dragOver'} */ type, x = 5, y = 5) => cdp.send('Input.dispatchDragEvent', { type, x, y, data })
      await drag('dragEnter')
      // From the ground to the button, on to the words above it and back: it is held all along.
      for (const id of ['main', 'lead', 'main']) {
        const box = await (await page.$(`#${id}`))?.boundingBox()
        assert.ok(box)
        await drag('dragOver', box.x + box.width / 2, box.y + box.height / 2)
        await drag('dragOver', box.x + box.width / 2, box.y + box.height / 2)
      }
      const held = await seen(page)
      await page.screenshot({ path: join(SHOTS, `held-${lang}-${screen}-${theme}.png`) })
      const without = (/** @type {string[]} */ all) => all.filter((w) => w !== t.choose && w !== t.drop && w !== t.drop_now)
      assert.equal(await says(page, 'main'), t.drop_now, 'the button does not say it')
      assert.equal(held.words.filter((w) => w === t.drop_now).length, 1, 'it is said twice')
      assert.ok(!held.words.includes(t.choose) && !held.words.includes(t.drop), 'the other sentences stay')
      assert.deepEqual(without(held.words), without(before.words))
      still(held.places, before.places.filter((p) => !p.what.startsWith('drop ')))
      // It leaves the window: no tool can take it out, so what the browser says then is said for it.
      await page.$eval('#main', (e) => e.dispatchEvent(new DragEvent('dragleave', { bubbles: true })))
      const after = await seen(page)
      assert.deepEqual(after.words, before.words, 'it does not say again what it said')
      still(after.places, before.places)
      assert.deepEqual([v.outside, v.errors], [[], []])
      ok(`a folder held over the page, ${lang}, ${screen}, ${theme}: the button says it, once, and nothing moves`)
    } finally {
      await v.close()
    }
  }
}

/** Notes what is seen in every picture from the choice until the shelf, what the site would count, and how often the card is waited for with nothing drawn since the last time. @param {Page} page */
const watchWait = (page) => page.evaluateOnNewDocument(() => {
  const all = /** @type {any} */ (window)
  if (window !== top) {
    const gl = WebGL2RenderingContext.prototype
    all.idle = 0
    let drew = false
    for (const draw of /** @type {const} */ (['drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced'])) {
      const was = /** @type {(...of: any[]) => void} */ (gl[draw])
      Object.assign(gl, { [draw](/** @type {any[]} */ ...of) { drew = true; was.apply(this, of) } })
    }
    const { fenceSync } = gl
    gl.fenceSync = function (...of) {
      if (!drew) all.idle++
      drew = false
      return fenceSync.apply(this, of)
    }
    return
  }
  localStorage.setItem('count-visits', 'on')
  /** @type {string[]} */
  const told = JSON.parse(sessionStorage.getItem('told') ?? '[]')
  // A counter that sends nothing.
  all.umami = { track(/** @type {(page: object) => { name?: string, data?: object }} */ make) {
    const { name, data } = make({})
    told.push([name, ...Object.values(data ?? {})].join(' '))
    sessionStorage.setItem('told', JSON.stringify(told))
  } }
  /** @type {Set<string>} */
  const waits = all.waits = new Set()
  const look = () => {
    requestAnimationFrame(look)
    const at = (/** @type {string} */ id) => /** @type {HTMLElement | null} */ (document.getElementById(id))
    const [main, bar, dots] = [at('main'), /** @type {HTMLProgressElement | null} */ (at('reading')), at('dots')]
    if (!main?.hidden || at('app')?.classList.contains('in')) return
    const moves = bar?.checkVisibility() ? (bar.value < bar.max ? 'bar' : 'FULL BAR') : dots?.checkVisibility() && dots.getAnimations({ subtree: true }).length === 3 ? 'dots' : 'NOTHING MOVES'
    waits.add(`${moves}: ${at('says')?.textContent?.replace(/[\d.,]+/g, 'n') || 'NO WORDS'}`)
  }
  look()
})
// From the choice until the shelf: it never looks stuck, it does not wait for nothing, and a folder with nothing is said and counted.
if (does('wait')) for (const lang of /** @type {const} */ (['en', 'es'])) {
  const t = MINE[lang]
  const v = await visit({ path: lang === 'en' ? '/mine/' : '/es/mine/', screen: 'phone', before: async (page) => { await standIn(page); await watchWait(page) } })
  const { page } = v
  const told = () => page.evaluate(() => JSON.parse(sessionStorage.getItem('told') ?? '[]').filter((/** @type {string} */ what) => what.startsWith('folder ')))
  const waited = () => page.evaluate(() => [.../** @type {any} */ (window).waits])
  const stuck = (/** @type {string[]} */ seen) => seen.filter((what) => /FULL BAR|NOTHING MOVES|NO WORDS/.test(what))
  try {
    await page.waitForSelector('#main:enabled', { timeout: SLOW })
    await lay(page, 'Empty', [], [])
    await lay(page, 'Broken', ['dist/mine-made/odd/broken.cbz'], ['broken.cbz'])
    await lay(page, 'Mine', files, files.map((f) => relative(folder, f).replaceAll('\\', '/')))
    for (const [n, [name, why]] of /** @type {const} */ ([['Empty', 'none'], ['Empty', 'none'], ['Broken', 'unread']]).entries()) {
      await answer(page, { choose: name })
      await page.click('#main')
      await page.waitForFunction((n) => JSON.parse(sessionStorage.getItem('told') ?? '[]').filter((/** @type {string} */ what) => what === 'folder nothing').length === n + 1, { timeout: 15000 }, n)
      await until(page, 'says', fill(t[why], { folder: name }))
      assert.equal(await says(page, 'main'), t.other, 'the button does not say what to do next')
      if (n === 1) await page.screenshot({ path: join(SHOTS, `nothing-${lang}.png`) })
    }
    assert.deepEqual(await told(), Array.from({ length: 3 }, () => ['folder tapped', 'folder chosen', 'folder nothing']).flat())
    ok(`nothing in the folder, ${lang}, twice, and nothing that opens: it says what to do next, and it is counted at once`)

    await answer(page, { choose: 'Mine' })
    await page.click('#main')
    const app = await onShelf(v, `waited-${lang}`)
    const first = await waited()
    assert.deepEqual(stuck(first), [], `it looked stuck: ${first.join(' | ')}`)
    assert.ok(first.includes(`dots: ${t.opening}`), first.join(' | '))
    const idle = await app.evaluate(() => /** @type {any} */ (window).idle)

    assert.equal(idle, 0, 'the card was waited for with nothing to draw: a quarter of a second each time')
    assert.equal((await told()).at(-1), 'folder chosen')
    await page.reload()
    await onShelf(v, `waited-again-${lang}`)
    assert.deepEqual(await waited(), [`dots: ${t.opening}`], 'coming back it looked stuck')
    ok(`the wait, ${lang}, for a folder and for coming back: something moves and says what it is, in every picture`)
  } catch (error) {
    await page.screenshot({ path: join(SHOTS, `wait-${lang}-failed.png`) }).catch(() => {})
    throw error
  } finally {
    await v.close()
  }
}

if (does('desk')) {
  const t = MINE.en
  const v = await visit({ path: '/mine/', screen: 'desk', reduced: true, before: standIn })
  const { page } = v
  try {
    await until(page, 'drop', t.drop)
    assert.equal(await says(page, 'main'), t.choose)
    assert.equal(await page.$eval('#sample', (e) => e.getAttribute('href')), '/#look')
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
      assert.equal(await says(page, 'main'), t.other)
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
    // Left sounding, on a slow machine it goes on long enough to count as listened to, and the count below would be one more.
    await app.evaluate(() => void /** @type {any} */ (window).cds.player.pause())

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

    const counted = () => page.evaluate(() => JSON.parse(localStorage.getItem('uses') ?? '[]').length)
    await app.evaluate(() => { const { cds } = /** @type {any} */ (window); cds.uses.listened('made-up', 600); cds.settings.open('general') })
    // Where all is slow, the disc that was played has sounded long enough to be counted too.
    const uses = await counted()
    assert.ok(uses > 0, 'what was listened to is not counted')
    await app.waitForSelector('#settings [data-set=forgetUses]', { visible: true, timeout: SLOW })
    await app.evaluate(() => /** @type {HTMLElement} */ (document.querySelector('#settings [data-set=forgetUses]')).click())
    await app.waitForSelector('#forget-uses[open]', { visible: true, timeout: SLOW })
    assert.equal(await counted(), uses, 'it was deleted before the answer')
    await app.evaluate(() => /** @type {HTMLElement} */ (document.querySelector('#forget-uses button:not(.main)')).click())
    await app.waitForSelector('#forget-uses[open]', { hidden: true, timeout: SLOW })
    assert.equal(await counted(), 0, 'what was listened to is still counted')
    await page.reload()
    app = await onShelf(v, 'desk-uncounted')
    assert.equal(await counted(), 0, 'the count came back')
    ok('what was listened to and read is deleted once asked, and the shelf is still there')

    // The buttons leave by themselves, and come back for a mouse that travels: one that is there at once would press the shelf.
    await page.mouse.move(640, 360)
    await page.mouse.move(1000, 200, { steps: 4 })
    await app.click('#more')
    await app.waitForSelector('#menu a[target="_top"]', { visible: true, timeout: SLOW })
    assert.equal(await app.$eval('#menu a[target="_top"]', (e) => e.getAttribute('href')), '/#look')
    await v.wait(600)
    const [foot, ...rows] = await app.$$eval('#menu .sheet-foot, #menu .sheet-foot > .row-action:not([hidden])', (all) => all.map((e) => e.getBoundingClientRect().width))
    assert.ok(rows.length > 1 && rows.every((w) => w > foot * 0.45), `what is at the foot of the menu is squeezed, it goes two by two at least: ${rows} of ${foot}`)
    await page.screenshot({ path: join(SHOTS, 'desk-menu.png') })
    await page.keyboard.press('Escape')
    await app.evaluate(() => /** @type {HTMLElement} */ (document.querySelector('#menu .settings-row')).click())
    await app.evaluate(() => /** @type {HTMLElement} */ (document.querySelector('#settings [data-section=about]')).click())
    await app.waitForSelector('#settings .in-app button', { visible: true, timeout: SLOW })
    await page.screenshot({ path: join(SHOTS, 'desk-about.png') })
    ok('the way back to the made-up shelf is in the menu, and forgetting is in Settings')
    const kept = () => page.evaluate(async () => {
      const pages = await (await navigator.storage.getDirectory()).getDirectoryHandle('shelfworn-volume-cache').then(() => ['pages'], () => [])
      return [...(await indexedDB.databases()).map((d) => d.name), ...pages].sort()
    })
    const before = await kept()
    for (const name of ['mine', 'prints', 'wall', 'shelfworn', 'shelfworn-reader']) assert.ok(before.includes(name), `${name} is not where the shelf is kept: ${before}`)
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
  const v = await visit({ path: '/es/mine/', screen: 'phone', reduced: true, language: 'es-AR', before: async (page) => { await watchDoor(page); await page.evaluateOnNewDocument(() => { delete (/** @type {any} */ (window)).showDirectoryPicker }) } })
  const { page } = v
  try {
    assert.equal(await says(page, 'main'), t.choose)
    assert.equal(await page.$eval('#sample', (e) => e.getAttribute('href')), '/es/#look')
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'it is wider than the screen')
    await page.screenshot({ path: join(SHOTS, 'phone-start.png') })
    // A tap before the page can answer would be lost: until then the button is not one.
    await page.waitForSelector('#main:not([disabled])', { timeout: SLOW })
    assert.deepEqual(await ways(page), ['sample full', 'main'], 'on a telephone with Android the made-up shelf goes first')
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

/** An iPhone as it says it is, with a version of iOS, and with no other way to choose than the field of the page. */
const iphone = (/** @type {string} */ version) => ({ screen: /** @type {const} */ ('phone'), before: async (/** @type {Page} */ page) => {
  await page.setUserAgent(`Mozilla/5.0 (iPhone; CPU iPhone OS ${version} like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Safari/604.1`)
  await page.evaluateOnNewDocument(() => { delete (/** @type {any} */ (window)).showDirectoryPicker })
} })
if (does('unable')) {
  const v = await visit({ path: '/mine/', ...iphone('18_4') })
  try {
    await v.page.waitForSelector('#main:enabled', { timeout: SLOW })
    assert.equal(await says(v.page, 'main'), MINE.en.choose)
    assert.deepEqual(await ways(v.page), ['main full', 'sample'], 'its own folder is not what there is to press first')
    ok('an iPhone with iOS 18.4: it is asked for a folder, and the made-up shelf goes after it')
  } finally {
    await v.close()
  }
}
// Safari before its version 26 lends no decoder: the shelf opens, and most music stays silent.
if (does('unable')) for (const lends of [false, true]) {
  const v = await visit({ path: '/mine/', screen: 'desk', before: async (page) => { if (!lends) await page.evaluateOnNewDocument(() => { delete (/** @type {any} */ (window)).AudioDecoder }) } })
  try {
    await v.page.waitForSelector('#main:enabled', { timeout: SLOW })
    assert.equal(await says(v.page, 'unheard'), lends ? '' : MINE.en.unheard)
    ok(lends ? 'a browser that plays MP3 and FLAC: nothing is said of it' : 'a browser that does not play MP3 or FLAC says so before a folder is chosen')
  } finally {
    await v.close()
  }
}
if (does('unable')) for (const [what, text, how] of /** @type {[string, string, Parameters<typeof visit>[0]][]} */ ([
  ['an iPhone that cannot choose folders', MINE.en.nofolder, iphone('18_3')],
  ['no 3D', MINE.en.flat, { webgl: false }],
  ['nothing can be kept', MINE.en.unkept, { before: async (page) => { await page.evaluateOnNewDocument(() => { IDBFactory.prototype.open = () => { throw new DOMException('no', 'SecurityError') } }) } }],
  ['the page does not run', MINE.en.cannot, { gate: (path) => !/\/mine\.js$/.test(path) }]
])) {
  const v = await visit({ path: '/mine/', screen: 'desk', ...how })
  try {
    await until(v.page, 'cannot', text)
    await v.page.waitForFunction(() => document.getElementById('cannot')?.checkVisibility(), { timeout: SLOW })
    assert.equal(await says(v.page, 'main'), '', 'there is a button that does nothing')
    assert.ok(await says(v.page, 'sample'), 'there is no way to the made-up shelf')
    ok(`${what}: it says so, and the made-up shelf is one tap away`)
  } finally {
    await v.close()
  }
}
process.exit()
