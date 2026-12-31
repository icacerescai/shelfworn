// What is chosen is a full pill, and its word and its drawing are read on it: as it rests, with a finger just gone from it, with
// the pointer over it and with the keyboard on it. On a telephone, over a made-up collection: the button of the lyrics of the
// menu, under a finger, and every other pill of the menu and of Settings. In dark and light.
//
//   node tools/pills.mjs [--shots folder] [--gpu]
import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import { openPage } from './browser.mjs'
import { pretendCollection } from './pretend.mjs'

const { values } = parseArgs({ options: { shots: { type: 'string' }, gpu: { type: 'boolean' } } })
if (values.shots) await mkdir(values.shots, { recursive: true })
const wait = (/** @type {number} */ ms) => new Promise((resolve) => setTimeout(resolve, ms))
const LEAST = 4.5 // to 1, as WCAG 2 counts it
const PHONE = { width: 393, height: 851, deviceScaleFactor: values.shots ? 2 : 1, isMobile: true, hasTouch: true }
const LINES = Array.from({ length: 30 }, (_, i) => `A line made up for this, number ${i}`)
const SECTIONS = ['general', 'appearance', 'sound', 'reading', 'controls', 'updates', 'support', 'about']

/** Runs in the page: how its words and its drawing are told from it, the least of each. @param {Element} pill */
function reads(pill) {
  for (const a of pill.getAnimations({ subtree: true })) a.finish()
  const g = /** @type {OffscreenCanvasRenderingContext2D} */ (new OffscreenCanvas(1, 1).getContext('2d', { willReadFrequently: true }))
  /** What is seen of these colours, one over another. @param {string[]} all */
  const seen = (all) => {
    g.clearRect(0, 0, 1, 1)
    for (const colour of all) {
      g.fillStyle = colour
      g.fillRect(0, 0, 1, 1)
    }
    const [r, gr, b] = [...g.getImageData(0, 0, 1, 1).data].map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4))
    return 0.2126 * r + 0.7152 * gr + 0.0722 * b
  }
  /** @type {string[]} */
  const under = []
  for (let e = /** @type {Element | null} */ (pill); e; e = e.parentElement) under.unshift(getComputedStyle(e).backgroundColor)
  const told = (/** @type {string} */ colour) => {
    const [a, b] = [seen([...under, colour]), seen(under)].sort((a, b) => b - a)
    return Math.round(((a + 0.05) / (b + 0.05)) * 10) / 10
  }
  const all = [pill, ...pill.querySelectorAll('*')].filter((e) => e.checkVisibility())
  const words = all.filter((e) => [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent?.trim())).map((e) => told(getComputedStyle(e).color))
  const drawn = all.filter((e) => e.matches('svg')).map((e) => told(getComputedStyle(e).stroke))
  return { says: (pill.textContent || pill.getAttribute('aria-label') || '').trim(), words: Math.min(...words, 99), drawn: Math.min(...drawn, 99) }
}

