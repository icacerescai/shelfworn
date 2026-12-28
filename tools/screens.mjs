// What happens when the window goes from one screen to another, is stretched, or loses the graphics
// card: no long stall, no memory left behind, the same picture after, and the music goes on.
//
//   node tools/screens.mjs [--gpu]
import assert from 'node:assert/strict'
import { parseArgs } from 'node:util'
import { openPage } from './browser.mjs'
import { browserMemory, driverErrors } from './card.mjs'

const { values } = parseArgs({ options: { gpu: { type: 'boolean' } } })
const gpu = Boolean(values.gpu)
const began = new Date()
// Without the card, small: this is about what happens, not about how fast.
const [laptop, tv] = gpu ? [{ width: 1536, height: 864, deviceScaleFactor: 1.25 }, { width: 1280, height: 720, deviceScaleFactor: 3 }] : [{ width: 480, height: 270, deviceScaleFactor: 1 }, { width: 400, height: 225, deviceScaleFactor: 1.5 }]
const { page, close, pid } = await openPage({ ...laptop, scale: laptop.deviceScaleFactor, gpu, query: gpu ? 'n=20' : 'n=20&sharp=1.25' })
const wait = (/** @type {number} */ ms) => new Promise((resolve) => setTimeout(resolve, ms))
const step = (/** @type {string} */ text) => console.log(`ok  ${text}`)
try {
  await page.evaluate(() => {
    const { cds } = /** @type {any} */ (window)
    const gl = cds.stage.renderer.getContext()
    const make = gl.renderbufferStorageMultisample.bind(gl)
    Object.assign(window, { built: 0 })
    // Two kinds of buffer, for the whole pictures and for the light ones.
    gl.renderbufferStorageMultisample = (/** @type {any[]} */ ...a) => ((/** @type {any} */ (window).built += 0.25), make(...a))
    cds.freeze(false)
  })
  await page.waitForFunction(() => /** @type {any} */ (window).cds.ready(), { timeout: 60000 })
  await page.evaluate(async () => {
    const { player, albums } = /** @type {any} */ (window).cds
    await player.play(albums[0].id)
  })
  await page.waitForFunction(() => /** @type {any} */ (window).cds.now.playing, { timeout: 20000 })
  const built = () => page.evaluate(() => /** @type {any} */ (window).built)
  const size = () => page.evaluate(() => {
    const { stage } = /** @type {any} */ (window).cds
    const c = stage.renderer.domElement
    return { drawn: [c.width, c.height], shape: innerWidth / innerHeight, many: stage.size.x / stage.size.y }
  })

  const before = await built()
  if (!gpu) await page.evaluate(() => /** @type {any} */ (window).cds.freeze(true)) // the processor is too slow to draw and be stretched
  for (let i = 0; i < 24; i++) {
    await page.setViewport({ ...laptop, width: laptop.width - i * 6 })
    await wait(gpu ? 25 : 5)
  }
  assert.equal(await built(), before, 'the buffers wait while the window is being stretched')
  await page.evaluate(() => /** @type {any} */ (window).cds.freeze(false))
  await page.waitForFunction((n) => /** @type {any} */ (window).built > n, { timeout: 10000 }, before)
  await wait(600)
  assert.equal(await built(), before + 1)
  const s = await size()
  assert.ok(Math.abs(s.shape - s.many) < 0.01, JSON.stringify(s))
  step('stretching the window makes the buffers once, at the end')

  /** @type {number[]} */
  const memory = []
  /** @type {number[]} */
  const stalls = []
  for (let i = 0; i < (gpu ? 6 : 2); i++) {
    for (const screen of [tv, laptop]) {
      await page.evaluate(() => (/** @type {any} */ (window).cds.frames.length = 0))
      await page.setViewport(screen)
      await wait(gpu ? 1300 : 1800)
      stalls.push(await page.evaluate(() => Math.max(.../** @type {any} */ (window).cds.frames)))
      const now = await size()
      assert.deepEqual(now.drawn, [screen.width, screen.height].map((v) => Math.floor(v * screen.deviceScaleFactor)))
      assert.ok(Math.abs(now.shape - now.many) < 0.01)
    }
    if (gpu) memory.push(browserMemory(pid))
  }
  if (gpu) {
    console.log(`    longest frame of each change: ${stalls.map((v) => Math.round(v)).join(', ')} ms; card memory after each round: ${memory.join(', ')} MB`)
    assert.ok(Math.max(...stalls) < 250, 'a long stall')
    assert.ok(Math.max(...memory.slice(1)) - memory[1] < 60, 'memory is left behind')
  }
  step('going to the other screen and back, again and again, ends each time with the right picture')

  // A resting picture, to compare: the disc stops where it is.
  const lost = await page.evaluate(async (free) => {
    const { cds } = /** @type {any} */ (window)
    const pause = (/** @type {number} */ ms) => new Promise((resolve) => setTimeout(resolve, ms))
    const gl = cds.stage.renderer.getContext()
    const { drawingBufferWidth: w, drawingBufferHeight: h } = gl
    const read = () => {
      cds.render()
      const px = new Uint8Array(w * h * 4)
      gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px)
      return px
    }
    cds.freeze(true)
    await pause(100)
    // Where the page chooses its quality, one and the same before and after. Where it is fixed the page is left to make
    // its own buffers again: asking for others here would make them for it, and hide that it had not.
    const same = () => !free || cds.stage.resize({ sharp: 1.25, samples: 8 })
    same()
    const a = read()
    const level = cds.quality.level()
    const at = cds.player.position().at
    const tool = gl.getExtension('WEBGL_lose_context')
    tool.loseContext()
    await pause(700)
    const sounded = cds.player.position().at - at
    const playing = cds.now.playing
    tool.restoreContext()
    await pause(700)
    const coarser = cds.quality.level() - level
    const lowest = level === 4
    const sharp = same()
    const b = read()
    let off = 0
    for (let i = 0; i < a.length; i++) if (Math.abs(a[i] - b[i]) > 3) off++
    cds.freeze(false)
    return { sounded, playing, coarser, lowest, sharp, off: off / a.length, bright: a.reduce((sum, v) => sum + v, 0) / a.length }
  }, gpu)
  assert.ok(lost.playing && lost.sounded > 0.5, `the music goes on: ${JSON.stringify(lost)}`)
  assert.ok((lost.coarser === 1 || lost.lowest) && lost.sharp && lost.bright > 5 && lost.off < 0.002, JSON.stringify(lost))
  step('the card taken away and given back: the music goes on and the picture returns as it was')
  if (gpu) {
    assert.equal(driverErrors(began), 0, 'the card’s driver wrote down errors')
    step('the card’s driver has no complaint')
  }
} finally {
  await close()
}
process.exit()
