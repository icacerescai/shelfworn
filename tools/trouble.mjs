// When something fails the person is told what, and what to do, and what matters does not go by unseen. In a hidden
// browser with no graphics card, over made-up discs, with the server or the files made to fail.
//
//   node tools/trouble.mjs [--only start,dialog,notices,list,focus,contrast,text,motion] [--shots]
//   --shots leaves every message at 360x800 and 1280x720, in Spanish and English, in shots/trouble/
import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { parseArgs } from 'node:util'
import sharp from 'sharp'
import { WORDS } from '../src/words.js'
import { openPage } from './browser.mjs'
import { plugPad, pulsePad } from './pad.mjs'
import { pretendCollection } from './pretend.mjs'

const { values } = parseArgs({ options: { only: { type: 'string' }, shots: { type: 'boolean' } } })
const wait = (/** @type {number} */ ms) => new Promise((resolve) => setTimeout(resolve, ms))
/** What the page is told to wait for, at most: a browser that draws with the processor is slow. */
const SOON = 20000
// What is made to fail here is not news: the server writes it, and the browser does too.
const report = console.error
console.error = (...what) => void (/made to fail|Failed to load resource/.test(String(what.join(' '))) || report(...what))
/** @typedef {keyof typeof WORDS.en} Key */
/** @typedef {{ width?: number, height?: number }} Size */

/**
 * A collection and its folders, and what of them fails now. `broken.albums`: the list cannot be read, and so on.
 * @param {{ discs?: number, phase?: 'new' | 'ready', consent?: boolean }} [how]
 */
function madeUp({ discs = 12, phase = 'ready', consent = false } = {}) {
  const broken = /** @type {Record<string, boolean>} */ ({})
  const fail = (/** @type {string} */ what) => {
    if (broken[what]) throw new Error(`made to fail: ${what}`)
  }
  const made = pretendCollection(discs)
  /** Which tracks of every disc cannot sound. */
  const quiet = { trouble: /** @type {string | null} */ (null), of: 0 }
  const folders = [{ path: 'D:\\Music', trouble: /** @type {'away' | null} */ (null), closed: 0 }]
  const collection = {
    ...made,
    get albums() {
      fail('albums')
      return phase === 'new' ? [] : made.albums
    },
    get lyrics() {
      fail('config')
      return undefined
    },
    tracks: (/** @type {string} */ id) => {
      fail('tracks')
      return made.tracks(id).map((t, i) => (i < quiet.of ? { ...t, trouble: quiet.trouble } : t))
    }
  }
  const status = () => {
    fail('library')
    return { needsOnlineConsent: consent, phase, files: 100, read: 100, total: 100, discs: phase === 'new' ? 0 : discs, version: 1, art: 0, online: false, asking: 0, folders: folders.map((f) => ({ ...f })) }
  }
  const library = /** @type {any} */ ({
    status,
    find: async () => [{ path: 'D:\\Music', discs, more: false }],
    setFolders: async (/** @type {string[]} */ paths) => {
      fail('folders')
      folders.splice(0, folders.length, ...paths.map((path) => ({ path, trouble: null, closed: 0 })))
    },
    setOnline: async () => fail('online')
  })
  // A refresh that cannot be taken: the server answers 500 to what throws at once.
  library.again = () => (fail('refresh'), Promise.resolve())
  let chosen = 0
  const choose = async () => {
    fail('choose')
    return `D:\\More music${chosen++ || ''}`
  }
  return { collection: /** @type {any} */ (collection), library, choose, broken, quiet, folders }
}

/**
 * The page over a made-up collection, in one language. `early`: do not wait for a scene. `held`: requests whose path
 * fits wait until `release`.
 * @param {ReturnType<typeof madeUp>} it
 * @param {{ language?: 'en' | 'es', width?: number, height?: number, early?: boolean, signature?: boolean, held?: RegExp, more?: (page: import('puppeteer-core').Page) => Promise<unknown> }} [how]
 */
async function open(it, { language = 'en', width = 1280, height = 720, early = false, signature = false, held, more } = {}) {
  const small = width < 600
  /** @type {import('puppeteer-core').HTTPRequest[]} */
  const waiting = []
  let holding = Boolean(held)
  const opened = await openPage({
    width, height, gpu: false, collection: it.collection, library: it.library, choose: it.choose, query: 'auto', open: true, first: true, signature,
    before: async (page) => {
      if (small) await page.setViewport({ width, height, deviceScaleFactor: 1, isMobile: true, hasTouch: true })
      await page.evaluateOnNewDocument((language) => {
        try { localStorage.setItem('language', language) } catch { /* the blank document has no storage */ }
      }, language)
      // Whether the panel of what failed was ever shown.
      await page.evaluateOnNewDocument(() => addEventListener('DOMContentLoaded', () => {
        const panel = document.getElementById('stuck')
        if (panel) new MutationObserver(() => panel.hasAttribute('open') && Object.assign(window, { stuckSeen: true })).observe(panel, { attributes: true })
      }))
      if (held) {
        await page.setRequestInterception(true)
        page.on('request', (request) => (holding && held.test(new URL(request.url()).pathname) ? waiting.push(request) : void request.continue()))
      }
      // Each check states its motion setting: a CI runner may ask for less of it, and then the signature does not play.
      await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'no-preference' }])
      await more?.(page)
    }
  })
  const { page } = opened
  const words = WORDS[language]
  const booted = async () => {
    await page.waitForFunction(() => /** @type {any} */ (window).cds?.shown(), { timeout: 90000 }).catch(async (error) => {
      // How far it got: the page still loads, the stage is not made, or the prints do not come; and whether Chrome opens a base.
      const got = page.evaluate(async () => {
        const cds = /** @type {any} */ (window).cds
        const base = await Promise.race([
          new Promise((done) => Object.assign(indexedDB.open('trouble'), { onsuccess: () => done('opens'), onerror: () => done('fails') })),
          new Promise((done) => setTimeout(done, 2000, 'does not answer'))
        ])
        return { ready: document.readyState, begun: cds?.begun, prints: cds?.inSight(), base, note: document.getElementById('note')?.textContent }
      })
      throw new Error(`${error.message}: ${JSON.stringify(await Promise.race([got.catch(String), wait(5000).then(() => 'the page does not answer')]))}`)
    })
    await page.evaluate(() => /** @type {any} */ (window).cds.freeze(false))
    await wait(300)
  }
  const release = async () => {
    holding = false
    for (const request of waiting.splice(0)) await request.continue().catch(() => {})
  }
  if (!early) await booted()
  return { ...opened, words, booted, release, waiting }
}

