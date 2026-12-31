// node web/tools/flow.mjs: the whole way through as a telephone, only by touch: in, along the row, a disc out, its
// lid, a track, Support, Download and back. Times every frame, with the processor held to a quarter. The graphics
// card is this computer's: the numbers tell of the page's own work, not of a telephone's card.
import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { visit } from './visit.mjs'

const SLOWER = 4
/** No step takes this long unless it is stuck. */
const LATE = 20000
const v = await visit({ screen: 'phone' })
const { page, wait } = v
const until = (/** @type {string} */ what) => page.waitForFunction(`(({ state, now }) => ${what})(window.cds)`, { timeout: 15000 })
const tap = (/** @type {number} */ x, /** @type {number} */ y) => page.touchscreen.tap(x, y)
const slide = async (/** @type {number} */ from, /** @type {number} */ to, y = 400) => {
  const step = (to - from) / 14
  await page.touchscreen.touchStart(from, y)
  for (let i = 1; i <= 14; i++) {
    await page.touchscreen.touchMove(from + step * i, y)
    await wait(16)
  }
  await page.touchscreen.touchEnd()
}
/** @type {[string, () => Promise<unknown>][]} */
const STEPS = [
  ['entrance', async () => {
    await page.tap('#enter')
    await page.waitForSelector('#enter', { hidden: true, timeout: 25000 })
    await wait(1500)
  }],
  ['along the row', async () => {
    const was = await page.evaluate('window.cds.state.goal')
    await slide(320, 80)
    await until(`state.goal !== ${was} && Number.isInteger(state.goal)`)
    await wait(1200)
  }],
  ['another view', async () => {
    await page.tap('#views [data-view=floor]')
    await wait(2000)
    await page.tap('#views [data-view=crate]')
    await wait(2000)
  }],
  ['a disc out', async () => {
    // To one with music, wherever the finger left the row.
    for (let tries = 0; tries < 6 && !(await page.evaluate(() => {
      const { cds } = /** @type {any} */ (window)
      return cds.albums.length && /^(open-goldberg|stay-awake|salt-road|tale|waltz|static-garden|meditation|roller-disco|cliff-road|ambient-bounce|night-bus|take-one-out)$/.test(cds.rows.album(Math.round(cds.state.goal)).id)
    })); tries++) {
      await slide(320, 80)
      await wait(1200)
    }
    await tap(196, 380)
    await until('state.chosen')
    await wait(1300)
  }],
  ['its lid, and a track', async () => {
    await tap(196, 390)
    await until('state.chosen?.open > 0.95')
    await wait(500)
    await page.tap('#play')
    await until('now.playing')
    await wait(1500)
    // A line of the list, where the app says it is.
    const was = await page.evaluate('window.cds.now.trackId')
    for (let y = 470; y < 700 && (await page.evaluate('window.cds.now.trackId')) === was; y += 24) {
      await tap(110, y)
      await wait(350)
    }
    assert.notEqual(await page.evaluate('window.cds.now.trackId'), was, 'no line of the list answered')
    await wait(1000)
  }],
  ['support', async () => {
    await page.tap('[data-tab=support]')
    await page.waitForSelector('#support-words:not([inert])')
    await wait(2200)
  }],
  ['download', async () => {
    await page.tap('[data-tab=download]')
    await page.waitForSelector('#download-words:not([inert])')
    await wait(2200)
  }],
  ['back to the row', async () => {
    await page.tap('[data-tab=collection]')
    await until('!state.chosen && !state.then')
    await wait(1200)
  }]
]
const at = (/** @type {number[]} */ sorted, /** @type {number} */ k) => Number(sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * k))].toFixed(1))
try {
  await page.waitForSelector('#enter.ready', { timeout: 20000 })
  // What this browser itself takes for a frame with nothing to do.
  const idle = /** @type {number[]} */ (await page.evaluate(() => new Promise((resolve) => {
    /** @type {number[]} */
    const all = []
    let last = 0
    const tick = (/** @type {number} */ t) => {
      if (last) all.push(t - last)
      last = t
      if (all.length < 60) requestAnimationFrame(tick)
      else resolve(all)
    }
    requestAnimationFrame(tick)
  })))
  console.log(`waiting at the door, with nothing drawn: ${at(idle.sort((a, b) => a - b), 0.5)} ms a frame`)
  await (await page.createCDPSession()).send('Emulation.setCPUThrottlingRate', { rate: SLOWER })
  await page.evaluate(() => {
    const w = /** @type {any} */ (window)
    w.frames_ = []
    w.long_ = []
    let last = 0
    const tick = (/** @type {number} */ t) => {
      if (last) w.frames_.push(t - last)
      last = t
      requestAnimationFrame(tick)
    }
    requestAnimationFrame(tick)
    new PerformanceObserver((list) => {
      for (const e of /** @type {any[]} */ (list.getEntries())) {
        const scripts = e.scripts.map((/** @type {any} */ s) => `${Math.round(s.duration)} ms ${s.invoker} ${s.sourceFunctionName}@${s.sourceCharPosition}`)
        w.long_.push({ at: Math.round(e.startTime), ms: Math.round(e.duration), scripts })
      }
    }).observe({ type: 'long-animation-frame' })
  })
  /** @type {Record<string, object>} */
  const report = {}
  for (const [name, act] of STEPS) {
    await page.evaluate('window.frames_.length = 0')
    const began = Date.now()
    /** @type {NodeJS.Timeout | undefined} */
    let late
    await Promise.race([act(), new Promise((_, no) => (late = setTimeout(no, LATE, new Error(`Stuck in: ${name}`))))]).finally(() => clearTimeout(late))
    console.log(`${name}: ${Date.now() - began} ms`)
    for (const l of /** @type {any[]} */ (await page.evaluate('window.long_.splice(0)'))) console.log('   long:', JSON.stringify(l))
    const [times, level] = /** @type {[number[], number]} */ (await page.evaluate('[window.frames_.slice(1), window.cds.quality.level()]'))
    times.sort((a, b) => a - b)
    report[name] = { frames: times.length, middle: at(times, 0.5), p95: at(times, 0.95), worst: at(times, 1), over25ms: times.filter((t) => t > 25).length, level }
  }
  console.table(report)
  assert.deepEqual([v.errors, v.outside], [[], []])
  await mkdir('shots', { recursive: true })
  await writeFile('shots/flow.json', JSON.stringify(report, null, 2))
  console.log('ok  the whole way by touch, with no errors and nothing asked outside')
} catch (error) {
  console.error(error, await Promise.race([page.evaluate(() => {
    const { state, now } = /** @type {any} */ (window).cds
    return { goal: state.goal, out: state.chosen?.album.id, open: state.chosen?.open, waits: Boolean(state.then), now, page: document.body.dataset.page }
  }), wait(3000)]), v.errors)
  process.exitCode = 1
} finally {
  await v.close()
}
process.exit()
