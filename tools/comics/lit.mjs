// node tools/comics/lit.mjs [folder]: the volume the keys are on has a light along its edge, on the shelf and out of it, be its
// cover black or white; and with the mouse it is as it was, pixel for pixel. A hidden Chrome without the graphics
// card. With a folder, its pictures are left there.
import assert from 'node:assert/strict'
import { Buffer } from 'node:buffer'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import process from 'node:process'
import sharp from 'sharp'
import { zipOf } from '../reader/zip.mjs'
import { comicsCome, openApp, settled } from './app.mjs'

const [shots] = process.argv.slice(2)
if (shots) await mkdir(shots, { recursive: true })
const place = await mkdtemp(join(tmpdir(), 'shelfworn-lit-'))
const flat = (/** @type {string} */ fill) => `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="900"><rect width="600" height="900" fill="${fill}"/></svg>`
// The two that a light can be lost on.
const COVERS = { Black: '#000', White: '#fff' }
for (const [name, fill] of Object.entries(COVERS)) {
  const page = await sharp(Buffer.from(flat(fill))).jpeg({ quality: 95 }).toBuffer()
  await writeFile(join(place, `${name} 01.cbz`), zipOf(Array.from({ length: 24 }, (_, i) => [`${String(i).padStart(3, '0')}.jpg`, page])))
}
// Always drawn as finely: by itself it draws coarser when the pictures come slowly, and every edge would be another between two of them.
const it = await openApp({ discs: 1, folders: [place], width: 1280, height: 720, query: 'auto&sharp=0.5' })
const { page } = it
try {
  await settled(it)
  await comicsCome(page, 'here', 2)
  await page.evaluate(() => /** @type {any} */ (window).cds.showCollection('comics'))
  await page.keyboard.press('Escape')
  // Until the music has gone, what is asked of the shelf is answered for it.
  await page.waitForFunction(() => { const { cds } = /** @type {any} */ (window), s = cds.comics.state(); return cds.collection === 'comics' && s.ready && !s.coming }, { timeout: 40000 })
  const mouse = async () => {
    await page.evaluate(() => void dispatchEvent(new PointerEvent('pointermove', { clientX: 5, clientY: 300, pointerType: 'mouse', isPrimary: true })))
  }
  /** @param {string} name */
  const seen = async (name) => {
    // Three seconds of its clock, by hand: by its pictures nobody knows that it has come to rest, for some come more than a second after the last one.
    await page.evaluate(() => {
      const { cds } = /** @type {any} */ (window)
      cds.freeze(true)
      for (let i = 0; i < 30; i++) cds.advance(0.1)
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
    const lit = await seen(`${what}-on`)
    await mouse()
    const after = await seen(`${what}-after`)
    await page.evaluate(() => /** @type {any} */ (window).cds.freeze(false))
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
    all.push(await check(`${name}-shelf`))
    await page.keyboard.press('Enter')
    // Its finer cover comes a moment later, and would be another picture.
    await page.waitForFunction(() => { const { out } = /** @type {any} */ (window).cds.comics.state(); return out?.phase === 'held' && out.wears }, { timeout: 20000 })
    all.push(await check(`${name}-out`))
    await page.keyboard.press('Escape')
    await page.waitForFunction(() => { const { holds, going } = /** @type {any} */ (window).cds.comics.state(); return !holds && !going }, { timeout: 20000 })
  }
  for (const { what, other } of all) assert.equal(other, 0, `${what}: with the mouse it is not as it was`)
  for (const { what, apart } of all) assert.ok(apart > 500, `${what}: nothing says that the keys are on it`)
  assert.deepEqual(it.wrong, [])
  console.log('ok  the volume the keys are on is lit, black or white, and with the mouse it is as it was')
} finally {
  await it.close()
  await rm(place, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(() => {})
}
