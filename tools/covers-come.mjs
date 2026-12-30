// While the shelf is on its way and nothing else is there to see, the covers of what comes are hung on the screen as they are
// read and a word says that it opens: after a press that ended the signature, once the signature has played whole, on a page
// that starts without it, and behind the panel while the folders are read for the first time. Never over the signature. With
// less movement asked for they are there too, and only do not move. Once the shelf is there, nothing of it is left.
// With many discs and a few comics and books, the three kinds are among them.
// The word is over what is left of the signature, and the guide of the first time waits for the shelf.
// They are small copies from another day, or from the first reading: to open, no cover is asked for whole.
// The word is also said where a panel or a list takes long, and never where it does not.
// All made up; what takes long is kept back until this lets it go. The pictures are left in shots/covers-come/.
//
//   node tools/covers-come.mjs [--only pc|phone|mixed|word]
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { openPage } from './browser.mjs'
import { openPhone } from './made-phone.mjs'
import { comicsCome, openApp } from './comics/app.mjs'
import { photoPdf } from './comics/pdf.mjs'
import { again as copied, makeShelves } from './made-shelves.mjs'
import { pretendCollection } from './pretend.mjs'

/** @typedef {import('puppeteer-core').Page} Page */
const only = process.argv[2] === '--only' ? process.argv[3] : null
const shots = 'shots/covers-come'
await mkdir(shots, { recursive: true })
const ok = (/** @type {string} */ text) => console.log(`ok: ${text}`)
const wait = (/** @type {number} */ ms) => new Promise((resolve) => setTimeout(resolve, ms))

/** Runs in the page: what the shelf is built of waits for `letGo`, while its list and its covers come. */
function world() {
  // The made-up telephone says of every page that the signature was seen already.
  if (sessionStorage.getItem('signs')) sessionStorage.removeItem('signed')
  const it = /** @type {any} */ (window)
  const ask = window.fetch
  // By the page itself: the shelf's own are asked for by its painters. The telephone's page asks its library by a channel.
  it.whole = []
  const note = (/** @type {string} */ url) => { if (/^\/api\/(cover|comic)\/[^?]*$/.test(url)) it.whole.push(url) }
  const say = BroadcastChannel.prototype.postMessage
  BroadcastChannel.prototype.postMessage = function (/** @type {any} */ said) {
    if (typeof said?.url === 'string') note(said.url)
    if (/^\/api\/comics(\?|$)/.test(said?.url)) it.comicsAsked ??= performance.now()
    return say.call(this, said)
  }
  // What there is as the guide comes, in the same moment.
  new MutationObserver(() => {
    const guide = document.getElementById('tutorial')
    if (guide && !guide.hidden) it.guideOver ??= document.querySelector('.wall:not(.gone)') ? 'covers' : 'shelf'
  }).observe(document, { subtree: true, attributes: true, attributeFilter: ['hidden'] })
  const kept = new Promise((resolve) => { it.letGo = () => resolve(null) })
  window.fetch = async (what, how) => {
    if ((what instanceof Request ? what.url : String(what)).includes('/models/')) {
      it.listed ??= performance.now() // the stage is asked for once the list is there
      await kept
    }
    note(String(what))
    return ask(what, how)
  }
}

