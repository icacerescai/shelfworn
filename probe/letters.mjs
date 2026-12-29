// Whether the letters of an open case are always there. A phone's page is looked at so many times, while the drawing level
// changes and pictures are asked for in which nothing moves: in those the case is not drawn again, and its letters went with it
// once. Fails if they are ever missing or, with a graphics card, if they are not sharp: without one the canvas keeps the size it has.
//
//   node tools/letters.mjs [--times 60] [--theme light] [--card integrated | --gpu]
//   --theme: on paper the ink is dark, and has to be as far from it
import assert from 'node:assert/strict'
import process from 'node:process'
import { parseArgs } from 'node:util'
import sharp from 'sharp'
import { mkdir, writeFile } from 'node:fs/promises'
await mkdir('shots', { recursive: true })
import { openApp, wait } from '../tools/comics/app.mjs'

const { values } = parseArgs({ options: { times: { type: 'string', default: '60' }, theme: { type: 'string', default: 'dark' }, card: { type: 'string' }, gpu: { type: 'boolean' } } })
const gpu = values.card === 'integrated' ? 'integrated' : Boolean(values.gpu)
const app = await openApp({ phone: true, discs: 3, gpu, scale: 2 })
const { page } = app
const dark = values.theme !== 'light'
const times = Number(values.times)
const LEVELS = [1, 0.8, 0.66, 0.53, 0.45]
/** Of each look, how much of the way from the ground to the ink is gone in one pixel, where most is; 0 with no ink. @type {number[]} */
const found = []
try {
  const ev = /** @type {typeof page.evaluate} */ (page.evaluate.bind(page))
  await page.waitForFunction(() => /** @type {any} */ (window).cds.shown(), { timeout: 60000 })
  await ev((theme) => {
    const { cds } = /** @type {any} */ (window)
    cds.theme.set(theme)
    cds.tutorial.skip()
    document.querySelectorAll('dialog[open]').forEach((d) => /** @type {HTMLDialogElement} */ (d).close())
    cds.choose(Math.round(cds.state.goal))
  }, values.theme)
  await page.waitForFunction(() => /** @type {any} */ (window).cds.state.near === 1, { timeout: 60000 })
  await ev(() => /** @type {any} */ (window).cds.toggleLid())
  await page.waitForFunction(() => { const { chosen } = /** @type {any} */ (window).cds.state; return chosen.open === 1 && chosen.list }, { timeout: 60000 })
  await wait(1500)
  for (let i = 0; i < times; i++) {
    // Another level, as when the card is late; and every other time it is asked for more pictures once it is at rest.
    await ev(async (level, more, ms) => {
      const { cds } = /** @type {any} */ (window)
      cds.stage.resize({ sharp: level, samples: 2, clear: true })
      cds.wake()
      for (let n = 0; n < more; n++) {
        await new Promise((then) => requestAnimationFrame(then))
        cds.wake()
      }
      await new Promise((then) => setTimeout(then, ms))
    }, LEVELS[(i * 2 + 1) % LEVELS.length], (i % 2) * 6, (i * 37) % 120)
    const look = async (name) => {
      const png = await page.screenshot({ type: 'png' })
      if (name) await writeFile(`shots/${name}.png`, png)
    const { data, info } = await sharp(await sharp(png).extract({ left: 100, top: 960, width: 586, height: 520 }).toBuffer()).greyscale().raw().toBuffer({ resolveWithObject: true })
    const steps = Uint8Array.from(data, (v, at) => (at % info.width ? Math.abs(v - data[at - 1]) : 0)).sort()
    const all = Uint8Array.from(data).sort()
    const [ink, ground] = (dark ? [0.998, 0.2] : [0.002, 0.8]).map((part) => all[Math.floor(all.length * part)])
    const apart = dark ? ink - ground : ground - ink
      return { apart, ink, ground, steps, says: await ev(() => { const { state, stage, frames } = window.cds; return { near: state.near, open: state.chosen?.open, opening: state.chosen?.opening, list: Boolean(state.chosen?.list), drawn: stage.drawn?.(), frames: frames.length, width: document.querySelector('#stage').width } }) }
    }
    let { apart, steps } = await look('')
    if (apart < 60) for (const ms of [0, 1000, 3000]) {
      await wait(ms)
      const { steps: _, ...then } = await look(`missing-${Date.now()}-${i}-${ms}`)
      console.log('WHY', i, 'after', ms, JSON.stringify(then))
    }
    found.push(apart < 60 ? 0 : steps[Math.floor(steps.length * 0.999)] / apart)
  }
} finally {
  await app.close()
}
const there = found.filter(Boolean).sort((a, b) => a - b)
console.log(`looked at ${times} times: missing ${times - there.length}; of the rest the sharpness goes from ${there[0]?.toFixed(2)} to ${there[there.length - 1]?.toFixed(2)}`)
assert.equal(there.length, times, 'the letters were missing')
if (gpu) assert.ok(there[0] > 0.45, 'the letters are not sharp')
process.exit()
