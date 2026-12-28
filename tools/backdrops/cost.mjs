// node tools/backdrops/cost.mjs [pc|phone] [--card fast|integrated] [--pairs 60]: what each backdrop costs beside plain black: the time of a
// whole picture, drawn and waited for (as tools/measure.mjs does), while the shelf moves. One picture over black, one over the
// backdrop, and so on, so what else the PC is doing falls on both alike. One of them is less than the noise: it is also drawn
// MANY times in the same picture, and what that adds is shared among them. `nothing` goes the same way with no backdrop: that is the noise.
import { parseArgs } from 'node:util'
import { BACKDROPS } from '../../src/backdrop.js'
import { goTo, openBoth } from './app.mjs'

const { values, positionals } = parseArgs({ allowPositionals: true, options: { card: { type: 'string', default: 'fast' }, pairs: { type: 'string', default: '60' } } })
const phone = positionals.includes('phone')
const { page, close } = await openBoth({ phone, gpu: values.card === 'integrated' ? 'integrated' : true, query: 'sharp=1' })
try {
  // With less motion each one is there at once: what is timed is the picture, the same either way.
  await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }])
  await goTo(page, { medium: 'music', view: 'skewed', at: 6, backdrop: null })
  // Each once, so that all is on the card.
  for (const how of BACKDROPS) await goTo(page, { medium: 'music', view: 'skewed', at: 6, backdrop: how })
  const said = await page.evaluate(async (hows, pairs) => {
    const { cds } = /** @type {any} */ (window)
    const MANY = 20
    const gl = cds.stage.renderer.getContext()
    const pixel = new Uint8Array(4)
    const wait = (/** @type {number} */ ms) => new Promise((resolve) => setTimeout(resolve, ms))
    const middle = (/** @type {number[]} */ list) => [...list].sort((a, b) => a - b)[list.length >> 1]
    /** @type {Record<string, { black: number, one: number, added: number, each: number, script: number }>} */
    const out = {}
    for (const how of hows) {
      cds.freeze(false)
      cds.backdrop.set(how === 'nothing' ? null : how)
      const from = performance.now()
      while (!cds.backdrop.settled() && performance.now() - from < 6000) await wait(30)
      cds.freeze(true)
      await wait(60)
      const scene = cds.backdrop.scene()
      const mesh = scene?.children[0]
      let i = 0
      const picture = (/** @type {number} */ times) => {
        if (scene) {
          while (scene.children.length > Math.max(1, times)) scene.remove(scene.children[scene.children.length - 1])
          while (scene.children.length < times) scene.add(mesh.clone())
        }
        cds.stage.behind(times ? scene : null)
        const at = 6 + (i++ % 10) / 100
        const began = performance.now()
        cds.still({ view: 'skewed', since: 99, scroll: at, goal: at })
        gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel)
        return performance.now() - began
      }
      for (const times of [0, 1, MANY, 0, 1, MANY]) picture(times)
      /** @type {number[][]} */
      const [black, one, many, script] = [[], [], [], []]
      for (let n = 0; n < pairs; n++) {
        // Who goes first changes too.
        for (const times of n % 2 ? [0, 1, MANY] : [MANY, 1, 0]) (times === 0 ? black : times === 1 ? one : many).push(picture(times))
        const began = performance.now()
        for (let k = 0; k < 20; k++) cds.backdrop.look(1 / 60)
        script.push((performance.now() - began) / 20)
        if (n % 4 === 3) await wait(0)
      }
      picture(1)
      out[how] = { black: middle(black), one: middle(one), added: middle(one.map((v, n) => v - black[n])), each: middle(many.map((v, n) => v - black[n])) / MANY, script: middle(script) }
    }
    const card = gl.getExtension('WEBGL_debug_renderer_info')
    return { out, card: gl.getParameter(card.UNMASKED_RENDERER_WEBGL), size: [cds.stage.size.x, cds.stage.size.y], samples: cds.stage.videoState().samples, cases: cds.stage.drawn() }
  }, ['nothing', ...BACKDROPS], Number(values.pairs))
  console.log(`${said.card}\n${said.size.join('x')}, ${said.samples} samples, ${said.cases} cases`)
  for (const [how, m] of Object.entries(said.out)) console.log(`${how.padEnd(8)} black ${m.black.toFixed(2)} ms, with it ${m.one.toFixed(2)}, picture by picture ${m.added.toFixed(2)}; its own cost, from twenty of them: ${m.each.toFixed(3)} ms, and ${(m.script * 1000).toFixed(0)} microseconds of script`)
} finally {
  await close()
}
process.exit()
