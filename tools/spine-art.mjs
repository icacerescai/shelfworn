// The cover on a spine is never stretched: a round picture is round there, on a case of one disc, of two, and on those of three and
// four, with a cover that is square, wide or tall; first in what is printed and then in the picture of the app, shut and seen from
// its spine, in both looks. A record with no cover has no picture
// Made-up discs.
//
//   node tools/spine-art.mjs [--gpu | --card integrated] [--shots <folder>]
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import sharp from 'sharp'
import { openLibrary } from '../server/library/library.mjs'
import { openPage } from './browser.mjs'
import { flacFile } from './made.mjs'

const { values } = parseArgs({ options: { gpu: { type: 'boolean' }, card: { type: 'string' }, shots: { type: 'string' } } })
const gpu = values.card === 'integrated' ? 'integrated' : Boolean(values.gpu)
const wait = (/** @type {number} */ ms) => new Promise((resolve) => setTimeout(resolve, ms))
if (values.shots) await mkdir(values.shots, { recursive: true })

/** By artist, which is their order on the shelf. */
const DISCS = [[1, 900, 900], [2, 900, 900], [3, 1200, 700], [4, 700, 1200], [2, 1200, 700]].map(([discs, w, h], i) => ({ discs, w, h, artist: `Artist ${i}`, title: `Round ${i}` }))
const root = await mkdtemp(join(tmpdir(), 'shelfworn-spine-'))
const music = join(root, 'Music')
for (const { discs, w, h, artist, title } of DISCS) {
  const dir = join(music, artist, title)
  await mkdir(dir, { recursive: true })
  await writeFile(join(dir, 'cover.png'), await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect width="${w}" height="${h}" fill="#1030c0"/><circle cx="${w / 2}" cy="${h / 2}" r="260" fill="#ff2010"/></svg>`)).png().toBuffer())
  for (let n = 0; n < discs * 2; n++) await writeFile(join(dir, `${n}.flac`), flacFile({ artist, album: title, title: `Song ${n}`, number: (n % 2) + 1, year: 1990, ...(discs > 1 ? { disc: Math.floor(n / 2) + 1 } : {}) }, { seconds: 5 }))
}
const library = await openLibrary({ data: await mkdtemp(join(root, 'data')), before: '' })
await library.setFolders([music])
await library.refresh()
const { page, close } = await openPage({ width: 1200, height: 800, scale: 2, gpu, library, first: true, query: gpu ? '' : 'light' })

/** How wide and how tall what is red is. @param {ArrayLike<number>} data @param {number} width @param {number} each */
function round(data, width, each) {
  let [x0, x1, y0, y1] = [Infinity, -1, Infinity, -1]
  for (let i = 0; i < data.length; i += each) {
    if (data[i] < 120 || data[i] < data[i + 1] * 2.4 || data[i] < data[i + 2] * 2.4) continue
    const [x, y] = [(i / each) % width, Math.floor(i / each / width)]
    ;[x0, x1, y0, y1] = [Math.min(x0, x), Math.max(x1, x), Math.min(y0, y), Math.max(y1, y)]
  }
  return { wide: x1 - x0 + 1, tall: y1 - y0 + 1 }
}

try {
  await page.waitForFunction(() => { const { cds } = /** @type {any} */ (window); return cds?.begun && cds.shown() }, { timeout: 90000 })
  // What is printed.
  for (const [w, h] of [[900, 900], [1200, 700], [700, 1200]]) for (const discs of [1, 2, 3, 4]) {
    const { data, width } = await page.evaluate(async (w, h, discs) => {
      const { spineLabel } = await import(/** @type {string} */ ('/src/art.js'))
      const cover = new OffscreenCanvas(w, h)
      const g = /** @type {OffscreenCanvasRenderingContext2D} */ (cover.getContext('2d'))
      g.fillStyle = '#1030c0'
      g.fillRect(0, 0, w, h)
      g.fillStyle = '#ff2010'
      g.beginPath()
      g.arc(w / 2, h / 2, 260, 0, 7)
      g.fill()
      const label = spineLabel(cover, { id: 'round', title: '', artist: '', year: 1990, tracks: 4, discs, hasCover: true })
      return { width: label.width, data: Array.from(label.getContext('2d').getImageData(0, 0, label.width, label.width).data) }
    }, w, h, discs)
    const { wide, tall } = round(data, width, 4)
    assert.ok(wide > width * 0.5, `${discs} discs, a cover of ${w} by ${h}: the circle is only ${wide} of ${width}`)
    assert.ok(Math.abs(wide / tall - 1) < 0.04, `${discs} discs, a cover of ${w} by ${h}: the circle is ${wide} by ${tall}`)
  }
  console.log('ok: printed, a circle is a circle with 1, 2, 3 and 4 discs')

  // A telephone draws nothing of a picture longer than this, and says so to nobody: the spine in the hand was blank there.
  const longest = await page.evaluate(async () => {
    const { spineLabel, blankCover } = await import(/** @type {string} */ ('/src/art.js'))
    return Math.max(...[1, 2].map((discs) => { const album = { id: 'near', title: 'Title', artist: 'Artist', year: 1990, tracks: 4, discs, hasCover: true }; const { width, height } = spineLabel(blankCover(album), album, 1024); return Math.max(width, height) }))
  })
  assert.ok(longest > 3800 && longest <= 4096, `the largest spine is ${longest} pixels long, and a card may take no more than 4096`)
  console.log('ok: the largest spine goes into any card')

  // With no cover there is none, and the words come first.
  const [bare, art] = await page.evaluate(async () => {
    const { spineLabel, blankCover } = await import(/** @type {string} */ ('/src/art.js'))
    return [false, true].map((hasCover) => {
      const album = { id: 'none', title: 'Title', artist: 'Artist', year: 1990, tracks: 4, discs: 1, hasCover }
      const label = spineLabel(blankCover(album), album)
      const { width, height } = label
      const { data } = label.getContext('2d').getImageData(0, 0, width, height)
      const at = (/** @type {number} */ y) => { const v = Array.from({ length: 60 }, (_, x) => data[(y * width + x + 34) * 4 + 1]); return Math.max(...v) - Math.min(...v) }
      return Array.from({ length: height }, (_, y) => at(y)).findIndex((v, y) => y > (hasCover ? width : 12) && v > 60) / width
    })
  })
  assert.ok(bare < 0.6 && art > 1, `the words begin at ${bare} with no cover and at ${art} with one, in widths of the spine`)
  console.log('ok: with no cover the words have its place')

  // And in the picture of the app, the case shut and turned to its spine.
  await page.evaluate(() => { const { cds } = /** @type {any} */ (window); cds.freeze(false); cds.theme.set('dark'); cds.tutorial.skip() })
  for (const look of ['translucent', 'classic']) {
    await page.evaluate((look) => /** @type {any} */ (window).cds.skin.set(look), look)
    await wait(600)
    for (const [i, { discs, w, h }] of DISCS.entries()) {
      await page.evaluate((i) => /** @type {any} */ (window).cds.choose(i), i)
      await page.waitForFunction(() => { const { state } = /** @type {any} */ (window).cds; return state.chosen && state.near === 1 }, { timeout: 60000 })
      await page.evaluate(() => { const { cds } = /** @type {any} */ (window); cds.state.chosen.yaw = Math.PI / 2; cds.wake() })
      await wait(500)
      const shot = Buffer.from(await page.screenshot({ type: 'png' }))
      if (values.shots) await writeFile(join(values.shots, `${look}-${i}.png`), shot)
      const { data, info } = await sharp(shot).removeAlpha().raw().toBuffer({ resolveWithObject: true })
      const { wide, tall } = round(data, info.width, 3)
      assert.ok(wide > 12, `${look}, ${discs} discs: the picture is not seen on the spine`)
      // From the side, the art's far end is a little farther, and the wear takes a pixel of it.
      assert.ok(Math.abs(wide / tall - 1) < 0.1, `${look}, ${discs} discs, a cover of ${w} by ${h}: on the case the circle is ${wide} by ${tall}`)
      console.log(`${look}, ${discs} discs, ${w} by ${h}: ${wide} by ${tall}`)
      await page.evaluate(() => /** @type {any} */ (window).cds.leave())
      await page.waitForFunction(() => { const { state } = /** @type {any} */ (window).cds; return !state.chosen && state.near === 0 }, { timeout: 60000 })
    }
  }
  console.log('ok: on the case too, in both looks')
} finally {
  await close()
  await rm(root, { recursive: true, force: true }).catch(() => {})
}
process.exit()
