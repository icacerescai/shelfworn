// The picture's buffers are made again when the page learns how fast the card is, and then they are empty. When that is the
// last thing to happen it has to be drawn once more, or the shelf stays black: here it happens in the last pictures of a movement.
//
// And a shelf that has stood still for a moment is drawn as such, and never while it moves: at a low level its edges are steps.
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
      since = 0
      cds.quality.frame = () => ++asked >= at && level === 2 && Boolean(level = 1)
      cds.state.scroll = cds.state.goal + 0.3
      cds.wake()
      await still()
      return { at, asked, before: width, after: canvas.width, since }
    }
    const { asked } = await go(Infinity)
    const all = []
    for (const at of [asked, asked - 1, asked - 2]) all.push(await go(at))
    // Without a card the shelf is never drawn finer: here the page is told that it can, and what it asks for is looked at.
    stage.canRest = () => true
    /** @type {{ rests: boolean, scroll: number }[]} */
    const asks = []
    const w = /** @type {any} */ (window)
    w.by = []
    const soon = w.requestAnimationFrame
    w.requestAnimationFrame = (/** @type {any} */ act) => { if (act.name === 'frame') w.by.push(String(new Error().stack).split('\n').slice(2, 6).map((l) => l.trim().replace(/^at /, '').replace(/\(?http.*\/([^/]+)\)?$/, '$1')).join(' < ')); return soon.call(w, act) }
    const { draw: counted } = stage
    stage.draw = (/** @type {any} */ cases, /** @type {any} */ view, /** @type {any} */ turned) => {
      asks.push({ rests: view.rests, scroll: cds.state.scroll })
      counted(cases, view, turned)
      Object.assign(asks.at(-1), { t: Math.round(performance.now()), light: stage.light(), glass: cds.glass.changing(), by: w.by.splice(0) })
    }
    cds.state.scroll = cds.state.goal + 0.3
    cds.wake()
    await still()
    return { all, asks }
  })
  const f = asks.find((/** @type {any} */ a) => a.rests)?.t
  console.log('RESTS', asks.filter((/** @type {any} */ a) => a.rests).length, 'of', asks.length)
  for (const a of /** @type {any[]} */ (asks)) if (a.t >= f - 400) console.log('  ', a.rests, a.t - f, 'light', a.light, 'glass', a.glass, a.by.join(' | '))
  const changed = all.filter((one) => one.after > one.before)
  assert.ok(changed.length, `it never got more pixels: ${JSON.stringify(all)}`)
  for (const one of changed) assert.ok(one.since > 0, `the shelf is gone: ${JSON.stringify(one)}`)
  assert.equal(asks.at(-1)?.rests, true, 'a shelf that stands still is not drawn as one')
  assert.equal(asks.filter(({ rests }) => rests).length, 1, 'once is enough')
  assert.ok(asks.every(({ rests, scroll }) => !rests || scroll === asks.at(-1)?.scroll), 'it was drawn as still while it moved')
  console.log('ok  once it has stood still, the shelf is drawn one more time, as what stands still')
  console.log(`ok  with more pixels at the very end of a movement, ${changed.length} times, the shelf is drawn again`)
} finally {
  await close()
}
process.exit()