/** @param {Page} page */
const there = (page) => page.evaluate(() => {
  const waits = document.querySelector('#waits.on')
  const over = document.getElementById('signature')
  const height = (/** @type {Element | null} */ e) => Number(e && getComputedStyle(e).zIndex)
  return {
    // The word is seen, and the dots that said the same are not.
    seen: !over || (height(waits) > height(over) && Number(getComputedStyle(/** @type {Element} */ (document.getElementById('signature-waiting'))).opacity) < 0.01),
    covers: document.querySelectorAll('.wall canvas').length,
    moving: document.getAnimations().filter((a) => /** @type {KeyframeEffect} */ (a.effect).target?.closest('.wall')).length,
    says: waits?.textContent ?? '',
    signature: Boolean(document.getElementById('signature')),
    shelf: Boolean(/** @type {any} */ (window).cds?.begun)
  }
})
/** Waits for the covers and the word, with no shelf yet. @param {Page} page @param {string} name @param {boolean} [still] @param {number} [least] */
async function come(page, name, still = false, least = 8) {
  const from = performance.now()
  await page.waitForFunction((least) => document.querySelectorAll('.wall canvas').length >= least && document.querySelector('#waits.on'), { polling: 50, timeout: 20000 }, least)
    .catch(async () => assert.fail(`${name}: nothing to see while the shelf comes: ${JSON.stringify(await there(page))}`))
  const took = performance.now() - from
  if (still) assert.equal((await there(page)).moving, 0, `${name}: covers move for somebody who asks for less of it`)
  await wait(600)
  const got = await there(page)
  assert.equal(got.shelf, false, `${name}: the shelf was not kept back, so this proves nothing`)
  assert.match(got.says, /^Opening/, `${name}: it does not say that it opens`)
  assert.ok(got.seen, `${name}: what says that it opens is under the signature`)
  assert.deepEqual(await page.evaluate(() => /** @type {any} */ (window).whole), [], `${name}: covers are asked for whole while it opens`)
  await page.screenshot({ path: `${shots}/${name.replaceAll(' ', '-')}.png` })
  await page.evaluate(() => /** @type {any} */ (window).letGo())
  await page.waitForFunction(() => /** @type {any} */ (window).cds?.begun && !document.getElementById('signature') && !document.querySelector('.wall') && !document.querySelector('#waits.on'), { polling: 50, timeout: 60000 })
    .catch(async () => assert.fail(`${name}: something of it stays with the shelf there: ${JSON.stringify(await there(page))}`))
  ok(`${name}: ${got.covers} covers and “${got.says}” (${Math.round(took)} ms to see them), and none once the shelf is there`)
}
const movement = (/** @type {Page} */ page, /** @type {'reduce' | 'no-preference'} */ value) => page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value }])
/** Opens the page as another day would, or as the same window again. @param {Page} page @param {boolean} signs */
async function again(page, signs) {
  await page.evaluate((signs) => {
    sessionStorage.setItem('signed', '1')
    sessionStorage.setItem('signs', signs ? 'yes' : '')
  }, signs)
  await page.reload()
}

async function pc() {
  const { page, close } = await openPage({ width: 1280, height: 720, gpu: false, query: 'light&sharp=0.6', collection: pretendCollection(300), first: true, signature: true })
  try {
    // The first day there is nothing small yet. The shelf leaves it for the next one.
    // It leaves those of where it opens, which it knows from its first picture: that is after it has begun, and asks for their prints.
    await page.waitForFunction(() => { const { cds } = /** @type {any} */ (window); return cds?.begun && cds.skins.size > 0 }, { timeout: 60000 })
    // It is in the middle of a large collection: those it leaves are not the first of the list.
    await page.evaluate(() => { const { cds } = /** @type {any} */ (window); cds.freeze?.(false); cds.state.goal = cds.state.scroll = 150 })
    const small = () => page.evaluate(() => new Promise((/** @type {(n: number) => void} */ done) => {
      const asked = indexedDB.open('wall', 1)
      asked.onupgradeneeded = () => asked.result.createObjectStore('wall')
      asked.onsuccess = () => {
        const all = asked.result.transaction('wall').objectStore('wall').count()
        all.onsuccess = () => { asked.result.close(); done(all.result) }
      }
    }))
    let least = 0
    for (const end = performance.now() + 60000; least < 8; await wait(300)) {
      assert.ok(performance.now() < end, `the shelf leaves no small covers for another day: ${least} of 8`)
      least = await small()
    }
    await page.evaluateOnNewDocument(world)
    await movement(page, 'no-preference')
    await again(page, true)
    await page.waitForFunction(() => performance.getEntriesByName('signature begins').length && /** @type {any} */ (window).listed, { polling: 20, timeout: 60000 })
    await wait(1000)
    const under = await there(page)
    assert.deepEqual([under.signature, under.covers, under.says], [true, 0, ''], 'something is shown over the signature while it plays')
    ok('while the signature plays there is nothing but it')
    await page.mouse.click(640, 360)
    await come(page, 'the signature ended with a click', false, least)

    await again(page, true)
    await come(page, 'the signature played whole')

    // As the first time, once the folders are chosen: with nothing kept of anybody, the guide comes too.
    await page.evaluate(() => localStorage.clear())
    await again(page, false)
    await come(page, 'a page without the signature')
    // It is there in the moment the shelf is. Puppeteer's own wait goes into the page, which draws meanwhile: it took eight seconds to see it.
    await page.waitForFunction(() => /** @type {any} */ (window).guideOver, { timeout: 10000 }).catch(() => assert.fail('the guide does not come with the shelf'))
    assert.equal(await page.evaluate(() => /** @type {any} */ (window).guideOver), 'shelf', 'the guide of the first time comes over the covers, with no shelf yet')
    ok('the guide of the first time waits for the shelf')

    await movement(page, 'reduce')
    await page.evaluate(() => localStorage.setItem('theme', 'light'))
    await again(page, true)
    await page.waitForSelector('#signature')
    await page.mouse.click(640, 360)
    await come(page, 'on the light page', true)
    await again(page, false)
    await come(page, 'less movement', true)
  } finally {
    await close()
  }
}

