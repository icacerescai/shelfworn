// node tools/hidden.mjs [--only shelf,case,comic]: a telephone's app that is out of sight gives back what it drew with, and not at once, as somebody who
// only looks at a message comes back in seconds. Back, it is as it was: the same view, place and case, the same page of what is
// read, with the picture that was there on the screen from the first moment. On a made-up telephone; on Android, with Android's
// own numbers, it is `node tools/android-qa.mjs --part hidden`.
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import sharp from 'sharp'
import { countCard, inMB } from './card-memory.mjs'
import { makeComics } from './comics/made.mjs'
import { tapFolder } from './folders.mjs'
import { openPhone, wait } from './made-phone.mjs'

const only = (parseArgs({ options: { only: { type: 'string' } } }).values.only ?? 'shelf,case,comic').split(',')
const ok = (/** @type {string} */ text) => console.log(`ok  ${text}`)
/** Seconds of a trip that costs nothing: nothing is given back yet. */
const SHORT = 10
/** Its long waits are so many times shorter here. */
const HURRY = 10
const { page, wrong, port, close } = await openPhone({ discs: 24, scale: 1.5, beside: join(await makeComics(), 'Comics', 'Salt Lantern') })
const until = (/** @type {string} */ what, timeout = 25000) => page.waitForFunction(what, { timeout })
const run = (/** @type {string} */ what) => page.evaluate(what)
const holds = () => page.evaluate(() => /** @type {any} */ (window).cardHolds())
const where = () => run('JSON.stringify({ view: cds.state.view, collection: cds.collection, goal: cds.state.goal, out: cds.state.chosen?.album.id ?? null, lid: Boolean(cds.state.chosen?.opening), holds: cds.comics.state().holds, page: cds.comics.reader()?.state().page ?? null })')
const seen = async () => sharp(await page.screenshot()).removeAlpha().resize(120, 260, { fit: 'fill' }).raw().toBuffer()
/** How far two pictures are, of 255. @param {Buffer} a @param {Buffer} b */
const apart = (a, b) => a.reduce((sum, v, i) => sum + Math.abs(v - b[i]), 0) / a.length

/** Out of sight for so many seconds, and back. @param {string} what @param {number} [left] how much may be left of what was there */
async function trip(what, left = 0.3) {
  await wait(1500)
  const [place, picture, shown] = [await where(), await seen(), await holds()]
  await run('goes(true)')
  await wait((SHORT * 1000) / HURRY)
  const soon = await holds()
  assert.ok(soon.all > shown.all * 0.95, `${what}: a trip of ${SHORT} s already gives something back`)
  await wait(70000 / HURRY)
  const hidden = await holds()
  console.log(`    ${what}: ${inMB(shown.all)} MB shown, ${inMB(hidden.all)} hidden; left: ${hidden.most.slice(0, 5).join('; ')}`)
  assert.ok(hidden.all < shown.all * left, `${what}: out of sight it keeps ${inMB(hidden.all)} of ${inMB(shown.all)} MB. There was: ${shown.most.join('; ')}. There is: ${hidden.most.join('; ')}`)
  // What is on the screen before the page does anything: the picture it left.
  const first = apart(picture, await seen())
  assert.ok(first < 3, `${what}: it comes back with another picture, ${first.toFixed(1)} away`)
  const took = Number(await run('(() => { const from = performance.now(); goes(false); return performance.now() - from })()'))
  const now = apart(picture, await seen())
  assert.ok(now < 3, `${what}: the first picture it draws is another, ${now.toFixed(1)} away`)
  await wait(3000)
  const later = apart(picture, await seen())
  assert.ok(later < 3, `${what}: a moment later it is another, ${later.toFixed(1)} away`)
  assert.equal(await where(), place, `${what}: it is not where it was`)
  ok(`${what}: as it was after ${took.toFixed(0)} ms, ${inMB((await holds()).all)} MB`)
}

try {
  await page.evaluateOnNewDocument(countCard)
  await page.evaluateOnNewDocument((hurry) => {
    let hidden = false
    const later = window.setTimeout
    // @ts-ignore: only what the page uses of it
    window.setTimeout = (what, ms = 0, ...how) => later(what, hidden ? ms / hurry : ms, ...how)
    Object.defineProperty(document, 'hidden', { get: () => hidden })
    Object.defineProperty(document, 'visibilityState', { get: () => hidden ? 'hidden' : 'visible' })
    ;/** @type {any} */ (window).goes = (/** @type {boolean} */ away) => {
      hidden = away
      document.dispatchEvent(new Event('visibilitychange'))
    }
  }, HURRY)
  await page.goto(`http://127.0.0.1:${port}/?sharp=1`)
  await tapFolder(page)
  await until('window.cds?.begun && cds.shown() && cds.comics?.items.length > 1', 60000)
  await run('cds.tutorial?.skip?.()')
  if (only.includes('shelf') || only.includes('case')) {
    await run('cds.showCollection("music")')
    await until('cds.collection === "music"')
    await run('cds.state.goal = 6, cds.wake()')
    await until('cds.state.scroll === cds.state.goal && cds.shown() && cds.closeReady()')
  }
  if (only.includes('shelf')) await trip('the shelf')
  if (only.includes('case')) {
    await run('cds.choose(6)')
    await until('cds.state.chosen?.out === 1')
    await run('cds.toggleLid()')
    await until('cds.state.chosen?.open === 1 && cds.state.chosen.list')
    await trip('an open case')
    await run('cds.leave()')
    await until('!cds.state.chosen')
  }
  if (only.includes('comic')) {
    await run('cds.showCollection("comics")')
    await until('cds.collection === "comics" && cds.shown() && cds.comics.state().ready')
    await trip('the shelf of comics')
    await run('cds.comics.take(cds.comics.items[1], 1)')
    await until('cds.comics.state().out?.phase === "held"')
    await run('void cds.comics.open()')
    await until('document.querySelector("dialog.comic-ask[open]") || cds.comics.state().holds === "reading"')
    await run('document.querySelector(".comic-ask .ways button:last-child")?.click()')
    await until('cds.comics.reader()?.state().ready && !cds.comics.reader().state().moves')
    await run('cds.comics.reader().turn(1)')
    await until('cds.comics.reader().state().page > 0 && !cds.comics.reader().state().moves')
    await wait(4000) // its bar goes
    await trip('a comic that is read', 0.9) // the shelf under it was given back as it opened: only the pages near this one are left to go
  }
  assert.deepEqual(wrong, [])
} finally {
  await close()
}
process.exit()
