// The page of the Android app in a hidden browser, as on a telephone, with a made-up Android half: the same bridge,
// over a made-up collection, and a player that only counts the time. It goes from the first folder to the Back button.
//
//   node tools/android.mjs [--gpu] [--shots] [--discs 40]
import assert from 'node:assert/strict'
import { cp, mkdir, mkdtemp, open, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { extname, join, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import puppeteer from 'puppeteer-core'
import { buildPage, version } from '../android/web/build.mjs'
import { CHROME, FAST_CARD, onlyHere, waitFromOutside } from './browser.mjs'
import { flacFile, wordsFile } from './made.mjs'

const { values } = parseArgs({ options: { gpu: { type: 'boolean' }, shots: { type: 'boolean' }, discs: { type: 'string', default: '40' } } })
const wait = (/** @type {number} */ ms) => new Promise((resolve) => setTimeout(resolve, ms))
const ok = (/** @type {string} */ text) => console.log(`ok  ${text}`)
const root = await mkdtemp(join(tmpdir(), 'shelfworn-android-'))
const [web, music, profile] = ['web', 'Music', 'profile'].map((name) => join(root, name))
const FOLDER = '/Internal storage/Music'
const INSETS = { top: 32, right: 0, bottom: 24, left: 0 }

// --- A collection ------------------------------------------------------------------------------------------
const drawn = fileURLToPath(new URL('../web/discs/covers/', import.meta.url))
const covers = await readdir(drawn)
await Promise.all([buildPage(web), ...Array.from({ length: Number(values.discs) }, async (_, i) => {
  const dir = join(music, `Artist ${String(i % 17).padStart(2, '0')}`, `${1970 + (i % 50)} - Album ${i}`)
  await mkdir(dir, { recursive: true })
  await cp(join(drawn, covers[i % covers.length]), join(dir, 'cover.webp'))
  await writeFile(join(dir, '01.lrc'), wordsFile(true))
  await writeFile(join(dir, '02.lrc'), wordsFile(false))
  for (let n = 1; n <= 9; n++) await writeFile(join(dir, `0${n}.flac`), flacFile({ artist: `Artist ${i % 17}`, album: `Album ${i}`, title: `Song ${n}`, number: n, year: 1970 + (i % 50) }, { seconds: 180 }))
})])

// --- The Android half, made up -----------------------------------------------------------------------------
/** @type {Record<string, string>} */
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.glb': 'model/gltf-binary', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' }
/** What the page asked of the internet. @type {string[]} */
const lookups = []
const server = createServer(async (req, res) => {
  const { pathname, searchParams } = new URL(req.url ?? '/', 'http://here')
  const send = (/** @type {number} */ status, /** @type {string | Uint8Array} */ body, type = 'application/json', more = {}) => void res.writeHead(status, { 'content-type': type, ...more }).end(body)
  const path = searchParams.get('path') ?? ''
  const inside = path === FOLDER || path.startsWith(`${FOLDER}/`)
  const file = join(music, path.slice(FOLDER.length))
  const says = async (/** @type {string} */ at) => {
    const s = await stat(at)
    return s.isDirectory() ? { dir: true, size: 0, mtime: 0 } : { dir: false, size: s.size, mtime: Math.round(s.mtimeMs) }
  }
  try {
    if (pathname === '/native/ask') {
      lookups.push(searchParams.get('url') ?? '')
      return send(503, '{"error":"away"}')
    }
    if (pathname.startsWith('/native/')) {
      if (!inside || path.includes('..')) return send(403, '{"error":"closed"}')
      if (pathname === '/native/list') return send(200, JSON.stringify({ entries: await Promise.all((await readdir(file)).map(async (name) => ({ name, ...await says(join(file, name)) }))) }))
      if (pathname === '/native/stat') return send(200, JSON.stringify(await says(file)))
      const handle = await open(file)
      const { size } = await handle.stat()
      const bytes = Buffer.alloc(Math.max(0, Math.min(Number(searchParams.get('length')), size - Number(searchParams.get('from')))))
      if (bytes.length) await handle.read(bytes, 0, bytes.length, Number(searchParams.get('from')))
      await handle.close()
      return send(200, bytes, 'application/octet-stream', { 'x-size': size })
    }
    const own = join(web, pathname === '/' ? 'index.html' : pathname)
    if (!own.startsWith(web + sep)) return send(403, '')
    send(200, await readFile(own), TYPES[extname(own)] ?? 'application/octet-stream')
  } catch {
    send(404, '{"error":"gone"}')
  }
})
await new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(null)))
const { port } = /** @type {import('node:net').AddressInfo} */ (server.address())

