// The app started with the screen off, on the page of the Android app: no picture is drawn, volumes that were just added join
// the shelf, a finger touches the bar and passes the shelf, and only then the screen is turned on. The shelf has to be there.
//
//   node tools/comics/asleep.mjs [--page where] [--only n] [--repeat times] [--no-debugger]
//        with a page already built, by `node android/web/build.mjs where`, instead of this one's; only one of the starts; and all of
//        it so many times. If the page stops answering, what it was doing is written in
//        shots/stuck-asleep-*.json: with its stack, unless it goes without the debugger, which changes how the page runs
import assert from 'node:assert/strict'
import { copyFile, link, mkdir, mkdtemp, readdir, rm } from 'node:fs/promises'
import { freemem, tmpdir } from 'node:os'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import sharp from 'sharp'
import { COMICS, openPhone, SHOW_CHOSEN } from '../made-phone.mjs'
import { watchStuck } from '../stuck.mjs'
import { wait } from './app.mjs'
import { makeComics } from './made.mjs'
import { startComics } from './start.mjs'

const { values } = parseArgs({ options: { page: { type: 'string' }, only: { type: 'string' }, repeat: { type: 'string', default: '1' }, 'no-debugger': { type: 'boolean' } } })
/** How many volumes there were, and how many there are at the next start. */
const [BEFORE, AFTER] = [25, 43]
/**
 * `told`: whether the page knows that nobody sees it, or only gets no pictures; `touched` and `shown`: when, in milliseconds
 * from its start; `added`: whether volumes joined since the last time; `after`: hide once covers are made, empty every 2D canvas, and check returning from the hand, off-screen volumes made before hiding, and newly built page blocks.
 * `bar`: the finger waits for the bar to be there, so what it asks for has to be done.
 * @type {{ told: boolean, touched: number, shown: number, added: boolean, after?: 'calm' | 'hidden-take', bar?: true }[]}
 */
const STARTS = [
  { told: true, touched: 6000, shown: 9000, added: true },
  { told: true, touched: 1500, shown: 9000, added: true },
  { told: true, touched: 700, shown: 2500, added: true },
  { told: true, touched: 2500, shown: 3200, added: true },
  { told: false, touched: 6000, shown: 9000, added: true },
  { told: false, touched: 1500, shown: 9000, added: true },
  { told: false, touched: 2500, shown: 3200, added: true },
  { told: true, touched: 6000, shown: 9000, added: false },
  { told: false, touched: 0, shown: 0, added: false, after: 'calm' },
  { told: true, touched: 0, shown: 0, added: false, after: 'calm' },
  { told: true, touched: 0, shown: 0, added: false, after: 'hidden-take' },
  { told: false, touched: 0, shown: 9000, added: true, bar: true }
]

const folder = await mkdtemp(join(tmpdir(), 'shelfworn-asleep-'))
const made = await makeComics()
const some = join(made, 'Manga', 'Rainy Station')
const files = (await readdir(some)).filter((name) => name.endsWith('.cbz'))
const volume = (/** @type {number} */ n) => join(folder, 'Manga', `Series ${n % 4}`, `Series ${n % 4} ${String(n).padStart(2, '0')}.cbz`)
for (let n = 0; n < 4; n++) await mkdir(join(folder, 'Manga', `Series ${n}`), { recursive: true })
const add = async (/** @type {number} */ from, /** @type {number} */ to) => {
  for (let n = from; n < to; n++) await link(join(some, files[n % files.length]), volume(n)).catch(async (e) => {
    if (e.code === 'EXDEV') await copyFile(join(some, files[n % files.length]), volume(n))
    else if (e.code !== 'EEXIST') throw e
  })
}
const take = async (/** @type {number} */ from, /** @type {number} */ to) => {
  for (let n = from; n < to; n++) await rm(volume(n), { force: true })
}
await add(0, BEFORE)

