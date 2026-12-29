// node tools/comics/lit.mjs [folder]: the volume the keys are on has a light along its edge, on the shelf and out of it, be its
// cover black, white or in colours; and with the mouse it is as it was, pixel for pixel. A hidden Chrome without the graphics
// card. With a folder, its pictures are left there.
import assert from 'node:assert/strict'
import { Buffer } from 'node:buffer'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import process from 'node:process'
import sharp from 'sharp'
import { zipOf } from '../reader/zip.mjs'
import { comicsCome, openApp, settled, wait } from './app.mjs'

const [shots] = process.argv.slice(2)
if (shots) await mkdir(shots, { recursive: true })
const place = await mkdtemp(join(tmpdir(), 'shelfworn-lit-'))
const flat = (/** @type {string} */ fill) => `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="900"><defs><linearGradient id="g" x2="1" y2="1"><stop stop-color="#c8372d"/><stop offset="0.5" stop-color="#e0a43c"/><stop offset="1" stop-color="#2b6f86"/></linearGradient></defs><rect width="600" height="900" fill="${fill}"/></svg>`
const COVERS = { Black: '#000', Colours: 'url(#g)', White: '#fff' }
for (const [name, fill] of Object.entries(COVERS)) {
  const page = await sharp(Buffer.from(flat(fill))).jpeg({ quality: 95 }).toBuffer()
  await writeFile(join(place, `${name} 01.cbz`), zipOf(Array.from({ length: 24 }, (_, i) => [`${String(i).padStart(3, '0')}.jpg`, page])))
}
// Always drawn as finely: by itself it draws coarser when the pictures come slowly, and every edge would be another between two of them.
const it = await openApp({ discs: 1, folders: [place], width: 1280, height: 720, query: 'auto&sharp=0.5' })
const { page } = it
try {
  await settled(it)
  await comicsCome(page, 'here', 3)
  await page.evaluate(() => /** @type {any} */ (window).cds.showCollection('comics'))
  await page.keyboard.press('Escape')
  await wait(2500)
  const mouse = async () => {
    await page.evaluate(() => void dispatchEvent(new PointerEvent('pointermove', { clientX: 5, clientY: 300, pointerType: 'mouse', isPrimary: true })))
    await wait(1200)
  }
  /** @param {string} name */
  const seen = async (name) => {
    // It has come to rest when nothing is drawn for a while. Two pictures the same do not say so: where each takes long, they are the same one.
    await page.evaluate(async () => {
      const pictures = () => /** @type {any} */ (window).cds.stage.renderer.info.render.frame
      const until = performance.now() + 30000
      for (let last = pictures(), calm = 0; calm < 10;) {
        if (performance.now() > until) throw new Error('it has not come to rest in 30 s')
        await new Promise(requestAnimationFrame)
        calm = pictures() === last ? calm + 1 : 0
        last = pictures()
      }
    })
    const png = await page.screenshot({ clip: { x: 340, y: 40, width: 600, height: 560 } })
    if (shots) await writeFile(join(shots, `${name}.png`), png)
    return sharp(png).removeAlpha().raw().toBuffer()
  }
  const linear = (/** @type {number} */ v) => (v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
  const light = (/** @type {Buffer} */ b, /** @type {number} */ i) => 0.2126 * linear(b[i]) + 0.7152 * linear(b[i + 1]) + 0.0722 * linear(b[i + 2]) + 0.05
  /** @param {string} what */
  async function check(what) {
    await mouse()
    const before = await seen(`${what}-off`)
    await page.keyboard.press(' ')
    await wait(1200)
    const lit = await seen(`${what}-on`)
    await mouse()
    const after = await seen(`${what}-after`)
    let [apart, other] = [0, 0]
    for (let i = 0; i < lit.length; i += 3) {
      const ratio = light(lit, i) / light(before, i)
      apart += Number(ratio > 2 || ratio < 0.5)
      other += Number(before[i] !== after[i] || before[i + 1] !== after[i + 1] || before[i + 2] !== after[i + 2])
    }
    console.log(`  ${what}: ${apart} pixels stand out, ${other} are others once the mouse moves`)
    return { what, apart, other }
  }
  const all = []
  for (const [slot, name] of Object.keys(COVERS).entries()) {
    await page.evaluate((slot) => {
      const { cds } = /** @type {any} */ (window)
      cds.state.goal = slot
      cds.wake()
    }, slot)
    await wait(1500)
    all.push(await check(`${name}-shelf`))
    await page.keyboard.press('Enter')
    await page.waitForFunction(() => /** @type {any} */ (window).cds.comics.holds() === 'hand', { timeout: 20000 })
    await wait(1200)
    all.push(await check(`${name}-out`))
    await page.keyboard.press('Escape')
    await page.waitForFunction(() => !(/** @type {any} */ (window).cds.comics.holds()), { timeout: 20000 })
    await wait(500)
  }
  for (const { what, other } of all) assert.equal(other, 0, `${what}: with the mouse it is not as it was`)
  for (const { what, apart } of all) assert.ok(apart > 500, `${what}: nothing says that the keys are on it`)
  assert.deepEqual(it.wrong, [])
  console.log('ok  the volume the keys are on is lit, black, white or in colours, and with the mouse it is as it was')
} finally {
  await it.close()
  await rm(place, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(() => {})
}
