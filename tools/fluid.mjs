// How fluid the app is with a collection as large as a person's, and what it takes of the PC: the same things done in this
// checkout, or in another one, so that the two can be compared. It only measures: what must not be lost has a check of its own.
//
//   node tools/fluid.mjs --part open|move|comic|sound|rest [--where pc|phone] [--library home|many] [--root checkout]
//        [--card fast|integrated] [--slow 4] [--rounds 1] [--why]
//
// `--root`: a checkout of another version, with its node_modules. `--slow`: the page's own thread so many times slower (Chrome's
// throttling, which leaves the workers and the graphics as they are). `--rounds`: how many times `rest` goes through a whole
// use before it looks at the memory. `phone` is the page of the Android app in a browser of this PC, over a made-up Android half:
// its numbers are not a telephone's. Each run is a line of stages/fluid/results.jsonl too.
import { Buffer } from 'node:buffer'
import { appendFile, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, join, resolve } from 'node:path'
import process from 'node:process'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'
import { openPage } from './browser.mjs'
import { waitForCard } from './card.mjs'
import { fluidLibrary } from './fluid-library.mjs'
import { COMICS, openPhone } from './made-phone.mjs'
import { watchProcesses } from './processes.mjs'

const { values } = parseArgs({ options: { part: { type: 'string', default: 'open' }, where: { type: 'string', default: 'pc' }, library: { type: 'string', default: 'home' }, root: { type: 'string' }, card: { type: 'string', default: 'fast' }, slow: { type: 'string', default: '1' }, rounds: { type: 'string', default: '1' }, why: { type: 'boolean' } } })
const HERE = fileURLToPath(new URL('..', import.meta.url))
const from = resolve(values.root ?? HERE)
const phone = values.where === 'phone'
const slow = Number(values.slow)
const wait = (/** @type {number} */ ms) => new Promise((resolve) => setTimeout(resolve, ms))
const own = (/** @type {string} */ path) => import(pathToFileURL(join(from, path)).href)
const folders = await fluidLibrary(values.library === 'many' ? 'many' : 'home')
const data = await mkdtemp(join(tmpdir(), 'shelfworn-fluid-'))

/** Runs in the page before anything of its own: times its pictures, its long tasks and the sound that comes out. */
function watch() {
  const w = /** @type {any} */ (window)
  const bench = { late: /** @type {number[]} */ ([]), work: /** @type {number[]} */ ([]), long: /** @type {number[]} */ ([]), last: 0, on: false, heard: /** @type {number | null} */ (null) }
  w.bench = bench
  const ask = window.requestAnimationFrame.bind(window)
  window.requestAnimationFrame = (then) => ask((t) => {
    const at = performance.now()
    then(t)
    if (bench.on) bench.work.push(performance.now() - at)
  })
  let turn = 0
  const tick = (/** @type {number} */ t, /** @type {number} */ mine) => {
    if (!bench.on || mine !== turn) return
    if (bench.last) bench.late.push(t - bench.last)
    bench.last = t
    ask((t) => tick(t, mine))
  }
  w.begin = () => {
    Object.assign(bench, { late: [], work: [], long: [], last: 0, on: true })
    const mine = ++turn
    ask((t) => tick(t, mine))
  }
  w.end = () => {
    bench.on = false
    return { late: bench.late, work: bench.work, long: bench.long }
  }
  new PerformanceObserver((list) => bench.long.push(...list.getEntries().map((e) => e.duration))).observe({ type: 'longtask' })
  // The first sample of the music that is not silence. What the hand does is heard too, by a way of its own that has no worklet.
  const reels = new WeakSet()
  const { addModule } = AudioWorklet.prototype
  AudioWorklet.prototype.addModule = function (/** @type {[string]} */ ...a) {
    reels.add(this)
    return addModule.apply(this, a)
  }
  const { connect } = AudioNode.prototype
  AudioNode.prototype.connect = /** @type {any} */ (function (/** @type {any[]} */ ...a) {
    if (a[0] instanceof AudioDestinationNode && reels.has(/** @type {AudioContext} */ (this.context).audioWorklet)) {
      const ear = new AnalyserNode(this.context, { fftSize: 256 })
      connect.call(this, /** @type {any} */ (ear))
      const heard = new Float32Array(256)
      const timer = setInterval(() => {
        if (this.context.state === 'closed') return clearInterval(timer)
        ear.getFloatTimeDomainData(heard)
        if (bench.heard === null && heard.some((v) => Math.abs(v) > 1e-4)) bench.heard = performance.now()
      }, 4)
    }
    return connect.apply(this, /** @type {any} */ (a))
  })
}