const it = await openPhone({ discs: 30, comics: folder, given: values.page })
const { page } = it
const stuck = await watchStuck(page, { pid: it.pid, name: 'asleep', debug: !values['no-debugger'], state: () => {
  const { cds } = /** @type {any} */ (window)
  return { comics: cds?.comics?.state(), collection: cds?.collection, shown: cds?.shown(), goal: cds?.state.goal, scroll: cds?.state.scroll, hidden: document.hidden, folders: [...document.querySelectorAll('#comics[open] :is(.folders li, .says, .row .main)')].map((e) => e.textContent), lost: cds?.stage.renderer.getContext().isContextLost() }
} })
// The screen: while it is off the page gets no pictures, and is told so or not. Its 2D canvases can be emptied while hidden, as Android may do.
await page.evaluateOnNewDocument(() => {
  /** @type {Set<HTMLCanvasElement>} */
  const canvases = new Set()
  const getCtx = /** @type {(type: string, ...rest: any[]) => any} */ (HTMLCanvasElement.prototype.getContext)
  HTMLCanvasElement.prototype.getContext = /** @type {any} */ (function (/** @type {string} */ type, /** @type {any[]} */ ...rest) {
    const ctx = getCtx.call(this, type, ...rest)
    if (type === '2d' && ctx) canvases.add(this)
    return ctx
  })
  const how = sessionStorage.getItem('asleep')
  let off = Boolean(how && how !== 'awake')
  let hidden = how === 'told'
  /** @type {Map<number, FrameRequestCallback>} */
  const held = new Map()
  const [ask, drop] = [requestAnimationFrame.bind(window), cancelAnimationFrame.bind(window)]
  let last = 1e6
  window.requestAnimationFrame = (then) => {
    if (!off) return ask(then)
    held.set(++last, then)
    return last
  }
  window.cancelAnimationFrame = (id) => void (held.delete(id) || drop(id))
  if (how) {
    Object.defineProperty(document, 'hidden', { get: () => hidden })
    Object.defineProperty(document, 'visibilityState', { get: () => (hidden ? 'hidden' : 'visible') })
  }
  Object.assign(window, {
    emptyCanvases() {
      let n = 0
      for (const c of canvases) {
        const g = /** @type {CanvasRenderingContext2D | null} */ (getCtx.call(c, '2d'))
        if (g && c.width > 0 && c.height > 0) {
          g.clearRect(0, 0, c.width, c.height)
          n++
        }
      }
      return n
    },
    turnOff(tell = true) {
      off = true
      if (tell && !hidden) {
        hidden = true
        document.dispatchEvent(new Event('visibilitychange'))
      }
    },
    turnOn() {
      off = false
      const was = hidden
      hidden = false
      for (const then of held.values()) ask(then)
      held.clear()
      if (was) document.dispatchEvent(new Event('visibilitychange'))
    }
  })
})
const state = () => page.evaluate(() => {
  const { cds } = /** @type {any} */ (window)
  const { state: s, zoom, comics } = cds
  const of = comics?.state()
  return {
    collection: cds.collection, volumes: of?.volumes, warm: of?.warm, objects: of?.objects, holds: of?.holds, ready: of?.ready, coming: of?.coming, view: s?.view, goal: s?.goal, scroll: s?.scroll, side: s?.side,
    fade: s?.fade, since: s?.since, waits: Boolean(s?.then), zoom: zoom && { ...zoom }, placed: cds.placed().length, seen: cds.placed().filter((/** @type {any} */ p) => p.seen).length
  }
})
/** How much of the middle of the picture has something in it, of 1. */
async function filled() {
  const { data } = await sharp(await page.screenshot()).extract({ left: 20, top: 130, width: 350, height: 520 }).greyscale().raw().toBuffer({ resolveWithObject: true })
  return data.reduce((sum, v) => sum + (v > 40 ? 1 : 0), 0) / data.length
}
/** How much of the front volume's cover has its own colour (not blank grey sheen from an emptied 2D canvas), of 1. */
async function colored(box = { left: 110, top: 340, width: 150, height: 200 }) {
  const { data, info } = await sharp(await page.screenshot()).extract(box).raw().toBuffer({ resolveWithObject: true })
  let n = 0
  for (let i = 0; i < data.length; i += info.channels) {
    const [r, g, b] = [data[i], data[i + 1], data[i + 2]]
    if (Math.max(r, g, b) - Math.min(r, g, b) > 18) n++
  }
  return n / (info.width * info.height)
}
/** The same, once the picture is still: the volumes go to their places little by little, and slower on a busy machine. */
async function settledFill() {
  let [last, same] = [await filled(), 0]
  for (const end = performance.now() + 20000; same < 3 && performance.now() < end;) {
    await wait(200)
    const fill = await filled()
    same = Math.abs(fill - last) < 0.005 ? same + 1 : 0
    last = fill
  }
  return last
}
const open = async (how = '') => {
  await page.evaluate((as) => as ? sessionStorage.setItem('asleep', as) : sessionStorage.removeItem('asleep'), how)
  await page.goto(`http://127.0.0.1:${it.port}/`)
}
/**
 * Until every cover in reach is on the shelf, and then until the shelf is drawn with them. A volume is made with each picture,
 * and without a graphics card on a busy machine one took more than half a second: all of the time went in drawing, and none
 * of it was the app's. So the shelf is not drawn while they are made.
 * @param {number} volumes
 */
