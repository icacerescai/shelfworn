// The hands of the verify-shelfworn skill: opens the real program with data of its own and a made-up collection, uses it with
// real mouse, keys and touches, and keeps what it saw. Every call is a process of its own; the program stays open between them.
//
//   node .claude/skills/verify-shelfworn/verify.mjs launch [--program <Shelfworn.exe>] [--first]
//   ... doctor | journey <name|all> | keys <Key...> | type <words> | click <selector> [text] | state | shot <name> | text <selector> | stop
/* global console, setTimeout, URL, window, document, innerHeight, innerWidth */
import { spawn, execFileSync } from 'node:child_process'
import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'
import puppeteer from 'puppeteer-core'
import { makeComics } from '../../../tools/comics/made.mjs'
import { flacFile, wavFile } from '../../../tools/made.mjs'

const ROOT = fileURLToPath(new URL('../../..', import.meta.url))
/** Ignored by git. `evidence` outlives `stop`; everything else in here is of one run. */
const PLACE = join(ROOT, 'stages', 'verify'), RUN = join(PLACE, 'run.json')
const wait = (ms) => new Promise((done) => setTimeout(done, ms))
const [what = 'help', ...rest] = process.argv.slice(2)
const flag = (name) => { const i = rest.indexOf(name); return i < 0 ? null : rest[i + 1] ?? '' }
const run = existsSync(RUN) ? JSON.parse(readFileSync(RUN, 'utf8')) : null
const alive = (pid) => { try { process.kill(pid, 0); return true } catch { return false } }
const fail = (why) => { console.error(why); process.exit(1) }

/** Made up: 12 discs of three tracks that sound, one with two discs in it, and a damaged folder. The comics are those of tools/comics/made.mjs, drawn once and kept in dist/. */
async function collection(to) {
  for (let i = 1; i <= 12; i++) for (const cd of i === 3 ? ['CD1', 'CD2'] : ['']) {
    const dir = join(to, 'Music', `Artist ${i % 4}`, `${1980 + i} - Record ${i}`, cd)
    mkdirSync(dir, { recursive: true })
    for (let n = 1; n <= 3; n++) writeFileSync(join(dir, `0${n} Song ${n}.wav`), wavFile(20, 160 + i * 20 + n * 9))
  }
  mkdirSync(join(to, 'Damaged', 'Album'), { recursive: true })
  writeFileSync(join(to, 'Damaged', 'Album', '1 Empty.flac'), '')
  writeFileSync(join(to, 'Damaged', 'Album', '2 Silent.flac'), flacFile({ artist: 'Nobody', album: 'Album', title: 'Silent', number: 2 }))
  writeFileSync(join(to, 'Damaged', 'Album', '3 Good.wav'), wavFile(20))
  writeFileSync(join(to, 'Damaged', 'Broken.cbz'), 'no comic')
}

async function launch() {
  if (run && alive(run.pid)) fail(`One is open already (pid ${run.pid}). Use it, or: verify.mjs stop`)
  if (run) rmSync(run.dir, { recursive: true, force: true }) // of a run that did not get to `stop`
  const id = new Date().toISOString().slice(0, 19).replace(/\D/g, ''), dir = join(PLACE, `run-${id}`), evidence = join(PLACE, 'evidence', id)
  mkdirSync(evidence, { recursive: true })
  mkdirSync(join(dir, 'local'), { recursive: true })
  await collection(join(dir, 'collection'))
  const program = flag('--program') ? resolve(flag('--program')) : null, port = 9800 + Math.floor(Math.random() * 190)
  const child = spawn(program ?? join(ROOT, 'node_modules/electron/dist/electron.exe'), [...(program ? [] : [ROOT]), `--remote-debugging-port=${port}`, ...(process.env.CI ? ['--enable-unsafe-swiftshader'] : [])], {
    cwd: ROOT, detached: true, stdio: 'ignore', env: { ...process.env, SHELFWORN_HIDDEN: '1', SHELFWORN_DATA: join(dir, 'data'), LOCALAPPDATA: join(dir, 'local') }
  })
  child.unref()
  writeFileSync(RUN, JSON.stringify({ id, dir, evidence, port, pid: child.pid, program: program ?? 'the source, with electron .' }))
  const a = await hold({ id, dir, evidence, port, pid: child.pid })
  await a.page.waitForSelector('#music[open]', { timeout: 60000 })
  await a.page.waitForFunction(() => !document.getElementById('choose').disabled, { timeout: 30000, polling: 100 })
  if (!rest.includes('--first')) await a.choose(join(dir, 'collection', 'Music'), await makeComics())
  console.log(`ready: pid ${child.pid}, port ${port}\nevidence: ${evidence}`)
  await a.browser.disconnect()
}