/** @param {import('puppeteer-core').Page} page @param {string} selector */
const text = (page, selector) => page.evaluate((s) => document.querySelector(s)?.textContent ?? '', selector)
/** What is said over the discs, or ''. @param {import('puppeteer-core').Page} page */
const note = (page) => page.evaluate(() => (document.querySelector('#note.on') ? (document.querySelector('#note-says') ?? document.querySelector('#note'))?.textContent ?? '' : ''))
/** @param {import('puppeteer-core').Page} page @param {(said: string) => boolean} good @param {string} what */
async function noteBecomes(page, good, what, ms = SOON) {
  for (const end = performance.now() + ms; ; await wait(60)) {
    const said = await note(page)
    if (good(said)) return said
    if (performance.now() > end) throw new Error(`${what}: the note says ${JSON.stringify(said)}`)
  }
}
/** The text of an element, once it is what is expected. @param {import('puppeteer-core').Page} page @param {string} selector @param {string} expected */
async function says(page, selector, expected, ms = SOON) {
  assert.ok(expected, `no words for ${selector}`)
  for (const end = performance.now() + ms; ; await wait(60)) {
    const now = await text(page, selector)
    if (now === expected) return
    if (performance.now() > end) throw new Error(`${selector} says ${JSON.stringify(now)}, not ${JSON.stringify(expected)}`)
  }
}
const focused = (/** @type {import('puppeteer-core').Page} */ page) => page.evaluate(() => document.activeElement?.id ?? '')
/** Whether it is there to be seen and pressed. @param {import('puppeteer-core').Page} page @param {string} selector */
const pressable = (page, selector) => page.evaluate((selector) => {
  const e = document.querySelector(selector)
  if (!e) return false
  const r = e.getBoundingClientRect()
  const at = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)
  return r.width > 0 && getComputedStyle(e).visibility === 'visible' && Boolean(at && (at === e || e.contains(at)))
}, selector)

/** @type {(string | null)} */
let shots = null
/** @param {import('puppeteer-core').Page} page @param {string} name */
async function shot(page, name) {
  if (!shots) return
  await wait(450) // what comes, has come
  await page.screenshot({ path: `${shots}/${name}.png` })
}

// --- 1. Start-up ------------------------------------------------------------------------------------------------

async function startFails(/** @type {'en' | 'es'} */ language = 'en', /** @type {Size} */ size = {}) {
  for (const what of ['config', 'albums', 'library']) {
    const it = madeUp()
    it.broken[what] = true
    const { page, words, booted, close } = await open(it, { language, early: true, ...size })
    try {
      await page.waitForSelector('#stuck[open]', { timeout: SOON })
      await says(page, '#stuck-says', words.start_failed)
      await says(page, '#stuck-again', words.retry)
      assert.ok(await pressable(page, '#stuck-again'), `${what}: Retry cannot be pressed`)
      assert.equal(await focused(page), 'stuck-again', `${what}: the keys are not on Retry`)
      // The controls are not filled in yet: behind the panel they would be empty shapes.
      await page.waitForFunction(() => ['views', 'more'].every((id) => getComputedStyle(/** @type {HTMLElement} */ (document.getElementById(id))).opacity === '0'), { timeout: 5000 })
        .catch(() => assert.fail(`${what}: empty controls behind the panel`))
      if (what === 'albums') await shot(page, 'start-failed')
      // Nothing to go back to: Escape does not leave a blank picture.
      await page.keyboard.press('Escape')
      await page.keyboard.press('Escape')
      await wait(300)
      assert.ok(await page.$('#stuck[open]'), `${what}: Escape left a blank picture`)
      await page.keyboard.press('Enter') // it still cannot: the same is said again
      await says(page, '#stuck-says', words.start_failed)
      it.broken[what] = false
      await page.click('#stuck-again')
      await booted()
      assert.equal(await page.$('#stuck[open]'), null)
    } finally {
      await close()
    }
  }
}

async function startSlow(/** @type {'en' | 'es'} */ language = 'en', /** @type {Size} */ size = {}) {
  const it = madeUp()
  const { page, words, booted, release, waiting, close } = await open(it, { language, early: true, held: /^\/api\/albums$/, ...size })
  try {
    await page.waitForSelector('#stuck[open]', { timeout: 30000 })
    await says(page, '#stuck-says', words.start_slow)
    await shot(page, 'start-slow')
    // Retry asks again; what was on its way is left.
    const before = waiting.length
    await page.click('#stuck-again')
    for (const end = performance.now() + SOON; waiting.length === before; await wait(60)) assert.ok(performance.now() < end, 'Retry asked nothing')
    await release()
    await booted()
    assert.equal(await page.$('#stuck[open]'), null, 'the message stays over the collection')
  } finally {
    await close()
  }
}

async function startNormal() {
  const it = madeUp()
  const { page, close } = await open(it)
  try {
    assert.ok(await page.$('#stuck'), 'there is no panel to look at')
    assert.equal(await page.evaluate(() => Boolean(/** @type {any} */ (window).stuckSeen)), false, 'a normal start says something failed')
  } finally {
    await close()
  }
}

