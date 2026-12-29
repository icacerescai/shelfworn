// A portable update that cannot unpack leaves the previous program usable. All files and data are made up.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { copyFile, mkdir, mkdtemp, readdir, rename, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { openProgram } from './app.mjs'

const root = await mkdtemp(join(tmpdir(), 'shelfworn-portable-transaction-'))
const home = join(root, 'portable')
const local = join(root, 'local')
await mkdir(home)
await mkdir(local)
const launcher = join(home, 'Shelfworn-Portable.exe')
await copyFile('dist/Shelfworn-Portable.exe', launcher)
const env = { LOCALAPPDATA: local, SHELFWORN_DATA: '' }
const flags = ['/S', ...(process.env.CI ? ['--enable-unsafe-swiftshader'] : [])]
const open = () => openProgram({ program: launcher, flags, env, launched: true })
const apps = join(home, 'Shelfworn-data', 'app')
/** @type {Awaited<ReturnType<typeof openProgram>> | null} */
let instance = null
let denied = ''
try {
  instance = await open()
  await instance.page.waitForSelector('#music[open]', { timeout: 30000 })
  await instance.close()
  instance = null
  const [current] = await readdir(apps)
  const previous = join(apps, '0.5.2-previous')
  for (let n = 0; ; n++) {
    try { await rename(join(apps, current), previous); break } catch (error) {
      if (n >= 40) throw error
      await new Promise((done) => setTimeout(done, 250))
    }
  }
  const previousExe = join(previous, 'Shelfworn.exe')
  denied = join(apps, `${current}.new`)
  await mkdir(denied)
  await writeFile(join(denied, 'partial'), 'unfinished')
  const who = `${process.env.USERDOMAIN}\\${process.env.USERNAME}`
  assert.equal(spawnSync('icacls', [denied, '/deny', `${who}:(OI)(CI)(W,D,DC)`]).status, 0)
  try {
    instance = await open()
  } catch (error) {
    assert.ok(existsSync(previousExe), 'the previous program was removed before the replacement was whole')
    throw error
  }
  await instance.page.waitForSelector('#music[open]', { timeout: 30000 })
  assert.ok(existsSync(previousExe), 'the previous program must remain available')
  assert.ok(!existsSync(join(apps, current, 'Shelfworn.exe')), 'the incomplete replacement must not be installed')
  console.log('ok  a refused unpack opens the previous portable')
} finally {
  if (denied) spawnSync('icacls', [denied, '/remove:d', `${process.env.USERDOMAIN}\\${process.env.USERNAME}`])
  await instance?.close().catch(() => {})
  await rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }).catch(() => {})
}
