// With something out of the shelf, what is over it is only what it is used with. The die, which is for choosing from the
// shelf, fades out as a disc, a comic or a book is taken out and comes back as it is put back, also when it is read; and on
// the screens of telephones no button lies over the case, shut or open, as it comes or made bigger with the fingers. The buttons
// it reaches then go away, and a touch of the bottom edge puts it back to its size with the menu in sight. As the telephone's
// own bars go, for the whole screen, an open case takes the room they leave.
//
//   node tools/over-case.mjs [--gpu] [--shots folder]
import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import { openPage } from './browser.mjs'
import { openApp, settled } from './comics/app.mjs'
import { pretendCollection } from './pretend.mjs'

const { values } = parseArgs({ options: { gpu: { type: 'boolean' }, shots: { type: 'string' } } })
const gpu = Boolean(values.gpu)
const step = (/** @type {string} */ text) => console.log(`ok  ${text}`)
if (values.shots) await mkdir(values.shots, { recursive: true })
/** Telephones held upright and lying down, from the smallest. */
const SIZES = /** @type {const} */ ([[320, 568], [360, 640], [360, 800], [393, 851], [412, 915], [568, 320], [800, 360], [851, 393]])
const [WIDTH, HEIGHT] = SIZES[3]
/** The ones where it is also made bigger: small, usual and lying down. */
const BIGGER = new Set(['320x568', '360x800', '851x393'])
/** Pixels that a round button can lie over the edge of a case. */
const EDGE = 6
/** @type {string[]} */
const bad = []
/** Times that the case reached the menu: with none, nothing was looked at. */
let menusAway = 0
const innerWidthOf = (/** @type {import('puppeteer-core').Page} */ page) => page.viewport()?.width ?? WIDTH
const innerHeightOf = (/** @type {import('puppeteer-core').Page} */ page) => page.viewport()?.height ?? HEIGHT

