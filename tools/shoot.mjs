// Takes still pictures of the page in named moments, in a browser nobody sees.
//
//   node tools/shoot.mjs [--gpu] [--size 1302x882] [--n 20] moment...
//   --pretend: with the made-up collection (nobody's covers) and, every 4th album from the third on, a case of two discs; --skin classic|translucent; --dir: where the pictures go
//
// Without --gpu the pictures are drawn by the processor (slow, and the same), so it can run while
// the graphics card is busy. They go to shots/, which git ignores: with SHELFWORN_MUSIC they show somebody's covers.
import { mkdir } from 'node:fs/promises'
import { parseArgs } from 'node:util'
import { openPage } from './browser.mjs'
import { pretendCollection } from './pretend.mjs'

/** Seconds after the view starts coming in; `open`, `yaw` and `pitch` are for the case close up. */
/** @type {Record<string, { view?: string, t?: number, scroll?: number, open?: number, yaw?: number, pitch?: number }>} */
const MOMENTS = {
  skewed: { view: 'skewed' }, wave: { view: 'wave' }, shelf: { view: 'shelf' }, arc: { view: 'arc' }, crate: { view: 'crate' }, 'crate-moved': { view: 'crate', scroll: 0.5 }, 'crate-in': { view: 'crate', t: 0.3 },
  floor: { view: 'floor' }, 'floor-moved': { view: 'floor', scroll: 0.5 }, 'floor-in': { view: 'floor', t: 0.2 },
  'skewed-in': { view: 'skewed', t: 0.28 }, 'wave-in': { view: 'wave', t: 0.36 }, 'shelf-in': { view: 'shelf', t: 0.28 }, 'arc-in': { view: 'arc', t: 0.28 },
  'wave-moved': { view: 'wave', scroll: -2.5 },
  close: { open: 0 }, opening: { open: 0.42 }, open: { open: 1 }, turned: { open: 1, yaw: -0.72, pitch: 0.62 }, edge: { open: 1, yaw: 1.5 }, back: { open: 1, yaw: 3.72, pitch: 0.12 }, 'back-flat': { open: 1, yaw: 2.9, pitch: 0.05 }
}

const { values, positionals } = parseArgs({ allowPositionals: true, options: { gpu: { type: 'boolean' }, size: { type: 'string', default: '1302x882' }, n: { type: 'string', default: '20' }, order: { type: 'string', default: 'artist' }, guides: { type: 'boolean' }, sharp: { type: 'string', default: '1.25' }, album: { type: 'string', default: '0' }, scale: { type: 'string', default: '2' }, playing: { type: 'string' }, track: { type: 'string', default: '1' }, as: { type: 'string' }, pretend: { type: 'boolean' }, skin: { type: 'string' }, dir: { type: 'string', default: 'shots' } } })
const [width, height] = values.size.split('x').map(Number)
await mkdir(values.dir, { recursive: true })
const { page, close } = await openPage({ width, height, gpu: Boolean(values.gpu), scale: Number(values.scale), query: `n=${values.n}&sharp=${values.sharp}${values.skin ? `&skin=${values.skin}` : ''}`, ...(values.pretend ? { collection: pretendCollection(Number(values.n), { doubleEvery: 4, art: true }) } : {}) })
try {
  await page.evaluate((order, guides) => {
    const { cds } = /** @type {any} */ (window)
    for (let i = 0; i < 3 && cds.rows.by() !== order; i++) cds.nextOrder()
    document.getElementById('note')?.classList.remove('on')
    cds.guides.on = guides
  }, values.order, Boolean(values.guides))
  for (const name of positionals.length ? positionals : Object.keys(MOMENTS)) {
    const m = MOMENTS[name]
    if (!m) throw new Error(`Unknown moment ${name}; there are ${Object.keys(MOMENTS).join(', ')}`)
    await page.evaluate((m, album) => {
      const { cds } = /** @type {any} */ (window)
      cds.still({ view: m.view ?? 'skewed', since: m.t ?? 99, scroll: m.scroll ?? album, goal: m.scroll ?? album })
    }, m, Number(values.album))
    await page.waitForFunction(() => /** @type {any} */ (window).cds.ready(), { timeout: 60000 })
    if (!m.view) await page.evaluate(async (m, album) => {
      const { cds } = /** @type {any} */ (window)
      await cds.bringClose(cds.albums[album], { yaw: m.yaw ?? 0, pitch: m.pitch ?? 0, open: m.open, opening: m.open === 1 })
    }, m, Number(values.album))
    // `--playing 0 --track 3`: as far as the picture knows that track sounds, and its disc is well under way.
    if (values.playing) await page.evaluate(async (i, track) => {
      const { cds } = /** @type {any} */ (window)
      const { id } = cds.albums[i]
      const tracks = await (await fetch(`/api/tracks/${id}`)).json()
      Object.assign(cds.now, { playing: true, albumId: id, trackId: tracks[track - 1].id })
      for (let k = 0; k < 120; k++) (cds.turn(0.05), !cds.state.chosen || cds.step(0.05))
    }, Number(values.playing), Number(values.track))
    await page.evaluate(() => (document.body.classList.remove('quiet'), /** @type {any} */ (window).cds.still({})))
    await page.waitForFunction(() => document.getAnimations().length === 0) // the fade of the buttons and the texts
    await page.screenshot({ path: `${values.dir}/${values.as ?? name}.png` })
    console.log(`${values.dir}/${values.as ?? name}.png`)
  }
} finally {
  await close()
}
process.exit()