async function open() {
  if (values.card === 'fast') await waitForCard(60)
  const gpu = values.card === 'fast' ? true : /** @type {const} */ ('integrated')
  if (phone) {
    const given = join(data, 'page')
    await (await own('android/web/build.mjs')).buildPage(given)
    const it = await openPhone({ gpu, given, songs: folders.music, comics: folders.comics ?? undefined })
    await it.page.evaluateOnNewDocument(watch)
    await it.page.goto(`http://127.0.0.1:${it.port}/`)
    await it.page.waitForSelector('#music[open]')
    await it.page.tap('#choose')
    await it.page.waitForSelector('#folders input')
    await it.page.waitForSelector('#done:enabled')
    await it.page.tap('#done')
    return it
  }
  const library = await (await own('server/library/library.mjs')).openLibrary({ data, before: '' })
  await library.setFolders([folders.music])
  await library.refresh()
  const comics = await (await own('server/library/comics/shelf.mjs')).openComics({ data })
  if (folders.comics && folders.books) await comics.setFolders([folders.comics, folders.books])
  await comics.settled()
  const server = (await own('server/app.mjs')).createApp(library, { library, comics })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(null)))
  const it = await openPage({ width: 1536, height: 864, scale: 1.25, gpu, hz: 60, query: 'auto', first: true, collection: library, running: server.address().port, before: (page) => page.evaluateOnNewDocument(watch) })
  return { ...it, port: server.address().port, close: async () => { await it.close(); server.close(); server.closeAllConnections() } }
}

