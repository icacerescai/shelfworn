// node tools/backdrops/shoot.mjs [pc|phone] [--only black,glow] [--shots music,comics] [--to folder]: pictures of what can stand behind the shelf,
// from the app itself, with the made-up collection. The same places of the shelf for each, and for plain black.
import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import sharp from 'sharp'
import { BACKDROPS } from '../../src/backdrop.js'
import { goTo, openBoth, STAGE, wait } from './app.mjs'

const { values, positionals } = parseArgs({ allowPositionals: true, options: { only: { type: 'string' }, shots: { type: 'string' }, to: { type: 'string', default: STAGE } } })
const phone = positionals.includes('phone')
/** @type {Record<string, { medium: string, view: string, name?: string, at?: number, out?: boolean }>} */
const SHOTS = phone
  ? { phone: { medium: 'music', view: 'arc', name: 'Coast Road' }, 'phone-comics': { medium: 'comics', view: 'arc', at: 5 }, 'phone-cascade': { medium: 'music', view: 'skewed', name: 'Coast Road' }, 'phone-wave': { medium: 'music', view: 'wave', name: 'Coast Road' }, 'phone-shelf': { medium: 'comics', view: 'shelf', at: 5 }, 'phone-crate': { medium: 'music', view: 'crate', name: 'Coast Road' } }
  : { music: { medium: 'music', view: 'skewed', name: 'Coast Road' }, comics: { medium: 'comics', view: 'arc', name: 'Bloom Circuit' }, books: { medium: 'books', view: 'arc', at: 4 }, out: { medium: 'music', view: 'arc', name: 'Coast Road', out: true }, wave: { medium: 'music', view: 'wave', name: 'Coast Road' }, dark: { medium: 'music', view: 'arc', name: 'Still Awake' }, white: { medium: 'music', view: 'arc', name: 'Side A' }, green: { medium: 'music', view: 'arc', name: 'Greenhouse' } }
const wanted = values.only?.split(',') ?? ['black', ...BACKDROPS]
await mkdir(values.to, { recursive: true })
const { page, close, wrong } = await openBoth({ phone })
await wait(900) // the last panel leaves
try {
  for (const [shot, to] of Object.entries(SHOTS)) {
    if (values.shots ? !values.shots.split(',').includes(shot) : !['music', 'comics', 'phone'].includes(shot)) continue
    for (const name of wanted) {
      await goTo(page, { ...to, backdrop: name === 'black' ? null : name })
      if (to.out) {
        await page.evaluate(async () => {
          const { cds } = /** @type {any} */ (window)
          if (!cds.state.chosen) await cds.bringClose(cds.rows.album(Math.round(cds.state.goal)), { open: 1, opening: true })
          cds.wake()
        })
        await wait(1200)
      }
      // With the controls there, as somebody who touches it sees them.
      await page.evaluate(() => {
        document.getElementById('note')?.classList.remove('on')
        document.body.classList.remove('quiet')
        const { cds } = /** @type {any} */ (window)
        cds.wake()
      })
      await wait(330)
      const picture = Buffer.from(await page.screenshot({ optimizeForSpeed: true }))
      const path = join(values.to, `${name}-${shot}.png`)
      await (phone ? sharp(picture).extract({ left: 0, top: 0, width: 1080, height: 2340 }) : sharp(picture)).png({ compressionLevel: 6 }).toFile(path)
      console.log(path)
    }
  }
} finally {
  await close()
  if (wrong.length) console.error('the page complained:', wrong)
}
process.exit(wrong.length ? 1 : 0)
