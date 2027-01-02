// What a telephone draws once all stands still: the shelf as a case in the hand, with every pixel the screen's budget takes,
// also under a video preset that the phone cannot keep up with; and while it moves, as the level says. In a hidden browser
// that draws with the processor, which draws nothing finer for being still: the page is told that its card is a telephone's.
//
//   node tools/still-phone.mjs
import assert from 'node:assert/strict'
import { tapFolder } from './folders.mjs'
import { openPhone, wait } from './made-phone.mjs'

const CARD = 'Mali-G57 MC2'
// A screen under the budget of a 1080p one: still, each of its pixels is drawn.
const [WIDE, TALL] = [480, 960]
const { page, port, wrong, close } = await openPhone({ discs: 6 })
/** @type {string[]} */
const bad = []

const drawn = () => page.evaluate(() => {
  const { cds } = /** @type {any} */ (window)
  const { width, height } = cds.stage.renderer.domElement
  return { width, height, still: Boolean(cds.stage.videoState().solo) }
})
/** Waits for the picture of what stands still. @param {string} what */
async function fine(what) {
  let now = await drawn()
  for (const end = performance.now() + 60000; !(now.still && now.width === WIDE && now.height === TALL) && performance.now() < end; now = await drawn()) await wait(200)
  const good = now.still && now.width === WIDE && now.height === TALL
  if (!good) bad.push(what)
  console.log(`${good ? 'ok ' : 'BAD'} ${what}: ${now.width}x${now.height}${now.still ? ', drawn as what stands still' : ''}`)
}
/** Takes the shelf three places on. @returns the widest the picture was on the way */
const goOn = () => page.evaluate(async () => {
  const { cds } = /** @type {any} */ (window)
  const frame = () => new Promise((resolve) => requestAnimationFrame(resolve))
  cds.state.goal += 3
  cds.freeze(false)
  await frame(); await frame()
  let widest = 0
  while (cds.state.scroll !== cds.state.goal) {
    widest = Math.max(widest, cds.stage.renderer.domElement.width)
    await frame()
  }
  return widest
})
/** A video preset, on a phone that cannot keep up: at the coarsest of its levels. */
const coarse = (/** @type {string} */ preset) => page.evaluate((preset) => {
  const { cds } = /** @type {any} */ (window)
  cds.videoPage.choose(preset)
  cds.hold(cds.levels().length - 1)
  cds.freeze(false)
}, preset)

try {
  await page.setViewport({ width: WIDE / 2, height: TALL / 2, deviceScaleFactor: 2, isMobile: true, hasTouch: true })
  await page.evaluateOnNewDocument((card) => {
    const P = /** @type {any} */ (WebGL2RenderingContext.prototype)
    const { getParameter } = P
    P.getParameter = function (/** @type {number} */ what) { return what === 0x9246 ? card : getParameter.call(this, what) }
  }, CARD)
  await page.goto(`http://127.0.0.1:${port}/`)
  await tapFolder(page)
  await page.waitForFunction(() => /** @type {any} */ (window).cds?.shown(), { timeout: 60000 })
  await page.evaluate(() => /** @type {HTMLElement | null} */ (document.querySelector('#tutorial .tut-skip'))?.click())
  await fine('the shelf as the app opens')

  const moving = await goOn()
  assert.ok(moving > 0 && moving < WIDE, `moving, it is drawn as the level says, not ${moving} wide`)
  console.log(`ok  moving: ${moving} wide`)
  await fine('the shelf once it stops again')

  await coarse('low')
  await fine('Low, the shelf')
  await coarse('ultra')
  await fine('Ultra, the shelf')
  const front = await page.evaluate(() => {
    const { cds } = /** @type {any} */ (window)
    const { x, y } = cds.stage.discAt(cds.placed()[Math.max(0, cds.slots().indexOf(Math.round(cds.state.goal)))])
    return { x: ((x + 1) / 2) * innerWidth, y: ((1 - y) / 2) * innerHeight }
  })
  await page.touchscreen.tap(front.x, front.y)
  await page.waitForFunction(() => /** @type {any} */ (window).cds.state.chosen, { timeout: 20000 })
  await fine('Ultra, a case in the hand')

  // Whoever asks for fewer pixels is given them, still or not.
  await page.evaluate(() => {
    const { cds } = /** @type {any} */ (window)
    cds.videoPage.set('scale', 0.5)
    cds.freeze(false)
  })
  await wait(3000)
  const own = await drawn()
  assert.ok(!own.still, `half the resolution was asked for, and it is drawn finer: ${own.width}x${own.height}`)
  console.log(`ok  half the resolution asked for: not drawn finer for standing still`)

  assert.deepEqual(bad, [], 'coarse while it stands still')
  assert.deepEqual(wrong, [], 'the page complained')
} finally {
  await close()
}
process.exit()
