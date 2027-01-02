// node tools/comics/late.mjs: the reader of a book comes late, or not at all, and meanwhile the person went back, once or
// twice: it does not open over what they do then, and the shelf is still theirs. One hidden Chrome, without the graphics card.
import assert from 'node:assert/strict'
import { Buffer } from 'node:buffer'
import { mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import process from 'node:process'
import { bookOf } from '../reader/zip.mjs'
import { begins, countCardWaits, openApp, wait } from './app.mjs'

const root = await mkdtemp(join(tmpdir(), 'shelfworn-late-'))
// No two pages are alike, so that one is not taken for another.
const LINES = ['Written for this', 'a river at night', 'four', 'the long way home', 'rain', 'nobody else was awake', 'and then']
const entry = (/** @type {string} */ name, /** @type {string} */ body) => /** @type {[string, Buffer]} */ ([name, Buffer.from(body)])
await writeFile(join(root, 'Made Up.epub'), bookOf([
  entry('book.opf', '<package><metadata><title>Made Up</title></metadata><manifest><item id="one" href="one.xhtml" media-type="application/xhtml+xml"/></manifest><spine page-progression-direction="ltr"><itemref idref="one"/></spine></package>'),
  entry('one.xhtml', `<html><body>${Array.from({ length: 200 }, (_, i) => `<p>${LINES[i % 7]} ${LINES[(i * 3 + 1) % 5]} ${i}.</p>`).join('')}</body></html>`)
]))
const app = await openApp({ discs: 6, folders: [root] })
try {
  const { page } = app
  await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'no-preference' }]) // GitHub's machines ask for less, and then a volume is open at once
  await page.evaluateOnNewDocument(countCardWaits)
  const until = (/** @type {string} */ what, ms = 15000) => page.waitForFunction(`(() => { const comics = window.cds?.comics, s = comics?.state(); return ${what} })()`, { timeout: ms, polling: 50 }).catch(async (error) => {
    throw new Error(`never: ${what}, but ${JSON.stringify(await page.evaluate(() => /** @type {any} */ (window).cds?.comics?.state()))}`, { cause: error })
  })
  const act = (/** @type {'back' | 'open'} */ what) => page.evaluate((what) => void /** @type {any} */ (window).cds.comics[what](), what)
  const cdp = await page.createCDPSession()
  /** The request for the reader's script, for as long as it is held back. */
  let script = ''
  cdp.on('Fetch.requestPaused', ({ requestId }) => { script = requestId })
  await cdp.send('Fetch.enable', { patterns: [{ urlPattern: '*/src/reader/text-reader.js' }] })
  /** From the shelf to a book that is open, with no reader yet. */
  async function openBook() {
    script = ''
    const from = performance.now()
    await page.reload()
    await begins(page, app.wrong)
    // It starts in 3 s on a runner, and once took more than 15: one that is slow does not pass unseen.
    const took = (performance.now() - from) / 1000
    if (took > 15) console.log(`  slow: the page took ${took.toFixed(0)} s to start again, ${JSON.stringify(await page.evaluate(() => /** @type {any} */ (window).cardWaits))}`)
    await page.evaluate(() => {
      const { cds } = /** @type {any} */ (window)
      cds.freeze(false)
      cds.tutorial?.skip()
    })
    await until('comics?.items.length === 1')
    await page.evaluate(() => /** @type {any} */ (window).cds.showCollection('books'))
    await until("window.cds.collection === 'books' && window.cds.shown() && s.ready && !s.coming")
    await page.evaluate(() => { const { comics } = /** @type {any} */ (window).cds; comics.take(comics.items[0], 0) })
    await until("s.out?.phase === 'held'")
    await act('open')
    for (let i = 0; i < 200 && !script; i++) await wait(50)
    assert.ok(script, 'the reader was never asked for')
  }
  const comes = async () => {
    await cdp.send('Fetch.continueRequest', { requestId: script })
    await wait(1000)
  }
  const isOver = () => page.evaluate(() => Boolean(document.querySelector('.reader, .text-reader')) || document.body.classList.contains('reading'))
  /** It is read, and shut again. */
  async function reads() {
    await act('open')
    await until("s.holds === 'reading' && document.querySelector('.text-reader')")
    await act('back')
    await until("s.holds === 'hand' && s.out.phase === 'held'")
  }

  await openBook()
  await act('back')
  await comes()
  assert.equal(await isOver(), false, 'the reader opened after the person had gone back')
  await until("s.holds === 'hand' && s.out.phase === 'held'")
  await reads()
  console.log('  ok  back to the hand before the reader comes: it stays in the hand, and can be read then')

  // Back while it still opens, with its pages made and not yet seen: it turns round where it is, and does not begin from open.
  await page.evaluate(() => /** @type {any} */ (window).cds.freeze(true))
  const at = () => page.evaluate(() => { const { out, holds } = /** @type {any} */ (window).cds.comics.state(); return { near: out.near, cover: out.cover, phase: out.phase, holds } })
  const goes = (/** @type {number} */ n) => page.evaluate((n) => { for (let i = 0; i < n; i++) /** @type {any} */ (window).cds.advance(1 / 60) }, n)
  await act('open')
  // The reader takes as long as the machine needs, and the volume stands still meanwhile: it is asked for, and no time passes.
  for (const end = Date.now() + 30000; Date.now() < end && !(await page.$('.text-reader')); await wait(20)) await page.evaluate(() => /** @type {any} */ (window).cds.advance(0))
  await goes(6)
  const before = await at()
  assert.ok(before.phase === 'opening' && before.holds === 'reading' && before.near < 0.9, `it still opens: ${JSON.stringify(before)}`)
  await act('back')
  await goes(1)
  const after = await at()
  assert.ok(after.phase === 'shutting' && Math.abs(after.near - before.near) < 0.12 && Math.abs(after.cover - before.cover) < 0.12, `it turned round with a jump: ${JSON.stringify([before, after])}`)
  assert.equal(await isOver(), false)
  await page.evaluate(() => /** @type {any} */ (window).cds.freeze(false))
  await until("s.holds === 'hand' && s.out.phase === 'held'")
  console.log('  ok  back while it opens: it turns round where it is')

  // Where it was left is where it opens, however long the chapter takes to come.
  const read = async () => { await act('open'); await page.waitForSelector('.text-reader.open', { timeout: 20000 }); return page.evaluate(() => document.querySelector('.text-reader-foot-right')?.textContent) }
  await read()
  await page.keyboard.press('PageDown')
  const left = await page.evaluate(() => document.querySelector('.text-reader-foot-right')?.textContent)
  await act('back')
  await until("s.holds === 'hand' && s.out.phase === 'held'")
  await page.evaluate(() => { const real = window.fetch; window.fetch = async (...of) => { if (String(of[0]).includes('/chapter/')) await new Promise((then) => setTimeout(then, 600)); return real(...of) } })
  assert.equal(await read(), left, 'it opened at another page than it was left at')
  await act('back')
  await until("s.holds === 'hand' && s.out.phase === 'held'")
  console.log('  ok  it opens at the page it was left at')

  // The volume opens with the words of that page on, and they are just where the reader has them: the change from one to the other is not seen.
  await read()
  await wait(400)
  const seen = async () => (await page.screenshot({ encoding: 'base64' }))
  const live = await seen()
  await page.evaluate(() => {
    const { cds } = /** @type {any} */ (window)
    Object.assign(/** @type {HTMLElement} */ (document.querySelector('.text-reader')).style, { transition: 'none', animation: 'none', opacity: '0' })
    cds.freeze(true)
    cds.render()
  })
  const worn = await seen()
  const lies = await page.evaluate(async (/** @type {string[]} */ shots) => {
    const box = /** @type {HTMLElement} */ (document.querySelector('.text-reader-sheet')).getBoundingClientRect()
    // Lines of words from the middle of each page, away from whatever else is on the screen.
    const [w, h, far] = [Math.round(box.width * 0.3), Math.round(box.height * 0.3), 6]
    const grey = await Promise.all(shots.map(async (shot) => {
      const picture = await createImageBitmap(new Blob([Uint8Array.from(atob(shot), (c) => c.charCodeAt(0))], { type: 'image/png' }))
      const g = /** @type {OffscreenCanvasRenderingContext2D} */ (new OffscreenCanvas(picture.width, picture.height).getContext('2d'))
      g.drawImage(picture, 0, 0)
      return (/** @type {number} */ x, /** @type {number} */ y) => {
        const { data } = g.getImageData(x, y, w, h)
        const light = Array.from({ length: w * h }, (_, i) => data[i * 4 + 1])
        const middle = light.reduce((sum, v) => sum + v, 0) / light.length
        return light.map((v) => v - middle)
      }
    }))
    return [0.1, 0.6].map((part) => {
      const [x, y] = [Math.round(box.left + box.width * part), Math.round(box.top + box.height * 0.35)]
      const right = grey[0](x, y)
      let best = { alike: -1, x: 0, y: 0 }
      for (let dy = -far; dy <= far; dy++) for (let dx = -far; dx <= far; dx++) {
        const other = grey[1](x + dx, y + dy)
        let [both, one, two] = [0, 0, 0]
        for (let i = 0; i < right.length; i++) { both += right[i] * other[i]; one += right[i] ** 2; two += other[i] ** 2 }
        const alike = both / Math.sqrt(one * two || 1)
        if (alike > best.alike) best = { alike: Number(alike.toFixed(2)), x: dx, y: dy }
      }
      return best
    })
  }, [live, worn])
  assert.ok(lies.every(({ alike, x, y }) => alike > 0.5 && Math.abs(x) <= 1 && Math.abs(y) <= 1), `the words of the volume are not those of the reader, or not in their place: ${JSON.stringify(lies)}`)
  await page.evaluate(() => { /** @type {HTMLElement} */ (document.querySelector('.text-reader')).style.cssText += ';transition:;animation:;opacity:'; /** @type {any} */ (window).cds.freeze(false) })
  await act('back')
  await until("s.holds === 'hand' && s.out.phase === 'held'")
  console.log(`  ok  the volume has the words of the reader, and in their place: ${lies.map(({ alike, x, y }) => `${alike} at ${x}, ${y}`).join('; ')}`)

  // With less movement it is open at once: with its words, and never blank while the reader comes. Nor is the reader seen before it is laid out.
  await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }])
  await openBook()
  await page.evaluate(() => {
    const w = /** @type {any} */ (window)
    w.blank = []
    const look = () => {
      const reader = document.querySelector('.text-reader')
      const { out } = w.cds.comics.state()
      if (out?.cover === 1 && !reader) w.blank.push('the volume is open, and there is no reader yet')
      if (reader && !reader.classList.contains('open') && Number(getComputedStyle(reader).opacity) > 0) w.blank.push('the reader is seen before it is ready')
      requestAnimationFrame(look)
    }
    look()
  })
  await wait(300)
  await comes()
  await page.waitForSelector('.text-reader.open', { timeout: 20000 })
  assert.deepEqual(await page.evaluate(() => [...new Set(/** @type {any} */ (window).blank)]), [])
  await act('back')
  await until("s.holds === 'hand' && s.out.phase === 'held'")
  await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'no-preference' }])
  console.log('  ok  with less movement its cover stays until its words are there')

  await openBook()
  await act('back')
  await act('back')
  await comes()
  assert.equal(await isOver(), false, 'the reader opened after the book had gone back')
  await until('!s.holds && !s.going')
  await page.evaluate(() => { const { comics } = /** @type {any} */ (window).cds; comics.take(comics.items[0], 0) })
  await until("s.holds === 'hand' && s.out.phase === 'held'")
  await reads()
  console.log('  ok  back to the shelf before the reader comes: the shelf goes on, and the book can be taken out and read')

  await openBook()
  assert.deepEqual(app.wrong.filter((what) => !what.startsWith('Failed to load resource')), []) // it has no cover
  await cdp.send('Fetch.failRequest', { requestId: script, errorReason: 'Failed' })
  await until("s.holds === 'hand' && s.out.phase === 'held'")
  assert.equal(await isOver(), false)
  console.log('  ok  the reader does not come at all: the book is in the hand again')
} finally {
  await app.close()
}
process.exit()
