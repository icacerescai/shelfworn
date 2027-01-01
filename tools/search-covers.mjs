// What is found of the music wears the cover of its disc on the page of the Android app too, with a made-up Android half that
// takes its time: covers inside the songs and beside them, of discs the shelf has drawn and of others it has not, with the
// app on everything and on its music. Only a disc without a cover keeps the drawing. Nothing waits for them: the
// list is there first, and what was passed over while typing is not asked for.
//
//   node tools/search-covers.mjs [--shots <folder>]
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import sharp from 'sharp'
import { addFolder } from './folders.mjs'
import { flacFile } from './made.mjs'
import { openPhone } from './made-phone.mjs'
import { again as copied, makeShelves } from './made-shelves.mjs'

const { values } = parseArgs({ options: { shots: { type: 'string' } } })
if (values.shots) await mkdir(values.shots, { recursive: true })
const ok = (/** @type {string} */ text) => console.log(`ok  ${text}`)

const DISCS = 60
/** Discs with the word that is looked for, far from each other on the shelf. @type {Record<number, { title: string, cover: 'inside' | 'beside' | 'none' }>} */
const EYES = {
  0: { title: 'Glass Eye', cover: 'inside' }, 1: { title: 'Eye of Salt', cover: 'beside' }, 2: { title: 'Blind Eye', cover: 'none' },
  30: { title: 'Eye Level', cover: 'inside' }, 31: { title: 'Paper Eye', cover: 'beside' }
}
/** Each disc's cover, in a colour of its own to know it by. @param {number} i */
function drawn(i) {
  const [r, g, b] = [67, 131, 29].map((step) => 40 + ((i + 3) * step) % 200)
  const moon = `<svg xmlns="http://www.w3.org/2000/svg" width="900" height="900"><rect width="900" height="900" fill="rgb(${r},${g},${b})"/><circle cx="${300 + (i * 90) % 300}" cy="380" r="210" fill="#fff" opacity="0.5"/><path d="M0 700 Q225 ${560 + (i * 40) % 120} 450 700 T900 700 V900 H0Z" fill="#000" opacity="0.4"/></svg>`
  return sharp(Buffer.from(moon)).jpeg({ quality: 90 }).toBuffer()
}
/** What a picture is as one dot. @param {Buffer} jpeg */
const dotOf = async (jpeg) => [...await sharp(jpeg).resize(1, 1, { fit: 'fill', kernel: 'cubic' }).removeAlpha().raw().toBuffer()]
/** @type {Map<string, number[]>} */
const dots = new Map()
const root = await mkdtemp(join(tmpdir(), 'shelfworn-search-covers-'))
const songs = join(root, 'Music')
for (let i = 0; i < DISCS; i++) {
  const { title, cover } = EYES[i] ?? { title: `Evening ${i}`, cover: i % 2 ? 'inside' : 'beside' }
  const artist = `Artist ${String(i).padStart(2, '0')}`
  const dir = join(songs, artist, title)
  await mkdir(dir, { recursive: true })
  const jpeg = await drawn(i)
  if (EYES[i]) dots.set(artist, await dotOf(jpeg))
  if (cover === 'beside') await writeFile(join(dir, 'folder.jpg'), jpeg)
  for (let n = 1; n <= 3; n++) await writeFile(join(dir, `0${n}.flac`), flacFile({ artist, album: title, title: EYES[i] ? `Eye, part ${n}` : `Part ${n}`, number: n, year: 1970 + (i % 50), ...(cover === 'inside' ? { picture: jpeg } : {}) }))
}
const shelves = await makeShelves()
await copied(join(shelves, 'Comics', 'Salt Lantern'), join(songs, 'Comics', 'Salt Lantern'))