/** @type {Record<string, unknown>} */
const out = {}
const round = (/** @type {number} */ v, d = 1) => Math.round(v * 10 ** d) / 10 ** d
const app = await open()
const { page } = app
/** @type {string[]} */
const wrong = []
page.on('pageerror', (error) => wrong.push(String(error)))
const cdp = await page.createCDPSession()
if (values.why) await cdp.send('Profiler.enable')
const until = (/** @type {string} */ what, timeout = 60000) => page.waitForFunction(`(() => { const { cds } = window; return ${what} })()`, { timeout, polling: 20 })
const run = (/** @type {string} */ what) => page.evaluate(`(async () => { const { cds } = window; const wait = (ms) => new Promise((then) => setTimeout(then, ms)); ${what} })()`)
/** When the shelf could first be used, when all in the picture had their own covers, and when every one it makes was made. */
async function opening() {
  const at = async (/** @type {string} */ what) => {
    await until(what)
    return round(Number(await page.evaluate(() => performance.now())), 0)
  }
  const [used, covers] = [await at('cds?.begun'), await at('cds.placed().length > 0 && cds.shown()')]
  return { used, covers, all: await at('cds.ready()'), work: round(((await page.metrics()).TaskDuration ?? 0) * 1000, 0) }
}
/** Where the page's own time went: with what each function called, and by itself. @param {import('puppeteer-core').Protocol.Profiler.Profile} profile */
function explain({ nodes, samples = [], timeDeltas = [] }) {
  const by = new Map(nodes.map((n) => [n.id, n]))
  const above = new Map(nodes.flatMap((n) => (n.children ?? []).map((id) => /** @type {[number, number]} */ ([id, n.id]))))
  const nameOf = (/** @type {number} */ id) => { const { functionName, url, lineNumber } = /** @type {typeof nodes[number]} */ (by.get(id)).callFrame; return `${functionName || '-'} ${url.split('/').pop()}:${lineNumber + 1}` }
  /** @type {Map<string, [number, number]>} */
  const all = new Map()
  samples.forEach((id, i) => {
    const ms = timeDeltas[i] / 1000
    const seen = new Set()
    for (let at = /** @type {number | undefined} */ (id); at !== undefined; at = above.get(at)) {
      const name = nameOf(at)
      if (seen.has(name)) continue
      const was = all.get(name) ?? [0, 0]
      all.set(name, [was[0] + ms, was[1] + (at === id ? ms : 0)])
      seen.add(name)
    }
  })
  return [...all].filter(([name]) => !/^\((root|idle|program)/.test(name)).sort((a, b) => b[1][0] - a[1][0]).slice(0, 34).map(([name, [whole, alone]]) => `    ${whole.toFixed(0).padStart(6)} ms, ${alone.toFixed(0).padStart(5)} by itself  ${name}`).join('\n')
}
/**
 * The page's own tasks by the processor time each took, and not by the clock: that has in it what others on the PC did meanwhile.
 * @param {Uint8Array | undefined} trace
 */
function tasksOf(trace) {
  /** @type {{ name: string, pid: number, tid: number, tdur?: number, args?: { name?: string } }[]} */
  const events = JSON.parse(Buffer.from(trace ?? []).toString()).traceEvents
  /** @type {Map<string, number[]>} */
  const by = new Map(events.filter((e) => e.name === 'thread_name' && e.args?.name === 'CrRendererMain').map((e) => [`${e.pid} ${e.tid}`, []]))
  for (const e of events) if (e.name.endsWith('RunTask') && e.tdur) by.get(`${e.pid} ${e.tid}`)?.push(e.tdur / 1000)
  // Only one of them is the page's: the one that did most.
  const sum = (/** @type {number[]} */ all) => all.reduce((a, b) => a + b, 0)
  const own = [...by.values()].sort((a, b) => sum(b) - sum(a))[0] ?? []
  const over = own.filter((ms) => ms > 50)
  return { own: round(sum(own), 0), ownLongest: round(Math.max(0, ...own), 0), ownLong: over.length, ownLongMs: round(sum(over), 0) }
}
/** What was done while it was watched. @param {string} name @param {() => Promise<unknown>} act */
async function scene(name, act) {
  if (values.why) await cdp.send('Profiler.start')
  else await page.tracing.start({ categories: ['toplevel', '__metadata'] })
  await page.evaluate(() => /** @type {any} */ (window).begin())
  await act()
  const { late, work, long } = /** @type {{ late: number[], work: number[], long: number[] }} */ (await page.evaluate(() => /** @type {any} */ (window).end()))
  const tasks = values.why ? {} : tasksOf(await page.tracing.stop())
  if (values.why) console.log(`${name}\n${explain((await cdp.send('Profiler.stop')).profile)}`)
  const worst = [...late].sort((a, b) => b - a)
  const some = worst.slice(0, Math.max(1, Math.round(worst.length / 100)))
  out[name] = { ...tasks, slowest1: round(some.reduce((a, b) => a + b, 0) / some.length), longest: round(worst[0]), late: worst.filter((ms) => ms > 25).length, of: late.length, long: long.length, longMs: round(long.reduce((a, b) => a + b, 0), 0), work: round(work.reduce((a, b) => a + b, 0), 0) }
}
const along = (/** @type {number} */ by, /** @type {number} */ times, every = 90) => run(`for (let i = 0; i < ${times}; i++) { cds.state.goal += ${by}; cds.wake(); await wait(${every}) } await wait(500)`)
const memory = async (/** @type {ReturnType<typeof watchProcesses>} */ seen) => {
  await cdp.send('HeapProfiler.collectGarbage')
  await wait(1500)
  const now = seen.now()
  return { ...now, all: Object.values(now).reduce((a, b) => a + b, 0), heap: round(((await page.metrics()).JSHeapUsedSize ?? 0) / 1e6, 0) }
}
/** @param {boolean} on */
const hide = (on) => page.evaluate((on) => {
  Object.defineProperty(document, 'hidden', { configurable: true, get: () => on })
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => (on ? 'hidden' : 'visible') })
  document.dispatchEvent(new Event('visibilitychange'))
}, on)

