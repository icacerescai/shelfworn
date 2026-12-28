// A collection as heavy as people have them, on the page of the Android app: 25 volumes of some 630 MB, with a few that go
// wrong among them. The covers in sight come first and the rest while the shelf is still; an app that is closed half way
// goes on from there; the next day nothing is made again; and the memory has a ceiling, also with a volume open until all its
// small pages are made, which reads the whole of its file. It takes some 700 MB of the disk
// for each file that is really there, two, and lets go of them.
//
//   node tools/comics/weight.mjs [--folder where] [--page where]
//        with a collection that `makeHeavy` and `addStrange` made before, which is left as it is; and with a page already
//        built, by `node android/web/build.mjs where`, instead of this one's
import assert from 'node:assert/strict'
import { mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import { COMICS, openPhone } from '../made-phone.mjs'
import { countCard, watchProcesses } from '../processes.mjs'
import { addStrange, makeHeavy, unmake } from './heavy.mjs'

const { values } = parseArgs({ options: { folder: { type: 'string' }, page: { type: 'string' } } })
const VOLUMES = 25
const SHOWN = 29 // with the strange ones: all but the one cut short, of which nothing is known
/** Megabytes that the page's own process may take over what it has with only the music there, and that may be read of a volume to see its cover. */
const [CEILING, OF_EACH] = [600, 12]
/** Megabytes that the drawings of the covers may take once the card has them. */
const DRAWINGS = 12
/** And what the browser's own process may, which on Android is the app's: closed for its memory, everything is. It is far less than a volume. */
const APP = 120

const own = values.folder ? null : await mkdtemp(join(tmpdir(), 'shelfworn-heavy-'))
const comics = values.folder ?? String(own)
const wait = (/** @type {number} */ ms) => new Promise((resolve) => setTimeout(resolve, ms))
try {
  if (own) await addStrange((await makeHeavy(own, { volumes: VOLUMES })).folder)
  const it = await openPhone({ discs: 60, scale: 2, comics, given: values.page })
  const memory = watchProcesses(it.pid)
  const { page } = it
  await page.evaluateOnNewDocument(countCard)
  /** Megabytes of the graphics card for what is drawn on, whatever is on it. */
  const targets = () => page.evaluate(() => /** @type {any} */ (window).cardHas().targets)
  const state = () => page.evaluate(() => {
    const { cds } = /** @type {any} */ (window)
    return { ...cds.comics?.state(), shown: Boolean(cds.shown()), collection: cds.collection }
  })
  /** Until it is so, and how long that was, in seconds. @param {(s: any) => boolean} is @param {string} what @param {number} [most] seconds */
  async function until(is, what, most = 60) {
    const from = performance.now()
    for (;;) {
      const s = await state()
      const seconds = Number(((performance.now() - from) / 1000).toFixed(1))
      if (is(s)) return seconds
      assert.ok(seconds < most, `${what} did not come: ${JSON.stringify({ ...s, reader: undefined })}`)
      await wait(60)
    }
  }
  const begun = () => page.waitForFunction(() => /** @type {any} */ (window).cds?.begun, { timeout: 30000 })
  const inSight = (/** @type {any} */ s) => s.collection === 'comics' && s.shown && s.objects > 0 && s.ready && s.coming === 0
  try {
    await page.goto(`http://127.0.0.1:${it.port}/`)
    await page.waitForFunction(() => /** @type {HTMLDialogElement} */ (document.getElementById('music')).open)
    await page.waitForSelector('#choose:enabled')
    await page.tap('#choose')
    await page.waitForSelector('#folders input')
    await page.tap('#done')
    it.phone.picks = COMICS
    await begun()
    await wait(4000)
    const music = memory.now()
    console.log('with the music only, MB:', JSON.stringify(memory.now()))
    await page.evaluate(() => {
      /** @type {any} */ (window).cds.settings.open('general')
      const folders = /** @type {HTMLElement} */ (document.querySelector('[data-set=comicFolders]'))
      folders.click()
    })
    await page.waitForSelector('#comics .choose:enabled')
    await page.click('#comics .choose')
    await page.waitForSelector('#comics .folders input')
    await page.click('#comics > .row .main')
    const listed = await until((s) => s.volumes === SHOWN, 'the list of volumes')
    await page.evaluate(() => /** @type {any} */ (window).cds.showCollection('comics'))
    const first = await until((s) => s.collection === 'comics' && s.objects > 0, 'the first cover')
    const sight = first + await until(inSight, 'those in sight')
    console.log(`the first opening: listed in ${listed} s, the first cover ${first} s after that, all in sight ${sight.toFixed(1)} s`)

    // Closed when some of the rest are made, and not all.
    await until((s) => s.settled >= 12, 'some of the rest')
    const half = await state()
    assert.ok(half.settled < SHOWN, 'all came before it could be closed half way')
    await page.goto('about:blank')
    const back = async () => {
      const from = performance.now()
      await page.goto(`http://127.0.0.1:${it.port}/`)
      await begun()
      await until((s) => s.volumes === SHOWN && inSight(s), 'the shelf')
      return ((performance.now() - from) / 1000).toFixed(1)
    }
    console.log(`closed with ${half.settled} of ${SHOWN} ready; the next opening has all in sight ${await back()} s from nothing`)
    const rest = await until((s) => s.settled >= SHOWN, 'the rest', 90)
    const { made } = await state()
    console.log(`and the rest ${rest} s later, with ${made} covers made`)
    assert.ok(made <= SHOWN - half.made, `it began again: ${made} made after ${half.made}`)
    const of = [...it.reads].filter(([path]) => path.includes('Heavy Series')).map(([, bytes]) => bytes / 1e6)
    console.log(`read of each volume: ${Math.max(...of).toFixed(1)} MB at most`)
    assert.ok(Math.max(...of) < OF_EACH, 'more was read of a volume than its cover')

    await page.goto('about:blank')
    const again = await back()
    await wait(3000)
    const last = await state()
    console.log(`another day: all in sight ${again} s from nothing, with ${last.made} covers made`)
    assert.ok(last.made <= 3, 'covers that were kept were made again') // those that cannot be seen are tried again
    // The good ones have their covers whatever was wrong with the others.
    const names = await page.evaluate(() => /** @type {any} */ (window).cds.comics.items.map((/** @type {any} */ i) => i.title))
    assert.equal(names.filter((/** @type {string} */ n) => n.startsWith('The Heavy')).length, VOLUMES)

    const { drawings } = await page.evaluate(() => /** @type {any} */ (window).cardHas())
    console.log(`with ${last.objects} volumes made, the drawings of their covers take ${drawings} MB besides what the card has`)
    assert.ok(drawings < DRAWINGS, 'the drawings of the covers stay once the card has them')
    const shelf = await targets()
    await page.evaluate(() => {
      const { comics } = /** @type {any} */ (window).cds
      comics.take(comics.items[0], 0)
    })
    await until((s) => s.holds === 'hand' && s.out.phase === 'held', 'the volume in the hand')
    await wait(1500) // it is drawn once more as it comes to rest, at its best
    const held = await targets()
    await page.evaluate(() => /** @type {any} */ (window).cds.comics.open())
    await until((s) => s.holds === 'reading', 'the reader')
    await wait(1500) // the reader covers the shelf once it has opened
    const read = await targets()
    console.log(`what is drawn on takes ${shelf} MB of the card on the shelf, ${held} with a volume in the hand and ${read} while it is read`)
    assert.ok(read <= shelf, 'under the reader there is still what the volume was drawn on')
    const all = await until((s) => s.reader?.memory.small === 220, 'the small pages', 60)
    console.log(`a volume open: all its 220 small pages ${all} s later, MB: ${JSON.stringify(memory.now())}`)
    for (const [kind, most] of /** @type {const} */ ([['browser', APP], ['renderer', CEILING]])) {
      const more = memory.peak()[kind] - music[kind]
      assert.ok(!music[kind] || more < most, `the ${kind} took ${more} MB more`)
    }
    console.log('ok: in sight first and then the rest, on from where it was left, and never more than the ceiling')
  } finally {
    console.log('at most, MB:', JSON.stringify(memory.peak()))
    memory.end()
    await it.close()
  }
} finally {
  if (own) await unmake(own)
}
process.exit()
