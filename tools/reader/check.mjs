// node tools/reader/check.mjs [phone|desk|fresh|kept|own ...] [--late 1400]: the built trial page, tried with real touch
// events, keys and a made-up controller. One hidden Chrome at a time, without the graphics card. With --late, while
// pages go by along the fore-edge the browser draws so many milliseconds later each time, as on a machine that stalls.
import '../own-folder.mjs'
import assert from 'node:assert/strict'
import { Buffer } from 'node:buffer'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'
import { DESK, openTrial, PHONE, wait } from './browser.mjs'
import { buildTrial } from './build.mjs'
import { zipOf } from './zip.mjs'

const late = process.argv.indexOf('--late')
const LATE = late < 0 ? 0 : Number(process.argv.splice(late, 2)[1])
/** Small, as the processor draws it: what is looked at is where each page is, and which. */
const SMALL = { ...DESK, width: 960, height: 540 }
const FOLDER = fileURLToPath(new URL('../../dist/reader', import.meta.url))
await buildTrial(FOLDER, false)
const pageFile = (/** @type {string} */ id, /** @type {number} */ n) => join(FOLDER, 'pages', id, `${String(n).padStart(3, '0')}.webp`)
/** @typedef {Awaited<ReturnType<typeof openTrial>>} Trial */
let done = 0
/** @param {string} what @param {() => Promise<unknown>} act */
async function check(what, act) {
  const began = performance.now()
  await act()
  done++
  console.log(`  ok  ${what} (${Math.round(performance.now() - began)} ms)`)
}
const LIKE = { width: 90, height: 130, fit: /** @type {const} */ ('fill') }
const dotsOf = (/** @type {import('sharp').Sharp} */ picture) => picture.resize(LIKE).removeAlpha().toColourspace('srgb').raw().toBuffer()
/** How unlike a page and what is seen are, from 0 to 255. @param {Buffer} shot @param {string} file @param {number} [half] of a drawing over two, the one at the left, 0, or at the right, 1 */
async function unlike(shot, file, half) {
  let page = sharp(file)
  if (half !== undefined) {
    const { width: w, height: h } = await page.metadata()
    page = page.extract({ left: half ? w >> 1 : 0, top: 0, width: w >> 1, height: h })
  }
  const own = await dotsOf(page)
  return own.reduce((sum, v, i) => sum + Math.abs(v - shot[i]), 0) / own.length
}
/** That a part of the screen has this page: it is far more like it than like the ones beside it. @param {Trial} t @param {[number, number, number, number]} where @param {string} id @param {number} n @param {number} [half] */
async function has(t, where, id, n, half) {
  const [left, top, width, height] = where.map(Math.round)
  const shot = await dotsOf(sharp(await t.page.screenshot()).extract({ left, top, width, height }))
  const own = await unlike(shot, pageFile(id, n), half)
  for (const other of [n - 1, n + 1]) {
    if (other < 0 || other > (id === 'comic' ? 31 : 199)) continue
    const not = await unlike(shot, pageFile(id, other))
    assert.ok(own < not * 0.4, `page ${n} should be there: it differs by ${own.toFixed(1)}, and page ${other} by ${not.toFixed(1)}`)
  }
}
/** The page as large as it is, on a phone. @param {any} s @returns {[number, number, number, number]} */
const whole = (s) => [s.bounds.left, s.bounds.top, s.bounds.right - s.bounds.left, s.bounds.bottom - s.bounds.top]
const setLight = (/** @type {Trial} */ t, /** @type {number} */ light) => t.page.evaluate((light) => /** @type {any} */ (window).trial.keep.put('tastes', { sound: 0.6, light }), light)

