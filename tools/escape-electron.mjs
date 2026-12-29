// node tools/escape-electron.mjs: in the real program, F takes the whole screen and leaves it, and Escape goes one step
// back and never leaves it. The keys are Windows' own: Chromium does not leave for one that the debugger sends. It fills the screen it runs on, so it is only for GitHub's.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import process from 'node:process'
import { openComics } from '../server/library/comics/shelf.mjs'
import { openLibrary } from '../server/library/library.mjs'
import { openProgram } from './app.mjs'
import { flacFile, JPEG } from './made.mjs'
import { zipOf } from './reader/zip.mjs'

if (!process.env.CI) throw new Error('This one fills the screen: it only runs on GitHub')

const NAMES = /** @type {const} */ ({ Escape: 0x1b, Enter: 0x0d, f: 0x46, o: 0x4f, '+': 0x6b })
const keys = spawn('powershell', ['-NoProfile', '-Command', '-'], { stdio: ['pipe', 'inherit', 'inherit'] })
keys.stdin.write(`Add-Type -Namespace Win -Name Keys -MemberDefinition '[DllImport("user32.dll")] public static extern void keybd_event(byte key, byte scan, uint how, UIntPtr extra);'\n`)
/** @param {keyof typeof NAMES} key */
const press = (key) => new Promise((done) => {
  for (const how of [0, 2]) keys.stdin.write(`[Win.Keys]::keybd_event(${NAMES[key]}, 0, ${how}, [UIntPtr]::Zero)\n`)
  setTimeout(done, 300)
})

