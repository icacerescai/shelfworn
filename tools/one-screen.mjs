// "Where is your collection?", as a person goes about it: the first time, with a folder that has everything, one with nothing,
// one that is lost and chosen again, one for its comics alone, Refresh pressed twice; and with the folders of before 0.5.3.
// Made-up files, one hidden Chrome at a time, without the graphics card.
//
//   node tools/one-screen.mjs [pc|phone] [--shots folder]     with `--shots`, only its pictures: each language, light and dark
import assert from 'node:assert/strict'
import { Buffer } from 'node:buffer'
import { mkdir, mkdtemp, rename, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import process from 'node:process'
import { parseArgs } from 'node:util'
import { openComics } from '../server/library/comics/shelf.mjs'
import { openLibrary } from '../server/library/library.mjs'
import { readTags } from '../server/library/tags.mjs'
import { WORDS } from '../src/words.js'
import { openPage } from './browser.mjs'
import { askComics, askLibrary, wait } from './comics/app.mjs'
import { addFolder, SEE } from './folders.mjs'
import { flacFile, JPEG } from './made.mjs'
import { COMICS, FOLDER, NOVELS, openPhone } from './made-phone.mjs'
import { zipOf } from './reader/zip.mjs'

const { values, positionals } = parseArgs({ allowPositionals: true, options: { shots: { type: 'string' } } })
/** @typedef {'pc' | 'phone'} Where */
/** @typedef {'mixed' | 'empty' | 'comics'} Name */

const entry = (/** @type {string} */ name, /** @type {string} */ body) => /** @type {[string, Buffer]} */ ([name, Buffer.from(body)])
const comic = () => zipOf([['001.jpg', JPEG], ['002.jpg', JPEG]])
const book = (/** @type {string} */ title) => zipOf([
  entry('mimetype', 'application/epub+zip'),
  entry('META-INF/container.xml', '<container><rootfiles><rootfile full-path="book.opf"/></rootfiles></container>'),
  entry('book.opf', `<package><metadata><title>${title}</title></metadata><manifest><item id="one" href="one.xhtml" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="one"/></spine></package>`),
  entry('one.xhtml', '<html><body><p>Written for this.</p></body></html>')
])
/** One folder with everything, one with nothing, and one of comics that has a disc in it too. @param {string} root */
async function makeFolders(root) {
  const at = { mixed: join(root, 'Collection'), empty: join(root, 'Empty'), comics: join(root, 'Comics') }
  for (const dir of [at.empty, join(at.mixed, 'Ana', 'Uno'), join(at.mixed, 'Ana', 'Dos'), join(at.mixed, 'Reading'), join(at.comics, 'Extra')]) await mkdir(dir, { recursive: true })
  for (const [i, title] of ['Uno', 'Dos'].entries()) await writeFile(join(at.mixed, 'Ana', title, '1.flac'), flacFile({ artist: 'Ana', album: title, title: `Song ${i}`, number: 1 }))
  for (const n of [1, 2]) await writeFile(join(at.mixed, 'Reading', `Harbour 0${n}.cbz`), comic())
  await writeFile(join(at.mixed, 'Reading', 'Tides.epub'), book('Tides'))
  await writeFile(join(at.comics, 'Paper Boats 01.cbz'), comic())
  await writeFile(join(at.comics, 'Extra', '1.flac'), flacFile({ artist: 'Bea', album: 'Extra', title: 'One', number: 1 }))
  return at
}

/**
 * The page over them. `old`: the music's folder and the comics' were chosen in 0.5.2.
 * @param {Where} where @param {{ old?: boolean, language?: string, theme?: string, scale?: number }} [how]
 */
async function open(where, { old = false, language = 'en', theme = 'dark', scale = 1 } = {}) {
  const root = await mkdtemp(join(tmpdir(), 'shelfworn-one-'))
  const at = await makeFolders(root)
  const before = (/** @type {import('puppeteer-core').Page} */ page) => page.evaluateOnNewDocument((language, theme) => {
    try { for (const [what, is] of [['language', language], ['theme', theme], ['tutorial', 'done'], ['signed', '1']]) if (localStorage.getItem(what) === null) localStorage.setItem(what, is) } catch { /* the blank document has no storage */ }
    const w = /** @type {any} */ (window)
    w.orders = []
    // What the page asks of the library: a telephone's is a worker, and hears a channel.
    const ask = window.fetch
    const ordered = (/** @type {string} */ url) => {
      w.orders.push(url)
      if (url.startsWith('/api/comics')) w.comicsAsked ??= performance.now()
    }
    window.fetch = (url, how) => (ordered(String(url)), ask(url, how))
    if ('android' in w) new BroadcastChannel('api').onmessage = ({ data }) => { if (data?.ask && data.url) ordered(data.url) }
  }, language, theme)
  if (where === 'phone') {
    const it = await openPhone({ songs: at.mixed, comics: at.comics, books: at.empty, reading: 60, scale })
    await before(it.page)
    const names = { mixed: FOLDER, empty: NOVELS, comics: COMICS }
    await it.page.goto(`http://127.0.0.1:${it.port}/`)
    if (old) {
      await it.page.waitForSelector('#music[open] #choose:enabled')
      await askLibrary(it.page, '/api/library/folders', { folders: [names.mixed] })
      await askLibrary(it.page, '/api/comics/folders', { folders: [names.comics] })
      for (const of of ['library', 'comics']) while ((await askLibrary(it.page, `/api/${of}`)).phase !== 'ready') await wait(100)
      await wait(1500) // what was read is written down
      await it.page.reload()
    }
    return { page: it.page, at, names, wrong: it.wrong, pick: (/** @type {Name | string} */ name) => void (it.phone.picks = names[/** @type {Name} */ (name)]), close: () => it.close().then(() => rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })) }
  }
  const data = join(root, 'data')
  await mkdir(data)
  if (old) {
    await writeFile(join(data, 'settings.json'), JSON.stringify({ folders: [at.mixed], online: false, lookupConsent: 'answered' }))
    await writeFile(join(data, 'comics.json'), JSON.stringify({ folders: [at.comics] }))
  }
  const library = await openLibrary({ data, before: '', find: async () => [], read: async (path) => (await wait(500), readTags(path)) })
  const comics = await openComics({ data })
  if (old) await Promise.all([library.refresh(), comics.refresh()])
  /** @type {string[]} */
  const wrong = []
  let picked = at.mixed
  const it = await openPage({
    width: 1280, height: 800, scale, query: 'light', first: true, gpu: false, library, comics, choose: async () => picked,
    before: async (page) => {
      page.on('pageerror', (e) => wrong.push(String(e)))
      await before(page)
    }
  })
  return { page: it.page, at, names: at, wrong, pick: (/** @type {Name | string} */ name) => void (picked = at[/** @type {Name} */ (name)] ?? name), close: () => it.close().then(() => rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })) }
}
/** @typedef {Awaited<ReturnType<typeof open>>} App */
/** @typedef {import('puppeteer-core').Page} Page */

