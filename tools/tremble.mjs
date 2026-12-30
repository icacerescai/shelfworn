// Whether what moves trembles. A fast run along the row and a fast zoom are drawn picture by picture, each beside
// the mean of nine of the same moment a third of a pixel apart, which is how it would be with no grain at all. What a
// picture gets wrong and the next does not is seen as a tremble: that is measured, in pieces of six by six pixels.
// The discs are invented and nothing is timed: the card can be busy.
//
//   node tools/tremble.mjs [--view crate] [--integrated] [--level 1] [--most 12]     needs the card
//
// --most: how much one piece in a thousand may change by mistake from one picture to the next, of 255.
import { parseArgs } from 'node:util'
import { VIEWS } from '../src/views/index.js'
import { openPage } from './browser.mjs'
import { pretendCollection } from './pretend.mjs'

const { values } = parseArgs({ options: { view: { type: 'string', default: VIEWS.map((v) => v.id).join() }, integrated: { type: 'boolean' }, level: { type: 'string', default: '1' }, most: { type: 'string', default: '12' } } })
const { page, close } = await openPage({ width: 1536, height: 864, scale: 1.25, gpu: values.integrated ? 'integrated' : true, query: values.integrated ? 'auto' : '', collection: pretendCollection(40) })
let failed = false
try {
  for (const view of values.view.split(',')) {
    await page.evaluate((view) => {
      const { cds } = /** @type {any} */ (window)
      cds.freeze(false)
      cds.still({ view, since: 99, scroll: 13, goal: 13 })
    }, view)
    await page.waitForFunction(() => /** @type {any} */ (window).cds.ready(), { timeout: 60000 })
    const { size, seen } = await page.evaluate(async (level) => {
      const { cds } = /** @type {any} */ (window)
      const { stage, zoom, state } = cds
      const { LEVELS, LIGHT } = await import(/** @type {any} */ ('/src/quality.js'))
      const gl = /** @type {WebGL2RenderingContext} */ (stage.renderer.getContext())
      cds.freeze(true)
      stage.resize((stage.modest ? LIGHT : LEVELS)[level])
      const { draw } = stage
      stage.draw = (/** @type {any} */ cases, /** @type {any} */ how, /** @type {any} */ turned) => draw(cases, { ...how, live: false }, turned)
      const [W, H, SIDE, APART] = [gl.drawingBufferWidth, gl.drawingBufferHeight, 6, 3]
      const [w, h] = [Math.floor(W / SIDE), Math.floor(H / SIDE)]
      const colours = new Uint8Array(W * H * 4)
      /** Adds the light of each piece of the picture as it is now. @param {Float32Array} to */
      const look = (to) => {
        cds.render()
        gl.bindFramebuffer(gl.FRAMEBUFFER, null)
        gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, colours)
        stage.renderer.resetState()
        for (let y = 0; y < h * SIDE; y++) for (let x = 0; x < w * SIDE; x++) {
          const i = (y * W + x) * 4
          to[Math.floor(y / SIDE) * w + Math.floor(x / SIDE)] += (colours[i] * 0.21 + colours[i + 1] * 0.72 + colours[i + 2] * 0.07) / SIDE ** 2
        }
        return to
      }
      /** @param {string} name @param {(i: number) => void} move */
      const path = (name, move) => {
        /** @type {Float32Array | null} */
        let was = null
        /** @type {number[]} */
        const changes = []
        for (let i = 0; i < 9; i++) {
          move(i)
          const { x, y } = zoom
          const is = look(new Float32Array(w * h))
          const mean = new Float32Array(w * h)
          for (let k = 0; k < APART ** 2; k++) {
            zoom.x = x + (((k % APART) - 1) / APART) * (2 / stage.size.x)
            zoom.y = y + ((Math.floor(k / APART) - 1) / APART) * (2 / stage.size.y)
            look(mean)
          }
          Object.assign(zoom, { x, y })
          const wrong = is.map((v, j) => v - mean[j] / APART ** 2)
          if (was) for (let j = 0; j < wrong.length; j++) changes.push(Math.abs(wrong[j] - was[j]))
          was = wrong
        }
        changes.sort((a, b) => a - b)
        return { name, change: changes[Math.floor(changes.length * 0.999)], most: changes[changes.length - 1] }
      }
      const seen = [0.1, 0.35].map((places) => path(`run, ${places} of a place a picture`, (i) => (state.scroll = state.goal = 13 + i * places)))
      state.scroll = state.goal = 13
      seen.push(path('zoom', (i) => (zoom.z = 1 + i * 0.12)))
      Object.assign(zoom, { z: 1, x: 0, y: 0 })
      stage.draw = draw
      return { size: `${stage.size.x}x${stage.size.y}`, seen }
    }, Number(values.level))
    for (const { name, change, most } of seen) {
      const good = change <= Number(values.most)
      failed ||= !good
      console.log(`${good ? 'ok ' : 'BAD'} ${view.padEnd(8)} ${name.padEnd(30)} one piece in a thousand changes ${change.toFixed(1)} by mistake, the worst ${most.toFixed(0)}; ${size}`)
    }
  }
} finally {
  await close()
}
process.exitCode = failed ? 1 : 0