/** @typedef {import('../android/web/bridge.js').Song} Song */
const phone = {
  /** Every order, in turn. @type {string[]} */
  heard: [], kept: /** @type {string[]} */ ([]), opened: /** @type {string[]} */ ([]), artwork: '', volume: 0.5,
  albumId: /** @type {string | null} */ (null), songs: /** @type {Song[]} */ ([]), index: 0, playing: false, at: 0, since: 0,
  place: () => phone.at + (phone.playing ? (performance.now() - phone.since) / 1000 : 0),
  now: () => ({ playing: phone.playing, albumId: phone.albumId, trackId: phone.songs[phone.index]?.id ?? null, at: phone.place(), of: phone.songs[phone.index]?.seconds ?? 0 }),
  move(/** @type {Partial<{ index: number, playing: boolean, at: number }>} */ to) {
    Object.assign(phone, { at: phone.place(), ...to, since: performance.now() })
    void tellPage({ event: 'now', ...phone.now() })
  }
}
/** @param {any} how @returns {unknown} */
function obey(how) {
  phone.heard.push(how.do)
  if (how.do === 'hello') return { version, android: '15 (API 35)', formats: ['FLAC', 'MP3', 'AAC', 'Vorbis', 'Opus', 'WAV'], now: phone.now(), volume: phone.volume, insets: INSETS }
  if (how.do === 'choose') return { path: FOLDER }
  if (how.do === 'keep') phone.kept = how.paths
  if (how.do === 'play') {
    Object.assign(phone, { albumId: how.album.id, songs: how.tracks, playing: false })
    phone.move({ index: how.index, at: how.at, playing: !how.paused })
  }
  if (how.do === 'artwork') phone.artwork = how.jpeg
  if (how.do === 'pause') phone.move({ playing: false })
  if (how.do === 'resume') phone.move({ playing: true })
  if (how.do === 'skip') phone.move({ index: Math.max(0, Math.min(phone.songs.length - 1, phone.index + how.by)), at: 0 })
  if (how.do === 'seek') phone.move({ at: how.at })
  if (how.do === 'volume') phone.volume = how.level
  if (how.do === 'open') phone.opened.push(how.url)
  return {}
}