/** With the signature playing, what failed is said once it has gone. */
async function startSigned() {
  const it = madeUp()
  it.broken.albums = true
  const { page, words, close } = await open(it, { early: true, signature: true })
  try {
    await page.waitForSelector('#signature', { timeout: SOON })
    await page.waitForSelector('#stuck[open]', { timeout: 30000 })
    assert.equal(await page.$('#signature'), null, 'the panel came over the signature')
    await says(page, '#stuck-says', words.start_failed)
  } finally {
    await close()
  }
}

/** The menu's "Music folders" asks the library before it opens. */
async function foldersStuck(/** @type {'en' | 'es'} */ language = 'en', /** @type {Size} */ size = {}) {
  const it = madeUp()
  const { page, words, close } = await open(it, { language, ...size })
  try {
    it.broken.library = true
    const press = () => page.evaluate(() => /** @type {HTMLElement} */ (document.querySelector('#settings [data-set=folders]')).click())
    await press()
    await page.waitForSelector('#stuck[open]', { timeout: SOON })
    await says(page, '#stuck-says', words.failed_reading)
    await says(page, '#stuck-leave', words.back)
    // It lies over the discs, so nothing of them is seen through it.
    assert.equal(await page.$eval('#stuck', (e) => getComputedStyle(e).backgroundColor), 'rgb(74, 66, 66)', 'something is seen through what is said')
    await shot(page, 'folders-unread')
    await page.click('#stuck-leave')
    await page.waitForFunction(() => !document.querySelector('dialog[open]'), { timeout: SOON })
    await press()
    await page.waitForSelector('#stuck[open]', { timeout: SOON })
    it.broken.library = false
    await page.click('#stuck-again')
    await page.waitForSelector('#music[open]', { timeout: SOON })
    assert.equal(await page.$('#stuck[open]'), null)
  } finally {
    await close()
  }
}

// --- 2. The folder dialog ---------------------------------------------------------------------------------------

async function dialogFails(/** @type {'en' | 'es'} */ language = 'en', /** @type {Size} */ size = {}) {
  const it = madeUp()
  const { page, words, close } = await open(it, { language, ...size })
  try {
    await page.evaluate(() => /** @type {HTMLElement} */ (document.querySelector('#settings [data-set=folders]')).click())
    await page.waitForSelector('#music[open]', { timeout: SOON })
    const press = (/** @type {string} */ selector) => page.evaluate((s) => /** @type {HTMLElement} */ (document.querySelector(s)).click(), selector)
    /** Makes it fail, does it, reads what is said, mends it and asks again. @param {string} name @param {string} broken @param {Key} key @param {() => Promise<unknown>} act @param {() => Promise<unknown>} [then] */
    async function fails(name, broken, key, act, then) {
      it.broken[broken] = true
      await act()
      await says(page, '#music-says', words[key])
      assert.ok(await pressable(page, '#music-retry'), `${name}: no Retry to press`)
      await says(page, '#music-retry', words.retry)
      assert.equal(await focused(page), 'music-retry', `${name}: the keys are not on Retry`)
      await shot(page, `folders-${name}`)
      it.broken[broken] = false
      await page.keyboard.press('Enter')
      await page.waitForFunction((was) => document.getElementById('music-says')?.textContent !== was && /** @type {HTMLElement} */ (document.getElementById('music-retry')).hidden, { timeout: SOON }, words[key])
      await then?.()
    }
    await fails('scan', 'refresh', 'failed_scanning', () => press('#again'))
    await page.waitForSelector('#again[aria-disabled=false]', { timeout: SOON })
    await fails('choose', 'choose', 'failed_picker', () => press('#choose'), () => page.waitForFunction(() => document.getElementById('folders')?.textContent?.includes('More music'), { timeout: SOON }))
    // A folder is saved as soon as it is chosen, and one that is unticked on the way to the shelf.
    await fails('save', 'folders', 'failed_saving', () => press('#choose'))
    // Saved, and with nothing new to show, it closes.
    await page.waitForSelector('#done:enabled', { timeout: SOON })
    await press('#done')
    const reopen = async () => {
      if (!(await page.$('#music[open]'))) await page.evaluate(() => /** @type {HTMLElement} */ (document.querySelector('#settings [data-set=folders]')).click())
      await page.waitForFunction(() => document.querySelector('#music[open] #again[aria-disabled=false]'), { timeout: SOON })
    }
    await page.waitForFunction(() => !document.querySelector('#music[open]'), { timeout: SOON })
    await reopen()
    await fails('online', 'online', 'failed_choice', () => press('#online'), () => page.waitForFunction(() => /** @type {HTMLInputElement} */ (document.getElementById('online')).checked, { timeout: SOON }))
    // And with the same folders as saved, it only reads how they are.
    await reopen()
    await fails('read', 'library', 'failed_reading', () => press('#done'))
  } finally {
    await close()
  }
}

/** A choice about lookups that cannot be saved is said, not left as a button that does nothing. */
async function consentFails(/** @type {'en' | 'es'} */ language = 'en', /** @type {Size} */ size = {}) {
  const it = madeUp({ consent: true })
  it.broken.online = true
  const { page, words, close } = await open(it, { language, early: true, ...size })
  try {
    await page.waitForSelector('#lookup-consent[open]', { timeout: SOON })
    await page.click('#lookup-yes')
    await says(page, '#lookup-failed', words.consent_failed)
    await shot(page, 'consent-failed')
    it.broken.online = false
    await page.click('#lookup-yes')
    await page.waitForFunction(() => !document.querySelector('#lookup-consent[open]'), { timeout: SOON })
  } finally {
    await close()
  }
}

