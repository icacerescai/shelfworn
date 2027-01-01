// How each view sits in its window, in a hidden browser, with a made-up collection of discs, comics and books: in every
// shape of window the chosen thing is whole, between the two rows of buttons and inside their margin; a size somebody
// had saved changes nothing; on a window held upright the chosen disc takes its view's part of the width; and an open
// case is in the middle of what its bar leaves free, and does not move when the controls hide.
//
//   node tools/framing.mjs [--shots <folder>] [--only <window>] [--theme light|dark] [--saved <size, or nothing>]
import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import { UPRIGHT } from '../src/layouts.js'
import { openPage } from './browser.mjs'
import { cover, pretendCollection } from './pretend.mjs'

const { values } = parseArgs({ options: { shots: { type: 'string' }, only: { type: 'string' }, theme: { type: 'string', default: 'light' }, saved: { type: 'string', default: '0.55' } } })
if (values.shots) await mkdir(values.shots, { recursive: true })
const wait = (/** @type {number} */ ms) => new Promise((resolve) => setTimeout(resolve, ms))

/** Name, width, height, and whether it is held in the hand. */
const WINDOWS = /** @type {const} */ ([
  ['small-phone', 360, 640, true], ['phone', 393, 851, true], ['phone-lying', 851, 393, true],
  ['tablet', 800, 1280, true], ['tablet-lying', 1280, 800, true],
  ['laptop', 1366, 768, false], ['monitor', 1920, 1080, false], ['wide-monitor', 2560, 1080, false], ['4k-tv', 3840, 2160, false]
])
// The Shelf is being built again (PR 250).
const VIEWS = ['skewed', 'wave', 'crate', 'floor']
const KINDS = ['music', 'comic', 'book']

const VOLUMES = [
  ['made-comic', 'Amber Voyage', 2, 'Blue Moon', 'comic'], ['made-manga', 'Salt Lantern', 1, 'Low Tide', 'comic'],
  ['made-book', 'A Quiet Valley', null, 'A Quiet Valley', 'book'], ['made-atlas', 'Orchard Notes', null, 'Orchard Notes', 'book']
].map(([id, series, number, title, kind]) => ({ id, series, number, title, author: 'Mira Rain', pages: 4, rtl: false, mark: 'made', kind }))
const status = { phase: 'ready', read: 4, total: 4, volumes: 4, version: 1, folders: [] }
const comics = () => /** @type {any} */ ({
  volumes: VOLUMES, status: () => status, glance() {}, again() {}, async setFolders() {},
  page: async (/** @type {string} */ id) => ({ bytes: cover(20 + VOLUMES.findIndex((v) => v.id === id) * 7), type: 'image/png' })
})

/** The chosen thing's box and the buttons round it, in pixels. Runs in the page. */
function measure() {
  const { cds } = /** @type {any} */ (window)
  const c = cds.placed()[cds.slots().indexOf(Math.round(cds.state.goal))]
  const box = c.book?.box ?? { min: { x: -7.1, y: -6.2, z: -0.63 }, max: { x: 7.1, y: 6.2, z: 0.63 } }
  const { z, x, y } = cds.zoom
  const all = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => {
    const at = cds.stage.inPicture(c, [i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z])
    return [((at.x * z + x + 1) / 2) * innerWidth, ((1 - at.y * z - y) / 2) * innerHeight]
  })
  const [xs, ys] = [all.map((p) => p[0]), all.map((p) => p[1])]
  const rect = (/** @type {string} */ id) => /** @type {Element} */ (document.getElementById(id)).getBoundingClientRect()
  const more = rect('more')
  return {
    left: Math.min(...xs), right: Math.max(...xs), top: Math.min(...ys), bottom: Math.max(...ys),
    side: innerWidth - more.right, over: Math.max(more.bottom, rect('media').bottom), under: rect('views').top, width: innerWidth, size: z
  }
}

/** Where the open case begins and ends, and the bar under it. Runs in the page, once it all stands still. */
function standsOpen() {
  const { cds } = /** @type {any} */ (window)
  for (let i = 0; i < 20; i++) cds.step(1 / 30)
  cds.render()
  const placed = cds.placed()
  const own = placed.findIndex((/** @type {any} */ p) => p.album === cds.state.chosen.album.id)
  let top = Infinity, bottom = -Infinity
  for (let y = 0; y < innerHeight; y += 4) for (let x = 0; x < innerWidth; x += 12) if (cds.stage.pick(placed, x, y) === own) {
    top = Math.min(top, y)
    bottom = y
    break
  }
  return { top, bottom, bar: /** @type {Element} */ (document.getElementById('close-up')).getBoundingClientRect().top }
}

