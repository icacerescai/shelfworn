// The app's own lettering, on the discs, the spines and the lids, as it is seen at a normal distance: the same scenes at
// the same size each time, on a PC's screen and on a telephone of 360 across. A person looks at what it leaves in shots/.
//
//   node tools/small-print.mjs [--gpu] [--as before] [--only phone|pc]
import { mkdir, readFile } from 'node:fs/promises'
import { parseArgs } from 'node:util'
import { fileURLToPath } from 'node:url'
import { openPage } from './browser.mjs'
import { openPhone } from './made-phone.mjs'
import { SEE } from './folders.mjs'

const { values } = parseArgs({ options: { gpu: { type: 'boolean' }, as: { type: 'string', default: 'now' }, only: { type: 'string' } } })
const dir = `shots/small-print/${values.as}`
await mkdir(dir, { recursive: true })

/** Made-up records with names as long as real ones are. */
const NAMES = [
  ['The Midnight Harbour', 'Letters from the Salt Road'],
  ['Ilse Varga Quartet', 'Rain on the Skylight'],
  ['Paper Lanterns', 'Stay Awake a Little'],
  ['Norberto Aguilar', 'Waltz for Nobody']
]
const TITLES = ['Harbour lights before dawn', 'Ninety miles of static', 'The quiet room', 'Cartography', 'Everything we left outside', 'Low tide', 'Interlude in two parts', 'A letter, unsent', 'Northbound', 'Goodnight, little machine']
const covers = await Promise.all(['salt-road', 'rain-skylight', 'stay-awake', 'waltz'].map((name) => readFile(fileURLToPath(new URL(`../web/discs/covers/${name}.webp`, import.meta.url)))))
const albums = Array.from({ length: 24 }, (_, i) => ({ id: `s${String(i).padStart(12, '0')}`, artist: NAMES[i % 4][0], title: NAMES[i % 4][1], year: 1991 + (i % 20), tracks: TITLES.length, discs: 1, hasCover: true }))
const collection = {
  albums,
  cover: async (/** @type {string} */ id) => ({ bytes: covers[Number(id.slice(1)) % covers.length], type: 'image/webp' }),
  tracks: (/** @type {string} */ id) => TITLES.map((title, i) => ({ id: `t${id.slice(1)}-${i}`, title, seconds: 200, disc: 1, number: i + 1 })),
  audio: async () => ({ path: '', size: 0, missing: 'file_gone' })
}

/** @param {import('puppeteer-core').Page} page @param {string} name */
async function scenes(page, name) {
  const wait = (/** @type {number} */ ms) => new Promise((resolve) => setTimeout(resolve, ms))
  const picture = async (/** @type {string} */ scene) => {
    await page.evaluate(() => {
      const { cds } = /** @type {any} */ (window)
      document.body.classList.add('quiet') // the buttons are not what is looked at
      for (let i = 0; i < 40; i++) cds.advance(0.1)
    })
    await wait(600)
    await page.evaluate(() => /** @type {any} */ (window).cds.render())
    await page.screenshot({ path: `${dir}/${name}-${scene}.png` })
    console.log(`${dir}/${name}-${scene}.png`)
  }
  await page.evaluate(() => {
    const { cds } = /** @type {any} */ (window)
    cds.hold(0)
    cds.freeze(true)
    cds.show('shelf')
    for (let i = 0; i < 40; i++) cds.advance(0.1)
  })
  await page.waitForFunction(() => /** @type {any} */ (window).cds.ready(), { timeout: 120000 })
  await picture('shelf')
  for (const [scene, open] of /** @type {const} */ ([['case', 0], ['open', 1]])) {
    await page.evaluate(async (open) => {
      const { cds } = /** @type {any} */ (window)
      await cds.bringClose(cds.albums[0], { yaw: 0, pitch: 0, open, opening: open === 1 })
    }, open)
    await page.waitForFunction(() => /** @type {any} */ (window).cds.state.chosen?.finer && /** @type {any} */ (window).cds.state.chosen.list, { timeout: 120000 })
    await picture(scene)
  }
}

for (const skin of ['translucent', 'classic']) {
  if (values.only !== 'phone') {
    const { page, close } = await openPage({ width: 1920, height: 1080, gpu: Boolean(values.gpu), query: `skin=${skin}&sharp=1`, collection: /** @type {any} */ (collection) })
    try {
      await scenes(page, `pc-${skin}`)
    } finally {
      await close()
    }
  }
  if (values.only !== 'pc') {
    const { page, port, close } = await openPhone({ gpu: Boolean(values.gpu), discs: albums.length, scale: 3, names: (i) => NAMES[i % 4] })
    try {
      await page.setViewport({ width: 360, height: 800, deviceScaleFactor: 3, isMobile: true, hasTouch: true })
      await page.goto(`http://127.0.0.1:${port}/?skin=${skin}`)
      await page.waitForSelector('#music[open]')
      await page.tap('#choose')
      await page.waitForSelector(SEE, { timeout: 90000 })
      await page.tap('#done')
      await page.waitForFunction(() => /** @type {any} */ (window).cds?.shown(), { timeout: 120000 })
      await scenes(page, `phone-${skin}`)
    } finally {
      await close()
    }
  }
}
process.exit()
