// The whole of an update, with real files: two versions are made, the newer one is signed with a key of this run only and
// put on a page of this PC, and the older one finds it, asks, downloads it and puts it in its place.
//
//   node tools/update.mjs portable     anywhere: everything is in a folder of its own
//   node tools/update.mjs setup        only where Shelfworn never was, as the PC that GitHub lends
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { generateKeyPairSync } from 'node:crypto'
import { existsSync } from 'node:fs'
import { copyFile, mkdir, mkdtemp, readdir, readFile, rm, rmdir, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { openProgram } from './app.mjs'
import { flacFile, JPEG, wavFile } from './made.mjs'
import { listOf, publicOf, sealed } from './sign-update.mjs'
import { isRead, openReading, places, shutReading, writeReading } from './update-reading.mjs'

const what = process.argv[2]
assert.ok(what === 'portable' || what === 'setup', 'portable or setup?')
const [OLD, NEW] = ['0.5.1', '9.9.9']
const PORT = 47890
const step = (/** @type {string} */ text) => console.log(`ok  ${text}`)
const wait = (/** @type {number} */ ms) => new Promise((resolve) => setTimeout(resolve, ms))
const name = what === 'portable' ? 'Shelfworn-Portable.exe' : 'Shelfworn-Setup.exe'
const installed = join(process.env.LOCALAPPDATA ?? '', 'Programs', 'shelfworn', 'Shelfworn.exe')
if (what === 'setup') assert.ok(!existsSync(installed) && !existsSync(join(process.env.LOCALAPPDATA ?? '', 'Shelfworn')), 'Shelfworn is or was on this PC: this is for a clean one')

const pair = () => generateKeyPairSync('ec', { namedCurve: 'P-256' }).privateKey
const [ours, theirs] = [pair(), pair()]
const out = resolve('stages/update')
const dir = await mkdtemp(join(tmpdir(), 'shelfworn-update-'))
/** Runs PowerShell, and gives what it says. @param {string} text */
const shell = (text) => spawnSync('powershell', ['-NoProfile', '-NonInteractive', '-Command', text], { encoding: 'utf8' }).stdout.trim()

/** The builder, with the version, the address and the key of this check. @param {string} version */
async function build(version) {
  const to = join(out, version)
  await rm(to, { recursive: true, force: true })
  await mkdir(to, { recursive: true })
  const run = (/** @type {string} */ config, /** @type {string[]} */ ...args) => {
    const { status, stdout, stderr } = spawnSync(process.execPath, ['node_modules/electron-builder/cli.js', '--win', '--publish', 'never', '--config', config, ...args], { encoding: 'utf8', env: { ...process.env, ELECTRON_BUILDER_COMPRESSION_LEVEL: '1' } })
    assert.equal(status, 0, `${stdout}\n${stderr}`)
  }
  const source = { list: `http://127.0.0.1:${PORT}/updates/latest.json`, files: `http://127.0.0.1:${PORT}/v{version}/{name}`, keys: [publicOf(ours)] }
  const program = join(to, 'program.json')
  await writeFile(program, JSON.stringify({ extends: 'electron-builder.yml', directories: { output: to, buildResources: 'desktop' }, extraMetadata: { version, shelfwornUpdates: source } }))
  run(program, '--dir')
  const unpacked = join(to, 'win-unpacked')
  if (what === 'setup') return run(program, '--prepackaged', unpacked)
  const portable = join(to, 'portable.json')
  await writeFile(portable, JSON.stringify({ extends: 'desktop/portable.yml', directories: { output: to, buildResources: 'desktop' }, extraMetadata: { version } }))
  run(portable, '--prepackaged', unpacked)
}

/** What the page has for whoever asks. */
const page = { list: '', file: Buffer.alloc(0), /** Half of the file waits for it. @type {Promise<unknown>} */ rest: Promise.resolve() }
/** @type {string[]} */
const asked = []
const server = createServer(({ url = '', headers }, answer) => {
  asked.push(`${url} ${headers['user-agent']} ${headers.cookie ?? ''}`.trim())
  if (url.startsWith('/updates/')) return void answer.end(page.list)
  const { file, rest } = page
  answer.write(file.subarray(0, file.length >> 1))
  void rest.then(() => answer.end(file.subarray(file.length >> 1)))
})
/** @type {Awaited<ReturnType<typeof openProgram>> | null} */
let it = null
try {
  const began = performance.now()
  for (const version of [OLD, NEW]) await build(version)
  console.log(`    two versions made in ${Math.round((performance.now() - began) / 1000)} s`)
  const file = await readFile(join(out, NEW, name))
  const list = await listOf(join(out, NEW), NEW)

  const music = join(dir, 'Music')
  for (let i = 1; i <= 3; i++) {
    await mkdir(join(music, `Disc ${i}`), { recursive: true })
    await writeFile(join(music, `Disc ${i}`, '1.flac'), flacFile({ artist: 'Nobody', album: `Disc ${i}`, title: 'Song', number: 1, year: 1980 + i, picture: JPEG }))
  }
  await mkdir(join(music, 'Heard'))
  await writeFile(join(music, 'Heard', '01 Long.wav'), wavFile(300)) // it goes on for all that is looked at meanwhile
  await writeReading(join(music, 'To read'))
  const home = join(dir, 'Mi música & más')
  await mkdir(home)
  const launcher = join(home, 'My Shelfworn.exe')
  const data = what === 'portable' ? join(home, 'Shelfworn-data') : join(process.env.LOCALAPPDATA ?? '', 'Shelfworn')
  if (what === 'portable') await copyFile(join(out, OLD, name), launcher)
  else assert.equal(spawnSync(join(out, OLD, name), ['/S']).status, 0, 'the older one is not installed')
  const software = process.env.CI ? ['--enable-unsafe-swiftshader'] : []
  const open = () => openProgram(what === 'portable'
    ? { program: launcher, flags: ['/S', ...software], env: { LOCALAPPDATA: join(dir, 'local'), SHELFWORN_DATA: '' }, launched: true }
    : { program: installed, flags: software, env: { SHELFWORN_DATA: '' } })
  const eval_ = (/** @type {string} */ text) => Promise.race([/** @type {NonNullable<typeof it>} */ (it).page.evaluate(text), wait(20000).then(() => { throw new Error(`the page did not answer: ${text}`) })])
  /** @type {import('./update-reading.mjs').Run} */
  const inPage = (what, ...args) => /** @type {NonNullable<typeof it>} */ (it).page.evaluate(/** @type {any} */ (what), ...args)
  const press = (/** @type {string} */ what) => eval_(`document.querySelector(${JSON.stringify(what)}).click()`)
  const [ROW, YES, NO] = ['.update-btn', '.update-card .main', '.update-card button:not(.main)']
  /** What the question says, empty while there is none. */
  const card = () => /** @type {Promise<string>} */ (eval_("(() => { const e = document.querySelector('.update-card'); return e?.open ? e.innerText : '' })()"))
  const row = () => /** @type {Promise<string>} */ (eval_("document.querySelector('.update-btn').textContent"))
  /** @param {() => Promise<string>} from @param {RegExp} text */
  const until = async (from, text, ms = 60000) => {
    for (const end = performance.now() + ms; ; await wait(50)) {
      const now = await from()
      if (text.test(now)) return now
      assert.ok(performance.now() < end, `it never said ${text}: ${JSON.stringify(now)}`)
    }
  }
  /** The shelf, and the drawing of the start gone. */
  const shelf = () => /** @type {NonNullable<typeof it>} */ (it).page.waitForFunction(() => /** @type {any} */ (window).cds?.albums?.length === 4 && !document.getElementById('signature'), { timeout: 60000 })
  const book = join(data, 'window', 'update.json')
  /** Another day comes, and it is opened again. @param {boolean} [sameDay] */
  const again = async (sameDay = false) => {
    await it?.close()
    await wait(700)
    if (!sameDay) await writeFile(book, JSON.stringify({ ...JSON.parse(await readFile(book, 'utf8')), day: 'another' }))
    asked.length = 0
    it = await open()
    await shelf()
  }
  /** Long enough for it to have asked, if it were to. */
  const quiet = async (/** @type {string} */ why) => {
    await wait(8000)
    assert.equal(await card(), '', why)
  }

  it = await open()
  await it.page.waitForSelector('#music[open]', { timeout: 60000 })
  await it.page.waitForFunction(() => !(/** @type {HTMLButtonElement} */ (document.getElementById('choose')).disabled))
  await it.page.type('#path', music)
  await it.page.keyboard.press('Enter')
  await it.page.waitForFunction(() => document.querySelectorAll('#folders label').length > 0)
  await it.page.click('#done')
  await it.page.waitForFunction(() => /** @type {any} */ (window).cds?.albums?.length === 4, { timeout: 60000 })
  const known = () => /** @type {NonNullable<typeof it>} */ (it).page.evaluate(() => /** @type {any} */ (window).cds.albums.map((/** @type {any} */ a) => a.id).sort())
  const ids = await known()
  // What a page keeps: a choice, and where a book was left.
  const put = () => new Promise((done, failed) => {
    localStorage.setItem('volume', '0.21')
    const asked = indexedDB.open('shelfworn-reader', 1)
    asked.onupgradeneeded = () => ['kept', 'smalls'].map((n) => asked.result.createObjectStore(n))
    asked.onsuccess = () => {
      const change = asked.result.transaction('kept', 'readwrite')
      change.objectStore('kept').put({ page: 77 }, 'place:made-up')
      change.oncomplete = () => done(null)
      change.onerror = failed
    }
  })
  const got = () => new Promise((done, failed) => {
    const asked = indexedDB.open('shelfworn-reader', 1)
    asked.onsuccess = () => {
      const read = asked.result.transaction('kept').objectStore('kept').get('place:made-up')
      read.onsuccess = () => done([localStorage.getItem('volume'), read.result?.page])
      read.onerror = failed
    }
    asked.onerror = failed
  })
  await it.page.evaluate(put)
  const settings = await readFile(join(data, 'settings.json'), 'utf8')
  await quiet('without a connection it said something')
  assert.equal(JSON.parse(await readFile(book, 'utf8')).off, undefined)
  step('without a connection it opens as always and says nothing')

  await new Promise((resolve) => server.listen(PORT, '127.0.0.1', () => resolve(undefined)))
  page.list = sealed(list, ours)
  await again(true)
  await quiet('it asked twice the same day')
  assert.equal(asked.length, 0, 'it looked twice the same day')
  step('opened again the same day it does not look')

  await again()
  assert.match(await until(card, /Shelfworn 9\.9\.9 is ready\. Update now\?/), /Update\s+Not now/)
  assert.deepEqual(asked, ['/updates/latest.json Shelfworn'], 'who asks says only its name, and nothing is downloaded yet')
  await wait(1000) // it comes in slowly
  await it.page.screenshot({ path: join(out, 'question.png') })
  // Closed in the same moment, and with the file of what is kept held as an antivirus holds it: the answer is not lost.
  await rm(book)
  await mkdir(book)
  await press(NO)
  assert.equal(await card(), '')
  step('another day it looks once, and asks one question')

  const free = wait(1000).then(() => rmdir(book))
  await it.close()
  await free
  for (const end = performance.now() + 5000; !existsSync(book); await wait(50)) assert.ok(performance.now() < end, 'what was answered as it closed was not kept')
  assert.equal(JSON.parse(await readFile(book, 'utf8')).skipped, NEW)
  await again()
  await quiet('it asked again about a version that was not wanted')
  assert.equal(asked.length, 1)
  assert.match(await row(), /Update to Shelfworn 9\.9\.9/)
  step('"Not now" is a no for that version: it is in Settings, and nobody is asked')

  await press('.update-daily')
  await until(() => /** @type {Promise<string>} */ (eval_("document.querySelector('.update-daily').getAttribute('aria-checked')")), /false/)
  await again()
  await quiet('turned off, it asked')
  assert.equal(asked.length, 0, 'turned off, it looked')
  await press('.update-daily')
  step('turned off in Settings, it asks nobody anything')

  page.list = sealed(list, theirs)
  await press(ROW)
  await until(row, /not signed by whoever makes Shelfworn/)
  assert.equal(asked.length, 1)
  // Both are ours, and come after one of 9.9.9 was seen: one before what is here, and one after it.
  for (const version of ['0.5.0', '5.0.0']) {
    page.list = sealed({ ...list, version }, ours)
    asked.length = 0
    await press(ROW)
    await until(async () => String(asked.length), /1/)
    await until(row, /is an old one/)
  }
  step('a list that another key signed, or of an older version, is not taken')

  page.list = sealed(list, ours)
  page.file = Buffer.from(file)
  page.file[Math.floor(file.length / 2)] ^= 1
  await press(ROW)
  await until(card, /Update now/)
  await press(YES)
  await until(card, /not the one that was published/)
  await press(NO)
  page.file = file.subarray(0, file.length >> 1)
  await press(ROW)
  await until(card, /Update now/)
  await press(YES)
  await until(card, /not the one that was published/)
  await press(NO)
  assert.ok(!existsSync(join(data, 'window', 'update')), 'something of it is still there')
  step('a file with one bit changed, or half of one, is deleted')

  // A slow one: meanwhile somebody puts a disc on.
  page.file = file
  let arrive = () => {}
  page.rest = new Promise((resolve) => { arrive = () => resolve(undefined) })
  await openReading(inPage, 'comics')
  await eval_("void window.shelfworn.updates.ask('look')")
  await until(row, /Update to Shelfworn/)
  await quiet('it asked over an open comic')
  await shutReading(inPage)
  await until(card, /Update now/)
  step('with a comic open it does not ask, and once it is shut it does')
  await press(YES)
  await until(card, /: [1-5]\d%/)
  await press(NO)
  await it.page.evaluate(() => {
    const { cds } = /** @type {any} */ (window)
    return cds.player.play(cds.albums.find((/** @type {any} */ a) => a.title === 'Heard').id)
  })
  await it.page.waitForFunction(() => /** @type {any} */ (window).cds.now.playing, { timeout: 60000 })
  arrive()
  await until(row, /is downloaded/)
  const waiting = join(data, 'window', 'update', name)
  assert.ok((await readFile(waiting)).equals(file))
  console.log(`    marks of having come from the internet on the file: ${shell(`(Get-Item -LiteralPath '${waiting}' -Stream Zone.Identifier -ErrorAction SilentlyContinue | Measure-Object).Count`)}`)
  await quiet('it asked with music playing')
  assert.ok(await eval_('window.cds.now.playing'), 'the music did not go on')
  step('with music playing it goes on downloading, and does not close')

  // The music lasts until each is open: what stops the update then is only that.
  for (const shelf of /** @type {const} */ (['comics', 'books'])) {
    if (shelf === 'books') {
      await press('#menu .main-play')
      await until(() => inPage(() => String(/** @type {any} */ (window).cds.now.playing)), /true/)
      await shutReading(inPage)
    }
    await openReading(inPage, shelf)
    await press('#menu .main-play')
    await until(() => inPage(() => String(/** @type {any} */ (window).cds.now.playing)), /false/)
    await quiet(`it asked with ${shelf} open`)
    assert.ok(await isRead(inPage), `${shelf}: it is no longer open`)
    assert.match(await row(), /is downloaded/)
  }
  const left = await places(inPage)
  step('with a comic or a book open, and no music, it does not close')

  const gone = new Promise((resolve) => it?.browser.once('disconnected', resolve))
  await shutReading(inPage).catch(() => {}) // it may go before it answers
  await Promise.race([gone, wait(60000).then(() => { throw new Error('it did not close once the book was shut') })])
  it = null
  const running = () => shell(`Get-CimInstance Win32_Process -Filter "Name='Shelfworn.exe'" | Where-Object { $_.Path -like '${what === 'portable' ? join(data, 'app', `${NEW}-*`) : installed}' -and $_.CommandLine -notlike '*--type=*' } | ForEach-Object ProcessId`)
  const from = performance.now()
  let id = ''
  while (!(id = running())) assert.ok(performance.now() - from < 120000, 'the new one does not open by itself')
  console.log(`    closed, updated and open again in ${Math.round((performance.now() - from) / 1000)} s`)
  if (what === 'portable') {
    assert.ok((await readFile(launcher)).equals(file))
    assert.deepEqual((await readdir(home)).sort(), ['My Shelfworn.exe', 'Shelfworn-data'])
    for (const end = performance.now() + 30000; (await readdir(join(data, 'app'))).length > 1; await wait(100)) assert.ok(performance.now() < end, 'the old program is still there')
  }
  await wait(3000)
  spawnSync('taskkill', ['/PID', id.split(/\s/)[0], '/T'])
  for (const end = performance.now() + 15000; running(); await wait(200)) if (performance.now() > end) spawnSync('taskkill', ['/PID', id.split(/\s/)[0], '/T', '/F'])
  step('once the book is shut it closes, and the new one opens by itself')

  it = await open()
  await shelf()
  assert.equal(await eval_('window.shelfworn.version'), NEW)
  assert.deepEqual(await known(), ids)
  assert.deepEqual(await it.page.evaluate(got), ['0.21', 77])
  assert.deepEqual(await places(inPage), left, 'where the comic and the book were left')
  assert.deepEqual(JSON.parse(await readFile(join(data, 'settings.json'), 'utf8')), JSON.parse(settings))
  assert.ok(!existsSync(join(data, 'window', 'update')), 'what was downloaded is still there')
  await press(ROW)
  await until(row, /latest version/)
  step(`it is ${NEW}, with the same folders, discs, choices and places, and it is the latest`)
  await it.close()
  it = null
} catch (error) {
  // Said now: with the program open, clearing its folder takes minutes.
  console.error(error)
  process.exitCode = 1
} finally {
  await it?.browser.close().catch(() => {})
  server.closeAllConnections()
  server.close()
  await wait(1000)
  await rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }).catch((error) => console.error(error.message))
}
process.exit()
