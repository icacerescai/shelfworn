// The app with a made-up collection of both, for the checks and the pictures: as on the PC, or as the page of the Android app.
import { cp, mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { openComics } from '../../server/library/comics/shelf.mjs'
import { openLibrary } from '../../server/library/library.mjs'
import { ofTheMachine, openPage } from '../browser.mjs'
import { COMICS, openPhone } from '../made-phone.mjs'
import { flacFile, wavFile } from '../made.mjs'
import { makeComics } from './made.mjs'

const DRAWN = fileURLToPath(new URL('../../web/discs/covers/', import.meta.url))
export const wait = (/** @type {number} */ ms) => new Promise((resolve) => setTimeout(resolve, ms))

/** @param {string} to @param {number} discs @param {boolean} [playable] */
export async function makeMusic(to, discs, playable = false) {
  const covers = await readdir(DRAWN)
  // A real, silent PCM track for journeys that check playback; the compact
  // FLAC headers used by the other checks contain no audio frames.
  const wav = wavFile(180, 0)
  await Promise.all(Array.from({ length: discs }, async (_, i) => {
    const dir = join(to, `Artist ${String(i % 17).padStart(2, '0')}`, `${1970 + i} - Album ${i}`)
    await mkdir(dir, { recursive: true })
    await cp(join(DRAWN, covers[i % covers.length]), join(dir, 'cover.webp'))
    if (playable) await writeFile(join(dir, '01.wav'), wav)
    else for (let n = 1; n <= 4; n++) await writeFile(join(dir, `0${n}.flac`), flacFile({ artist: `Artist ${i % 17}`, album: `Album ${i}`, title: `Song ${n}`, number: n, year: 1970 + i }, { seconds: 180 }))
  }))
}

/**
 * In a page, before it is asked for: counts its waits for the graphics card, and those it gave up, which it does after 2 s
 * (src/stage.js, `done`). Its start makes dozens of them, one after another.
 */
export function countCardWaits() {
  const waits = /** @type {any} */ (window).cardWaits = { asked: 0, givenUp: 0 }
  /** @type {Map<WebGLSync | null, number>} */
  const since = new Map()
  const { fenceSync, deleteSync } = WebGL2RenderingContext.prototype
  WebGL2RenderingContext.prototype.fenceSync = function (/** @type {number} */ condition, /** @type {number} */ flags) {
    const sync = fenceSync.call(this, condition, flags)
    since.set(sync, performance.now())
    waits.asked++
    return sync
  }
  WebGL2RenderingContext.prototype.deleteSync = function (/** @type {WebGLSync | null} */ sync) {
    if (performance.now() - Number(since.get(sync)) >= 2000) waits.givenUp++
    since.delete(sync)
    deleteSync.call(this, sync)
  }
}

/**
 * Waits for the page to begin. A slow runner has taken over 30 s. If it never comes, what is said tells a page that is stuck
 * from one that is slow. @param {import('puppeteer-core').Page} page @param {string[]} wrong what it complained of
 */
export async function begins(page, wrong, ms = 90000) {
  await page.waitForFunction(() => /** @type {any} */ (window).cds?.begun, { timeout: ms }).catch(async (error) => {
    const got = await Promise.race([wait(5000).then(() => 'it does not answer'), page.evaluate(() => JSON.stringify({
      document: document.readyState,
      cds: 'cds' in window,
      files: performance.getEntriesByType('resource').length,
      seconds: Math.round(performance.now() / 1000),
      waitsForTheCard: /** @type {any} */ (window).cardWaits
    })).catch(String)])
    throw new Error(`The page did not start in ${ms / 1000} s. Where it was: ${got}. Its errors: ${wrong.join('; ') || 'none'}`, { cause: error })
  })
}

/**
 * @param {{ phone?: boolean, mobile?: boolean, discs?: number, playable?: boolean, width?: number, height?: number, scale?: number, folders?: string[], songs?: string, query?: string, gpu?: boolean | 'integrated', before?: (page: import('puppeteer-core').Page) => Promise<unknown> }} [how] `folders`: of the comics, instead of the made-up ones; `songs`: on the telephone, a folder that is its music; `before`: done to the page before it is asked for
 */
export async function openApp({ phone = false, mobile = false, discs = 24, playable = false, width = phone ? 393 : 1440, height = phone ? 851 : 810, scale = 1, folders, songs, query = '', gpu = false, before = async () => {} } = {}) {
  const root = await mkdtemp(join(tmpdir(), 'shelfworn-comics-'))
  const places = folders ?? [await makeComics()]
  const tidy = () => rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(() => {})
  if (phone) {
    const it = await openPhone({ discs, scale, gpu, comics: places[0], songs })
    if (width !== 393 || height !== 851) await it.page.setViewport({ width, height, deviceScaleFactor: scale, isMobile: true, hasTouch: true })
    await before(it.page)
    await it.page.goto(`http://127.0.0.1:${it.port}/?${query}`)
    // Its music, chosen as a person does. A telephone starts with no folder.
    // As long as the page is given to start, below: it is the same load, on the same slow runner.
    await it.page.waitForFunction(() => /** @type {HTMLDialogElement} */ (document.getElementById('music')).open, { timeout: 90000 })
    await it.page.evaluate(async () => {
      const get = (/** @type {string} */ id) => /** @type {HTMLButtonElement} */ (document.getElementById(id))
      while (get('choose').disabled) await new Promise((then) => setTimeout(then, 50))
      get('choose').click()
      while (get('done').hidden || get('done').disabled) await new Promise((then) => setTimeout(then, 50))
      get('done').click()
    })
    it.phone.picks = COMICS
    await begins(it.page, it.wrong)
    return { ...it, close: () => it.close().then(tidy), comics: null }
  }
  await makeMusic(join(root, 'Music'), discs, playable)
  const library = await openLibrary({ data: join(root, 'data'), before: '' })
  await library.setFolders([join(root, 'Music')])
  await library.refresh()
  const comics = await openComics({ data: join(root, 'data') })
  await comics.setFolders(places)
  await comics.settled()
  /** @type {string[]} */
  const wrong = []
  const it = await openPage({
    width, height, scale, gpu, mobile, library, comics, query: gpu ? query : `${query}&light`, first: true,
    before: async (page) => {
      await before(page)
      page.on('pageerror', (e) => wrong.push(e instanceof Error ? e.stack ?? String(e) : String(e)))
      page.on('console', (m) => m.type() === 'error' && !ofTheMachine(m.text()) && wrong.push(`${m.text()} ${m.location().url ?? ''}`.trim()))
    }
  })
  return { ...it, wrong, phone: null, comics, close: () => it.close().then(tidy) }
}
/** @typedef {Awaited<ReturnType<typeof openApp>>} App */

/**
 * Asks the library as the page does: on a telephone a worker is the library, and hears a channel.
 * @param {import('puppeteer-core').Page} page @param {string} url @param {object} [how] @returns {Promise<any>}
 */
export const askLibrary = (page, url, how = {}) => page.evaluate(async (url, sent) => {
  const body = 'android' in window ? await new Promise((/** @type {(body: string) => void} */ done) => {
    const [way, answers, name] = [new BroadcastChannel('api'), new BroadcastChannel('api check'), `check ${Math.random()}`]
    answers.onmessage = ({ data }) => {
      if (data.answer !== name) return
      clearInterval(asking)
      way.postMessage({ came: name })
      way.close()
      answers.close()
      done(data.body)
    }
    // One can be lost on the way, see android/web/calls.js: it is asked again by the same name, and done once.
    const say = () => way.postMessage({ ask: name, url, method: 'POST', body: sent })
    const asking = setInterval(say, 1000)
    say()
  }) : await fetch(url, { method: 'POST', body: sent }).then((r) => r.text())
  return JSON.parse(body)
}, url, JSON.stringify(how))

/**
 * What it says of the comics.
 * @param {import('puppeteer-core').Page} page @param {string} [what] such as `/refresh` @returns {Promise<{ phase: string, read: number, total: number, volumes: number, version: number, folders: string[] }>}
 */
export async function askComics(page, what = '') {
  const { phase, read, total, volumes, version, folders } = await askLibrary(page, `/api/comics${what}`)
  return { phase, read, total, volumes, version, folders: folders.map((/** @type {{ path: string }} */ { path }) => path) }
}

/**
 * Waits for the comics to be on the shelf, and says how long they took. If they do not come, what the library and the page say
 * then tells one that is still reading from a page that was told and does not show them, and from a folder that was never asked for.
 * GitHub's machines have taken over 40 s.
 * @param {import('puppeteer-core').Page} page @param {string} where @param {number} least @param {number} [ms]
 */
export async function comicsCome(page, where, least, ms = 60000) {
  const from = performance.now()
  await page.waitForFunction((/** @type {number} */ least) => /** @type {any} */ (window).cds.comics?.items.length >= least, { timeout: ms, polling: 50 }, least).catch(async (error) => {
    const inTime = (/** @type {Promise<unknown>} */ asked) => Promise.race([asked, wait(5000).then(() => 'no answer in 5 s')]).catch(String)
    const [library, shown] = await Promise.all([inTime(askComics(page)), inTime(page.evaluate(() => ({
      volumes: /** @type {any} */ (window).cds.comics?.items.length ?? null, says: document.getElementById('music-says')?.textContent, folders: document.getElementById('folders')?.textContent,
      open: [...document.querySelectorAll('dialog[open]')].map((d) => d.id), hidden: document.hidden
    })))])
    throw new Error(`${where}: of ${least} volumes, these came in ${ms / 1000} s: ${JSON.stringify({ library, page: shown })}`, { cause: error })
  })
  console.log(`  ${where}: the comics came in ${((performance.now() - from) / 1000).toFixed(1)} s`)
}

/** Waits for the page to be there with nothing on its way to it, as another shelf that was asked for, and for what is in sight to be drawn. @param {App} app @param {number} [most] milliseconds */
export async function settled({ page }, most = 40000) {
  await page.waitForFunction(() => {
    const w = /** @type {any} */ (window)
    return w.cds?.begun && !w.cds.state.then && w.cds.shown()
  }, { timeout: most })
}

/** Checks that are each told by itself, so that one that fails does not hide the next; `done` says how they went and ends the run. */
export function checks() {
  let bad = 0
  return {
    /** @param {string} what @param {() => Promise<unknown>} act */
    async check(what, act) {
      const began = performance.now()
      try {
        await act()
        console.log(`  ok  ${what} (${Math.round(performance.now() - began)} ms)`)
      } catch (error) {
        bad++
        console.log(`  BAD ${what}: ${error instanceof Error ? error.message : error}`)
      }
    },
    done() {
      console.log(bad ? `${bad} bad` : 'all well')
      process.exit(bad ? 1 : 0)
    }
  }
}