const lines = (/** @type {Page} */ page) => page.$$eval('#folders li', (all) => all.map((li) => [li.querySelector('span')?.textContent, li.querySelector('small')?.textContent]))
const seen = (/** @type {Page} */ page, /** @type {string[]} */ ids) => page.evaluate((ids) => ids.filter((id) => document.getElementById(id)?.checkVisibility()), ids)
const main = (/** @type {Page} */ page) => page.$$eval('#music .main', (all) => all.filter((e) => e.getClientRects().length).map((e) => e.id))
const READ = '#music[open] #again:not([hidden])[aria-disabled=false]'
/** What the library and the comics have saved. @param {App} app */
async function saved({ page }) {
  const of = async (/** @type {string} */ what) => {
    const { folders, only } = await askLibrary(page, `/api/${what}`)
    return { folders: folders.map((/** @type {{ path: string }} */ f) => f.path), only: only ?? {} }
  }
  const [music, comics] = [await of('library'), await of('comics')]
  return { music: music.folders, comics: comics.folders, only: comics.only }
}
/** Opens it from Settings. @param {Page} page */
async function fromSettings(page) {
  await page.waitForFunction(() => /** @type {any} */ (window).cds?.begun && /** @type {any} */ (window).cds.shown(), { timeout: 90000 })
  await page.evaluate(() => {
    const { cds } = /** @type {any} */ (window)
    cds.settings.open('general')
    const row = /** @type {HTMLElement} */ (document.querySelector('[data-set=folders]'))
    row.click()
  })
  await page.waitForSelector(READ, { timeout: 60000 })
}
/** Both presses fall on the same place of the screen, as a finger's do. @param {Page} page @param {string} on */
async function pressTwice(page, on) {
  await page.$eval(on, (e) => e.scrollIntoView({ block: 'center' }))
  const { x, y } = await page.$eval(on, (e) => { const r = e.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 } })
  await page.mouse.click(x, y)
  await wait(120)
  await page.mouse.click(x, y)
}