/** @param {import('puppeteer-core').Page} page @param {string} name @param {number} height */
async function openCase(page, name, height) {
  await page.evaluate(() => {
    const { cds } = /** @type {any} */ (window)
    cds.show('skewed')
    const slot = cds.rows.row().findIndex((/** @type {any} */ i) => !i.volume)
    cds.still({ view: 'skewed', scroll: slot, goal: slot, since: 99 })
    cds.choose(slot)
  })
  const still = () => page.waitForFunction(() => {
    const { cds } = /** @type {any} */ (window)
    for (let i = 0; i < 20; i++) cds.step(1 / 30)
    return cds.state.chosen && !cds.state.then && cds.state.since > 5 && cds.shown()
  }, { timeout: 120000, polling: 100 })
  await still()
  await page.evaluate(() => { const { cds } = /** @type {any} */ (window); cds.toggleLid(); cds.state.since = 0 })
  await still()
  await wait(900)
  await still()
  const it = await page.evaluate(standsOpen)
  const [above, below] = [it.top, it.bar - it.bottom]
  console.log(`${name} open case: ${Math.round(above)} px above it, ${Math.round(below)} px to its bar`)
  if (below < 0) wrong.push(`${name}: the open case goes under its bar by ${Math.round(-below)} px`)
  if (Math.abs(above - below) > Math.max(10, height / 100)) wrong.push(`${name}: the open case is not in the middle of what is free (${Math.round(above)} px above, ${Math.round(below)} below)`)
  await page.evaluate(() => document.body.classList.add('quiet'))
  await wait(700)
  const hidden = await page.evaluate(standsOpen)
  if (hidden.top !== it.top || hidden.bottom !== it.bottom) wrong.push(`${name}: the open case moves when the controls hide (${it.top}..${it.bottom} to ${hidden.top}..${hidden.bottom})`)
}

/** @type {string[]} */
const wrong = []
for (const [name, width, height, finger] of WINDOWS) {
  if (values.only && values.only !== name) continue
  const { page, close } = await openPage({
    width, height, mobile: finger, gpu: values.shots ? 'integrated' : false, collection: pretendCollection(40), comics: comics(), query: 'auto&sharp=' + (values.shots ? '1' : '0.3'),
    // The size that a telephone had saved, of the time when views could be brought closer or farther.
    before: async (page) => page.evaluateOnNewDocument((theme, size) => { localStorage.setItem('theme', theme); localStorage.setItem('size', size) }, values.theme, values.saved)
  })
  try {
    await page.waitForFunction(() => /** @type {any} */ (window).cds?.shown(), { timeout: 120000 })
    await page.evaluate(() => { const { cds } = /** @type {any} */ (window); cds.tutorial.skip(); cds.freeze(false) })
    await page.waitForFunction(() => {
      const { cds } = /** @type {any} */ (window)
      cds.showCollection('all')
      return !cds.state.then && cds.rows.row().some((/** @type {any} */ i) => i.volume)
    }, { timeout: 60000, polling: 100 })
    for (const view of VIEWS) for (const kind of KINDS) {
      await page.evaluate((view, kind) => {
        const { cds } = /** @type {any} */ (window)
        cds.show(view)
        const row = cds.rows.row()
        const slot = row.findIndex((/** @type {any} */ i) => (kind === 'music' ? !i.volume : i.volume?.kind === kind))
        cds.still({ view, scroll: slot, goal: slot, since: 99 })
        cds.hud.come(600000)
        cds.wake()
      }, view, kind)
      await page.waitForFunction(() => {
        const { cds } = /** @type {any} */ (window)
        for (let i = 0; i < 10; i++) cds.step(1 / 30)
        return cds.state.since > 4 && cds.state.fade === 1 && cds.state.scroll === cds.state.goal && cds.zoom.z === cds.zoom.toZ && cds.shown()
      }, { timeout: 120000, polling: 100 })
      await page.evaluate(() => /** @type {any} */ (window).cds.render())
      await wait(values.shots ? 900 : 50)
      const it = await page.evaluate(measure)
      const where = `${name} ${view} ${kind}`
      const upright = width / height < 0.8
      const part = UPRIGHT[view]
      // Held upright, the one shown alone may be nearer the sides than the margin.
      const side = view === 'crate' && upright ? Math.min(it.side, ((1 - part) * it.width) / 2) : it.side
      const out = [
        it.left < side - 1 && 'past the left margin', it.right > it.width - side + 1 && 'past the right margin',
        it.top < it.over - 1 && 'under the top buttons', it.bottom > it.under + 1 && 'under the bottom buttons'
      ].filter(Boolean)
      if (out.length) wrong.push(`${where}: ${out.join(', ')} (x ${Math.round(it.left)} to ${Math.round(it.right)}, y ${Math.round(it.top)} to ${Math.round(it.bottom)}; buttons to ${Math.round(it.over)} and from ${Math.round(it.under)})`)
      const takes = (it.right - it.left) / it.width
      // A volume is narrower than a case. Volumes stand taller, and where the tallest would not fit the disc is seen smaller with them.
      // On the floor each case lies at its own slant, and takes more or less than a straight one does.
      if (upright && kind === 'music' && (takes > part + (view === 'floor' ? 0.06 : 0.02) || takes < part - 0.08)) wrong.push(`${where}: takes ${takes.toFixed(2)} of the width, and not ${part}`)
      console.log(`${where}: size ${it.size.toFixed(2)}, ${Math.round(it.right - it.left)}x${Math.round(it.bottom - it.top)}, ${takes.toFixed(2)} of the width`)
      if (values.shots) await page.screenshot({ path: join(values.shots, `${name}-${view}-${kind}.png`) })
    }
    await openCase(page, name, height)
  } catch (error) {
    wrong.push(`${name}: ${error instanceof Error ? error.stack : error}`)
  } finally {
    await close()
  }
}
assert.deepEqual(wrong, [])
console.log('ok  in every window the chosen thing is whole and clear of the buttons, a saved size changes nothing, and an open case is in the middle over its bar')
process.exit()
