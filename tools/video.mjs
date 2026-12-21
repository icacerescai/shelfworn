// What each video setting costs: the time of a whole picture, until the card has done it, in each scene and each preset
// or setting, on the card this PC draws with. `SHELFWORN_CARD=integrated` leaves the fast card alone.
//
//   node tools/video.mjs [--presets ultra,high,medium] [--knobs] [--light] [--n 1000] [--frames 60] [--width 1536 --height 864 --scale 1.25]
//
// `--knobs`: High with one setting changed at a time, to see what each takes. `--light`: for the presets that
// begin the page in light drawing (low): the page has to start there.
import { parseArgs } from 'node:util'
import { openPage } from './browser.mjs'
import { pretendCollection } from './pretend.mjs'
import { CHOICES, KEYS } from '../src/video.js'

const { values: opt } = parseArgs({ options: { presets: { type: 'string', default: 'ultra,high,medium' }, knobs: { type: 'boolean' }, light: { type: 'boolean' }, n: { type: 'string', default: '1000' }, frames: { type: 'string', default: '60' }, width: { type: 'string', default: '1536' }, height: { type: 'string', default: '864' }, scale: { type: 'string', default: '1.25' }, gpu: { type: 'string', default: 'true' }, keys: { type: 'string' }, from: { type: 'string', default: 'high' } } })

/** @type {{ name: string, apply: string }[]} */
const runs = []
for (const preset of opt.presets.split(',').filter(Boolean)) runs.push({ name: preset, apply: `choose:${preset}` })
if (opt.knobs) {
  runs.push({ name: opt.from, apply: `choose:${opt.from}` })
  for (const key of /** @type {(keyof typeof CHOICES)[]} */ (opt.keys ? opt.keys.split(',') : KEYS)) for (const value of CHOICES[key]) runs.push({ name: `${opt.from}, ${key} ${value}`, apply: `set:${key}:${value}` })
}

const gpu = opt.gpu === 'false' ? false : opt.gpu === 'integrated' ? 'integrated' : true
const { page, close } = await openPage({ width: Number(opt.width), height: Number(opt.height), scale: Number(opt.scale), gpu, collection: pretendCollection(Number(opt.n)), query: opt.light ? 'light' : '', more: ['--disable-gpu-vsync', '--disable-frame-rate-limit'] })
try {
  await page.evaluate(async () => {
    const { cds } = /** @type {any} */ (window)
    cds.freeze(false)
    while (!cds.ready()) await new Promise((resolve) => setTimeout(resolve, 20))
    cds.freeze(true)
  })
  const views = await page.$$eval('#views button', (all) => all.map((b) => /** @type {HTMLElement} */ (b).dataset.view ?? ''))
  console.log(`card: ${await page.evaluate(() => /** @type {any} */ (window).cds.stage.card)}`)
  console.log(`${'setting'.padEnd(24)}${views.map((v) => v.padStart(8)).join('')}   (ms of a whole picture; lower is better)`)
  for (const run of runs) {
    const [how, a, b] = String(run.apply).split(':')
    const row = []
    for (const view of views) {
      row.push(await page.evaluate(async (how, a, b, view, frames) => {
        const { cds } = /** @type {any} */ (window)
        const page = cds.videoPage
        if (how === 'choose') page.choose(a)
        else page.set(a, Number.isNaN(Number(b)) ? b : Number(b))
        cds.hold(0)
        cds.still({ view, since: 99, scroll: 0, goal: 0 })
        cds.fit()
        const gl = cds.stage.renderer.getContext()
        const px = new Uint8Array(4)
        const times = []
        for (let i = 0; i < frames + 8; i++) {
          cds.state.goal += 0.12
          cds.state.scroll += 0.12
          const from = performance.now()
          cds.render()
          gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px)
          if (i >= 8) times.push(performance.now() - from)
          await new Promise(requestAnimationFrame)
        }
        times.sort((x, y) => x - y)
        return times[times.length >> 1]
      }, how, a, b, view, Number(opt.frames)))
    }
    console.log(`${run.name.padEnd(24)}${row.map((ms) => ms.toFixed(1).padStart(8)).join('')}`)
  }
} finally {
  await close()
}
