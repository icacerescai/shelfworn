// The first-run folder dialog must accept a controller before the collection page starts.
import assert from 'node:assert/strict'
import { mkdtemp, rm, writeFile, mkdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { openProgram } from './app.mjs'
const dir = await mkdtemp(join(tmpdir(), 'shelfworn-first-pad-'))
try {
  const data = join(dir, 'data'); await mkdir(data); await writeFile(join(data, 'settings.json'), JSON.stringify({ folders: [], online: false }))
  const app = await openProgram({ program: resolve('node_modules/electron/dist/electron.exe'), flags: [resolve('.')], env: { SHELFWORN_DATA: data, LOCALAPPDATA: join(dir, 'local') } })
  try {
    const { page } = app
    await (await page.createCDPSession()).send('Emulation.setFocusEmulationEnabled', { enabled: true })
    await page.waitForSelector('#music[open]', { timeout: 60000 })
    await page.waitForFunction(() => !(/** @type {HTMLButtonElement} */ (document.querySelector('#choose')).disabled), { timeout: 30000 })
    await page.evaluate(() => {
      const w = /** @type {any} */ (window)
      w.fakePad = { id: 'Vendor: 054c', connected: true, buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })), axes: [0, 0, 0, 0] }
      Object.defineProperty(navigator, 'getGamepads', { value: () => w.fakePad ? [w.fakePad] : [] })
      const e = new Event('gamepadconnected'); Object.defineProperty(e, 'gamepad', { value: w.fakePad }); window.dispatchEvent(e)
      document.getElementById('choose')?.focus()
    })
    await page.evaluate(() => { /** @type {any} */ (window).fakePad.buttons[13].pressed = true })
    await new Promise((resolve) => setTimeout(resolve, 150))
    await page.evaluate(() => { /** @type {any} */ (window).fakePad.buttons[13].pressed = false })
    await new Promise((resolve) => setTimeout(resolve, 150))
    assert.notEqual(await page.evaluate(() => document.activeElement?.id), 'choose', 'D-pad reaches the first-run dialog controls')
    console.log('first-run dialog moves focus with the controller')
  } finally { await app.close() }
} finally { await rm(dir, { recursive: true, force: true }) }
