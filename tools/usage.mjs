// The numbers of how Shelfworn is used, in a real page: the box of the first screen, the one of the menu for whoever had it
// before, the switch of Settings, and what is sent. Where there is nowhere to send them, as in the one for people today, none
// of it is seen. What leaves ends here, in this file: the page is given a made-up way out, and its minute is a moment.
//
//   node tools/usage.mjs [--only pc,phone] [--shots folder]
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import { openLibrary } from '../server/library/library.mjs'
import { clean } from '../src/usage-list.js'
import { openPage } from './browser.mjs'
import { makeMusic, wait } from './comics/app.mjs'
import { openPhone } from './made-phone.mjs'

const { values } = parseArgs({ options: { only: { type: 'string' }, shots: { type: 'string' } } })
if (values.shots) await mkdir(values.shots, { recursive: true })
const LOOKS = /** @type {const} */ ([['en', 'light'], ['en', 'dark'], ['es', 'light'], ['es', 'dark']])
const HERE = 'America/Asuncion'

/** @typedef {{ name: string, page: import('puppeteer-core').Page, sent: unknown[][], stopped: () => number, way: (on: boolean) => Promise<unknown> }} Place `way`: whether it has where to send them, from the next load on */

/** @param {Place} place */
async function journey({ name, page, sent, stopped, way }) {
  const step = (/** @type {string} */ text) => console.log(`ok  ${name}: ${text} (${(performance.now() / 1000).toFixed(0)} s)`)
  const shot = async (/** @type {string} */ what) => void (values.shots && (await wait(350), await page.screenshot({ path: join(String(values.shots), `${what}-${name}.png`) })))
  const press = (/** @type {string} */ at) => page.$eval(at, (e) => /** @type {HTMLElement} */ (e).click())
  const kept = () => page.evaluate(() => new Promise((done) => {
    const asked = indexedDB.open('shelfworn-reader', 1)
    asked.onsuccess = () => {
      const got = asked.result.transaction('kept').objectStore('kept').get('usage')
      got.onsuccess = () => { asked.result.close(); done(got.result ?? null) }
    }
  })).then((got) => /** @type {any} */ (got))
  const until = async (/** @type {() => Promise<unknown> | unknown} */ what, /** @type {string} */ says) => {
    for (const end = performance.now() + 15000; !(await what()); await wait(50)) assert.ok(performance.now() < end, says)
  }
  const first = async (/** @type {string} */ zone) => {
    await page.emulateTimezone(zone)
    await page.reload()
    await page.waitForSelector('#music[open] #choose:enabled', { timeout: 60000 })
  }
  const begun = () => page.waitForFunction(() => /** @type {any} */ (window).cds?.begun && !document.getElementById('signature'), { timeout: 60000 })
  const box = (/** @type {string} */ at) => page.$eval(at, (e) => {
    const r = e.getBoundingClientRect()
    return { ticked: /** @type {HTMLInputElement} */ (e).checked, seen: r.width > 0 && r.top >= 0 && r.bottom <= innerHeight && e.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)) }
  })

  await way(false)
  await first(HERE)
  assert.deepEqual(await box('#count'), { ticked: false, seen: false })
  step('with nowhere to send them, there is no box')

  await way(true)
  for (const [zone, ticked] of /** @type {const} */ ([['Europe/Madrid', false], ['Asia/Seoul', false], ['Asia/Shanghai', false], ['UTC', false], [HERE, true]])) {
    await first(zone)
    assert.deepEqual(await box('#count'), { ticked, seen: true }, zone)
  }
  for (const [lang, theme] of LOOKS) {
    await press(`#first-languages [lang=${lang}]`)
    await press(`#first-themes [value=${theme}]`)
    await page.$eval('#music', (e) => void (e.scrollTop = 0))
    await shot(`box-${lang}-${theme}`)
  }
  await press('#counting summary')
  await page.$eval('#count', (e) => e.scrollIntoView({ block: 'start' }))
  await shot('box-open-es-dark')
  await press('#counting summary')
  await wait(800)
  assert.equal(sent.length, 0, 'nothing leaves while it is asked')
  assert.equal(await kept(), null, 'nor is anything written')
  step('the box is in sight, as the place says, and nothing leaves before it is answered')

  await press('#choose')
  await page.waitForSelector('#done:not([hidden]):enabled', { timeout: 60000 })
  await page.waitForSelector('#again[aria-disabled=false]')
  await page.$eval('#music', (e) => void (e.scrollTop = 0))
  await shot('box-folder-es-dark')
  await press('#done')
  await begun()
  await until(() => sent.length, 'once seen and ticked, it is sent')
  assert.ok((await kept()).began > 0, 'whoever begins with it is known by this device alone')
  for (const notice of sent.flat()) assert.deepEqual(clean(notice), notice)
  assert.ok(sent.flat().some((n) => /** @type {any} */ (n).name === 'used' && /** @type {any} */ (n).tenure === 'first week'))
  step('once on the shelf it is told, with nothing outside the list')

  // Somebody who had it before: nothing of this was kept.
  const forget = async () => {
    await page.evaluate(() => new Promise((done) => {
      const asked = indexedDB.open('shelfworn-reader', 1)
      asked.onsuccess = () => {
        const change = asked.result.transaction('kept', 'readwrite')
        change.objectStore('kept').delete('usage')
        change.oncomplete = () => { asked.result.close(); done(null) }
      }
    }))
    sent.length = 0
    await page.reload()
    await begun()
  }
  await forget()
  await press('#surprise')
  await wait(1500)
  assert.equal(sent.length, 0, 'nothing leaves before the menu was opened')
  const menu = async () => { await press('#more'); await page.waitForSelector('#menu[open]'); await wait(450) }
  await page.reload()
  await begun()
  await menu()
  for (const [lang, theme] of LOOKS) {
    await press(`[data-set=language] [data-key=${lang}]`)
    await page.evaluate((theme) => /** @type {any} */ (window).cds.theme.set(theme), theme)
    assert.deepEqual(await box('.count-row input'), { ticked: true, seen: true })
    await shot(`menu-${lang}-${theme}`)
  }
  await press('.count-row input')
  await page.$eval('#menu', (e) => /** @type {HTMLDialogElement} */ (e).close())
  await until(async () => (await kept())?.choice === false, 'the no is written')
  await wait(800)
  assert.deepEqual([await kept(), sent.length, stopped() > 0], [{ seen: true, choice: false }, 0, true])
  await menu()
  assert.equal(await page.$eval('.count-row', (e) => /** @type {HTMLElement} */ (e).hidden), true)
  step('whoever had it before is asked once, in the menu, and a no is a no')

  await press('#menu .settings-row')
  await page.waitForSelector('#settings[open]')
  const general = async () => { if (await page.$eval('#settings', (e) => e.classList.contains('listed'))) await press('#settings [data-section=general]') }
  await general()
  const is = () => page.$eval('[data-set=usage]', (e) => e.getAttribute('aria-checked'))
  assert.equal(await is(), 'false')
  await press('[data-set=usage]')
  assert.equal(await is(), 'true')
  for (const [lang, theme] of LOOKS) {
    await press(`[data-set=language] [data-key=${lang}]`)
    await page.evaluate((theme) => /** @type {any} */ (window).cds.theme.set(theme), theme)
    await page.$eval('[data-set=usage]', (e) => e.scrollIntoView({ block: 'center' }))
    await shot(`switch-${lang}-${theme}`)
  }
  await until(() => sent.length, 'turned on in Settings, it is sent')
  await press('[data-set=usageSent]')
  await wait(400)
  assert.equal(await page.$$eval('.set-own.sent li.set-row', (all) => all.length), sent.at(-1)?.length, 'what was sent is there to be read')
  for (const [lang, theme] of /** @type {const} */ ([['es', 'dark'], ['es', 'light']])) {
    await page.evaluate((theme) => /** @type {any} */ (window).cds.theme.set(theme), theme)
    await shot(`sent-${lang}-${theme}`)
  }
  await press('#settings .set-back')
  await press('[data-set=usage]')
  await until(async () => (await kept())?.choice === false, 'the no is written')
  assert.deepEqual(await kept(), { seen: true, choice: false }, 'nothing that was counted stays')
  step('the switch of Settings does the same, and shows what was sent')
  for (const notice of sent.flat()) assert.deepEqual(clean(notice), notice)
}

