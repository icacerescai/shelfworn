// node tools/backdrops/lights.mjs [--only alone,covers] [--to folder] [--theme light] [phone]: the lights of the room as they are seen in the app: each alone,
// all at rest, and what they do with covers of hard colours.
import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import sharp from 'sharp'
import { goTo, openBoth, STAGE, wait } from './app.mjs'

const { values, positionals } = parseArgs({ allowPositionals: true, options: { only: { type: 'string', default: 'alone,covers' }, covers: { type: 'string' }, to: { type: 'string', default: join(STAGE, 'lights') }, theme: { type: 'string', default: 'dark' } } })
const phone = positionals.includes('phone')
const COVERS = { white: 'Side A', green: 'Greenhouse', blue: 'Still Awake', orange: 'Letters to a Bridge', pink: 'Take One Out', magenta: 'Magenta Room', yellow: 'Yellow Hours', dark: 'Last Line Home', grey: 'Grey Weather' }
await mkdir(values.to, { recursive: true })
const { page, close, wrong } = await openBoth({ phone, query: phone ? '' : 'full&sharp=1' })
const shoot = async (/** @type {string} */ name) => {
  await page.evaluate(() => {
    document.getElementById('note')?.classList.remove('on')
    document.body.classList.remove('quiet');
    /** @type {any} */ (window).cds.wake()
  })
  await wait(330)
  const path = join(values.to, `${phone ? 'phone-' : ''}${name}${values.theme === 'light' ? '-light' : ''}.png`)
  await sharp(Buffer.from(await page.screenshot({ optimizeForSpeed: true }))).png({ compressionLevel: 5 }).toFile(path)
  console.log(path)
}
try {
  await wait(700)
  // Everything is there at once: what is looked at is where it ends.
  await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }])
  await page.evaluate((theme) => {
    const { cds } = /** @type {any} */ (window)
    cds.theme.set(theme)
    cds.hud.come(6e6)
  }, values.theme)
  await wait(1200)
  if (values.only.includes('alone')) {
    await goTo(page, { medium: 'music', view: 'crate', name: COVERS.white, backdrop: 'room' })
    await shoot('rest')
    const names = await page.evaluate(() => /** @type {any} */ (window).cds.backdrop.lamps().map((/** @type {any} */ l) => l.light.name))
    for (const name of names) {
      await page.evaluate((name) => {
        // As bright as with a cover of its own colour, so that its whole reach is seen.
        for (const { light, goal } of /** @type {any} */ (window).cds.backdrop.lamps()) goal.set(...light.drawn).multiplyScalar(light.name === name ? Math.max(1, light.up * 0.8) : 0)
      }, name)
      await shoot(`alone-${name}`)
    }
    await page.evaluate(() => /** @type {any} */ (window).cds.backdrop.set('plain'))
  }
  if (values.only.includes('covers')) for (const [name, title] of Object.entries(COVERS)) {
    if (values.covers && !values.covers.split(',').includes(name)) continue
    await goTo(page, { medium: title.startsWith('Letters') ? 'books' : 'music', view: 'crate', name: title, backdrop: 'room' })
    await shoot(`with-${name}`)
  }
} finally {
  await close()
  if (wrong.length) console.error('the page complained:', wrong)
}
process.exit(wrong.length ? 1 : 0)
