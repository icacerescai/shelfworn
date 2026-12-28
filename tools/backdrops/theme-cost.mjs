// node tools/backdrops/theme-cost.mjs [--card fast|integrated] [--size 1920x1080] [--rounds 24]: what a picture of the light page costs beside the
// black one. Both are open in the same browser and draw a few pictures each in turns, so what else the PC is doing falls on both alike.
import { parseArgs } from 'node:util'
import { goTo, openBoth } from './app.mjs'

const { values } = parseArgs({ options: { card: { type: 'string', default: 'fast' }, size: { type: 'string', default: '1920x1080' }, rounds: { type: 'string', default: '24' } } })
const [width, height] = values.size.split('x').map(Number)
const { page, close } = await openBoth({ gpu: values.card === 'integrated' ? 'integrated' : true, query: 'full&sharp=1', width, height })
try {
  const address = page.url()
  /** @type {Record<string, import('puppeteer-core').Page>} */
  const pages = { black: page }
  for (const [name, more] of [['cream', '&theme=light'], ['tray', '&theme=light&glass=tray'], ['day', '&theme=light']]) {
    const one = pages[name] = await page.browser().newPage()
    await one.setViewport({ width, height })
    await one.evaluateOnNewDocument(() => { try { sessionStorage.setItem('signed', '1') } catch { /* the blank page has none */ } })
    await one.goto(address + more)
    await one.waitForFunction(() => /** @type {any} */ (window).cds?.begun && /** @type {any} */ (window).cds.comics?.items.length, { timeout: 40000 })
  }
  for (const [name, one] of Object.entries(pages)) {
    await one.bringToFront()
    await one.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }])
    await goTo(one, { medium: 'music', view: 'skewed', at: 6, backdrop: name === 'day' ? 'day' : null })
    await one.evaluate(() => /** @type {any} */ (window).cds.freeze(true))
  }
  const draw = (/** @type {import('puppeteer-core').Page} */ one) => one.evaluate(() => {
    const { cds } = /** @type {any} */ (window)
    const gl = cds.stage.renderer.getContext()
    const pixel = new Uint8Array(4)
    return Array.from({ length: 6 }, (_, i) => {
      const at = 6 + i / 60
      const began = performance.now()
      cds.still({ view: 'skewed', since: 99, scroll: at, goal: at })
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel)
      return performance.now() - began
    }).slice(1)
  })
  const names = Object.keys(pages)
  /** @type {Record<string, number[]>} */
  const took = Object.fromEntries(names.map((name) => [name, []]))
  for (let n = 0; n < Number(values.rounds); n++) for (let k = 0; k < names.length; k++) {
    const name = names[(k + n) % names.length]
    took[name].push(...await draw(pages[name]))
  }
  const at = (/** @type {number[]} */ list, /** @type {number} */ share) => [...list].sort((a, b) => a - b)[Math.floor(list.length * share)]
  console.log(`${await page.evaluate(() => { const gl = /** @type {any} */ (window).cds.stage.renderer.getContext(); return gl.getParameter(gl.getExtension('WEBGL_debug_renderer_info').UNMASKED_RENDERER_WEBGL) })}, ${values.size}`)
  for (const name of names) console.log(`${name.padEnd(6)} the fastest tenth ${at(took[name], 0.1).toFixed(2)} ms, half of them under ${at(took[name], 0.5).toFixed(2)}, nine of ten under ${at(took[name], 0.9).toFixed(2)}`)
} finally {
  await close()
}
process.exit()