/** Every gesture from right to left. From left to right only the edge under the finger: test/reader-hand.test.mjs has both ways of the rest. @param {Trial} t @param {string} id @param {boolean} rtl */
async function gestures(t, id, rtl) {
  const { touch } = t
  const W = PHONE.width
  /** `x` as if the next page were at the right. */
  const at = (/** @type {number} */ x, y = 430) => /** @type {[number, number]} */ ([rtl ? W - x : x, y])
  /** Where that is on the page, from its spine, in its widths: the pages that are left take a little beside it. @param {number} x @param {any} s */
  const on = (x, { bounds: { left, right } }) => (x - (rtl ? W - right : left)) / (right - left)
  const said = rtl ? 'right to left' : 'left to right'
  await setLight(t, 0)
  let s = await t.open(id)
  assert.equal(s.rtl, rtl)

  await check(`${said}: the page's edge is under the finger, slowly and quickly`, async () => {
    const from = (await t.rest()).page
    await touch.slide(at(380), at(250), 300, { lift: false })
    for (const [x, ms] of [[180, 225], [90, 30]]) {
      await touch.slide(at(x + 40), at(x), ms, { press: false, lift: false })
      await wait(260)
      s = await t.state()
      assert.ok(Math.abs(s.edge - on(x, s)) < 0.012, `the finger is at ${on(x, s)} and the edge at ${s.edge}`)
    }
    await wait(400)
    // Wait for pending page images and their final picture before measuring
    // whether a still hand keeps the renderer awake.
    const { drawn } = await t.rest()
    await wait(300)
    assert.equal((await t.state()).drawn, drawn, 'it draws with the finger still')
    await touch.up()
    assert.equal((await t.rest()).page, from + 1)
  })
  const shut = () => t.page.evaluate(() => /** @type {any} */ (window).trial.reader().close()).then(() => wait(150))
  if (!rtl) return shut()
  await check(`${said}: let go before half way it falls back, and after it goes on`, async () => {
    const { page } = await t.rest()
    await touch.slide(at(380), at(260), 300, { lift: false })
    await wait(120)
    await touch.up()
    assert.equal((await t.rest()).page, page, 'it did not fall back')
    await touch.slide(at(380), at(150), 300, { lift: false })
    await wait(120)
    await touch.up()
    assert.equal((await t.rest()).page, page + 1, 'it did not go on')
    // Back: the page that was turned comes with the finger.
    await touch.slide(at(20), at(300), 300, { lift: false })
    await wait(260)
    s = await t.state()
    assert.ok(Math.abs(s.edge - on(300, s)) < 0.012)
    await touch.up()
    assert.equal((await t.rest()).page, page, 'it did not come back')
  })
  await check(`${said}: a flick turns it, however short`, async () => {
    const { page } = await t.rest()
    await touch.flick(at(340), at(265))
    assert.equal((await t.rest()).page, page + 1)
    await touch.flick(at(60), at(135))
    assert.equal((await t.rest()).page, page)
  })
  await check(`${said}: a tap on the side turns at once, and taps are not lost`, async () => {
    const { page } = await t.rest()
    for (let i = 0; i < 4; i++) {
      await touch.tap(...at(370))
      assert.equal((await t.state()).page, page + i + 1, 'the tap waited')
      await wait(70)
    }
    s = await t.rest()
    assert.equal(s.page, page + 4)
    await touch.tap(...at(20))
    assert.equal((await t.rest()).page, page + 3)
    await has(t, whole(await t.rest()), id, page + 3)
  })
  await check(`${said}: along the fore-edge pages go by, both ways, and stop with the finger`, async () => {
    const { page } = await t.rest()
    const soon = await t.page.evaluateHandle((late) => {
      const soon = window.requestAnimationFrame
      if (late) window.requestAnimationFrame = (act) => window.setTimeout(() => soon(act), late)
      return soon
    }, LATE)
    await touch.slide(at(382, 300), at(382, 420), 1500, { lift: false })
    // Pages go by as they are drawn: they are counted once all of it is, with the finger where it was.
    const slow = await t.rest()
    assert.ok(slow.page - page >= 3 && slow.page - page <= 7, `slowly, ${slow.page - page} pages for 120 pixels`)
    assert.equal(slow.edge, null, 'a page is left in the air')
    await touch.slide(at(382, 420), at(382, 780), 260, { press: false, lift: false })
    const fast = await t.rest()
    assert.ok(fast.page - slow.page > 20, `fast, ${fast.page - slow.page} pages`)
    await touch.slide(at(382, 780), at(382, 710), 750, { press: false, lift: false })
    const back = await t.rest()
    assert.ok(back.page < fast.page && back.page > slow.page, 'it did not come back a little')
    await touch.up()
    assert.equal((await t.rest()).page, back.page, 'it moved after the finger left')
    // The other side of the book does the same.
    await touch.slide(at(12, 640), at(12, 120), 300)
    assert.ok((await t.rest()).page < back.page)
    await t.page.evaluate((soon) => void (window.requestAnimationFrame = soon), soon)
  })
  await check(`${said}: the same finger passes as many pages when the pictures come late`, async () => {
    /** The pages of one quick stretch after a rest, with each picture so many milliseconds late: the page is busy, and is told of the finger once for each. @param {number} late */
    const passes = async (late) => {
      await t.page.evaluate(() => /** @type {any} */ (window).trial.reader().goTo(9))
      await t.rest()
      await t.page.evaluate((late) => {
        const w = /** @type {any} */ (window)
        w.busy = late > 0
        const each = () => {
          for (const from = performance.now(); performance.now() - from < late;);
          if (w.busy) requestAnimationFrame(each)
        }
        if (w.busy) requestAnimationFrame(each)
      }, late)
      await touch.slide(at(382, 380), at(382, 420), 500, { lift: false })
      const from = await t.rest()
      await wait(400)
      await touch.slide(at(382, 420), at(382, 780), 260, { press: false, lift: false })
      const to = await t.rest()
      await touch.up()
      await t.page.evaluate(() => void (/** @type {any} */ (window).busy = false))
      return to.page - from.page
    }
    const [quick, late] = [await passes(0), await passes(300)]
    assert.ok(Math.abs(late - quick) <= quick * 0.1, `${quick} pages with quick pictures, and ${late} with late ones`)
  })
  await check(`${said}: closer, a finger moves the page, and a second swipe at its end turns it, as close as it was`, async () => {
    await t.page.evaluate(() => /** @type {any} */ (window).trial.reader().goTo(9))
    const { page } = await t.rest()
    await touch.twice([200, 380], [202, 384])
    await wait(80)
    s = await t.rest()
    assert.ok(s.size > 2 && !s.bar, 'two taps did not bring it closer')
    const { size } = s
    const next = page + (rtl ? -1 : 1)
    for (const [what, from, to, then] of /** @type {[string, [number, number], [number, number], number][]} */ ([
      ['to its end', [380, 400], [40, 380], page], ['and once more', [380, 400], [20, 420], next],
      ['back from where that one begins', [20, 300], [385, 320], page]
    ])) {
      const was = await t.state()
      await touch.slide(from, to, 140)
      s = await t.rest()
      assert.equal(s.page, then, `${what}: it is at another page`)
      assert.ok(Math.abs(s.size - size) < 0.01, `${what}: it is not as close`)
      if (then === was.page && from[0] !== to[0]) assert.ok(from[0] < to[0] ? s.x > was.x : s.x < was.x, `${what}: it did not move with the finger`)
    }
    await touch.tap(385, 400)
    await wait(350)
    assert.equal((await t.rest()).page, page, 'a tap on the side turned it')
    await touch.twice([200, 300], [200, 300])
    await wait(80)
    assert.equal((await t.rest()).size, 1)
    // Two fingers.
    await touch.down([150, 400], [250, 400])
    for (let i = 1; i <= 10; i++) {
      await touch.move([150 - i * 9, 400], [250 + i * 9, 400])
      await wait(12)
    }
    await touch.up()
    s = await t.rest()
    assert.ok(Math.abs(s.size - 2.8) < 0.15, `twice and a bit farther apart, and ${s.size} times as large`)
    assert.equal(s.page, page)
    await t.page.keyboard.press('0')
    await wait(60)
    await t.rest()
  })
  await check(`${said}: a tap in the middle brings the bar, and it goes by itself`, async () => {
    for (let i = 0; i < 40 && (await t.state()).bar; i++) await wait(100)
    await touch.tap(196, 400)
    await wait(400)
    assert.ok((await t.state()).bar)
    for (let i = 0; i < 40 && (await t.state()).bar; i++) await wait(100)
    assert.ok(!(await t.state()).bar)
  })
  s = await t.rest()
  assert.equal(s.blank, 0, 'a page had nothing to show')
  await shut()
}

