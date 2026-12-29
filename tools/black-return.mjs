// A phone page started again out of sight, with a made-up collection and software graphics.
import assert from 'node:assert/strict'
import { openPhone } from './made-phone.mjs'

const wait = (/** @type {number} */ ms) => new Promise((resolve) => setTimeout(resolve, ms))
const { page, phone, port, wrong, close } = await openPhone({ discs: 20 })
try {
  await page.evaluateOnNewDocument(() => {
    let hidden = sessionStorage.getItem('start-hidden') === 'yes'
    Object.defineProperty(document, 'hidden', { get: () => hidden })
    Object.defineProperty(document, 'visibilityState', { get: () => hidden ? 'hidden' : 'visible' })
    const w = /** @type {any} */ (window)
    w.showAgain = () => {
      hidden = false
      document.dispatchEvent(new Event('visibilitychange'))
    }
    const gl = /** @type {any} */ (WebGL2RenderingContext.prototype)
    const getError = gl.getError
    w.drawErrors = []
    for (const name of ['drawArrays', 'drawElements', 'drawArraysInstanced', 'drawElementsInstanced']) {
      const draw = gl[name]
      gl[name] = /** @this {WebGL2RenderingContext} */ function (/** @type {any[]} */ ...args) {
        draw.apply(this, args)
        const error = getError.call(this)
        if (error && !this.isContextLost()) w.drawErrors.push({ name, error, stack: new Error().stack })
      }
    }
  })
  await page.goto(`http://127.0.0.1:${port}/`)
  await page.waitForSelector('#music[open]')
  await page.tap('#choose')
  await page.waitForSelector('#folders input')
  await page.tap('#done')
  await page.waitForFunction(() => /** @type {any} */ (window).cds?.shown(), { timeout: 60000 })
  await page.evaluate(() => { /** @type {any} */ (window).cds.choose(0); sessionStorage.setItem('start-hidden', 'yes') })
  phone.returned = true
  await page.goto(`http://127.0.0.1:${port}/`)
  await wait(30000)
  await page.evaluate(() => { const w = /** @type {any} */ (window); w.drawErrors.length = 0; w.showAgain() })
  await page.waitForFunction(() => { const w = /** @type {any} */ (window); return w.cds?.begun && w.cds.shown() }, { timeout: 60000 })
  await wait(5000)
  const found = await page.evaluate(() => { const w = /** @type {any} */ (window); return { errors: w.drawErrors.slice(0, 5), size: [w.cds.stage.renderer.domElement.width, w.cds.stage.renderer.domElement.height] } })
  console.log(JSON.stringify(found))
  assert.deepEqual(found.errors, [], 'the graphics must accept each draw after a hidden start')
  assert.deepEqual(wrong, [])
} finally {
  await close()
}
