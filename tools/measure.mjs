// Measures the real cost on the graphics card: milliseconds a frame in each view, and card memory.
//
//   node tools/measure.mjs [--size 1920x1080] [--n 20|all] [--sharp 1.25] [--frames 40]
//
// Each frame is drawn and then waited for (a one-pixel read), so the time is the whole work of the
// processor and the card, not how fast the screen refreshes. Memory is the card's own count, with
// and without the page: other programs move it too, so it is read close together.
import { parseArgs } from 'node:util'
import { openPage } from './browser.mjs'
import { cardMemory } from './card.mjs'

const { values } = parseArgs({ options: { size: { type: 'string', default: '1920x1080' }, n: { type: 'string', default: '20' }, sharp: { type: 'string', default: '1.25' }, frames: { type: 'string', default: '25' } } })
const [width, height] = values.size.split('x').map(Number)
const empty = cardMemory()
const { page, close } = await openPage({ width, height, gpu: true, query: `n=${values.n}&sharp=${values.sharp}` })
try {
  const info = await page.evaluate(() => {
    const { stage } = /** @type {any} */ (window).cds
    const gl = stage.renderer.getContext()
    return { card: gl.getParameter(gl.getExtension('WEBGL_debug_renderer_info').UNMASKED_RENDERER_WEBGL), size: [stage.size.x, stage.size.y], albums: /** @type {any} */ (window).cds.albums.length }
  })
  console.log(`${info.card}\n${info.albums} albums, ${values.size}, drawn at ${info.size.join('x')} with 8 samples`)
  /** @type {Record<string, any>} */
  const states = { skewed: { view: 'skewed' }, wave: { view: 'wave' }, shelf: { view: 'shelf' }, 'one open': { open: 1 } }
  for (const [name, s] of Object.entries(states)) {
    const result = await page.evaluate(async (s, frames) => {
      const { cds } = /** @type {any} */ (window)
      const chosen = s.open ? { album: cds.albums[0], print: null, yaw: 0, pitch: 0, dyaw: 0, dpitch: 0, open: 1, opening: true } : null
      const put = (/** @type {number} */ scroll) => cds.still({ view: s.view ?? 'skewed', since: 99, scroll, goal: scroll, chosen })
      put(0)
      while (!cds.ready()) await new Promise((resolve) => setTimeout(resolve, 50))
      const gl = cds.stage.renderer.getContext()
      const pixel = new Uint8Array(4)
      /** @type {number[][]} */
      const times = []
      for (let i = 0; i < frames + 5; i++) {
        const from = performance.now()
        put((i % 10) / 100)
        const sent = performance.now()
        gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel)
        if (i >= 5) times.push([performance.now() - from, sent - from])
        await new Promise((resolve) => setTimeout(resolve, 0))
      }
      const at = (/** @type {number} */ k, /** @type {number} */ q) => times.map((t) => t[k]).sort((a, b) => a - b)[Math.floor(times.length * q)]
      return { median: at(0, 0.5), slow: at(0, 0.95), script: at(1, 0.5), cases: cds.stage.drawn(), calls: cds.stage.renderer.info.render.calls, triangles: cds.stage.renderer.info.render.triangles, textures: cds.stage.renderer.info.memory.textures }
    }, s, Number(values.frames))
    console.log(`${name.padEnd(9)} ${result.median.toFixed(1)} ms (95%: ${result.slow.toFixed(1)}; script ${result.script.toFixed(1)})  ${result.cases} cases, ${result.calls} calls, ${(result.triangles / 1e6).toFixed(2)} M triangles, ${result.textures} textures`)
  }
  const before = cardMemory()
  await page.evaluate(async () => {
    const { cds } = /** @type {any} */ (window)
    cds.freeze(false)
    cds.still({ view: 'skewed', since: 99, scroll: 0, goal: 0, chosen: null })
    for (let i = 0; i < 8; i++) window.dispatchEvent(new KeyboardEvent('keydown', { key: '+' }))
    await new Promise((resolve) => setTimeout(resolve, 5000))
  })
  const close4 = cardMemory()
  const count = await page.evaluate(() => /** @type {any} */ (window).cds.near.size)
  await page.evaluate(async () => {
    window.dispatchEvent(new KeyboardEvent('keydown', { key: '0' }))
    await new Promise((resolve) => setTimeout(resolve, 2500))
  })
  console.log(`zoomed in: ${close4 - before} MB more for ${count} cases; back to normal: ${cardMemory() - before} MB more`)
  console.log(`card memory: ${cardMemory()} MB in use, ${empty} MB before opening`)
} finally {
  await close()
}
process.exit()
