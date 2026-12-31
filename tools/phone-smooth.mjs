// How evenly the phone's page moves, and what each picture costs: the shelf under a finger, and a disc out, turned and
// brought closer. The processor is slowed down as a telephone's; the card is this PC's, or with --integrated
// the processor's own, so of it only what it is given
// counts: draws, triangles, copies in the middle of a picture (each makes a telephone's card start its tiles again),
// textures, and its time beside that of the shelf.
//
//   node tools/phone-smooth.mjs [--slow 6] [--page folder] [--level 1] [--integrated]     needs the card
import { parseArgs } from 'node:util'
import { openPhone } from './made-phone.mjs'
import { SEE } from './folders.mjs'

const { values } = parseArgs({ options: { slow: { type: 'string', default: '6' }, page: { type: 'string' }, level: { type: 'string' }, integrated: { type: 'boolean' } } })
const wait = (/** @type {number} */ ms) => new Promise((resolve) => setTimeout(resolve, ms))
const { page, port, close } = await openPhone({ gpu: values.integrated ? 'integrated' : true, discs: 60, given: values.page, more: ['--enable-webgl-developer-extensions', '--enable-privileged-webgl-extension'] })
await page.evaluateOnNewDocument(() => {
  const zero = () => ({ draws: 0, triangles: 0, copies: 0, copied: 0, sent: 0, mips: 0, rooms: 0, programs: 0 })
  const bench = { now: zero(), rows: /** @type {any[]} */ ([]), open: /** @type {any[]} */ ([]), long: /** @type {number[]} */ ([]), zero, gl: /** @type {any} */ (null), timer: /** @type {any} */ (null) }
  Object.assign(window, { bench })
  const P = /** @type {any} */ (WebGL2RenderingContext.prototype)
  const over = (/** @type {string} */ name, /** @type {(...a: any[]) => void} */ note) => {
    const was = P[name]
    P[name] = function (/** @type {any[]} */ ...a) {
      note(...a)
      return was.apply(this, a)
    }
  }
  const drew = (/** @type {number} */ mode, /** @type {number} */ n, times = 1) => {
    bench.now.draws++
    if (mode === 4) bench.now.triangles += (n / 3) * times
  }
  over('drawElements', (mode, n) => drew(mode, n))
  over('drawArrays', (mode, _f, n) => drew(mode, n))
  over('drawElementsInstanced', (mode, n, _t, _o, times) => drew(mode, n, times))
  over('drawArraysInstanced', (mode, _f, n, times) => drew(mode, n, times))
  over('blitFramebuffer', (x0, y0, x1, y1) => {
    bench.now.copies++
    bench.now.copied += Math.abs((x1 - x0) * (y1 - y0)) / 1e6
  })
  over('texSubImage2D', (...a) => (bench.now.sent += a.length > 7 ? (a[4] * a[5] * 4) / 1e6 : 0))
  over('texImage2D', (...a) => (bench.now.sent += a.length > 7 && a[8] ? (a[3] * a[4] * 4) / 1e6 : 0))
  over('generateMipmap', () => bench.now.mips++)
  over('renderbufferStorageMultisample', () => bench.now.rooms++)
  over('linkProgram', () => bench.now.programs++)
  const ask = window.requestAnimationFrame.bind(window)
  window.requestAnimationFrame = (then) => ask((t) => {
    const { gl, timer } = bench
    const query = gl && timer ? gl.createQuery() : null
    if (query) gl.beginQuery(timer.TIME_ELAPSED_EXT, query)
    const from = performance.now()
    bench.now = zero()
    then(t)
    if (query) gl.endQuery(timer.TIME_ELAPSED_EXT)
    const { cds } = /** @type {any} */ (window)
    const row = { t, ms: performance.now() - from, card: 0, query, level: cds?.quality?.level?.() ?? 0, ...bench.now }
    if (row.draws) bench.rows.push(row)
    if (query) bench.open.push(row)
    bench.open = bench.open.filter((r) => {
      if (!gl.getQueryParameter(r.query, gl.QUERY_RESULT_AVAILABLE)) return true
      r.card = gl.getQueryParameter(r.query, gl.QUERY_RESULT) / 1e6
      gl.deleteQuery(r.query)
      return false
    })
  })
  new PerformanceObserver((list) => bench.long.push(...list.getEntries().map((e) => Math.round(e.duration)))).observe({ entryTypes: ['longtask'] })
})
const cdp = await page.createCDPSession()
const touch = (/** @type {string} */ type, /** @type {[number, number][]} */ ...points) => cdp.send('Input.dispatchTouchEvent', { type: /** @type {any} */ (type), touchPoints: points.map(([x, y], id) => ({ x, y, id })) })
/** Fingers that go somewhere for a while. @param {number} ms @param {(k: number) => [number, number][]} at from 0 to 1 */
async function drag(ms, at) {
  await touch('touchStart', ...at(0))
  const from = performance.now()
  for (let k = 0; k < 1; k = Math.min(1, (performance.now() - from) / ms)) {
    await touch('touchMove', ...at(k))
    await wait(12)
  }
  await touch('touchEnd')
}
const [W, H] = [393, 851]
const round = (/** @type {number} */ k) => Math.sin(k * Math.PI * 4)
/** @type {[string, () => Promise<unknown>][]} */
const SCENES = [
  ['shelf, along', () => drag(2600, (k) => [[W / 2 + round(k) * 130, H * 0.55]])],
  ['a disc comes out', async () => {
    await page.evaluate(() => { const { cds } = /** @type {any} */ (window); cds.choose(Math.round(cds.state.goal)) })
    await wait(1600)
  }],
  ['out, turned', () => drag(2600, (k) => [[W / 2 + round(k) * 110, H / 2 + Math.cos(k * 9) * 60]])],
  ['out, two fingers', () => drag(2600, (k) => { const d = 70 + 60 * Math.abs(round(k / 2)); return [[W / 2 - d, H / 2], [W / 2 + d, H / 2 + 20]] })],
  ['out, close, turned', () => drag(2600, (k) => [[W / 2 + round(k) * 60, H / 2 + Math.cos(k * 9) * 40]])],
  ['it opens', async () => {
    await page.evaluate(() => { const { cds } = /** @type {any} */ (window); cds.zoom.toZ = 1; cds.zoom.toX = cds.zoom.toY = 0; cds.toggleLid() })
    await wait(1600)
  }],
  ['open, turned', () => drag(2600, (k) => [[W / 2 + round(k) * 110, H / 2 + Math.cos(k * 9) * 60]])]
]
try {
  await page.goto(`http://127.0.0.1:${port}/${values.level ? `?sharp=${values.level}` : ''}`)
  await page.waitForSelector('#music[open]')
  await page.tap('#choose')
  await page.waitForSelector(SEE, { timeout: 90000 })
  await page.tap('#done')
  await page.waitForFunction(() => /** @type {any} */ (window).cds?.shown() && /** @type {any} */ (window).cds.ready(), { timeout: 60000 })
  await page.evaluate(() => {
    const { bench, cds } = /** @type {any} */ (window)
    bench.gl = cds.stage.renderer.getContext()
    bench.timer = bench.gl.getExtension('EXT_disjoint_timer_query_webgl2')
  })
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: Number(values.slow) })
  await wait(1500)
  console.log('scene                 pictures  usual ms  worst  late  page ms (worst)  card  draws  triangles  copies  Mpx copied  MB sent  programs  buffers  level  long tasks')
  for (const [name, play] of SCENES) {
    if (name === 'a disc comes out') await wait(1500) // somebody looks before they touch
    await page.evaluate(() => { const { bench } = /** @type {any} */ (window); bench.rows.length = bench.long.length = 0 })
    await play()
    await wait(250)
    const r = await page.evaluate(() => {
      const { bench } = /** @type {any} */ (window)
      const rows = /** @type {any[]} */ (bench.rows)
      const gaps = rows.slice(1).map((r, i) => r.t - rows[i].t).filter((ms) => ms < 1000).sort((a, b) => a - b)
      const mean = (/** @type {string} */ k) => rows.reduce((sum, r) => sum + r[k], 0) / rows.length
      const sum = (/** @type {string} */ k) => rows.reduce((all, r) => all + r[k], 0)
      return { n: rows.length, usual: gaps[gaps.length >> 1], worst: gaps.at(-1) ?? 0, late: gaps.filter((g) => g > 25).length, page: mean('ms'), pageWorst: Math.max(...rows.map((r) => r.ms)), card: mean('card'), draws: mean('draws'), triangles: mean('triangles'), copies: mean('copies'), copied: mean('copied'), sent: sum('sent'), programs: sum('programs'), rooms: sum('rooms'), level: [...new Set(rows.map((r) => r.level))].join('>'), long: bench.long.join(' ') }
    })
    const f = (/** @type {number} */ v, d = 1, w = 7) => (v ?? 0).toFixed(d).padStart(w)
    console.log(`${name.padEnd(20)} ${f(r.n, 0, 6)} ${f(r.usual)} ${f(r.worst, 0)} ${f(r.late, 0, 5)}  ${f(r.page)} ${f(r.pageWorst, 0, 5)} ${f(r.card, 2)} ${f(r.draws, 0)} ${f(r.triangles, 0, 9)} ${f(r.copies)} ${f(r.copied, 2)} ${f(r.sent)} ${f(r.programs, 0, 4)} ${f(r.rooms, 0, 4)}  ${r.level}  ${r.long || '-'}`)
  }
} finally {
  await close()
}
process.exit()
