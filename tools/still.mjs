// The picture's buffers are made again when the page learns how fast the card is, and then they are empty. When that is the
// last thing to happen it has to be drawn once more, or the shelf stays black: here it happens in the last pictures of a movement.
//
// Nor may they be made after the picture, or the screen is given an empty one: a black blink each time the quality changes.
//
// And a shelf that has stood still for a moment is drawn as such, and never while it moves: at a low level its edges are steps.
// After a change of view it is still as soon as all is in its place to the eye, not when the last spring has stopped.
//
//   node tools/still.mjs
import assert from 'node:assert/strict'
import { openPage } from './browser.mjs'
import { pretendCollection } from './pretend.mjs'

const { page, close } = await openPage({ width: 240, height: 180, gpu: false, query: 'light', collection: /** @type {any} */ (pretendCollection(12)) })
try {
  await page.waitForFunction(() => /** @type {any} */ (window).cds?.ready(), { timeout: 60000 })
  const { all, asks } = await page.evaluate(async () => {
    const { cds } = /** @type {any} */ (window)
    const { stage } = cds
    const { draw } = stage
    const canvas = /** @type {HTMLCanvasElement} */ (document.getElementById('stage'))
    let pictures = 0
    let since = 0
    let width = 0
    stage.draw = (/** @type {any[]} */ ...args) => {
      draw(...args)
      pictures++
      if (canvas.width !== width) since++
    }
    const still = async () => {
      for (let n = -1; n !== pictures;) {
        n = pictures
        await new Promise((resolve) => setTimeout(resolve, 500))
      }
    }
    let empty = 0
    const gl = /** @type {WebGL2RenderingContext} */ (canvas.getContext('webgl2'))
    const soon = window.requestAnimationFrame.bind(window)
    // What each turn leaves on the canvas is what the screen gets.
    window.requestAnimationFrame = (act) => soon((t) => {
      const before = pictures
      act(t)
      if (pictures === before) return
      gl.bindFramebuffer(gl.FRAMEBUFFER, null)
      const pixels = new Uint8Array(gl.drawingBufferWidth * gl.drawingBufferHeight * 4)
      gl.readPixels(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight, gl.RGBA, gl.UNSIGNED_BYTE, pixels)
      if (!pixels.some((v, i) => i % 4 < 3 && v > 40)) empty++
    })
    cds.freeze(false)
    /** A short movement, in which picture number `at` says that the card can do more. @param {number} at */
    const go = async (at) => {
      let level = 2
      let asked = 0
      cds.hold(level)
      cds.quality.level = () => level
      cds.quality.frame = () => false
      cds.wake()
      await still()
      width = canvas.width
      since = empty = 0
      cds.quality.frame = () => ++asked >= at && level === 2 && Boolean(level = 1)
      cds.state.scroll = cds.state.goal + 0.3
      cds.wake()
      await still()
      return { at, asked, before: width, after: canvas.width, since, empty }
    }
    const { asked } = await go(Infinity)
    const all = []
    for (const at of [asked, asked - 1, asked - 2]) all.push(await go(at))
    // Without a card the shelf is never drawn finer: here the page is told that it can, and what it asks for is looked at.
    stage.canRest = () => true
    /** @type {{ rests: boolean, scroll: number }[]} */
    const asks = []
    let stirs = false
    const { draw: counted } = stage
    stage.draw = (/** @type {any} */ cases, /** @type {any} */ view, /** @type {any} */ turned) => {
      asks.push({ rests: view.rests, scroll: cds.state.scroll })
      counted(cases, view, turned)
      // The controls that come back as it stops ask for pictures for a moment more, also once the shelf could be drawn finer.
      if (stirs || cds.state.scroll !== cds.state.goal) return
      stirs = true
      for (const ms of [0, 300]) setTimeout(() => document.getElementById('help')?.classList.toggle('stirs'), ms)
    }
    cds.state.scroll = cds.state.goal + 0.3
    cds.wake()
    await still()
    return { all, asks }
  })
  const changed = all.filter((one) => one.after > one.before)
  assert.ok(changed.length, `it never got more pixels: ${JSON.stringify(all)}`)
  for (const one of changed) assert.ok(one.since > 0, `the shelf is gone: ${JSON.stringify(one)}`)
  assert.deepEqual(changed.map((one) => one.empty), changed.map(() => 0), 'the screen was given an empty picture as the quality changed')
  assert.equal(asks.at(-1)?.rests, true, 'a shelf that stands still is not drawn as one')
  assert.equal(asks.filter(({ rests }) => rests).length, 1, 'once is enough')
  assert.ok(asks.every(({ rests, scroll }) => !rests || scroll === asks.at(-1)?.scroll), 'it was drawn as still while it moved')
  console.log('ok  once it has stood still, the shelf is drawn one more time, as what stands still')
  console.log(`ok  with more pixels at the very end of a movement, ${changed.length} times, the shelf is drawn again, and no picture is empty`)

  // By the page's own clock, so that it does not matter how fast this machine is.
  const changes = await page.evaluate(() => {
    const { cds } = /** @type {any} */ (window)
    cds.freeze(true)
    return ['wave', 'crate', 'floor', 'skewed'].map((view) => {
      cds.show(view)
      let pictures = 0
      let last = 0
      /** @type {Map<string, number[]>} */
      let were = new Map()
      for (let moving = true; moving && pictures < 600; pictures++) {
        moving = cds.step(1 / 60)
        cds.arrange()
        const slots = cds.slots()
        const are = new Map(cds.placed().map((/** @type {any} */ p, /** @type {number} */ i) => [`${slots[i]}`, [p.position.x, p.position.y, p.position.z]]))
        // The step of the last picture that moved, in centimetres, of those near the one in front: farther ones are out of the picture.
        if (moving) last = Math.max(0, ...[...are].map(([slot, to]) => { const from = were.get(slot); return from && Math.abs(Number(slot) - cds.state.goal) < 7 ? Math.hypot(to[0] - from[0], to[1] - from[1], to[2] - from[2]) : 0 }))
        were = are
      }
      return { view, seconds: +(pictures / 60).toFixed(2), last: +last.toFixed(3) }
    })
  })
  for (const { seconds } of changes) assert.ok(seconds < 2.1, `a change of view is called still only late: ${JSON.stringify(changes)}`)
  // A tenth of a centimetre of a case is some two pixels of a phone.
  for (const { last } of changes) assert.ok(last < 0.1, `something jumps into its place: ${JSON.stringify(changes)}`)
  console.log(`ok  a change of view is still after ${Math.max(...changes.map((c) => c.seconds))} s at the most, and nothing jumps into its place`)
} finally {
  await close()
}
process.exit()