const { page, port, wrong, close } = await openPhone({ songs, reading: 15, scale: 2 })
/** What is listed: whose it is, the colour it wears or none, and whether the drawing is under it. */
const listed = () => page.$$eval('.search-result', (all) => all.map((e) => {
  const image = e.querySelector('img')
  let colour = null
  if (image?.complete && image.naturalWidth) {
    const c = Object.assign(document.createElement('canvas'), { width: 32, height: 32 })
    const g = /** @type {CanvasRenderingContext2D} */ (c.getContext('2d'))
    g.drawImage(image, 0, 0, 32, 32)
    const dots = g.getImageData(0, 0, 32, 32).data
    colour = [0, 1, 2].map((k) => Math.round(dots.filter((_, at) => at % 4 === k).reduce((sum, v) => sum + v, 0) / 1024))
  }
  return { says: e.querySelector('small')?.textContent ?? '', title: e.querySelector('strong')?.textContent ?? '', song: /:\d+$/.test(/** @type {HTMLElement} */ (e).dataset.entry ?? ''), id: /** @type {HTMLElement} */ (e).dataset.id ?? '', colour, drawn: Boolean(e.querySelector('.search-picture svg')) }
}))
const type = (/** @type {string} */ text) => page.$eval('#search-panel input', (e, text) => {
  const input = /** @type {HTMLInputElement} */ (e)
  input.value = text
  input.dispatchEvent(new Event('input', { bubbles: true }))
}, text)
const open = async () => {
  await page.evaluate(() => /** @type {HTMLElement} */ (document.querySelector('#search-button')).click())
  await page.waitForSelector('#search-panel .search-result', { timeout: 30000 })
}
const songsCame = () => page.waitForFunction(() => document.querySelector('#search-panel[open] .search-status')?.textContent === '', { timeout: 60000 })
/** Looks for the word, and sees that each of them wears its own. @param {string} where */
async function wears(where) {
  await open()
  await songsCame()
  await type('Eye')
  const want = Object.entries(EYES).map(([i, eye]) => ({ ...eye, artist: `Artist ${i.padStart(2, '0')}` }))
  const many = want.filter((eye) => eye.cover !== 'none').length * 4
  await page.waitForFunction((many) => [...document.querySelectorAll('.search-result img')].filter((e) => /** @type {HTMLImageElement} */ (e).naturalWidth).length >= many, { timeout: 20000 }, many).catch(() => {})
  const all = await listed()
  if (values.shots) await page.screenshot({ path: join(values.shots, `phone-${where}.png`) })
  assert.equal(all.length, want.length * 4, `${where}: each disc and its three songs: ${JSON.stringify(all.map((e) => e.title))}`)
  const bad = all.flatMap((e) => {
    const eye = want.find(({ artist }) => e.says.endsWith(artist))
    if (!eye) return [`${e.title} is nobody's`]
    if (eye.cover === 'none') return e.drawn && !e.colour ? [] : [`${e.title} of ${eye.title} has no cover and wears ${e.colour}`]
    const like = [...dots].map(([artist, dot]) => ({ artist, off: dot.reduce((sum, v, k) => sum + Math.abs(v - (e.colour?.[k] ?? 999)), 0) })).sort((a, b) => a.off - b.off)[0]
    return like.artist === eye.artist && like.off < 60 ? [] : [`${e.song ? `${e.title} of ` : ''}${eye.title} (${eye.cover}) wears ${e.colour ?? 'the drawing'}`]
  })
  assert.deepEqual(bad, [], where)
  ok(`${where}: ${many} results wear the cover of their disc, and the ${all.length - many} of the one without have the drawing`)
}
const shut = () => page.evaluate(() => /** @type {HTMLElement} */ (document.querySelector('.search-close')).click()).then(() => page.waitForFunction(() => !document.querySelector('#search-panel[open]')))

try {
  await page.evaluateOnNewDocument(() => {
    localStorage.setItem('tutorial', 'done')
    if (!localStorage.getItem('collection')) localStorage.setItem('collection', 'all')
    // Who makes a picture on the page's own thread is the search: the painters are workers.
    const w = /** @type {any} */ (window)
    w.made = 0
    const make = createImageBitmap
    w.createImageBitmap = (/** @type {any[]} */ ...how) => { w.made++; return /** @type {any} */ (make)(...how) }
  })
  await page.goto(`http://127.0.0.1:${port}/`)
  await addFolder(page)
  await page.waitForFunction(() => /** @type {any} */ (window).cds.shown(), { timeout: 60000 })

  // Nothing that is kept of the covers: each is asked for. And typed at once, as somebody does.
  const empty = () => page.evaluate(() => new Promise((done) => {
    const asked = indexedDB.open('wall', 1)
    asked.onsuccess = () => {
      const into = asked.result.transaction('wall', 'readwrite')
      into.objectStore('wall').clear()
      into.oncomplete = () => { asked.result.close(); done(null) }
    }
  }))
  await empty()
  await open()
  const { before, took } = await page.evaluate(async () => {
    const w = /** @type {any} */ (window)
    const input = /** @type {HTMLInputElement} */ (document.querySelector('#search-panel input'))
    const [before, took] = [w.made, /** @type {number[]} */ ([])]
    for (const text of ['E', 'Ey', 'Eye']) {
      input.value = text
      const from = performance.now()
      input.dispatchEvent(new Event('input', { bubbles: true }))
      took.push(performance.now() - from)
      await new Promise((next) => setTimeout(next, 60))
    }
    return { before, took }
  })
  const first = await listed()
  assert.ok(first.length >= 5 && first.every((e) => e.title.includes('Eye') || e.song), `the list waits for something: ${JSON.stringify(first.map((e) => e.title))}`)
  await page.waitForFunction(() => [...document.querySelectorAll('.search-result')].filter((e) => !/:\d+$/.test(/** @type {HTMLElement} */ (e).dataset.entry ?? '') && e.querySelector('img')).length === 4, { timeout: 20000 })
    .catch(() => assert.fail('the discs that are found have the drawing and not their cover'))
  const made = await page.evaluate((before) => /** @type {any} */ (window).made - before, before)
  assert.ok(made <= 8, `${made} covers were made for the 4 that were looked for: those that were passed over as it was typed too`)
  ok(`typed at once: the list is there, each letter took ${took.map((ms) => ms.toFixed(1)).join(', ')} ms, and ${made} covers were made for the 4 that are seen`)
  await shut()

  await empty()
  await wears('everything-not-kept')
  await shut()
  await wears('everything-kept')
  await shut()
  await page.evaluate(() => localStorage.setItem('collection', 'music'))
  await page.reload()
  await page.waitForFunction(() => /** @type {any} */ (window).cds?.begun && /** @type {any} */ (window).cds.shown(), { timeout: 60000 })
  await wears('music')
  assert.deepEqual(wrong, [], 'the page complained')
} finally {
  await close()
  await rm(root, { recursive: true, force: true, maxRetries: 5 }).catch(() => {})
}