/** Takes hold of the one that is open. */
async function hold(of = run) {
  if (!of || !alive(of.pid)) fail('None is open: verify.mjs launch')
  let browser = null
  for (const end = Date.now() + 60000; !browser; await wait(100)) {
    if (Date.now() > end || !alive(of.pid)) fail('It did not open')
    browser = await puppeteer.connect({ browserURL: `http://127.0.0.1:${of.port}`, defaultViewport: null }).catch(() => null)
  }
  let page
  for (const end = Date.now() + 60000; !(page = (await browser.pages()).find((p) => p.url().startsWith('http://127.0.0.1:'))); await wait(50)) if (Date.now() > end) fail('It has no page')
  const see = (f, ...a) => page.evaluate(f, ...a)
  // Never give `state.chosen` back: it holds the whole scene, and copying it stops the page for a minute.
  const state = () => see(() => {
    const c = window.cds
    return !c?.state ? null : { view: c.state.view, collection: c.collection, discs: c.albums?.length ?? 0, comics: c.comics?.items?.length ?? 0, at: Number(c.state.goal.toFixed(2)), out: c.state.chosen?.album?.title ?? null, lid: Number((c.state.chosen?.open ?? 0).toFixed(2)), holds: c.comics?.holds?.() || null, page: c.comics?.state?.().reader?.page ?? null, playing: c.now.playing, track: c.now.trackId, zoom: Number(c.zoom.toZ.toFixed(2)), dialogs: [...document.querySelectorAll('dialog[open]')].map((d) => d.id || d.className), note: document.querySelector('#note.on')?.innerText ?? '' }
  })
  const until = async (is, ms = 8000) => { for (const end = Date.now() + ms; ; await wait(80)) { const s = await state(); if (s && (await is(s))) return s; if (Date.now() > end) return null } }
  const shot = (name) => page.screenshot({ path: join(of.evidence, `${name}.png`) })
  const keys = async (...all) => { for (const k of all) { await page.keyboard.press(k); await wait(80) } }
  const click = async (selector, text = '') => {
    await page.mouse.move(300, innerHalf); await page.mouse.move(320, innerHalf) // the buttons hide when nobody moves
    await wait(300)
    const e = (await page.evaluateHandle((q, t) => [...document.querySelectorAll(q)].find((x) => x.checkVisibility() && (x.innerText || x.ariaLabel || '').toLowerCase().includes(t.toLowerCase())), selector, text)).asElement()
    if (!e) throw new Error(`nothing to click: ${selector} ${text}`)
    await e.click()
  }
  const innerHalf = Math.round((await see(() => innerHeight)) / 2)
  /** Where the disc in the middle of the shelf is. */
  const middle = () => see(() => { const c = window.cds, d = c.stage.discAt(c.placed()[c.slots().indexOf(Math.round(c.state.goal))]); return [(d.x + 1) / 2 * innerWidth, (1 - d.y) / 2 * innerHeight] })
  /** Back to the shelf, whatever is out or open. */
  const home = async () => { for (let i = 0; i < 7; i++) { const s = await state(); if (!s.out && !s.holds && !s.dialogs.length) return; await keys('Escape'); await wait(700) } }
  /** In the first window: writes folders, says it is all, and waits for the shelf. */
  const choose = async (...folders) => {
    for (const f of folders) {
      await page.click('#path'); await page.type('#path', f); await keys('Enter')
      await page.waitForFunction((p) => document.getElementById('folders').innerText.includes(p), { timeout: 15000, polling: 100 }, f)
    }
    await wait(500)
    await page.click('#done')
    await page.waitForFunction(() => window.cds?.begun && window.cds.shown() && !document.getElementById('signature'), { timeout: 90000, polling: 200 })
    await wait(600)
    await see(() => window.cds.tutorial?.skip?.())
  }
  /** One thing a person does, and what has to be true afterwards. A picture stays of each, right or wrong. */
  const check = async (name, act, is, ms) => {
    let s = null, why = ''
    try { await act(); s = await until(is, ms) } catch (e) { why = e.message.split('\n')[0] }
    await wait(900) // what moves is still by now
    await shot(name.replace(/[^\w]+/g, '-'))
    const line = `${s ? 'ok  ' : 'BAD '} ${name}${s ? '' : ` — ${why || JSON.stringify(await state())}`}`
    console.log(line)
    appendFileSync(join(of.evidence, 'results.txt'), line + '\n')
    if (!s) process.exitCode = 1
    return Boolean(s)
  }
  return { of, browser, page, see, state, until, shot, keys, click, middle, home, choose, check }
}

