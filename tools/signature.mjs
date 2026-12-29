// The signature as the person sees it: every time the app opens, for as long as the shelf takes, without a stop while everything
// loads behind it, ended by a press, and without motion. A press before the shelf is there is tools/signature-skip.mjs, and how
// it goes by when the shelf is ready tools/signature-short.mjs. And how long the app takes to open with it.
// The collection is made up, and the pictures are left in shots/.
//
//   node tools/signature.mjs [--gpu]
import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import sharp from 'sharp'
import { openPage } from './browser.mjs'
import { pretendCollection } from './pretend.mjs'

const gpu = process.argv.includes('--gpu')
const size = gpu ? { width: 1600, height: 900, query: 'auto' } : { width: 960, height: 540, query: 'light&sharp=0.6' }
await mkdir('shots', { recursive: true })
const up = () => document.getElementById('signature') !== null
/** Seconds: when its pile has landed, an early end, from when it no longer ends early, and all of it. */
const [LANDED, ENDS, LATEST, WHOLE] = [2.02, 0.8, 4.64, 6]
const NEAR = 0.3 // how far apart the page and its worker may count the same moment, on a busy PC
/** Of all of it: at 60 a second there are 360. A PC that draws without a card, with other work, gets this many at least. */
const [PICTURES, WORST] = gpu ? [340, 60] : [240, 200]

/** Opens the page again as another day would. @param {import('puppeteer-core').Page} page */
async function another(page) {
  await page.evaluate(() => sessionStorage.clear())
  await page.reload()
}

/** Runs in the page: writes down the keys that reach it, and when the signature has gone and there are discs to be seen. */
function watch() {
  const seen = /** @type {any} */ (window)
  seen.keys = []
  // Before the signature's own, that keeps it.
  for (const what of /** @type {const} */ (['pointerdown', 'keydown'])) addEventListener(what, () => {
    const cover = document.getElementById('signature')
    seen.inTime ??= Boolean(cover && cover.style.pointerEvents !== 'none')
  }, true)
  for (const what of /** @type {const} */ (['keydown', 'keyup'])) addEventListener(what, (e) => seen.keys.push(`${what} ${e.code} ${e.repeat}`), true)
  requestAnimationFrame(function tick() {
    const there = document.getElementById('signature')
    if (there) seen.was = true
    else if (seen.was) seen.left ??= performance.now()
    if (there || !(seen.cds?.stage.drawn() > 0)) requestAnimationFrame(tick)
    else seen.usable = performance.now()
  })
}

/** What opening cost: when it began, when the app could be seen behind it and when it was the person's, and its pictures. @param {import('puppeteer-core').Page} page */
const opening = (page) => page.waitForFunction(() => /** @type {any} */ (window).usable, { timeout: 60000 }).then(() => page.evaluate(() => {
  const { usable, left } = /** @type {any} */ (window)
  const mark = (/** @type {string} */ name) => /** @type {PerformanceMark | undefined} */ (performance.getEntriesByName(name)[0])
  const at = (/** @type {number | undefined} */ t) => (t === undefined ? null : Math.round(t))
  return { begins: at(mark('signature begins')?.detail), ready: at(mark('signature ready')?.startTime), left: at(left), usable: Math.round(usable), .../** @type {Partial<import('../src/signature-painter.js').Went>} */ (mark('signature')?.detail) }
}))
/** @param {Awaited<ReturnType<typeof opening>>} it @param {string} name */
function playedInFull(it, name) {
  console.log(`${name}:`, JSON.stringify(it))
  assert.ok(it.begins !== null && it.early !== undefined, `${name}: it did not play`)
  const ready = (Number(it.ready) - it.begins) / 1000
  if (it.early === null) assert.ok(ready > LATEST - NEAR, `${name}: the shelf was ready at ${ready} s and it did not end early`)
  else assert.ok(Math.abs(it.early - Math.max(LANDED, ready)) < NEAR, `${name}: the shelf was ready at ${ready} s and it began to end at ${it.early}`)
  const lasts = it.early === null ? WHOLE : it.early + ENDS
  assert.ok(Number(it.left) - it.begins >= lasts * 1000 - 100, `${name}: it did not come to its end`)
  assert.ok(Number(it.pictures) >= (PICTURES * lasts) / WHOLE && Number(it.worst) <= WORST, `${name}: it stopped while the app was loading`)
}
/** How much of a picture is lit, from 0 to 1. @param {string} path */
async function lit(path) {
  const { data } = await sharp(path).greyscale().raw().toBuffer({ resolveWithObject: true })
  return data.reduce((n, v) => n + Number(v > 60), 0) / data.length
}

