// node tools/comics/ground.mjs [--only pc|phone] [folder]: by night the ground is the same with a volume in the hand, open and shut
// again: a comic, a book of words, and that book on dark paper. And the theme is the app's, not the page's: what is read is the same
// by day and by night, on the paper that was chosen, which nobody chose dark. And a cover of the very colour of the ground has an edge. In a hidden Chrome without the graphics card, as on the PC and as
// in the app of a telephone. With a folder, its pictures are left there.
import assert from 'node:assert/strict'
import { Buffer } from 'node:buffer'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import process from 'node:process'
import { parseArgs } from 'node:util'
import sharp from 'sharp'
import { NIGHT } from '../../src/theme.js'
import { addFolder } from '../folders.mjs'
import { zipOf } from '../reader/zip.mjs'
import { comicsCome, openApp, settled, wait } from './app.mjs'

const { values: { only }, positionals: [shots] } = parseArgs({ options: { only: { type: 'string' } }, allowPositionals: true })
if (shots) await mkdir(shots, { recursive: true })
const PARTED = 1.4 // to 1: the edge of a cover as dark as the ground
const NEAR = 3 // of 255: the reader leaves a grain on it, and the last of the shadow of the book
const night = [1, 3, 5].map((i) => parseInt(NIGHT.slice(i, i + 2), 16))
const place = await mkdtemp(join(tmpdir(), 'shelfworn-ground-'))
const entry = (/** @type {string} */ name, /** @type {string | Buffer} */ body) => /** @type {[string, Buffer]} */ ([name, Buffer.from(body)])
const picture = await sharp({ create: { width: 600, height: 900, channels: 3, background: '#24505a' } }).jpeg().toBuffer()
await mkdir(join(place, 'Comics')) // its name says the side it is read from, which is asked if not
await writeFile(join(place, 'Comics', 'Harbour 1.cbz'), zipOf(Array.from({ length: 24 }, (_, i) => entry(`${100 + i}.jpg`, picture))))
const ash = await sharp({ create: { width: 600, height: 900, channels: 3, background: NIGHT } }).jpeg({ quality: 100 }).toBuffer()
await writeFile(join(place, 'Comics', 'Ash 1.cbz'), zipOf(Array.from({ length: 24 }, (_, i) => entry(`${100 + i}.jpg`, ash))))
await writeFile(join(place, 'Lamps.epub'), zipOf([
  entry('mimetype', 'application/epub+zip'),
  entry('META-INF/container.xml', '<container><rootfiles><rootfile full-path="book.opf"/></rootfiles></container>'),
  entry('book.opf', '<package><metadata><title>Lamps</title><language>en</language></metadata><manifest><item id="c" href="c.xhtml" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="c"/></spine></package>'),
  entry('c.xhtml', `<html><body>${'<p>The harbour was quiet that morning, and nobody had yet counted the boats, though everyone on the pier had an opinion.</p>'.repeat(60)}</body></html>`)
]))

