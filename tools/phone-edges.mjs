// What an upright telephone draws an open case with, still and with its disc turning, and what it keeps of a slow day: a hidden browser that says it is one,
// with a finger, on the processor's own graphics. Muted: nobody hears it. With a made-up collection.
//
//   node tools/phone-edges.mjs
import assert from 'node:assert/strict'
import { openPage } from './browser.mjs'
import { pretendCollection } from './pretend.mjs'

const wait = (/** @type {number} */ ms) => new Promise((resolve) => setTimeout(resolve, ms))
const { page, close } = await openPage({ width: 393, height: 838, scale: 2.75, mobile: true, gpu: 'integrated', collection: pretendCollection(8), query: 'light' })
const ok = (/** @type {string} */ text) => console.log(`ok  ${text}`)
const arrive = () => page.waitForFunction('window.cds?.begun && window.cds.shown() && window.cds.ready()', { timeout: 90000 })
const seen = () => page.evaluate(() => {
  const { cds } = /** @type {any} */ (window)
  const { solo, soloSamples, samples } = cds.stage.videoState()
  // `fine`: whether the picture on screen is the one of a pixel for each of the screen's, and not one of the level stretched over it.
  return { level: cds.quality.level(), last: cds.levels().length - 1, fine: solo, samples: solo ? soloSamples : samples, canvas: cds.stage.renderer.domElement.width, screen: Math.round(innerWidth * devicePixelRatio), kept: localStorage.getItem('least') || '', card: cds.stage.card }
})
try {
  await arrive()
  // As a telephone that could not keep up has it written down.
  await page.evaluate(() => localStorage.setItem('least', /** @type {any} */ (window).cds.stage.card))
  await page.reload()
  await arrive()
  const marked = await seen()
  assert.equal(marked.level, marked.last, 'a telephone that was slow starts at the last level')
  assert.equal(marked.kept, '', 'and it is written down for one start, not for ever')
  ok('a slow day is good for one start')

  await page.evaluate(() => {
    const w = /** @type {any} */ (window)
    const { cds } = w
    cds.freeze(false)
    cds.tutorial.skip()
    w.at = 20
    cds.player.position = () => (cds.now.trackId ? { at: (w.at += 0.02), of: 200 } : null)
    cds.choose(Math.round(cds.state.goal))
  })
  await wait(2500)
  await page.evaluate(() => /** @type {any} */ (window).cds.toggleLid())
  await wait(4000)
  const still = await seen()
  assert.ok(still.fine && still.samples >= 2, `an open case that is still has its edges: fine picture ${still.fine}, ${still.samples} samples, at level ${still.level} of ${still.last}`)
  assert.ok(still.canvas >= still.screen * 0.99, `and its list keeps the screen's pixels: ${still.canvas} across of ${still.screen}`)
  ok(`an open case that is still is drawn fine, ${still.samples} samples, even at level ${still.level} of ${still.last}`)

  await page.evaluate(() => {
    const { cds } = /** @type {any} */ (window)
    Object.assign(cds.now, { trackId: 't0', albumId: cds.state.chosen.album.id, playing: true })
    cds.wake()
  })
  await wait(4000)
  const turning = await seen()
  assert.ok(turning.samples >= 2, `with its disc turning a case in the hand has ${turning.samples} samples, at level ${turning.level} of ${turning.last}`)
  ok(`with its disc turning it keeps ${turning.samples} samples, even at level ${turning.level} of ${turning.last}`)
} finally {
  await close()
}