const browser = await puppeteer.launch({
  executablePath: CHROME, headless: true, userDataDir: profile,
  defaultViewport: { width: 393, height: 851, deviceScaleFactor: values.gpu ? 2.75 : 1, isMobile: true, hasTouch: true },
  args: [onlyHere(), '--lang=en-US', '--mute-audio', '--autoplay-policy=no-user-gesture-required', ...(values.gpu ? FAST_CARD : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--disable-gpu-compositing'])]
})
const page = await browser.newPage()
waitFromOutside(page)
/** @type {string[]} */
const wrong = []
page.on('pageerror', (e) => wrong.push(String(e)))
page.on('console', (m) => m.type() === 'error' && wrong.push(m.text()))
await page.exposeFunction('orderOfThePage', async (/** @type {string} */ text) => {
  const how = JSON.parse(text)
  await tellPage({ id: how.id, ok: obey(how) })
})
await page.evaluateOnNewDocument(() => {
  sessionStorage.setItem('signed', '1')
  const w = /** @type {any} */ (window)
  w.android = { postMessage: (/** @type {string} */ text) => void w.orderOfThePage(text), onmessage: null }
})
const tellPage = (/** @type {unknown} */ what) => page.evaluate((text) => /** @type {any} */ (window).android?.onmessage?.({ data: text }), JSON.stringify(what)).catch(() => {})

const state = () => page.evaluate(() => {
  const { cds } = /** @type {any} */ (window)
  const c = cds?.state.chosen
  return { goal: cds?.state.goal, out: Boolean(c), opening: Boolean(c?.opening), open: c?.open ?? 0, list: c?.list?.tracks.length ?? 0, zoom: cds?.zoom.toZ, language: document.documentElement.lang, menu: Boolean(document.querySelector('dialog[open]')) }
})
/** @param {(s: Awaited<ReturnType<typeof state>>) => boolean} good @param {string} what */
async function until(good, what, ms = 20000) {
  for (const end = performance.now() + ms; ; await wait(60)) {
    const s = await state().catch(() => null)
    if (s && good(s)) return s
    if (performance.now() > end) throw new Error(`${what}: still ${JSON.stringify(s)}`)
  }
}
const shown = () => page.waitForFunction(() => /** @type {any} */ (window).cds?.shown(), { timeout: 60000 })
async function shot(/** @type {string} */ name) {
  if (!values.shots) return
  await mkdir('shots', { recursive: true })
  await page.screenshot({ path: `shots/android-${name}.png` })
}
/** Where the disc in front is. */
const front = () => page.evaluate(() => {
  const { cds } = /** @type {any} */ (window)
  const { x, y } = cds.stage.discAt(cds.placed()[Math.max(0, cds.slots().indexOf(Math.round(cds.state.goal)))])
  return { x: ((x + 1) / 2) * innerWidth, y: ((1 - y) / 2) * innerHeight }
})
/** The words on the page: where they are, how large, how far they went, and how the case is turned. */
const words = () => page.evaluate(() => {
  const box = /** @type {HTMLElement | null} */ (document.querySelector('#lyrics.on'))
  if (!box) return null
  const { left, right, top, bottom } = box.getBoundingClientRect()
  const roll = /** @type {HTMLElement} */ (box.firstElementChild)
  const lines = /** @type {HTMLElement[]} */ ([...roll.children])
  const { cds } = /** @type {any} */ (window)
  const { yaw, pitch } = cds.state.chosen
  let caseEnds = 0
  for (let y = 0; y < innerHeight; y += 4) if (cds.stage.pick(cds.placed(), innerWidth / 2, y) >= 0) caseEnds = y
  return { whole: left >= 0 && right <= innerWidth && lines.every((l) => l.scrollWidth <= l.clientWidth + 1), under: top >= caseEnds && bottom < innerHeight, middle: { x: (left + right) / 2, y: (top + bottom) / 2 }, letters: parseFloat(getComputedStyle(box).fontSize), up: parseFloat(roll.style.translate.split(' ')[1] ?? '0'), seen: Number(getComputedStyle(box).opacity), timed: Boolean(lines[0]?.classList.contains('seek-line')), turned: [yaw, pitch].join() }
})
/** The buttons hide by themselves: a finger brings them first. */
async function pressPlay() {
  await page.evaluate(() => /** @type {any} */ (window).cds.hud.come())
  await page.waitForFunction(() => !document.body.matches('.quiet, .coming'))
  await page.tap('#play')
}
const pressBack = () => tellPage({ event: 'back' })

try {
  await page.goto(`http://127.0.0.1:${port}/`)
  await page.waitForSelector('#music[open]')
  await page.waitForFunction(() => document.getElementById('music-says')?.textContent?.includes('nothing else on your phone'))
  assert.deepEqual(await page.$$eval('#path, #browse, #quit', (all) => all.map((e) => e.getClientRects().length)), [0, 0, 0])
  assert.equal(await page.$eval('#online', (e) => /** @type {HTMLInputElement} */ (e).checked), false, 'lookups are on')
  await shot('first')
  await pressBack()
  await page.waitForFunction(() => document.querySelector('#music[open]'))
  assert.equal(phone.heard.at(-1), 'leave')
  ok('the first time it asks for a folder, with lookups off, and Back leaves')

  await page.tap('#choose')
  await page.waitForSelector('#folders input')
  await page.tap('#done')
  await shown()
  assert.deepEqual(phone.kept, [FOLDER])
  assert.equal(await page.evaluate(() => /** @type {any} */ (window).cds.albums.length), Number(values.discs))
  await wait(1200)
  await shot('shelf')
  const inWay = await page.evaluate(({ top, bottom }) => ['#views', '#more'].filter((id) => {
    const r = /** @type {Element} */ (document.querySelector(id)).getBoundingClientRect()
    return r.top < top || r.bottom > innerHeight - bottom || r.left < 0 || r.right > innerWidth
  }), INSETS)
  assert.deepEqual(inWay, [], 'under the bars')
  ok(`${values.discs} discs of a chosen folder are on the shelf, and the controls keep clear of the bars`)

  const from = await until((s) => Number.isInteger(s.goal), 'the shelf rests')
  const finger = await page.touchscreen.touchStart(360, 420)
  for (let x = 360; x > 40; x -= 20) {
    await finger.move(x, 420)
    await wait(8)
  }
  await wait(400) // it rests there, and the shelf with it
  const held = await state()
  assert.ok(held.goal > from.goal + 0.8, `under the finger it went from ${from.goal} to ${held.goal}`)
  await finger.end()
  const slow = await until((s) => Number.isInteger(s.goal), 'the shelf comes to rest')
  assert.ok(Math.abs(slow.goal - held.goal) <= 0.5, 'let go slowly, it does not fly')
  const flick = await page.touchscreen.touchStart(360, 420)
  for (let x = 360; x > 100; x -= 60) await flick.move(x, 420)
  await flick.end()
  await wait(500)
  const flown = await until((s) => Number.isInteger(s.goal), 'the thrown shelf comes to rest')
  // Drawn by the processor there are six pictures a second, too few to tell a throw from a push.
  assert.ok(flown.goal >= slow.goal + (values.gpu ? 3 : 1), `thrown from ${slow.goal}, it stopped at ${flown.goal}`)
  await wait(900)
  const [a, b] = [await page.touchscreen.touchStart(170, 420), await page.touchscreen.touchStart(220, 420)]
  for (let i = 1; i <= 10; i++) {
    await a.move(170 - i * 6, 420)
    await b.move(220 + i * 6, 420)
    await wait(16)
  }
  await a.end()
  await b.end()
  const close = await until((s) => s.zoom > 1.3, 'two fingers bring it closer')
  assert.equal(close.out, false, 'two fingers took a disc out')
  await pressBack()
  await until((s) => s.zoom === 1, 'Back leaves the zoom')
  await wait(900)
  ok('one finger goes along the shelf and throws it, two bring it closer, and Back undoes it')

  const at = await front()
  await page.touchscreen.tap(at.x, at.y)
  await until((s) => s.out && s.list === 9, 'a tap takes a disc out')
  await wait(1300)
  await shot('out')
  await page.touchscreen.tap(196, 400)
  await until((s) => s.open > 0.98, 'another opens it')
  await wait(500)
  await pressPlay()
  await until(() => phone.playing && phone.artwork?.length > 100, 'it plays')
  assert.equal(phone.songs.length, 9)
  assert.equal(phone.songs[0].path.startsWith(FOLDER), true)
  await wait(1200)
  await shot('playing')
  assert.ok(await page.evaluate(() => document.querySelector('#play span')?.textContent === 'Pause'))
  ok('a tap takes a disc out, another opens it, and it plays its nine songs with its cover')

  await pressPlay()
  await until(() => !phone.playing, 'it pauses')
  await pressPlay()
  await until(() => phone.playing, 'it goes on')
  phone.move({ index: 3, at: 0 })
  await page.waitForFunction(() => /** @type {any} */ (window).cds.state.chosen.list.lit[0].row === 3)
  ok('pause, go on, and the song Android went to by itself is the one marked')

  // The ring round the disc: found as a finger would, by trying.
  await page.touchscreen.tap(8, 700)
  const ring = await page.evaluate(() => {
    const { cds } = /** @type {any} */ (window)
    /** @type {{ x: number, y: number } | undefined} */
    let from
    /** @type {{ x: number, y: number } | undefined} */
    let to
    for (let y = 60; y < innerHeight - 60; y += 4) for (let x = 4; x < innerWidth; x += 4) {
      const r = cds.stage.roundDisc(cds.placed()[0], x, y, 0)
      if (r?.near && r.turn > 0.38 && r.turn < 0.42) from ??= { x, y }
      if (r?.near && r.turn > 0.52 && r.turn < 0.56) to ??= { x, y }
    }
    return from && to ? { from, to } : null
  })
  assert.ok(ring, 'there is no ring to take')
  // At the first touch: nothing has to be woken up before.
  const thumb = await page.touchscreen.touchStart(ring.from.x, ring.from.y)
  for (let i = 1; i <= 8; i++) await thumb.move(ring.from.x + ((ring.to.x - ring.from.x) * i) / 8, ring.from.y + ((ring.to.y - ring.from.y) * i) / 8)
  await thumb.end()
  await until(() => phone.heard.includes('seek'), 'the ring takes the song')
  assert.ok(phone.place() > 60 && phone.place() < 125, `it went to ${phone.place()}`)
  ok(`the ring takes the song to ${Math.round(phone.place())} of 180 seconds`)

  phone.move({ index: 0, at: 9 })
  await pressBack()
  await until((s) => s.out && !s.opening && s.open < 0.02, 'the lid shuts')
  const pressWords = () => page.evaluate(() => /** @type {HTMLElement} */ ([...document.querySelectorAll('#menu .wide')].find((e) => e.textContent === 'Lyrics')).click())
  await pressWords()
  /** @param {boolean} timed */
  const read = async (timed) => {
    for (const end = performance.now() + 15000; ; await wait(60)) {
      const w = await words()
      if (w && w.timed === timed && w.seen > 0.95) return w
      assert.ok(performance.now() < end, `the words are not there: ${JSON.stringify(w)}`)
    }
  }
  const sung = await read(true)
  await wait(700)
  await shot('words-timed')
  assert.ok(sung.whole && sung.under && sung.letters >= 17, JSON.stringify(sung))
  phone.move({ index: 1, at: 1 })
  const still = await read(false)
  await wait(700)
  await shot('words')
  assert.ok(still.whole && still.under && still.letters >= 17, JSON.stringify(still))
  const reader = await page.touchscreen.touchStart(still.middle.x, still.middle.y + 90)
  for (let i = 1; i <= 8; i++) await reader.move(still.middle.x, still.middle.y + 90 - i * 25)
  await reader.end()
  await wait(500)
  const moved = await read(false)
  await shot('words-moved')
  assert.ok(moved.up < still.up - 120, `they went from ${still.up} to ${moved.up}`)
  assert.equal(moved.turned, still.turned, 'reading turned the case')
  await pressWords()
  ok('the words are under the case and read whole, those of the song by itself and the others with a finger, which does not turn it')

  const album = phone.albumId
  await page.reload()
  await shown()
  await page.waitForFunction((id) => /** @type {any} */ (window).cds.now?.albumId === id || document.title, {}, album)
  assert.ok(phone.playing)
  ok('the page starts again and the music goes on')

  await page.evaluate(() => /** @type {any} */ (window).cds.show('shelf'))
  await wait(900)
  const again = await front()
  await page.touchscreen.tap(again.x, again.y)
  await until((s) => s.out && s.list > 0, 'out again')
  await wait(1200)
  await page.evaluate(() => /** @type {any} */ (window).cds.toggleLid())
  await until((s) => s.open > 0.98, 'open again')
  await pressBack()
  await until((s) => s.out && !s.opening, 'Back shuts the lid')
  await pressBack()
  await until((s) => !s.out, 'Back puts it on the shelf')
  await wait(600)
  const orders = phone.heard.length
  await pressBack()
  await until(() => phone.heard.slice(orders).includes('leave'), 'Back leaves')
  ok('Back: shuts the lid, puts the disc back, and leaves')

  /** All six views at once on the narrowest telephone, and tall enough for a finger. */
  const viewsFit = () => page.evaluate(() => [.../** @type {NodeListOf<HTMLElement>} */ (document.querySelectorAll('#views button'))].map((b) => b.getBoundingClientRect()).every((r) => r.left >= 12 && r.right <= innerWidth - 12 && r.height >= 48 && r.width >= 44))
  await page.setViewport({ width: 360, height: 800, deviceScaleFactor: 2, isMobile: true, hasTouch: true })
  await wait(600)
  for (const language of ['es', 'en']) {
    await page.evaluate((key) => /** @type {HTMLElement} */ (document.querySelector(`#menu .language [data-key="${key}"]`)).click(), language)
    await until((s) => s.language === language, language)
    await page.evaluate(() => /** @type {any} */ (window).cds.hud.come())
    await wait(500)
    await shot(`narrow-${language}`)
    assert.ok(await viewsFit(), `the six views do not fit in ${language}`)
    assert.doesNotMatch(await page.evaluate(() => [...document.querySelectorAll('dialog')].map((d) => d.textContent).join(' ')), /\b(this|your|the|esta|tu|la) PC\b/, 'it speaks of a PC')
  }
  ok('at 360 across the six views fit, in both languages, and nothing speaks of a PC')

  await page.setViewport({ width: 851, height: 393, deviceScaleFactor: values.gpu ? 2.75 : 1, isMobile: true, hasTouch: true })
  await wait(1500)
  await shown()
  await shot('landscape')
  const aside = await front()
  await page.touchscreen.tap(aside.x, aside.y)
  await until((s) => s.out && s.list > 0, 'out, on its side')
  await wait(1200)
  await shot('landscape-out')
  await page.evaluate(() => /** @type {any} */ (window).cds.toggleLid())
  await until((s) => s.open > 0.98, 'open, on its side')
  await wait(600)
  await shot('landscape-open')
  await pressWords()
  await wait(1600)
  await shot('landscape-words')
  await pressWords()
  await pressBack()
  await until((s) => s.out && !s.opening, 'Back shuts it, on its side')
  await pressBack()
  await until((s) => !s.out, 'and puts it back')
  await wait(600)
  await page.evaluate(() => /** @type {any} */ (document.getElementById('more')).click())
  await until((s) => s.menu, 'the menu')
  await wait(400)
  await shot('menu')
  await page.evaluate(() => /** @type {HTMLElement} */ (document.querySelector('#menu .language [data-key="es"]')).click())
  await until((s) => s.language === 'es', 'in Spanish')
  assert.match(await page.$eval('#menu .menu-keys', (e) => e.textContent ?? ''), /Dos dedos/)
  await page.evaluate(() => /** @type {HTMLElement} */ (document.querySelector('#menu a[href*="github.com"]')).click())
  await until(() => phone.opened.length === 1, 'a page outside')
  await pressBack()
  await until((s) => !s.menu, 'Back closes the menu')
  ok('on its side, the menu, both languages, and a page outside goes to the browser')

  assert.deepEqual(lookups, [], 'it looked something up')
  assert.deepEqual(wrong, [], 'the page complained')
  ok('nothing was looked up on the internet, and the page had nothing to complain of')
} catch (error) {
  await shot('failed')
  console.error({ wrong, last: phone.heard.slice(-8) })
  throw error
} finally {
  await Promise.race([browser.close(), wait(4000)])
  browser.process()?.kill()
  server.close()
  server.closeAllConnections()
  await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(() => {})
}
process.exit()
