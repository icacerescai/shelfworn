// The bar under a disc in the hand, in a hidden browser, on a PC and on a telephone, by day and by night, with songs made up here:
// what it says, that all of it fits and nothing of it lies over the rest, and what each button does.
//
//   node tools/bar.mjs [--gpu] [--shots] [--only pc|phone|side]
import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { parseArgs } from 'node:util'
import { openPage } from './browser.mjs'
import { pretendCollection } from './pretend.mjs'

const { values } = parseArgs({ options: { gpu: { type: 'boolean' }, shots: { type: 'boolean' }, only: { type: 'string' } } })
const step = (/** @type {string} */ text) => console.log(`ok  ${text}`)
const wait = (/** @type {number} */ ms) => new Promise((resolve) => setTimeout(resolve, ms))
const SCREENS = { pc: { width: 1280, height: 720 }, phone: { width: 393, height: 851, scale: 2, mobile: true }, side: { width: 800, height: 360, scale: 2, mobile: true } }
const TRACKS = [
  { id: 'first', title: 'The first song', seconds: 228, codec: 'FLAC', disc: 1, number: 1, trouble: null },
  { id: 'second', title: 'A song whose name goes on for longer than any bar has room for, and then some', seconds: 4000, codec: 'FLAC', bits: 24, hz: 96000, disc: 1, number: 2, trouble: null }
]
const WORDS = { lines: Array.from({ length: 30 }, (_, i) => `A line made up for this, number ${i}`), times: Array.from({ length: 30 }, (_, i) => i * 6) }

