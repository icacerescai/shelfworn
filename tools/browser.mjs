// A browser for the tools: the installed Chrome, hidden, with a profile of its own, on a server of
// its own. Nothing here touches the person's browser or plays a sound.
import './own-folder.mjs'
import { appendFileSync } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import puppeteer from 'puppeteer-core'
import { createApp } from '../server/app.mjs'
import { waitForCard } from './card.mjs'
import { toolsCollection } from './collection.mjs'
import { bringHere } from './https.mjs'

export const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe'

/** Refuses every address but this PC's. @param {string} [rule] for a name that has to lead here */
export const onlyHere = (rule) => `--host-resolver-rules=${rule ? `${rule}, ` : ''}MAP * ~NOTFOUND, EXCLUDE 127.0.0.1`

/** What asks Chrome for the fast card. */
export const FAST_CARD = ['--use-angle=d3d11', '--force_high_performance_gpu', '--enable-gpu', '--ignore-gpu-blocklist']

/**
 * Makes a page live at a screen's own pace, whatever this PC's is: a hidden browser follows the main screen,
 * and a card that draws 144 pictures a second never slows its clock, as it does on a television of 60.
 * @param {number} hz
 */
export function atPaceOf(hz) {
  const ask = window.requestAnimationFrame.bind(window)
  const cancel = window.cancelAnimationFrame.bind(window)
  /** @type {Map<number, FrameRequestCallback>} */
  let waiting = new Map()
  let [last, turn] = [0, 0]
  const tick = (/** @type {number} */ now) => {
    const at = Math.floor((now * hz) / 1000)
    if (at > turn) {
      turn = at
      const all = waiting
      waiting = new Map()
      for (const then of all.values()) then((at * 1000) / hz) // as a browser does, the moment of the screen's turn
    }
    if (waiting.size) ask(tick)
  }
  window.requestAnimationFrame = (then) => {
    if (!waiting.size) ask(tick)
    waiting.set(++last, then)
    return last
  }
  window.cancelAnimationFrame = (id) => void (waiting.delete(id) || cancel(id))
}

/** What Windows answers when it has no room for one more connection: the machine's fault, and the page never sees that file. */
const NO_ROOM = 'net::ERR_NO_BUFFER_SPACE'
/**
 * Whether a line of the page's console is of the machine having no room, and not of the page. It is said here, so that it does not pass unseen.
 * @param {string} text
 */
export function ofTheMachine(text) {
  if (text !== `Failed to load resource: ${NO_ROOM}`) return false
  console.log(`let pass, as it is of the machine and not of the page: ${text}`)
  return true
}

/**
 * Waits for something in a page by asking it from outside, again and again. Puppeteer's own way makes code out
 * of text inside the page, and the page's policy does not let anybody do that: not the tools either.
 * @param {import('puppeteer-core').Page} page
 */
