// While only a disc turns, the page draws again just that part of the picture. This checks that the
// result is the picture it would have drawn whole, and times both.
//
//   node tools/same.mjs [--gpu]
import assert from 'node:assert/strict'
import { parseArgs } from 'node:util'
import { openPage } from './browser.mjs'

const { values } = parseArgs({ options: { gpu: { type: 'boolean' } } })
const { page, close } = await openPage({ width: 1302, height: 882, gpu: Boolean(values.gpu), query: 'n=20' })
try {
  for (const view of ['skewed', 'wave', 'shelf', 'crate', 'close', 'open']) {
    const near = view === 'close' || view === 'open'
    await page.evaluate((view) => /** @type {any} */ (window).cds.still({ view, since: 99 }), near ? 'crate' : view)
    await page.waitForFunction(() => /** @type {any} */ (window).cds.ready(), { timeout: 60000 })
    const out = await page.evaluate((near, open) => {
      const { cds } = /** @type {any} */ (window)
      const album = cds.albums[0]
      cds.still({ chosen: near ? { album, print: null, yaw: 0.3, pitch: 0.1, dyaw: 0, dpitch: 0, open, opening: open === 1 } : null })
      Object.assign(cds.now, { playing: true, albumId: album.id })
      for (let k = 0; k < 120; k++) cds.turn(0.05)
      const gl = cds.stage.renderer.getContext()
      const [w, h] = [gl.drawingBufferWidth, gl.drawingBufferHeight]
      const read = () => {
        const px = new Uint8Array(w * h * 4)
        gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px)
        return px
      }
      const one = new Uint8Array(4)
      const time = (/** @type {boolean} */ part) => {
        const from = performance.now()
        for (let k = 0; k < 30; k++) (cds.turn(0.01), cds.render(part), gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, one))
        return (performance.now() - from) / 30
      }
      const whole = time(false)
      const part = time(true)
      const a = read()
      const drawn = cds.stage.drawn()
      cds.render(false)
      const b = read()
      let [worst, different] = [0, 0]
      for (let i = 0; i < a.length; i++) {
        const d = Math.abs(a[i] - b[i])
        worst = Math.max(worst, d)
        if (d > 2) different++
      }
      return { whole, part, drawn, worst, different }
    }, near, view === 'open' ? 1 : 0)
    console.log(`${view.padEnd(7)} whole ${out.whole.toFixed(1)} ms, part ${out.part.toFixed(1)} ms, cases drawn ${out.drawn}, worst difference ${out.worst}/255, values off by more than 2: ${out.different}`)
    assert.ok(out.different < 200, `${view}: the part does not match the whole`)
  }
} finally {
  await close()
}
process.exit()
