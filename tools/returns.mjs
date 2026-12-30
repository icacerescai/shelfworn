// Android ends the page of an app that is behind, when it needs the memory. This is what a person finds when they come
// back, on a made-up telephone: no buttons over an empty shelf, and the volume they were reading, open at its page. One
// that ends the page again is left on the shelf, and so is all when it was the person who closed the app.
//
//   node tools/returns.mjs [--gpu]
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import { makeComics } from './comics/made.mjs'
import { openPhone } from './made-phone.mjs'

const { values } = parseArgs({ options: { gpu: { type: 'boolean' } } })
const ok = (/** @type {string} */ text) => console.log(`ok  ${text}`)
const { page, phone, port, wrong, close } = await openPhone({ gpu: values.gpu, discs: 2, beside: join(await makeComics(), 'Comics', 'Salt Lantern') })
const until = (/** @type {string} */ what) => page.waitForFunction(what, { timeout: 60000 })
const run = (/** @type {string} */ what) => page.evaluate(what)

/** Looks at each picture whether there are buttons while nothing can be on the shelf yet. */
await page.evaluateOnNewDocument(() => {
  const w = /** @type {any} */ (window)
  w.early = 0
  w.what = 'nothing'
  const look = () => {
    const shelf = w.cds?.comics?.state().warm
    const over = [...document.querySelectorAll('#more, #views, #media, #help-button')].some((e) => e.checkVisibility({ opacityProperty: true, visibilityProperty: true }))
    // What there was the first time, as it cannot be asked afterwards: discs on the shelf are not an empty one.
    if (over && !shelf && !w.early++) {
      const { cds } = w
      w.what = JSON.stringify({ at: Math.round(performance.now()), on: cds?.collection, placed: cds?.placed().map((/** @type {{ book?: unknown }} */ p) => p.book ? 'volume' : 'disc'), begun: cds?.begun, comics: cds?.comics?.state(), body: document.body.className, note: document.getElementById('note')?.textContent?.trim() })
    }
    if (!shelf) requestAnimationFrame(look)
  }
  requestAnimationFrame(look)
})
/** The page is there anew. @param {boolean} returned whether Android ended the last one */
async function anew(returned) {
  phone.returned = returned
  await page.reload()
  // With a volume open over it again, what is left of the shelf is made once it is closed: on a slow PC that is some of it.
  await until('window.cds?.begun && cds.comics?.state().warm && (cds.shown() || cds.comics.state().holds === "reading")')
  await until('!document.body.classList.contains("bare")')
}
/** Its page is there and is seen: until then the reader turns nothing. */
const reading = () => until('cds.comics.state().holds === "reading" && cds.comics.reader()?.state().ready && document.querySelector(".reader.open")')
const at = () => page.evaluate(() => /** @type {any} */ (window).cds.comics.reader().state().page)
const which = () => run('cds.comics.state().out?.id')
/** Long enough for one that opens by itself to be on its way. */
const still = async () => {
  await new Promise((resolve) => setTimeout(resolve, 2500))
  assert.equal(await run('cds.comics.state().holds'), false, 'a volume opened by itself')
}

try {
  await page.goto(`http://127.0.0.1:${port}/?sharp=0.3`)
  await page.waitForSelector('#music[open]')
  await page.tap('#choose')
  await page.waitForSelector('#done:enabled')
  await page.tap('#done')
  await until('window.cds?.begun && cds.comics?.items.length > 1')
  await run('cds.tutorial?.skip?.(), cds.showCollection("comics")')
  await until('cds.collection === "comics" && cds.shown()')
  await run('cds.comics.take(cds.rows.album(1).volume ? cds.rows.album(1) : cds.comics.items[1], 1)')
  await until('cds.comics.state().out?.phase === "held"')
  await run('void cds.comics.open()')
  await until('document.querySelector("dialog.comic-ask[open]") || cds.comics.state().holds === "reading"')
  await run('document.querySelector(".comic-ask .ways button:last-child")?.click()')
  await reading()
  // The print can arrive before the first picture: turns are ignored until it has been drawn.
  await until('!cds.comics.reader().state().moves')
  await run('cds.comics.reader().turn(1)')
  await until('cds.comics.reader().state().page > 0 && !cds.comics.reader().state().moves')
  const [book, place] = [await which(), await at()]

  await anew(true)
  assert.equal(await run('early'), 0, `there were buttons over an empty shelf: ${await run('what')}`)
  ok('no buttons over an empty shelf')
  await reading()
  assert.deepEqual([await which(), await at()], [book, place])
  ok(`the volume that was open is open again, at its page, ${place}`)

  await anew(true)
  await still()
  ok('when the page ends again under it, the shelf comes back')

  await run('cds.comics.take(cds.comics.items.find((i) => i.id === ' + JSON.stringify(book) + '), Math.round(cds.state.goal))')
  await until('cds.comics.state().out?.phase === "held"')
  await run('void cds.comics.open()')
  await reading()
  await anew(false)
  await still()
  ok('and so does it when the person closed the app')

  // Behind a book that opened by itself only some of the shelf is made, so the shelf is asked for once the book is shut.
  await run('cds.comics.take(cds.comics.items.find((i) => i.id === ' + JSON.stringify(book) + '), Math.round(cds.state.goal))')
  await until('cds.comics.state().out?.phase === "held"')
  await run('void cds.comics.open()')
  await reading()
  await anew(true)
  await reading()
  await until('!cds.comics.reader().state().moves')
  await new Promise((resolve) => setTimeout(resolve, 1000)) // a moment after the page is seen, the shelf under it is not drawn any more
  for (let step = 0; step < 3 && await run('cds.comics.state().holds') !== false; step++) {
    await run('void cds.stepBack()')
    await until('cds.comics.state().holds !== "moving"')
  }
  // Made is not seen: the picture has to have it too.
  await until('cds.comics.state().holds === false && cds.shown() && cds.stage.drawn() > 1')
  ok('and once the book that opened by itself is shut, the whole shelf is there')
  assert.deepEqual(wrong, [])
} finally {
  await close()
}
