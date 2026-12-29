// node tools/comics/both.mjs [phone|pc]: the first panel with music and comics in it. Whichever of its buttons is pressed,
// what was ticked is kept, what was unticked is not, and nothing is asked of the internet. The music's folder has a comic of its
// own, for the panel says that those are found too: they are, by whichever way, also with the others in a folder apart. Made-up files, one hidden
// Chrome at a time, without the graphics card.
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import process from 'node:process'
import { openComics } from '../../server/library/comics/shelf.mjs'
import { openLibrary } from '../../server/library/library.mjs'
import { createLrclib } from '../../server/library/lrclib.mjs'
import { createOnline } from '../../server/library/online.mjs'
import { openPage } from '../browser.mjs'
import { flacFile, JPEG } from '../made.mjs'
import { COMICS, FOLDER, openPhone } from '../made-phone.mjs'
import { zipOf } from '../reader/zip.mjs'
import { wait } from './app.mjs'

const root = await mkdtemp(join(tmpdir(), 'shelfworn-both-'))
const music = join(root, 'Music')
await mkdir(join(music, 'Ana', 'Uno'), { recursive: true })
await writeFile(join(music, 'Ana', 'Uno', '1.flac'), flacFile({ artist: 'Ana', album: 'Uno', title: 'One', number: 1 }))
/** What is with the music, there and in the telephone's. */
const extra = join(root, 'With the music')
for (const at of [join(music, 'Comics'), join(extra, 'Comics')]) {
  await mkdir(at, { recursive: true })
  await writeFile(join(at, 'Harbour 01.cbz'), zipOf([['001.jpg', JPEG], ['002.jpg', JPEG]]))
}
/** A folder whose comics all open, and one with a file of another format: its panel stays, to say so. */
const [clean, skips] = [join(root, 'Books'), join(root, 'More books')]
for (const at of [clean, skips]) {
  await mkdir(at)
  await writeFile(join(at, 'Paper Boats 01.cbz'), zipOf([['001.jpg', JPEG], ['002.jpg', JPEG]]))
}
await writeFile(join(skips, 'Paper Boats 02.cbr'), 'made up: a format that is not opened')

/** @typedef {import('puppeteer-core').Page} Page */
/**
 * The first panel on a new installation. `found`: the PC proposes the music's folder, ticked.
 * @param {'pc' | 'phone'} where @param {string} books @param {boolean} found
 */
async function open(where, books, found) {
  if (where === 'phone') {
    const phone = await openPhone({ discs: 2, comics: books, beside: extra })
    // As Android does it: a folder that is not among those to keep is given back, and then cannot be read.
    const granted = new Set()
    let kept = /** @type {string[]} */ ([])
    Object.defineProperty(phone.phone, 'kept', {
      get: () => kept,
      set(/** @type {string[]} */ paths) {
        kept = paths
        for (const path of granted) if (!paths.includes(path)) granted.delete(path)
      }
    })
    await phone.page.goto(`http://127.0.0.1:${phone.port}/`)
    // The worker that is the library there hears one channel, as it hears the page, and answers in that of who asked.
    const ask = (/** @type {string} */ url, body = '{}') => phone.page.evaluate((to, sent) => new Promise((done) => {
      const [channel, answers] = [new BroadcastChannel('api'), new BroadcastChannel('api check')]
      const name = `check ${Math.random()}`
      answers.onmessage = ({ data }) => {
        if (data.answer !== name) return
        channel.close()
        answers.close()
        done(JSON.parse(data.body))
      }
      channel.postMessage({ ask: name, url: to, method: 'POST', body: sent })
    }), url, body)
    return {
      page: phone.page, names: { music: FOLDER, books: COMICS },
      pick(/** @type {'music' | 'books'} */ what) {
        phone.phone.picks = what === 'music' ? FOLDER : COMICS
        granted.add(phone.phone.picks)
      },
      async saved() {
        const [library, comics] = /** @type {any[]} */ ([await ask('/api/library'), await ask('/api/comics')])
        const folders = [library, comics].map((said) => said.folders.map((/** @type {{ path: string }} */ f) => f.path))
        for (const path of folders.flat()) assert.ok(granted.has(path), `${path} is saved, and Android was told to give it back`)
        return { music: folders[0], books: folders[1], online: library.online }
      },
      asked: () => phone.lookups,
      allow: () => ask('/api/library/online', '{"on":true}'),
      wrong: () => phone.wrong,
      close: phone.close
    }
  }
  const data = await mkdtemp(join(root, 'data-'))
  const library = await openLibrary({ data, before: '', find: async () => (found ? [{ path: music, discs: 1, more: false }] : []) })
  const comics = await openComics({ data })
  /** @type {string[]} */
  const asked = []
  const nowhere = { get: /** @type {typeof fetch} */ (async (input) => (asked.push(String(input)), new Response(null, { status: 404 }))), wait: async () => {} }
  library.useLyrics(createLrclib(nowhere))
  const stop = library.complete(createOnline(nowhere))
  let picked = music
  /** @type {string[]} */
  const wrong = []
  const app = await openPage({
    width: 1440, height: 810, query: 'light', first: true, gpu: false, library, comics, choose: async () => picked,
    before: async (page) => void page.on('pageerror', (e) => wrong.push(String(e)))
  })
  return {
    page: app.page, names: { music, books },
    pick(/** @type {'music' | 'books'} */ what) {
      picked = what === 'music' ? music : books
    },
    saved: async () => ({ music: library.status().folders.map((f) => f.path), books: comics.status().folders.map((f) => f.path), online: library.status().online }),
    asked: () => asked,
    allow: () => library.setOnline(true),
    wrong: () => wrong,
    async close() {
      await stop()
      await app.close()
    }
  }
}
/** @typedef {Awaited<ReturnType<typeof open>>} App */

