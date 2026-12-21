// Exercise the real Electron window with its own empty profile, silently and off screen.
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { openProgram } from './app.mjs'
import { openLibrary } from '../server/library/library.mjs'
import { flacFile } from './made.mjs'

const dir = await mkdtemp(join(tmpdir(), 'shelfworn-electron-pad-'))
try {
  const music = join(dir, 'music')
  await mkdir(music)
  await writeFile(join(music, 'song.flac'), flacFile({ artist: 'Nobody', album: 'Test', title: 'Song' }))
  for (const vendor of ['054c', '045e']) {
    const library = await openLibrary({ data: join(dir, vendor) })
    await library.setOnline(false)
    await library.setFolders([music])
    while (library.status().phase !== 'ready') await new Promise((resolve) => setTimeout(resolve, 50))
    const app = await openProgram({ program: resolve('node_modules/electron/dist/electron.exe'), flags: [resolve('.')], env: { SHELFWORN_DATA: join(dir, vendor), LOCALAPPDATA: join(dir, vendor) } })
    try {
      const { page } = app
      page.on('pageerror', (error) => console.error('page error:', error))
      await (await page.createCDPSession()).send('Emulation.setFocusEmulationEnabled', { enabled: true })
      await page.waitForSelector('#menu .sections', { timeout: 90000 })
      await page.waitForFunction(() => Boolean(/** @type {any} */ (window).cds?.ready()), { timeout: 90000 })
      await page.waitForFunction(() => !document.querySelector('#signature'), { timeout: 60000 })
      await page.evaluate((id) => {
        document.querySelectorAll('dialog[open]').forEach((e) => /** @type {HTMLDialogElement} */ (e).close())
        const w = /** @type {any} */ (window)
        w.fakePad = { id, connected: true, index: 0, mapping: 'standard', buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })), axes: [0, 0, 0, 0] }
        Object.defineProperty(navigator, 'getGamepads', { value: () => w.fakePad ? [w.fakePad] : [] })
        const e = new Event('gamepadconnected'); Object.defineProperty(e, 'gamepad', { value: w.fakePad }); window.dispatchEvent(e)
      }, `Vendor: ${vendor}`)
      const press = async (/** @type {number} */ index) => {
        await page.evaluate((i) => { /** @type {any} */ (window).fakePad.buttons[i].pressed = true }, index)
        await new Promise((resolve) => setTimeout(resolve, 150))
        await page.evaluate((i) => { /** @type {any} */ (window).fakePad.buttons[i].pressed = false }, index)
        await new Promise((resolve) => setTimeout(resolve, 150))
      }
      await press(9)
      assert.equal(await page.$eval('#menu', (e) => /** @type {HTMLDialogElement} */ (e).open), true)
      await press(5)
      await press(13)
      assert.equal(await page.evaluate(() => /** @type {HTMLElement} */ (document.activeElement).dataset.key), 'translucent')
      assert.notEqual(await page.evaluate(() => getComputedStyle(/** @type {Element} */ (document.activeElement)).outlineStyle), 'none')
      await press(15)
      assert.equal(await page.evaluate(() => /** @type {HTMLElement} */ (document.activeElement).dataset.key), 'classic')
      await press(0)
      assert.equal(await page.evaluate(() => /** @type {HTMLElement} */ (document.activeElement).getAttribute('aria-pressed')), 'true')
      await press(1)
      assert.equal(await page.$eval('#menu', (e) => /** @type {HTMLDialogElement} */ (e).open), false)
      await page.evaluate(() => { /** @type {any} */ (window).fakePad = null; window.dispatchEvent(new Event('gamepaddisconnected')) })
      await page.waitForFunction(() => !document.body.classList.contains('controller-connected'))
      console.log(`${vendor}: Electron menu, focus, D-pad, select, back and disconnect passed`)
    } finally { await app.close() }
  }
} finally { await rm(dir, { recursive: true, force: true }) }
