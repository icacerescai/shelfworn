// node tools/symbols.mjs [--table]: every button with a drawing, and where its drawing is in its circle. The distance from the
// ink to each of the four sides is read from the pixels, in light and dark, at 1, 1.5 and 2 pixels a point, and on a
// television: none may be off the middle by more than half a point. A triangle is centred by its middle of mass, as by its box
// it would look as if it had dropped. Over a made-up collection, hidden.
import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import process from 'node:process'
import sharp from 'sharp'
import { openApp, settled, wait } from './comics/app.mjs'

const HALF = 0.5
/** A point more or less where a pixel is shared. */
const SLACK = 0.02
const INK = 'rgb(255, 0, 255)'
const RING = 'rgb(0, 255, 255)'
const PADS = { ps: 'Wireless Controller (Vendor: 054c Product: 0ce6)', xbox: 'Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e Product: 0b13)', other: 'A pad of nobody (STANDARD GAMEPAD)' }
const WAYS = [['pc', 1366, 768, 1], ['pc', 1366, 768, 1.5], ['pc', 1366, 768, 2], ['tv', 960, 540, 1], ['tv', 960, 540, 2]]
await mkdir('shots', { recursive: true })

/** @type {{ way: string, scale: number, theme: string, what: string, left: number, right: number, top: number, bottom: number, x: number, y: number, by: string }[]} */
const rows = []

/**
 * Where the drawing of one button is in it. Its ink is made a colour that nothing else has, and found again in a picture of it.
 * @param {import('puppeteer-core').Page} page @param {import('puppeteer-core').ElementHandle<Element>} button @param {number} scale
 */
async function measure(page, button, scale) {
  const box = await button.evaluate((e, ink, ring) => {
    e.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    const inked = /** @type {HTMLElement} */ (e)
    inked.dataset.was = inked.getAttribute('style') ?? ''
    // Its circle too, in another such colour: it is the circle as it is painted that the eye measures from, whole pixels and all.
    inked.style.cssText += `;color:${ink} !important;box-shadow:inset 0 0 0 1px ${ring} !important;background:none !important;outline:none !important;text-shadow:none !important;transition:none !important;scale:1 !important`
    for (const svg of e.querySelectorAll('svg')) /** @type {SVGElement} */ (svg).style.cssText += ';filter:none !important;transform:none !important;transition:none !important'
    const r = e.getBoundingClientRect()
    return { x: r.x, y: r.y, width: r.width, height: r.height, name: e.querySelector('svg + span')?.textContent || e.id || e.className.toString() }
  }, INK, RING)
  await wait(50)
  const clip = { x: Math.floor(box.x) - 1, y: Math.floor(box.y) - 1, width: Math.ceil(box.width) + 3, height: Math.ceil(box.height) + 3 }
  const shot = await page.screenshot({ clip, captureBeyondViewport: false })
  const same = await button.evaluate((e) => {
    const inked = /** @type {HTMLElement} */ (e)
    inked.setAttribute('style', inked.dataset.was ?? '')
    for (const svg of e.querySelectorAll('svg')) svg.removeAttribute('style')
    return e.isConnected
  })
  if (!same || !box.width) return null
  const { data, info } = await sharp(shot).removeAlpha().raw().toBuffer({ resolveWithObject: true })
  /** From where to where there is colour: a pixel at an end counts for as much of it as is coloured. @param {number[]} along */
  const ends = (along) => {
    const [first, last] = [along.findIndex((v) => v > 0), along.findLastIndex((v) => v > 0)]
    return [first + 1 - along[first], last + along[last]]
  }
  // The sides of the circle, found as the drawing's are. What is behind has as much red as green, or nearly.
  const [across, down] = [new Array(info.width).fill(0), new Array(info.height).fill(0)]
  for (let y = 0; y < info.height; y++) for (let x = 0; x < info.width; x++) {
    const at = (y * info.width + x) * 3
    const much = Math.max(0, (Math.min(data[at + 1], data[at + 2]) - data[at] - 24) / (255 - 24))
    if (!much) continue
    across[x] = Math.max(across[x], much)
    down[y] = Math.max(down[y], much)
  }
  assert.ok(across.some(Boolean), `${box.name} ${JSON.stringify(box)}: its circle is not in the picture`)
  const [[west, east], [north, south]] = [ends(across), ends(down)]
  // How much of each pixel is ink: what is behind has as much green as red and blue, or nearly.
  const columns = new Array(info.width).fill(0)
  const lines = new Array(info.height).fill(0)
  let [mass, mx, my] = [0, 0, 0]
  for (let y = 0; y < info.height; y++) for (let x = 0; x < info.width; x++) {
    const at = (y * info.width + x) * 3
    const much = Math.max(0, (Math.min(data[at], data[at + 2]) - data[at + 1] - 24) / (255 - 24))
    if (!much) continue
    columns[x] = Math.max(columns[x], much)
    lines[y] = Math.max(lines[y], much)
    mass += much
    mx += much * (x + 0.5)
    my += much * (y + 0.5)
  }
  assert.ok(mass > 4, `${box.name} at ${JSON.stringify(box)}, scale ${scale}: nothing of its drawing is in the picture`)
  const [[l, r], [t, b]] = [ends(columns), ends(lines)]
  const [bx, by, bw, bh] = [west, north, east - west, south - north]
  const from = { left: (l - bx) / scale, right: (bx + bw - r) / scale, top: (t - by) / scale, bottom: (by + bh - b) / scale }
  const triangle = box.name === '△'
  const x = triangle ? (mx / mass - (bx + bw / 2)) / scale : (from.left - from.right) / 2
  const y = triangle ? (my / mass - (by + bh / 2)) / scale : (from.top - from.bottom) / 2
  return { what: box.name, ...from, x, y, by: triangle ? 'mass' : 'box' }
}

