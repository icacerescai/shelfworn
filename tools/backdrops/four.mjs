// node tools/backdrops/four.mjs [phone] [--card fast|integrated] [--only open,hand] [--to folder]: the four pairs of theme and background, each with a disc,
// a comic and a book in front, a disc open, a comic and a book in the hand and both being read, in one picture for each: to be looked at together.
import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import sharp from 'sharp'
import { goTo, openBoth, STAGE, wait } from './app.mjs'

const { values, positionals } = parseArgs({ allowPositionals: true, options: { card: { type: 'string', default: 'fast' }, only: { type: 'string' }, to: { type: 'string', default: join(STAGE, 'four') } } })
const phone = positionals.includes('phone')
const PAIRS = /** @type {const} */ ([['dark', 'plain'], ['dark', 'room'], ['light', 'plain'], ['light', 'room']])
const BOOK = phone ? 'Violet Hours' : 'Letters to a Bridge'
const SCENES = /** @type {const} */ ([
  { id: 'disc', medium: 'music', view: 'crate', name: 'Take One Out' }, { id: 'comic', medium: 'comics', view: 'crate', name: 'Rain on Pier Four' },
  { id: 'book', medium: 'books', view: 'shelf', name: BOOK }, { id: 'open', medium: 'music', view: 'crate', name: 'Greenhouse' },
  { id: 'hand', medium: 'books', view: 'shelf', name: BOOK }, { id: 'hand-comic', medium: 'comics', view: 'crate', name: 'Rain on Pier Four' },
  { id: 'reading', medium: 'books', view: 'shelf', name: BOOK }, { id: 'reading-comic', medium: 'comics', view: 'crate', name: 'Rain on Pier Four' }
])
const only = values.only?.split(',')
/** Two by two on the PC, and in a row the telephones. */
const [COLUMNS, GAP] = [phone ? 4 : 2, 16]
await mkdir(values.to, { recursive: true })
const { page, close, wrong } = await openBoth({ phone, gpu: values.card === 'integrated' ? 'integrated' : true, query: phone ? '' : 'full&sharp=1', width: 1600, height: 900 })
const until = (/** @type {string} */ what) => page.waitForFunction(what, { timeout: 30000 })
try {
  for (const { id, ...to } of SCENES.filter(({ id }) => !only || only.includes(id))) {
    /** @type {Buffer[]} */
    const pictures = []
    for (const [theme, background] of PAIRS) {
      await page.evaluate((theme) => /** @type {any} */ (window).cds.theme.set(theme), theme)
      await goTo(page, { ...to, backdrop: background })
      if (id === 'open') {
        await page.evaluate(() => { const { cds } = /** @type {any} */ (window); cds.choose(cds.state.goal) })
        await page.waitForFunction(() => /** @type {any} */ (window).cds.state.chosen?.list && /** @type {any} */ (window).cds.state.chosen.out > 0.99, { timeout: 15000 })
        await page.evaluate(() => /** @type {any} */ (window).cds.toggleLid())
        await page.waitForFunction(() => /** @type {any} */ (window).cds.state.chosen.open === 1, { timeout: 15000 })
      }
      const taken = /^(hand|reading)/.test(id)
      if (taken) {
        await page.evaluate(() => { const { cds } = /** @type {any} */ (window); cds.choose(Math.round(cds.state.goal)) })
        await until('cds.comics.holds() === "hand" && cds.comics.state().out?.phase === "held" && cds.comics.state().out.wears')
      }
      if (id.startsWith('reading')) {
        await page.evaluate(() => void /** @type {any} */ (window).cds.comics.open())
        await until('document.querySelector("dialog.comic-ask[open]") || cds.comics.holds() === "reading"')
        await page.evaluate(() => /** @type {HTMLElement | null} */ (document.querySelector('.comic-ask .ways button:last-child'))?.click())
        await until('cds.comics.holds() === "reading" && cds.comics.reader()?.state().ready')
        await wait(600)
        // Past the cover, for its paper to be seen.
        for (let n = 0; n < 2; n++) {
          await page.keyboard.press('ArrowRight')
          await wait(1500)
        }
      }
      await page.evaluate(() => /** @type {any} */ (window).cds.hud.come(20000))
      await wait(900)
      pictures.push(Buffer.from(await page.screenshot()))
      // Out of the reader, and then out of the hand.
      for (const end = Date.now() + 30000; taken && await page.evaluate(() => /** @type {any} */ (window).cds.comics.holds());) {
        if (Date.now() > end) throw new Error('it does not go back')
        await page.evaluate(() => { const { comics } = /** @type {any} */ (window).cds; if (/^(hand|reading)$/.test(comics.holds())) void comics.back() })
        await wait(400)
      }
      if (id === 'open') {
        await page.evaluate(() => /** @type {any} */ (window).cds.leave())
        await page.waitForFunction(() => !/** @type {any} */ (window).cds.state.chosen && /** @type {any} */ (window).cds.state.near < 0.01, { timeout: 15000 })
      }
    }
    const { width = 0, height = 0 } = await sharp(pictures[0]).metadata()
    const rows = Math.ceil(PAIRS.length / COLUMNS)
    const path = join(values.to, `${phone ? 'phone' : 'pc'}-${id}.png`)
    await sharp({ create: { width: COLUMNS * width + (COLUMNS - 1) * GAP, height: rows * height + (rows - 1) * GAP, channels: 3, background: '#808080' } })
      .composite(pictures.map((input, i) => ({ input, left: (i % COLUMNS) * (width + GAP), top: Math.floor(i / COLUMNS) * (height + GAP) }))).png({ compressionLevel: 7 }).toFile(path)
    console.log(path)
  }
} finally {
  await close()
  if (wrong.length) console.error('the page complained:', wrong)
}
process.exit()
