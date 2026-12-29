// The program of Linux as a person gets it, on a screen that is not there: opened in a home of its own with made-up music,
// comics and books, played, read, closed and opened again. The sound goes to an output that is listened to and heard by nobody.
//
//   node tools/linux.mjs /usr/bin/shelfworn
//   node tools/linux.mjs dist/Shelfworn-Linux.AppImage [--unsandboxed]
//
// tools/linux.sh gets the screen, the session and the output ready, and calls it; GitHub runs that. With --unsandboxed it is
// not an error that Chromium's own sandbox is off, as with an AppImage where the system does not let it be made.
import assert from 'node:assert/strict'
import { execFile, spawn } from 'node:child_process'
import { chmod, copyFile, mkdir, mkdtemp, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { promisify } from 'node:util'
import sharp from 'sharp'
import { openProgram } from './app.mjs'
import { photoPdf } from './comics/pdf.mjs'
import { JPEG, soundingFlac, wavFile } from './made.mjs'
import { openReading, places, shutReading, writeReading } from './update-reading.mjs'

assert.equal(process.platform, 'linux', 'this is for Linux')
const program = resolve(process.argv.slice(2).find((a) => !a.startsWith('--')) ?? 'dist/linux-unpacked/shelfworn')
const run = promisify(execFile)
const wait = (/** @type {number} */ ms) => new Promise((then) => setTimeout(then, ms))
const step = (/** @type {string} */ text) => console.log(`ok  ${text}`)
const home = await mkdtemp(join(tmpdir(), 'shelfworn-linux-'))
const [music, papers, shots] = [join(home, 'Música'), join(home, 'Documentos'), resolve('shots')]
await mkdir(shots, { recursive: true })

/** @template T @param {string} what @param {() => Promise<T>} ask @param {(got: T) => boolean} good @param {number} [ms] */
async function until(what, ask, good, ms = 30000) {
  let last
  for (const end = performance.now() + ms; performance.now() < end; await wait(200)) if (good(/** @type {T} */ (last = await ask().catch((error) => /** @type {any} */ (String(error)))))) return /** @type {T} */ (last)
  throw new Error(`never: ${what}, but ${JSON.stringify(last)}`)
}

// A home in Spanish. No file names its artist nor its album: that is for the folders to say.
await mkdir(join(home, '.config'), { recursive: true })
await writeFile(join(home, '.config/user-dirs.dirs'), 'XDG_MUSIC_DIR="$HOME/Música"\nXDG_DOCUMENTS_DIR="$HOME/Documentos"\n')
const tone = await readFile(new URL('../test/tone.flac', import.meta.url))
const DISCS = { 'Ángela Ñandú/Álbum': 'Uno', 'Ángela Ñandú/álbum': 'Otro', 'AC\\DC/Ruido': 'Barra' }
for (const [folder, title] of Object.entries(DISCS)) {
  await mkdir(join(music, folder), { recursive: true })
  for (let n = 1; n <= 6; n++) await writeFile(join(music, folder, `0${n} ${title} ${n}.flac`), soundingFlac(tone, { title: `${title} ${n}`, number: n, picture: JPEG }))
}
// Long enough to be stopped half way.
const LONG = 'Ángela Ñandú/Largo'
await mkdir(join(music, LONG))
for (const n of [1, 2]) await writeFile(join(music, LONG, `0${n} Largo ${n}.wav`), wavFile(120))
await sharp({ create: { width: 600, height: 600, channels: 3, background: '#3a6ea5' } }).jpeg().toFile(join(music, LONG, 'cover.jpg'))
await writeReading(join(papers, 'Comics'))
await copyFile(new URL('../test/fixtures/archives/rar5-solid.cbr', import.meta.url), join(papers, 'Comics/Packed 01.cbr'))
await writeFile(join(papers, 'Drawn.pdf'), await photoPdf({ pages: 4, width: 300, height: 200 }))
// What a link is opened with writes it down.
await mkdir(join(home, 'bin'))
await writeFile(join(home, 'bin/xdg-open'), `#!/bin/sh\necho "$1" >> '${home}/opened'\n`)
await chmod(join(home, 'bin/xdg-open'), 0o755)

for (const name of ['XDG_DATA_HOME', 'XDG_CACHE_HOME', 'XDG_CONFIG_HOME', 'XDG_STATE_HOME']) delete process.env[name]
/** The session goes on, and nothing of whoever runs this: neither their home nor their SHELFWORN_DATA. */
const env = { HOME: home, SHELFWORN_DATA: '', PATH: `${home}/bin:${process.env.PATH}`, SHELFWORN_HIDDEN: '', LANG: 'es_AR.UTF-8' }
const open = () => openProgram({ program, env, flags: ['--enable-unsafe-swiftshader', '--enable-logging=stderr'] })

/** How loud the output is for a second and a half, from 0 to 1. */
async function heard() {
  const ear = spawn('parec', ['-d', '@DEFAULT_MONITOR@', '--format=s16le', '--rate=8000', '--channels=1'], { stdio: ['ignore', 'pipe', 'inherit'] })
  /** @type {Buffer[]} */
  const parts = []
  ear.stdout.on('data', (piece) => parts.push(piece))
  await wait(1500)
  ear.kill()
  const all = Buffer.concat(parts)
  let most = 0
  for (let i = 0; i + 1 < all.length; i += 2) most = Math.max(most, Math.abs(all.readInt16LE(i)))
  return most / 32768
}
const playerctl = async (/** @type {string[]} */ ...args) => (await run('playerctl', args)).stdout.trim()
/** The processes of the pages, as the system sees them. */
async function pages() {
  const all = await Promise.all((await readdir('/proc')).filter((pid) => /^\d+$/.test(pid)).map(async (pid) => {
    const said = (await readFile(`/proc/${pid}/cmdline`, 'utf8').catch(() => '')).replaceAll('\0', ' ')
    return said.includes('--type=renderer') ? { said, filtered: /^Seccomp:\s*2$/m.test(await readFile(`/proc/${pid}/status`, 'utf8').catch(() => '')) } : []
  }))
  return all.flat()
}

/** @type {Awaited<ReturnType<typeof open>> | null} */
let it = null
try {
  assert.equal(await heard(), 0, 'nothing sounds before it is opened')
  it = await open()
  let { page } = it
  const cds = (/** @type {Function} */ what, /** @type {unknown[]} */ ...args) => page.evaluate(/** @type {any} */ (what), ...args)
  await page.waitForSelector('#music[open]', { timeout: 60000 })
  await page.waitForFunction((/** @type {string} */ path) => [...document.querySelectorAll('#folders label')].some((l) => l.textContent?.includes(path) && l.querySelector('input')?.checked), { timeout: 30000 }, music)
  step(`the first time it finds ${music.slice(home.length + 1)} by itself, in a home in Spanish`)
  await page.screenshot({ path: join(shots, 'linux-first.png') })
  const start = await cds(async () => (await fetch('/api/library/browse', { method: 'POST', body: '{"path":""}' })).json())
  assert.deepEqual(start.folders.slice(0, 3).map((/** @type {any} */ f) => f.path), [home, music, papers])
  assert.equal(start.folders.at(-1).path, '/')
  step('a folder is looked for from the home, its music and its documents')

  await page.click('#done')
  await page.waitForFunction(() => /** @type {any} */ (window).cds?.ready(), { timeout: 90000 })
  const discs = await cds(() => /** @type {any} */ (window).cds.albums.map((/** @type {any} */ a) => ({ id: a.id, artist: a.artist, title: a.title, tracks: a.tracks })))
  assert.deepEqual(discs.map((/** @type {any} */ d) => `${d.artist}/${d.title}`).sort(), [...Object.keys(DISCS), LONG].sort())
  assert.ok(discs.every((/** @type {any} */ d) => d.tracks === (d.title === 'Largo' ? 2 : 6)), JSON.stringify(discs))
  for (const { id } of discs) assert.equal(await cds(async (/** @type {string} */ disc) => (await fetch(`/api/audio/${(await (await fetch(`/api/tracks/${disc}`)).json())[0].id}`)).status, id), 200)
  step(`“Álbum” and “álbum” are two discs, and “AC\\DC” is one folder: ${discs.length} discs`)

  const windows = (await run('xwininfo', ['-root', '-tree'])).stdout.split('\n').filter((line) => /shelfworn/i.test(line)).map((line) => line.trim())
  assert.ok(windows.some((line) => /"shelfworn"\)/.test(line)), `the desktop does not know whose window it is: ${windows.join(' | ')}`)
  step(`its window is on the screen, and says whose it is: ${windows[0]}`)
  const those = await pages()
  assert.ok(those.length > 0, 'no page is running')
  const safe = those.every(({ said, filtered }) => filtered && !said.includes('--no-sandbox'))
  if (process.argv.includes('--unsandboxed')) console.log(`    its page is ${safe ? '' : 'not '}in the sandbox`)
  else {
    assert.ok(safe, JSON.stringify(those))
    step('its page is in the sandbox')
  }

  await cds((/** @type {string} */ id) => void /** @type {any} */ (window).cds.player.play(id), discs[0].id)
  await page.waitForFunction(() => /** @type {any} */ (window).cds.now.playing, { timeout: 60000 })
  const loud = await until('a sound', heard, (level) => level > 0.01)
  step(`a disc plays, and is heard: ${loud.toFixed(2)} of 1`)

  await cds((/** @type {string} */ id) => void /** @type {any} */ (window).cds.player.play(id), discs.find((/** @type {any} */ d) => d.title === 'Largo').id)
  const shown = () => playerctl('metadata', '--format', '{{artist}} / {{album}} / {{title}} / {{status}}')
  await until('what plays, in the desktop', shown, (says) => says === 'Ángela Ñandú / Largo / Largo 1 / Playing')
  await until('its cover, in the desktop', () => playerctl('metadata', 'mpris:artUrl'), (says) => /^file:/.test(says))
  await playerctl('pause')
  await until('it stopped', shown, (says) => says === 'Ángela Ñandú / Largo / Largo 1 / Paused')
  assert.deepEqual(await cds(() => { const { now } = /** @type {any} */ (window).cds; return [now.playing, Boolean(now.trackId)] }), [false, true])
  await until('silence', heard, (level) => level < 0.001)
  await playerctl('play')
  await until('it going on', shown, (says) => says === 'Ángela Ñandú / Largo / Largo 1 / Playing')
  await until('a sound again', heard, (level) => level > 0.01)
  await playerctl('next')
  await until('the next one', shown, (says) => says === 'Ángela Ñandú / Largo / Largo 2 / Playing')
  step('the desktop shows what plays, and its keys stop it, start it and go to the next (MPRIS)')
  await page.screenshot({ path: join(shots, 'linux-playing.png') })
  await playerctl('pause')

  const report = await cds(() => /** @type {any} */ (window).cds.report())
  const opened = await until('the link in the browser', () => readFile(join(home, 'opened'), 'utf8'), (text) => text.includes('/issues/new?'))
  const says = new URL(report).searchParams.get('body') ?? ''
  assert.equal(new URL(opened.trim()).pathname, new URL(report).pathname)
  assert.match(says, /\n- Linux: \w.*\n- Graphics: \w/)
  assert.ok(!says.includes(home), 'a report names nobody')
  step(`a link opens in the person's own browser: ${/- (Linux: .*)/.exec(says)?.[1]}`)

  await cds(async (/** @type {string} */ folder) => void await fetch('/api/comics/folders', { method: 'POST', body: JSON.stringify({ folders: [folder] }) }), papers)
  const told = await until('the comics and books', () => cds(async () => (await fetch('/api/comics', { method: 'POST', body: '{}' })).json()), (s) => s.phase === 'ready' && s.volumes > 0)
  assert.equal(told.volumes, 4, JSON.stringify(told))
  await page.reload()
  await page.waitForFunction(() => /** @type {any} */ (window).cds?.shown(), { timeout: 60000 })
  for (const [shelf, name, what] of /** @type {const} */ ([['comics', 'Made Up', 'CBZ'], ['comics', 'Fixture', 'CBR'], ['books', 'Written', 'EPUB'], ['books', 'Drawn', 'PDF']])) {
    await openReading(cds, shelf, name)
    await page.screenshot({ path: join(shots, `linux-${what.toLowerCase()}.png`) })
    await shutReading(cds)
    step(`a ${what} is read`)
  }
  const kept = await places(cds)
  console.log(`    closed in ${await it.close()} ms`)

  it = await open()
  page = it.page
  await page.waitForFunction(() => /** @type {any} */ (window).cds?.shown(), { timeout: 60000 })
  assert.deepEqual(await cds(() => /** @type {any} */ (window).cds.albums.map((/** @type {any} */ a) => a.id)), discs.map((/** @type {any} */ d) => d.id))
  assert.deepEqual(Object.keys(await places(cds)).sort(), Object.keys(kept).sort())
  step('the next time the discs and the reading places are there')
  console.log(`    closed in ${await it.close()} ms`)
  it = null

  assert.ok((await stat(join(home, '.local/share/shelfworn/settings.json'))).isFile())
  assert.deepEqual((await readdir(join(home, '.config'))).filter((name) => /shelfworn|electron/i.test(name)), [])
  const all = (await Promise.all(['.', '.local/share', '.config', '.cache'].map(async (at) => (await readdir(join(home, at)).catch(() => [])).map((name) => join(at, name))))).flat()
  step(`what it keeps is in ~/.local/share/shelfworn. In the home there is: ${all.join(', ')}`)
} catch (error) {
  await it?.page.screenshot({ path: join(shots, 'linux-wrong.png') }).catch(() => {})
  console.error(`What the program wrote:\n${it?.said.text.slice(-6000)}`)
  throw error
} finally {
  it?.child.kill()
  await wait(500)
  await rm(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }).catch(() => console.log(`left behind: ${home}`))
}
process.exit()