for (const [way, width, height, scale] of /** @type {[string, number, number, number][]} */ (WAYS)) {
  const app = await openApp({ width, height, scale, discs: 6, before: (page) => page.evaluateOnNewDocument(() => { navigator.getGamepads = () => (/** @type {any} */ (window).testPad ? [/** @type {any} */ (window).testPad] : []) }) })
  const { page } = app
  const cds = (/** @type {string} */ what) => page.evaluate(`(() => { const { cds } = window; return ${what} })()`)
  const pad = (/** @type {string} */ id) => page.evaluate((id) => {
    const w = /** @type {any} */ (window)
    const gamepad = { id, index: 0, connected: true, mapping: 'standard', buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })), axes: [0, 0, 0, 0] }
    w.testPad = gamepad
    window.dispatchEvent(Object.assign(new Event('gamepadconnected'), { gamepad }))
  }, id)
  try {
    await settled(app)
    await cds('(cds.tutorial.skip(), cds.freeze(false))')
    for (const theme of ['dark', 'light']) {
      await cds(`cds.theme ? cds.theme.set('${theme}') : import('/src/theme.js').then((m) => m.setTheme('${theme}'))`)
      // What is behind has to be of no colour of its own: the shelf is put out of sight.
      const plain = () => page.evaluate(() => { document.getElementById('stage')?.style.setProperty('visibility', 'hidden') })
      const all = async (/** @type {string} */ where, /** @type {string} */ selector) => {
        await plain()
        await page.evaluate(() => { for (const a of document.getAnimations()) if (a.effect?.getComputedTiming().iterations !== Infinity) a.finish() })
        // Asked for anew each time: a panel is made again as a controller is heard.
        const seen = async () => {
          const found = []
          for (const button of await page.$$(selector)) if (await button.isVisible()) found.push(button)
          return found
        }
        await page.waitForSelector(selector, { visible: true, timeout: 20000 }).catch(() => {})
        const many = (await seen()).length
        const there = many ? '' : await page.evaluate((selector) => {
          const first = selector.split(' ')[0]
          const e = document.querySelector(first)
          let by = document.querySelector(selector)
          while (by && !(/** @type {HTMLElement} */ (by).hidden || getComputedStyle(by).display === 'none' || getComputedStyle(by).visibility === 'hidden')) by = by.parentElement
          return JSON.stringify({ found: document.querySelectorAll(selector).length, first, open: e?.hasAttribute('open'), at: /** @type {any} */ (window).cds.settings?.at?.(), hiddenBy: by && `${by.tagName} ${by.className} ${by.getAttribute('data-place') ?? by.id}`, classes: document.body.className })
        }, selector)
        assert.ok(many, `${way} ${scale} ${theme}: there is no ${selector} in ${where}: ${there}`)
        for (let i = 0; i < many; i++) {
          // One that was made again while its picture was taken is measured again.
          let got = null
          for (let time = 0; !got && time < 8; time++) {
            const button = (await seen())[i]
            got = button ? await measure(page, button, scale) : null
            if (!got) await wait(200)
          }
          assert.ok(got, `${way} ${scale} ${theme}: ${where} does not stay still for ${selector} to be measured`)
          rows.push({ way, scale, theme, ...got })
        }
      }
      for (const [name, id] of Object.entries(PADS)) {
        await pad(id)
        await wait(400)
        await cds('cds.menu.open()')
        await wait(400)
        await all(`the menu, ${name}`, '#menu .menu-prompts .pad-glyph')
        await cds('cds.menu.close()')
        await wait(300)
        await cds("cds.settings.open('controls')")
        await wait(400)
        // A redraw, as when something has been read in, leaves the drawings that are there: nothing changed in them.
        assert.ok(await cds("(() => { const one = document.querySelector('#settings .set-own.pad .pad-glyph'); cds.settings.draw(); return one?.isConnected })()"), `${way} ${scale} ${theme}: Settings makes the buttons of ${name} again when it is drawn again`)
        await all(`Settings, ${name}`, '#settings .set-own.pad .pad-glyph')
        await cds('cds.settings.close()')
        await wait(300)
        await cds('cds.hud.come(60000)')
        await wait(200)
        await page.$eval('#search-button', (e) => /** @type {HTMLElement} */ (e).click())
        await wait(600)
        // The first push of a controller brings the keyboard of the search.
        for (const pressed of [true, false]) {
          await page.evaluate((pressed) => { /** @type {any} */ (window).testPad.buttons[15] = { pressed, value: Number(pressed) } }, pressed)
          await wait(150)
        }
        await page.waitForSelector('#search-panel.with-keys .search-keys kbd', { timeout: 20000 })
        await wait(400)
        await all(`the keyboard of the search, ${name}`, '#search-panel .search-keys .pad-glyph')
        await page.keyboard.press('Escape')
        await wait(500)
        if (await page.$('#search-panel[open]')) await page.keyboard.press('Escape')
        await wait(500)
      }
      await cds('cds.hud.come(60000)')
      await wait(400)
      await all('the shelf', '#search-button, #more')
      await cds('cds.choose(1)')
      await wait(2000)
      await cds('cds.hud.come(60000)')
      await wait(400)
      await all('the bar of a disc', '#close-up #back, #close-up #row-menu')
      await cds('cds.leave()')
      await wait(1500)
    }
  } finally {
    await app.close()
  }
}

