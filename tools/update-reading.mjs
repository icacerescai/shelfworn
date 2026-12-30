// What the checks of an update read: a comic and a book, made up, opened in the app through its own page. For tools/update.mjs
// and tools/android-update.mjs, and for those that put it over a published one: tools/upgrade-scratch.mjs and tools/android-device.mjs.
import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import sharp from 'sharp'
import { zipOf } from './reader/zip.mjs'

/** @typedef {(what: Function, ...args: unknown[]) => Promise<any>} Run something of the page, run in it */
/** @typedef {'comics' | 'books'} Shelf */

/** @param {string} to a folder */
export async function writeReading(to) {
  await mkdir(to, { recursive: true })
  const paper = await sharp({ create: { width: 400, height: 600, channels: 3, background: '#c8b89a' } }).jpeg().toBuffer()
  const entry = (/** @type {string} */ name, /** @type {string} */ body) => /** @type {[string, Buffer]} */ ([name, Buffer.from(body)])
  await writeFile(join(to, 'Made Up 01.cbz'), zipOf([
    ...Array.from({ length: 12 }, (_, i) => /** @type {[string, Buffer]} */ ([`${String(i + 1).padStart(3, '0')}.jpg`, paper])),
    entry('ComicInfo.xml', '<?xml version="1.0"?><ComicInfo><Series>Made Up</Series><Number>1</Number><Manga>No</Manga></ComicInfo>') // or it asks which way it is read
  ]))
  await writeFile(join(to, 'Written.epub'), zipOf([
    entry('mimetype', 'application/epub+zip'),
    entry('META-INF/container.xml', '<container><rootfiles><rootfile full-path="book.opf"/></rootfiles></container>'),
    entry('book.opf', '<package><metadata><title>Written</title></metadata><manifest><item id="one" href="one.xhtml" media-type="application/xhtml+xml"/></manifest><spine page-progression-direction="ltr"><itemref idref="one"/></spine></package>'),
    entry('one.xhtml', `<html><body>${'<p>Written for this, and long enough to go on for some pages.</p>'.repeat(400)}</body></html>`)
  ]))
}

/** @param {Run} run @param {Function} what @param {string} name @param {...unknown} args */
async function until(run, what, name, ...args) {
  for (const end = performance.now() + 60000; ; await new Promise((resolve) => setTimeout(resolve, 200))) {
    if (await run(what, ...args)) return
    if (performance.now() > end) throw new Error(`never: ${name}, but ${JSON.stringify(await run(() => /** @type {any} */ (window).cds?.comics?.state()))}`)
  }
}
const reading = () => /** @type {any} */ (window).cds.comics.state().holds === 'reading'
export const isRead = (/** @type {Run} */ run) => run(reading)

/** From the shelf to some pages into the one there is of that kind. @param {Run} run @param {Shelf} shelf @param {number} [pages] with none, it stays where it opens */
export async function openReading(run, shelf, pages = 3) {
  await until(run, (/** @type {Shelf} */ to) => {
    const { cds } = /** @type {any} */ (window)
    if (!cds.comics?.state().volumes || cds.state.then) return false
    if (cds.collection !== to) cds.showCollection(to)
    const s = cds.comics.state()
    return cds.collection === to && cds.shown() && s.ready && !s.coming
  }, `the shelf of ${shelf}`, shelf)
  await until(run, (/** @type {string} */ name) => {
    const { comics } = /** @type {any} */ (window).cds
    const { out } = comics.state()
    if (!out) comics.take(comics.items.find((/** @type {any} */ item) => JSON.stringify(item.volume).includes(name)), 0)
    return out?.phase === 'held'
  }, 'it in the hand', shelf === 'comics' ? 'Made Up' : 'Written')
  await run(() => void /** @type {any} */ (window).cds.comics.open())
  await until(run, reading, 'its pages')
  await until(run, () => {
    const { reader } = /** @type {any} */ (window).cds.comics.state()
    return document.querySelector('.text-reader') || reader?.ready
  }, 'its pages ready')
  for (let i = 0; i < pages; i++) {
    await run(() => void (document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', code: 'ArrowRight', bubbles: true, cancelable: true })))
    await new Promise((resolve) => setTimeout(resolve, 1200))
  }
}
/** Back to the shelf. @param {Run} run */
export async function shutReading(run) {
  await until(run, () => {
    const { comics } = /** @type {any} */ (window).cds
    if (!comics.state().holds) return true
    comics.back()
    return false
  }, 'it back on the shelf')
}
/** The music again: it opens on the shelf that it was left at. @param {Run} run */
const toMusic = (run) => until(run, () => {
  const { cds } = /** @type {any} */ (window)
  if (cds.state.then) return false
  if (cds.collection !== 'music') cds.showCollection('music')
  return cds.collection === 'music' && cds.shown()
}, 'the shelf of music')
/** Reads some of the comic and of the book, and says where each was left. @param {Run} run */
export async function readSome(run) {
  const pages = { comics: 0, books: 0 }
  for (const shelf of /** @type {Shelf[]} */ (['comics', 'books'])) {
    await openReading(run, shelf)
    pages[shelf] = await run(() => /** @type {any} */ (window).cds.comics.state().reader.page)
    assert.ok(pages[shelf] > 0, `${shelf}: it did not go on`)
    await shutReading(run)
  }
  await toMusic(run)
  return { pages, places: await places(run) }
}
/** Each opens where it was left. @param {Run} run @param {Awaited<ReturnType<typeof readSome>>} left */
export async function opensWhereLeft(run, left) {
  assert.deepEqual(await places(run), left.places, 'where the comic and the book were left')
  for (const shelf of /** @type {Shelf[]} */ (['comics', 'books'])) {
    await openReading(run, shelf, 0)
    await until(run, (/** @type {number} */ page) => /** @type {any} */ (window).cds.comics.state().reader.page === page, `${shelf} open at page ${left.pages[shelf]}, where it was left`, left.pages[shelf])
    await shutReading(run)
  }
  await toMusic(run)
}
/** What is kept of where each was left. @param {Run} run @returns {Promise<Record<string, unknown>>} */
export async function places(run) {
  const kept = await run(() => new Promise((done, failed) => {
    const asked = indexedDB.open('shelfworn-reader', 1)
    asked.onerror = () => failed(asked.error)
    asked.onsuccess = () => {
      const [read, found] = [asked.result.transaction('kept').objectStore('kept').openCursor(), /** @type {Record<string, unknown>} */ ({})]
      read.onerror = () => failed(read.error)
      read.onsuccess = () => {
        const at = read.result
        if (!at) return asked.result.close(), done(found)
        if (/place:/.test(String(at.key))) found[String(at.key)] = at.value
        at.continue()
      }
    }
  }))
  assert.ok(Object.keys(kept).some((key) => key.startsWith('place:')) && Object.keys(kept).some((key) => key.startsWith('text-place:')), `no place was kept: ${JSON.stringify(kept)}`)
  return kept
}