/** @type {Record<string, () => Promise<void>>} */
const PARTS = {
  async phone() {
    const t = await openTrial(FOLDER)
    try {
      await gestures(t, 'comic', false)
      await gestures(t, 'manga', true)
      await check('the side is changed in the reading options, and all that has a side follows', async () => {
        await setLight(t, 0)
        await t.open('comic')
        await t.touch.tap(196, 400)
        await wait(400)
        const { page } = await t.state()
        const look = 'button[aria-expanded]' // it opens the options, and shuts them
        for (const what of [look, '.reader-rtl', look]) {
          const box = /** @type {import('puppeteer-core').BoundingBox} */ (await (await t.page.$(`.reader-bar ${what}`))?.boundingBox())
          await t.touch.tap(box.x + box.width / 2, box.y + box.height / 2)
        }
        let s = await t.rest()
        assert.ok(s.rtl && s.page === page)
        await t.touch.tap(20, 300)
        assert.equal((await t.rest()).page, page + 1, 'the left is not the next one')
        await t.touch.slide([15, 430], [250, 430], 200)
        assert.equal((await t.rest()).page, page + 2)
        await t.page.keyboard.press('ArrowRight')
        assert.equal((await t.rest()).page, page + 1)
        await t.page.evaluate(() => /** @type {any} */ (window).trial.reader().close())
        await wait(150)
        s = await t.open('comic')
        assert.ok(s.rtl, 'it was forgotten')
        await t.page.evaluate(() => /** @type {any} */ (window).trial.reader().readTo(false))
      })
      await check('closer, each edge of the page comes whole into what the telephone and the bar leave', async () => {
        const [top, right, bottom, left] = [30, 12, 48, 20]
        const { width, height } = PHONE
        await t.page.evaluate((safe) => { for (const [side, px] of Object.entries(safe)) document.documentElement.style.setProperty(`--safe-${side}`, `${px}px`) }, { top, right, bottom, left })
        await t.touch.twice([200, 380], [202, 384])
        await wait(80)
        await t.rest()
        const seen = async () => {
          const { size, x, y, bounds: b } = await t.rest()
          const at = (/** @type {number} */ v, /** @type {number} */ all, /** @type {number} */ aside) => (v - all / 2) * size + all / 2 + aside
          return { left: at(b.left, width, x), right: at(b.right, width, x), top: at(b.top, height, y), bottom: at(b.bottom, height, y) }
        }
        /** @param {[number, number]} from @param {[number, number]} to */
        const drag = async (from, to) => { for (let i = 0; i < 4; i++) await t.touch.slide(from, to, 60); return seen() }
        const near = (/** @type {number} */ is, /** @type {number} */ to, /** @type {string} */ what) => assert.ok(Math.abs(is - to) < 1.5, `${what} stops at ${is.toFixed(0)}, and not at ${to.toFixed(0)}`)
        const first = await drag([100, 200], [300, 600])
        near(first.top, top, 'the top')
        near(first.left, left, 'the left')
        const last = await drag([300, 600], [100, 200])
        near(last.bottom, height - bottom, 'the bottom')
        near(last.right, width - right, 'the right')
        await t.touch.tap(196, 400)
        await wait(400)
        const bar = await t.page.evaluate(() => /** @type {HTMLElement} */ (document.querySelector('.reader-bar')).getBoundingClientRect().top)
        near((await drag([200, 500], [200, 200])).bottom, bar, 'over the bar, the bottom')
        await t.page.evaluate(() => { /** @type {any} */ (window).trial.reader().back(); for (const side of ['top', 'bottom']) document.documentElement.style.removeProperty(`--safe-${side}`) })
        near((await seen()).bottom, height, 'with nothing over it, the bottom')
        await t.page.evaluate(() => document.documentElement.removeAttribute('style'))
        await t.page.keyboard.press('0')
        await t.rest()
      })
      await check('as it lies, the page is whole between what the telephone has over the screen, and no smaller where it already was', async () => {
        const { width, height } = PHONE
        const over = (/** @type {Record<string, number>} */ safe) => t.page.evaluate((safe) => { for (const [side, px] of Object.entries(safe)) document.documentElement.style.setProperty(`--safe-${side}`, `${px}px`) }, safe)
        const at = async (/** @type {number} */ page) => { await t.page.evaluate((page) => /** @type {any} */ (window).trial.reader().goTo(page), page); await wait(80); return (await t.rest()).bounds }
        const clear = { top: 30, right: 0, bottom: 48, left: 0 }
        const upright = await at(3)
        await over(clear)
        assert.deepEqual(await at(3), upright, 'upright it was whole already, and it changed')
        await over({ top: 0, right: 0, bottom: 0, left: 0 })
        await t.page.setViewport({ ...PHONE, width: height, height: width })
        await wait(400)
        const bare = await at(3)
        for (const [said, safe] of /** @type {[string, typeof clear][]} */ ([['the bars', clear], ['the camera', { top: 0, right: 0, bottom: 0, left: 40 }]])) {
          await over(safe)
          await wait(80)
          for (const page of [0, 3]) {
            const b = await at(page)
            assert.ok(b.top >= safe.top - 1 && b.bottom <= width - safe.bottom + 1 && b.left >= safe.left - 1 && b.right <= height - safe.right + 1, `on its side, under ${said}, page ${page} goes from ${b.left}, ${b.top} to ${b.right}, ${b.bottom}`)
            if (safe.top) assert.ok(b.bottom - b.top > width - safe.top - safe.bottom - 3, `on its side, page ${page} leaves room: ${b.bottom - b.top}`)
          }
        }
        assert.deepEqual(await at(3), bare, 'beside a camera that is over nothing of it, it changed')
        await t.page.evaluate(() => document.documentElement.removeAttribute('style'))
        await t.page.setViewport({ deviceScaleFactor: 1, ...PHONE })
        await wait(400)
        await at(3)
      })
      await check('with the light off the page has its own colours, and with it on it is warmer and dimmer', async () => {
        const middle = async () => {
          const s = await t.rest()
          const { data } = await sharp(await t.page.screenshot()).extract({ left: Math.round(s.bounds.left + (s.bounds.right - s.bounds.left) * 0.6), top: Math.round(s.bounds.top) + 8, width: 4, height: 4 }).removeAlpha().raw().toBuffer({ resolveWithObject: true })
          return [...data.subarray(0, 3)]
        }
        await t.page.evaluate(() => /** @type {any} */ (window).trial.reader().goTo(1))
        await wait(60)
        const paper = [0xfd, 0xf8, 0xea] // as draw.mjs has it
        const off = await middle()
        assert.ok(off.every((v, i) => v <= paper[i] + 1 && v > paper[i] * 0.97), `${off} and not ${paper}`)
        const slide = (/** @type {number} */ to) => t.page.evaluate((to) => {
          const slider = /** @type {HTMLInputElement} */ (document.querySelector('.reader-tastes input'))
          slider.value = String(to)
          slider.dispatchEvent(new Event('input', { bubbles: true }))
        }, to).then(() => wait(60))
        await slide(20)
        const on = await middle()
        assert.ok(on[0] < off[0] * 0.85 && on[2] / on[0] < off[2] / off[0] * 0.8, `${on}`)
        await slide(0)
      })
      await check('the graphics card forgets everything, and the page comes back', async () => {
        await t.page.evaluate(() => {
          const lose = document.querySelector('canvas')?.getContext('webgl2')?.getExtension('WEBGL_lose_context')
          lose?.loseContext()
          setTimeout(() => lose?.restoreContext(), 200)
        })
        await wait(600)
        const s = await t.rest()
        await has(t, whole(s), 'comic', s.page)
      })
      assert.deepEqual(t.wrong, [])
    } finally {
      await t.close()
    }
  },

  async desk() {
    const t = await openTrial(FOLDER, { screen: SMALL })
    try {
      const keys = (/** @type {import('puppeteer-core').KeyInput} */ key) => t.page.keyboard.press(key).then(() => wait(30)).then(() => t.rest())
      const go = (/** @type {number} */ page) => t.page.evaluate((page) => /** @type {any} */ (window).trial.reader().goTo(page), page).then(() => wait(30)).then(() => t.rest())
      await setLight(t, 0)
      for (const [id, rtl, double] of /** @type {[string, boolean, number][]} */ ([['comic', false, 13], ['manga', true, 4]])) {
        const said = rtl ? 'right to left' : 'left to right'
        const forward = rtl ? 'ArrowLeft' : 'ArrowRight'
        const back = rtl ? 'ArrowRight' : 'ArrowLeft'
        let s = await t.open(id)
        await check(`${said}, two pages: the cover alone and in the middle, then two in their order, and a drawing over both`, async () => {
          assert.deepEqual(s.seen, [0])
          assert.ok(Math.abs((s.bounds.left + s.bounds.right) / 2 - SMALL.width / 2) < 2, 'the cover is not in the middle')
          await has(t, whole(s), id, 0)
          s = await keys(forward)
          assert.deepEqual(s.seen, [1, 2])
          const [x, y, w, h] = whole(s)
          const [left, right] = rtl ? [2, 1] : [1, 2]
          await has(t, [x, y, w / 2, h], id, left)
          await has(t, [x + w / 2, y, w / 2, h], id, right)
          s = await go(double)
          assert.deepEqual(s.seen, [double, double])
          const all = whole(s)
          for (const half of [0, 1]) await has(t, [all[0] + half * all[2] / 2, all[1], all[2] / 2, all[3]], id, double, half)
        })
        // The other way only the arrows are others, and those are above.
        if (!rtl) await check(`${said}: arrows, space, Page Up and Down, Home and End, and the wheel`, async () => {
          s = await go(6)
          const first = s.page
          const next = (s = await keys(forward)).page
          assert.ok(next > first)
          assert.equal((await keys(back)).page, first)
          assert.equal((await keys(' ')).page, next)
          assert.equal((await keys('PageUp')).page, first)
          assert.equal((await keys('PageDown')).page, next)
          assert.equal((await keys('End')).last, s.openings > 50 ? 199 : 31)
          assert.equal((await keys('Home')).page, 0)
          await t.page.mouse.move(480, 270)
          await t.page.mouse.wheel({ deltaY: 100 })
          await wait(60)
          assert.equal((await t.rest()).page, 1)
          await wait(220)
          await t.page.mouse.wheel({ deltaY: -100 })
          await wait(60)
          assert.equal((await t.rest()).page, 0)
        })
        else await check(`${said}: the mouse takes a page across the two, and slides along the edge`, async () => {
          s = await go(6)
          const from = s.page
          const w = s.bounds.right - s.bounds.left
          const at = (/** @type {number} */ part) => (rtl ? s.bounds.right - part * w : s.bounds.left + part * w)
          await t.page.mouse.move(at(0.97), 330)
          await t.page.mouse.down()
          await t.page.mouse.move(at(0.3), 310, { steps: 12 })
          await wait(300)
          const { edge } = await t.state()
          assert.ok(Math.abs(edge - (0.3 - 0.5) * 2) < 0.02, `the mouse is at ${(0.3 - 0.5) * 2} and the edge at ${edge}`)
          await t.page.mouse.up()
          s = await t.rest()
          assert.ok(s.page > from)
          await t.page.mouse.move(at(0.99), 200)
          await t.page.mouse.down()
          await t.page.mouse.move(at(0.99), 420, { steps: 30 })
          await wait(350)
          await t.page.mouse.up()
          assert.ok((await t.rest()).page > s.page + 5)
        })
        await t.page.evaluate(() => /** @type {any} */ (window).trial.reader().close())
        await wait(150)
      }
      await check('a controller turns, fans with its triggers, goes closer from the bar, opens the bar and closes', async () => {
        await t.page.evaluate(() => {
          const pad = { connected: true, id: 'made up', index: 0, axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })) }
          // A button is let go of here, once the page has seen it down for `holds` milliseconds: from outside a busy machine did it
          // up to seconds late, and the page, which is right to, took it for one that is held. `seen`: when the page saw it down.
          const w = /** @type {any} */ (Object.assign(window, { pad, down: -1, seen: [], holds: 0 }))
          navigator.getGamepads = () => {
            if (w.down >= 0 && w.seen.at(-1) - w.seen[0] >= w.holds) {
              pad.buttons[w.down] = { pressed: false, value: 0 }
              w.down = -1
            }
            if (w.down >= 0) w.seen.push(performance.now())
            return /** @type {any} */ ([pad])
          }
        })
        await t.open('comic')
        await t.page.evaluate(() => dispatchEvent(new Event('gamepadconnected')))
        /** One button, until the page has seen it down for so long: once, or `ms`. Gives how long it was. @param {number} i @param {number} value @param {number} ms */
        const hold = async (i, value, ms) => {
          await t.page.evaluate((i, value, holds) => {
            const w = /** @type {any} */ (Object.assign(window, { seen: [], holds, down: i }))
            w.pad.buttons[i] = { pressed: true, value }
          }, i, value, ms)
          for (let n = 0; n < 400 && await t.page.evaluate(() => /** @type {any} */ (window).down >= 0); n++) await wait(20)
          const took = await t.page.evaluate(() => /** @type {any} */ (window).seen.at(-1) - /** @type {any} */ (window).seen[0])
          await wait(60)
          return took
        }
        const press = async (/** @type {number} */ i) => {
          await hold(i, 1, 0)
          return t.rest()
        }
        let s = await t.page.evaluate(() => /** @type {any} */ (window).trial.reader().goTo(0)).then(() => wait(50)).then(() => t.rest())
        assert.equal(s.page, 0)
        assert.equal((await press(15)).page, 1)
        assert.equal((await press(5)).page, 3)
        assert.equal((await press(4)).page, 1)
        /** A trigger, the right one if not said, for so long: how many openings a second. @param {number} value @param {number} ms */
        const trigger = async (value, ms, button = 7) => {
          const from = (await t.rest()).place
          const took = await hold(button, value, ms)
          s = await t.rest()
          return (s.place - from) / took * 1000
        }
        await trigger(0.7, 400)
        assert.ok(s.page > 5, `the trigger went to ${s.page}`)
        assert.equal((await press(2)).size, 1, 'Square is the music, and goes no closer')
        assert.ok(!(await press(0)).bar, 'Cross does not open the bar')
        // With a controller, a button of the bar goes closer: the one before the music, where the focus is.
        await t.page.evaluate(() => document.body.classList.add('controller-connected'))
        assert.ok((await press(9)).bar)
        for (let n = 0; n < 6 && !await t.page.evaluate(() => document.activeElement?.matches('.reader-line > button') && document.activeElement.textContent === 'Zoom'); n++) await press(14)
        assert.ok((await press(0)).size > 2)
        assert.equal((await press(1)).size, 1)
        assert.ok((await press(9)).bar)
        assert.ok(!(await press(1)).bar)
        await t.page.evaluate(() => { /** @type {any} */ (window).pad.buttons[1] = { pressed: true, value: 1 } })
        await wait(200)
        assert.equal(await t.state(), undefined)
        await t.page.evaluate(() => { /** @type {any} */ (window).pad.buttons[1] = { pressed: false, value: 0 } })
        // As hard and for as long, it goes as far on a machine that draws five pictures a second.
        const goes = async (/** @type {number} */ ms) => {
          await t.open('manga')
          await t.page.evaluate(() => /** @type {any} */ (window).trial.reader().goTo(1))
          // Read from right to left, what goes on is on the left.
          const speed = await trigger(0.35, ms, 6)
          assert.ok(speed > 5 && s.place < s.openings - 1, `it went by ${speed} a second, to ${s.place} of ${s.openings}`)
          await t.page.evaluate(() => /** @type {any} */ (window).trial.reader().close())
          await wait(150)
          return speed
        }
        const quick = await goes(700)
        // The reader takes it when it opens.
        await t.page.evaluate(() => {
          const soon = window.requestAnimationFrame.bind(window)
          window.requestAnimationFrame = (act) => window.setTimeout(() => soon(act), 200)
        })
        const slow = await goes(1400)
        assert.ok(slow > quick * 0.7, `the trigger takes ${quick.toFixed(1)} openings a second, and with late pictures ${slow.toFixed(1)}`)
      })
      assert.deepEqual(t.wrong, [])
    } finally {
      await t.close()
    }
  },

  /** By the end of the gestures all the small pages are there. Of a volume nobody opened before only the first ones are. */
  async fresh() {
    const t = await openTrial(FOLDER)
    try {
      // The rest do not come until they are let: how fast the machine is has no part in it.
      await t.page.evaluate(() => {
        const soon = window.fetch
        /** @type {Promise<void>} */
        const come = new Promise((done) => Object.assign(window, { letPages: done }))
        window.fetch = async (what, how) => {
          if (Number(/(\d+)\.webp/.exec(String(what))?.[1] ?? 0) > 3) await come
          return soon(what, how)
        }
      })
      await setLight(t, 0)
      await t.open('manga')
      const x = PHONE.width - 382
      await check('along the fore-edge of a volume just opened, no page goes by with nothing on it', async () => {
        let s = await t.state()
        // As many strokes as it takes: how far one goes depends on how many of its touches come in time.
        for (let i = 0; i < 20 && s.page <= 60; i++) {
          await t.touch.slide([x, 200], [x, 800], 260)
          for (let i = 0; i < 400 && (s = await t.state()).moves; i++) await wait(25)
        }
        assert.ok(s.page > 60, `it went to ${s.page}`)
        assert.ok(s.memory.small <= 4 && !s.sharp, 'its pages were there already, and this proves nothing')
        assert.equal(s.blank, 0, 'a page went by with nothing on it')
        await t.page.evaluate(() => /** @type {any} */ (window).letPages())
        s = await t.rest()
        assert.equal(s.blank, 0, 'a page had nothing to show')
        await has(t, whole(s), 'manga', s.page)
        await t.page.evaluate(() => /** @type {any} */ (window).trial.reader().close())
        await t.page.waitForSelector('.reader', { hidden: true })
      })
      /** A finger is down before there is any page, and then they come. @param {[number, number]} at */
      const comesUnder = async (at) => {
        await t.page.evaluate(() => {
          const w = /** @type {any} */ (window)
          const soon = (w.soon ??= window.fetch)
          const come = new Promise((done) => { w.letPages = done })
          window.fetch = async (what, how) => {
            if (/\d+\.webp/.test(String(what))) await come
            return soon(what, how)
          }
          w.trial.read('comic')
        })
        await t.page.waitForSelector('.reader:not(.open)')
        await t.touch.down([at[0] + 6, at[1]])
        await t.touch.move(at)
        assert.equal(await t.page.evaluate(() => Boolean(document.querySelector('.reader.open'))), false, 'it was seen already, and this proves nothing')
        await t.page.evaluate(() => /** @type {any} */ (window).letPages())
        await t.page.waitForSelector('.reader.open')
      }
      await check('a finger that was down as the volume came, and goes on, turns the page', async () => {
        await comesUnder([340, 430])
        for (const x of [320, 240, 150, 60]) await t.touch.move([x, 430])
        await t.touch.up()
        assert.equal((await t.rest()).page, 1)
        await t.touch.flick([60, 430], [135, 430])
        assert.equal((await t.rest()).page, 0, 'and the next one is as any other')
        await t.page.evaluate(() => /** @type {any} */ (window).trial.reader().close())
        await t.page.waitForSelector('.reader', { hidden: true })
      })
      await check('and one that only lets go does not: it was for what was there before', async () => {
        await comesUnder([382, 430])
        await t.touch.up()
        assert.equal((await t.rest()).page, 0)
        await t.touch.tap(382, 430)
        assert.equal((await t.rest()).page, 1)
      })
    } finally {
      await t.close()
    }
  },

  async kept() {
    const profile = await mkdtemp(join(tmpdir(), 'shelfworn-reader-kept-'))
    try {
      let t = await openTrial(FOLDER, { profile })
      try {
        await t.open('manga')
        await t.page.evaluate(() => /** @type {any} */ (window).trial.reader().goTo(86))
        await t.rest()
        await t.touch.tap(20, 400)
        assert.equal((await t.state()).page, 87)
        await wait(60) // the page is still in the air
        await t.close(true)
        await check('the app is killed just after a page is turned, and it opens at that page', async () => {
          t = await openTrial(FOLDER, { profile })
          const s = await t.open('manga')
          assert.equal(s.page, 87)
          assert.ok(s.blank === 0)
        })
        await check('nothing is drawn while nothing moves', async () => {
          await wait(2500) // the small pages of the whole book, meanwhile
          const { drawn } = await t.rest()
          await wait(1500)
          const s = await t.state()
          assert.equal(s.drawn, drawn)
          assert.equal(s.sound, 'suspended', 'the sound is awake with nothing to say')
        })
        await check('few pages are in memory, and the next ones are ready', async () => {
          const { memory } = await t.rest()
          assert.ok(memory.sharp >= 3 && memory.sharp <= 5, `${memory.sharp} as large as the screen`)
        })
        await check('one that was finished begins again', async () => {
          await t.page.keyboard.press('End')
          await wait(60)
          assert.equal((await t.rest()).page, 199)
          await t.page.keyboard.press('Escape')
          await wait(200)
          assert.equal((await t.open('manga')).page, 0)
          await t.page.evaluate(() => /** @type {any} */ (window).trial.reader().close())
        })
        await check('the way back of the phone closes the book', async () => {
          await t.open('comic')
          await t.page.evaluate(() => history.back())
          await wait(300)
          assert.equal(await t.state(), undefined)
        })
        assert.deepEqual(t.wrong, [])
      } finally {
        await t.close()
      }
      t = await openTrial(FOLDER, { still: true, profile })
      try {
        await check('with less movement asked for, a page changes and never bends', async () => {
          await t.open('comic')
          await t.touch.tap(370, 400)
          let s = await t.state()
          assert.ok(s.page === 1 && s.edge === null)
          await t.touch.slide([380, 430], [120, 430], 200, { lift: false })
          assert.equal((await t.state()).edge, null)
          await t.touch.up()
          assert.equal((await t.rest()).page, 2)
          await t.touch.slide([385, 300], [385, 420], 500, { lift: false })
          s = await t.state()
          assert.ok(s.page > 3 && s.edge === null)
          await t.touch.up()
        })
        assert.deepEqual(t.wrong, [])
      } finally {
        await t.close()
      }
    } finally {
      await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(() => {})
    }
  },

  async own() {
    const folder = await mkdtemp(join(tmpdir(), 'shelfworn-reader-own-'))
    const t = await openTrial(FOLDER)
    try {
      const some = await Promise.all([1, 2, 3, 5, 6, 7].map((n) => readFile(pageFile('manga', n))))
      const pages = some.map((body, i) => /** @type {[string, Buffer]} */ ([`page ${i + 1}.webp`, body]))
      const info = Buffer.from('<?xml version="1.0"?><ComicInfo><Series>Other</Series><Number>3</Number><Manga>YesAndRightToLeft</Manga></ComicInfo>')
      const files = { first: 'Tin Moon v01.cbz', second: 'Tin Moon v02.cbz', told: 'told.cbz', broken: 'broken.cbz' }
      await Promise.all([
        writeFile(join(folder, files.first), zipOf(pages)), writeFile(join(folder, files.second), zipOf(pages.slice(1))),
        writeFile(join(folder, files.told), zipOf([...pages, ['ComicInfo.xml', info]])), writeFile(join(folder, files.broken), 'this is no comic')
      ])
      const input = /** @type {import('puppeteer-core').ElementHandle<HTMLInputElement>} */ (await t.page.$('#own input'))
      const pick = async (/** @type {string} */ name) => {
        await input.uploadFile(join(folder, name))
        for (let i = 0; i < 100 && !(await t.state()); i++) await wait(30)
        await wait(250)
        return t.rest()
      }
      const close = () => t.page.evaluate(() => /** @type {any} */ (window).trial.reader().close()).then(() => wait(200))
      await setLight(t, 0)
      await check('a CBZ of the person opens; one that does not say which way it is read, asks', async () => {
        let s = await pick(files.first)
        assert.ok(s.asks && s.openings === 6)
        await wait(400) // it comes in over the shelf
        await has(t, whole(s), 'manga', 1)
        const [left] = await t.page.$$('.reader-ask button')
        const box = /** @type {import('puppeteer-core').BoundingBox} */ (await left.boundingBox())
        await t.touch.tap(box.x + 20, box.y + 20)
        await wait(60)
        s = await t.rest()
        assert.ok(s.rtl && !s.asks)
        await t.touch.tap(15, 300)
        assert.equal((await t.rest()).page, 1)
        await close()
      })
      await check('the answer is for the whole series', async () => {
        const s = await pick(files.second)
        assert.ok(s.rtl && !s.asks)
        await close()
      })
      await check('one that says it is manga is not asked about', async () => {
        const s = await pick(files.told)
        assert.ok(s.rtl && !s.asks)
        await close()
      })
      await check('a file that is no comic is said, and nothing breaks', async () => {
        await input.uploadFile(join(folder, files.broken))
        await wait(300)
        assert.match(await t.page.$eval('#said', (e) => String(e.textContent)), /broken\.cbz/)
      })
      assert.deepEqual(t.wrong, [])
    } finally {
      await t.close()
      await rm(folder, { recursive: true, force: true })
    }
  }
}

const asked = process.argv.slice(2)
for (const [name, part] of Object.entries(PARTS)) {
  if (asked.length && !asked.includes(name)) continue
  console.log(name)
  await part()
}
console.log(`${done} checks, all well`)
process.exit()