async function phone() {
  const { page, port, wrong, close } = await openPhone({ discs: 26, reading: 60 })
  try {
    await page.evaluateOnNewDocument(world)
    await movement(page, 'no-preference')
    await page.goto(`http://127.0.0.1:${port}/`)
    await page.waitForSelector('#music[open]', { timeout: 60000 })
    await page.tap('#choose')
    await page.waitForFunction(() => {
      const covers = document.querySelectorAll('.wall canvas').length
      return document.querySelector('#music[open]') && covers >= 4
    }, { polling: 20, timeout: 60000 }).catch(() => assert.fail('the first reading: no covers behind the panel'))
    const n = (await there(page)).covers
    await page.screenshot({ path: `${shots}/the-first-reading.png` })
    ok(`the first reading: ${n} covers behind the panel before the shelf`)
    await page.waitForSelector('#done:enabled', { timeout: 60000 })
    await page.tap('#done')
    await page.waitForFunction(() => !document.querySelector('#music[open]') && /** @type {any} */ (window).listed, { polling: 50, timeout: 60000 })
    await come(page, 'the telephone after its first reading')
    await again(page, true)
    await page.waitForFunction(() => performance.getEntriesByName('signature begins').length, { polling: 20, timeout: 60000 })
    await page.touchscreen.tap(196, 420)
    await come(page, 'the telephone after a touch')
    assert.deepEqual(wrong, [], 'the page complained')
  } finally {
    await close()
  }
}

/**
 * Many discs and a few volumes in one folder: the three kinds are among the covers, in what is seen of them, behind the first
 * panel, again on the way to the shelf, and another day, when every disc has its small copy. The books have no cover in their file, and one is a PDF: the app draws theirs.
 */
