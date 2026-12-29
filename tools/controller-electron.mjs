// Exercise the real Electron window with its own empty profile, silently and off screen.
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { openProgram } from './app.mjs'
import { openLibrary } from '../server/library/library.mjs'
import { flacFile } from './made.mjs'
import { plugPad, pulsePad, unplugPad } from './pad.mjs'

const dir = await mkdtemp(join(tmpdir(), 'shelfworn-electron-pad-'))
try {
  const music = join(dir, 'music')
  await mkdir(music)
  await writeFile(join(music, 'song.flac'), flacFile({ artist: 'Nobody', album: 'Test', title: 'Song' }))
  // The other make is in tools/controller-flow.mjs, and the names of the buttons of each in tools/menu-controller.mjs.
  for (const vendor of ['045e']) {
    const library = await openLibrary({ data: join(dir, vendor) })
    await library.setOnline(false)
    await library.setFolders([music])
    while (library.status().phase !== 'ready') await new Promise((resolve) => setTimeout(resolve, 50))
    const program = process.env.SHELFWORN_TEST_PROGRAM
    const app = await openProgram({ program: program || resolve('node_modules/electron/dist/electron.exe'), flags: program ? [] : [resolve('.')], env: { SHELFWORN_DATA: join(dir, vendor), LOCALAPPDATA: join(dir, vendor) } })
    try {
      const { page } = app
      page.on('pageerror', (error) => console.error('page error:', error))
      await (await page.createCDPSession()).send('Emulation.setFocusEmulationEnabled', { enabled: true })
      await page.waitForSelector('#menu .settings-row', { timeout: 90000 })
      await page.waitForFunction(() => Boolean(/** @type {any} */ (window).cds?.ready()), { timeout: 90000 })
      await page.waitForFunction(() => !document.querySelector('#signature'), { timeout: 60000 })
      if (program) assert.match(await page.evaluate(() => /** @type {any} */ (window).shelfworn.build), /^[a-f0-9]{12,40}$/)
      await page.evaluate(() => document.querySelectorAll('dialog[open]').forEach((e) => /** @type {HTMLDialogElement} */ (e).close()))
      await plugPad(page, `Vendor: ${vendor}`)
      const press = (/** @type {number} */ index) => pulsePad(page, 'button', index)
      await press(9)
      assert.equal(await page.$eval('#menu', (e) => /** @type {HTMLDialogElement} */ (e).open), true)
      // Down to the row of Settings, in, to the section of the looks, and to the case.
      for (let n = 0; n < 24 && !(await page.evaluate(() => document.activeElement?.classList.contains('settings-row'))); n++) await press(13)
      await press(0)
      await press(5)
      await press(15)
      const key = () => page.evaluate(() => /** @type {HTMLElement} */ (document.activeElement).dataset.key)
      for (let n = 0; n < 6 && !['translucent', 'classic'].includes(String(await key())); n++) await press(13)
      if (await key() === 'classic') await press(14)
      assert.equal(await key(), 'translucent')
      assert.notEqual(await page.evaluate(() => getComputedStyle(/** @type {Element} */ (document.activeElement)).outlineStyle), 'none')
      await press(15)
      assert.equal(await page.evaluate(() => /** @type {HTMLElement} */ (document.activeElement).dataset.key), 'classic')
      await pulsePad(page, 'axis', 0, -0.9)
      assert.equal(await page.evaluate(() => /** @type {HTMLElement} */ (document.activeElement).dataset.key), 'translucent')
      await press(15)
      await press(0)
      assert.equal(await page.evaluate(() => /** @type {HTMLElement} */ (document.activeElement).getAttribute('aria-pressed')), 'true')
      const mutations = await page.evaluate(async () => {
        const targets = [...document.querySelectorAll('#settings .choice button, #settings .set-item')]
        let changed = 0
        const observer = new MutationObserver((records) => { changed += records.filter((r) => r.type === 'childList' || r.attributeName === 'aria-pressed').length })
        targets.forEach((target) => observer.observe(target, { childList: true, subtree: true, attributes: true, attributeFilter: ['aria-pressed'] }))
        await new Promise((resolve) => setTimeout(resolve, 800))
        observer.disconnect()
        return changed
      })
      assert.equal(mutations, 0, 'unchanged selected markers are not recreated on refresh')
      await press(1)
      assert.equal(await page.$eval('#settings', (e) => /** @type {HTMLDialogElement} */ (e).open), false)
      await unplugPad(page)
      await page.waitForFunction(() => !document.body.classList.contains('controller-connected'))
      await plugPad(page, `Vendor: ${vendor}`)
      await press(9)
      assert.equal(await page.$eval('#menu', (e) => /** @type {HTMLDialogElement} */ (e).open), true, 'menu opens after reconnect')
      console.log(`${vendor}: Electron menu, focus, D-pad, stick, select, back and reconnect passed`)
    } finally { await app.close() }
  }
} finally { await rm(dir, { recursive: true, force: true }) }