/** @param {import('puppeteer-core').Page} page */
function eyes(page) {
  const until = (/** @type {string} */ what, ms = 60000) => page.waitForFunction(what, { timeout: ms }).catch((error) => { throw new Error(`${what}: ${error.message}`) })
  /** Whether the die is seen, whether a finger would find it, and whether it takes room in the page, once it has come or gone: an open case is as big as the buttons that are laid out let it be. */
  const die = () => page.evaluate(async () => {
    const e = /** @type {HTMLElement} */ (document.getElementById('surprise'))
    await Promise.all(e.getAnimations().map((a) => a.finished.catch(() => {})))
    const { left, top, width, height } = e.getBoundingClientRect()
    return { laid: getComputedStyle(e).display !== 'none', seen: e.checkVisibility({ opacityProperty: true, visibilityProperty: true }), found: width > 0 && document.elementFromPoint(left + width / 2, top + height / 2)?.closest('#surprise') === e }
  })
  const at = {
    until,
    /** @param {string} when @param {boolean} there */
    async die(when, there) {
      await page.evaluate(() => /** @type {any} */ (window).cds.hud.come(60000))
      await new Promise((resolve) => setTimeout(resolve, 400)) // the touch that brings the controls is not for them
      const is = await die()
      if (is.seen !== there || is.found !== there || is.laid !== there) bad.push(`${when}: the die ${there ? 'is not there' : 'is there'}: ${JSON.stringify(is)}`)
      if (values.shots) await page.screenshot({ path: join(values.shots, `${when.replaceAll(/[^a-z0-9]+/g, '-')}.png`) })
    },
    /** That it goes little by little, and not at once: what the browser ran on it since the last time. @param {string} when */
    async fades(when) {
      const ran = await page.evaluate(() => /** @type {any} */ (window).ran.splice(0))
      if (!ran.includes('opacity')) bad.push(`${when}: the die was cut, and did not fade`)
      if (await page.evaluate(() => { const w = /** @type {any} */ (window), was = w.early; w.early = false; return was })) bad.push(`${when}: the die came while it was still on its way back`)
    },
    // The PC of who runs this may ask for less movement, as GitHub's do: then it goes at once.
    listen: () => page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'no-preference' }]).then(() => page.evaluate(() => {
      const ran = Object.assign(window, { ran: /** @type {string[]} */ ([]) }).ran
      const die = document.getElementById('surprise')
      die?.addEventListener('transitionrun', (e) => ran.push(e.propertyName))
      const w = Object.assign(/** @type {any} */ (window), { early: false }), { cds } = w
      requestAnimationFrame(function look() {
        const [held, out] = [cds.state.chosen || cds.comics?.holds(), cds.state.back.length || cds.comics?.outAt().length]
        if (!held && out && die?.checkVisibility({ opacityProperty: true, visibilityProperty: true })) w.early = true
        requestAnimationFrame(look)
      })
    })),
    /**
     * Which buttons are over the case: touching its edge is not that, being over what is looked at and touched in it is. Open,
     * that is its discs and its list; shut, all of it. @param {string} when @param {boolean} [open]
     */
    async over(when, open = false) {
      const hits = await page.evaluate((open, edge) => {
        const { cds } = /** @type {any} */ (window)
        const placed = cds.placed()
        const out = Math.max(0, cds.slots().findIndex((/** @type {number} */ s) => cds.comics?.isOut(s)))
        const on = (/** @type {number} */ x, /** @type {number} */ y) => (open ? cds.stage.onDisc(placed[out], x, y) || cds.stage.onList(placed[out], x, y) !== null : cds.stage.pick(placed, x, y) === out)
        const parts = [.../** @type {NodeListOf<HTMLElement>} */ (document.querySelectorAll('#views, #media, #close-up button, #fresh, #more, #help-button, #surprise'))]
        return parts.filter((e) => e.checkVisibility({ opacityProperty: true, visibilityProperty: true })).flatMap((e) => {
          const { left, top, width, height } = e.getBoundingClientRect()
          let deep = 0
          for (let x = 0; x <= width; x += 2) for (let y = 0; y <= height; y += 2) if (on(left + x, top + y)) deep = Math.max(deep, top + height / 2 < innerHeight / 2 ? height - y : y)
          return deep > edge ? [`${e.id} by ${deep}`] : []
        })
      }, open, EDGE)
      if (hits.length && values.shots) await page.screenshot({ path: join(values.shots, `${when.replaceAll(/[^a-z0-9]+/g, '-')}.png`) })
      if (hits.length) bad.push(`${when}: ${hits.join(', ')} over the case`)
    },
    /**
     * The same with it bigger, to the middle and to each side; and from there, to the buttons by the bottom edge: the menu's, or with a case
     * out, which has none, the way back.
     * @param {string} when @param {boolean} [open]
     */
    async bigger(when, open = false) {
      for (const [times, x, y] of [[1.25, 0, 0], [1.7, 0, 0], [1.7, 1, 1], [1.7, -1, -1], [2.6, 0, 0], [2.6, 1, 1]]) {
        await page.evaluate((times, x, y) => {
          const { cds } = /** @type {any} */ (window)
          if (cds.comics?.inHand()) cds.comics.closer(times / cds.comics.closeness())
          else Object.assign(cds.zoom, { toZ: times, asked: times, toX: -x * (times - 1), toY: -y * (times - 1) })
          cds.wake()
          cds.hud.come(60000)
        }, times, x, y)
        await rests()
        if (values.shots) await page.screenshot({ path: join(values.shots, `${when}-${times}-${x}.png`.replaceAll(/[^a-z0-9.-]+/g, '-')) })
        await at.over(`${when}, ${times} times${x ? ` at ${x}` : ''}`, open)
      }
      const button = await page.evaluate(() => (document.getElementById('more')?.hidden ? 'back' : 'more'))
      const away = await page.evaluate((button) => !document.getElementById(button)?.checkVisibility({ opacityProperty: true, visibilityProperty: true }), button)
      if (away) menusAway++
      await page.touchscreen.tap(innerWidthOf(page) / 2, innerHeightOf(page) - 12)
      await rests()
      const back = await page.evaluate((button) => {
        const { cds } = /** @type {any} */ (window)
        const more = /** @type {HTMLElement} */ (document.getElementById(button))
        const { left, top, width, height } = more.getBoundingClientRect()
        return { size: cds.comics?.inHand() ? cds.comics.closeness() : cds.zoom.toZ, out: Boolean(cds.state.chosen || cds.comics?.inHand()), found: more.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && document.elementFromPoint(left + width / 2, top + height / 2)?.closest('button') === more }
      }, button)
      if (!back.found || !back.out || (away && Math.abs(back.size - 1) > 0.001)) bad.push(`${when}: a touch of the bottom edge does not bring '${button}': ${JSON.stringify(back)}`)
    },
    /**
     * The bars of the telephone come and go with the whole screen: they move the buttons, and the window is as large as it was. An open
     * case, held upright, gives way to them and takes the room again. @param {string} what
     */
    async bars(what) {
      /** @type {number[]} */
      const tall = []
      for (const bar of [0, 60, 0]) {
        await page.evaluate((bar) => document.documentElement.style.setProperty('--android-inset-top', `${bar}px`), bar)
        await new Promise((resolve) => setTimeout(resolve, 300))
        await rests()
        tall.push(await page.evaluate(() => { const { cds } = /** @type {any} */ (window); const [, low, , high] = cds.stage.extent(cds.placed().slice(0, 1)); return Math.round(((high - low) / 2) * innerHeight) }))
        await at.over(`${what}, open, with a bar of ${bar}`, true)
      }
      // One of two discs is held back by its width alone: it only has to be clear of them, and to go back to where it was.
      if (!((what === 'two discs' || tall[1] < tall[0] - 4) && Math.abs(tall[2] - tall[0]) < 3)) bad.push(`${what}, open: the bars come and go and it is ${tall.join(', ')} high`)
    },
    /** @param {number} width @param {number} height */
    async size(width, height) {
      await page.setViewport({ width, height, deviceScaleFactor: 1, isMobile: true, hasTouch: true })
      await page.waitForFunction((width) => innerWidth === width, {}, width)
      await page.evaluate(() => { const { cds } = /** @type {any} */ (window); cds.wake(); cds.hud.come(60000) })
      await rests()
    }
  }
  return at
  /** Until the case is drawn twice in the same place. */
  function rests() {
    return page.evaluate(async () => {
      const { cds } = /** @type {any} */ (window)
      const from = performance.now()
      for (let was = '', same = 0; (same < 3 || cds.glass.changing()) && performance.now() - from < 20000;) {
        await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
        const is = [...cds.stage.extent(cds.placed().slice(0, 1)), cds.zoom.z, cds.zoom.x, cds.zoom.y, cds.comics?.closeness()].join()
        same = is === was ? same + 1 : 0
        was = is
      }
    })
  }
}

