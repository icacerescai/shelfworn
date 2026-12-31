// The five views on a phone held upright beside the PC's: the same discs, and the PC's picture through a tall window.
//
//   node tools/views-beside.mjs [--gpu]     shots/beside-<view>.png
import { cp, mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { openLibrary } from '../server/library/library.mjs'
import { openPage } from './browser.mjs'
import { flacFile } from './made.mjs'

const { values } = parseArgs({ options: { gpu: { type: 'boolean' }, query: { type: 'string', multiple: true, default: [''] }, out: { type: 'string', default: 'beside' } } })
const wait = (/** @type {number} */ ms) => new Promise((resolve) => setTimeout(resolve, ms))
const root = await mkdtemp(join(tmpdir(), 'shelfworn-beside-'))
const drawn = fileURLToPath(new URL('../web/discs/covers/', import.meta.url))
const covers = await readdir(drawn)
await Promise.all(Array.from({ length: 60 }, async (_, i) => {
  const dir = join(root, 'Music', `Artist ${String(i).padStart(2, '0')}`, `${1970 + (i % 50)} - Album ${i}`)
  await mkdir(dir, { recursive: true })
  await cp(join(drawn, covers[i % covers.length]), join(dir, 'cover.webp'))
  await writeFile(join(dir, '01.flac'), flacFile({ artist: `Artist ${i}`, album: `Album ${i}`, title: 'Song', number: 1, year: 1970 + (i % 50) }, { seconds: 180 }))
}))
const library = await openLibrary({ data: join(root, 'data'), find: async () => [] })
await library.setFolders([join(root, 'Music')])
while (library.status().phase !== 'ready') await wait(50)

const PC = { width: 1920, height: 1080, deviceScaleFactor: 1 }
const PHONE = { width: 393, height: 851, deviceScaleFactor: 2.75, isMobile: true, hasTouch: true }
const { page, close, port } = await openPage({ ...PC, gpu: Boolean(values.gpu), library })
await mkdir('shots', { recursive: true })
try {
  for (const [name, size, query] of /** @type {[string, import('puppeteer-core').Viewport, string][]} */ ([['pc', PC, 'full'], ...values.query.map((q, i) => /** @type {const} */ ([`phone${i}`, PHONE, `light&sharp=1${q ? `&${q}` : ''}`]))])) {
    await page.setViewport(size)
    await page.goto(`http://127.0.0.1:${port}/?${query}`)
    await page.waitForFunction(() => /** @type {any} */ (window).cds?.shown() && /** @type {any} */ (window).cds.ready(), { timeout: 60000 })
    for (const view of await page.$$eval('#views button', (all) => all.map((b) => /** @type {HTMLElement} */ (b).dataset.view ?? ''))) {
      await page.evaluate((v) => { const { cds } = /** @type {any} */ (window); cds.show(v); Object.assign(cds.state, { goal: 24, scroll: 24 }); cds.wake() }, view)
      await wait(2200)
      const cost = await page.evaluate(() => { const { cds } = /** @type {any} */ (window); const { calls, triangles } = cds.stage.renderer.info.render; return { placed: cds.placed().length, seen: cds.placed().filter((/** @type {any} */ p) => p.seen).length, calls, triangles, skins: cds.skins.size } })
      console.log(name, view, JSON.stringify(cost))
      await page.screenshot({ path: `shots/${values.out}-${view}-${name}.png` })
    }
  }
} finally {
  await close()
  await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(() => {})
}