const dir = await mkdtemp(join(tmpdir(), 'shelfworn-escape-'))
try {
  const [music, books, data] = ['Music', 'Comics', 'data'].map((name) => join(dir, name))
  await mkdir(music)
  await mkdir(books)
  for (const n of [1, 2, 3]) await writeFile(join(music, `${n}.flac`), flacFile({ artist: `Nobody ${n}`, album: `Test ${n}`, title: 'Song' }))
  await writeFile(join(books, 'Paper Boats 01.cbz'), zipOf([['001.jpg', JPEG], ['002.jpg', JPEG], ['003.jpg', JPEG]]))
  const library = await openLibrary({ data })
  await library.setOnline(false)
  await library.setFolders([music])
  while (library.status().phase !== 'ready') await new Promise((done) => setTimeout(done, 50))
  await library.settle()
  const comics = await openComics({ data })
  await comics.setFolders([books])
  await comics.settled()
  await comics.close()

  const app = await openProgram({ program: resolve('node_modules/electron/dist/electron.exe'), flags: [resolve('.')], env: { SHELFWORN_DATA: data, LOCALAPPDATA: data, SHELFWORN_HIDDEN: '' } })
  try {
    const { page } = app
    await page.waitForFunction(() => /** @type {any} */ (window).cds?.ready() && /** @type {any} */ (window).cds.comics?.items.length, { timeout: 90000 })
    await page.waitForFunction(() => !document.querySelector('#signature'), { timeout: 60000 })
    await page.evaluate(() => {
      document.querySelectorAll('dialog[open]').forEach((e) => /** @type {HTMLDialogElement} */ (e).close())
      const { cds } = /** @type {any} */ (window)
      cds.tutorial.skip()
    })
    const look = () => page.evaluate(() => {
      const { cds } = /** @type {any} */ (window)
      return {
        full: innerWidth === screen.width && innerHeight === screen.height,
        dialog: [...document.querySelectorAll('dialog[open]')].map((e) => e.id).join(' '),
        out: Boolean(cds.state.chosen), lid: Boolean(cds.state.chosen?.opening), zoom: cds.zoom.toZ, holds: cds.comics.holds()
      }
    })
    /** @typedef {Awaited<ReturnType<typeof look>>} Seen */
    /** @param {(now: Seen) => boolean} right @param {string} what */
    async function until(right, what) {
      let now = await look()
      for (const end = Date.now() + 15000; !right(now); now = await look()) {
        assert.ok(Date.now() < end, `${what}: ${JSON.stringify(now)}`)
        await new Promise((done) => setTimeout(done, 100))
      }
      return now
    }
    /** Escape, and what is there after it. @param {(now: Seen) => boolean} right @param {string} what */
    async function back(right, what) {
      await press('Escape')
      await until(right, `Escape with ${what}`)
      await new Promise((done) => setTimeout(done, 500)) // the window takes a moment to change its size
      const now = await look()
      assert.ok(now.full, `Escape with ${what} left full screen`)
      assert.ok(right(now), `Escape with ${what} went back more than one step: ${JSON.stringify(now)}`)
      console.log(`ok: Escape with ${what}`)
    }
    const click = (/** @type {string} */ what) => page.evaluate((which) => /** @type {HTMLElement} */ (document.querySelector(which)).click(), what)
    const nothing = (/** @type {Seen} */ now) => !now.dialog && !now.out && !now.holds && now.zoom === 1

    await page.bringToFront()
    await page.waitForFunction(() => document.hasFocus(), { timeout: 15000 })
    assert.equal((await look()).full, false)
    await press('f')
    await until((now) => now.full, 'F does not take the whole screen')
    await back(nothing, 'nothing open')
    await back(nothing, 'nothing open, again')

    await press('o')
    await until((now) => now.dialog === 'menu', 'the menu does not open')
    await back(nothing, 'the menu')
    await page.evaluate(() => document.body.dispatchEvent(new KeyboardEvent('keydown', { key: '?', bubbles: true, cancelable: true })))
    await until((now) => now.dialog !== '', 'the keys are not shown')
    await back(nothing, 'the keys')

    const settings = (/** @type {string} */ at) => page.evaluate((to) => /** @type {any} */ (window).cds.settings.open(to), at)
    await settings('appearance')
    await until((now) => now.dialog === 'settings', 'Settings does not open')
    assert.equal(await page.$eval('#settings [data-set=full]', (e) => e.getAttribute('aria-checked') ?? e.getAttribute('aria-pressed')), 'true', 'the switch does not say it')
    await back(nothing, 'Settings')
    await settings('general')
    for (const [button, panel] of [['folders', 'music'], ['comicFolders', 'comics']]) {
      await click(`#settings [data-set=${button}]`)
      await until((now) => now.dialog.includes(panel), `${panel} does not open`)
      await back((now) => now.dialog === 'settings', `the folders of ${panel}`)
    }
    await back(nothing, 'Settings')

    await press('+')
    await until((now) => now.zoom > 1, 'it does not come closer')
    await back(nothing, 'the shelf closer')

    await press('Enter')
    await until((now) => now.out, 'the case does not come out')
    await press('Enter')
    await until((now) => now.lid, 'the lid does not open')
    await back((now) => now.out && !now.lid, 'the lid open')
    await back(nothing, 'a case out')

    await page.evaluate(() => /** @type {any} */ (window).cds.showCollection('comics'))
    await page.waitForFunction(() => /** @type {any} */ (window).cds.collection === 'comics')
    await new Promise((done) => setTimeout(done, 1500))
    await press('Enter')
    await until((now) => now.holds === 'hand', 'the comic does not come to the hand')
    await new Promise((done) => setTimeout(done, 1500))
    await press('Enter')
    await until((now) => now.holds === 'reading', 'the comic does not open')
    await new Promise((done) => setTimeout(done, 1500))
    await back((now) => now.holds === 'hand', 'a comic open')
    await back(nothing, 'a comic in the hand')

    // Settings' own switch leaves it, and takes it again; then F.
    await settings('appearance')
    await click('#settings [data-set=full]')
    await until((now) => !now.full, 'the switch does not leave it')
    await click('#settings [data-set=full]')
    await until((now) => now.full, 'the switch does not take it')
    await press('Escape')
    await press('f')
    await until((now) => !now.full, 'F does not leave it')
    console.log('ok: F and the switch take it and leave it')
  } finally { await app.close() }
} finally {
  keys.kill()
  await rm(dir, { recursive: true, force: true })
}