async function mixed() {
  const root = await mkdtemp(join(tmpdir(), 'shelfworn-mixed-'))
  const from = await makeShelves()
  await copied(join(from, 'Comics', 'Salt Lantern'), join(root, 'Comics', 'Salt Lantern'))
  await copied(join(from, 'Books', 'June Halloway'), join(root, 'Books', 'June Halloway'))
  await writeFile(join(root, 'Books', 'Field Guide.pdf'), await photoPdf({ pages: 3, photos: 1, wide: 420, tall: 595 }))
  const VOLUMES = 6
  const { page, phone, port, wrong, close } = await openPhone({ discs: 90, reading: 5, beside: root, scale: 2 })
  // A disc's cover is square, and a volume's is taller. What is seen: those that a panel does not hide whole.
  const seen = () => page.evaluate(() => {
    const panel = document.querySelector('#music[open]')?.getBoundingClientRect()
    const all = /** @type {HTMLCanvasElement[]} */ ([...document.querySelectorAll('.wall canvas')])
    const inSight = all.filter((e) => {
      const r = e.getBoundingClientRect()
      return r.top < innerHeight - 20 && !(panel && r.left >= panel.left && r.right <= panel.right && r.top >= panel.top && r.bottom <= panel.bottom)
    })
    const volumes = (/** @type {HTMLCanvasElement[]} */ some) => some.filter((e) => e.height > e.width).length
    return { covers: all.length, volumes: volumes(all), inSight: inSight.length, volumesInSight: volumes(inSight) }
  })
  /** @param {string} where @param {number} discs how many of them there are at the least */
  async function has(where, discs) {
    // Each comes when it is read, late on a slow machine.
    await page.waitForFunction((volumes, discs) => {
      const all = /** @type {HTMLCanvasElement[]} */ ([...document.querySelectorAll('.wall canvas')])
      const tall = all.filter((e) => e.height > e.width).length
      return tall === volumes && all.length - tall >= discs
    }, { polling: 50, timeout: 15000 }, VOLUMES, discs)
      .catch(async () => assert.fail(`${where}: of ${VOLUMES} volumes and at least ${discs} discs there are ${JSON.stringify(await seen())}`))
    const got = await seen()
    assert.ok(got.volumesInSight >= 2, `${where}: they are where nobody sees them: ${JSON.stringify(got)}`)
    for (const theme of ['light', 'dark']) {
      await page.evaluate((theme) => { if (theme === 'light') document.documentElement.dataset.theme = theme; else delete document.documentElement.dataset.theme }, theme)
      await wait(150)
      await page.screenshot({ path: `${shots}/${where.replaceAll(' ', '-')}-${theme}.png` })
    }
    ok(`${where}: ${JSON.stringify(got)}`)
  }
  /** The list is there, with the volumes. When these take longer than the app waits for them it opens with the music, and only discs are hung: then it is opened once more. */
  async function listed() {
    for (let times = 0; times < 4; times++) {
      if (times) await again(page, false)
      await page.waitForFunction(() => !document.querySelector('#music[open]') && /** @type {any} */ (window).listed, { polling: 50, timeout: 60000 })
      const waited = await page.evaluate(() => { const w = /** @type {any} */ (window); return w.listed - w.comicsAsked })
      assert.ok(waited > 0, 'the app did not ask for the comics')
      if (waited < 2500) return
    }
  }
  try {
    await page.evaluateOnNewDocument(world)
    await movement(page, 'no-preference')
    await page.goto(`http://127.0.0.1:${port}/`)
    await page.waitForSelector('#music[open]', { timeout: 60000 })
    // Large volumes take longer to be opened than the discs to be read: by then these fill the screen.
    phone.files = page.waitForFunction(() => document.querySelectorAll('.wall canvas').length >= 40, { polling: 50, timeout: 40000 }).catch(() => {})
    await page.tap('#choose')
    await page.waitForSelector('#done:enabled', { timeout: 60000 })
    await has('everything behind the first panel', 34)
    await page.tap('#done')
    await listed()
    // Those that were behind the panel, though a disc whose songs were not read yet was hung by another name.
    await has('everything on the way to the shelf', 34)
    // As the shelf leaves it in time.
    await page.evaluate(() => /** @type {any} */ (window).letGo())
    await page.waitForFunction(() => /** @type {any} */ (window).cds?.begun, { polling: 50, timeout: 60000 })
    await page.evaluate(async () => {
      const { albums } = /** @type {any} */ (window).cds
      const db = await new Promise((/** @type {(db: IDBDatabase) => void} */ done) => { const asked = indexedDB.open('wall', 1); asked.onsuccess = () => done(asked.result) })
      const smalls = await Promise.all(albums.map(async (/** @type {{ id: string }} */ { id }, /** @type {number} */ i) => {
        const canvas = new OffscreenCanvas(180, 180)
        const g = /** @type {OffscreenCanvasRenderingContext2D} */ (canvas.getContext('2d'))
        g.fillStyle = `hsl(${i * 47} 45% 45%)`
        g.fillRect(0, 0, 180, 180)
        return [id, await canvas.convertToBlob({ type: 'image/webp' })]
      }))
      const into = db.transaction('wall', 'readwrite')
      for (const [id, small] of smalls) into.objectStore('wall').put(small, `/api/cover/${id}`)
      await new Promise((done) => { into.oncomplete = done })
      db.close()
    })
    await again(page, false)
    await listed()
    await has('everything another day', 34)
    // And the next day it is another wall: other covers, or the same in other places.
    const order = () => page.evaluate(() => /** @type {HTMLCanvasElement[]} */ ([...document.querySelectorAll('.wall canvas')]).map((e) => [e.height, ...(e.getContext('2d')?.getImageData(90, 90, 1, 1).data ?? [])].join()))
    const was = await order()
    await again(page, false)
    await page.waitForFunction(() => document.querySelectorAll('.wall canvas').length >= 40, { polling: 50, timeout: 60000 })
    const is = await order()
    assert.ok(is.filter((cover, i) => cover !== was[i]).length > 20, `it opens with the same covers in the same places: ${is.filter((cover, i) => cover === was[i]).length} of ${is.length}`)
    ok('each opening has a wall of its own')
    assert.deepEqual(wrong, [], 'the page complained')
  } finally {
    await close()
    await rm(root, { recursive: true, force: true })
  }
}