export function waitFromOutside(page) {
  page.setDefaultNavigationTimeout(90000) // a busy runner has taken over the 30 s that Puppeteer gives
  // What took longer than that and came in the end is said, so that a start that became slow does not pass unseen.
  const told = (/** @type {number} */ from, /** @type {unknown} */ what) => {
    const s = Math.round((performance.now() - from) / 1000)
    if (s > 30) console.log(`slow: ${s} s until ${what}`)
  }
  const wait = (/** @type {number} */ ms) => new Promise((resolve) => setTimeout(resolve, ms))
  /** The files that the machine had no room to bring, since the page was last asked for. @type {string[]} */
  let lost = []
  page.on('requestfailed', (request) => {
    if (request.failure()?.errorText !== NO_ROOM) return
    lost.push(request.url())
    if (process.env.NO_ROOM_SEEN) appendFileSync(process.env.NO_ROOM_SEEN, `${request.url()}\n`) // page-checks.mjs looks at it
    console.log(`the machine had no room for a connection (${NO_ROOM}): ${request.url()}`)
  })
  for (const how of /** @type {const} */ (['goto', 'reload'])) {
    const go = /** @type {(...args: any[]) => Promise<any>} */ (page[how].bind(page))
    page[how] = async (/** @type {any[]} */ ...args) => {
      const from = performance.now()
      // A page that lost a file of its own this way never begins, however long it is waited for. It is asked for again, three
      // times in all. Any other failure is the page's, or the server's, and stays one.
      for (let time = 1; ; time++) {
        lost = []
        try {
          const came = await go(...args)
          if (!lost.length || time === 3) {
            told(from, `the page had loaded (${how})`)
            return came
          }
        } catch (error) {
          if (time === 3 || !String(error).includes(NO_ROOM)) throw error
        }
        console.log(`the page is asked for again (${how}), as the machine did not bring all of it`)
        await wait(1000)
      }
    }
  }
  // One that is not waited for any more must not keep the tool from ending, a minute after its last word.
  const atMost = (/** @type {number} */ ms) => new Promise((resolve) => setTimeout(resolve, ms).unref())
  page.waitForFunction = /** @type {any} */ (async (/** @type {string | Function} */ what, /** @type {{ timeout?: number, polling?: unknown }} */ { timeout = 30000, polling } = {}, /** @type {unknown[]} */ ...args) => {
    const asked = `(async () => Boolean(await (${typeof what === 'string' ? what : `(${what})(...${JSON.stringify(args)})`})))()`
    const from = performance.now()
    let [end, beat] = [from + timeout, from]
    // A machine can stop for many seconds, with this process and the page in it. That is no time that the page had: it is
    // looked at again afterwards. A page that is slow while this goes on has no more time for it.
    const left = () => {
      const now = performance.now()
      const stopped = now - beat
      beat = now
      if (stopped > 1000) {
        end += stopped
        console.log(`this process was stopped for ${(stopped / 1000).toFixed(1)} s while waiting for ${what}`)
      }
      return end - now
    }
    const beats = setInterval(left, 100)
    let [is, times, answers] = [false, 0, 0]
    /** @type {unknown[]} */
    const broke = []
    // On a busy runner one ask has had no answer while the page went on. After five seconds it is asked again, and
    // whichever answers yes is enough.
    const ask = () => {
      times++
      return page.evaluate(asked).then((yes) => void (answers++, is ||= Boolean(yes)), (error) => {
        answers++
        if (!/context was destroyed|Cannot find context|navigat/i.test(String(error))) broke.push(error)
      })
    }
    try {
      for (let ms = left(); ms > 0; ms = left()) {
        await Promise.race([atMost(Math.min(5000, ms)), ask()])
        if (is) return told(from, what)
        if (broke.length) throw broke[0]
        await wait(typeof polling === 'number' ? polling : 30)
      }
    } finally {
      clearInterval(beats)
    }
    throw new Error(`Waited ${timeout} ms for ${what}${answers < times ? ` (asked ${times} times, ${times - answers} without an answer)` : ''}${lost.length ? `. The machine had no room to bring ${lost.join(', ')}` : ''}`)
  })
}

/**
 * A page of a tool always takes itself for the one in front, so it hears the controller somebody is playing with on this PC: a
 * button of theirs opened the menu in the middle of a check. Here there is none, until a check puts one of its own.
 * @param {import('puppeteer-core').Page} page
 */
export const withoutPads = (page) => page.evaluateOnNewDocument(() => { navigator.getGamepads = () => [] })

/**
 * An empty profile is a new installation, which begins in the light. The tools look at one that was there before, and never chose.
 * @param {import('puppeteer-core').Page} page
 */
export const wasThere = (page) => page.evaluateOnNewDocument(() => {
  try { localStorage.setItem('tools', '1') } catch { /* the blank document has no storage */ }
})

/** The DJ as the tools see it: it answers, and nothing sounds. @param {{ tool: string }} call */
export const silentDj = async (call) => ({ status: 200, body: call.tool === 'now_playing' ? { data: { state: 'stopped', albumId: null } } : { data: { ok: true } } })

