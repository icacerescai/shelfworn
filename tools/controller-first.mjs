// The first-run folder dialog must accept a controller before the collection page starts.
import assert from 'node:assert/strict'
import { mkdtemp, realpath, rm, writeFile, mkdir } from 'node:fs/promises'
import { join, resolve, sep } from 'node:path'
import { openProgram } from './app.mjs'
import { flacFile } from './made.mjs'
// Not among the temporary files: the list in the page leaves out the folder of Windows that has them.
await mkdir('stages/qa-ui', { recursive: true })
const dir = await realpath(await mkdtemp(resolve('stages', 'first-pad-')))
const music = join(dir, 'Music')
try {
  await mkdir(music)
  await writeFile(join(music, '01.flac'), flacFile({ artist: 'Example', album: 'Paper Moon', title: 'One', number: 1 }))
  const data = join(dir, 'data'); await mkdir(data); await writeFile(join(data, 'settings.json'), JSON.stringify({ folders: [], online: false, lookupConsent: 'answered' }))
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
    // The folder list is in the page, so a pad needs no window of Windows.
    const press = async (/** @type {number} */ n) => {
      await page.evaluate((i) => { /** @type {any} */ (window).fakePad.buttons[i].pressed = true }, n)
      await new Promise((resolve) => setTimeout(resolve, 150))
      await page.evaluate((i) => { /** @type {any} */ (window).fakePad.buttons[i].pressed = false }, n)
      await new Promise((resolve) => setTimeout(resolve, 150))
    }
    await page.$eval('#first-languages button[lang=es]', (e) => /** @type {HTMLElement} */ (e).focus())
    await press(0)
    assert.equal(await page.evaluate(() => document.documentElement.lang), 'es', 'first-run language changes with the controller')
    assert.equal(await page.$eval('#first-languages button[lang=es]', (e) => e.getAttribute('aria-pressed')), 'true')
    await page.screenshot({ path: 'stages/qa-ui/first-run-es.png' })
    await page.$eval('#first-languages button[lang=en]', (e) => /** @type {HTMLElement} */ (e).focus())
    await press(0)
    assert.equal(await page.evaluate(() => document.documentElement.lang), 'en')
    await page.screenshot({ path: 'stages/qa-ui/first-run-en.png' })
    assert.equal(await page.$eval('#quit', (e) => !(/** @type {HTMLElement} */ (e)).hidden), true, 'the program can be left from here')
    await page.evaluate(() => document.getElementById('browse')?.focus())
    await press(0)
    await page.waitForFunction(() => document.querySelectorAll('#browse-list button').length > 0, { timeout: 10000 })
    assert.equal(await page.$eval('#browser', (e) => !(/** @type {HTMLElement} */ (e)).hidden), true, 'the pad opens the list of folders, with the drives')
    // Down to a made-up folder, a step at a time.
    const [drive, ...steps] = music.split(sep)
    for (const step of [`${drive}${sep}`, ...steps]) {
      await page.waitForFunction((step) => {
        const button = [...document.querySelectorAll('#browse-list button')].find((b) => b.textContent?.toLowerCase() === step.toLowerCase())
        if (button instanceof HTMLElement) button.focus()
        return Boolean(button)
      }, { timeout: 10000 }, step)
      await press(0)
      await page.waitForFunction((step) => document.getElementById('browse-path')?.textContent?.toLowerCase().endsWith(step.toLowerCase()), { timeout: 10000 }, step)
    }
    assert.equal(await page.$eval('#browse-add', (e) => (/** @type {HTMLButtonElement} */ (e)).disabled), false)
    await page.evaluate(() => document.getElementById('browse-add')?.focus())
    await press(0)
    await page.waitForFunction(() => document.activeElement?.id === 'done', { timeout: 20000 })
    assert.deepEqual(await page.$$eval('#folders li small', (all) => all.map((e) => e.textContent)), ['1 disc'], 'a folder is added with the pad alone')
    console.log('first-run dialog moves focus with the controller, lists folders, and can be left')
  } finally { await app.close() }
} finally { await rm(dir, { recursive: true, force: true }) }
