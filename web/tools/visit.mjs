// A hidden visit to web/dist: the installed Chrome, muted, with a profile of its own, as a telephone or a desk.
import '../../tools/own-folder.mjs'
import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import puppeteer from 'puppeteer-core'
import { serve } from './serve.mjs'

/** With SOFT=1 the processor draws everything, in fewer pixels because it is slow, and the card is left alone. */
export const SOFT = process.env.SOFT === '1'
/** A laptop has two cards, and a browser is given either. CARD=low is the processor's own; without it, the fast one. */
const CARD = process.env.CARD === 'low' ? '--force_low_power_gpu' : '--force_high_performance_gpu'
export const SCREENS = {
  phone: { width: 393, height: 780, deviceScaleFactor: SOFT ? 1 : 2.75, isMobile: true, hasTouch: true },
  desk: { width: SOFT ? 1280 : 1920, height: SOFT ? 720 : 1080, deviceScaleFactor: 1 },
  /** Isa's telephone, less the bars of its browser: 900x1560 of its own pixels. */
  tablet: { width: 1280, height: 800, deviceScaleFactor: SOFT ? 1 : 2, isMobile: true, hasTouch: true },
  redmi: { width: 393, height: 681, deviceScaleFactor: 2.29, isMobile: true, hasTouch: true }
}
/** The card is shared: whoever is playing a game has it first. */
function cardIsFree() {
  if (existsSync(join(homedir(), '.config/escritorio/modo-juego.on'))) throw new Error('A game has the card (modo-juego.on)')
  if (process.platform === 'win32' && /javaw\.exe/i.test(execFileSync('tasklist', ['/fi', 'imagename eq javaw.exe'], { encoding: 'utf8', windowsHide: true }))) throw new Error('A game has the card (javaw.exe)')
}

/** @param {{ screen?: keyof typeof SCREENS, path?: string, query?: string, hash?: string, language?: string, webgl?: boolean, reduced?: boolean, gate?: (path: string) => Promise<boolean | void> | boolean | void, before?: (page: import('puppeteer-core').Page) => Promise<void> | void }} [how] */
export async function visit({ screen = 'phone', path = '/', query = '', hash = '', language = 'en-US', webgl = true, reduced = false, gate, before } = {}) {
  if (webgl && !SOFT) cardIsFree()
  /** What was asked for, and its bytes. @type {[string, number][]} */
  const sent = []
  const server = serve((path, bytes) => sent.push([path, bytes]), gate)
  await new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(null)))
  const { port } = /** @type {import('node:net').AddressInfo} */ (server.address())
  const origin = `http://127.0.0.1:${port}`
  const profile = await mkdtemp(join(tmpdir(), 'shelfworn-web-'))
  const browser = await puppeteer.launch({
    executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, userDataDir: profile, defaultViewport: SCREENS[screen],
    args: [`--lang=${language}`, `--accept-lang=${language}`, '--mute-audio', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1', ...(webgl ? (SOFT ? ['--disable-gpu', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] : ['--use-angle=d3d11', CARD, '--enable-gpu', '--ignore-gpu-blocklist']) : ['--disable-gpu', '--disable-3d-apis'])]
  })
  const [page] = await browser.pages()
  /** @type {string[]} */
  const errors = []
  /** @type {string[]} */
  const outside = []
  /** What the browser says of itself when there is no card. */
  const soft = (/** @type {string} */ said) => SOFT && /KHR_parallel_shader_compile|GL Driver Message/.test(said)
  page.on('console', (m) => ['error', 'warn'].includes(m.type()) && !soft(m.text()) && errors.push(`${m.type()}: ${m.text()} ${m.location().url ?? ''}`))
  page.on('pageerror', (e) => errors.push(`broke: ${e}`))
  page.on('request', (r) => !r.url().startsWith(origin) && !/^(data|blob):/.test(r.url()) && outside.push(r.url()))
  if ('isMobile' in SCREENS[screen]) await page.setUserAgent((await browser.userAgent()).replace('HeadlessChrome', 'Chrome').replace(/\(.*?\)/, '(Linux; Android 10; K)').replace(' Safari/', ' Mobile Safari/'))
  // Said either way: a machine can have it off for everybody, as GitHub's do.
  await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: reduced ? 'reduce' : 'no-preference' }])
  // A check is not a visit to count: with no place told, nothing is (web/app/measure.js), on this machine as on GitHub's.
  await page.emulateTimezone('UTC')
  if (before) await before(page)
  await page.goto(`${origin}${path}?${query}${hash}`, gate ? { waitUntil: 'domcontentloaded' } : undefined)
  return {
    page, errors, outside, sent,
    wait: (/** @type {number} */ ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    async close() {
      await Promise.race([browser.close(), new Promise((resolve) => setTimeout(resolve, 4000))])
      browser.process()?.kill()
      server.close()
      server.closeAllConnections()
      await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(() => {})
    }
  }
}