// --- 3. What is wrong stays -------------------------------------------------------------------------------------

/** Takes the disc in front out and opens it. @param {import('puppeteer-core').Page} page */
async function openDisc(page) {
  await page.evaluate(() => /** @type {any} */ (window).cds.choose(0))
  await page.waitForFunction(() => /** @type {any} */ (window).cds.state.chosen?.list, { timeout: 60000 })
  await page.evaluate(() => /** @type {any} */ (window).cds.toggleLid())
}
const lid = (/** @type {import('puppeteer-core').Page} */ page) => page.evaluate(() => Boolean(/** @type {any} */ (window).cds.state.chosen?.opening))

/** What the note would be in the way of. @param {import('puppeteer-core').Page} page */
const inTheWay = (page) => page.evaluate(() => {
  const a = /** @type {HTMLElement} */ (document.getElementById('note')).getBoundingClientRect()
  const over = ['#tutorial', '#more', '#views', '#close-up', '#fresh'].filter((s) => [...document.querySelectorAll(s)].some((e) => {
    const b = e.getBoundingClientRect()
    return b.width > 0 && !(/** @type {HTMLElement} */ (e).hidden) && a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom
  }))
  return { over, out: a.left < 0 || a.right > innerWidth || a.top < 0 || a.bottom > innerHeight }
})

/** Whether a click on the middle of the words goes on to the discs under it. @param {import('puppeteer-core').Page} page */
const passes = (page) => page.evaluate(() => {
  const r = /** @type {HTMLElement} */ (document.querySelector('#note-says')).getBoundingClientRect()
  return document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)?.id
})

async function quietTracks(/** @type {'en' | 'es'} */ language = 'en', /** @type {Size} */ size = {}) {
  const it = madeUp()
  Object.assign(it.quiet, { trouble: 'unreadable', of: 2 })
  const { page, words, close } = await open(it, { language, ...size })
  try {
    await openDisc(page)
    const told = await noteBecomes(page, (said) => said.includes('2') && said.includes(words.unreadable), 'the open disc says nothing of its quiet tracks')
    await wait(7000)
    assert.equal(await note(page), told, 'it left by itself')
    await shot(page, 'note-quiet-tracks')
    assert.ok(await pressable(page, '#note-close'), 'nothing closes it')
    assert.equal(await page.$eval('#note-close', (e) => e.getAttribute('aria-label')), words.note_close)
    const box = await page.$eval('#note-close', (e) => { const r = e.getBoundingClientRect(); return Math.min(r.width, r.height) })
    assert.ok(box >= ((size.width ?? 1280) < 600 ? 47.5 : 28), `the close button is ${box} px`)
    assert.deepEqual(await inTheWay(page), { over: [], out: false })
    assert.equal(await passes(page), 'stage', 'the words keep a finger from the discs')
    // A mouse or a finger.
    await page.click('#note-close')
    await noteBecomes(page, (said) => !said, 'the button does not close it')
    assert.ok(await lid(page), 'closing it shut the lid')
    assert.equal(await pressable(page, '#note-close'), false, 'a button nobody sees can still be pressed')
    const again = async () => {
      await page.evaluate(() => /** @type {any} */ (window).cds.toggleLid())
      await page.evaluate(() => /** @type {any} */ (window).cds.toggleLid())
      await noteBecomes(page, (said) => said === told, 'opening it again says nothing')
    }
    // Over the menu, which is in front of all else, it is in front too, and closing it leaves the menu open.
    await again()
    await page.evaluate(() => document.getElementById('more')?.click())
    await page.waitForSelector('#menu[open]', { timeout: SOON })
    await wait(400)
    assert.equal(await note(page), told, 'the menu took it away')
    await shot(page, 'note-menu')
    assert.ok(await pressable(page, '#note-close'), 'the menu lies over it')
    await page.click('#note-close')
    await noteBecomes(page, (said) => !said, 'the button does not close it over the menu')
    assert.ok(await page.$('#menu[open]'), 'closing it closed the menu')
    await page.evaluate(() => /** @type {HTMLDialogElement} */ (document.getElementById('menu')).close())
    await page.waitForFunction(() => document.getElementById('note')?.parentElement === document.body, { timeout: SOON })
    // A key.
    await again()
    await page.keyboard.press('Escape')
    await noteBecomes(page, (said) => !said, 'Escape does not close it')
    assert.ok(await lid(page), 'Escape shut the lid as well')
    // A controller.
    await again()
    await plugPad(page, 'Wireless Controller (Vendor: 054c Product: 0ce6)')
    await pulsePad(page, 'button', 1)
    await noteBecomes(page, (said) => !said, 'the controller does not close it')
    assert.ok(await lid(page), 'the controller shut the lid as well')
    // Android's Back button and a remote's.
    await again()
    assert.equal(await page.evaluate(() => /** @type {any} */ (window).cds.stepBack()), true)
    await noteBecomes(page, (said) => !said, 'Back does not close it')
    assert.ok(await lid(page), 'Back shut the lid as well')
    // With the disc put back, what was said of it goes.
    await again()
    await page.evaluate(() => /** @type {any} */ (window).cds.leave())
    await noteBecomes(page, (said) => !said, 'it stays after its disc is put back')
  } finally {
    await close()
  }
}