/** @param {{ width: number, height: number, gpu: boolean | 'integrated', query?: string, ask?: typeof silentDj, output?: string, card?: () => Promise<number | null>, collection?: Parameters<typeof createApp>[0], library?: import('../server/library/library.mjs').Library, comics?: import('../server/library/comics/shelf.mjs').Comics, choose?: (title: string) => Promise<string | null>, scale?: number, more?: string[], outside?: string, first?: boolean, fresh?: boolean, signature?: boolean, mobile?: boolean, running?: number, hz?: number, open?: boolean, before?: (page: import('puppeteer-core').Page) => Promise<unknown> }} options `collection` or `library`: what is shown, and without them that of tools/collection.mjs, made up; `gpu`: the fast card, or the processor's own; `outside`: come by this name, as a telephone; `query`: the page's, and the drawing is the full one unless it says `light`, or `auto` for the page to choose; `first`: there are no discs yet, so there is no scene to wait for; `fresh`: it was just installed, so it begins in the light; `signature`: let it play, as the tools do without it; `running`: the port of a server that is already there; `hz`: as on a screen of that many pictures a second; `open`: without the page's policy, for a tool that puts something of its own in the sound; `before`: done to the page before it is asked for */
export async function openPage({ width, height, gpu, query = '', ask = silentDj, output = 'direct', card, collection, library: given, comics, choose, scale = 1, more = [], outside, first = false, fresh = false, signature = false, mobile = false, running, hz, open = false, before }) {
  // SHELFWORN_CARD=integrated leaves the fast card to whoever is using it.
  if (gpu && process.env.SHELFWORN_CARD === 'integrated') gpu = 'integrated'
  if (gpu === true) await waitForCard()
  const chosen = given || collection || running ? undefined : await toolsCollection()
  const library = given ?? chosen?.library
  const server = createApp(collection ?? /** @type {NonNullable<typeof collection>} */ (chosen?.collection ?? library), { library, comics, choose, ask, output, card, outside, shrink: outside ? (await import('../server/shrink.mjs')).shrink : undefined })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(null)))
  const port = running ?? /** @type {import('node:net').AddressInfo} */ (server.address()).port
  const way = outside ? await bringHere(outside, port) : null
  const profile = await mkdtemp(join(tmpdir(), 'cds-3d-'))
  const browser = await puppeteer.launch({
    executablePath: CHROME,
    headless: true,
    userDataDir: profile,
    defaultViewport: { width, height, deviceScaleFactor: scale, isMobile: Boolean(outside || mobile), hasTouch: Boolean(outside || mobile) },
    args: [...more, onlyHere(way ? `MAP ${outside} 127.0.0.1:${way.port}` : ''), ...(way ? [`--ignore-certificate-errors-spki-list=${way.key}`] : []), '--lang=en-US', '--mute-audio', '--autoplay-policy=no-user-gesture-required', ...(gpu ? FAST_CARD.map((a) => (gpu === 'integrated' ? a.replace('high_performance', 'low_power') : a)) : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--disable-gpu-compositing'])]
  })
  const page = await browser.newPage()
  waitFromOutside(page)
  await withoutPads(page)
  if (open) await page.setBypassCSP(true)
  if (!signature) await page.evaluateOnNewDocument(() => {
    // It runs in every document, also the blank one a tool reloads by asking for a phone before the page: no storage there.
    try { sessionStorage.setItem('signed', '1') } catch { /* see above */ }
  })
  if (!fresh) await wasThere(page)
  if (hz) await page.evaluateOnNewDocument(atPaceOf, hz)
  page.on('console', (m) => m.type() === 'error' && console.error('page:', m.text()))
  /** @type {Promise<never>} */
  const broken = new Promise((_, reject) => page.on('pageerror', (e) => reject(new Error(`The page broke: ${e}`))))
  broken.catch((e) => console.error(String(e)))
  const close = async () => {
    // A hidden Chrome with a live WebGL page can ignore the polite request.
    await Promise.race([browser.close(), new Promise((resolve) => setTimeout(resolve, 4000))])
    browser.process()?.kill()
    way?.stop()
    server.close()
    server.closeAllConnections()
    await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(() => {})
  }
  try {
    await before?.(page)
    await page.goto(`${outside ? `https://${outside}` : `http://127.0.0.1:${port}`}/?${outside || /\blight\b|\bauto\b/.test(query) ? '' : 'full&'}${query}`)
    if (first) return { page, close, port, way, pid: Number(browser.process()?.pid) }
    await Promise.race([broken, page.waitForFunction(() => /** @type {any} */ (window).cds && /** @type {any} */ (window).cds.begun !== false, { timeout: 60000 })]) // an older page does not say
    await page.evaluate(() => /** @type {any} */ (window).cds.freeze(true))
  } catch (error) {
    await close()
    throw error
  }
  return { page, close, port, way, pid: Number(browser.process()?.pid) }
}
