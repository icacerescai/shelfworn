// What the window of the program is painted with while there is no page in it, and what the page is told the system has, for who never chose and
// for each theme: the start after it was chosen has to have it from the first moment. An empty page has no colour of its own, so what is seen in one
// is the window's.
//
//   node tools/window-ground.mjs [path to electron.exe]
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import sharp from 'sharp'
import { openProgram } from './app.mjs'

const dir = await mkdtemp(join(tmpdir(), 'shelfworn-ground-'))
const data = join(dir, 'data')
await mkdir(data)
await writeFile(join(data, 'settings.json'), JSON.stringify({ folders: [], online: false, lookupConsent: 'answered' }))
const kept = join(data, 'window', 'theme')
/** Opens it, tells what is seen, and chooses for the next time. @param {string | null} next */
async function start(next) {
  const it = await openProgram({ program: resolve(process.argv[2] ?? 'node_modules/electron/dist/electron.exe'), flags: [resolve('.')], env: { SHELFWORN_DATA: data, LOCALAPPDATA: join(dir, 'local') } })
  try {
    // With no music chosen there is no shelf, only the question of where it is: by then the page has told what it had to.
    await it.page.waitForSelector('#music[open]', { timeout: 40000 })
    const says = () => it.page.evaluate(() => ({ system: matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark', page: getComputedStyle(document.body).backgroundColor }))
    const first = await says()
    if (next) {
      // As the menu does it: it keeps it, and tells the window.
      await it.page.evaluate((theme) => { localStorage.setItem('theme', theme); /** @type {any} */ (window).shelfworn.ground(theme) }, next)
      await it.page.waitForFunction((theme) => theme === 'system' || matchMedia(`(prefers-color-scheme: ${theme})`).matches, { timeout: 5000 }, next)
    }
    const ground = async () => {
      const { data } = await sharp(await it.page.screenshot()).removeAlpha().extract({ left: 5, top: 5, width: 1, height: 1 }).raw().toBuffer({ resolveWithObject: true })
      return [...data].join(' ')
    }
    const address = it.page.url()
    await it.page.goto('about:blank')
    await new Promise((then) => setTimeout(then, 300))
    const now = await ground()
    await it.page.goto(address)
    return { ...first, ground: now }
  } finally {
    await it.close()
  }
}
try {
  const never = await start(null)
  assert.equal(never.ground, '0 0 0', 'who never chose has it black')
  assert.equal(never.page, 'rgb(0, 0, 0)')
  assert.ok(!existsSync(kept), 'nothing is kept until something is chosen')
  console.log(`ok  nobody chose: black, in a Windows that is ${never.system}`)
  assert.equal((await start('light')).ground, '230 214 171', 'it changes with the page')
  assert.equal(await readFile(kept, 'utf8'), 'light')
  const light = await start('dark')
  assert.deepEqual([light.system, light.page], ['light', 'rgb(230, 214, 171)'], 'it starts light')
  console.log('ok  light: from the start after it was chosen')
  const dark = await start('system')
  assert.deepEqual([dark.system, dark.page], ['dark', 'rgb(0, 0, 0)'], 'it starts dark')
  console.log('ok  dark: from the start after it was chosen')
  const system = await start(null)
  assert.equal(system.system, never.system, 'the system is asked again')
  assert.equal(system.ground, system.system === 'light' ? '230 214 171' : '0 0 0')
  console.log(`ok  the system: ${system.system}, as Windows is`)
} finally {
  await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(() => {})
}
process.exit()
