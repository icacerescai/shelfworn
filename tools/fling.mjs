// A phone's shelf under five quick flings, or more until enough goes by, one after another, with real touch events: how many of the cases in each picture
// are plain grey, with no cover at all, and how long after the last fling all have their own print. The collection has been
// seen or made ready before, and each print takes as long as on a telephone.
//
//   node tools/fling.mjs [--discs 45] [--skin classic]  the check: no grey case in any picture, and the covers soon after
//   node tools/fling.mjs --page folder --measure        only measures, with another build of the page
import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { parseArgs } from 'node:util'
import { openPhone } from './made-phone.mjs'
import { SEE } from './folders.mjs'

const { values } = parseArgs({ options: { discs: { type: 'string', default: '45' }, page: { type: 'string' }, skin: { type: 'string', default: 'translucent' }, measure: { type: 'boolean' }, shots: { type: 'boolean' } } })
const wait = (/** @type {number} */ ms) => new Promise((resolve) => setTimeout(resolve, ms))
/** What a print takes at least, in milliseconds, in each of the painters: about what it does on a mid-range telephone. */
const PRINT = 400
/** Discs that have to go by: more than the prints there are. */
const ENOUGH = 20
/** Milliseconds from the last fling until each case has its own print, at most, on a machine slower than any telephone. */
const SOON = 8000
const { page, port, wrong, close } = await openPhone({ discs: Number(values.discs), given: values.page, cover: 1000 })
try {
  await page.evaluateOnNewDocument((skin) => {
    localStorage.setItem('skin', skin)
    localStorage.setItem('tutorial', 'done')
  }, values.skin)
  await page.goto(`http://127.0.0.1:${port}/`)
  await page.waitForSelector('#music[open]')
  await page.tap('#choose')
  await page.waitForSelector(SEE, { timeout: 90000 })
  await page.tap('#done')
  // Five hundred covers take a runner from thirty seconds to more than a minute: how long is not what is looked at here.
  await page.waitForFunction(() => /** @type {any} */ (window).cds?.shown() && /** @type {any} */ (window).cds.ready(), { timeout: 180000 })
  // A build that makes nothing ready has nothing to wait for.
  const from = performance.now()
  await page.waitForFunction(() => /** @type {any} */ (window).cds.glimpses?.()?.done ?? true, { timeout: 180000 })
  console.log(`made ready in ${Math.round(performance.now() - from)} ms: ${JSON.stringify(await page.evaluate(() => /** @type {any} */ (window).cds.glimpses?.() ?? null))}`)
  await wait(1500)

  await Promise.all(page.workers().filter((w) => w.url().endsWith('/painter.js')).map((w) => w.evaluate((least) => {
    const send = self.postMessage.bind(self)
    /** @type {Map<number, number>} */
    const since = new Map()
    let free = 0
    let queue = Promise.resolve()
    self.addEventListener('message', ({ data }) => { if (data.album) since.set(data.job, performance.now()) })
    // One after another, as they are made: the next starts when the one before is out.
    Object.assign(self, { postMessage: (/** @type {any} */ said, /** @type {any} */ how) => {
      const began = since.get(said.job)
      if (began === undefined) return send(said, how)
      if (began) free = Math.max(free, began, performance.now() - least) + least
      since.set(said.job, 0) // what this job says after its print waits behind it, and takes no more
      const at = free
      queue = queue.then(() => new Promise((resolve) => setTimeout(resolve, at - performance.now()))).then(() => send(said, how)) // in their order
    } })
  }, PRINT)))
  await page.evaluate(() => {
    const { cds } = /** @type {any} */ (window)
    const { stage } = cds
    const { draw } = stage
    const seen = { pictures: /** @type {any[]} */ ([]), own: 0 }
    Object.assign(window, { seen })
    stage.draw = (/** @type {any[]} */ ...args) => {
      draw(...args)
      const cases = args[0].filter((/** @type {any} */ p) => p.seen)
      const plain = cases.filter((/** @type {any} */ { skin }) => (skin.front ?? skin.print).image.width === 1).length
      const { cases: all, own } = cds.inSight()
      seen.pictures.push({ t: performance.now(), cases: cases.length, plain, own: own === all, front: [0, 1, 2].every((o) => cds.skins.get(cds.rows.album(Math.round(cds.state.goal) + o).id)?.skin) })
    }
  })
  const cdp = await page.createCDPSession()
  const touch = (/** @type {'touchStart' | 'touchMove' | 'touchEnd'} */ type, /** @type {number[]} */ ...ys) => void cdp.send('Input.dispatchTouchEvent', { type, touchPoints: ys.map((y) => ({ x: 300 - (y - 250) * 0.5, y })) })
  if (values.shots) await mkdir('shots/fling', { recursive: true })
  const start = await page.evaluate(() => /** @type {any} */ (window).cds.state.scroll)
  const gone = () => page.evaluate((start) => Math.abs(/** @type {any} */ (window).cds.state.goal - start), start)
  // A slow machine sees less of each finger, and its shelf goes less far.
  for (let fling = 0; fling < 5 || (fling < 14 && await gone() < ENOUGH); fling++) {
    touch('touchStart', 250)
    for (let y = 300; y <= 450; y += 50) {
      await wait(14)
      touch('touchMove', y)
    }
    touch('touchEnd')
    if (values.shots) await page.screenshot({ path: `shots/fling/${values.discs}-${fling}.png` })
    await wait(330)
  }
  const last = await page.evaluate(() => performance.now())
  await page.waitForFunction(() => {
    const { cds } = /** @type {any} */ (window)
    return cds.state.scroll === cds.state.goal && cds.shown() && cds.ready()
  }, { timeout: 30000 })
  await wait(300)
  const { pictures, end } = await page.evaluate(() => ({ pictures: /** @type {any} */ (window).seen.pictures, end: /** @type {any} */ (window).cds.state.scroll }))
  const grey = pictures.filter((/** @type {any} */ p) => p.plain)
  const most = Math.max(...pictures.map((/** @type {any} */ p) => p.plain))
  const late = pictures.findLast((/** @type {any} */ p) => !p.own)
  const all = Math.max(0, Math.round((late?.t ?? last) - last))
  const front = Math.max(0, Math.round((pictures.findLast((/** @type {any} */ p) => !p.front)?.t ?? last) - last))
  console.log(`${values.discs} albums, ${values.skin}: ${Math.abs(end - start).toFixed(0)} discs went by in ${pictures.length} pictures; ${grey.length} of them had grey cases, ${most} at most of ${Math.max(...pictures.map((/** @type {any} */ p) => p.cases))}; the last grey one ${grey.length ? Math.round(grey.at(-1).t - last) : '-'} ms after the last fling, the three in front had their own print after ${front} ms, and all after ${all} ms`)
  assert.deepEqual(wrong, [], 'the page complained')
  assert.ok(Math.abs(end - start) >= ENOUGH - 1 && pictures.length > 10, 'the shelf hardly moved')
  if (!values.measure) {
    assert.equal(most, 0, `up to ${most} cases were plain grey at once`)
    assert.ok(all < SOON, `the covers took ${all} ms`)
  }
} finally {
  await close()
}
process.exit()
