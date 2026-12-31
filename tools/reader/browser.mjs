// The trial page in the installed Chrome, hidden and without the graphics card, with fingers that Chrome takes for real.
import '../own-folder.mjs'
import { spawnSync } from 'node:child_process'
import { mkdtemp, rename, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import puppeteer from 'puppeteer-core'
import { serve } from './serve.mjs'

const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe'
export const PHONE = { width: 393, height: 873, isMobile: true, hasTouch: true }
export const DESK = { width: 1440, height: 810, isMobile: false, hasTouch: false }
export const wait = (/** @type {number} */ ms) => new Promise((resolve) => setTimeout(resolve, ms))
/** @typedef {{ width: number, height: number, isMobile: boolean, hasTouch: boolean, deviceScaleFactor?: number }} Screen */

/**
 * Until nothing holds a file of the folder of a browser that was killed. On a busy machine Windows lets go of them up to seconds after
 * the process is said to be gone, and a Chrome that starts meanwhile cannot open what it keeps, for as long as it runs: no page can
 * help that. A folder with an open file in it cannot be given another name, and so it is known.
 * @param {string} folder
 */
async function released(folder) {
  for (const until = Date.now() + 15000; ;) {
    try {
      await rename(folder, `${folder}-free`)
      break
    } catch (error) {
      if (Date.now() > until) throw new Error(`The browser that was killed still holds its files: ${String(error)}`)
      await wait(20)
    }
  }
  await rename(`${folder}-free`, folder)
}

/** @param {string} folder the built page @param {{ screen?: Screen, still?: boolean, lang?: string, profile?: string }} [how] */
export async function openTrial(folder, how = {}) {
  const trial = await begin(folder, how) ?? await begin(folder, how, true)
  if (!trial) throw new Error('The browser never opened what the page keeps, and neither did another one')
  return trial
}
/** @param {string} folder @param {{ screen?: Screen, still?: boolean, lang?: string, profile?: string }} how @param {boolean} [again] @returns null when Chrome does not open what the page keeps */
async function begin(folder, { screen = PHONE, still = false, lang = 'en-US', profile: given }, again = false) {
  const profile = given ?? await mkdtemp(join(tmpdir(), 'shelfworn-reader-'))
  const server = serve(resolve(folder))
  // The same port each time: what the page kept belongs to its address.
  await new Promise((done) => server.listen(47913, '127.0.0.1', () => done(null)))
  const url = 'http://127.0.0.1:47913/'
  const browser = await puppeteer.launch({
    executablePath: CHROME, headless: true, userDataDir: profile, defaultViewport: { deviceScaleFactor: 1, ...screen },
    args: ['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1', `--lang=${lang}`, '--mute-audio', '--autoplay-policy=no-user-gesture-required', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--disable-gpu-compositing', '--enable-precise-memory-info']
  })
  const page = (await browser.pages())[0]
  /** What went wrong in the page. @type {string[]} */
  const wrong = []
  page.on('pageerror', (e) => wrong.push(String(e)))
  page.on('console', (m) => m.type() === 'error' && wrong.push(m.text()))
  await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: still ? 'reduce' : 'no-preference' }])
  await page.goto(url)
  await page.waitForSelector('#books button', { timeout: 10000 }).catch(async () => {
    // A silent startup can be the page script, or a pending saved-place read; keep the original limit and say which.
    const state = await Promise.race([page.evaluate(async () => {
      const trial = /** @type {any} */ (window).trial
      const saved = trial?.keep ? await Promise.race([
        trial.keep.get('place:comic').then(() => 'answered', (/** @type {unknown} */ error) => `failed: ${String(error)}`),
        new Promise((done) => setTimeout(() => done('pending'), 1000))
      ]) : 'unavailable'
      return { ready: document.readyState, books: document.querySelector('#books')?.children.length ?? null, trial: Boolean(trial), saved }
    }).catch((error) => ({ error: String(error) })), wait(2000).then(() => ({ error: 'page did not answer' }))])
    await browser.close()
    throw new Error(`The page did not begin: ${JSON.stringify(state)}; ${wrong.join('; ')}`)
  })
  // On a machine of GitHub's Chrome can take seconds to open what the page keeps. The page goes on without it after three, which
  // test/reader-keep.test.mjs looks at; what is done here needs it. So it is waited for as long as the start is, and the page begins again with it.
  const kept = () => page.evaluate(() => /** @type {any} */ (window).trial.keep.get('place:comic').then(() => true, () => false))
  if (!await kept()) {
    for (const until = Date.now() + 10000; !await kept(); await wait(100)) {
      if (Date.now() < until) continue
      // Seen on GitHub on 2026-12-29, twice, both in a run where page (away) failed too: it may be the storage of those machines.
      // A Chrome that cannot open it may not do so for as long as it runs, so another one is started, once.
      console.log(`slow: Chrome did not open what the page keeps in 10 s${again ? ', nor when started again' : ', and is started again'}`)
      await browser.close()
      await new Promise((done) => { server.close(done); server.closeAllConnections() })
      if (!given) await rm(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }).catch(() => {})
      return null
    }
    await page.reload()
    await page.waitForSelector('#books button', { timeout: 10000 })
  }
  const cdp = await page.createCDPSession()

  /** @param {'touchStart' | 'touchMove' | 'touchEnd'} type @param {[number, number][]} points @param {number} [timestamp] */
  const send = (type, points, timestamp) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map(([x, y], id) => ({ x, y, id })), ...(timestamp === undefined ? {} : { timestamp }) })
  const touch = {
    down: (/** @type {[number, number][]} */ ...points) => send('touchStart', points),
    move: (/** @type {[number, number][]} */ ...points) => send('touchMove', points),
    up: () => send('touchEnd', []),
    /** From one place to another in so many milliseconds. @param {[number, number]} from @param {[number, number]} to @param {number} ms @param {{ lift?: boolean, press?: boolean }} [how] */
    async slide(from, to, ms, { lift = true, press = true } = {}) {
      // Each place goes with the time the finger was there. Without it the browser says when it heard of it, and on a busy
      // machine many come at once: the finger would seem several times faster than it was.
      const at = Date.now()
      if (press) await send('touchStart', [from], at / 1000)
      const began = Date.now()
      /** @type {Promise<unknown>} */
      let last = Promise.resolve()
      for (let gone = 0; gone < ms;) {
        await wait(8)
        // A finger does not wait for the page, nor for this: what it did meanwhile is told too.
        for (const now = Date.now() - began; gone < ms && gone < now;) {
          gone = Math.min(ms, gone + 8)
          const t = gone / ms
          last = send('touchMove', [[from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t]], (began + gone) / 1000)
        }
      }
      if (lift) await send('touchEnd', [], (began + ms) / 1000)
      else await last
    },
    /** Let go of after 40 ms, with the times of the finger: a page that is busy for half a second would see a long press. @param {number} x @param {number} y */
    async tap(x, y) {
      const at = Date.now() / 1000
      await send('touchStart', [[x, y]], at)
      await send('touchEnd', [], at + 0.040)
    },
    /** Two taps 110 ms apart, with the times of the finger. @param {[number, number]} first @param {[number, number]} second */
    async twice(first, second) {
      const at = Date.now() / 1000
      await Promise.all([send('touchStart', [first], at), send('touchEnd', [], at + 0.040), send('touchStart', [second], at + 0.110), send('touchEnd', [], at + 0.150)])
    },
    /** A 70 ms flick, with the times of the finger, even if the browser is busy. @param {[number, number]} from @param {[number, number]} to */
    async flick(from, to) {
      const at = Date.now() / 1000
      await send('touchStart', [from], at)
      await send('touchMove', [[(from[0] + to[0]) / 2, (from[1] + to[1]) / 2]], at + 0.035)
      await send('touchMove', [to], at + 0.065)
      await send('touchEnd', [], at + 0.070)
    }
  }
  const state = () => page.evaluate(() => /** @type {any} */ (window).trial.state())
  return {
    page, cdp, touch, state, wrong, profile,
    /** Until nothing moves and the page is as sharp as it gets. */
    async rest() {
      for (let i = 0; i < 400; i++) {
        const s = await state()
        if (s && !s.moves && s.sharp) return s
        await wait(25)
      }
      throw new Error(`It does not rest: ${JSON.stringify(await state())}`)
    },
    async open(/** @type {string} */ id) {
      // And every time: a book opened while that does not answer has forgotten its place and its direction, as it should.
      for (const until = Date.now() + 20000; !await kept() && Date.now() < until;) await wait(100)
      await page.evaluate((id) => /** @type {any} */ (window).trial.read(id), id)
      await this.rest()
      await wait(220) // it comes out of the dark
      return state()
    },
    /** @param {boolean} [kill] as when the system does away with an app: nothing is told, nothing is finished */
    async close(kill = false) {
      const pid = Number(browser.process()?.pid)
      if (kill) {
        spawnSync('taskkill', ['/F', '/T', '/PID', String(pid)])
        await released(profile)
      } else await Promise.race([browser.close(), wait(4000)])
      browser.process()?.kill()
      server.close()
      server.closeAllConnections()
      if (!given && !kill) await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(() => {})
    }
  }
}