/** @type {string[]} */
const bad = []
/** @param {boolean} phone */
async function look(phone) {
  const where = phone ? 'telephone' : 'PC'
  const it = await openApp({ phone, discs: 1, folders: [place], ...(phone ? {} : { width: 1280, height: 720 }), query: 'sharp=0.5' })
  const { page } = it
  const until = (/** @type {string} */ what) => page.waitForFunction(`(() => { const comics = window.cds?.comics, s = comics?.state(); return ${what} })()`, { timeout: 20000, polling: 50 })
  /** The ground where nothing is over it: beside the volume on a PC, and above it on a telephone. @param {string} what */
  const ground = async (what) => {
    const png = await page.screenshot()
    if (shots) await writeFile(join(shots, `${where}-${what.replaceAll(' ', '-')}.png`), png)
    const { data, info } = await sharp(png).removeAlpha().raw().toBuffer({ resolveWithObject: true })
    const k = (Math.round(info.height * (phone ? 0.02 : 0.5)) * info.width + Math.round(info.width * (phone ? 0.5 : 0.015))) * 3
    const seen = [...data.subarray(k, k + 3)]
    const good = seen.every((v, i) => Math.abs(v - night[i]) <= NEAR)
    console.log(`  ${good ? 'ok   ' : 'WRONG'} ${where}: ${what}: ${seen.join(' ')}`)
    if (!good) bad.push(`${where}: ${what}: ${seen.join(' ')}, and by night it is ${night.join(' ')}`)
  }
  /** The middle of what is read, where there is only page, on average. */
  const leaf = async () => {
    const { channels } = await sharp(await page.screenshot({ clip: phone ? { x: 160, y: 340, width: 120, height: 130 } : { x: 770, y: 250, width: 190, height: 150 } })).stats()
    return channels.slice(0, 3).map((c) => Math.round(c.mean))
  }
  /** What parts a cover from the ground of its colour: the lightest there is at each side of its middle, against the ground. @param {string} what */
  const parted = async (what) => {
    const png = await page.screenshot()
    if (shots) await writeFile(join(shots, `${where}-${what.replaceAll(' ', '-')}-edge.png`), png)
    const { data, info } = await sharp(png).removeAlpha().raw().toBuffer({ resolveWithObject: true })
    const y = Math.round(info.height * 0.4), half = info.width >> 1
    const light = (/** @type {ArrayLike<number>} */ c) => [0.2126, 0.7152, 0.0722].reduce((sum, k, i) => sum + k * (c[i] / 255 <= 0.04045 ? c[i] / 255 / 12.92 : ((c[i] / 255 + 0.055) / 1.055) ** 2.4), 0.05)
    const sides = [0, half].map((from) => Math.max(...Array.from({ length: half }, (_, x) => light(data.subarray((y * info.width + from + x) * 3)))) / light(night))
    const good = sides.every((v) => v >= PARTED)
    console.log(`  ${good ? 'ok   ' : 'WRONG'} ${where}: ${what}: its edges are ${sides.map((v) => v.toFixed(2)).join(' and ')} to 1`)
    if (!good) bad.push(`${where}: ${what}: it is lost on the ground, its edges ${sides.map((v) => v.toFixed(2)).join(' and ')} to 1`)
  }
  /** @param {string} what */
  const themeAside = async (what) => {
    const theme = async (/** @type {string} */ name) => { await page.evaluate((name) => /** @type {any} */ (window).cds.theme.set(name), name); await wait(900) }
    const byNight = await leaf()
    await theme('light')
    const byDay = await leaf()
    await theme('dark')
    const good = byDay.every((v, i) => Math.abs(v - byNight[i]) <= NEAR)
    console.log(`  ${good ? 'ok   ' : 'WRONG'} ${where}: ${what}: its page is ${byNight.join(' ')} by night and ${byDay.join(' ')} by day`)
    if (!good) bad.push(`${where}: ${what}: the theme changes its page, ${byNight.join(' ')} by night and ${byDay.join(' ')} by day`)
  }
  try {
    await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]) // a volume is open at once
    if (phone) await addFolder(page)
    else await settled(it)
    // A telephone's browser with a camera over the page: the book of words begins under it, and what is there is the ground.
    if (phone) await page.evaluate(() => document.documentElement.style.setProperty('--safe-top', '32px'))
    await comicsCome(page, 'here', 3)
    await page.evaluate(() => { const { cds } = /** @type {any} */ (window); cds.theme.set('dark'); cds.showCollection('all') })
    await until('window.cds.collection === "all" && s.ready && !s.coming')
    await page.evaluate(() => { const { cds } = /** @type {any} */ (window); cds.choose(cds.rows.row().findIndex((/** @type {any} */ i) => i.volume && i.title === 'Ash 1')) })
    await until('s.out?.phase === "held" && s.out.wears')
    await wait(700)
    await parted('Ash 1, in the hand')
    await page.evaluate(() => /** @type {any} */ (window).cds.comics.back())
    await until('!s.holds && !s.going')
    for (const [name, paper] of [['Harbour 1', ''], ['Lamps', ''], ['Lamps', 'dark']]) {
      const said = `${name}${paper && ' on dark paper'}`
      await page.evaluate((name) => { const { cds } = /** @type {any} */ (window); cds.choose(cds.rows.row().findIndex((/** @type {any} */ i) => i.volume && i.title === name)) }, name)
      await until('s.out?.phase === "held" && s.out.wears')
      await wait(700) // the shelf goes from behind it
      await ground(`${said}, in the hand`)
      if (paper) await page.evaluate((theme) => new Promise((done) => {
        const asked = indexedDB.open('shelfworn-reader')
        asked.onsuccess = () => {
          const change = asked.result.transaction('kept', 'readwrite')
          change.objectStore('kept').put({ theme }, 'text-tastes')
          change.oncomplete = () => { asked.result.close(); done(null) }
        }
      }), paper)
      await page.evaluate(() => void /** @type {any} */ (window).cds.comics.open())
      await until('s.reader?.ready')
      await page.evaluate(() => /** @type {any} */ (window).cds.comics.reader().turn(1))
      await wait(900)
      assert.equal(Boolean(await page.$('.text-reader.dark')), Boolean(paper), `${said}: its paper is dark only if that was chosen`)
      await ground(`${said}, open`)
      await themeAside(`${said}, open`)
      await page.evaluate(() => /** @type {any} */ (window).cds.comics.reader().close())
      await until('!s.reader && s.out?.phase === "held"')
      await wait(400)
      await ground(`${said}, shut again`)
      await page.evaluate(() => /** @type {any} */ (window).cds.comics.back())
      await until('!s.holds && !s.going')
    }
    assert.deepEqual(it.wrong.filter((said) => !/404/.test(said)), []) // the book has no cover
  } finally { await it.close() }
}
try {
  for (const phone of [false, true]) if (!only || only === (phone ? 'phone' : 'pc')) await look(phone)
  assert.deepEqual(bad, [])
  console.log('ok  by night the ground is the same with a volume in the hand, open and shut again, the theme changes no page, and a cover as dark as the ground has an edge')
} finally {
  await rm(place, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(() => {})
}
process.exit()
