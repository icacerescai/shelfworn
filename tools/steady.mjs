// Whether the picture stays still in itself while it moves. A movement starts with light pictures, for the card to
// wake, and ends with whole ones: if they do not have each thing in the same place, what is seen through the plastic
// jumps aside in the middle of it. Both are drawn here of the same moment, and compared part by part. The discs are invented.
//
//   node tools/steady.mjs [--view skewed,floor,crate] [--most 2]     needs the card
//
// --most: pixels of a 4K screen that the most displaced tenth of the picture can be off by.
import { parseArgs } from 'node:util'
import { openPage } from './browser.mjs'
import { pretendCollection } from './pretend.mjs'

const { values } = parseArgs({ options: { view: { type: 'string', default: 'skewed,floor,crate' }, most: { type: 'string', default: '2' } } })
const MOST = Number(values.most)
const { page, close } = await openPage({ width: 1280, height: 720, scale: 3, gpu: true, collection: pretendCollection(40) })
let failed = false
try {
  for (const view of values.view.split(',')) {
    await page.evaluate((view) => {
      const { cds } = /** @type {any} */ (window)
      cds.freeze(false)
      cds.still({ view, since: 99, scroll: 13, goal: 13 })
    }, view)
    await page.waitForFunction(() => /** @type {any} */ (window).cds.ready(), { timeout: 60000 })
    await page.evaluate(() => /** @type {any} */ (window).cds.freeze(true))
    await new Promise((resolve) => setTimeout(resolve, 900)) // the next movement starts after a rest
    const { wasLight, off, parts } = await page.evaluate(() => {
      const { stage, zoom, render } = /** @type {any} */ (window).cds
      const gl = /** @type {WebGL2RenderingContext} */ (stage.renderer.getContext())
      const [W, H] = [gl.drawingBufferWidth, gl.drawingBufferHeight]
      const own = 3840 / W // the screen's pixels in one of these
      const [w, h] = [Math.round(W * 0.4), Math.round(H * 0.5)]
      const colours = new Uint8Array(w * h * 4)
      /** The light of the middle of the picture, with everything moved aside by some of these pixels. */
      const look = (/** @type {number} */ x) => {
        zoom.x = (2 * x) / W
        render()
        gl.bindFramebuffer(gl.FRAMEBUFFER, null)
        gl.readPixels(Math.round(W * 0.3), Math.round(H * 0.25), w, h, gl.RGBA, gl.UNSIGNED_BYTE, colours)
        stage.renderer.resetState()
        return Float32Array.from({ length: w * h }, (_, i) => colours[i * 4] * 0.21 + colours[i * 4 + 1] * 0.72 + colours[i * 4 + 2] * 0.07)
      }

      // The first picture of a movement is light, and the next with nothing moved is whole.
      const { draw } = stage
      stage.draw = (/** @type {any} */ cases, /** @type {any} */ seen, /** @type {any} */ turned) => draw(cases, { ...seen, live: true }, turned)
      const light = look(8)
      const wasLight = stage.light()
      const whole = look(8)
      stage.draw = draw
      const [SIDE, FAR] = [32, 9]
      /** @type {number[]} */
      const moved = []
      for (let y = FAR; y + SIDE + FAR < h; y += SIDE) for (let x = FAR; x + SIDE + FAR < w; x += SIDE) {
        const apart = (/** @type {number} */ dx, /** @type {number} */ dy) => {
          let sum = 0
          for (let j = 0; j < SIDE; j += 2) for (let i = 0; i < SIDE; i += 2) sum += Math.abs(light[(y + j) * w + x + i] - whole[(y + j + dy) * w + x + i + dx])
          return sum
        }
        let [least, best, worst] = [Infinity, 0, 0]
        for (let dy = -FAR + 1; dy < FAR; dy++) for (let dx = -FAR + 1; dx < FAR; dx++) {
          const now = apart(dx, dy)
          if (now < least) [least, best] = [now, Math.hypot(dx, dy)]
          worst = Math.max(worst, now)
        }
        // Where there is nothing to tell one place from another, nothing is said.
        const corner = Math.min(apart(3, 0), apart(0, 3), apart(3, 3), apart(3, -3))
        if (worst > SIDE * SIDE && corner > least * 2 + 400) moved.push(apart(0, 0) < least * 1.15 ? 0 : best * own)
      }
      moved.sort((a, b) => a - b)

      zoom.x = 0
      return { wasLight, off: moved[Math.floor(moved.length * 0.9)] ?? Infinity, parts: moved.length }
    })
    if (!wasLight) throw new Error('The first picture of a movement was not light: there is nothing to compare')
    const good = off <= MOST && parts > 20
    failed ||= !good
    console.log(`${good ? 'ok ' : 'BAD'} ${view.padEnd(8)} light and whole, the most displaced tenth of ${parts} parts: ${off.toFixed(1)} pixels`)
  }
} finally {
  await close()
}
process.exitCode = failed ? 1 : 0
