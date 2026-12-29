// A phone page started again out of sight, with a made-up collection and software graphics.
import assert from 'node:assert/strict'
import { openPhone } from './made-phone.mjs'

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const { page, phone, port, wrong, close } = await openPhone({ discs: 20 })
try {
  await page.evaluateOnNewDocument(() => {
    let hidden = sessionStorage.getItem('start-hidden') === 'yes'
    Object.defineProperty(document, 'hidden', { get: () => hidden })
    Object.defineProperty(document, 'visibilityState', { get: () => hidden ? 'hidden' : 'visible' })
    window.showAgain = () => {
      hidden = false
      document.dispatchEvent(new Event('visibilitychange'))
    }
    const gl = WebGL2RenderingContext.prototype
    const getError = gl.getError
    window.drawErrors = []
    for (const name of ['drawArrays', 'drawElements', 'drawArraysInstanced', 'drawElementsInstanced']) {
      const draw = gl[name]
      gl[name] = function (...args) {
        draw.apply(this, args)
        const error = getError.call(this)
        if (error && !this.isContextLost()) window.drawErrors.push({ name, error, stack: new Error().stack })
      }
    }
  })
  await page.goto(`http://127.0.0.1:${port}/`)
  await page.waitForSelector('#music[open]')
  await page.tap('#choose')
  await page.waitForSelector('#folders input')
  await page.tap('#done')
  await page.waitForFunction(() => window.cds?.shown(), { timeout: 60000 })
  await page.evaluate(() => { window.cds.choose(0); sessionStorage.setItem('start-hidden', 'yes') })
  phone.returned = true
  await page.goto(`http://127.0.0.1:${port}/`)
  await wait(30000)
  await page.evaluate(() => { window.drawErrors.length = 0; window.showAgain() })
  await page.waitForFunction(() => window.cds?.begun && window.cds.shown(), { timeout: 60000 })
  await wait(5000)
  const found = await page.evaluate(() => ({ errors: window.drawErrors.slice(0, 5), size: [window.cds.stage.renderer.domElement.width, window.cds.stage.renderer.domElement.height] }))
  console.log(JSON.stringify(found))
  assert.deepEqual(found.errors, [], 'the graphics must accept each draw after a hidden start')
  assert.deepEqual(wrong, [])
} finally {
  await close()
}
