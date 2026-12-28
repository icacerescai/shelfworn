// What the whole app takes of a small machine: the page's memory, what is on the graphics card, the processor and the
// pictures, with 500 discs and 50 heavy volumes, all made up, in each thing a person does. The card is counted from what the
// page asks of it, so it is the same without one: here the processor draws, and is slowed down as an old one.
//
//   node tools/limited.mjs [phone|windows ...] [--discs 500] [--comics folder] [--slow 4] [--rounds 12]
//
// `--comics`: with volumes that `makeHeavy` made before; without it there are only discs. `--rounds`: how many times it goes
// over all of it again, looking for what is not let go of. It fails when something goes over its limit.
import assert from 'node:assert/strict'
import { parseArgs } from 'node:util'
import { openApp } from './comics/app.mjs'
import { countCard, watchProcesses } from './processes.mjs'

const { values, positionals } = parseArgs({ allowPositionals: true, options: { discs: { type: 'string', default: '500' }, comics: { type: 'string' }, slow: { type: 'string', default: '4' }, rounds: { type: 'string', default: '12' } } })
const wait = (/** @type {number} */ ms) => new Promise((resolve) => setTimeout(resolve, ms))
/** @type {string[]} */
const bad = []

for (const where of positionals.length ? positionals : ['phone', 'windows']) {
  const phone = where === 'phone'
  const app = await openApp({ phone, discs: Number(values.discs), ...(phone ? { scale: 2.75 } : { width: 1366, height: 768, query: 'auto' }), folders: values.comics ? [values.comics] : undefined })
  const { page } = app
  const pid = Number(page.browser().process()?.pid)
  const seen = watchProcesses(pid)
  const cdp = await page.createCDPSession()
  const cds = (/** @type {string} */ what) => page.evaluate(`(() => { const { cds } = window; return ${what} })()`)
  const until = (/** @type {string} */ what, ms = 60000) => page.waitForFunction(`(() => { const { cds } = window; return ${what} })()`, { timeout: ms, polling: 100 })
  try {
    await page.evaluateOnNewDocument(countCard)
    await page.reload()
    await until('cds?.begun')
    if (!phone) await cds('cds.freeze(false)')
    await until('cds.shown()')
    if (phone && values.comics) {
      // Its comics, chosen as a person does.
      await page.evaluate(() => {
        /** @type {any} */ (window).cds.settings.open('general')
        const folders = /** @type {HTMLElement} */ (document.querySelector('[data-set=comicFolders]'))
        folders.click()
      })
      await page.waitForSelector('#comics .choose:enabled')
      await page.click('#comics .choose')
      await page.waitForSelector('#comics .folders input')
      await page.click('#comics > .row .main')
    }
    if (values.comics) {
      await until('cds.comics?.items.length > 0')
      await cds("cds.showCollection('music')")
      await until("cds.collection === 'music' && cds.shown()")
    }
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: Number(values.slow) })
    console.log(`${where}: ${values.discs} discs, ${await cds('cds.comics?.items.length ?? 0')} volumes, the processor ${values.slow} times slower`)
    console.log('                          page MB  heap MB  browser MB  card MB: textures  targets  shapes  drawings   processor %  pictures a second')
    /** @param {string} name @param {number} ms @param {() => Promise<unknown>} [act] */
    async function row(name, ms, act) {
      await act?.()
      const [cpu, drawn, from] = [seen.cpu(), await page.evaluate(() => /** @type {any} */ (window).cardHas().pictures), performance.now()]
      await wait(ms)
      const s = (performance.now() - from) / 1000
      const card = await page.evaluate(() => /** @type {any} */ (window).cardHas())
      const { usedSize } = await cdp.send('Runtime.getHeapUsage')
      const it = { page: seen.now().renderer ?? 0, browser: seen.now().browser ?? 0, heap: Math.round(usedSize / 1e6), ...card, cpu: Math.round(((seen.cpu() - cpu) / s) * 100), rate: (card.pictures - drawn) / s }
      console.log(`${name.padEnd(26)}${[it.page, it.heap, it.browser].map((v) => String(v).padStart(7)).join('  ')}${String(it.textures).padStart(20)}${String(it.targets).padStart(9)}${String(it.shapes).padStart(8)}${String(it.drawings).padStart(10)}${String(it.cpu).padStart(14)}${it.rate.toFixed(1).padStart(19)}`)
      return it
    }
    /** Until it draws no more for some seconds: without a card, what lasts a second takes several, and the glass of the controls changes a while after the shelf is still. */
    async function rest() {
      for (let [last, same, left] of [[-1, 0, 300]]) while (same < 15 && left--) {
        await wait(300)
        const { pictures } = await page.evaluate(() => /** @type {any} */ (window).cardHas())
        same = pictures === last ? same + 1 : 0
        last = pictures
      }
    }
    const along = (/** @type {number} */ from, /** @type {number} */ to) => page.evaluate(`(() => { const { cds } = window; cds.state.goal = ${from}; cds.wake(); let n = ${from}; clearInterval(window.going); window.going = setInterval(() => { cds.state.goal = ++n; cds.wake(); if (n >= ${to}) clearInterval(window.going) }, 120) })()`)
    await row('just opened', 1500)
    const still = await row('the shelf, still', 4000, rest)
    await row('going fast', 6000, () => along(0, 60))
    await row('still again', 3000, rest)
    await row('a disc in the hand', 3000, () => cds('cds.choose(Math.round(cds.state.goal))').then(() => wait(2500)))
    await row('and open', 3000, () => cds('cds.toggleLid()').then(() => wait(2500)))
    await cds('cds.leave()')
    await wait(1500)
    /** Everything once: along the shelf, a disc, and a volume when there are some. @param {number} n */
    async function round(n) {
      await along(n * 7, n * 7 + 20)
      await wait(3200)
      await cds('cds.choose(Math.round(cds.state.goal))')
      await wait(1500)
      await cds('cds.leave()')
      await wait(1200)
    }
    if (await cds('cds.comics?.items.length ?? 0')) {
      await row('the comics, still', 3000, async () => {
        await cds("cds.showCollection('comics')")
        await until("cds.collection === 'comics' && cds.shown() && cds.comics.state().ready")
        await wait(3000)
      })
      await row('going fast over them', 5000, () => along(0, 40))
      await row('still again', 3000, rest)
      await cds('cds.comics.take(cds.comics.items[0], 0)')
      await until("cds.comics.state().out?.phase === 'held'")
      await row('a volume in the hand', 2000, () => wait(2000))
      await cds('cds.comics.open()')
      await until("cds.comics.state().holds === 'reading'")
      await row('reading', 6000, () => wait(2500))
      await cds('cds.comics.back()')
      await until("cds.comics.state().holds === 'hand'")
      await cds('cds.comics.back()')
      await until('!cds.comics.state().holds && !cds.comics.state().going')
      await cds("cds.showCollection('music')")
      await until("cds.collection === 'music' && cds.shown()")
      await rest()
    }
    const first = await row('the discs again', 3000, () => round(0).then(rest))
    for (let n = 1; n <= Number(values.rounds); n++) await round(n)
    const last = await row(`after ${values.rounds} times more`, 3000, rest)
    await page.evaluate(() => {
      Object.defineProperty(document, 'hidden', { get: () => true })
      document.dispatchEvent(new Event('visibilitychange'))
    })
    const hidden = await row('hidden', 4000, () => wait(1000))
    /** @param {boolean} is @param {string} what */
    const check = (is, what) => void (is || bad.push(`${where}: ${what}`))
    for (const it of [still, first, last]) check(it.rate < 1, `it draws ${it.rate.toFixed(1)} pictures a second with nothing moving`)
    check(hidden.rate === 0, 'it draws while nobody sees it')
    check(last.textures - first.textures < 20 && last.heap - first.heap < 15, `it grows: ${first.textures} to ${last.textures} MB on the card, ${first.heap} to ${last.heap} of the page's own`)
  } finally {
    seen.end()
    await app.close()
  }
}
assert.deepEqual(bad, [])
console.log('ok: still it draws nothing, hidden neither, and nothing grows')
process.exit()
