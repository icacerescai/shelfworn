// An unpacked executable that is damaged, or that Windows will not start, must be made again; and when that one is not
// started either, the portable must not end as if it had opened.
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { createReadStream, existsSync } from 'node:fs'
import { appendFile, copyFile, mkdir, mkdtemp, readdir, readFile, rename, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { openProgram, wait } from './app.mjs'

const root = await mkdtemp(join(tmpdir(), 'shelfworn-portable-corrupt-'))
const home = join(root, 'portable')
const local = join(root, 'local')
await mkdir(home)
await mkdir(local)
const launcher = join(home, 'Shelfworn-Portable.exe')
await copyFile('dist/Shelfworn-Portable.exe', launcher)
const env = { LOCALAPPDATA: local, SHELFWORN_DATA: '' }
const flags = ['/S', ...(process.env.CI ? ['--enable-unsafe-swiftshader'] : [])]
const open = () => openProgram({ program: launcher, flags, env, launched: true })
/** @param {string} file */
async function digest(file) {
  const hash = createHash('sha256')
  for await (const part of createReadStream(file)) hash.update(part)
  return hash.digest('hex')
}
/** Windows holds the folder of a program for a moment after it closed. @param {string} folder */
async function free(folder) {
  for (let n = 0; ; n++) {
    try { await rename(folder, `${folder}-held`); break } catch (error) {
      if (n >= 40) throw error
      await wait(250)
    }
  }
  await rename(`${folder}-held`, folder)
}
const who = `${process.env.USERDOMAIN}\\${process.env.USERNAME}`
/** @param {string[]} args */
const icacls = (...args) => assert.equal(spawnSync('icacls', args).status, 0, `icacls ${args.join(' ')}`)
/** @type {Awaited<ReturnType<typeof openProgram>> | null} */
let instance = null
try {
  instance = await open()
  await instance.page.waitForSelector('#music[open]', { timeout: 30000 })
  await instance.close()
  instance = null
  const data = join(home, 'Shelfworn-data')
  const apps = join(data, 'app')
  const [version] = await readdir(apps)
  const executable = join(apps, version, 'Shelfworn.exe')
  const before = await digest(executable)
  const mark = join(apps, version, '.executable-sha256')
  const expectedMark = await readFile(mark, 'utf8')
  // An unchanged file must not be hashed on an ordinary start, even if the digest would disagree.
  await writeFile(mark, '0'.repeat(64))
  instance = await open()
  await instance.page.waitForSelector('#music[open]', { timeout: 30000 })
  await instance.close()
  instance = null
  assert.equal(await readFile(mark, 'utf8'), '0'.repeat(64), 'an ordinary start must not reread the executable')
  await writeFile(mark, expectedMark)
  const own = join(data, 'made-up-settings.txt')
  await writeFile(own, 'kept')
  // Appended data leaves a PE executable launchable, so merely checking CreateProcess is insufficient.
  for (let n = 0; ; n++) {
    try { await appendFile(executable, Buffer.from('damaged')); break } catch (error) {
      if (n >= 40) throw error
      await new Promise((done) => setTimeout(done, 250))
    }
  }
  assert.notEqual(await digest(executable), before)
  const cut = spawn(launcher, flags, { env: { ...process.env, ...env, SHELFWORN_HIDDEN: '1' } })
  const stopped = new Promise((resolve) => cut.on('exit', resolve))
  const stagedExe = join(apps, `${version}.new`, 'Shelfworn.exe')
  for (const end = performance.now() + 30000; !existsSync(stagedExe); await new Promise((done) => setTimeout(done, 5))) {
    assert.ok(performance.now() < end && cut.exitCode === null, 'the repair was not caught while unpacking')
  }
  cut.kill('SIGKILL')
  await stopped
  assert.equal(await readFile(own, 'utf8'), 'kept')
  instance = await open()
  await instance.page.waitForSelector('#music[open]', { timeout: 30000 })
  assert.equal(await digest(executable), before, 'a damaged executable must be unpacked again')
  assert.equal(await readFile(own, 'utf8'), 'kept')
  console.log('ok  a damaged portable executable is replaced and its data stays')
  await instance.close()
  instance = null
  // Whole, and refused by Windows, as a permission or a rule of the PC can do.
  await free(join(apps, version))
  icacls(executable, '/deny', `${who}:(X)`)
  instance = await open().catch((error) => { throw new Error('a whole copy that Windows would not start was not unpacked again', { cause: error }) })
  await instance.page.waitForSelector('#music[open]', { timeout: 30000 })
  assert.equal(await digest(executable), before)
  await instance.close()
  instance = null
  assert.equal(await readFile(own, 'utf8'), 'kept')
  console.log('ok  a whole copy that Windows would not start is unpacked again')
  // Every new file of the program is refused too. With /S no message shows, and how it ends is what says it.
  await free(join(apps, version))
  assert.ok(!existsSync(join(apps, `${version}.bad`)))
  icacls(apps, '/deny', `${who}:(OI)(IO)(X)`)
  try {
    const refused = spawnSync(launcher, flags, { env: { ...process.env, ...env, SHELFWORN_HIDDEN: '1' }, timeout: 120000 })
    assert.equal(refused.status, 4, 'it ended as if it had opened')
    assert.ok(existsSync(join(apps, `${version}.bad`)), 'it was not unpacked once more')
  } finally {
    icacls(apps, '/remove:d', who)
  }
  console.log('ok  when the new copy is not started either, the portable says so')
} finally {
  await instance?.close().catch(() => {})
}
