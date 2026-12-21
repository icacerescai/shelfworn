// How fluid it is, in numbers: pictures a second, the slowest one in a hundred, and the card's
// memory, on a 1080p screen and on a 4K television. Fails when any falls below its limit.
//
//   node tools/perf.mjs [--only 1080p|4K|4K100] [--n 20] [--pretend 1000] [--fixed] [--paced] [--hz 60] [--scene crate] [--preset high]
//
// `--pretend`: a made-up collection of that many albums. `--paced`: at a screen's own pace, which is what
// a person sees: without it there is no pace but the card's, to know how much is left, and Windows
// itself holds the pictures back now and then. `--hz`: paced as a screen of that many, whatever this one is. `--preset`: the video
// settings' preset (low, medium, high, ultra) instead of what the page would choose.
import { parseArgs } from 'node:util'
import { openPage } from './browser.mjs'
import { MORE, playScene, viewsOf } from './scenes.mjs'
import { browserMemory, cardMemory, driverErrors, processMemory, watchCard } from './card.mjs'
import { pretendCollection } from './pretend.mjs'

const { values } = parseArgs({ options: { only: { type: 'string' }, n: { type: 'string', default: 'all' }, pretend: { type: 'string' }, fixed: { type: 'boolean' }, paced: { type: 'boolean' }, hz: { type: 'string' }, scene: { type: 'string' }, preset: { type: 'string' } } })
const SCREENS = {
  '1080p': { view: { width: 1536, height: 864, scale: 1.25 }, mean: 60, slow: 40, memory: 900 },
  '4K': { view: { width: 1280, height: 720, scale: 3 }, mean: 50, slow: 30, memory: 1100 }, // a television as Windows sets it, at 300%
  '4K100': { view: { width: 3840, height: 2160, scale: 1 }, mean: 50, slow: 30, memory: 1100 } // and at its own pixels
}
if (values.only && !(values.only in SCREENS)) throw new Error(`--only takes one of ${Object.keys(SCREENS).join(', ')}`)
const began = new Date()
/** @type {string[]} */
const bad = []
const collection = values.pretend ? pretendCollection(Number(values.pretend)) : undefined
console.log(`card in use before: ${cardMemory()} MB`)
for (const [name, { view, ...limit }] of Object.entries(SCREENS)) {
  if (values.only && values.only !== name) continue
  const { page, close, pid } = await openPage({ ...view, gpu: true, collection, query: `n=${values.n}${values.fixed ? '&sharp=1.25' : ''}`, hz: values.hz ? Number(values.hz) : undefined, more: values.paced || values.hz ? [] : ['--disable-gpu-vsync', '--disable-frame-rate-limit'] })
  const watch = watchCard(pid)
  try {
    if (values.preset) await page.evaluate((preset) => /** @type {any} */ (window).cds.videoPage.choose(preset), values.preset)
    await page.evaluate(() => /** @type {any} */ (window).cds.freeze(false))
    const opening = await page.evaluate(async () => {
      const { cds } = /** @type {any} */ (window)
      const until = async (/** @type {() => boolean} */ good) => {
        while (!good()) await new Promise((resolve) => setTimeout(resolve, 10))
        return performance.now()
      }
      return { shown: await until(cds.shown), all: await until(cds.ready), albums: cds.albums.length }
    })
    console.log(`    ${name.padEnd(5)} ${opening.albums} albums: the first picture is whole after ${opening.shown.toFixed(0)} ms, and all there is room for after ${opening.all.toFixed(0)} ms`)
    const views = await viewsOf(page)
    for (const scene of [...views, ...MORE]) {
      if (values.scene && values.scene !== scene) continue
      const f = await playScene(page, scene, views)
      const sorted = [...f.all].sort((a, b) => b - a)
      const worst = sorted.slice(0, Math.max(1, Math.round(sorted.length / 100)))
      const per = (/** @type {number[]} */ list) => 1000 / (list.reduce((a, b) => a + b, 0) / list.length)
      const [mean, slow, memory] = [per(f.all), per(worst), browserMemory(pid)]
      const good = mean >= limit.mean * (values.paced || values.hz ? 0.9 : 1) && slow >= limit.slow && memory <= limit.memory
      if (!good) bad.push(`${name} ${scene}`)
      console.log(`${good ? 'ok ' : 'BAD'} ${name.padEnd(5)} ${scene.padEnd(9)} ${mean.toFixed(0).padStart(4)} fps, worst 1% ${slow.toFixed(0).padStart(4)}, longest ${sorted[0].toFixed(0).padStart(4)} ms, quality ${f.level}, ${memory} MB${scene === 'across' ? `; there after ${f.arrived ? f.arrived.toFixed(0) : 'more than 2500'} ms` : ''}`)
    }
    console.log(`    ${name.padEnd(5)} the PC's memory: ${processMemory(pid)} MB; the whole card, with everyone's: ${watch.seen.most} MB at most`)
  } finally {
    watch.stop()
    await close()
  }
}
const errors = driverErrors(began)
if (errors) bad.push(`${errors} errors written down by the card's driver`)
console.log(bad.length ? `BELOW THE LIMIT: ${bad.join('; ')}` : 'all within the limits, and the driver has no complaint')
process.exit(bad.length ? 1 : 0)