// --- Discs -----------------------------------------------------------------------------------------------------------
{
  const { page, close } = await openPage({ width: WIDTH, height: HEIGHT, gpu, mobile: true, collection: /** @type {any} */ (pretendCollection(12, { doubleEvery: 4, art: true })), query: 'auto' })
  const at = eyes(page)
  try {
    await at.until('window.cds?.begun && cds.shown()', 90000)
    await page.evaluate(() => { const { cds } = /** @type {any} */ (window); cds.freeze(false); cds.tutorial.skip() })
    await at.listen()
    await at.die('over the shelf', true)
    for (const double of [false, true]) {
      const what = double ? 'two discs' : 'a disc'
      await page.evaluate(() => /** @type {any} */ (window).ran.splice(0))
      await page.evaluate((double) => { const { cds } = /** @type {any} */ (window); cds.choose(cds.albums.findIndex((/** @type {any} */ a) => (a.discs === 2) === double)) }, double)
      await at.until('cds.state.chosen?.list && cds.state.chosen.out > 0.99')
      await at.die(`${what} out`, false)
      await at.fades(`${what} out`)
      for (const open of [false, true]) {
        if (open) {
          await page.evaluate(() => /** @type {any} */ (window).cds.toggleLid())
          await at.until('cds.state.chosen.open === 1')
        }
        for (const [width, height] of SIZES) {
          await at.size(width, height)
          await at.over(`${what}, ${open ? 'open' : 'shut'}, ${width}x${height}`, open)
          if (BIGGER.has(`${width}x${height}`)) await at.bigger(`${what}, ${open ? 'open' : 'shut'}, ${width}x${height}`, open)
        }
        await at.size(WIDTH, HEIGHT)
      }
      await at.bars(what)
      await at.die(`${what} open`, false)
      await page.evaluate(() => { const w = /** @type {any} */ (window); w.ran.splice(0); w.cds.leave() })
      await at.until('!cds.state.chosen && cds.state.near < 0.01')
      await at.die(`${what} put back`, true)
      await at.fades(`${what} put back`)
    }
  } finally {
    await close()
  }
}
// --- Comics and books -----------------------------------------------------------------------------------------------
{
  const app = await openApp({ mobile: true, width: WIDTH, height: HEIGHT, discs: 4, gpu })
  const { page } = app
  const at = eyes(page)
  try {
    await settled(app)
    await at.until('cds.comics?.state().volumes > 0')
    await page.evaluate(() => { const { cds } = /** @type {any} */ (window); cds.freeze(false); cds.tutorial.skip(); cds.showCollection('comics') })
    await at.until('cds.collection === "comics" && cds.comics.state().ready && cds.shown()')
    await at.listen()
    await at.die('over the comics', true)
    await page.evaluate(() => { const w = /** @type {any} */ (window); w.ran.splice(0); w.cds.choose(Math.round(w.cds.state.goal)) })
    await at.until('cds.comics.holds() === "hand" && cds.comics.state().out?.phase === "held"')
    await at.die('a comic in the hand', false)
    await at.fades('a comic in the hand')
    for (const [width, height] of SIZES) {
      await at.size(width, height)
      await at.over(`a comic, ${width}x${height}`)
      if (BIGGER.has(`${width}x${height}`)) await at.bigger(`a comic, ${width}x${height}`)
    }
    await at.size(WIDTH, HEIGHT)
    await page.evaluate(() => void /** @type {any} */ (window).cds.comics.open())
    await at.until('document.querySelector("dialog.comic-ask[open]") || cds.comics.holds() === "reading"')
    await page.evaluate(() => /** @type {HTMLElement | null} */ (document.querySelector('.comic-ask .ways button:last-child'))?.click())
    await at.until('cds.comics.holds() === "reading" && cds.comics.reader()?.state().ready')
    await at.die('a comic being read', false)
    await page.evaluate(() => { /** @type {any} */ (window).ran.splice(0); void /** @type {any} */ (window).cds.comics.back() })
    for (const end = Date.now() + 30000; await page.evaluate(() => /** @type {any} */ (window).cds.comics.holds()); ) {
      assert.ok(Date.now() < end, 'the comic does not go back')
      await new Promise((resolve) => setTimeout(resolve, 300))
      await page.evaluate(() => { const { comics } = /** @type {any} */ (window).cds; if (comics.holds() === 'hand') void comics.back() })
    }
    await at.until('!cds.comics.state().going') // it comes with the shelf, and not before
    await at.die('the comic put back', true)
    await at.fades('the comic put back')
    assert.deepEqual(app.wrong, [])
  } finally {
    await app.close()
  }
}
assert.deepEqual(bad, [])
assert.ok(menusAway, 'made bigger, no case came near the menu')
step('the die goes as a disc or a comic is taken out, is not over an open one, and comes back as it is put back')
step(`no button lies over a case on ${SIZES.length} screens of telephones, shut or open, with one disc and with two`)
step('an open case gives way to the bars of the telephone, and takes the room as they go')
step('nor over one made bigger, and a touch of the bottom edge brings the menu back')
process.exit()
