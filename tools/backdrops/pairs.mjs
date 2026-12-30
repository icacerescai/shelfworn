// node tools/backdrops/pairs.mjs [phone] [--card fast|integrated] [--to folder]: each theme with each background, chosen in Settings with the keys while the
// app is open. It looks at every picture on the way for one that goes dark or light at once and comes back, a flash; counts what is drawn once all is still, which has
// to be nothing; and sees that nothing loads again, that who follows the system goes with it, over a book that is being read too, and that all is kept.
import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import sharp from 'sharp'
import { goTo, openBoth, STAGE, wait } from './app.mjs'

const { values, positionals } = parseArgs({ allowPositionals: true, options: { card: { type: 'string', default: 'fast' }, to: { type: 'string', default: join(STAGE, 'pairs') } } })
const phone = positionals.includes('phone')
await mkdir(values.to, { recursive: true })
const { page, close, wrong } = await openBoth({ phone, gpu: values.card === 'integrated' ? 'integrated' : true, query: phone ? '' : 'full&sharp=1', width: 1280, height: 720 })
/** @type {string[]} */
const bad = []
const is = () => page.evaluate(() => ({ attribute: document.documentElement.dataset.theme ?? 'dark', bar: document.querySelector('meta[name="theme-color"]')?.getAttribute('content'), page: getComputedStyle(document.body).backgroundColor, theme: /** @type {any} */ (window).cds.theme.get(), background: /** @type {any} */ (window).cds.backdrop.get(), kept: [localStorage.getItem('theme'), localStorage.getItem('background')], same: /** @type {any} */ (window).same === true }))
/** @param {string} name */
async function shoot(name) {
  const path = join(values.to, `${phone ? 'phone-' : ''}${name}.png`)
  await sharp(Buffer.from(await page.screenshot({ optimizeForSpeed: true }))).png({ compressionLevel: 5 }).toFile(path)
}
/** How long it takes to draw nothing for two seconds; null if it never does. */
async function still() {
  await page.waitForFunction(() => /** @type {any} */ (window).cds.backdrop.settled(), { timeout: 9000 })
  return page.evaluate(async () => {
    const { stage } = /** @type {any} */ (window).cds
    const { draw } = stage
    let pictures = 0
    stage.draw = (/** @type {any[]} */ ...what) => (pictures++, draw(...what))
    // The discs of the first shelf are still being drawn when it opens: it may take its time to rest, and then it has to.
    const from = performance.now()
    let last = from
    for (let was = 0; performance.now() - from < 15000 && performance.now() - last < 2000; await new Promise((then) => setTimeout(then, 100))) if (pictures !== was) [was, last] = [pictures, performance.now()]
    stage.draw = draw
    return performance.now() - last >= 2000 ? Math.round(last - from) : null
  })
}
const cdp = await page.createCDPSession()
/** How light the middle of each picture is that the browser shows while something is done. @param {() => Promise<unknown>} act @param {number} ms */
async function watch(act, ms) {
  /** @type {Buffer[]} */
  const seen = []
  const take = (/** @type {{ data: string, sessionId: number }} */ { data, sessionId }) => {
    seen.push(Buffer.from(data, 'base64'))
    void cdp.send('Page.screencastFrameAck', { sessionId }).catch(() => {})
  }
  cdp.on('Page.screencastFrame', take)
  await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 60, maxWidth: 480, maxHeight: 480 })
  await wait(200)
  await act()
  await wait(ms)
  await cdp.send('Page.stopScreencast')
  cdp.off('Page.screencastFrame', take)
  return Promise.all(seen.map(async (bytes) => {
    const { channels } = await sharp(bytes).stats()
    return 0.2126 * channels[0].mean + 0.7152 * channels[1].mean + 0.0722 * channels[2].mean
  }))
}
/** @param {string} what @param {number[]} light */
function noFlash(what, light) {
  const [first, last] = [light[0], /** @type {number} */ (light.at(-1))]
  // At once one way, and at once back. A room that comes little by little is none, though a busy PC shows it in a few steps.
  const steps = light.slice(1).map((v, i) => v - light[i])
  const [up, down] = [Math.max(0, ...steps), -Math.min(0, ...steps)]
  const out = Math.min(up, down)
  console.log(`${what.padEnd(36)} ${light.length} pictures, from ${first.toFixed(0)} to ${last.toFixed(0)} of 255, ${out.toFixed(1)} there and back`)
  if (out > 6 && out > Math.max(up, down) / 5) bad.push(`${what}: a flash of ${out.toFixed(0)} levels: ${light.map((v) => v.toFixed(0)).join(' ')}`)
}
/** A press of a controller's button. @param {number} button */
async function pad(button) {
  // Until it is heard and no longer: one that is held goes on along the row.
  await page.evaluate((button) => {
    const { activeElement: was } = document
    const from = performance.now()
    const { padPress } = /** @type {any} */ (window)
    padPress(button, true)
    return new Promise((then) => {
      const look = () => (document.activeElement !== was || performance.now() - from > 150 ? then(null) : requestAnimationFrame(look))
      look()
    })
  }, button)
  await page.evaluate((button) => /** @type {any} */ (window).padPress(button, false), button)
  await wait(120)
}
const RIGHT = 15, ACCEPT = 0
const at = () => page.evaluate(() => /** @type {HTMLElement} */ (document.activeElement).dataset.key)
/** With the keys, to the row, along it, and Enter; or with a controller. @param {'theme' | 'background'} which @param {string} key @param {boolean} [byPad] */
async function choose(which, key, byPad = false) {
  // In 0.5.3 no row offers it: it is put there from here.
  if (which === 'background') return void (await page.evaluate((key) => /** @type {any} */ (window).cds.backdrop.set(key), key))
  await page.evaluate((which) => /** @type {HTMLElement} */ (document.querySelector(`#settings [data-set="look_${which}"] button`)).focus(), which)
  for (let i = 0; i < 4 && (await at()) !== key; i++) await (byPad ? pad(RIGHT) : page.keyboard.press('Tab'))
  assert.equal(await at(), key, `the ${byPad ? 'controller does' : 'keys do'} not go along the row`)
  await (byPad ? pad(ACCEPT) : page.keyboard.press('Enter'))
}
async function openLook() {
  await page.evaluate(() => /** @type {HTMLElement} */ (document.getElementById('more')).click())
  await wait(400)
  await page.evaluate(() => /** @type {HTMLElement} */ (document.querySelector('#menu .settings-row')).click())
  await wait(300)
  await page.evaluate(() => /** @type {HTMLElement} */ (document.querySelector('#settings [data-section="appearance"]')).click())
  await wait(300)
}
const PAGE = { dark: { attribute: 'dark', bar: '#3b3435', page: 'rgb(59, 52, 53)' }, light: { attribute: 'light', bar: '#e6d6ab', page: 'rgb(230, 214, 171)' } }
/** @param {string} what @param {'dark' | 'light'} looks @param {object} rest */
async function sees(what, looks, rest) {
  const { attribute, bar, page: ground, same, ...others } = await is()
  try {
    assert.deepEqual({ attribute, bar, page: ground, same, ...others }, { ...PAGE[looks], same: true, ...others, ...rest })
  } catch (error) {
    bad.push(`${what}: ${error instanceof Error ? error.message : error}`)
  }
}
try {
  await page.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: 'light' }])
  await page.evaluate(() => Object.assign(window, { same: true }))
  await goTo(page, { medium: 'music', view: 'crate', name: 'Take One Out' })
  await wait(500)
  await sees('who never chose, in a light system', 'dark', { theme: 'dark', background: 'plain', kept: [null, null] })
  for (const [theme, background] of [['dark', 'plain'], ['dark', 'room'], ['light', 'room'], ['light', 'plain'], ['dark', 'plain']]) {
    const now = await is()
    await openLook()
    if (now.background !== background) noFlash(`${now.theme}: ${now.background} to ${background}`, await watch(() => choose('background', background), 1500))
    if (now.theme !== theme) noFlash(`${background}: ${now.theme} to ${theme}`, await watch(() => choose('theme', theme), 1500))
    await page.waitForFunction(() => /** @type {any} */ (window).cds.backdrop.settled(), { timeout: 9000 })
    await shoot(`${theme}-${background}-menu`)
    await page.keyboard.press('Escape')
    await wait(500)
    await sees(`${theme}, ${background}`, /** @type {'dark'} */ (theme), { theme, background })
    const rests = await still()
    console.log(`${theme}, ${background}: ${rests === null ? 'IT NEVER RESTS' : `nothing is drawn after ${rests} ms`}`)
    if (rests === null) bad.push(`${theme}, ${background}: it draws at rest`)
    await shoot(`${theme}-${background}`)
  }
  // With a controller, from one row to the other too.
  await page.evaluate(() => {
    const buttons = Array.from({ length: 17 }, () => ({ pressed: false, touched: false, value: 0 }))
    const made = { id: 'Made up (Vendor: 045e)', index: 0, connected: true, mapping: 'standard', axes: [0, 0, 0, 0], buttons, timestamp: 0 }
    navigator.getGamepads = () => /** @type {any} */ ([made])
    Object.assign(window, { padPress(/** @type {number} */ i, /** @type {boolean} */ on) { Object.assign(buttons[i], { pressed: on, value: Number(on) }); made.timestamp = performance.now() } })
    window.dispatchEvent(Object.assign(new Event('gamepadconnected'), { gamepad: made }))
  })
  await openLook()
  await choose('theme', 'light', true)
  await sees('light with the controller', 'light', { theme: 'light' })
  await choose('background', 'room', true)
  await sees('the room with the controller', 'light', { theme: 'light', background: 'room' })
  await choose('background', 'plain', true)
  await choose('theme', 'dark', true)
  await page.evaluate(() => {
    navigator.getGamepads = () => []
    window.dispatchEvent(Object.assign(new Event('gamepaddisconnected'), { gamepad: { index: 0 } }))
  })
  // The system's, with Settings closed and with a book open.
  noFlash('to the system, which is light', await watch(() => choose('theme', 'system'), 1200))
  await choose('background', 'room')
  await page.keyboard.press('Escape')
  await wait(3500)
  await sees('the system is light', 'light', { theme: 'system', background: 'room', kept: ['system', null] })
  const system = (/** @type {string} */ value) => page.emulateMediaFeatures([{ name: 'prefers-color-scheme', value }])
  noFlash('the system goes dark', await watch(() => system('dark'), 1200))
  await sees('the system is dark', 'dark', { theme: 'system' })
  await goTo(page, { medium: 'comics', view: 'crate', name: 'Bloom Circuit' })
  await page.evaluate(() => { const { cds } = /** @type {any} */ (window); cds.choose(cds.state.goal) })
  await wait(1600)
  await page.keyboard.press('Enter')
  await page.waitForFunction(() => /** @type {any} */ (window).cds.reading?.() ?? document.querySelector('.reader'), { timeout: 9000 }).catch(() => bad.push('the comic did not open'))
  await wait(1800)
  noFlash('a comic open: the system goes light', await watch(() => system('light'), 1500))
  await shoot('light-reading')
  await sees('reading, the system is light', 'light', {})
  await system('dark')
  await wait(900)
  await shoot('dark-reading')
  await sees('reading, the system is dark', 'dark', {})
  // And another day it is as it was left.
  await page.reload()
  await page.waitForFunction(() => /** @type {any} */ (window).cds?.begun, { timeout: 40000 })
  await sees('opened again', 'dark', { same: false, theme: 'system', background: 'plain' })
} finally {
  await close()
  if (wrong.length) console.error('the page complained:', wrong)
}
assert.deepEqual(bad, [])
process.exit()
