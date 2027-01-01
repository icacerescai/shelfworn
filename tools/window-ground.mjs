// What the window of the program is painted with while there is no page in it, and what the page is told the system has, for who never chose and
// for each theme: the start after it was chosen has to have it from the first moment. The program itself is asked, through its inspector.
//
//   node tools/window-ground.mjs [path to electron.exe]
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { openProgram } from './app.mjs'

const dir = await mkdtemp(join(tmpdir(), 'shelfworn-ground-'))
const data = join(dir, 'data')
await mkdir(data)
await writeFile(join(data, 'settings.json'), JSON.stringify({ folders: [], online: false, lookupConsent: 'answered' }))
const kept = join(data, 'window', 'theme')
/** The colour of its window. @param {number} port @returns {Promise<string>} */
async function ground(port) {
  const [{ webSocketDebuggerUrl }] = await (await fetch(`http://127.0.0.1:${port}/json`)).json()
  const socket = new WebSocket(webSocketDebuggerUrl)
  await new Promise((then) => socket.addEventListener('open', then, { once: true }))
  const answer = new Promise((then) => socket.addEventListener('message', ({ data }) => then(JSON.parse(data)), { once: true }))
  const expression = "process.getBuiltinModule('module').createRequire(process.execPath)('electron').BrowserWindow.getAllWindows()[0].getBackgroundColor()"
  socket.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression, returnByValue: true } }))
  const { result } = /** @type {any} */ (await answer)
  socket.close()
  return String(result.result.value).toLowerCase()
}
/** Opens it, tells what is seen, and chooses for the next time. @param {string | null} next */
async function start(next) {
  const port = 9900 + Math.floor(Math.random() * 90)
  const it = await openProgram({ program: resolve(process.argv[2] ?? 'node_modules/electron/dist/electron.exe'), flags: [`--inspect=${port}`, resolve('.')], env: { SHELFWORN_DATA: data, LOCALAPPDATA: join(dir, 'local') } })
  try {
    // With no music chosen there is no shelf, only the question of where it is: by then the page has told what it had to.
    await it.page.waitForSelector('#music[open]', { timeout: 40000 })
    const says = () => it.page.evaluate(() => ({ system: matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark', page: getComputedStyle(document.body).backgroundColor }))
    const first = await says()
    const atFirst = await ground(port)
    if (next) {
      // As the menu does it: it keeps it, and tells the window.
      await it.page.evaluate((theme) => { localStorage.setItem('theme', theme); /** @type {any} */ (window).shelfworn.ground(theme) }, next)
      await it.page.waitForFunction((theme) => theme === 'system' || matchMedia(`(prefers-color-scheme: ${theme})`).matches, { timeout: 5000 }, next)
    }
    return { ...first, atFirst, ground: await ground(port) }
  } finally {
    await it.close()
  }
}
try {
  const never = await start(null)
  assert.equal(never.ground, '#3b3435', 'who never chose has it dark')
  assert.equal(never.page, 'rgb(59, 52, 53)')
  assert.ok(!existsSync(kept), 'nothing is kept until something is chosen')
  console.log(`ok  nobody chose: dark, in a Windows that is ${never.system}`)
  assert.equal((await start('light')).ground, '#e6d6ab', 'it changes with the page')
  assert.equal(await readFile(kept, 'utf8'), 'light')
  const light = await start('dark')
  assert.deepEqual([light.system, light.page, light.atFirst], ['light', 'rgb(230, 214, 171)', '#e6d6ab'], 'it starts light')
  console.log('ok  light: from the start after it was chosen')
  const dark = await start('system')
  assert.deepEqual([dark.system, dark.page, dark.atFirst], ['dark', 'rgb(59, 52, 53)', '#3b3435'], 'it starts dark')
  console.log('ok  dark: from the start after it was chosen')
  const system = await start(null)
  assert.equal(system.system, never.system, 'the system is asked again')
  assert.equal(system.atFirst, system.system === 'light' ? '#e6d6ab' : '#3b3435')
  console.log(`ok  the system: ${system.system}, as Windows is`)
} finally {
  await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(() => {})
}
process.exit()