/** The list printed inside the lid, when it cannot be read. */
async function listStuck(/** @type {'en' | 'es'} */ language = 'en', /** @type {Size} */ size = {}) {
  const it = madeUp()
  const { page, words, close } = await open(it, { language, ...size })
  const toggle = () => page.evaluate(() => /** @type {any} */ (window).cds.toggleLid())
  const listed = () => page.evaluate(() => Boolean(/** @type {any} */ (window).cds.state.chosen?.list))
  try {
    it.broken.tracks = true
    await page.evaluate(() => /** @type {any} */ (window).cds.choose(0))
    await page.waitForFunction(() => /** @type {any} */ (window).cds.state.chosen, { timeout: 60000 })
    await toggle()
    const said = await noteBecomes(page, Boolean, 'the lid is blank and nothing is said')
    assert.equal(said, words.list_failed)
    assert.ok(await pressable(page, '#note-close'))
    assert.deepEqual(await inTheWay(page), { over: [], out: false })
    await shot(page, 'note-list')
    // With the lid shut there is nothing blank to explain. Opened again it is asked for again, and said again.
    await toggle()
    await noteBecomes(page, (now) => !now, 'it stays with the lid shut')
    await toggle()
    await noteBecomes(page, (now) => now === said, 'a second failure is not said')
    await toggle()
    it.broken.tracks = false
    await toggle()
    await page.waitForFunction(() => /** @type {any} */ (window).cds.state.chosen?.list?.tracks.length, { timeout: SOON })
    assert.equal(await note(page), '', 'the list came and it still says it did not')
    // One that fails while the lid is shut is asked for again as it opens, and nobody has to hear of it.
    it.broken.tracks = true
    await page.evaluate(() => /** @type {any} */ (window).cds.choose(1))
    await page.waitForFunction(() => { const { state, albums } = /** @type {any} */ (window).cds; return state.chosen && !state.then && state.chosen.album !== albums[0] }, { timeout: 60000 })
    await wait(1500)
    assert.equal(await listed(), false)
    it.broken.tracks = false
    await toggle()
    await page.waitForFunction(() => /** @type {any} */ (window).cds.state.chosen?.list?.tracks.length, { timeout: SOON })
    assert.equal(await note(page), '')
  } finally {
    await close()
  }
}

async function folderAway(/** @type {'en' | 'es'} */ language = 'en', /** @type {Size} */ size = {}) {
  const it = madeUp()
  const { page, words, close } = await open(it, { language, ...size })
  const gone = words.folder_gone.replace('{path}', 'D:\\Music')
  const back = words.folder_back.replace('{path}', 'D:\\Music')
  try {
    it.folders[0].trouble = 'away'
    await noteBecomes(page, (said) => said === gone, 'a folder that went is not said')
    await wait(9000)
    assert.equal(await note(page), gone, 'it left by itself')
    await shot(page, 'note-folder-gone')
    assert.deepEqual(await inTheWay(page), { over: [], out: false })
    // A confirmation comes over it, leaves by itself, and what is wrong is there again.
    await page.keyboard.press('s')
    await noteBecomes(page, (said) => said !== gone, 'the order is not named')
    await noteBecomes(page, (said) => said === gone, 'what was wrong did not come back', 5000)
    // By the keys alone: Tab to the button and Enter.
    for (let i = 0; i < 4 && (await focused(page)) !== 'note-close'; i++) await page.keyboard.press('Tab')
    assert.equal(await focused(page), 'note-close', 'Tab does not reach it')
    await page.keyboard.press('Enter')
    await noteBecomes(page, (said) => !said, 'Enter does not close it')
    // It comes back and goes: the notice of it goes with it, and the good news leaves by itself.
    it.folders[0].trouble = null
    await noteBecomes(page, (said) => said === back, 'a folder that came back is not said')
    it.folders[0].trouble = 'away'
    await noteBecomes(page, (said) => said === gone, 'it went again')
    it.folders[0].trouble = null
    await noteBecomes(page, (said) => said === back, 'it came back')
    await noteBecomes(page, (said) => !said, 'the notice of a folder that is back stays', 12000)
  } finally {
    await close()
  }
}

/** A track that will not sound, said by the player. */
async function playerTrouble(/** @type {'en' | 'es'} */ language = 'en', /** @type {Size} */ size = {}) {
  const it = madeUp()
  const { page, words, close } = await open(it, { language, ...size })
  try {
    await page.evaluate(() => /** @type {any} */ (window).cds.player.play(/** @type {any} */ (window).cds.albums[0].id))
    const said = await noteBecomes(page, (s) => s.includes(words.file_gone), 'a track that cannot sound is not said')
    await wait(5500)
    // A slower machine is still trying the tracks after it, and says the last that was not there: said, all the same.
    assert.ok((await note(page)).includes(words.file_gone), `it left by itself: ${said}`)
    await shot(page, 'note-track')
    assert.ok(await pressable(page, '#note-close'))
    assert.deepEqual(await inTheWay(page), { over: [], out: false })
  } finally {
    await close()
  }
}

/** With the guide on screen too, at the sizes it has to fit. */
async function besideGuide() {
  for (const [width, height] of [[360, 800], [800, 360], [1280, 720]]) {
    const it = madeUp()
    const { page, close } = await open(it, { language: 'es', width, height })
    try {
      it.folders[0].trouble = 'away'
      await noteBecomes(page, Boolean, 'nothing is said')
      assert.equal(await page.$eval('#tutorial', (e) => /** @type {HTMLElement} */ (e).hidden), false, 'the guide is not on screen')
      await page.evaluate(() => /** @type {any} */ (window).cds.hud.come(60000))
      await wait(500)
      const way = await inTheWay(page)
      assert.ok(!way.over.length && !way.out, `at ${width}x${height} the notice is over ${way.over}${way.out ? ', and out of the screen' : ''}`)
      for (const button of ['#more', '#tutorial .tut-skip']) assert.ok(await pressable(page, button), `${button} cannot be pressed at ${width}x${height}`)
    } finally {
      await close()
    }
  }
}

// --- 4. The keys on the collection ------------------------------------------------------------------------------