const collection = /** @type {any} */ ({ ...pretendCollection(12), lyrics: async () => ({ lines: LINES, times: LINES.map((_, i) => 2 + i * 3) }) })
const { page, close } = await openPage({ ...PHONE, gpu: values.gpu ? 'integrated' : false, query: values.gpu ? '' : 'light&sharp=0.2', collection })
/** @type {string[]} */
const wrong = []
let asked = 0
try {
  await page.setViewport(PHONE)
  await page.reload()
  await page.waitForFunction('window.cds?.shown()', { timeout: 60000 })
  const cdp = await page.createCDPSession()
  await cdp.send('DOM.enable')
  await cdp.send('CSS.enable')
  /** Every pill that is chosen and seen, in each way that it can be. @param {string} where */
  async function ask(where) {
    const { root } = await cdp.send('DOM.getDocument', { depth: 0 })
    const { nodeIds } = await cdp.send('DOM.querySelectorAll', { nodeId: root.nodeId, selector: '#menu [aria-pressed="true"], #settings [aria-pressed="true"]' })
    for (const nodeId of nodeIds) {
      const { object } = await cdp.send('DOM.resolveNode', { nodeId })
      const is = async () => /** @type {ReturnType<typeof reads> | null} */ ((await cdp.send('Runtime.callFunctionOn', { objectId: object.objectId, functionDeclaration: `function () { return this.checkVisibility({ visibilityProperty: true }) ? (${reads})(this) : null }`, returnByValue: true })).result.value)
      for (const forced of [[], ['hover'], ['focus', 'focus-visible']]) {
        await cdp.send('CSS.forcePseudoState', { nodeId, forcedPseudoClasses: forced })
        const got = await is()
        if (!got) continue
        asked++
        for (const part of /** @type {const} */ (['words', 'drawn'])) if (got[part] < LEAST) wrong.push(`${where}, “${got.says}”${forced.length ? ` with ${forced[0]}` : ''}: its ${part === 'words' ? 'word is' : 'drawing is'} ${got[part]} to 1`)
      }
      await cdp.send('CSS.forcePseudoState', { nodeId, forcedPseudoClasses: [] })
    }
  }
  await page.evaluate(async () => {
    const { cds } = /** @type {any} */ (window)
    cds.tutorial.skip()
    cds.choose(3)
    Object.assign(cds.now, { playing: true, albumId: cds.albums[3].id, trackId: 'song' })
    await cds.lyrics.follow('song')
    cds.wake()
  })
  await page.waitForFunction('window.cds.state.chosen && !window.cds.state.then', { timeout: 20000 })
  await wait(1200)
  for (const theme of ['dark', 'light']) {
    await page.evaluate((theme) => { const { cds } = /** @type {any} */ (window); cds.theme.set(theme); cds.menu.open() }, theme)
    await wait(500)
    const chip = '#menu .chip'
    const on = () => page.$eval(chip, (e) => e.getAttribute('aria-pressed') === 'true')
    const press = async () => {
      const was = await on()
      await page.tap(chip)
      await page.waitForFunction((chip, was) => (document.querySelector(chip)?.getAttribute('aria-pressed') === 'true') !== was, { timeout: 10000 }, chip, was)
    }
    if (await on()) await press()
    await press()
    // The sheet of a telephone held upright leaves as they are shown, and is brought back.
    await wait(400)
    await page.evaluate(() => /** @type {any} */ (window).cds.menu.open())
    await wait(500)
    const got = await page.$eval(chip, reads)
    asked++
    for (const part of /** @type {const} */ (['words', 'drawn'])) if (got[part] < LEAST) wrong.push(`${theme}, the lyrics with a finger just gone: its ${part === 'words' ? 'word is' : 'drawing is'} ${got[part]} to 1`)
    if (values.shots) await page.screenshot({ path: join(values.shots, `lyrics-${theme}.png`) })
    await ask(`${theme}, the menu`)
    await page.evaluate(() => /** @type {any} */ (window).cds.menu.close())
    await page.waitForFunction("!document.querySelector('#menu').checkVisibility({ visibilityProperty: true, opacityProperty: true })", { timeout: 10000 })
    for (const section of SECTIONS) {
      await page.evaluate((section) => { const { cds } = /** @type {any} */ (window); cds.settings.close(); cds.settings.open(section) }, section)
      await wait(250)
      await ask(`${theme}, Settings, ${section}`)
    }
    await page.evaluate(() => /** @type {any} */ (window).cds.settings.close())
    await wait(250)
  }
} finally {
  await close()
}
assert.deepEqual(wrong, [], 'what is chosen is not read on its pill')
assert.ok(asked >= 30, `only ${asked} pills were asked`)
console.log(`ok: ${asked} times a full pill is asked, and its word and its drawing are read on it`)
process.exit()
