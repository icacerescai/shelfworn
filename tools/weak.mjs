// A weak laptop, as far as this PC can pretend to be one: the processor's own graphics (not the fast card), a small
// screen, and the page left to choose what it draws with, as on a first run. Fails when any scene comes below 30 pictures a second.
//
//   node tools/weak.mjs [--software] [--slow 1] [--only laptop|full-hd] [--n 300] [--skin classic] [--doubles 5]
//
// `--skin`: the skin of the cases; `--doubles 5`: one album of each 5 is a case of two discs (with `--skin classic`, some have disc art and some do not).
//
// `laptop`: a 1366x768 screen at 100%, the commonest of the weak ones. `full-hd`: 1080p at 125%, which asks about twice as much
// of the card: what an older processor's graphics, half as fast, do with the small screen. `--software`: drawn by the processor
// itself (SwiftShader), with no graphics at all, to see that it does not break: it only has to be alive, and is not held to 30.
// `--slow`: the processor's own work that many times slower (Chrome's throttling).
// The page is drawn at a screen's own pace, 60 a second (`--hz 60`), as a person sees it. `--hz 0`: as fast as the card goes, to see how much
// is left over. `SHELFWORN_CARD` does not matter here.
import { parseArgs } from 'node:util'
import { openPage } from './browser.mjs'
import { pretendCollection } from './pretend.mjs'
import { DOUBLE, MORE, playScene, viewsOf } from './scenes.mjs'

const { values } = parseArgs({ options: { software: { type: 'boolean' }, slow: { type: 'string', default: '1' }, only: { type: 'string' }, n: { type: 'string', default: '300' }, hz: { type: 'string', default: '60' }, skin: { type: 'string' }, doubles: { type: 'string', default: '0' } } })
const SCREENS = {
  laptop: { view: { width: 1366, height: 768, scale: 1 } },
  'full-hd': { view: { width: 1536, height: 864, scale: 1.25 } }
}
/** Pictures a second below which it is not smooth. */
const LEAST = 30
if (values.only && !(values.only in SCREENS)) throw new Error(`--only takes one of ${Object.keys(SCREENS).join(', ')}`)
/** @type {string[]} */
const bad = []
for (const [name, { view }] of Object.entries(SCREENS)) {
  if (values.only && values.only !== name) continue
  const { page, close } = await openPage({ ...view, gpu: values.software ? false : 'integrated', collection: pretendCollection(Number(values.n), { doubleEvery: Number(values.doubles), art: Boolean(values.skin) }), query: values.skin ? `auto&skin=${values.skin}` : 'auto', hz: Number(values.hz) || undefined, more: Number(values.hz) ? [] : ['--disable-gpu-vsync', '--disable-frame-rate-limit'] })
  try {
    if (Number(values.slow) > 1) await (await page.createCDPSession()).send('Emulation.setCPUThrottlingRate', { rate: Number(values.slow) })
    await page.evaluate(() => /** @type {any} */ (window).cds.freeze(false))
    const first = await page.evaluate(async () => {
      const { cds } = /** @type {any} */ (window)
      while (!cds.shown()) await new Promise((resolve) => setTimeout(resolve, 20))
      return { card: cds.stage.card, light: cds.stage.modest, video: cds.video }
    })
    console.log(`${name}: ${first.card}`)
    console.log(`    the page chose ${first.light ? 'light drawing' : 'full drawing'}: ${JSON.stringify(first.video)}`)
    const views = await viewsOf(page)
    for (const scene of [...views, ...MORE, ...(Number(values.doubles) > 0 ? [DOUBLE] : [])]) {
      const f = await playScene(page, scene, views)
      const mean = 1000 / (f.all.reduce((a, b) => a + b, 0) / f.all.length)
      const sorted = [...f.all].sort((a, b) => b - a)
      const worst = sorted.slice(0, Math.max(1, Math.round(sorted.length / 100)))
      const slow = 1000 / (worst.reduce((a, b) => a + b, 0) / worst.length)
      const good = values.software || mean >= LEAST
      if (!good) bad.push(`${name} ${scene}`)
      console.log(`${good ? 'ok ' : 'BAD'} ${name.padEnd(8)} ${scene.padEnd(9)} ${mean.toFixed(0).padStart(4)} fps, worst 1% ${slow.toFixed(0).padStart(4)}, longest ${sorted[0].toFixed(0).padStart(4)} ms, quality ${f.level}`)
    }
  } finally {
    await close()
  }
}
console.log(bad.length ? `BELOW ${LEAST} FPS: ${bad.join('; ')}` : `every scene at ${LEAST} pictures a second or more${values.software ? ' (not asked of software drawing)' : ''}`)
process.exit(bad.length ? 1 : 0)
