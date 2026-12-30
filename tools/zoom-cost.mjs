// What each view costs at normal size and at the farthest, in a hidden browser that draws with the processor: the time
// of a picture, the memory of the browser, and what is drawn. Run in two checkouts, it compares them: a checkout that
// cannot go farther than normal measures normal twice. The times are of this machine and its processor: they compare
// one with another, and say nothing of a telephone's card.
//
//   node tools/zoom-cost.mjs --out branch.json [--frames 30] [--only upright|sideways|pc]
//   node tools/zoom-cost.mjs --compare main.json branch.json        a table, for the summary of a run
import { readFile, writeFile } from 'node:fs/promises'
import { parseArgs } from 'node:util'

const { values, positionals } = parseArgs({ allowPositionals: true, options: { out: { type: 'string' }, frames: { type: 'string', default: '30' }, only: { type: 'string' }, compare: { type: 'boolean' } } })

/** @typedef {{ where: string, view: string, size: 'normal' | 'farthest', zoom: number, ms: number, slow: number, cases: number, triangles: number, skins: number, textures: number, memory: number }} Row */

if (values.compare) {
  const [before, after] = await Promise.all(positionals.map(async (file) => /** @type {Row[]} */ (JSON.parse(await readFile(file, 'utf8')))))
  const of = (/** @type {Row[]} */ rows, /** @type {Row} */ like, size = like.size) => rows.find((r) => r.where === like.where && r.view === like.view && r.size === size)
  console.log('| where | view | size | picture ms: main normal, branch | cases | triangles (k) | textures MB: main normal, branch | browser MB: main normal, branch |')
  console.log('|---|---|---|---|---|---|---|---|')
  for (const row of after) {
    const main = of(before, row, 'normal')
    if (!main) continue
    console.log(`| ${row.where} | ${row.view} | ${row.zoom.toFixed(2)} | ${main.ms.toFixed(0)}, ${row.ms.toFixed(0)} | ${main.cases}, ${row.cases} | ${Math.round(main.triangles / 1000)}, ${Math.round(row.triangles / 1000)} | ${main.textures}, ${row.textures} | ${main.memory}, ${row.memory} |`)
  }
  process.exit()
}

const { openPage } = await import('./browser.mjs')
const { processMemory } = await import('./card.mjs')
const { openPhone } = await import('./made-phone.mjs')
const { pretendCollection } = await import('./pretend.mjs')
const wait = (/** @type {number} */ ms) => new Promise((resolve) => setTimeout(resolve, ms))
/** @type {Row[]} */
const rows = []

/** @param {import('puppeteer-core').Page} page @param {string} where @param {number} pid */
async function measure(page, where, pid) {
  const views = await page.$$eval('#views button', (all) => all.map((b) => /** @type {HTMLElement} */ (b).dataset.view ?? ''))
  for (const size of /** @type {const} */ (['normal', 'farthest'])) {
    for (const view of views) {
      await page.evaluate((view, far) => {
        const { cds } = /** @type {any} */ (window)
        cds.freeze(false)
        cds.still({ view, since: 99, scroll: 30, goal: 30 })
        for (const key of far ? '------' : '0') dispatchEvent(new KeyboardEvent('keydown', { key }))
        cds.wake()
      }, view, size === 'farthest')
      await wait(1500)
      await page.waitForFunction(() => /** @type {any} */ (window).cds.ready() && /** @type {any} */ (window).cds.zoom.z === /** @type {any} */ (window).cds.zoom.toZ, { timeout: 180000 })
      const row = await page.evaluate(async (frames) => {
        const { cds } = /** @type {any} */ (window)
        cds.freeze(true)
        const gl = cds.stage.renderer.getContext()
        const pixel = new Uint8Array(4)
        /** @type {number[]} */
        const times = []
        for (let i = 0; i < frames + 3; i++) {
          const from = performance.now()
          cds.still({ scroll: 30 + (i % 5) / 100, goal: 30 + (i % 5) / 100 })
          gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel) // waits until it is drawn
          if (i >= 3) times.push(performance.now() - from)
          await new Promise((resolve) => setTimeout(resolve, 0))
        }
        times.sort((a, b) => a - b)
        let bytes = 0
        for (const { skin } of cds.skins.values()) {
          for (const t of skin ? [skin.print, skin.print2, skin.front, skin.label] : []) if (t) bytes += t.image.width * t.image.height * 4 * (t.generateMipmaps ? 4 / 3 : 1)
        }
        return {
          zoom: cds.zoom.z, ms: times[times.length >> 1], slow: times[Math.floor(times.length * 0.95)], cases: cds.stage.drawn(),
          triangles: cds.stage.renderer.info.render.triangles, skins: cds.skins.size, textures: Math.round(bytes / 1e6)
        }
      }, Number(values.frames))
      const all = { where, view, size, ...row, memory: processMemory(pid) }
      rows.push(all)
      console.log(JSON.stringify(all))
    }
  }
}

const SCREENS = ['upright', 'sideways', 'pc']
if (values.only && !SCREENS.includes(values.only)) throw new Error(`--only takes ${SCREENS.join(', ')}`)
const wanted = (/** @type {string} */ screen) => !values.only || values.only === screen
for (const [screen, width, height] of /** @type {const} */ ([['upright', 412, 915], ['sideways', 915, 412]])) {
  if (!wanted(screen)) continue
  const phone = await openPhone({ discs: 120 })
  const { page, port } = phone
  try {
    await page.goto(`http://127.0.0.1:${port}/`)
    await page.waitForSelector('#music[open]')
    await page.tap('#choose')
    await page.waitForSelector('#done:not([hidden]):enabled', { timeout: 90000 })
    await page.tap('#done')
    await page.waitForFunction(() => /** @type {any} */ (window).cds?.shown(), { timeout: 180000 })
    await page.setViewport({ width, height, deviceScaleFactor: 1, isMobile: true, hasTouch: true })
    await wait(2500)
    await measure(page, `phone ${width}x${height}`, phone.pid)
  } finally {
    await phone.close()
  }
}
if (wanted('pc')) {
  const pc = await openPage({ width: 1280, height: 720, gpu: false, collection: pretendCollection(120), query: 'light&n=all' })
  try {
    await pc.page.evaluate(() => /** @type {any} */ (window).cds.freeze(false))
    await pc.page.waitForFunction(() => /** @type {any} */ (window).cds.ready(), { timeout: 180000 })
    await measure(pc.page, 'PC 1280x720', pc.pid)
  } finally {
    await pc.close()
  }
}
if (values.out) await writeFile(values.out, JSON.stringify(rows))
process.exit()
