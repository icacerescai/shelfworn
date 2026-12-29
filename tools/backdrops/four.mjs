// node tools/backdrops/four.mjs [phone] [--card fast|integrated] [--to folder]: the four pairs of theme and background, each with a disc, a comic and a book in
// front and with a disc open, in one picture for each: to be looked at together.
import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import sharp from 'sharp'
import { goTo, openBoth, STAGE, wait } from './app.mjs'

const { values, positionals } = parseArgs({ allowPositionals: true, options: { card: { type: 'string', default: 'fast' }, to: { type: 'string', default: join(STAGE, 'four') } } })
const phone = positionals.includes('phone')
const PAIRS = /** @type {const} */ ([['dark', 'plain'], ['dark', 'room'], ['light', 'plain'], ['light', 'room']])
const SCENES = /** @type {const} */ ([
  { id: 'disc', medium: 'music', view: 'arc', name: 'Take One Out' }, { id: 'comic', medium: 'comics', view: 'crate', name: 'Rain on Pier Four' },
  { id: 'book', medium: 'books', view: 'shelf', name: phone ? 'Violet Hours' : 'Letters to a Bridge' }, { id: 'open', medium: 'music', view: 'arc', name: 'Greenhouse' }
])
/** Two by two on the PC, and in a row the telephones. */
const [COLUMNS, GAP] = [phone ? 4 : 2, 16]
await mkdir(values.to, { recursive: true })
const { page, close, wrong } = await openBoth({ phone, gpu: values.card === 'integrated' ? 'integrated' : true, query: phone ? '' : 'full&sharp=1', width: 1600, height: 900 })
try {
  for (const { id, ...to } of SCENES) {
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
      await page.evaluate(() => /** @type {any} */ (window).cds.hud.come(20000))
      await wait(900)
      pictures.push(Buffer.from(await page.screenshot()))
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
