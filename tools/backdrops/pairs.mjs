// node tools/backdrops/pairs.mjs [phone] [--card fast|integrated] [--to folder]: each theme with each background, chosen in the menu with the keys while the
// app is open. It looks at every picture on the way for one darker or lighter than both ends, a flash; counts what is drawn once all is still, which has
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
/** What is drawn in two seconds, once it had time to rest. */
async function still() {
  await page.waitForFunction(() => /** @type {any} */ (window).cds.backdrop.settled(), { timeout: 9000 })
  await wait(900)
  return page.evaluate(async () => {
    const { stage } = /** @type {any} */ (window).cds
    const { draw } = stage
    let pictures = 0
    stage.draw = (/** @type {any[]} */ ...what) => (pictures++, draw(...what))
    await new Promise((then) => setTimeout(then, 2000))
    stage.draw = draw
    return pictures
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
  const out = Math.max(Math.min(first, last) - Math.min(...light), Math.max(...light) - Math.max(first, last))
  console.log(`${what.padEnd(34)} ${light.length} pictures, from ${first.toFixed(0)} to ${last.toFixed(0)} of 255, ${out.toFixed(1)} beyond them`)
  if (out > 9) bad.push(`${what}: a flash of ${out.toFixed(0)} levels: ${light.map((v) => v.toFixed(0)).join(' ')}`)
}
const row = { theme: 'look_theme', background: 'look_background' }
/** With the keys: to the row, along it, and Enter. @param {'theme' | 'background'} which @param {string} key */
async function choose(which, key) {
  await page.evaluate((row) => /** @type {HTMLElement} */ (document.querySelector(`#menu [data-setting="${row}"] button`)).focus(), row[which])
  for (let i = 0; i < 4 && (await page.evaluate(() => /** @type {HTMLElement} */ (document.activeElement).dataset.key)) !== key; i++) await page.keyboard.press('ArrowRight')
  assert.equal(await page.evaluate(() => /** @type {HTMLElement} */ (document.activeElement).dataset.key), key, 'the keys do not go along the row')
  await page.keyboard.press('Enter')
}
async function openLook() {
  await page.evaluate(() => /** @type {HTMLElement} */ (document.getElementById('more')).click())
  await wait(400)
  await page.evaluate(() => /** @type {HTMLElement[]} */ ([...document.querySelectorAll('#menu .section-tab')])[1].click())
  await wait(300)
}
const PAGE = { dark: { attribute: 'dark', bar: '#000000', page: 'rgb(0, 0, 0)' }, light: { attribute: 'light', bar: '#e6d6ab', page: 'rgb(230, 214, 171)' } }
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
  await goTo(page, { medium: 'music', view: 'arc', name: 'Take One Out' })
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
    const pictures = await still()
    console.log(`${theme}, ${background}: ${pictures} pictures in two seconds of rest`)
    if (pictures) bad.push(`${theme}, ${background}: it draws at rest, ${pictures} pictures`)
    await shoot(`${theme}-${background}`)
  }
  // The system's, with the menu closed and with a book open.
  await openLook()
  noFlash('to the system, which is light', await watch(() => choose('theme', 'system'), 1200))
  await choose('background', 'room')
  await page.keyboard.press('Escape')
  await wait(3500)
  await sees('the system is light', 'light', { theme: 'system', background: 'room', kept: ['system', 'room'] })
  const system = (/** @type {string} */ value) => page.emulateMediaFeatures([{ name: 'prefers-color-scheme', value }])
  noFlash('the system goes dark', await watch(() => system('dark'), 1200))
  await sees('the system is dark', 'dark', { theme: 'system' })
  await goTo(page, { medium: 'comics', view: 'arc', name: 'Bloom Circuit' })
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
  await sees('opened again', 'dark', { same: false, theme: 'system', background: 'room' })
} finally {
  await close()
  if (wrong.length) console.error('the page complained:', wrong)
}
assert.deepEqual(bad, [])
process.exit()
