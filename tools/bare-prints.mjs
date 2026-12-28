// What the page keeps of the discs' prints on a PC: the card has them all, and the page lets go of its copy of those out of
// sight. One that comes back into sight stays without it, on purpose. So if the card goes, none that it lost is taken for made,
// and all in sight are painted again. A telephone keeps every copy. It counts bytes, not time.
//
//   node tools/bare-prints.mjs [pc|phone]
import assert from 'node:assert/strict'
import process from 'node:process'
import { openApp, wait } from './comics/app.mjs'

const DISCS = 40
/** @type {string[]} */
const bad = []
for (const where of process.argv[2] ? [process.argv[2]] : ['pc', 'phone']) {
  const app = await openApp({ phone: where === 'phone', discs: DISCS })
  const { page } = app
  const until = (/** @type {string} */ what) => page.waitForFunction(`(() => { const { cds } = window; return ${what} })()`, { timeout: 40000, polling: 100 })
  /** @param {string} what @param {boolean} good @param {string} says */
  const tell = (what, good, says) => {
    if (!good) bad.push(`${where}: ${what}`)
    console.log(`${good ? '  ok ' : 'BAD  '}${where}: ${what}: ${says}`)
  }
  const kept = () => page.evaluate(() => {
    const { cds } = /** @type {any} */ (window)
    const seen = new Set(cds.placed().map((/** @type {any} */ p) => p.album))
    const it = { prints: 0, copies: 0, far: 0, megabytes: 0, blank: 0 }
    for (const [id, { skin }] of cds.skins) {
      if (!skin) continue
      it.prints++
      const bytes = skin.print.image.data?.byteLength ?? 0
      it.megabytes += bytes / 2 ** 20
      if (bytes) it.copies++
      if (bytes && !seen.has(id)) it.far++
      if (!bytes && seen.has(id)) it.blank++
    }
    return { ...it, megabytes: Math.round(it.megabytes) }
  })
  const goTo = async (/** @type {number} */ n) => {
    await page.evaluate((n) => { const { cds } = /** @type {any} */ (window); cds.state.goal = n; cds.wake() }, n)
    await until('cds.state.scroll === cds.state.goal && cds.shown() && cds.ready()')
  }
  try {
    await until('cds?.begun && cds.shown()')
    await page.evaluate(() => { const { cds } = /** @type {any} */ (window); cds.tutorial?.skip(); cds.freeze(false) })
    for (let n = 0; n < DISCS; n += 6) await goTo(n)
    await wait(1500)
    const all = await kept()
    tell('gone over, and at rest', all.prints >= 15 && (where === 'phone' ? all.copies === all.prints : all.far <= 8), `${all.prints} prints on the card, a copy of ${all.copies} (${all.megabytes} MB), ${all.far} of them out of sight; ${all.blank} in sight without one`)
    const at = await page.evaluate(() => /** @type {any} */ (window).cds.state.goal)
    await goTo(0)
    await goTo(at)
    // The card goes, and comes back.
    const first = await page.evaluate(async () => {
      const { cds } = /** @type {any} */ (window)
      const lose = cds.stage.renderer.getContext().getExtension('WEBGL_lose_context')
      const { canvas } = cds.stage.renderer.getContext()
      const event = (/** @type {string} */ name) => new Promise((done) => canvas.addEventListener(name, done, { once: true }))
      const gone = event('webglcontextlost')
      lose.loseContext()
      await gone
      await new Promise((done) => setTimeout(done, 200))
      const { draw } = cds.stage
      const drawn = new Promise((done) => {
        cds.stage.draw = (/** @type {any[]} */ cases, /** @type {any[]} */ ...rest) => {
          cds.stage.draw = draw
          draw(cases, ...rest)
          done({ empty: [...cds.skins.values()].filter(({ skin }) => skin && !skin.print.image.data).length })
        }
      })
      const back = event('webglcontextrestored')
      lose.restoreContext()
      await back
      cds.wake()
      return drawn
    })
    const { empty } = /** @type {{ empty: number }} */ (first)
    tell('the card went and came back', empty === 0, `${empty} prints that it no longer has are still taken for made`)
    await until('cds.shown() && cds.ready()')
    const seen = await page.evaluate(() => /** @type {any} */ (window).cds.inSight())
    tell('and those in sight have their prints again', seen.cases > 0 && seen.own === seen.cases, `${seen.own} of ${seen.cases}`)
    await goTo(0)
    const again = await kept()
    tell('and back where it began', again.prints > 3, `${again.prints} prints made or kept`)
    if (app.wrong) assert.deepEqual(app.wrong.filter((w) => !/context/i.test(w)), [])
  } finally { await app.close() }
}
assert.deepEqual(bad, [])
process.exit()