const n = (/** @type {number} */ v) => v.toFixed(2).padStart(6)
if (process.argv.includes('--table')) for (const r of rows) console.log(`${r.way} ${r.scale}x ${r.theme.padEnd(5)} ${r.what.padEnd(10)} left ${n(r.left)} right ${n(r.right)} top ${n(r.top)} bottom ${n(r.bottom)}  off ${n(r.x)} ${n(r.y)} (${r.by})`)
const off = rows.filter((r) => Math.abs(r.x) > HALF + SLACK || Math.abs(r.y) > HALF + SLACK)
for (const r of off) console.log(`OFF ${r.way} ${r.scale}x ${r.theme} ${r.what}: ${n(r.x)} across, ${n(r.y)} down (${r.by})`)
const worst = /** @type {Map<string, number>} */ (new Map())
for (const r of rows) worst.set(r.what, Math.max(worst.get(r.what) ?? 0, Math.abs(r.x), Math.abs(r.y)))
console.log(`${rows.length} measured. The furthest off the middle, in points: ${[...worst].map(([what, v]) => `${what} ${v.toFixed(2)}`).join(', ')}`)
assert.equal(off.length, 0, `${off.length} drawings are off the middle of their circle by more than half a point`)
console.log('ok: every drawing is in the middle of its circle')
process.exit()