/** The keys are shown on the case itself, black or white, and never by a frame round everything. */
async function focusMark() {
  const it = madeUp()
  const plain = await Promise.all([0, 255].map((v) => sharp({ create: { width: 400, height: 400, channels: 3, background: { r: v, g: v, b: v } } }).png().toBuffer()))
  it.collection.cover = async (/** @type {string} */ id) => ({ bytes: plain[it.collection.albums.findIndex((/** @type {{ id: string }} */ a) => a.id === id) % 2], type: 'image/png' })
  const { page, close } = await open(it)
  try {
    /** How much the case in front is lit, once it changes no more. */
    const lit = async () => {
      await wait(900)
      // A busy machine is still changing it then: it is waited for until fifteen turns of the screen leave it as it was.
      await page.evaluate(() => new Promise((/** @type {(value: null) => void} */ still, no) => {
        const now = () => JSON.stringify(/** @type {any} */ (window).cds.placed().map((/** @type {{ focus?: number }} */ p) => p.focus ?? 0))
        const until = performance.now() + 20000
        let [was, same] = [now(), 0]
        const turn = () => {
          const is = now()
          same = is === was ? same + 1 : 0
          was = is
          if (same >= 15) still(null)
          else if (performance.now() > until) no(new Error('the light of the shelf does not come to rest'))
          else requestAnimationFrame(turn)
        }
        requestAnimationFrame(turn)
      }))
      return Math.round(100 * await page.evaluate(() => {
        const { cds } = /** @type {any} */ (window)
        assertNoFrame()
        return cds.state.chosen ? cds.placed()[0].focus ?? 0 : Math.max(...cds.placed().map((/** @type {{ focus?: number }} */ p) => p.focus ?? 0))
        function assertNoFrame() {
          if (getComputedStyle(/** @type {Element} */ (document.querySelector('#stage'))).outlineStyle !== 'none') throw new Error('there is a frame round everything')
        }
      })) / 100
    }
    const moved = () => page.evaluate(() => void dispatchEvent(new PointerEvent('pointermove', { clientX: 5, clientY: 300, pointerType: 'mouse', isPrimary: true })))
    await page.mouse.click(30, 360)
    await page.keyboard.press('Escape')
    for (const key of /** @type {const} */ (['PrintScreen', 'm', 'm', 'ArrowUp', 'ArrowDown', 'AudioVolumeUp', 'Shift'])) {
      await page.keyboard.press(key)
      assert.equal(await lit(), 0, `${key} neither moves nor acts, and lights the shelf`)
    }
    await page.evaluate(() => /** @type {HTMLElement} */ (document.activeElement)?.blur())
    for (let i = 0; i < 16 && (await focused(page)) !== 'stage'; i++) await page.keyboard.press('Tab')
    assert.equal(await focused(page), 'stage')
    assert.ok(await lit() > 0.9, 'nothing says that Tab has come to the shelf')
    await shot(page, 'focus-stage')
    await page.keyboard.press('Tab')
    assert.notEqual(await focused(page), 'stage')
    assert.equal(await lit(), 0, 'the keys went to a button, and the shelf is still lit')
    await page.evaluate(() => /** @type {HTMLElement} */ (document.activeElement)?.blur())

    const box = { x: 180, y: 130, width: 920, height: 440 } // the case, and none of what is said below it
    for (const [n, name] of ['black', 'white'].entries()) {
      await page.evaluate((n) => /** @type {any} */ (window).cds.choose(n), n)
      await page.waitForFunction(() => /** @type {any} */ (window).cds.state.chosen?.out === 1, { timeout: SOON })
      await moved()
      for (const open of [false, true]) {
        if (open) {
          await page.keyboard.press('Enter')
          await page.waitForFunction(() => /** @type {any} */ (window).cds.state.chosen?.open === 1, { timeout: SOON })
          await moved()
        }
        const what = `the ${name} case, ${open ? 'open' : 'shut'}`
        assert.equal(await lit(), 0, `${what}: the mouse does not put it out`)
        await page.keyboard.press(' ')
        const much = await lit()
        assert.ok(much > 2, `${what}: lit ${much}`)
        await page.keyboard.press(' ')
        await lit()
        const on = await pixels(page, box)
        await shot(page, `focus-${name}-${open ? 'open' : 'shut'}`)
        await moved()
        assert.equal(await lit(), 0)
        const off = await pixels(page, box)
        await shot(page, `focus-${name}-${open ? 'open' : 'shut'}-off`)
        // As the eye tells them apart: (light + 0.05) over (dark + 0.05).
        const seen = on.light.filter((l, i) => (l + 0.05) / (off.light[i] + 0.05) > 2).length
        console.log(`  ${what}: ${seen} pixels stand out`)
        assert.ok(seen > 4000, `${what}: its light is not seen, ${seen} pixels`)
      }
      // Each one is a step back: the notice of a song without its file, when it is in sight, then the lid, then to the shelf.
      for (let i = 0; i < 3 && await page.evaluate(() => Boolean(/** @type {any} */ (window).cds.state.chosen)); i++) {
        await page.keyboard.press('Escape')
        await wait(600)
      }
      await page.waitForFunction(() => !(/** @type {any} */ (window).cds.state.chosen), { timeout: SOON })
      await wait(800)
    }
  } finally {
    await close()
  }
}

// --- 5. Reading over a bright cover -----------------------------------------------------------------------------