const JOURNEYS = {
  async shelf(a) {
    const { check, keys, page } = a
    await a.click('#media button', 'Music').catch(() => {})
    await keys('1', 'Home')
    await check('shelf keys go along', () => keys('ArrowRight', 'ArrowRight', 'ArrowLeft'), (s) => s.at === 1)
    await check('shelf wheel goes along', async () => { await page.mouse.move(600, 380); await page.mouse.wheel({ deltaY: 240 }) }, (s) => s.at > 1)
    const { at } = await a.state()
    await check('shelf drag goes along', async () => { await page.mouse.move(800, 380); await page.mouse.down(); await page.mouse.move(400, 380, { steps: 12 }); await page.mouse.up() }, (s) => s.at !== at && Number.isInteger(s.at))
    for (const [k, view] of [['2', 'wave'], ['3', 'shelf'], ['4', 'arc'], ['5', 'crate'], ['6', 'floor'], ['1', 'skewed']]) await check(`shelf view ${view}`, () => keys(k), (s) => s.view === view)
    await check('shelf closer', () => keys('+'), (s) => s.zoom > 1)
    await check('shelf normal size', () => keys('0'), (s) => s.zoom === 1)
  },
  async play(a) {
    const { check, keys } = a
    await a.home(); await a.click('#media button', 'Music').catch(() => {}); await keys('1', 'Home'); await wait(900)
    await check('play a click takes a disc out', async () => a.page.mouse.click(...await a.middle()), (s) => s.out)
    await wait(1200)
    await check('play Enter opens the lid', () => keys('Enter'), (s) => s.lid > 0.9)
    await check('play the button plays', () => a.click('#play'), (s) => s.playing, 12000)
    const at = () => a.see(() => window.cds.player.position()?.at ?? 0), from = await at()
    await wait(1500)
    await check('play the song goes on', () => {}, async () => (await at()) > from + 1)
    const { track } = await a.state()
    await check('play the next track', () => keys('.'), (s) => s.playing && s.track !== track)
    await check('play Space pauses', () => keys('Space'), (s) => !s.playing)
    await check('play Escape puts it back', () => a.home(), (s) => !s.out)
  },
  async read(a) {
    const { check, keys } = a
    await a.home()
    await check('read comics by their button', () => a.click('#media button', 'Comics'), (s) => s.collection === 'comics')
    await keys('Home'); await wait(1200)
    await check('read Enter takes one out', () => keys('Enter'), (s) => s.holds === 'hand', 12000)
    await wait(500)
    await check('read Enter opens it', () => keys('Enter'), async (s) => { if (s.holds === 'asking') await a.click('.comic-ask .ways button'); return s.holds === 'reading' && s.page !== null }, 20000)
    await wait(1200)
    const { page } = await a.state()
    // Manga goes the other way: at its first page only one of the two arrows can turn.
    await check('read a page turns', async () => { await keys('ArrowRight'); await wait(1200); if ((await a.state()).page === page) await keys('ArrowLeft') }, (s) => s.page !== page)
    const { page: left } = await a.state()
    await a.home(); await keys('Enter'); await wait(1300)
    await check('read it opens where it was left', () => keys('Enter'), (s) => s.holds === 'reading' && s.page === left, 15000)
    await a.home()
  },
  async menu(a) {
    const { check, keys } = a
    await a.home()
    await check('menu O opens it', () => keys('o'), (s) => s.dialogs.includes('menu'))
    await check('menu Escape closes it', () => keys('Escape'), (s) => !s.dialogs.length)
    await check('menu its button opens it', () => a.click('#more'), (s) => s.dialogs.includes('menu'))
    await a.home()
    await check('menu ? shows the keys', () => keys('?'), (s) => s.dialogs.includes('help'))
    for (const [name, lang] of [['Español', 'es'], ['English', 'en']]) await check(`menu speaks ${lang}`, () => a.click('#languages button', name), () => a.see((l) => document.documentElement.lang === l, lang))
    await a.home()
  },
  async folders(a) {
    const { check, keys, of } = a, music = join(of.dir, 'collection', 'Music'), away = `${music}-away`
    await a.home(); await a.click('#media button', 'Music').catch(() => {}); await keys('1', 'Home'); await wait(900)
    const { discs } = await a.state()
    await check('folders taken away while open: says so and keeps the shelf', () => renameSync(music, away), (s) => s.note.includes('Music') && s.discs === discs, 15000)
    renameSync(away, music)
    await wait(6000)
    await keys('Enter'); await wait(1300); await keys('Enter'); await wait(1300)
    await check('folders back: it plays again', () => keys('Space'), (s) => s.playing, 12000)
    await keys('Space'); await a.home()
  }
}