for (const [name, screen] of Object.entries(SCREENS)) {
  if (values.only && values.only !== name) continue
  const collection = /** @type {any} */ ({ ...pretendCollection(12), tracks: () => TRACKS, lyrics: async (/** @type {string} */ id) => (id === 'first' ? WORDS : null) })
  const { page, close } = await openPage({ gpu: Boolean(values.gpu), query: `light&sharp=${values.shots ? 0.8 : 0.2}`, ...screen, collection })
  const is = (/** @type {string} */ what) => page.waitForFunction(what, { timeout: 30000 })
  const text = (/** @type {string} */ id) => page.$eval(`#${id}`, (e) => e.textContent)
  /** Every piece that is seen lies inside the bar, whole, and over no other. */
  async function fits(/** @type {string} */ when) {
    const wrong = await page.evaluate(() => {
      const bar = /** @type {HTMLElement} */ (document.getElementById('close-up'))
      const [all, pieces] = [bar.getBoundingClientRect(), ['back', 'before', 'play', 'after', 'words', 'row-menu', 'bar-name', 'bar-quality', 'bar-time'].map((id) => /** @type {HTMLElement} */ (document.getElementById(id))).filter((e) => e.getClientRects().length)]
      const boxes = pieces.map((e) => ({ id: e.id, r: e.getBoundingClientRect() }))
      const out = boxes.filter(({ r }) => r.left < all.left || r.right > all.right || r.top < all.top || r.bottom > all.bottom).map(({ id }) => `${id} is out of the bar`)
      if (all.left < 0 || all.right > innerWidth || all.bottom > innerHeight) out.push('the bar is out of the window')
      if (Math.abs(all.left - (innerWidth - all.right)) > 1) out.push('the bar is not in the middle')
      boxes.forEach((a, i) => boxes.slice(i + 1).forEach((b) => { if (Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left) > 0.5 && Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top) > 0.5) out.push(`${a.id} lies over ${b.id}`) }))
      const [words, menu] = ['words', 'row-menu'].map((id) => /** @type {HTMLElement} */ (document.getElementById(id)).getBoundingClientRect())
      if (words.width && menu.left - words.right < 7.5) out.push(`the lyrics are ${menu.left - words.right} px from the menu`)
      if (matchMedia('(pointer: coarse)').matches) for (const { id, r } of boxes) if (!id.startsWith('bar-') && Math.min(r.width, r.height) < 44) out.push(`${id} is small for a finger`)
      return out
    })
    assert.deepEqual(wrong, [], `${name}, ${when}`)
  }
  async function shot(/** @type {string} */ what) {
    if (!values.shots) return
    await mkdir('shots', { recursive: true })
    for (const theme of ['dark', 'light']) {
      if (await page.evaluate((theme) => (document.documentElement.dataset.theme === 'light') !== (theme === 'light'), theme)) await page.evaluate(() => /** @type {HTMLElement} */ (document.querySelector('#menu .look-btn')).click())
      await page.evaluate(() => /** @type {any} */ (window).cds.hud.come(9000))
      await wait(1500)
      await page.screenshot({ path: `shots/bar-${name}-${what}-${theme}.png` })
    }
  }
  try {
    await is('window.cds?.begun && window.cds.shown()')
    await page.evaluate(() => {
      const w = /** @type {any} */ (window)
      Object.assign(w, { at: 72, did: [] })
      const { player } = w.cds
      player.position = () => (w.cds.now.trackId ? { at: w.at, of: w.cds.now.trackId === 'first' ? 228 : 4000 } : null)
      player.seek = async (/** @type {number} */ to) => void (w.did.push(['seek', Math.round(to)]), (w.at = to))
      player.skip = async (/** @type {number} */ by) => void w.did.push(['skip', by])
      player.pause = async () => void w.did.push(['pause'])
      player.play = async (/** @type {string} */ id) => void w.did.push(['play', id])
      w.cds.freeze(false)
      w.cds.tutorial.skip()
      w.cds.choose(Math.round(w.cds.state.goal))
    })
    await is('!document.getElementById("close-up").hidden && document.getElementById("bar-quality").textContent')
    await wait(900)
    assert.equal(await page.$eval('#before', (e) => /** @type {HTMLButtonElement} */ (e).disabled), true, 'nothing sounds: there is nothing before it')
    await fits('a disc that does not sound')
    await page.evaluate(() => document.getElementById('play')?.click())
    assert.equal(await page.evaluate(() => /** @type {any} */ (window).did[0][0]), 'play', 'play is of the disc in the hand')
    step(`${name}: a disc that does not sound can be played, and all of the bar fits`)

    const song = (/** @type {string} */ id) => page.evaluate(async (id) => {
      const { cds } = /** @type {any} */ (window)
      Object.assign(cds.now, { playing: true, albumId: cds.state.chosen.album.id, trackId: id })
      await cds.lyrics.follow(id)
    }, id)
    await song('first')
    await is('document.getElementById("bar-name").textContent.startsWith("The first song · ")')
    assert.equal(await text('bar-time'), '1:12 / 3:48')
    assert.equal(await text('bar-quality'), 'FLAC')
    await fits('a disc that sounds')
    assert.ok(await page.$eval('#bar-name', (e) => e.scrollWidth <= e.clientWidth), 'a short name is read whole')
    await shot('shut')
    for (const id of ['before', 'after', 'play']) await page.evaluate((id) => document.getElementById(id)?.click(), id)
    assert.deepEqual(await page.evaluate(() => /** @type {any} */ (window).did.slice(1)), [['skip', -1], ['skip', 1], ['pause']])
    const line = await page.$eval('#place', (e) => { const r = e.getBoundingClientRect(); const knob = matchMedia('(pointer: coarse)').matches ? 24 : 16; return { left: r.left + knob / 2, width: r.width - knob, y: r.top + r.height / 2 } }) // the middle of the knob goes from here to here
    await page.mouse.move(line.left + line.width * 0.32, line.y)
    await page.mouse.down()
    await page.mouse.move(line.left + line.width * 0.75, line.y, { steps: 6 })
    await page.mouse.up()
    const sought = await page.evaluate(() => /** @type {any} */ (window).did.at(-1))
    assert.ok(sought[0] === 'seek' && Math.abs(sought[1] - 171) < 9, `dragged to ${sought}`)
    step(`${name}: it says the song, its time and its file, and moves it`)

    await page.evaluate(() => document.getElementById('words')?.click())
    await is('window.cds.state.chosen?.words === 1 && document.getElementById("words").getAttribute("aria-pressed") === "true"')
    await shot('words')
    await page.evaluate(() => document.getElementById('words')?.click())
    await is('document.getElementById("words").getAttribute("aria-pressed") === "false"')
    await page.evaluate(() => /** @type {any} */ (window).cds.toggleLid())
    await is('window.cds.state.chosen.open > 0.98')
    await fits('an open disc')
    await shot('open')
    const ends = () => page.evaluate(() => ['bar-quality', 'bar-time'].map((id) => Math.round(/** @type {HTMLElement} */ (document.getElementById(id)).getBoundingClientRect().right)))
    await page.evaluate(() => { const { cds } = /** @type {any} */ (window); cds.state.chosen.album.artist = 'Somebody and the Orchestra of a Town with a Very Long Name Indeed'; cds.now.trackId = 'second'; cds.hud.come(9000) })
    await is('document.getElementById("bar-quality").textContent === "FLAC 24/96"')
    const [, time] = await ends()
    await song('second')
    await fits('a long name')
    assert.equal((await ends())[1], time, 'a long name moves the time')
    assert.ok(await page.$eval('#bar-name', (e) => e.scrollWidth > e.clientWidth && e.clientWidth > 40), 'a long name is cut, and still read')
    await shot('long')
    assert.equal(await page.$eval('#words', (e) => e.getAttribute('aria-disabled')), 'true')
    step(`${name}: the lyrics come and go from the bar, and a long name does not push anything out`)
  } finally {
    await close()
  }
}
process.exit()
