// node tools/comics/shade.mjs [folder]: on the light page, the shadow behind a volume that shuts goes in with its cover: once
// that is over the volume there is nothing at its sides. A comic and a manga made here, whose spines are at either side.
// A hidden Chrome without the graphics card, and its clock moved by hand. With a folder, its pictures are left there.
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import process from 'node:process'
import sharp from 'sharp'
import { zipOf } from '../reader/zip.mjs'
import { comicsCome, openApp, settled } from './app.mjs'

const [shots] = process.argv.slice(2)
if (shots) await mkdir(shots, { recursive: true })
const place = await mkdtemp(join(tmpdir(), 'shelfworn-shade-'))
const picture = await sharp({ create: { width: 600, height: 900, channels: 3, background: '#24505a' } }).jpeg().toBuffer()
const VOLUMES = { Comics: 'Harbour 1', Manga: 'Lantern 1' }
for (const [folder, name] of Object.entries(VOLUMES)) {
  await mkdir(join(place, folder))
  await writeFile(join(place, folder, `${name}.cbz`), zipOf(Array.from({ length: 24 }, (_, i) => /** @type {[string, Buffer]} */ ([`${100 + i}.jpg`, picture]))))
}
const it = await openApp({ discs: 1, folders: [place], width: 1280, height: 720, query: 'auto&sharp=0.5' })
const { page } = it
try {
  await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'no-preference' }]) // GitHub's machine asks for less, and then it shuts at once
  await settled(it)
  await comicsCome(page, 'here', 2)
  await page.evaluate(() => { const { cds } = /** @type {any} */ (window); cds.theme.set('light'); cds.showCollection('comics') })
  await page.waitForFunction(() => { const { cds } = /** @type {any} */ (window), s = cds.comics.state(); return cds.collection === 'comics' && s.ready && !s.coming }, { timeout: 40000 })
  const bad = []
  for (const [folder, name] of Object.entries(VOLUMES)) {
    await page.evaluate((name) => { const { cds } = /** @type {any} */ (window); cds.choose(cds.rows.row().findIndex((/** @type {any} */ i) => i.volume && i.title === name)) }, name)
    await page.waitForFunction(() => { const { out } = /** @type {any} */ (window).cds.comics.state(); return out?.phase === 'held' && out.wears }, { timeout: 20000 })
    await page.evaluate(() => void /** @type {any} */ (window).cds.comics.open())
    await page.waitForFunction(() => /** @type {any} */ (window).cds.comics.state().reader?.ready, { timeout: 25000 })
    // On its first page there is no cover to shut.
    await page.evaluate(() => /** @type {any} */ (window).cds.comics.reader().turn(1))
    await page.waitForFunction(() => { const r = /** @type {any} */ (window).cds.comics.state().reader; return r.ready && r.page > 0 }, { timeout: 25000 })
    await page.evaluate(() => { const { cds } = /** @type {any} */ (window); cds.freeze(true); cds.comics.reader().close() })
    await page.waitForFunction(() => !/** @type {any} */ (window).cds.comics.state().reader, { timeout: 20000 })
    let looked = 0
    for (let i = 0; i < 80; i++) {
      const cover = await page.evaluate(() => { const { cds } = /** @type {any} */ (window); cds.advance(0.03); return cds.comics.state().out.cover })
      if (cover <= 0.001) break
      // At a quarter of its way the cover is wholly over the volume again.
      if (cover > 0.2 || i % 3) continue
      looked++
      const png = await page.screenshot()
      if (shots) await writeFile(join(shots, `${folder}-${i}.png`), png)
      const { data, info } = await sharp(png).removeAlpha().raw().toBuffer({ resolveWithObject: true })
      const light = (/** @type {number} */ x) => { const k = (Math.round(info.height * 0.45) * info.width + Math.round(info.width * x)) * 3; return data[k] + data[k + 1] + data[k + 2] }
      const [left, right] = [light(0.06) - light(0.27), light(0.94) - light(0.73)]
      if (Math.max(left, right) > 40) bad.push(`${folder}: with the cover at ${cover.toFixed(3)}, a shadow at its side (${left}, ${right})`)
    }
    assert.ok(looked > 1, `${folder}: it was seen shutting ${looked} times`)
    await page.evaluate(() => { const { cds } = /** @type {any} */ (window); cds.freeze(false); cds.comics.back() })
    await page.waitForFunction(() => { const { holds, going } = /** @type {any} */ (window).cds.comics.state(); return !holds && !going }, { timeout: 20000 })
  }
  assert.deepEqual(bad, [])
  assert.deepEqual(it.wrong, [])
  console.log('ok  the shadow of a volume that shuts goes in with its cover')
} finally {
  await it.close()
  await rm(place, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(() => {})
}
process.exit()
