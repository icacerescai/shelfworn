// node tools/comics/series.mjs [pc|phone ...] [--shots folder]: a series on the shelf, on a PC and on the page of the telephone.
// Few volumes go round as few discs do; the parts of a series go by their Roman numbers however their files are written; and of a
// volume whose first page is its whole jacket, the front is what is seen, before anybody says which way it is read and after.
// The volumes are drawn here. Without the graphics card, and one hidden Chrome at a time.
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import process from 'node:process'
import { parseArgs } from 'node:util'
import sharp from 'sharp'
import { VIEWS } from '../../src/views/index.js'
import { addFolder } from '../folders.mjs'
import { zipOf } from '../reader/zip.mjs'
import { comicsCome, openApp, settled, wait } from './app.mjs'

const { values, positionals } = parseArgs({ allowPositionals: true, options: { shots: { type: 'string', default: join('shots', 'series') } } })
const { shots } = values
await mkdir(shots, { recursive: true })
const root = await mkdtemp(join(tmpdir(), 'shelfworn-series-'))
let bad = 0
/** Each is told by itself: one that fails does not hide the next. @param {string} what @param {() => Promise<unknown>} act */
async function check(what, act) {
  const began = performance.now()
  try {
    await act()
    console.log(`  ok  ${what} (${Math.round(performance.now() - began)} ms)`)
  } catch (error) {
    bad++
    console.log(`  BAD ${what}: ${error instanceof Error ? error.message : error}`)
  }
}

// --- The volumes: fronts are red with their name in a band at the top, backs are blue with a pale box of text low down ---
const [W, H] = [382, 536]
const front = (/** @type {string} */ name, /** @type {number} */ n, x = 0) => `<g transform="translate(${x})"><rect width="${W}" height="${H}" fill="hsl(${(n * 5) % 20} 70% ${36 + (n % 4) * 4}%)"/><rect y="24" width="${W}" height="96" fill="#f3e6c8"/><text x="${W / 2}" y="86" font-family="Arial" font-weight="700" font-size="40" text-anchor="middle" fill="#201510">${name}</text>
  <circle cx="${90 + (n * 67) % 200}" cy="${250 + (n * 31) % 90}" r="${50 + (n * 13) % 40}" fill="hsl(${(n * 9) % 30} 80% 58%)"/><text x="${W / 2}" y="505" font-family="Arial" font-weight="700" font-size="80" text-anchor="middle" fill="#fff">${n}</text></g>`
const back = (/** @type {number} */ x) => `<g transform="translate(${x})"><rect width="${W}" height="${H}" fill="#1c3f8a"/><rect x="40" y="330" width="${W - 80}" height="150" fill="#c9d6ee"/></g>`
const jpeg = (/** @type {number} */ w, /** @type {string} */ inside) => sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${H}">${inside}</svg>`)).jpeg({ quality: 85 }).toBuffer()
const page = await sharp({ create: { width: 60, height: 90, channels: 3, background: '#f6f2e8' } }).jpeg().toBuffer()
/** @param {string} folder @param {string} name @param {Buffer} cover */
async function volume(folder, name, cover) {
  await mkdir(folder, { recursive: true })
  await writeFile(join(folder, `${name}.cbz`), zipOf([['000.jpg', cover], ...Array.from({ length: 70 }, (_, i) => /** @type {[string, Buffer]} */ ([`${String(i + 1).padStart(3, '0')}.jpg`, page]))]))
}
/** @param {string} place */
async function makeSeries(place) {
  const comics = join(root, place, 'Comic')
  for (let n = 1; n <= 12; n++) {
    const [two, chapters] = [String(n).padStart(2, '0'), `Cap. ${String(n * 10 - 9).padStart(3, '0')} - ${String(n * 10).padStart(3, '0')}`]
    // The first three are whole jackets: of what opens from the right, with the front at the left.
    await volume(join(comics, 'Wander'), `Wander - Vol. #${two} - ${chapters}`, await jpeg(n < 4 ? W * 2 : W, n < 4 ? front('WANDER', n) + back(W) : front('WANDER', n)))
    // And of what opens from the left, with it at the right.
    if (n < 9) await volume(join(comics, 'Harbour'), `Harbour ${two}`, await jpeg(n === 1 ? W * 2 : W, n === 1 ? back(0) + front('HARBOUR', n, W) : front('HARBOUR', n)))
  }
  const parts = /** @type {[string, string, boolean][]} */ ([['II', 'Battle of Salt', false], ['III', 'Stars at Sea', true], ['IV', 'Diamond Road', true], ['V', 'Vine and Gold', false], ['VI', 'Stone Water', false], ['VII', 'Steel Rails', false]])
  for (const [k, [roman, says, under]] of parts.entries()) for (const n of [1, 2, 10]) {
    const name = `Night's Long Journey Parte ${roman} ${says} Vol${under ? ' ' : '.'}${n}`
    await volume(join(comics, 'Night'), under ? name.replaceAll(' ', '_') : name, await jpeg(W, front(`PART ${roman}`, n + k * 40).replace(`>${n + k * 40}<`, `>${n}<`)))
  }
  return join(root, place)
}
const PARTS = ['II', 'III', 'IV', 'V', 'VI', 'VII'].flatMap((part) => [1, 2, 10].map((n) => `${part} ${n}`))
/** So many volumes of one series, and nothing else. @param {number} n */
async function few(n) {
  for (let i = 1; i <= n; i++) await volume(join(root, `few ${n}`, 'Comic', 'Harbour'), `Harbour ${i}`, await jpeg(W, front('HARBOUR', i)))
  return join(root, `few ${n}`)
}