if (what === 'launch') await launch()
else if (what === 'stop') {
  if (!run) fail('There is nothing to stop')
  if (alive(run.pid)) {
    const a = await hold()
    await a.see(() => window.close()).catch(() => {}) // as a person closes it
    for (const end = Date.now() + 8000; alive(run.pid) && Date.now() < end; await wait(100));
    if (alive(run.pid)) { console.log('BAD  it did not close with its window'); process.exitCode = 1; execFileSync('taskkill', ['/pid', String(run.pid), '/t', '/f']) }
  }
  rmSync(run.dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
  rmSync(RUN)
  console.log(`closed, and its data is gone. The evidence stays: ${run.evidence}`)
} else if (['doctor', 'journey', 'keys', 'type', 'click', 'state', 'shot', 'text'].includes(what)) {
  const a = await hold()
  if (what === 'doctor') {
    const got = await a.see(() => ({ build: window.shelfworn?.build ?? null, title: document.title, ready: Boolean(window.cds?.begun && window.cds.shown()), card: (() => { const g = window.cds?.stage?.renderer.getContext(), e = g?.getExtension('WEBGL_debug_renderer_info'); return e ? g.getParameter(e.UNMASKED_RENDERER_WEBGL) : null })() }))
    console.log(JSON.stringify({ pid: run.pid, port: run.port, program: run.program, data: existsSync(join(run.dir, 'data')), ...got, state: await a.state() }, null, 2))
    if (!got.ready || !existsSync(join(run.dir, 'data'))) process.exitCode = 1
  }
  if (what === 'journey') {
    const names = rest[0] === 'all' ? Object.keys(JOURNEYS) : rest
    if (!names.length || names.some((n) => !JOURNEYS[n])) fail(`journey ${Object.keys(JOURNEYS).join(' | ')} | all`)
    const errors = []
    a.page.on('pageerror', (e) => errors.push(String(e)))
    for (const n of names) await JOURNEYS[n](a)
    if (errors.length) { console.log('BAD  the page complained:', errors.join('\n')); process.exitCode = 1 }
  }
  if (what === 'keys') { await a.keys(...rest); await wait(600); console.log(JSON.stringify(await a.state())) }
  if (what === 'type') await a.page.keyboard.type(rest.join(' '))
  if (what === 'click') { await a.click(rest[0], rest[1]); await wait(600); console.log(JSON.stringify(await a.state())) }
  if (what === 'state') console.log(JSON.stringify(await a.state(), null, 2))
  if (what === 'text') console.log(await a.see((q) => [...document.querySelectorAll(q)].filter((e) => e.checkVisibility()).map((e) => e.innerText).join('\n---\n'), rest[0]))
  if (what === 'shot') { await a.shot(rest[0] ?? 'shot'); console.log(join(run.evidence, `${rest[0] ?? 'shot'}.png`)) }
  await a.browser.disconnect()
} else fail(readFileSync(fileURLToPath(import.meta.url), 'utf8').split('\n').slice(0, 6).join('\n'))
process.exit()
