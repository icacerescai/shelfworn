// The telemetry, in a real page. Where it starts on, the first screen and the menu say nothing of it. Where it starts off, each
// has a box without a tick, once. Settings has its switch and what was sent. Where there is nowhere to send it, as in the one
// for people today, there is neither. What leaves ends here, in this file: the page is given a made-up way out, and its minute is a moment.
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

/** @typedef {{ name: string, page: import('puppeteer-core').Page, sent: unknown[][], stopped: () => number, way: (on: boolean) => Promise<unknown>, ticks?: boolean }} Place `ticks`: only the whole way of somebody new in Madrid, who ticks the box or leaves it; `way`: whether it has where to send it, from the next load on */

/** @param {Place} place */
async function journey({ name, page, sent, stopped, way, ticks }) {
  const step = (/** @type {string} */ text) => console.log(`ok  ${name}: ${text} (${(performance.now() / 1000).toFixed(0)} s)`)
  /** A change of theme takes a moment, more on a busy PC. */
  const settled = async () => { await wait(350); await page.waitForFunction(() => !document.getAnimations().some((a) => a instanceof CSSTransition && a.playState === 'running'), { timeout: 10000 }) }
  const shot = async (/** @type {string} */ what) => void (values.shots && (await settled(), await page.screenshot({ path: join(String(values.shots), `${what}-${name}.png`) })))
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
  /** Whether the switch is on, or null with none there; and what the first screen or the menu say of it. */
  const is = () => page.$eval('[data-set=usage]', (e) => e.getAttribute('aria-checked'))
  const silent = async (/** @type {string} */ at) => assert.doesNotMatch(await page.$eval(at, (e) => /** @type {HTMLElement} */ (e).innerText), /telemetr|anonym|anónim|which parts you use|qué partes usas/i, at)
  const box = (/** @type {string} */ at) => page.$eval(at, (e) => {
    const r = e.getBoundingClientRect()
    return { ticked: /** @type {HTMLInputElement} */ (e).checked, seen: r.width > 0 && r.top >= 0 && r.bottom <= innerHeight && e.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)) }
  })
  const menu = async () => { await press('#more'); await page.waitForSelector('#menu[open]'); await wait(450) }
  const close = (/** @type {string} */ at) => page.$eval(at, (e) => /** @type {HTMLDialogElement} */ (e).close())
  const about = async () => {
    await menu()
    await silent('#menu')
    await press('#menu .settings-row')
    await page.waitForSelector('#settings[open]')
    await page.waitForSelector('#settings [data-section=about]')
    await press('#settings [data-section=about]')
    await page.focus('#settings [data-section=about]').catch(() => {})
    await wait(300)
  }
  const shown = (/** @type {string} */ at) => page.$eval(at, (e) => e.checkVisibility())
  const reload = async (/** @type {string} */ zone) => {
    await page.emulateTimezone(zone)
    await page.reload()
    await begun()
  }
  const wipe = () => page.evaluate(() => new Promise((done) => {
    const asked = indexedDB.open('shelfworn-reader', 1)
    asked.onsuccess = () => {
      const change = asked.result.transaction('kept', 'readwrite')
      change.objectStore('kept').delete('usage')
      change.oncomplete = () => { asked.result.close(); done(null) }
    }
  }))
  /** Somebody of whom nothing of this was kept: who updates. */
  const forget = async (/** @type {string} */ zone) => {
    await wipe()
    sent.length = 0
    await reload(zone)
  }

  if (ticks !== undefined) {
    await way(true)
    await first('Europe/Madrid')
    await page.waitForSelector('#counting:not([hidden])')
    assert.equal((await box('#count')).seen, true)
    if (ticks) await press('#count')
    await press('#choose')
    await page.waitForSelector('#done:not([hidden]):enabled', { timeout: 60000 })
    await page.waitForSelector('#again[aria-disabled=false]')
    assert.equal(sent.length, 0)
    // On a busy PC the base can take longer to write it than the page to leave: the no is not lost with the page.
    if (!ticks) await page.evaluate(() => new Promise((busy) => {
      const asked = indexedDB.open('shelfworn-reader', 1)
      asked.onsuccess = () => {
        const kept = asked.result.transaction('kept', 'readwrite').objectStore('kept')
        const again = () => { busy(null); kept.get('nothing').onsuccess = again }
        again()
      }
    }))
    await press('#done')
    await begun()
    if (ticks) await until(() => sent.length, 'ticked, it is sent')
    await wait(800)
    assert.equal((await kept()).choice, ticks)
    assert.equal(sent.length > 0, ticks)
    for (const notice of sent.flat()) assert.equal(/** @type {any} */ (notice).tenure, 'first week')
    await about()
    assert.equal(await is(), String(ticks), 'the switch says the same')
    return step(ticks ? 'ticked in the first screen, it is on and is not asked again' : 'left as it is in the first screen, it is off and is not asked again')
  }
  await way(false)
  await first('Europe/Madrid')
  await wait(300)
  await silent('#music')
  await way(true)
  for (const zone of ['America/Toronto', 'Asia/Seoul', 'UTC', 'Europe/Madrid']) {
    await first(zone)
    await page.waitForSelector('#counting:not([hidden])')
    assert.deepEqual(await box('#count'), { ticked: false, seen: true }, zone)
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
  await wait(800)
  assert.deepEqual([sent.length, await kept()], [0, null], 'nothing leaves and nothing is written while it is asked')
  await press('#count')
  await until(async () => (await kept())?.choice === true, 'the yes is written')
  assert.equal(sent.length, 0)
  await press('#count')
  await until(async () => (await kept())?.choice === false, 'and the second thought')
  assert.equal(await page.$eval('#counting', (e) => e.checkVisibility()), true)
  step('where it starts off the first screen asks, without a tick')

  for (const zone of ['America/Sao_Paulo', 'America/New_York']) {
    await wipe()
    await first(zone)
    await wait(300)
    await silent('#music')
  }
  await wipe()
  await first(HERE)
  await silent('#music')
  await until(async () => (await kept())?.began > 0, 'whoever begins with it is known by this device alone')
  await wait(800)
  assert.equal(sent.length, 0, 'nothing leaves before the shelf')
  await press('#choose')
  await page.waitForSelector('#done:not([hidden]):enabled', { timeout: 60000 })
  await page.waitForSelector('#again[aria-disabled=false]')
  await silent('#music')
  await press('#done')
  await begun()
  await until(() => sent.length, 'it is on from the start')
  for (const notice of sent.flat()) assert.deepEqual(clean(notice), notice)
  assert.ok(sent.flat().every((n) => /** @type {any} */ (n).tenure === 'first week'))
  step('whoever begins with it is told nothing in the first screen, and it is on')

  await forget(HERE)
  await until(() => sent.length, 'it is on for whoever updates')
  assert.ok(sent.flat().every((n) => /** @type {any} */ (n).tenure === 'before'))
  await about()
  assert.equal(await is(), 'true')
  assert.ok(await shown('[data-set=usage]'))
  for (const [lang, theme] of LOOKS) {
    await page.evaluate((lang) => /** @type {HTMLElement} */ (document.querySelector(`[data-set=language] [data-key=${lang}]`)).click(), lang)
    await page.evaluate((theme) => /** @type {any} */ (window).cds.theme.set(theme), theme)
    await shot(`switch-${lang}-${theme}`)
  }
  await press('[data-set=usageSent]')
  await wait(400)
  assert.equal(await page.$$eval('.set-own.sent li.set-row', (all) => all.length), sent.at(-1)?.length, 'what was sent is there to be read')
  for (const [lang, theme] of LOOKS) {
    await page.evaluate((lang) => /** @type {HTMLElement} */ (document.querySelector(`[data-set=language] [data-key=${lang}]`)).click(), lang)
    await page.evaluate((theme) => /** @type {any} */ (window).cds.theme.set(theme), theme)
    await shot(`sent-${lang}-${theme}`)
  }
  await press('#settings .set-back')
  await press('[data-set=usage]')
  await until(async () => (await kept())?.choice === false, 'the no is written')
  assert.deepEqual(await kept(), { choice: false }, 'nothing that was counted stays')
  assert.ok(stopped() > 0)
  sent.length = 0
  await reload(HERE)
  await wait(800)
  assert.equal(sent.length, 0)
  step('whoever updates has it on, sees in Settings what was sent, and a no is a no')

  await forget('Europe/Madrid')
  await wait(800)
  assert.deepEqual([sent.length, await kept()], [0, null])
  await menu()
  for (const [lang, theme] of LOOKS) {
    await press(`[data-set=language] [data-key=${lang}]`)
    await page.evaluate((theme) => /** @type {any} */ (window).cds.theme.set(theme), theme)
    assert.deepEqual(await box('.count-row input'), { ticked: false, seen: true })
    await shot(`menu-${lang}-${theme}`)
  }
  await close('#menu')
  await until(async () => (await kept())?.choice === false, 'left as it is, it is a no')
  await about()
  assert.equal(await is(), 'false')
  await press('[data-set=usage]')
  await until(() => sent.length, 'turned on, it is sent')
  await close('#settings')
  await reload('Europe/Madrid')
  await menu()
  await silent('#menu')
  await close('#menu')
  step('where it starts off whoever updates is asked once in the menu, and left as it is it is a no')

  await forget('America/Toronto')
  await menu()
  await press('.count-row input')
  await until(() => sent.length, 'ticked, it is sent')
  for (const notice of sent.flat()) assert.deepEqual(clean(notice), notice)
  await close('#menu')
  await about()
  assert.equal(await is(), 'true', 'the switch says the same')
  step('ticked there, the switch is on and the box does not come back')

  await way(false)
  await reload(HERE)
  await about()
  assert.equal(await page.$$eval('[data-set=usage], [data-set=usageSent]', (all) => all.filter((e) => e.checkVisibility()).length), 0)
  step('with nowhere to send it, there is no switch')
}