const linear = (/** @type {number} */ v) => (v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
/** @param {import('puppeteer-core').Page} page @param {{ x: number, y: number, width: number, height: number }} clip */
async function pixels(page, clip) {
  const { data, info } = await sharp(await page.screenshot({ clip })).raw().toBuffer({ resolveWithObject: true })
  const light = new Float64Array(info.width * info.height)
  for (let p = 0; p < light.length; p++) light[p] = 0.2126 * linear(data[p * info.channels]) + 0.7152 * linear(data[p * info.channels + 1]) + 0.0722 * linear(data[p * info.channels + 2])
  return { light, width: info.width, height: info.height }
}

/**
 * The contrast of the words over the note, against a white picture behind, as WCAG 2 counts it: the middle tone of the
 * letters against the tenth of what is 2 to 4 pixels round them that is nearest to it.
 * @param {import('puppeteer-core').Page} page @param {string} kind the note's classes
 */
async function contrast(page, kind) {
  await page.evaluate((kind) => {
    const note = /** @type {HTMLElement} */ (document.getElementById('note'))
    ;(document.getElementById('note-says') ?? note).textContent = 'Estante · Años 80'
    note.className = kind
    note.style.transition = 'none'
    const close = document.getElementById('note-close')
    if (close) close.hidden = true
    Object.assign(document.body.style, { background: '#fff' })
    Object.assign(document.documentElement.style, { background: '#fff' })
    for (const id of ['stage', 'guides', 'tutorial', 'views', 'more']) /** @type {HTMLElement} */ (document.getElementById(id)).style.visibility = 'hidden'
  }, kind)
  await wait(400)
  const clip = await page.$eval('#note-says, #note', (e) => { const r = e.getBoundingClientRect(); return { x: Math.floor(r.left) - 6, y: Math.floor(r.top) - 6, width: Math.ceil(r.width) + 12, height: Math.ceil(r.height) + 12 } })
  const seen = await pixels(page, clip)
  const sheet = await page.addStyleTag({ content: '#note { background: #fff !important; box-shadow: none !important; } #note, #note * { color: #000 !important; text-shadow: none !important; }' })
  await wait(200)
  const letters = await pixels(page, clip)
  await sheet.evaluate((e) => /** @type {Element} */ (e).remove())
  const { width: w, height: h } = seen
  const away = new Uint8Array(w * h).fill(9)
  /** @type {number[]} */
  let edge = []
  for (let p = 0; p < w * h; p++) if (letters.light[p] < 0.6) { away[p] = 0; edge.push(p) }
  for (let step = 1; step <= 4; step++) {
    /** @type {number[]} */
    const next = []
    for (const p of edge) for (const q of [p - 1, p + 1, p - w, p + w]) if (q >= 0 && q < w * h && away[q] > step) { away[q] = step; next.push(q) }
    edge = next
  }
  const ink = [], round = []
  for (let p = 0; p < w * h; p++) {
    if (letters.light[p] < 0.12) ink.push(seen.light[p])
    else if (away[p] >= 2 && away[p] <= 4) round.push(seen.light[p])
  }
  assert.ok(ink.length > 40 && round.length > 40, 'no letters found')
  const at = (/** @type {number[]} */ list, /** @type {number} */ share) => list.sort((a, b) => a - b)[Math.floor((list.length - 1) * share)]
  const own = at(ink, 0.5)
  return own < at(round, 0.5) ? (at(round, 0.1) + 0.05) / (own + 0.05) : (own + 0.05) / (at(round, 0.9) + 0.05)
}

async function legibleNotes() {
  /** @type {string[]} */
  const wrong = []
  for (const [width, height] of [[1280, 720], [360, 800]]) {
    for (const [name, kind] of [['short', 'on word'], ['long', 'on']]) {
      const it = madeUp()
      const { page, close } = await open(it, { width, height })
      try {
        if (shots) {
          // The same words over white, for the eye.
          await contrast(page, kind)
          await shot(page, `contrast-${name}`)
        }
        const got = await contrast(page, kind)
        console.log(`    ${name} note over white at ${width}x${height}: ${got.toFixed(2)} to 1`)
        if (got < 4.5) wrong.push(`${name} at ${width}x${height}: ${got.toFixed(2)}`)
      } finally {
        await close()
      }
    }
  }
  assert.deepEqual(wrong, [], 'under 4.5 to 1 over a bright cover')
}

// --- 6. The first dialog's small print ------------------------------------------------------------------------

/** The sizes of everything that is written in an open dialog. @param {import('puppeteer-core').Page} page @param {string} id */
const sizes = (page, id) => page.evaluate((id) => {
  const out = []
  for (const e of /** @type {HTMLElement} */ (document.getElementById(id)).querySelectorAll('*')) {
    const own = [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent?.trim())
    if (own && e.getClientRects().length) out.push({ what: e.id || e.textContent?.slice(0, 30), px: parseFloat(getComputedStyle(e).fontSize) })
  }
  return out
}, id)

async function smallPrint() {
  /** @type {string[]} */
  const wrong = []
  for (const language of /** @type {const} */ (['en', 'es'])) {
    for (const [id, how] of /** @type {const} */ ([['music', { phase: 'new' }], ['lookup-consent', { consent: true }]])) {
      const it = madeUp(how)
      const said = (/** @type {boolean} */ good, /** @type {string} */ what) => void (good || wrong.push(`${id} in ${language}: ${what}`))
      const { page, close } = await open(it, { language, width: 1366, height: 768, early: true })
      try {
        await page.waitForSelector(`#${id}[open]`, { timeout: SOON })
        await wait(400)
        const all = await sizes(page, id)
        assert.ok(all.length > 2)
        const small = all.filter((s) => s.px < 13)
        console.log(`    ${id} in ${language} at 1366x768: the smallest is ${Math.min(...all.map((s) => s.px)).toFixed(1)} px`)
        said(!small.length, `text under 13 px: ${small.map((s) => `${s.what} ${s.px.toFixed(1)}`)}`)
        await shot(page, `first-${id}-768`)
        // In a window too low for it, it scrolls, and shows that it does.
        await page.setViewport({ width: 1366, height: 360 })
        await wait(400)
        const room = await page.$eval(`#${id}`, (e) => ({ more: e.scrollHeight - e.clientHeight, how: getComputedStyle(e).overflowY, bar: getComputedStyle(e).scrollbarWidth }))
        said(room.more <= 0 || ['auto', 'scroll'].includes(room.how), `does not scroll: ${JSON.stringify(room)}`)
        said(room.more <= 0 || room.bar !== 'none', 'hides that it scrolls')
        const last = id === 'music' ? '#one-by-one summary' : '#lookup-no'
        await page.$eval(last, (e) => e.scrollIntoView({ block: 'nearest' }))
        said(await pressable(page, last), `${last} cannot be reached`)
      } finally {
        await close()
      }
    }
  }
  assert.deepEqual(wrong, [])
}

// --- 8. Less motion -------------------------------------------------------------------------------------------

async function lessMotion() {
  const it = madeUp()
  // A small window and few pictures: without a graphics card each one takes long.
  const { page, close } = await open(it, { width: 640, height: 360, more: (p) => p.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]) })
  try {
    await page.evaluate(() => /** @type {any} */ (window).cds.freeze(true))
    const got = await page.evaluate(() => {
      const { cds } = /** @type {any} */ (window)
      const at = () => JSON.stringify(cds.placed().map((/** @type {any} */ p) => [p.position, p.quaternion].map((v) => v.toArray().map((/** @type {number} */ x) => Math.round(x * 1000)))))
      const step = (/** @type {number} */ n) => { for (let i = 0; i < n; i++) cds.advance(1 / 60) }
      step(20)
      cds.state.goal += 3
      step(1)
      const shelf = cds.state.scroll === cds.state.goal
      cds.show('shelf')
      step(1)
      const first = at()
      step(6)
      const view = at() === first
      cds.choose(Math.round(cds.state.goal))
      step(15) // the dark between one thing and the next
      cds.toggleLid()
      step(1)
      const lid = cds.state.chosen?.open
      const shown = at()
      step(6)
      const rests = at() === shown
      cds.toggleLid() // shut again: an open one is not turned
      step(2)
      // A case thrown with the hand stays where the hand left it.
      const yaw = cds.state.chosen.yaw
      cds.state.chosen.dyaw = 3
      step(6)
      const thrown = cds.state.chosen.yaw - yaw
      return { shelf, view, lid, rests, thrown }
    })
    assert.deepEqual(got, { shelf: true, view: true, lid: 1, rests: true, thrown: 0 })
    // The keys still turn it, a step at a time.
    const yaw = await page.evaluate(() => /** @type {any} */ (window).cds.state.chosen.yaw)
    await page.keyboard.down('Shift')
    await page.keyboard.press('ArrowRight')
    await page.keyboard.up('Shift')
    const turned = await page.evaluate(() => (/** @type {any} */ (window).cds.advance(1 / 60), /** @type {any} */ (window).cds.state.chosen))
      .catch(() => null)
    const now = await page.evaluate(() => /** @type {any} */ (window).cds.state.chosen.yaw)
    assert.ok(turned !== undefined && now > yaw + 0.05, `Shift and an arrow turned it ${now - yaw}`)
  } finally {
    await close()
  }
}