const { page, close } = await openPage({ ...size, gpu, collection: pretendCollection(30), first: true, signature: true })
try {
  // The PC of who runs this may ask for less movement, as GitHub's do.
  const motion = (/** @type {'reduce' | 'no-preference'} */ value) => page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value }])
  await page.evaluateOnNewDocument(watch)
  await motion('no-preference')
  await another(page)
  playedInFull(await opening(page), 'the first time')
  await another(page)
  playedInFull(await opening(page), 'the second')

  // Its pictures on their own: taking one holds the others back.
  await another(page)
  for (const [name, from] of /** @type {const} */ ([['start', 900], ['middle', 1700]])) {
    await page.waitForFunction((from) => performance.now() > /** @type {any} */ (performance.getEntriesByName('signature begins')[0])?.detail + from, { timeout: 30000 }, from)
    await page.screenshot({ path: `shots/signature-${name}.png` })
    assert.ok(await lit(`shots/signature-${name}.png`) > 0.005, `${name}: nothing is seen of it`)
  }
  await page.waitForFunction(() => Number(getComputedStyle(document.getElementById('signature') ?? document.body).opacity) < 1 || !document.getElementById('signature'), { polling: 'raf', timeout: 60000 })
  await page.screenshot({ path: 'shots/signature-passage.png' })
  await opening(page)

  const where = () => page.evaluate(() => {
    const { state } = /** @type {any} */ (window).cds
    return { chosen: state.chosen !== null, goal: state.goal }
  })
  const canBeSeen = () => page.waitForFunction(() => performance.getEntriesByName('signature ready').length, { polling: 20, timeout: 60000 })
  /** It leaves soon after the app can be seen, and a press that comes later is the app's: that one is not counted. @param {() => Promise<void>} press @param {() => Promise<void>} [undo] */
  async function pressed(press, undo) {
    for (let i = 0; i < 6; i++) {
      await another(page)
      await canBeSeen()
      await press()
      if (await page.evaluate(() => /** @type {any} */ (window).inTime)) return opening(page)
      await undo?.()
    }
    return assert.fail('no press came in time')
  }
  const clicked = await pressed(() => page.mouse.click(400, 300))
  console.log('ended by a click:', JSON.stringify(clicked))
  assert.ok(Number(clicked.left) - Number(clicked.ready) < 2500, 'the click did not end it')
  assert.deepEqual(await where(), { chosen: false, goal: 0 }, 'the click that ended it moved the app')
  console.log('ended by a key:', JSON.stringify(await pressed(() => page.keyboard.down('ArrowRight'), () => page.keyboard.up('ArrowRight'))))
  await page.keyboard.down('ArrowRight') // held down, it repeats
  await page.keyboard.up('ArrowRight')
  assert.deepEqual(await where(), { chosen: false, goal: 0 }, 'the key that ended it moved the app')
  await page.keyboard.press('ArrowRight')
  await page.waitForFunction(() => /** @type {any} */ (window).cds.state.goal === 1, { timeout: 20000 })
    .catch(async (error) => Promise.reject(new Error(`the next key did not move it: ${JSON.stringify(await page.evaluate(() => /** @type {any} */ (window).keys))} ${JSON.stringify(await where())}`, { cause: error })))
  console.log('ok: once the app can be seen a click and a key end it and do nothing else; the next key moves')

  await page.reload()
  await page.waitForFunction(() => /** @type {any} */ (window).cds, { timeout: 60000 })
  assert.equal(await page.evaluate(up), false)
  console.log('without it:', JSON.stringify(await opening(page)))

  await motion('reduce')
  await another(page)
  const still = await opening(page)
  console.log('reduced motion:', JSON.stringify(still))
  assert.equal(still.begins, null, 'it moved for who asked for less movement')
} finally {
  await close()
}
process.exit()