async function moves() {
  await scene('along', () => along(1, 26))
  await scene('back', () => along(-1, 26, 60))
  await scene('views', () => run("for (const v of [...document.querySelectorAll('#views button')].map((b) => b.dataset.view)) { cds.show(v); await wait(700) }"))
  await scene('disc', () => run('for (let i = 0; i < 2; i++) { cds.choose(cds.state.goal + 1); await wait(900); cds.toggleLid(); await wait(800); cds.leave(); await wait(500) }'))
  await scene('menu', () => run("for (let i = 0; i < 2; i++) { cds.menu.open(); await wait(700); document.querySelector('#menu').close(); await wait(400) }"))
}
async function comic() {
  await scene('to comics', async () => {
    await run("cds.showCollection('comics')")
    await until("cds.collection === 'comics' && cds.shown()")
    await wait(400)
  })
  await scene('comics along', () => along(1, 26, 110))
  await until('cds.shown() && !cds.comics.state().coming')
  await scene('comic taken', async () => {
    await run('cds.choose(cds.state.goal)')
    await until("cds.comics.state().out?.phase === 'held'")
    await wait(400)
  })
  const began = performance.now()
  await scene('comic opened', async () => {
    await run('void cds.comics.open()')
    await until('document.querySelector("dialog.comic-ask[open]") || cds.comics.state().reader?.sharp', 30000)
    await run('document.querySelector("dialog.comic-ask .ways button")?.click()')
    await until('cds.comics.state().reader?.sharp', 30000)
  })
  out['comic seen'] = round(performance.now() - began, 0)
  await wait(800)
  await scene('pages', () => run('for (let i = 0; i < 8; i++) { dispatchEvent(new KeyboardEvent("keydown", { key: " ", code: "Space", bubbles: true })); await wait(450) }'))
  await run('cds.comics.back()')
  await until("cds.comics.state().out?.phase === 'held' && !cds.comics.state().reader")
  await run('cds.comics.back()')
  await until('!cds.comics.state().holds && !cds.comics.state().going')
  await run("cds.showCollection('music')")
  await until("cds.collection === 'music' && cds.shown()")
}

const processes = watchProcesses(app.pid)
try {
  if (phone) await until('cds?.begun')
  const first = await opening()
  // The day after: what was kept is there.
  await run('cds.tutorial?.skip()')
  if (values.part === 'open') {
    await wait(3000)
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: slow })
    if (!phone) out.first = first
    await page.reload()
    out.again = await opening()
  } else {
    if (phone && folders.comics && (values.part === 'comic' || values.part === 'rest')) {
      if ('phone' in app) app.phone.picks = COMICS
      await page.evaluate(() => { /** @type {any} */ (window).cds.settings.open('general'); /** @type {HTMLElement} */ (document.querySelector('[data-set=comicFolders]')).click() })
      await page.waitForSelector('#comics .choose:enabled')
      await page.click('#comics .choose')
      await page.waitForSelector('#comics .folders input')
      await page.click('#comics > .row .main')
      await until('cds.comics?.items.length > 100')
      await run("if (cds.collection !== 'music') cds.showCollection('music')")
      await until("cds.collection === 'music' && cds.shown()")
    } else if (!phone && folders.comics) await until('cds.comics?.items.length > 100')
    await wait(1500)
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: slow })
    if (values.part === 'move') await moves()
    if (values.part === 'comic') await comic()
    if (values.part === 'sound') {
      /** @type {number[]} */
      const took = []
      for (const at of [0, 1, 2, 5]) {
        await run(`cds.choose(${at}); await wait(1500); window.bench.heard = null; window.pressed = performance.now(); document.querySelector('#play').click()`)
        await until('window.bench.heard !== null', 15000)
        took.push(round(Number(await page.evaluate(() => { const w = /** @type {any} */ (window); return w.bench.heard - w.pressed })), 0))
        await run("document.querySelector('#play').click(); await wait(300); cds.leave(); await wait(600)")
      }
      Object.assign(out, { firstSound: took[0], nextSounds: took.slice(1) })
    }
    if (values.part === 'rest') {
      out.opened = await memory(processes)
      for (let i = 0; i < Number(values.rounds); i++) {
        await moves()
        if (folders.comics) await comic()
        if (i === 0) out.once = await memory(processes)
      }
      for (const name of Object.keys(out)) if (!['opened', 'once'].includes(name)) delete out[name]
      await run("cds.show('wave')")
      await wait(4000)
      const cpu = processes.cpu()
      const pictures = Number(await page.evaluate(() => /** @type {any} */ (window).cds.stage.renderer.info.render.frame))
      await wait(8000)
      out.still = { cpu: `${round(((processes.cpu() - cpu) / 8) * 100)}% of a core`, pictures: Number(await page.evaluate(() => /** @type {any} */ (window).cds.stage.renderer.info.render.frame)) - pictures }
      out.used = await memory(processes)
      await hide(true)
      await wait(64000)
      out.hidden = await memory(processes)
      await hide(false)
      await wait(3000)
      out.back = await memory(processes)
    }
  }
} finally {
  processes.end()
  await app.close()
  await rm(data, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(() => {})
}
if (wrong.length) out.wrong = wrong
const line = { version: basename(from), ...values, root: undefined, why: undefined, ...out }
await appendFile(join(HERE, 'stages/fluid/results.jsonl'), `${JSON.stringify({ at: new Date().toISOString(), ...line })}\n`)
console.log(JSON.stringify(line))
process.exit()
