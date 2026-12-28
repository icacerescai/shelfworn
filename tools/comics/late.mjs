// node tools/comics/late.mjs: the reader of a book comes late, or not at all, and meanwhile the person went back, once or
// twice: it does not open over what they do then, and the shelf is still theirs. One hidden Chrome, without the graphics card.
import assert from 'node:assert/strict'
import { Buffer } from 'node:buffer'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import process from 'node:process'
import { zipOf } from '../reader/zip.mjs'
import { openApp, wait } from './app.mjs'

const root = await mkdtemp(join(tmpdir(), 'shelfworn-late-'))
const entry = (/** @type {string} */ name, /** @type {string} */ body) => /** @type {[string, Buffer]} */ ([name, Buffer.from(body)])
await writeFile(join(root, 'Made Up.epub'), zipOf([
  entry('mimetype', 'application/epub+zip'),
  entry('META-INF/container.xml', '<container><rootfiles><rootfile full-path="book.opf"/></rootfiles></container>'),
  entry('book.opf', '<package><metadata><title>Made Up</title></metadata><manifest><item id="one" href="one.xhtml" media-type="application/xhtml+xml"/></manifest><spine page-progression-direction="ltr"><itemref idref="one"/></spine></package>'),
  entry('one.xhtml', `<html><body>${'<p>Written for this.</p>'.repeat(200)}</body></html>`)
]))
const app = await openApp({ discs: 6, folders: [root] })
try {
  const { page } = app
  await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'no-preference' }]) // GitHub's machines ask for less, and then a volume is open at once
  const until = (/** @type {string} */ what, ms = 15000) => page.waitForFunction(`(() => { const comics = window.cds?.comics, s = comics?.state(); return ${what} })()`, { timeout: ms, polling: 50 }).catch(async () => {
    throw new Error(`never: ${what}, but ${JSON.stringify(await page.evaluate(() => /** @type {any} */ (window).cds?.comics?.state()))}`)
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
    await page.reload()
    await until('window.cds?.begun')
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
  await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 })
}
process.exit()
