// The portable, as a person has it: the one file in a folder, opened with nothing installed, twice, beside an installed
// one, where nothing can be written, on a drive that gets another letter, in a folder that is renamed, moved and copied, and closed by force while it unpacks.
// Once it shows on the screen the little window of the launcher.
//
//   node tools/portable.mjs [dist/Shelfworn-Portable.exe] [--beside dist/win-unpacked/Shelfworn.exe]
//
// Everything is made up and in a folder of its own. What would be the person's %LOCALAPPDATA% is another folder too.
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { copyFile, cp, mkdir, mkdtemp, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import { openProgram } from './app.mjs'
import { flacFile, JPEG, wavFile } from './made.mjs'

const { values, positionals } = parseArgs({ allowPositionals: true, options: { beside: { type: 'string', default: 'dist/win-unpacked/Shelfworn.exe' } } })
const built = positionals[0] ?? 'dist/Shelfworn-Portable.exe'
const step = (/** @type {string} */ text) => console.log(`ok  ${text}`)
const wait = (/** @type {number} */ ms) => new Promise((resolve) => setTimeout(resolve, ms))
const dir = await mkdtemp(join(tmpdir(), 'shelfworn-portable-'))
const [stick, local] = [join(dir, 'stick'), join(dir, 'local')]
await mkdir(join(stick, 'Music'), { recursive: true })
await mkdir(local)
await copyFile(built, join(stick, 'Shelfworn-Portable.exe'))
for (let i = 1; i <= 3; i++) {
  await mkdir(join(stick, 'Music', `Disc ${i}`))
  await writeFile(join(stick, 'Music', `Disc ${i}`, '1.flac'), flacFile({ artist: 'Nobody', album: `Disc ${i}`, title: 'Song', number: 1, year: 1980 + i, picture: JPEG }))
}
await mkdir(join(stick, 'Music', 'Heard'))
await writeFile(join(stick, 'Music', 'Heard', '01 Long.wav'), wavFile(60))
const software = process.env.CI ? ['--enable-unsafe-swiftshader'] : []
/** @param {string} root the folder or the drive it is in */
const open = (root) => openProgram({ program: join(root, 'Shelfworn-Portable.exe'), flags: ['/S', ...software], env: { LOCALAPPDATA: local, SHELFWORN_DATA: '' }, launched: true })
/** @param {import('puppeteer-core').Page} page */
const albums = (page) => page.evaluate(() => /** @type {any} */ (window).cds?.albums?.map((/** @type {any} */ a) => a.id).sort())
const port = (/** @type {import('puppeteer-core').Page} */ page) => Number(new URL(page.url()).port)
/** What is in the person's own folder, but for the one Windows makes there for any program. */
const ours = async () => (await readdir(local)).filter((name) => name !== 'Microsoft')
/** Two letters that nothing has. */
const letters = [...'QRTUVWXY'].map((l) => `${l}:`).filter((l) => !existsSync(`${l}\\`)).slice(0, 2)
const subst = (/** @type {string[]} */ ...args) => assert.equal(spawnSync('subst', args).status, 0, `subst ${args.join(' ')}`)
/** @type {Awaited<ReturnType<typeof openProgram>>[]} */
const opened = []
/** @type {string[]} */
const lent = []
try {
  // The first time, on a drive of its own: the whole of it is what is on the drive.
  subst(letters[0], stick)
  lent.push(letters[0])
  let it = await open(`${letters[0]}\\`)
  opened.push(it)
  console.log(`    the first time, unpacking, its page is there after ${Math.round(performance.now() - it.began)} ms`)
  assert.ok(port(it.page) >= 47820 && port(it.page) < 47830, `its own address: ${it.page.url()}`)
  await it.page.waitForSelector('#music[open]', { timeout: 30000 })
  await it.page.waitForFunction(() => !(/** @type {HTMLButtonElement} */ (document.getElementById('choose')).disabled))
  await it.page.type('#path', `${letters[0]}\\Music`)
  await it.page.keyboard.press('Enter')
  await it.page.waitForFunction(() => document.querySelectorAll('#folders label').length > 0)
  await it.page.click('#done')
  await it.page.waitForFunction(() => /** @type {any} */ (window).cds?.albums?.length === 4, { timeout: 60000 })
  const ids = await albums(it.page)
  await it.page.evaluate(() => localStorage.setItem('volume', '0.33'))
  step('it opens from one file, with nothing installed, and finds the discs beside it')

  const [version] = await readdir(join(stick, 'Shelfworn-data', 'app'))
  assert.deepEqual((await readdir(stick)).sort(), ['Music', 'Shelfworn-Portable.exe', 'Shelfworn-data'])
  assert.deepEqual(await ours(), [], 'nothing of it is in the person\'s own folders')
  step(`all it keeps is beside it: ${(await readdir(join(stick, 'Shelfworn-data'))).join(', ')}`)

  // Opened again while it is open: the one there is stays, and no other comes.
  const again = spawn(join(`${letters[0]}\\`, 'Shelfworn-Portable.exe'), ['/S'], { env: { ...process.env, SHELFWORN_HIDDEN: '1', LOCALAPPDATA: local, SHELFWORN_DATA: '' } })
  assert.equal(await new Promise((resolve) => again.on('exit', resolve)), 0)
  await wait(2500)
  assert.equal(await it.page.evaluate(() => 1 + 1), 2)
  assert.deepEqual(await readdir(join(stick, 'Shelfworn-data', 'app')), [version])
  // Its file is nobody's while it runs: a newer one can take its place.
  await rename(join(stick, 'Shelfworn-Portable.exe'), join(stick, 'Other.exe'))
  await rename(join(stick, 'Other.exe'), join(stick, 'Shelfworn-Portable.exe'))
  step('opened twice it is one, and its file is free while it runs')

  // An installed one at the same time.
  const other = await openProgram({ program: values.beside, flags: software, env: { LOCALAPPDATA: local, SHELFWORN_DATA: '' } })
  opened.push(other)
  assert.ok(port(other.page) >= 47810 && port(other.page) < 47820, `the installed one keeps its address: ${other.page.url()}`)
  await other.page.waitForSelector('#music[open]', { timeout: 30000 })
  assert.equal(await other.page.evaluate(() => localStorage.getItem('volume')), null, 'neither knows what the other keeps')
  await other.close()
  assert.deepEqual(await ours(), ['Shelfworn'])
  await rm(join(local, 'Shelfworn'), { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
  step('an installed one opens beside it, each with its own address, settings and discs')
  await it.close()
  await wait(500)
  // The same drive in another PC, which gives it another letter.
  subst(letters[0], '/D')
  lent.pop()
  subst(letters[1], stick)
  lent.push(letters[1])
  it = await open(`${letters[1]}\\`)
  opened.push(it)
  await it.page.waitForFunction(() => /** @type {any} */ (window).cds?.albums?.length === 4, { timeout: 60000 })
  console.log(`    from then on, its page is there after ${Math.round(performance.now() - it.began)} ms`)
  assert.deepEqual(await albums(it.page), ids, 'the discs are the same ones')
  assert.equal(await it.page.evaluate(() => localStorage.getItem('volume')), '0.33')
  assert.deepEqual(JSON.parse(await readFile(join(stick, 'Shelfworn-data', 'settings.json'), 'utf8')).folders, [`${letters[1]}\\Music`])
  step('with another letter for its drive the same discs are there, with what was kept of them')
  await it.close()
  await wait(500)

  // Its folder gets another name, goes deeper, and is copied to another drive with the first one still there.
  /** @param {string} home @param {string} how @param {string} [at] the drive it is opened from */
  const follows = async (home, how, at = home) => {
    it = await open(at)
    opened.push(it)
    await it.page.waitForFunction(() => /** @type {any} */ (window).cds?.albums?.length === 4, { timeout: 60000 })
    assert.deepEqual(JSON.parse(await readFile(join(home, 'Shelfworn-data', 'settings.json'), 'utf8')).folders, [join(at, 'Music')], how)
    assert.deepEqual(await albums(it.page), ids, `${how}: the discs are others, and what was kept of them is lost`)
    assert.equal(await it.page.evaluate(() => localStorage.getItem('volume')), '0.33')
    await it.page.evaluate(() => { const { cds } = /** @type {any} */ (window); void cds.player.play(cds.albums.find((/** @type {any} */ a) => a.title === 'Heard').id) })
    await it.page.waitForFunction(() => /** @type {any} */ (window).cds.now.playing, { timeout: 60000 }).catch((error) => { throw new Error(`${how}: its music does not play`, { cause: error }) })
    await it.close()
    await wait(500)
  }
  /** Windows holds the folder of a program for a moment after it closed. @param {string} from @param {string} to */
  const carry = async (from, to) => {
    for (let tries = 0; ; tries++) {
      try { return await rename(from, to) } catch (error) { if (tries > 40) throw error }
      await wait(250)
    }
  }
  subst(letters[1], '/D')
  lent.pop()
  const [renamed, deeper, copy] = [join(dir, 'Mi música, ñandú & más'), join(dir, 'One', 'Two', 'Shelfworn'), join(dir, 'other drive')]
  await carry(stick, renamed)
  await follows(renamed, 'renamed')
  await mkdir(join(dir, 'One', 'Two'), { recursive: true })
  await carry(renamed, deeper)
  await follows(deeper, 'moved deeper')
  await cp(deeper, copy, { recursive: true })
  subst(letters[0], copy)
  lent.push(letters[0])
  await follows(copy, 'copied to another drive', `${letters[0]}\\`)
  await follows(deeper, 'the one it was copied from')
  step('renamed, moved deeper and copied to another drive, its own music goes with it, and the discs are the same ones')

  // A folder called as people call them. Closed by force in the middle of the first time, and then opened twice at once.
  const named = join(dir, 'Música & cómics de Íñigo (100%)')
  await mkdir(named)
  const file = join(named, 'Shelfworn Portable & más.exe')
  await copyFile(built, file)
  const apps = join(named, 'Shelfworn-data', 'app')
  const env = { ...process.env, SHELFWORN_HIDDEN: '1', LOCALAPPDATA: local, SHELFWORN_DATA: '' }
  const cut = spawn(file, ['/S'], { env })
  const over = new Promise((resolve) => cut.on('exit', resolve))
  const half = async () => (await readdir(apps).catch(() => /** @type {string[]} */ ([]))).find((name) => name.endsWith('.new'))
  for (const end = performance.now() + 30000; !existsSync(join(apps, (await half()) ?? '-', 'Shelfworn.exe')); await wait(5)) assert.ok(performance.now() < end && cut.exitCode === null, 'it was never caught unpacking')
  cut.kill('SIGKILL')
  await over
  assert.deepEqual((await readdir(apps)).filter((name) => !name.endsWith('.new')), [], 'it was over before it was closed: nothing was tried')
  const second = wait(300).then(() => spawn(file, ['/S'], { env })).then((twin) => new Promise((resolve) => twin.on('exit', resolve)))
  it = await openProgram({ program: file, flags: ['/S', ...software], env: { LOCALAPPDATA: local, SHELFWORN_DATA: '' }, launched: true })
  opened.push(it)
  assert.equal(await second, 0)
  await it.page.waitForSelector('#music[open]', { timeout: 30000 })
  await wait(2000)
  assert.deepEqual(await readdir(apps), [version], 'one program, whole, and nothing half done')
  assert.ok(!existsSync(join(tmpdir(), 'Shelfworn-Portable.7z')), 'what it unpacks from is still there')
  assert.deepEqual((await readdir(named)).sort(), ['Shelfworn Portable & más.exe', 'Shelfworn-data'])
  assert.deepEqual(await ours(), [])
  step('closed by force while it unpacks, and then opened twice at once, it comes out whole, in a folder with spaces, accents and an &')
  await it.close()
  await wait(500)

  // With no /S, as a person opens it. The screen is looked at from outside, a few times a second.
  const seen = join(dir, 'seen')
  await mkdir(seen)
  await copyFile(built, join(seen, 'Shelfworn-Portable.exe'))
  const look = `while ($true) { $on = Get-Process -Name Shelfworn* -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowHandle -ne 0 -and $_.Path -like '${seen}*' } | ForEach-Object { if ($_.Path -like '*\\Shelfworn-data\\*') { 'program' } else { 'launcher' } }; "[$(@($on | Sort-Object -Unique) -join '+')]"; Start-Sleep -Milliseconds 50 }`
  const eye = spawn('powershell', ['-NoProfile', '-NonInteractive', '-Command', look])
  let screen = ''
  eye.stdout.on('data', (d) => (screen += d))
  try {
    while (!screen) await wait(50)
    it = await openProgram({ program: join(seen, 'Shelfworn-Portable.exe'), flags: software, env: { LOCALAPPDATA: local, SHELFWORN_DATA: '' }, launched: true })
    opened.push(it)
    for (const end = performance.now() + 60000; !/\[program\]/.test(screen); await wait(50)) assert.ok(performance.now() < end, `the launcher does not go: ${screen.slice(-60)}`)
  } finally {
    eye.kill()
  }
  const changes = [...screen.matchAll(/\[(.*?)\]/g)].map(([, on]) => on).filter((on, i, all) => on !== all[i - 1])
  console.log(`    on the screen, one after another: ${changes.map((on) => on || 'nothing').join(', ')}`)
  assert.ok(changes.includes('launcher'), 'it unpacks with nothing on the screen')
  assert.notEqual(changes[changes.indexOf('program') - 1], '', 'the screen is empty between the launcher and the program')
  step('from the moment it unpacks until its window there is always something on the screen')
  await it.close()
  await wait(500)

  // As its launcher opens it on a USB stick: each small write can take a second there, and what the person asks for waits behind them.
  const kept = join(seen, 'Shelfworn-data', 'window')
  const weigh = async () => {
    const files = (await readdir(kept, { recursive: true, withFileTypes: true })).filter((f) => f.isFile())
    const sizes = await Promise.all(files.map(async (f) => (await stat(join(f.parentPath, f.name))).size))
    return { files: files.length, KB: Math.round(sizes.reduce((a, b) => a + b, 0) / 1024) }
  }
  const usual = await weigh()
  await rm(kept, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 })
  it = await openProgram({ program: join(seen, 'Shelfworn-data', 'app', version, 'Shelfworn.exe'), flags: software, env: { LOCALAPPDATA: local, SHELFWORN_DATA: '', SHELFWORN_SLOW: '1' } })
  opened.push(it)
  await it.page.waitForSelector('#music[open]', { timeout: 30000 })
  await wait(2000)
  await it.close()
  await wait(500)
  const light = await weigh()
  console.log(`    its window keeps ${usual.files} files, ${usual.KB} KB; on a USB stick, ${light.files} files, ${light.KB} KB`)
  assert.ok(light.KB < 1024 && light.files < 100, 'Chromium keeps on the stick what it can make again')
  step('on a USB stick Chromium keeps no caches beside it')

  // Where nothing can be written it says so and does nothing.
  const closed = join(dir, 'closed')
  await mkdir(closed)
  await copyFile(built, join(closed, 'Shelfworn-Portable.exe'))
  const who = `${process.env.USERDOMAIN}\\${process.env.USERNAME}`
  // No files nor folders, and folders but no files.
  for (const not of ['WD,AD', 'WD']) {
    assert.equal(spawnSync('icacls', [closed, '/deny', `${who}:(OI)(CI)(${not})`]).status, 0)
    try {
      assert.equal(spawnSync(join(closed, 'Shelfworn-Portable.exe'), ['/S'], { env: { ...process.env, SHELFWORN_HIDDEN: '1', LOCALAPPDATA: local, SHELFWORN_DATA: '' }, timeout: 60000 }).status, 3)
      assert.deepEqual(await readdir(closed), ['Shelfworn-Portable.exe'])
      assert.deepEqual(await ours(), [])
    } finally {
      spawnSync('icacls', [closed, '/remove:d', who])
    }
  }
  step('in a folder where it cannot write it says so, and leaves nothing there nor anywhere else')
} finally {
  for (const one of opened) await one.browser.close().catch(() => {})
  for (const letter of lent) spawnSync('subst', [letter, '/D'])
  await wait(1000)
  await rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }).catch((error) => console.error(error.message))
}
process.exit(0)