async function calm(volumes) {
  await page.waitForFunction(() => {
    const w = /** @type {any} */ (window)
    if (!w.cds?.stage) return false
    w.drawn = w.cds.stage.draw
    w.cds.stage.draw = () => {}
    return true
  }, { timeout: 30000 })
  await page.waitForFunction((n) => {
    const { cds } = /** @type {any} */ (window)
    const s = cds?.comics?.state()
    return s?.volumes === n && cds.collection === 'comics' && cds.shown() && s.ready && !s.coming
  }, { timeout: 30000 }, volumes)
  // The second picture is asked for once the first is out: by then what they are made of is with the card.
  await page.evaluate(() => /** @type {Promise<void>} */ (new Promise((done) => {
    const { cds, drawn } = /** @type {any} */ (window)
    let left = 2
    cds.stage.draw = (/** @type {any[]} */ ...what) => {
      drawn.apply(cds.stage, what)
      if (--left) return void setTimeout(cds.wake)
      cds.stage.draw = drawn
      done()
    }
    cds.wake()
  })))
}
const finger = await page.createCDPSession()
const touch = (/** @type {string} */ type, /** @type {number} */ x, /** @type {number} */ y) => finger.send('Input.dispatchTouchEvent', { type: /** @type {'touchStart'} */ (type), touchPoints: type === 'touchEnd' ? [] : [{ x, y }] })
async function swipe(/** @type {number} */ by) {
  await touch('touchStart', 200, 420)
  for (let i = 1; i <= 6; i++) {
    await touch('touchMove', 200 + (by * i) / 6, 420)
    await wait(16)
  }
  await touch('touchEnd', 0, 0)
}