// --- All of it --------------------------------------------------------------------------------------------------

/** @type {Record<string, [string, () => Promise<unknown>][]>} */
const CHECKS = {
  start: [
    ['what cannot be read at start-up is said, with Retry', () => startFails()],
    ['what takes long is said, and Retry asks again', () => startSlow()],
    ['a normal start says nothing', startNormal],
    ['what failed is said after the signature, not over it', startSigned],
    ['Music folders that cannot be read is said, with Retry and Back', () => foldersStuck()]
  ],
  dialog: [
    ['each failure of the folder dialog is named, with Retry', () => dialogFails()],
    ['a choice about lookups that is not saved is said', () => consentFails()]
  ],
  notices: [
    ['quiet tracks are said until closed by touch, keys, controller or Back', () => quietTracks()],
    ['on a phone too', () => quietTracks('es', { width: 360, height: 800 })],
    ['a folder that went is said until it is back or the notice is closed', () => folderAway()],
    ['a track that cannot sound stays said', () => playerTrouble()],
    ['it covers neither the guide nor the buttons', besideGuide]
  ],
  list: [['a track list that cannot be read is said, and opening the disc again asks again', () => listStuck()]],
  focus: [['the keys on the collection are marked, a click is not', focusMark]],
  contrast: [['notes read over a bright cover', legibleNotes]],
  text: [['no first dialog has text under 13 px, and it scrolls', smallPrint]],
  motion: [['with less motion asked for, all is in its place at once', lessMotion]]
}

const only = values.only?.split(',') ?? Object.keys(CHECKS)
if (values.shots) {
  // Every message, at both sizes and in both languages.
  const each = [['start', startFails], ['slow', startSlow], ['folders', foldersStuck], ['dialog', dialogFails], ['consent', consentFails], ['quiet', quietTracks], ['list', listStuck], ['away', folderAway], ['track', playerTrouble]]
  for (const [width, height] of [[360, 800], [1280, 720]]) {
    for (const language of /** @type {const} */ (['es', 'en'])) {
      shots = `shots/trouble/${width}x${height}-${language}`
      await mkdir(shots, { recursive: true })
      for (const [name, take] of /** @type {[string, (language: 'en' | 'es', size: Size) => Promise<unknown>][]} */ (each)) {
        await take(language, { width, height })
        console.log(`shot ${width}x${height} ${language} ${name}`)
      }
    }
  }
  shots = 'shots/trouble'
}
let failed = 0
for (const group of only) {
  for (const [what, check] of CHECKS[group] ?? []) {
    try {
      await check()
      console.log(`ok    ${what}`)
    } catch (error) {
      failed++
      console.log(`FAIL  ${what}: ${String(error instanceof Error ? error.message : error).split('\n').slice(0, 6).join(' | ')}`)
    }
  }
}
process.exit(failed ? 1 : 0)