/** The minute that it waits for is a moment here. */
const soon = () => {
  const late = window.setTimeout
  window.setTimeout = /** @type {any} */ ((/** @type {TimerHandler} */ what, /** @type {number} */ ms, /** @type {unknown[]} */ ...more) => late(what, ms === 60000 ? 300 : ms, ...more))
}
/** On a PC. */
async function pc() {
  const root = await mkdtemp(join(tmpdir(), 'shelfworn-usage-'))
  await makeMusic(join(root, 'Music'), 12)
  const library = await openLibrary({ data: join(root, 'data'), before: '', find: async () => [] })
  /** @type {unknown[][]} */
  const sent = []
  let stopped = 0
  const { page, close } = await openPage({
    width: 1280, height: 800, gpu: false, query: 'light', collection: library, library, choose: async () => join(root, 'Music'), first: true, fresh: true,
    before: async (page) => {
      await page.exposeFunction('usageTold', (/** @type {unknown[] | null} */ notices) => void (notices ? sent.push(notices) : stopped++))
      await page.evaluateOnNewDocument(soon)
    }
  })
  /** @type {{ identifier: string } | null} */
  let given = null
  try {
    await journey({ name: 'pc', page, sent, stopped: () => stopped, async way(to) {
      if (given) await page.removeScriptToEvaluateOnNewDocument(given.identifier)
      given = !to ? null : await page.evaluateOnNewDocument(() => {
        const told = /** @type {any} */ (window).usageTold
        Object.assign(window, { shelfworn: { version: '0.5.4', usage: { app: 'installed', version: '0.5.4', system: 'Windows 11', country: 'PY', send: async (/** @type {unknown} */ all) => { await told(all); return 'sent' }, stop: () => void told(null) } } })
      })
    } })
  } finally {
    await close()
    await rm(root, { recursive: true, force: true })
  }
}
/** And in the page of the Android app. */
async function telephone() {
  const { page, phone, port, close } = await openPhone({ discs: 12 })
  const usage = { country: 'PY', sent: /** @type {unknown[][]} */ ([]), stopped: 0 }
  try {
    await page.evaluateOnNewDocument(soon)
    await page.goto(`http://127.0.0.1:${port}/?light`)
    await journey({ name: 'phone', page, sent: usage.sent, stopped: () => usage.stopped, way: async (on) => void (phone.usage = on ? usage : null) })
  } finally {
    await close()
  }
}
const only = values.only?.split(',') ?? ['pc', 'phone']
if (only.includes('pc')) await pc()
if (only.includes('phone')) await telephone()
