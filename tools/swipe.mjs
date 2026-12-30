// A phone's shelf under fast swipes, which bring discs sooner than their prints can be made. Cases have to stay in the
// picture meanwhile, and get their own prints once the hand rests. It looks at the pixels of every picture.
//
//   node tools/swipe.mjs                                the check: no print is made at all while the hand moves, nor
//                                                       as the app opens
//   node tools/swipe.mjs --slow 4 --gpu [--runs 5]      measures, with the page and its painter so many times slower
//   node tools/swipe.mjs --page folder                  either of them, with another build of the page
import assert from 'node:assert/strict'
import { parseArgs } from 'node:util'
import { openPhone } from './made-phone.mjs'
import { SEE } from './folders.mjs'

const { values } = parseArgs({ options: { slow: { type: 'string' }, gpu: { type: 'boolean' }, runs: { type: 'string', default: '1' }, page: { type: 'string' }, discs: { type: 'string', default: '200' }, shots: { type: 'boolean' } } })
const slow = Number(values.slow ?? 0)
const wait = (/** @type {number} */ ms) => new Promise((resolve) => setTimeout(resolve, ms))
/** Below this much of what is seen at rest, the picture is black. */
const BLACK = 0.1
const FLICKS = 12

const { page, port, wrong, close } = await openPhone({ gpu: values.gpu, discs: Number(values.discs), scale: 1, given: values.page, cover: 1400 })
try {
  await page.goto(`http://127.0.0.1:${port}/`)
  await page.waitForSelector('#music[open]')
  await page.tap('#choose')
  await page.waitForSelector(SEE, { timeout: 90000 })
  await page.tap('#done')
  await page.waitForFunction(() => /** @type {any} */ (window).cds?.shown() && /** @type {any} */ (window).cds.ready(), { timeout: 60000 })
  await wait(2500) // its entrance

  await page.evaluate((look) => {
    const { cds } = /** @type {any} */ (window)
    const { stage } = cds
    const { draw } = stage
    const gl = /** @type {WebGL2RenderingContext} */ (stage.renderer.getContext())
    const swipe = { rows: /** @type {any[]} */ ([]), lost: 0 }
    Object.assign(window, { swipe })
    document.getElementById('stage')?.addEventListener('webglcontextlost', () => swipe.lost++)
    /** How much of the picture is not black. */
    function seen() {
      const [w, h] = [gl.drawingBufferWidth, gl.drawingBufferHeight]
      const pixels = new Uint8Array(w * h * 4)
      gl.bindFramebuffer(gl.FRAMEBUFFER, null)
      gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, pixels)
      stage.renderer.resetState()
      let lit = 0
      for (let i = 0; i < pixels.length; i += 28) if (pixels[i] + pixels[i + 1] + pixels[i + 2] > 75) lit++
      return lit / (pixels.length / 28)
    }
    stage.draw = (/** @type {any[]} */ ...args) => {
      draw(...args)
      swipe.rows.push({ t: performance.now(), cases: args[0].length, seen: look ? seen() : null, own: cds.shown() })
    }
    cds.wake()
  }, !values.gpu || !slow || values.runs === '1')
  await wait(800)
  const rest = await page.evaluate(() => /** @type {any} */ (window).swipe.rows.at(-1))
  assert.ok(rest.cases > 0, 'nothing on the shelf')

  /** Does it in each painter. @param {(slow: number) => void} what @param {number} [slow] */
  const inEach = (what, slow = 0) => Promise.all(page.workers().filter((w) => w.url().endsWith('/painter.js')).map((w) => w.evaluate(what, slow)))
  // Chrome slows a page down, but not its workers: the painter waits by itself, for as long as a slower one would work.
  const inPainter = (/** @type {number} */ slow) => {
    const send = self.postMessage.bind(self)
    /** @type {any[][] | null} */
    let held = null
    let since = 0
    self.addEventListener('message', () => { since ||= performance.now() })
    Object.assign(self, {
      hold: () => { held ??= [] },
      release() {
        const all = held ?? []
        held = null
        for (const one of all) send(.../** @type {[any, any]} */ (one))
      },
      postMessage(/** @type {any[]} */ ...one) {
        if (held) return held.push(one)
        if (slow > 1) for (const end = performance.now() + (performance.now() - since) * (slow - 1); performance.now() < end;);
        since = performance.now()
        send(.../** @type {[any, any]} */ (one))
      }
    })
  }
  await inEach(inPainter, slow)
  const cdp = await page.createCDPSession()
  if (slow) await cdp.send('Emulation.setCPUThrottlingRate', { rate: slow })
  const touch = (/** @type {'touchStart' | 'touchMove' | 'touchEnd'} */ type, /** @type {number[]} */ ...xs) => void cdp.send('Input.dispatchTouchEvent', { type, touchPoints: xs.map((x) => ({ x, y: 480 })) })

  for (let run = 0; run < Number(values.runs); run++) {
    const way = run % 2 ? -1 : 1
    if (!slow) await inEach(() => /** @type {any} */ (self).hold())
    const from = await page.evaluate(() => {
      const { cds, swipe } = /** @type {any} */ (window)
      swipe.rows.length = 0
      return cds.state.goal
    })
    for (let i = 0; i < FLICKS; i++) {
      const x = way > 0 ? 350 : 45
      touch('touchStart', x)
      for (let k = 1; k <= 6; k++) {
        touch('touchMove', x - way * k * 50)
        await wait(8)
      }
      touch('touchEnd')
      await wait(110)
    }
    const ended = await page.evaluate(() => performance.now())
    if (values.shots) await page.screenshot({ path: `shots/swipe-${values.page ? 'other' : 'this'}.png` })
    if (!slow) {
      await page.waitForFunction(() => Math.abs(/** @type {any} */ (window).cds.state.scroll - /** @type {any} */ (window).cds.state.goal) < 0.01, { timeout: 60000 })
      await wait(500)
      await inEach(() => /** @type {any} */ (self).release())
    }
    await page.waitForFunction(() => /** @type {any} */ (window).cds.ready(), { timeout: 60000 })
    await wait(300) // the picture that has them
    const { rows, lost, goal } = await page.evaluate(() => {
      const { cds, swipe } = /** @type {any} */ (window)
      return { rows: /** @type {{ t: number, cases: number, seen: number | null, own: boolean }[]} */ (swipe.rows), lost: swipe.lost, goal: cds.state.goal }
    })
    const isBlack = (/** @type {(typeof rows)[number]} */ r) => r.cases === 0 || (r.seen !== null && r.seen < rest.seen * BLACK)
    const lasts = rows.map((r, i) => Math.min(1000, (rows[i + 1]?.t ?? r.t) - r.t))
    const black = rows.reduce((sum, r, i) => sum + (isBlack(r) ? lasts[i] : 0), 0)
    const gaps = lasts.slice(0, rows.findIndex((r) => r.t > ended)).sort((a, b) => a - b)
    const own = (rows.find((r) => r.t > ended && r.own)?.t ?? NaN) - ended
    const said = `${Math.abs(goal - from)} discs went by in ${rows.length} pictures: black ${rows.filter(isBlack).length} of them, ${black.toFixed(0)} ms; own prints ${own.toFixed(0)} ms after the hand left; a picture ${gaps[gaps.length >> 1]?.toFixed(1)} ms, 95% under ${gaps[Math.floor(gaps.length * 0.95)]?.toFixed(1)}, worst ${gaps.at(-1)?.toFixed(0)}`
    if (slow) console.log(said)
    else {
      assert.ok(Math.abs(goal - from) > 20, `it did not go far: ${said}`)
      assert.equal(lost, 0, 'the graphics were lost')
      assert.equal(rows.filter(isBlack).length, 0, `the shelf went black: ${said}`)
      console.log(`ok  with no print made in time, ${said}`)
    }
    await wait(300)
  }

  if (!slow) {
    // The app opens: once its signature leaves there are cases, with no print made yet.
    await page.evaluateOnNewDocument(() => {
      sessionStorage.removeItem('signed')
      const w = /** @type {any} */ (window)
      w.opened = { left: 0, rows: [] }
      // Install the gate before the app can create a painter. A workercreated
      // handler runs too late to reliably hold the saved prints on a slow page.
      const WorkerBefore = w.Worker
      const held = /** @type {(() => void)[]} */ ([])
      let holding = true
      w.Worker = class extends WorkerBefore {
        /** @param {string} url @param {WorkerOptions} options */
        constructor(url, options) {
          super(url, options)
          if (!String(url).endsWith('/painter.js')) return
          const add = /** @type {any} */ (this).addEventListener.bind(this)
          this.addEventListener = (/** @type {string} */ type, /** @type {any} */ listener, /** @type {any} */ options) => {
            if (type !== 'message') return add(type, listener, options)
            return add(type, (/** @type {MessageEvent} */ event) => {
              const deliver = () => typeof listener === 'function' ? listener.call(this, event) : listener.handleEvent(event)
              if (holding) held.push(deliver)
              else deliver()
            }, options)
          }
        }
      }
      w.releasePainters = () => { holding = false; for (const deliver of held.splice(0)) deliver() }
      let cds = /** @type {any} */ (null)
      Object.defineProperty(w, 'cds', { get: () => cds, set(it) {
        cds = it
        const { draw } = it.stage
        it.stage.draw = (/** @type {any[]} */ ...how) => {
          draw(...how)
          const cover = document.getElementById('signature')
          if (!cover || cover.style.pointerEvents === 'none') w.opened.left ||= performance.now()
          if (w.opened.left) w.opened.rows.push(how[0].length)
        }
      } })
    })
    await page.reload({ waitUntil: 'domcontentloaded' })
    await page.waitForFunction(() => /** @type {any} */ (window).opened.left && performance.now() > /** @type {any} */ (window).opened.left + 1000, { timeout: 60000 })
    const { rows, shown } = await page.evaluate(() => ({ rows: /** @type {number[]} */ (/** @type {any} */ (window).opened.rows), shown: /** @type {any} */ (window).cds.shown() }))
    if (values.shots) await page.screenshot({ path: 'shots/swipe-opened.png' })
    assert.ok(!shown, 'the prints were made all the same')
    const none = rows.filter((cases) => !cases).length
    assert.equal(none, 0, `the shelf was black as the app opened: ${none} of ${rows.length} pictures`)
    await page.evaluate(() => /** @type {any} */ (window).releasePainters())
    await page.waitForFunction(() => /** @type {any} */ (window).cds.shown(), { timeout: 60000 })
    console.log(`ok  with no print made in time, the app opened on ${rows.at(-1)} cases, in each of ${rows.length} pictures`)
  }
  assert.deepEqual(wrong, [])
} finally {
  await close()
}
process.exit()
