// A portable update that cannot unpack leaves the previous program usable. All files and data are made up.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { copyFile, mkdir, mkdtemp, readdir, rename, writeFile } from 'node:fs/promises'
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
/** The first page of what was opened. When it does not come: which time it was, what was on the screen and what was written. @param {string} when */
async function firstPage(when) {
  const { page, said } = /** @type {NonNullable<typeof instance>} */ (instance)
  await page.waitForSelector('#music[open]', { timeout: 60000 }).catch(async (error) => {
    const seen = await page.evaluate(() => ({ loaded: document.readyState, body: document.body.className, signature: Boolean(document.querySelector('#signature')), dialogs: [...document.querySelectorAll('dialog[open]')].map((e) => e.id) })).catch(String)
    console.error(`no first page ${when}, at ${page.url()}:`, seen, `\n${said.text}`)
    throw error
  })
}
try {
  instance = await open()
  await firstPage('the first time')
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
  await firstPage('after the refused unpack')
  assert.ok(existsSync(previousExe), 'the previous program must remain available')
  assert.ok(!existsSync(join(apps, current, 'Shelfworn.exe')), 'the incomplete replacement must not be installed')
  console.log('ok  a refused unpack opens the previous portable')
} finally {
  if (denied) spawnSync('icacls', [denied, '/remove:d', `${process.env.USERDOMAIN}\\${process.env.USERNAME}`])
  await instance?.close().catch(() => {})
}
