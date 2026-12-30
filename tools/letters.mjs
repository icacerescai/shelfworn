// Whether the letters of an open case are always there. A phone's page is looked at so many times, while the drawing level
// changes and pictures are asked for in which nothing moves: in those the case is not drawn again, and its letters went with it
// once. Fails if they are ever missing or, with a graphics card, if they are not sharp: without one the canvas keeps the size it has.
//
//   node tools/letters.mjs [--times 5] [--theme dark,light] [--card integrated | --gpu]
//   --times: in each theme; five go through every level, and in two of them nothing moves. The sheet is dark in both themes
import assert from 'node:assert/strict'
import process from 'node:process'
import { parseArgs } from 'node:util'
import sharp from 'sharp'
import { openApp, wait } from './comics/app.mjs'

const { values } = parseArgs({ options: { times: { type: 'string', default: '5' }, theme: { type: 'string', default: 'dark,light' }, card: { type: 'string' }, gpu: { type: 'boolean' } } })
const gpu = values.card === 'integrated' ? 'integrated' : Boolean(values.gpu)
const app = await openApp({ phone: true, discs: 3, folders: [], gpu, scale: 2 })
const { page } = app
const themes = values.theme.split(',')
const times = Number(values.times)
const LEVELS = [1, 0.8, 0.66, 0.53, 0.45]
/** Of each look, how much of the way from the ground to the ink is gone in one pixel, where most is; 0 with no ink. @type {number[]} */
const found = []
try {
  const ev = /** @type {typeof page.evaluate} */ (page.evaluate.bind(page))
  await page.waitForFunction(() => /** @type {any} */ (window).cds.shown(), { timeout: 60000 })
  await ev(() => {
    const { cds } = /** @type {any} */ (window)
    cds.tutorial.skip()
    document.querySelectorAll('dialog[open]').forEach((d) => /** @type {HTMLDialogElement} */ (d).close())
    cds.choose(Math.round(cds.state.goal))
  })
  await page.waitForFunction(() => /** @type {any} */ (window).cds.state.near === 1, { timeout: 60000 })
  await ev(() => /** @type {any} */ (window).cds.toggleLid())
  await page.waitForFunction(() => { const { chosen } = /** @type {any} */ (window).cds.state; return chosen.open === 1 && chosen.list }, { timeout: 60000 })
  await wait(1500)
  for (let i = 0; i < times * themes.length; i++) {
    if (i % times === 0) await ev((theme) => /** @type {any} */ (window).cds.theme.set(theme), themes[i / times])
    // Another level, as when the card is late; and every other time the last picture is one in which nothing moved.
    await ev(async (level, still, ms) => {
      const { cds } = /** @type {any} */ (window)
      cds.freeze(false)
      cds.stage.resize({ sharp: level, samples: 2, clear: true })
      cds.wake()
      // Without a card the canvas takes the new size, which wipes it until the next picture: that one is waited for, however late.
      await new Promise((then) => requestAnimationFrame(then))
      await new Promise((then) => setTimeout(then, ms))
      cds.freeze(true)
      if (still) cds.render(true)
    }, LEVELS[(i * 2 + 1) % LEVELS.length], i % 2 === 1, (i * 37) % 120)
    // Beyond the viewport Chrome changes the size of the page, which draws all of it again: a letter that was missing came back.
    const { data, info } = await sharp(await page.screenshot({ type: 'png', captureBeyondViewport: false, clip: { x: 50, y: 480, width: 293, height: 260 } })).greyscale().raw().toBuffer({ resolveWithObject: true })
    const steps = Uint8Array.from(data, (v, at) => (at % info.width ? Math.abs(v - data[at - 1]) : 0)).sort()
    const all = Uint8Array.from(data).sort()
    const [ink, ground] = [0.998, 0.2].map((part) => all[Math.floor(all.length * part)])
    const apart = ink - ground
    found.push(apart < 60 ? 0 : steps[Math.floor(steps.length * 0.999)] / apart)
  }
} finally {
  await app.close()
}
const there = found.filter(Boolean).sort((a, b) => a - b)
console.log(`looked at ${found.length} times: missing ${found.length - there.length}; of the rest the sharpness goes from ${there[0]?.toFixed(2)} to ${there[there.length - 1]?.toFixed(2)}`)
assert.equal(there.length, found.length, 'the letters were missing')
if (gpu) assert.ok(there[0] > 0.45, 'the letters are not sharp')
process.exit()