/** @param {Where} where */
async function first(where) {
  const app = await open(where)
  const { page, names, pick, at } = app
  const ok = (/** @type {string} */ text) => console.log(`  ok  ${where}: ${text}`)
  try {
    await page.waitForSelector('#music[open] #choose:enabled', { timeout: 60000 })
    assert.deepEqual([await main(page), await seen(page, ['music-begin', 'done', 'again', 'pick-music', 'lookups'])], [['choose'], ['music-begin']])
    ok('the first time a folder is all there is to choose')

    pick('empty')
    await addFolder(page, { go: false })
    assert.deepEqual([await lines(page), await main(page), await seen(page, ['done'])], [[[names.empty, 'Nothing was found.']], ['choose'], []])
    ok('one with nothing in it says so, and a folder is still what is wanted')

    pick('mixed')
    // Where the library is in the page, going on would have it begin again: that waits until everything is read.
    await page.evaluate(() => {
      const w = /** @type {any} */ (window), done = document.getElementById('done'), again = document.getElementById('again')
      w.early = 0
      new MutationObserver(() => { if (!done?.hidden && again?.getAttribute('aria-disabled') === 'true' && document.getElementById('reading')?.hidden === false) w.early++ }).observe(document.getElementById('music') ?? document.body, { subtree: true, childList: true, attributes: true, characterData: true })
    })
    await page.click('#choose')
    await page.waitForFunction(() => /Reading \d+ of \d+ files/.test(document.getElementById('folders')?.textContent ?? '') && document.getElementById('music-says')?.textContent === 'Reading your folders…', { timeout: 20000 })
    assert.deepEqual([await page.$$eval('#choose, #pick-comics', (all) => all.map((e) => /** @type {HTMLButtonElement} */ (e).disabled)), await seen(page, ['reading'])], [[false, false], ['reading']], 'while it reads the rest can be used')
    await page.waitForSelector(READ, { timeout: 60000 })
    if (where === 'phone') assert.equal(await page.evaluate(() => /** @type {any} */ (window).early), 0, 'the shelf could be gone to in the middle of the reading')
    assert.deepEqual([(await lines(page))[1], await main(page)], [[names.mixed, '2 discs · 2 comics · 1 book'], ['done']])
    ok('one folder with everything says how much there is of each, and how its reading goes')

    await page.click('#one-by-one summary')
    pick('comics')
    await page.click('#pick-comics')
    await page.waitForFunction(() => document.querySelectorAll('#folders li').length === 3)
    await page.waitForSelector(READ, { timeout: 60000 })
    assert.deepEqual((await lines(page))[2], [names.comics, '1 comic'], 'its disc is not brought in')
    assert.deepEqual(await page.$$eval('#from-music, #from-comics, #from-books', (all) => all.map((e) => e.children.length)), [2, 3, 2])
    const three = { music: [names.empty, names.mixed], comics: [names.empty, names.mixed, names.comics], only: { [names.comics]: 'comic' } }
    assert.deepEqual(await saved(app), three)
    ok('one by one, a folder is for its comics alone')

    const away = `${at.comics} moved`
    for (let n = 0; ; n++) try { await rename(at.comics, away); break } catch (error) { if (n > 20) throw error; await wait(250) }
    await page.evaluate(() => void (/** @type {any} */ (window).orders.length = 0))
    await pressTwice(page, '#again')
    await page.waitForSelector('#folders li > button:not([hidden])', { timeout: 30000 })
    await page.waitForSelector(READ, { timeout: 60000 })
    const orders = await page.evaluate(() => /** @type {any} */ (window).orders.filter((/** @type {string} */ url) => url.endsWith('/refresh')).sort())
    assert.deepEqual(orders, ['/api/comics/refresh', '/api/library/refresh'], 'pressed twice it read twice')
    const lost = (await lines(page))[2]
    assert.ok(/not connected|not there/i.test(String(lost[1])), `it does not say what is wrong: ${lost}`)
    assert.deepEqual(await saved(app), three, 'the one that is lost was forgotten')
    ok(`pressed twice, Refresh reads once; one that is lost says "${lost[1]}", with a way to choose it again`)

    // On a PC it is somewhere else now; a telephone is given its permission again, and has it in the same place.
    if (where === 'phone') await rename(away, at.comics)
    else pick(away)
    await page.click('#folders li > button:not([hidden])')
    await page.waitForFunction(() => document.querySelectorAll('#folders li > button:not([hidden])').length === 0)
    await page.waitForSelector(READ, { timeout: 60000 })
    const found = where === 'phone' ? names.comics : away
    assert.deepEqual((await lines(page)).find(([path]) => path === found), [found, '1 comic'])
    assert.deepEqual((await saved(app)).only, { [found]: 'comic' }, 'chosen again, it is for something else')
    ok('chosen again, it is for the same as before')

    await page.click('#folders li:nth-child(1) input')
    assert.equal((await saved(app)).music.length, 2, 'one that is unticked went before going on')
    await page.click(SEE)
    await page.waitForFunction(() => /** @type {any} */ (window).cds?.begun && /** @type {any} */ (window).cds.shown() && !(/** @type {HTMLDialogElement} */ (document.getElementById('music')).open), { timeout: 90000 })
    assert.deepEqual(await saved(app), { music: [names.mixed], comics: [names.mixed, found], only: { [found]: 'comic' } })
    // When the comics take longer than the shelf waits for them, it begins with the music, and goes on by itself once they are there.
    const [began, waited] = await page.evaluate(() => { const w = /** @type {any} */ (window); return [w.cds.collection, performance.now() - w.comicsAsked] })
    assert.ok(began === 'all' || waited > 2500, `it began with the ${began}, ${Math.round(waited)} ms after it asked for the comics`)
    await page.waitForFunction(() => { const { cds } = /** @type {any} */ (window); return cds.collection === 'all' && !cds.state.then }, { timeout: 60000 })
    ok('it goes on to everything that was found, without the one that was unticked')

    await page.evaluate(() => void (/** @type {any} */ (window).same = true))
    await fromSettings(page)
    assert.deepEqual([(await lines(page)).map(([, says]) => says), await main(page)], [['2 discs · 2 comics · 1 book', '1 comic'], ['done']])
    await page.click(SEE)
    await page.waitForFunction(() => !document.querySelector('dialog[open]'))
    assert.equal(await page.evaluate(() => /** @type {any} */ (window).same), true, 'with nothing new the page started again, and the music with it')
    ok('in Settings it is the same screen, and with nothing new it only closes')
    assert.deepEqual(app.wrong, [])
  } catch (error) {
    await mkdir('shots', { recursive: true })
    await page.screenshot({ path: `shots/one-screen-${where}.png` }).catch(() => {})
    throw error
  } finally {
    await app.close()
  }
}