const wrong = []
let starts = 0
try {
  stuck.step('the first start, to compare with')
  await page.goto(`http://127.0.0.1:${it.port}/`)
  await page.waitForFunction(() => /** @type {HTMLDialogElement} */ (document.getElementById('music')).open)
  await page.waitForSelector('#choose:enabled')
  await page.tap('#choose')
  await page.waitForSelector('#folders input')
  await page.tap('#done')
  it.phone.picks = COMICS
  await page.waitForFunction(() => /** @type {any} */ (window).cds?.begun, { timeout: 30000 })
  await page.evaluate(() => {
    const folders = /** @type {HTMLElement} */ (document.querySelector('[data-set=comicFolders]'))
    folders.click()
  })
  await page.waitForSelector('#comics .choose:enabled')
  // Android's window is another one, and the page is told of the folder when the person comes back from it.
  it.phone.choosing = 1000
  await page.click('#comics .choose')
  await page.waitForSelector(SHOW_CHOSEN)
  await page.click(SHOW_CHOSEN)
  // A transition can begin between two browser calls: only ask in the same turn that found it idle.
  await page.waitForFunction(`(${startComics})(window.cds, document.getElementById('comics'), ${BEFORE})`, { timeout: 60000 })
  await calm(BEFORE)
  await wait(1500)
  const whole = await filled()
  const wholeColor = await colored()
  console.log(`a start with the screen on fills ${whole.toFixed(2)} of the middle (cover colour ${wholeColor.toFixed(2)})`)
  assert.ok(whole > 0.1 && wholeColor > 0.2, 'there is nothing to compare with')
  // A page that is there in time takes the finger on the bar, and its volumes stand by their spines: they fill much less.
  /** @type {Record<string, number>} */
  const fillsOf = { [(await state()).view]: whole }
  await page.evaluate(() => /** @type {any} */ (window).cds.show('shelf'))
  await page.waitForFunction(() => { const { cds } = /** @type {any} */ (window); return cds.state.view === 'shelf' && !cds.state.then && cds.shown() && cds.comics.state().ready }, { timeout: 30000 })
  fillsOf.shelf = await settledFill()
  console.log(`and ${fillsOf.shelf.toFixed(2)} in the view of the shelf`)
  assert.ok(fillsOf.shelf > 0.05, 'there is nothing to compare the shelf with')
  const chosen = [...STARTS.entries()].filter(([n]) => !values.only || Number(values.only) === n)
  for (const [n, { told, touched, shown, added, after: hideAfter, bar: byBar }] of Array.from({ length: Number(values.repeat) }, () => chosen).flat()) {
    // Each start begins as the first did, in Cascade, even if the preceding one chose another view.
    await page.evaluate(() => localStorage.removeItem('view'))
    if (starts++ || n) {
      stuck.step(`before start ${starts}, of kind ${n}: the page anew with ${BEFORE} volumes (${Math.round(freemem() / 1e6)} MB free)`)
      await page.evaluate(() => sessionStorage.removeItem('asleep'))
      await page.goto(`http://127.0.0.1:${it.port}/licences.txt`) // the page and its library are gone
      await take(BEFORE, AFTER)
      await page.goto(`http://127.0.0.1:${it.port}/`)
      await calm(BEFORE)
      await wait(300)
    }
    stuck.step(`start ${starts}, of kind ${n}`)
    if (added) await add(BEFORE, AFTER)
    if (hideAfter) {
      await open('awake')
      await calm(BEFORE)
      await wait(600)
      const before = await state()
      const unshown = before.objects > before.seen ? before.seen : Math.min(BEFORE - 1, before.seen + 1)
      await page.evaluate((tell) => /** @type {any} */ (window).turnOff(tell), told)
      if (hideAfter === 'hidden-take') {
        // Taking an unbuilt volume out while hidden must not leave blank 2D canvases on the card when shown.
        await page.evaluate(() => {
          const { cds } = /** @type {any} */ (window)
          const item = cds.comics.items[14]
          cds.state.goal = cds.state.scroll = 14
          cds.comics.take(item, 14)
        })
        await wait(500)
      }
      const emptied = await page.evaluate(() => /** @type {any} */ (window).emptyCanvases())
      await wait(300)
      await page.evaluate(() => /** @type {any} */ (window).turnOn())
      if (hideAfter === 'hidden-take') {
        await page.waitForFunction(() => /** @type {any} */ (window).cds?.comics?.state().out?.wears === true, { timeout: 15000 })
        await wait(400)
        const handColor = await colored()
        await page.evaluate(() => /** @type {any} */ (window).cds?.comics?.back())
        await page.waitForFunction(() => !/** @type {any} */ (window).cds?.comics?.state().holds && /** @type {any} */ (window).cds?.comics?.state().going === 0, { timeout: 15000 })
        await wait(500)
        const backColor = await colored()
        const ok = Math.min(handColor, backColor) > wholeColor * 0.4
        console.log(`${ok ? '  ok ' : ' FAIL'} ${n} ${JSON.stringify(STARTS[n])} emptied=${emptied} handColor=${handColor.toFixed(2)} backColor=${backColor.toFixed(2)}`)
        if (!ok || process.env.SAYS) {
          await mkdir('shots', { recursive: true })
          await page.screenshot({ path: `shots/asleep-${n}.png` }).catch(() => {})
          console.log('   before', JSON.stringify(before), '\n   after', JSON.stringify(await state()))
        }
        if (!ok) wrong.push(n)
        continue
      }
      // Put the front volume in the hand and back onto the shelf, then move to an off-screen volume that was already made before hiding.
      await wait(600)
      await touch('touchStart', 196, 420)
      await touch('touchEnd', 0, 0)
      await page.waitForFunction(() => /** @type {any} */ (window).cds?.comics?.state().out?.wears === true, { timeout: 15000 })
      await page.evaluate(() => /** @type {any} */ (window).cds?.comics?.back())
      await page.waitForFunction(() => !/** @type {any} */ (window).cds?.comics?.state().holds && /** @type {any} */ (window).cds?.comics?.state().going === 0, { timeout: 15000 })
      await wait(500)
      const backColor = await colored()
      await page.evaluate((slot) => {
        const { cds } = /** @type {any} */ (window)
        cds.state.goal = slot
        cds.wake()
      }, unshown)
      await page.waitForFunction((slot) => Math.abs(/** @type {any} */ (window).cds.state.scroll - slot) < 0.02, { timeout: 15000 }, unshown)
      await wait(500)
      const swipedColor = await colored()
      const minColor = Math.min(backColor, swipedColor)
      const ok = minColor > wholeColor * 0.4
      console.log(`${ok ? '  ok ' : ' FAIL'} ${n} ${JSON.stringify(STARTS[n])} emptied=${emptied} backColor=${backColor.toFixed(2)} offscreenColor=${swipedColor.toFixed(2)} (slot ${unshown})`)
      if (!ok || process.env.SAYS) {
        await mkdir('shots', { recursive: true })
        await page.screenshot({ path: `shots/asleep-${n}.png` }).catch(() => {})
        console.log('   before', JSON.stringify(before), '\n   after', JSON.stringify(await state()))
      }
      if (!ok) wrong.push(n)
      continue
    }
    stuck.step(`start ${starts}, of kind ${n}: opened with the screen off`)
    await open(told ? 'told' : 'untold')
    const from = performance.now()
    const at = (/** @type {number} */ ms) => wait(Math.max(0, ms - (performance.now() - from)))
    await at(touched)
    if (byBar) await page.waitForFunction(() => {
      const button = document.querySelector('#views [data-view=shelf]')
      const r = button?.getBoundingClientRect()
      return r?.width && button?.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2))
    }, { timeout: 30000, polling: 50 })
    const bar = await page.evaluate(() => {
      const r = document.querySelector('#views [data-view=shelf]')?.getBoundingClientRect()
      return r && { x: r.x + r.width / 2, y: r.y + r.height / 2 }
    })
    await touch('touchStart', bar?.x ?? 100, bar?.y ?? 800)
    await touch('touchEnd', 0, 0)
    await wait(150)
    await swipe(-150)
    await wait(150)
    await swipe(-150)
    await at(shown)
    stuck.step(`start ${starts}, of kind ${n}: the screen is turned on`)
    await page.evaluate(() => /** @type {any} */ (window).emptyCanvases())
    // The screen can come on before the page has begun, as it did on a slow machine 2.5 s after its start: there is no shelf to ask then.
    const before = await page.evaluate(() => Boolean(/** @type {any} */ (window).cds)) ? await state() : 'it had not begun'
    await page.evaluate(() => /** @type {any} */ (window).turnOn())
    // The time that the shelf has to be there counts from when both are so.
    await page.waitForFunction(() => /** @type {any} */ (window).cds?.begun, { timeout: 30000 })
    await wait(3500)
    const [fills, after] = [await filled(), await state()]
    const ok = fills > (fillsOf[after.view] ?? whole) * 0.4 && (!byBar || after.view === 'shelf')
    console.log(`${ok ? '  ok ' : ' FAIL'} ${n} ${JSON.stringify(STARTS[n])} fills ${fills.toFixed(2)}, in ${after.view}`)
    if (!ok || process.env.SAYS) {
      await mkdir('shots', { recursive: true })
      await page.screenshot({ path: `shots/asleep-${n}.png` }).catch(() => {})
      console.log('   before', JSON.stringify(before), '\n   after', JSON.stringify(after))
    }
    if (!ok) wrong.push(n)
  }
  assert.deepEqual(it.wrong, [])
  assert.deepEqual(wrong, [], 'the shelf is empty after these starts')
  console.log(`ok: the shelf is there however it was started, ${starts} times`)
} catch (error) {
  await stuck.failed(error)
  throw error
} finally {
  await stuck.end()
  await it.close()
  await rm(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(() => {})
}
process.exit()
