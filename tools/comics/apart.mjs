// What would hold back the picture while the comics come, and one is taken out and opened: their covers are drawn away from the
// page, a cover goes to the card in pieces, and the card has its programs before they are needed. It counts what the page does,
// so how fast the machine is does not matter.
//
//   node tools/comics/apart.mjs [pc|phone]
import assert from 'node:assert/strict'
import process from 'node:process'
import { SHOW_CHOSEN } from '../made-phone.mjs'
import { comicsCome, openApp, wait } from './app.mjs'

/** @type {string[]} */
const bad = []
for (const where of process.argv[2] ? [process.argv[2]] : ['pc', 'phone']) {
  const app = await openApp({ phone: where === 'phone', discs: 8 })
  const { page } = app
  const until = (/** @type {string} */ what) => page.waitForFunction(`(() => { const { cds } = window; return ${what} })()`, { timeout: 25000, polling: 50 })
  try {
    await until('cds?.begun')
    await page.evaluate(() => {
      const w = /** @type {any} */ (window)
      w.did = { read: 0, programs: 0, still: 0 }
      const draws = CanvasRenderingContext2D.prototype
      const read = draws.getImageData
      // Every cover, spine and back is read as it is drawn, for its colours and its grain.
      draws.getImageData = function (/** @type {any[]} */ ...a) {
        w.did.read++
        return read.apply(this, /** @type {any} */ (a))
      }
      const card = WebGL2RenderingContext.prototype
      const link = card.linkProgram
      card.linkProgram = function (made) {
        // Those of the reader are made once the volume is still in the hand: no picture waits for them there.
        w.did[w.cds.comics?.state().out?.phase === 'held' ? 'still' : 'programs']++
        link.call(this, made)
      }
      w.cds.tutorial?.skip()
      w.cds.freeze(false)
    })
    if (where === 'phone') {
      await page.evaluate(() => { /** @type {HTMLElement} */ (document.querySelector('[data-set=comicFolders]')).click() })
      await page.waitForSelector('#comics .choose:enabled')
      await page.click('#comics .choose')
      await page.waitForSelector(SHOW_CHOSEN)
      await page.click(SHOW_CHOSEN)
    }
    await comicsCome(page, where, 21)
    // One of them cannot be read, so the page of the folders stays to say so: the person closes Settings.
    await page.evaluate(() => { if (/** @type {HTMLDialogElement} */ (document.getElementById('settings')).open) /** @type {HTMLElement} */ (document.querySelector('#settings .set-close')).click() })
    const did = () => page.evaluate(() => ({ .../** @type {any} */ (window).did }))
    /** @param {string} what @param {boolean} good @param {string} says */
    const tell = (what, good, says) => {
      if (!good) bad.push(`${where}: ${what}`)
      console.log(`${good ? '  ok ' : 'BAD  '}${where}: ${what}: ${says}`)
    }
    const start = await did()
    await page.evaluate(() => /** @type {any} */ (window).cds.showCollection('comics'))
    await until("cds.collection === 'comics' && cds.comics.state().ready && cds.comics.state().coming === 0")
    const shown = await did()
    // The edge of the paper is read once for each kind of volume, and not for each volume.
    const { objects } = await page.evaluate(() => /** @type {any} */ (window).cds.comics.state())
    tell('the comics are shown', objects > 9 && shown.read - start.read <= 3, `${objects} volumes made, ${shown.read - start.read} pictures read by the page`)
    await page.evaluate(() => { const { cds } = /** @type {any} */ (window); cds.choose(Math.round(cds.state.goal)) })
    await until("cds.comics.state().holds === 'hand'")
    await wait(1500) // and its cover from near
    await page.waitForFunction((/** @type {number} */ from) => /** @type {any} */ (window).did.still > from, { timeout: 10000, polling: 50 }, shown.still).catch(() => {})
    const taken = await did()
    tell('what the reader draws with is there before it opens', taken.still - shown.still === 3, `${taken.still - shown.still} programs made with the volume still`)
    tell('one is taken out', taken.programs === shown.programs && taken.read === shown.read, `${taken.programs - shown.programs} programs made as it comes, ${taken.read - shown.read} pictures read by the page`)
    assert.deepEqual(app.wrong, [])
  } finally { await app.close() }
}
assert.deepEqual(bad, [], 'the picture is held back')
process.exit()
