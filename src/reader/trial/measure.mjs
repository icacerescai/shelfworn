// node src/reader/trial/measure.mjs [manga|comic] [slow]: how long the reader takes, on a processor so many times slower (4).
// There is no graphics card here: Chrome paints with the processor. So what the page itself does is measured apart from the
// painting, and only the first says something of a phone.
import process from 'node:process'
import { fileURLToPath } from 'node:url'
import { openTrial, PHONE, wait } from './browser.mjs'

const FOLDER = fileURLToPath(new URL('../../../dist/reader', import.meta.url))
const [id = 'manga', slow = '4'] = process.argv.slice(2)
const rtl = id === 'manga'
const X = (/** @type {number} */ x) => (rtl ? 393 - x : x)
const part = (/** @type {number[]} */ all, /** @type {number} */ p) => [...all].sort((a, b) => a - b)[Math.min(all.length - 1, Math.floor(all.length * p))]
const say = (/** @type {number[]} */ all) => (all.length ? `half under ${part(all, 0.5).toFixed(1)} ms, 95 of 100 under ${part(all, 0.95).toFixed(1)}, the worst ${Math.max(...all).toFixed(1)} (${all.length})` : 'none')

for (const scale of [0.4, 2.75]) {
  const t = await openTrial(FOLDER, { screen: { ...PHONE, deviceScaleFactor: scale } })
  try {
    console.log(`\n${id}, ${Math.round(PHONE.width * scale)}x${Math.round(PHONE.height * scale)}, processor ${slow} times slower`)
    await t.page.evaluate(() => {
      const w = /** @type {any} */ (window)
      w.seen = { work: [], gaps: [], hand: [], long: [] }
      const ask = window.requestAnimationFrame.bind(window)
      let last = 0
      window.requestAnimationFrame = (act) => ask((now) => {
        const began = performance.now()
        act(now)
        w.seen.work.push(performance.now() - began)
        if (last && now > last && now - last < 1000) w.seen.gaps.push(now - last)
        last = now
      })
      addEventListener('pointermove', (e) => ask(() => w.seen.hand.push(performance.now() - e.timeStamp)))
      new PerformanceObserver((list) => w.seen.long.push(...list.getEntries().map((e) => e.duration))).observe({ entryTypes: ['longtask'] })
    })
    const fresh = () => t.page.evaluate(() => {
      const { seen } = /** @type {any} */ (window)
      const was = { ...seen }
      for (const name in seen) seen[name] = []
      return was
    })
    await t.cdp.send('Emulation.setCPUThrottlingRate', { rate: Number(slow) })
    const opened = await t.page.evaluate(async (id) => {
      const { trial } = /** @type {any} */ (window)
      const began = performance.now()
      await trial.read(id)
      while (!document.querySelector('.reader.open')) await new Promise((r) => setTimeout(r, 4))
      return performance.now() - began
    }, id)
    let was = await fresh()
    console.log(`  opens in ${Math.round(opened)} ms; tasks over 50 ms meanwhile: ${was.long.map(Math.round).join(', ') || 'none'}`)
    const began = performance.now()
    while (!(await t.state()).sharp || (await t.state()).memory.small < (rtl ? 200 : 32)) await wait(100)
    was = await fresh()
    console.log(`  all its small pages ${((performance.now() - began) / 1000).toFixed(1)} s after; tasks over 50 ms: ${was.long.map(Math.round).join(', ') || 'none'}`)

    for (let i = 0; i < 4; i++) await t.touch.slide([X(384), 600], [X(60), 500], 500)
    await t.rest()
    was = await fresh()
    console.log(`  a page in the hand\n    from the finger to the picture being asked for: ${say(was.hand)}\n    the page's own work for each picture: ${say(was.work)}\n    between pictures: ${say(was.gaps)}`)
    await t.touch.slide([X(386), 150], [X(386), 780], 1200, { lift: false })
    await t.touch.slide([X(386), 780], [X(386), 200], 900, { press: false })
    await t.rest()
    was = await fresh()
    console.log(`  the fan\n    from the finger to the picture being asked for: ${say(was.hand)}\n    the page's own work for each picture: ${say(was.work)}\n    between pictures: ${say(was.gaps)}\n    tasks over 50 ms: ${was.long.map(Math.round).join(', ') || 'none'}`)
    for (let i = 0; i < 12; i++) {
      await t.touch.tap(X(370), 400)
      await wait(230)
    }
    const { blank, memory } = await t.rest()
    const usedJSHeapSize = await t.page.evaluate(() => /** @type {any} */ (performance).memory.usedJSHeapSize)
    const small = (rtl ? 200 : 32) * 200 * 288 * 2
    console.log(`  after 12 taps, 4 a second: ${blank} times a page had nothing to show\n  in memory: ${memory.sharp} sharp pages, ${(memory.pixels * 4 / 1e6).toFixed(0)} MB; ${memory.small} small ones, ${(small / 1e6).toFixed(0)} MB; ${(usedJSHeapSize / 1e6).toFixed(0)} MB of the page's own`)
    if (t.wrong.length) throw new Error(t.wrong.join('; '))
  } finally {
    await t.close()
  }
}
process.exit()
