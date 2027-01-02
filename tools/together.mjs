// What is over the shelf goes and comes back as one: the media, the views, the menu, the help and the die, with the same wait
// and the same fade, as something is taken out and put back, as the menu and Settings open and close, and at rest. On the PC's
// page and on the telephone's. It looks at every picture: in none of them is one of them ahead of the others. And each fade begins
// in the same picture as the rest: one told a picture later is only seen on a slow machine, where it is whole as the others go.
//
//   node tools/together.mjs [--only pc|phone]
import assert from 'node:assert/strict'
import { openApp, settled } from './comics/app.mjs'
import { makeShelves } from './made-shelves.mjs'

const only = process.argv[2] === '--only' ? process.argv[3] : null
/** How far one can be from another in the same picture. */
const APART = 0.06
/** @type {string[]} */
const bad = []

for (const where of ['pc', 'phone'].filter((way) => !only || way === only)) {
  const app = await openApp({ mobile: where === 'phone', width: where === 'phone' ? 393 : 1440, height: where === 'phone' ? 851 : 810, discs: 6, folders: [await makeShelves()] })
  const { page } = app
  const until = (/** @type {string} */ what) => page.waitForFunction(what, { polling: 50, timeout: 25000 }).catch(async () => assert.fail(`${where}: ${what}: ${await page.evaluate(() => { const { cds } = /** @type {any} */ (window); return JSON.stringify([cds.collection, cds.state.then, cds.shown(), cds.comics?.items.length]) })}`))
  const run = (/** @type {string} */ what) => page.evaluate(`void (() => { const { cds } = window; ${what} })()`)
  try {
    await settled(app)
    await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'no-preference' }])
    await until('cds.comics?.items.length > 6 && cds.shown()')
    await run("cds.freeze(false); cds.tutorial.skip(); if (cds.collection !== 'all') cds.showCollection('all')")
    await until("cds.collection === 'all' && !cds.state.then && cds.shown()")
    await page.evaluate(() => {
      const w = /** @type {any} */ (window)
      const all = ['media', 'views', 'more', 'surprise'].map((id) => document.getElementById(id)).filter((e) => e !== null)
      w.seen = []
      /** In which picture each began to go or to come. @type {Record<string, number>} */
      w.began = {}
      for (const e of all) e.addEventListener('transitionrun', (event) => { if (event.target === e && event.propertyName === 'opacity') w.began[e.id] ??= w.seen.length })
      requestAnimationFrame(function look() {
        // As much as each is seen. What is not laid out, or is away with the page, is not seen at all.
        w.seen.push(all.map((e) => (e.checkVisibility({ visibilityProperty: true }) ? Number(getComputedStyle(e).opacity) : 0)))
        requestAnimationFrame(look)
      })
      w.names = all.map((e) => e.id)
    })
    /** Does it, and looks at them until they are as they have to be. @param {string} name @param {boolean} there @param {string} act @param {string} [then] */
    const turn = async (name, there, act, then = 'true') => {
      await run('window.seen.length = 0; window.began = {}; cds.hud.come(60000)')
      await run(act)
      await until(then)
      await until(`window.seen.at(-1)?.every((much) => ${there ? 'much > 0.99' : 'much < 0.01'})`)
      await new Promise((resolve) => setTimeout(resolve, 400))
      const { seen, names, began } = await page.evaluate(() => { const { seen, names, began } = /** @type {any} */ (window); return { seen, names, began } })
      const worst = seen.reduce((/** @type {number[]} */ a, /** @type {number[]} */ b) => (Math.max(...b) - Math.min(...b) > Math.max(...a) - Math.min(...a) ? b : a), [0, 0])
      if (!(Math.max(...worst) - Math.min(...worst) <= APART)) bad.push(`${where}, ${name}: not all at once: ${names.map((/** @type {string} */ id, /** @type {number} */ i) => `${id} ${worst[i].toFixed(2)}`).join(', ')}`)
      else if (new Set(Object.values(began)).size > 1) bad.push(`${where}, ${name}: one begins after another: ${Object.entries(began).map(([id, picture]) => `${id} in picture ${picture}`).join(', ')}`)
      else console.log(`ok: ${where}, ${name}`)
    }
    const take = (/** @type {string} */ find) => `const at = cds.rows.row().findIndex((a) => (a.title + ' ' + a.artist).includes('${find}')); cds.state.goal = cds.state.scroll = at; cds.choose(at)`
    await run('cds.hud.come(60000)')
    await until('window.seen.at(-1)?.every((much) => much > 0.99)')
    await turn('a disc taken out', false, take('Album 2'), 'cds.state.near > 0.99')
    await turn('a disc put back', true, 'cds.leave()', 'cds.state.near < 0.01 && !cds.state.back.length')
    // It is there while the disc is still on its way: pressed by then it takes another out, once that one is in its place.
    await run(take('Album 2'))
    await until('cds.state.near > 0.99')
    await run("cds.leave(); document.getElementById('surprise').click()")
    await until("cds.state.chosen?.out > 0.9 || cds.comics.holds() === 'hand'")
    console.log(`ok: ${where}, the die pressed at once takes another out`)
    await run("if (cds.state.chosen) cds.leave(); else cds.comics.back()")
    await until('!cds.state.chosen && !cds.state.back.length && !cds.comics.holds() && !cds.comics.outAt().length && cds.state.near < 0.01')
    for (const [kind, title] of [['a comic', 'Salt Lantern'], ['a book', 'Minor Weather']]) {
      await turn(`${kind} taken out`, false, take(title), "cds.comics.holds() === 'hand' && cds.comics.state().out?.phase === 'held'")
      await run('cds.comics.open()')
      await until("cds.comics.holds() === 'reading' && document.querySelector('.reader.open, .text-reader.open')")
      await new Promise((resolve) => setTimeout(resolve, 700))
      await turn(`${kind} closed`, false, 'cds.comics.back()', "cds.comics.holds() === 'hand'")
      await turn(`${kind} put back`, true, 'cds.comics.back()', '!cds.comics.holds() && !cds.comics.outAt().length')
    }
    for (const [what, open] of [['the menu', "document.getElementById('more').click()"], ['Settings', "cds.settings.open('general')"]]) {
      await turn(`${what} open`, false, open, "document.querySelector('dialog[open]')")
      await turn(`${what} closed`, true, "document.querySelector('dialog[open]').close()", "!document.querySelector('dialog[open]')")
    }
    assert.deepEqual(app.wrong.filter((each) => !/404 .*\/api\/comic\/\w+\/0$/.test(each)), [])
  } finally {
    await app.close()
  }
}
assert.deepEqual(bad, [])
process.exit()
