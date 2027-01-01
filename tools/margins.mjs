// How far each control stands from the edges of the screen. On a PC it is one margin on the four sides. On a telephone it is 16
// on the four sides of what the page has: in the app that is the whole page, for Android's bars and a camera are outside it, on
// black; a browser says what it takes, and it counts from there. Upright, the two rows of the shelf begin and end at the same places.
//
//   node tools/margins.mjs [--shots <folder>]
import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import process from 'node:process'
import { openApp, settled, wait } from './comics/app.mjs'
import { makeShelves } from './made-shelves.mjs'

const at = process.argv.indexOf('--shots')
const shots = at > 0 ? process.argv[at + 1] : ''
if (shots) await mkdir(shots, { recursive: true })
const only = process.argv.includes('--only') ? process.argv[process.argv.indexOf('--only') + 1] : ''

/** What is taken at the top and at the foot of the page: nothing, as in the app; or what a browser says of a camera and a bar of gestures. */
const ZONES = { app: [0, 0], browser: [47, 34] }
const SCREENS = [['tel360', 360, 800, true], ['tel393', 393, 851, true], ['pc1080', 1920, 1080, false], ['pc4k', 3840, 2160, false]]

/** @type {string[]} */
const wrong = []
let measured = 0

/** The box of what is seen, and what it keeps from each edge. Runs in the page. */
function box(/** @type {string} */ selector) {
  const e = /** @type {HTMLElement | null} */ (document.querySelector(selector))
  if (!e || !e.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return null
  const r = e.getBoundingClientRect()
  return { left: r.left, right: innerWidth - r.right, top: r.top, bottom: innerHeight - r.bottom, x: r.x, width: r.width, height: r.height, end: r.right, spills: e.scrollWidth - e.clientWidth, size: getComputedStyle(e).fontSize }
}

for (const [name, width, height, finger] of /** @type {[string, number, number, boolean][]} */ (SCREENS)) {
  if (only && !name.startsWith(only)) continue
  const app = await openApp({ width, height, mobile: finger, gpu: false, discs: 14, folders: [await makeShelves()] })
  const { page } = app
  const cds = (/** @type {string} */ what) => page.evaluate(`(() => { const { cds } = window; return ${what} })()`)
  const come = () => cds('cds.hud.come(600000)')
  const still = async () => {
    await page.evaluate(() => { dispatchEvent(new Event('resize')); for (const a of document.getAnimations()) if (a.effect?.getComputedTiming().iterations !== Infinity) a.finish() })
    await wait(250)
  }
  const see = async (/** @type {string} */ selector) => {
    const it = await page.evaluate(box, selector)
    if (!it) wrong.push(`${name}: ${selector} is not seen`)
    return it
  }
  /** @param {string} where @param {number | undefined} got @param {number} want */
  const is = (where, got, want) => {
    if (got === undefined) return
    measured++
    if (Math.abs(got - want) > 0.5) wrong.push(`${name} ${where}: ${Math.round(got * 10) / 10}, and should be ${Math.round(want * 10) / 10}`)
  }
  /** Each zone a telephone may have; a PC has one case. @param {(over: number, under: number, zone: string) => Promise<void>} check what a control at the top, and at the foot, keeps from the edge */
  const every = async (check) => {
    for (const [zone, [top, bottom]] of /** @type {[string, number[]][]} */ (finger ? Object.entries(ZONES) : [['', [0, 0]]])) {
      if (finger) await page.evaluate((top, bottom) => { for (const [side, px] of [['top', top], ['bottom', bottom]]) document.documentElement.style.setProperty(`--safe-${side}`, `${px}px`) }, top, bottom)
      await come()
      await still()
      const margin = finger ? 16 : await page.evaluate(() => { const probe = document.body.appendChild(document.createElement('i')); probe.style.cssText = 'position:absolute;width:var(--margin)'; const px = probe.getBoundingClientRect().width; probe.remove(); return px })
      await check(margin + (top ?? 0), margin + (bottom ?? 0), zone)
      if (shots) await page.screenshot({ path: join(shots, `${name}-${check.name}${zone ? `-${zone.replace(' ', '-')}` : ''}.png`) })
    }
  }
  try {
    await settled(app)
    await page.waitForFunction(() => /** @type {any} */ (window).cds.comics?.items.length > 12, { timeout: 60000 })
    await page.evaluate(() => {
      const { cds } = /** @type {any} */ (window)
      cds.speak('es')
      cds.tutorial.skip()
      cds.freeze(false)
    })
    await page.waitForFunction(() => {
      const { cds } = /** @type {any} */ (window)
      cds.showCollection('all')
      const row = cds.rows.row()
      return row.length > 0 && !cds.state.then && !cds.state.chosen && row.some((/** @type {any} */ i) => i.volume)
    }, { timeout: 60000, polling: 100 })
    await wait(1500)
    await settled(app)
    await come()

    const die = (/** @type {boolean} */ shown) => page.evaluate((shown) => { /** @type {HTMLElement} */ (document.getElementById('surprise')).hidden = !shown }, shown)
    await die(true)
    for (const lang of ['en', 'es']) {
      await page.evaluate((lang) => /** @type {any} */ (window).cds.speak(lang), lang)
      await every(async function home(over, under, zone) {
        const where = (/** @type {string} */ what) => `${lang} home ${zone} ${what}`
        const [media, search, more, views, surprise] = [await see('#media'), await see('#search-button'), await see('#more'), await see('#views'), await see('#surprise')]
        const side = finger ? 16 : over
        is(where('#media left'), media?.left, side)
        is(where('#media top'), media?.top, over)
        is(where('#search-button top'), search?.top, over)
        is(where('#more right'), more?.right, side)
        is(where('#more top'), more?.top, over)
        is(where('#views bottom'), views?.bottom, under)
        is(where('#surprise bottom'), surprise?.bottom, under)
        if (!finger || !media || !search || !more || !views || !surprise) return
        is(where('left edge of the views, as that of the kinds'), views.x, media.x)
        is(where('right edge of the die, as that of the menu'), surprise.end, more.end)
        is(where('from the kinds to the search'), search.x - media.end, 8)
        is(where('from the views to the die'), surprise.x - views.end, 8)
        is(where('height of the views, as that of the kinds'), views.height, media.height)
        is(where('letters of the views, as those of the kinds'), parseFloat(views.size), parseFloat(media.size))
        for (const [what, row] of /** @type {const} */ ([['#media', media], ['#views', views]])) if (row.spills > 0) wrong.push(`${name} ${where(what)} does not hold its words: ${row.spills} px over`)
      })
    }
    // Without the die, the views end where the menu does.
    await die(false)
    if (finger) await every(async function alone(_over, _under, zone) {
      is(`home ${zone} #views right, without the die`, (await see('#views'))?.right, 16)
    })

    await cds('cds.menu.open()')
    await wait(600)
    await every(async function menu(over, under, zone) {
      const it = await see('#menu')
      is(`menu ${zone} right`, it?.right, finger ? 16 : over)
      if (finger) is(`menu ${zone} left`, it?.left, 16)
      is(`menu ${zone} ${finger ? 'bottom' : 'top'}`, finger ? it?.bottom : it?.top, finger ? under : over)
    })
    await cds('cds.menu.close()')
    await wait(400)

    await come()
    await page.$eval('#search-button', (e) => /** @type {HTMLElement} */ (e).click())
    await wait(600)
    await page.keyboard.type('a')
    await wait(800)
    await every(async function search(over, under, zone) {
      const field = await see('#search-panel .search-field')
      const card = await see('#search-panel .search-card')
      is(`search ${zone} field top`, field?.top, over)
      if (finger) {
        is(`search ${zone} field left`, field?.left, 16)
        is(`search ${zone} list left`, card?.left, 16)
        is(`search ${zone} list right`, card?.right, 16)
      }
      if (!finger) is(`search ${zone} list bottom`, card?.bottom, under)
      else if (card && card.bottom < under - 0.5) wrong.push(`${name} search ${zone} list goes under the margin: ${card.bottom}`)
      // Inside the sheet: 12 round all of it, as on a PC, and on a telephone 8 between what is shown, the order and the list.
      const within = await page.evaluate(() => {
        const of = (/** @type {string} */ selector) => /** @type {HTMLElement} */ (document.querySelector(`#search-panel ${selector}`)).getBoundingClientRect()
        const [card, shows, orders, list, row] = ['.search-card', '.shows', '.order-choice', '.search-results', '.search-result'].map(of)
        const first = of('.order-choice button')
        return { top: shows.top - card.top, pill: first.left - card.left, left: row.left - card.left, right: card.right - row.right, bottom: card.bottom - list.bottom, order: orders.top - shows.bottom, list: list.top - orders.bottom, tab: shows.height, button: first.height }
      })
      for (const side of /** @type {const} */ (['top', 'pill', 'left', 'right', 'bottom'])) is(`search ${zone} inside, ${side}`, within[side], 12)
      is(`search ${zone} from the order to the list`, within.list, 8)
      if (!finger) return
      is(`search ${zone} from what is shown to the order`, within.order, 8)
      for (const what of /** @type {const} */ (['tab', 'button'])) if (within[what] < 48) wrong.push(`${name} search ${zone} ${what} is ${within[what]} high: too small for a finger`)
    })
    await page.keyboard.press('Escape')
    await wait(300)
    await page.keyboard.press('Escape')
    await wait(600)

    await cds("cds.showCollection('music')")
    await wait(1500)
    await cds('cds.choose(1)')
    await wait(2500)
    await every(async function bar(_over, under, zone) {
      const it = await see('#close-up')
      is(`bar ${zone} bottom`, it?.bottom, under)
      if (finger) for (const side of /** @type {const} */ (['left', 'right'])) is(`bar ${zone} ${side}`, it?.[side], 16)
    })
    await cds('cds.leave()')
    await wait(1500)
    await cds("cds.showCollection('all')")
    await wait(1500)

    for (const [what, title] of [['comic', 'Salt Lantern'], ['book', 'Orchard']]) {
      await page.waitForFunction(() => !(/** @type {any} */ (window).cds.comics.state().holds), { timeout: 40000 })
      await page.evaluate((title) => {
        const { cds } = /** @type {any} */ (window)
        const slot = cds.rows.row().findIndex((/** @type {any} */ i) => (i.volume?.series ?? i.title).includes(title) || i.title.includes(title))
        cds.state.scroll = cds.state.goal = slot
        cds.choose(slot)
      }, title)
      await page.waitForFunction(() => /** @type {any} */ (window).cds.comics.state().out?.phase === 'held', { timeout: 40000 })
      await wait(500)
      await page.evaluate(() => void /** @type {any} */ (window).cds.comics.open())
      await page.waitForFunction(() => /** @type {any} */ (window).cds.comics.state().holds === 'reading', { timeout: 40000 })
      await wait(1500)
      const bar = what === 'comic' ? '.reader-bar' : '.text-reader-bar'
      await every(async function reading(over, under, zone) {
        for (let i = 0; i < 6 && !(await page.$eval(bar, (e) => e.matches('.shown'))); i++) {
          if (finger) await page.touchscreen.tap(width / 2, height / 2)
          else await page.mouse.click(width / 2, height / 2)
          await wait(600)
        }
        await page.$eval(bar, (e) => e.dispatchEvent(new Event('pointerdown', { bubbles: true })))
        await still()
        const it = await see(bar)
        is(`${what} ${zone} bar bottom`, it?.bottom, under)
        if (finger) for (const side of /** @type {const} */ (['left', 'right'])) is(`${what} ${zone} bar ${side}`, it?.[side], 16)
        // Where the page is said, at the top, when it is said.
        const number = await page.evaluate(() => { const e = document.querySelector('.reader-number'); return e ? parseFloat(getComputedStyle(e).top) : null })
        if (what === 'comic' && number !== null) is(`${what} ${zone} page number top`, number, over)
      })
      await cds('cds.comics.reader().close()')
      await wait(1500)
      await cds('cds.comics.back()')
      await wait(1500)
    }
  } catch (error) {
    wrong.push(`${name}: ${error instanceof Error ? error.stack : error}`)
  } finally {
    await app.close()
  }
}
if (wrong.length) console.error(wrong.join('\n'))
console.log(`margins: ${measured} distances measured, ${wrong.length} wrong`)
process.exitCode = wrong.length || !measured ? 1 : 0