/** @param {Page} page @param {string} selector */
const press = (page, selector) => page.evaluate((at) => /** @type {HTMLElement} */ (document.querySelector(at)).click(), selector)
/** @param {Page} page @param {string} selector */
const enabled = (page, selector) => page.waitForFunction((at) => /** @type {HTMLButtonElement | null} */ (document.querySelector(at))?.disabled === false, { timeout: 20000 }, selector)
const BOX = '#folders input[type=checkbox]'
/** Ticks the music: as it was proposed, or chosen with the button. @param {App} app @param {boolean} found */
async function tickMusic(app, found) {
  if (!found) {
    app.pick('music')
    await enabled(app.page, '#choose')
    await press(app.page, '#choose')
  }
  await app.page.waitForFunction((at) => /** @type {HTMLInputElement | null} */ (document.querySelector(at))?.checked === true, { timeout: 20000 }, BOX)
}
/** Puts the comics' folder in their panel, over the first one. @param {App} app */
async function chooseBooks({ page, pick }) {
  await press(page, '#to-comics')
  await page.waitForFunction(() => /** @type {HTMLDialogElement | null} */ (document.getElementById('comics'))?.open && !document.querySelector('#comics .choose[disabled]'))
  pick('books')
  const listed = () => page.$$eval('#comics .folders li', (all) => all.length)
  const before = await listed()
  await press(page, '#comics .choose')
  await page.waitForFunction((n) => document.querySelectorAll('#comics .folders li').length > n, {}, before)
}
const SHOW = '#comics > .row .main'
/** Waits for the page that starts after this one. @param {Page} page @param {() => Promise<unknown>} by what makes it start again */
async function again(page, by) {
  await page.evaluate(() => void (/** @type {any} */ (window).before = true))
  await by()
  await page.waitForFunction(() => !(/** @type {any} */ (window).before) && /** @type {any} */ (window).cds?.begun && /** @type {any} */ (window).cds.shown(), { timeout: 90000 })
}
/** "Show comics" where the panel has nothing to say: the page starts again with them. @param {App} app */
async function showComics({ page }) {
  await enabled(page, SHOW)
  await again(page, () => press(page, SHOW))
}
/** "Show comics" where a file was skipped: the panel stays with that said, and is closed by hand. @param {App} app */
async function showAndClose({ page }) {
  await enabled(page, SHOW)
  await press(page, SHOW)
  await page.waitForFunction(() => document.querySelector('#comics .folders small.wrong')?.textContent && document.querySelector('#comics > .row .main:not([disabled])'), { timeout: 20000 })
  await page.keyboard.press('Escape')
  await page.waitForFunction(() => !(/** @type {HTMLDialogElement} */ (document.getElementById('comics')).open))
}
/** Both media are on the shelf to go between; music that was still being read is offered by its button first. @param {Page} page */
async function bothThere(page) {
  const offered = () => page.evaluate(() => {
    if (!document.getElementById('media')?.hidden) return 'both'
    const fresh = /** @type {HTMLButtonElement} */ (document.getElementById('fresh'))
    return !fresh.hidden && !fresh.disabled ? 'more' : ''
  })
  await page.waitForFunction(() => !document.getElementById('media')?.hidden || (/** @type {HTMLButtonElement} */ (document.getElementById('fresh')).hidden === false), { timeout: 30000 })
  if (await offered() === 'more') await again(page, () => press(page, '#fresh'))
  await page.waitForFunction(() => !document.getElementById('media')?.hidden, { timeout: 30000 })
}
/** @param {App} app @param {boolean} musicKept @param {('music' | 'books')[]} lookedThrough where comics are looked for */
async function keptAre(app, musicKept, lookedThrough) {
  const saved = await app.saved()
  assert.deepEqual({ music: saved.music, books: saved.books }, { music: musicKept ? [app.names.music] : [], books: lookedThrough.map((what) => app.names[what]) })
  assert.equal(saved.online, false, 'the lookups were not accepted')
  assert.deepEqual(app.asked(), [], 'nothing was asked of the internet')
}