/** The minute that it waits for is a moment here. */
const soon = () => {
  const late = window.setTimeout
  window.setTimeout = /** @type {any} */ ((/** @type {TimerHandler} */ what, /** @type {number} */ ms, /** @type {unknown[]} */ ...more) => late(what, ms === 60000 ? 300 : ms, ...more))
}
/** On a PC. */
async function pc(name = 'pc', ticks = /** @type {boolean | undefined} */ (undefined)) {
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
    await journey({ name, ticks, page, sent, stopped: () => stopped, async way(to) {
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
async function telephone(name = 'phone', ticks = /** @type {boolean | undefined} */ (undefined)) {
  const { page, phone, port, close } = await openPhone({ discs: 12 })
  const usage = { country: 'PY', sent: /** @type {unknown[][]} */ ([]), stopped: 0 }
  try {
    await page.evaluateOnNewDocument(soon)
    await page.goto(`http://127.0.0.1:${port}/?light`)
    await journey({ name, ticks, page, sent: usage.sent, stopped: () => usage.stopped, way: async (on) => void (phone.usage = on ? usage : null) })
  } finally {
    await close()
  }
}
const only = values.only?.split(',') ?? ['pc', 'phone']
if (only.includes('pc')) await pc()
if (only.includes('pc')) for (const ticks of [false, true]) await pc('pc, in Madrid', ticks)
if (only.includes('phone')) await telephone()
if (only.includes('phone')) for (const ticks of [false, true]) await telephone('phone, in Madrid', ticks)