/** Runs in the page: while `held` is set, what is asked for with that in its address waits. */
function holds() {
  const it = /** @type {any} */ (window)
  const ask = window.fetch
  it.held = null
  window.fetch = async (what, how) => {
    while (it.held && String(what).includes(it.held)) await new Promise((resolve) => setTimeout(resolve, 20))
    return ask(what, how)
  }
}
/** Where a panel or a list takes long. */
async function word() {
  const { page, wrong, close } = await openApp({ discs: 6, before: (page) => page.evaluateOnNewDocument(holds) })
  const until = (/** @type {string} */ what, /** @type {string} */ name) => page.waitForFunction(what, { polling: 20, timeout: 15000 }).catch(() => assert.fail(name))
  const hold = (/** @type {string | null} */ what) => page.evaluate((what) => { /** @type {any} */ (window).held = what }, what)
  const said = "document.querySelector('#waits.on')?.textContent.startsWith('Opening')"
  const gone = "!document.querySelector('#waits.on')"
  // The browser tells of a dialog that closed with its next picture, late on a slow machine: what was in Settings is still open until then.
  const shut = () => until("!document.querySelector('#settings[open], #music[open]')", 'Settings, or what is in it, does not close')
  const press = (/** @type {string} */ what) => page.evaluate((what) => /** @type {HTMLElement} */ (document.querySelector(what)).click(), what)
  try {
    await page.waitForFunction(() => /** @type {any} */ (window).cds?.begun, { timeout: 60000 })
    await comicsCome(page, 'PC', 1)
    await until(gone, 'the word stays with the shelf there')

    await hold('/api/tracks')
    await page.evaluate(() => {
      const { cds } = /** @type {any} */ (window)
      cds.choose(Math.round(cds.state.goal))
      cds.toggleLid()
    })
    await until(said, 'a lid that waits for its list says nothing')
    await wait(300) // it is whole by now
    await page.screenshot({ path: `${shots}/a-lid.png` })
    const apart = await page.evaluate(() => {
      const [word, buttons] = ['waits', 'close-up'].map((id) => /** @type {HTMLElement} */ (document.getElementById(id)).getBoundingClientRect())
      return Math.round(buttons.top - word.bottom)
    })
    assert.ok(apart >= 4, `the word is on the buttons of the case: ${apart} px over them`)
    await hold(null)
    await until(`${gone} && window.cds.state.chosen.list`, 'the word stays with the list there')
    await page.evaluate(() => /** @type {any} */ (window).cds.leave())
    ok('a lid that waits for its list says that it opens')

    await hold('/api/library')
    await press('#settings [data-set=folders]')
    await until(`${said} && !document.querySelector('#music[open]')`, 'the panel of the music takes long and nothing says so')
    await hold(null)
    await until(`${gone} && document.querySelector('#music[open]')`, 'the word stays over the panel of the music')
    await page.evaluate(() => /** @type {HTMLDialogElement} */ (document.getElementById('music')).close())
    await shut()
    ok('so does the panel of the music before it is there')

    // From Settings, which is all there is to see on a telephone: the word is over it. What is drawn there changes as it goes.
    const was = /** @type {import('puppeteer-core').Viewport} */ (page.viewport())
    await page.setViewport({ ...was, width: 390, height: 780 })
    await page.evaluate(() => /** @type {any} */ (window).cds.settings.open('general'))
    await wait(500)
    await hold('/api/library')
    await press('#settings [data-set=folders]')
    await until(said, 'the panel of the music takes long in Settings and nothing says so')
    await wait(300)
    await page.screenshot({ path: `${shots}/in-settings.png` })
    const clip = await page.$eval('#waits', (e) => { const { x, y, width, height } = e.getBoundingClientRect(); return { x, y, width, height } })
    const drawn = async () => Buffer.from(await page.screenshot({ clip })).toString('base64')
    const there = await drawn()
    const hide = (/** @type {string} */ how) => page.$eval('#waits', (e, how) => { const { style } = /** @type {HTMLElement} */ (e); style.visibility = how; style.transition = how && 'none' }, how)
    await hide('hidden')
    const without = await drawn()
    await hide('')
    assert.ok(there !== without, 'the word is behind Settings')
    await hold(null)
    await until(`${gone} && document.querySelector('#music[open]')`, 'the word stays over the panel of the music in Settings')
    await page.evaluate(() => /** @type {any} */ (window).cds.settings.close())
    await shut()
    await page.setViewport(was)
    ok('and in Settings the word is over it, also where Settings is all there is to see')

    await press('#settings [data-set=folders]')
    await until(`${gone} && document.querySelector('#music[open]') && document.querySelector('#done:enabled')`, 'the panel of the folders does not come to itself')
    // On the way to the shelf the folders are asked for once more, with the panel still there.
    await hold('/api/library')
    await press('#done')
    await until(`${said} && document.querySelector('#music[open]')`, 'the way to the shelf takes long and nothing says so')
    await hold(null)
    await until(gone, 'the word stays once the shelf is there')
    await shut()
    ok('and the way from the folders to the shelf')

    await press('#settings [data-set=folders]')
    await until("document.querySelector('#music[open]') && document.querySelector('#done:enabled')", 'the panel of the folders does not come to itself again')
    // From the moment it shuts, what it shows takes long.
    await page.evaluate(() => {
      const panel = /** @type {HTMLDialogElement} */ (document.getElementById('music'))
      panel.close = () => {
        /** @type {any} */ (window).held = '/api/comics'
        HTMLDialogElement.prototype.close.call(panel)
      }
    })
    await press('#done')
    await until(`${said} && !document.querySelector('#music[open]')`, 'the comics take long to come to the shelf and nothing says so')
    await hold(null)
    await until(gone, 'the word stays with the comics on the shelf')
    await shut()
    ok('and the comics on their way to the shelf')

    // What is quick is never said to take long.
    await page.evaluate(() => {
      const it = /** @type {any} */ (window)
      it.flashes = 0
      new MutationObserver(() => { it.flashes += Number(document.querySelector('#waits.on') !== null) }).observe(/** @type {HTMLElement} */ (document.getElementById('waits')), { attributes: true })
    })
    await press('#settings [data-set=folders]')
    await until("document.querySelector('#music[open]')", 'the panel of the music does not open')
    await wait(700)
    assert.equal(await page.evaluate(() => /** @type {any} */ (window).flashes), 0, 'a panel that came at once flashed the word')
    ok('a panel that comes at once does not')
    assert.deepEqual(wrong, [], 'the page complained')
  } finally {
    await close()
  }
}

for (const [name, look] of Object.entries({ pc, phone, mixed, word })) if (!only || only === name) await look()
process.exit()