/** The comics a person ends up with, once their folders are read. @param {App} app @param {string[]} series */
async function comicsAre({ page }, series) {
  const now = () => page.evaluate(() => (/** @type {any} */ (window).cds.comics?.items ?? []).map((/** @type {any} */ item) => item.volume.series).sort())
  for (const end = Date.now() + 15000; Date.now() < end && (await now()).join() !== series.join(); ) await wait(100)
  assert.deepEqual(await now(), series)
}

/** @type {{ name: string, books?: string, only?: 'pc' | 'phone', found?: boolean, does: (app: App, found: boolean) => Promise<void> }[]} */
const CASES = [
  { name: 'music ticked, then Show comics', async does(app, found) {
    await tickMusic(app, found)
    await chooseBooks(app)
    await showComics(app)
    await keptAre(app, true, ['books', 'music'])
    await comicsAre(app, ['Harbour', 'Paper Boats'])
    await bothThere(app.page)
    // The record of what is asked is a true one: once the person accepts, it has something in it.
    if (app.asked().length) assert.fail('asked before being accepted')
    await app.allow()
    for (const end = performance.now() + 20000; !app.asked().length && performance.now() < end;) await wait(100)
    assert.ok(app.asked().length, 'the record would not have shown a lookup')
  } },
  { name: 'music as the PC proposes it, then Show comics', only: 'pc', found: true, async does(app, found) {
    await tickMusic(app, found)
    await chooseBooks(app)
    await showComics(app)
    await keptAre(app, true, ['books', 'music'])
    await comicsAre(app, ['Harbour', 'Paper Boats'])
    await bothThere(app.page)
  } },
  { name: 'music unticked, then Show comics', async does(app, found) {
    await tickMusic(app, found)
    await press(app.page, BOX)
    await chooseBooks(app)
    await showComics(app)
    await keptAre(app, false, ['books'])
    await comicsAre(app, ['Paper Boats'])
  } },
  { name: 'comics first, then Show my collection', books: skips, async does(app, found) {
    await tickMusic(app, found)
    await chooseBooks(app)
    await showAndClose(app)
    await enabled(app.page, '#done')
    await again(app.page, () => press(app.page, '#done'))
    await keptAre(app, true, ['books', 'music'])
    await comicsAre(app, ['Harbour', 'Paper Boats'])
    await bothThere(app.page)
  } },
  { name: 'comics shown, then the music unticked, then Show my collection', books: skips, async does(app, found) {
    await tickMusic(app, found)
    await chooseBooks(app)
    await showAndClose(app)
    await press(app.page, BOX)
    await enabled(app.page, '#done') // with nothing ticked it is for the comics, once they are read
    await again(app.page, () => press(app.page, '#done'))
    await keptAre(app, false, ['books'])
    await comicsAre(app, ['Paper Boats'])
  } },
  { name: 'comics panel closed halfway, then Show my collection', async does(app, found) {
    await tickMusic(app, found)
    await chooseBooks(app)
    await app.page.keyboard.press('Escape')
    await app.page.waitForFunction(() => !(/** @type {HTMLDialogElement} */ (document.getElementById('comics')).open))
    await keptAre(app, false, []) // nothing was confirmed yet
    await again(app.page, () => press(app.page, '#done'))
    await keptAre(app, true, ['music']) // the folder chosen for the comics was never confirmed
    await comicsAre(app, ['Harbour'])
  } }
]

const asked = process.argv.slice(2)
const shots = join(process.cwd(), 'shots', 'comics')
await mkdir(shots, { recursive: true })
for (const where of /** @type {const} */ (['pc', 'phone']).filter((w) => !asked.length || asked.includes(w))) {
  for (const [i, { name, books = clean, only, found = false, does }] of CASES.entries()) {
    if (only && only !== where) continue
    const app = await open(where, books, found)
    try {
      await app.page.waitForFunction(() => /** @type {HTMLDialogElement} */ (document.getElementById('music')).open, { timeout: 30000 })
      await does(app, found)
      assert.deepEqual(app.wrong(), [])
      console.log(`  ok  ${where}: ${name}`)
    } catch (error) {
      process.exitCode = 1
      await app.page.screenshot({ path: join(shots, `both-${where}-${i}.png`) }).catch(() => {})
      const { actual, expected, message } = /** @type {any} */ (error)
      console.log(`FAIL  ${where}: ${name}\n      ${message.split('\n')[0]}${actual === undefined ? '' : `\n      got ${JSON.stringify(actual)}\n      not ${JSON.stringify(expected)}`}`)
    } finally {
      await app.close()
    }
  }
}
await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(() => {})
