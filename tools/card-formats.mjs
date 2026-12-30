// The colour formats the shelf is drawn in on a PowerVR, for each video preset, still and moving, on a telephone's page in a hidden browser.
// It gets RGBA16F always, as in the light one it may draw the cases red. What every other card gets is in test/stage.test.mjs.
//
//   node tools/card-formats.mjs
import assert from 'node:assert/strict'
import { openPhone } from './made-phone.mjs'
import { SEE } from './folders.mjs'

const CARD = 'ANGLE (Imagination Technologies, PowerVR Rogue GE8320, OpenGL ES 3.2)'
const { page, port, wrong: said, close } = await openPhone({ discs: 6 })
try {
  await page.setViewport({ width: 240, height: 480, deviceScaleFactor: 1, isMobile: true, hasTouch: true })
  await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'no-preference' }])
  await page.evaluateOnNewDocument((card) => {
    const w = /** @type {any} */ (window)
    const P = /** @type {any} */ (WebGL2RenderingContext.prototype)
    const NAMES = /** @type {Record<number, string>} */ ({ [P.R11F_G11F_B10F]: 'R11F_G11F_B10F', [P.RGBA16F]: 'RGBA16F', [P.RGBA8]: 'RGBA8', [P.RG16F]: 'RG16F' })
    const { getParameter } = P
    P.getParameter = function (/** @type {number} */ what) { return what === 0x9246 ? card : getParameter.call(this, what) }
    /** What each buffer and texture was made as, and what each framebuffer draws on. */
    const made = new Map(), on = new Map()
    /** @type {any} */ let buffer = null
    /** @type {any} */ let frame = null
    const before = (/** @type {string} */ name, /** @type {(gl: any, a: any[]) => void} */ act) => {
      const was = P[name]
      P[name] = function (/** @type {any[]} */ ...a) { act(this, a); return was.apply(this, a) }
    }
    before('bindRenderbuffer', (_gl, [, b]) => (buffer = b))
    before('renderbufferStorageMultisample', (_gl, [, , format]) => NAMES[format] && made.set(buffer, NAMES[format]))
    for (const name of ['texStorage2D', 'texImage2D']) before(name, (gl, [target, , format]) => target === gl.TEXTURE_2D && made.set(gl.getParameter(gl.TEXTURE_BINDING_2D), NAMES[format] ?? String(format)))
    before('bindFramebuffer', (gl, [target, f]) => target !== gl.READ_FRAMEBUFFER && (frame = f))
    before('framebufferRenderbuffer', (gl, [, at, , b]) => at === gl.COLOR_ATTACHMENT0 && on.set(frame, b))
    before('framebufferTexture2D', (gl, [, at, , t]) => at === gl.COLOR_ATTACHMENT0 && on.set(frame, t))
    w.drawnIn = new Set()
    const note = () => { const format = made.get(on.get(frame)); if (format) w.drawnIn.add(format) }
    for (const name of ['drawElements', 'drawArrays', 'blitFramebuffer']) before(name, note)
  }, CARD)
  await page.goto(`http://127.0.0.1:${port}/`)
  await page.waitForSelector('#music[open]')
  await page.tap('#choose')
  await page.waitForSelector(SEE, { timeout: 90000 })
  await page.tap('#done')
  await page.waitForFunction(() => /** @type {any} */ (window).cds?.shown(), { timeout: 60000 })
  for (const preset of ['low', 'medium', 'high']) {
    const [rest, moves] = await page.evaluate(async (preset) => {
      const { cds, drawnIn } = /** @type {any} */ (window)
      cds.videoPage.choose(preset)
      const pause = (/** @type {number} */ ms) => new Promise((resolve) => setTimeout(resolve, ms))
      const formats = () => [...drawnIn].filter((format) => format !== 'RGBA8').sort().join('+')
      cds.freeze(true)
      cds.state.scroll = cds.state.goal
      cds.render()
      drawnIn.clear()
      cds.render()
      const rest = formats()
      await pause(800) // after this long the card may be asleep
      // The page's own loop, as only that says that something moves.
      drawnIn.clear()
      cds.state.goal += 3
      cds.freeze(false)
      for (let i = 0; i < 400 && !formats(); i++) await pause(25)
      await pause(250)
      return [rest, formats()]
    }, preset)
    assert.deepEqual([rest, moves], ['RGBA16F', 'RGBA16F'], `${preset}, still and moving`)
    console.log(`ok  ${preset}: ${rest} still, ${moves} moving`)
  }
  assert.deepEqual(said, [], 'the page complained')
} finally {
  await close()
}
process.exit()