/** The folders of 0.5.2: one for the music, another for the comics. @param {Where} where */
async function before053(where) {
  const app = await open(where, { old: true })
  const { page, names } = app
  try {
    await page.waitForFunction(() => /** @type {any} */ (window).cds?.begun && /** @type {any} */ (window).cds.shown(), { timeout: 90000 })
    const was = await saved(app)
    assert.deepEqual(was, { music: [names.mixed], comics: [names.comics], only: {} })
    await fromSettings(page)
    assert.deepEqual(await lines(page), [[names.mixed, '2 discs'], [names.comics, '1 comic']])
    await page.click(SEE)
    await page.waitForFunction(() => !document.querySelector('dialog[open]'))
    assert.deepEqual(await saved(app), was)
    assert.equal(await page.evaluate(() => /** @type {any} */ (window).cds.albums.length), 2, 'the comics brought their disc')
    assert.equal((await askComics(page)).volumes, 1)
    console.log(`  ok  ${where}: the folders of before 0.5.3 are there, each for the same as it was`)
    assert.deepEqual(app.wrong, [])
  } finally {
    await app.close()
  }
}

/** @param {Where} where @param {string} to */
async function pictures(where, to) {
  await mkdir(to, { recursive: true })
  for (const language of /** @type {const} */ (['es', 'en'])) {
    for (const theme of ['dark', 'light']) {
      const app = await open(where, { language, theme, scale: where === 'phone' ? 2 : 1.5 })
      const { page, pick } = app
      const shot = async (/** @type {string} */ what) => {
        await wait(700)
        await page.screenshot({ path: join(to, `${what}-${where}-${language}-${theme}.png`) })
      }
      try {
        await page.waitForSelector('#music[open] #choose:enabled', { timeout: 60000 })
        assert.equal(await page.$eval('#choose', (e) => e.textContent), WORDS[language].choose_folder)
        await shot('1-first')
        pick('mixed')
        await page.click('#choose')
        await page.waitForSelector(READ, { timeout: 60000 })
        await shot('2-found')
        await page.click(SEE)
        await page.waitForFunction(() => /** @type {any} */ (window).cds?.begun && !(/** @type {HTMLDialogElement} */ (document.getElementById('music')).open), { timeout: 90000 })
        await fromSettings(page)
        for (const name of /** @type {Name[]} */ (['comics', 'empty'])) {
          pick(name)
          await addFolder(page, { go: false })
        }
        await page.$eval('#music', (e) => e.parentElement?.scrollTo(0, 0))
        await shot('3-settings')
        await page.click('#one-by-one summary')
        await page.$eval('#one-by-one', (e) => e.scrollIntoView({ block: 'center' }))
        await shot('4-one-by-one')
      } finally {
        await app.close()
      }
    }
  }
}

for (const where of /** @type {Where[]} */ (['pc', 'phone']).filter((w) => !positionals.length || positionals.includes(w))) {
  if (values.shots) await pictures(where, values.shots)
  else {
    await first(where)
    await before053(where)
  }
}
process.exit()