/** @param {string} place @param {string} folder @param {number} count @param {number} [discs] */
async function openWith(place, folder, count, discs = 4) {
  const phone = place === 'phone'
  const app = await openApp({ phone, discs, folders: [folder], ...(phone ? {} : { width: 1366, height: 768 }) })
  const { page } = app
  if (phone) await addFolder(page)
  await page.waitForFunction(() => /** @type {any} */ (window).cds?.begun, { timeout: 60000 })
  await comicsCome(page, place, count)
  await page.evaluate(() => /** @type {any} */ (window).cds.tutorial.dismiss?.())
  await show(app, 'comics')
  return app
}
/** @param {Awaited<ReturnType<typeof openApp>>} app @param {string} what */
async function show(app, what) {
  await app.page.evaluate((what) => /** @type {any} */ (window).cds.showCollection(what), what)
  await app.page.waitForFunction((what) => /** @type {any} */ (window).cds.collection === what && !/** @type {any} */ (window).cds.state.then, { timeout: 20000 }, what)
  await settled(app)
}

for (const place of positionals.length ? positionals : ['pc', 'phone']) {
  const app = await openWith(place, await makeSeries(place), 38)
  const { page } = app
  const shot = (/** @type {string} */ name) => page.screenshot({ path: /** @type {`${string}.png`} */ (join(shots, `${place}-${name}.png`)) })
  const row = () => page.evaluate(() => /** @type {any} */ (window).cds.rows.row().map((/** @type {any} */ i) => ({ series: i.volume.series, number: i.volume.number })))
  try {
    await check(`${place}: the parts of a series go from II to VII, and in each its volumes from 1 to 10`, async () => {
      const night = (await row()).filter((/** @type {any} */ v) => v.series.startsWith('Night'))
      assert.deepEqual(night.map((/** @type {any} */ v) => `${/Parte (\S+)/.exec(v.series)?.[1]} ${v.number}`), PARTS)
    })
    await check(`${place}: volumes that say their chapters are one series`, async () => {
      assert.deepEqual((await row()).filter((/** @type {any} */ v) => v.series === 'Wander').map((/** @type {any} */ v) => v.number), Array.from({ length: 12 }, (_, i) => i + 1))
    })
    const placeOf = (/** @type {string} */ file) => page.evaluate((file) => { const { cds } = /** @type {any} */ (window); return cds.rows.row().findIndex((/** @type {any} */ i) => i.title === file) }, file)
    /** How red and how blue the volume in the hand is: which of its two sides is in front. @param {string} title @param {string} name */
    const inFront = async (title, name) => {
      const at = await placeOf(title)
      assert.ok(at >= 0, `${title} is on the shelf`)
      await page.evaluate((at) => /** @type {any} */ (window).cds.choose(at), at)
      await page.waitForFunction(() => /** @type {any} */ (window).cds.comics.state().holds === 'hand', { timeout: 20000 })
      await settled(app)
      await wait(900)
      const file = Buffer.from(await shot(name))
      const { width = 0, height = 0 } = await sharp(file).metadata()
      const { channels: [r, , b] } = await sharp(file).extract({ left: Math.round(width * 0.42), top: Math.round(height * 0.42), width: Math.round(width * 0.16), height: Math.round(height * 0.16) }).stats()
      await page.evaluate(() => /** @type {any} */ (window).cds.comics.back())
      await page.waitForFunction(() => !/** @type {any} */ (window).cds.comics.state().holds, { timeout: 20000 })
      return r.mean > b.mean * 1.3 ? 'front' : b.mean > r.mean * 1.3 ? 'back' : `neither: red ${r.mean}, blue ${b.mean}`
    }
    const side = async (/** @type {string} */ to) => {
      await page.evaluate((to) => /** @type {any} */ (window).cds.comics.setSide(to), to)
      await settled(app)
    }
    await check(`${place}: of a whole jacket, what looks like the other fronts of its series is in front, whichever half it is`, async () => {
      await page.evaluate((at) => { const { cds } = /** @type {any} */ (window); cds.state.goal = at }, await placeOf('Wander 2'))
      await wait(3000)
      await settled(app)
      await shot('jackets')
      assert.deepEqual([await inFront('Wander 1', 'wander-1'), await inFront('Wander 3', 'wander-3'), await inFront('Harbour 1', 'harbour-1')], ['front', 'front', 'front'])
    })
    await check(`${place}: once the person says which way it is read, that decides`, async () => {
      await side('ltr')
      assert.deepEqual([await inFront('Wander 1', 'wander-1-ltr'), await inFront('Harbour 1', 'harbour-1-ltr')], ['back', 'front'])
      await side('rtl')
      assert.deepEqual([await inFront('Wander 1', 'wander-1-rtl'), await inFront('Harbour 1', 'harbour-1-rtl')], ['front', 'back'])
      await side('auto')
      assert.equal(await inFront('Wander 2', 'wander-2'), 'front')
    })
    assert.deepEqual(app.wrong, [])
  } finally {
    await app.close()
  }

  for (const n of [1, 2, 3]) {
    const app = await openWith(place, await few(n), n, n)
    const { page } = app
    const standing = () => page.evaluate(() => /** @type {any} */ (window).cds.placed().map((/** @type {any} */ p) => p.album))
    try {
      /** How many places each view has. @type {Record<string, Record<string, number>>} */
      const places = { comics: {}, music: {} }
      for (const what of ['comics', 'music']) {
        await show(app, what)
        for (const { id } of VIEWS) {
          await page.evaluate((id) => /** @type {any} */ (window).cds.show(id), id)
          await wait(1000)
          await settled(app)
          const them = await standing()
          places[what][id] = them.length
          if (what === 'comics') {
            assert.equal(new Set(them).size, n, `${id}: ${n} volumes`)
            await page.screenshot({ path: join(shots, `${place}-few-${n}-${id}.png`) })
          } else if (id === VIEWS[0].id) await page.screenshot({ path: join(shots, `${place}-few-${n}-${id}-discs.png`) })
        }
      }
      await check(`${place}: ${n} of a kind fill the shelf in every view, volumes as discs`, async () => {
        for (const { id } of VIEWS) assert.ok(places.comics[id] > n && places.comics[id] === places.music[id], `${id}: ${places.comics[id]} volumes and ${places.music[id]} discs`)
      })
      await check(`${place}: past the last of ${n} comes the first`, async () => {
        await show(app, 'comics')
        const at = () => page.evaluate(() => { const { cds } = /** @type {any} */ (window); return { goal: cds.state.goal, id: cds.rows.album(cds.state.goal).id } })
        const from = await at()
        for (let i = 0; i < n; i++) await page.keyboard.press('ArrowRight')
        await wait(700)
        const to = await at()
        assert.deepEqual([Math.abs(to.goal - from.goal), to.id], [n, from.id])
      })
      assert.deepEqual(app.wrong, [])
    } finally {
      await app.close()
    }
  }
}
await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(() => {})
console.log(bad ? `${bad} bad` : 'all well')
process.exit(bad ? 1 : 0)
