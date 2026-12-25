// node tools/comics/walk.mjs [phone|pc] [manga|comic|ask|rest ...]: goes the whole way as a person does, with real touches, mouse
// and keys: a volume is taken out of the shelf, its pages are turned, it is closed, and it opens again where it was left,
// while a disc goes on sounding. One hidden Chrome at a time, without the graphics card.
import assert from 'node:assert/strict'
import process from 'node:process'
import { openApp, settled, wait } from './app.mjs'

const asked = process.argv.slice(2)
const on = (/** @type {string} */ what, /** @type {string[]} */ of) => !asked.some((a) => of.includes(a)) || asked.includes(what)
let done = 0
/** @param {string} what @param {() => Promise<unknown>} act */
async function check(what, act) {
  const began = performance.now()
  await act()
  done++
  console.log(`  ok  ${what} (${Math.round(performance.now() - began)} ms)`)
}

for (const where of ['phone', 'pc'].filter((w) => on(w, ['phone', 'pc']))) {
  const phone = where === 'phone'
  const app = await openApp({ phone, discs: 12 })
  const { page, wrong } = app
  const cdp = await page.createCDPSession()
  const ev = /** @type {typeof page.evaluate} */ (page.evaluate.bind(page))
  const comics = () => ev(() => /** @type {any} */ (window).cds.comics?.state() ?? null)
  const now = () => ev(() => ({ ...(/** @type {any} */ (window).cds.now), at: /** @type {any} */ (window).cds.player.position()?.at ?? null }))
  /** @param {(s: any) => unknown} is @param {string} what @param {number} [most] */
  async function until(is, what, most = 15000) {
    const end = performance.now() + most
    for (;;) {
      const s = await comics()
      if (is(s)) return s
      if (performance.now() > end) throw new Error(`${what}: ${JSON.stringify(s)}`)
      await wait(40)
    }
  }
  const send = (/** @type {'touchStart' | 'touchMove' | 'touchEnd'} */ type, /** @type {number[][]} */ points) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map(([x, y], id) => ({ x, y, id })) })
  async function tap(/** @type {number} */ x, /** @type {number} */ y) {
    if (!phone) return page.mouse.click(x, y)
    await send('touchStart', [[x, y]])
    await wait(40)
    await send('touchEnd', [])
  }
  /** A slide of the finger, or what the mouse and the keys do for the same: the next page or the one before. @param {boolean} next @param {boolean} rtl */
  async function turn(next, rtl) {
    const { width, height } = /** @type {{ width: number, height: number }} */ (page.viewport())
    const [from, to] = next !== rtl ? [0.8, 0.15] : [0.2, 0.85] // a page read to the right goes away to the left
    if (!phone) return page.keyboard.press(next !== rtl ? 'ArrowRight' : 'ArrowLeft')
    await send('touchStart', [[width * from, height * 0.6]])
    for (let i = 1; i <= 8; i++) {
      await wait(14)
      void send('touchMove', [[width * (from + (to - from) * (i / 8)), height * 0.6]])
    }
    await send('touchEnd', [])
  }
  const still = (/** @type {any} */ s) => s?.reader?.ready && s.reader.sharp && !s.reader.moves
  /** Brings a volume to the front, and a hand touches it where it is. @param {string} title */
  async function takeOut(title) {
    await ev((title) => {
      const { cds } = /** @type {any} */ (window)
      cds.state.goal = cds.rows.row().findIndex((/** @type {any} */ a) => a.title === title)
      cds.wake()
    }, title)
    await wait(300)
    await page.waitForFunction(() => /** @type {any} */ (window).cds.state.scroll === /** @type {any} */ (window).cds.state.goal && /** @type {any} */ (window).cds.shown(), { timeout: 20000 })
    const at = await ev(() => {
      const { cds } = /** @type {any} */ (window)
      const p = cds.placed()[cds.slots().indexOf(Math.round(cds.state.goal))]
      const c = cds.stage.discAt(p)
      return { x: (c.x / 2 + 0.5) * innerWidth, y: (0.5 - c.y / 2) * innerHeight }
    })
    await tap(at.x, at.y)
  }
  const open = async (/** @type {string} */ title) => {
    await takeOut(title)
    const s = await until((s) => s?.holds === 'reading' && still(s), `${title} does not open`)
    await wait(300)
    return s.reader
  }
  /** Closes it as each does: the Back of Android, or Escape. */
  async function close() {
    if (phone) await /** @type {any} */ (app).tellPage({ event: 'back' })
    else await page.keyboard.press('Escape')
    await until((s) => !s.holds && !s.going, 'it does not go back')
  }

  try {
    if (phone) {
      await check(`${where}: the folder of the comics is chosen from the menu, and what is not opened yet is said`, async () => {
        await ev(() => document.getElementById('more')?.click()) // on a phone it is out of sight until it is asked for
        await wait(250)
        await page.click('[data-act=comicFolders]')
        await wait(300)
        await page.click('#comics .choose')
        await wait(200)
        await page.click('#comics > .row .main')
        await page.waitForFunction(() => document.querySelector('#comics .says')?.textContent === '23 volumes', { timeout: 15000 })
        assert.match(await ev(() => document.querySelector('#comics .folders small')?.textContent ?? ''), /One file was skipped: this version only opens CBZ/)
        await page.click('#comics > .row .main')
      })
      await page.waitForFunction(() => /** @type {any} */ (window).cds.collection === 'comics', { timeout: 15000 })
    } else {
      await page.waitForFunction(() => /** @type {any} */ (window).cds?.begun && /** @type {any} */ (window).cds.comics?.items.length, { timeout: 30000 })
      assert.equal(await ev(() => /** @type {any} */ (window).cds.collection), 'music')
    }
    await ev(() => /** @type {any} */ (window).cds.tutorial.skip())

    await check(`${where}: a disc is put on, and the shelf changes to the comics from the menu`, async () => {
      if (phone) {
        await ev(() => /** @type {any} */ (window).cds.showCollection('music'))
        await wait(900)
      }
      await settled(app)
      await ev(() => /** @type {any} */ (window).cds.player.play(/** @type {any} */ (window).cds.albums[0].id))
      if (phone) await page.waitForFunction(() => /** @type {any} */ (window).cds.now.playing, { timeout: 8000 })
      await ev(() => document.getElementById('more')?.click()) // on a phone it is out of sight until it is asked for
      await wait(300)
      await page.click('#menu .shows [data-key=comics]')
      await page.keyboard.press('Escape')
      if (phone) await ev(() => /** @type {HTMLDialogElement} */ (document.getElementById('menu')).close())
      await page.waitForFunction(() => /** @type {any} */ (window).cds.collection === 'comics', { timeout: 8000 })
      await wait(500)
      await settled(app)
    })
    const sounding = await now()
    if (phone) assert.equal(sounding.playing, true)

    for (const [kind, title, rtl] of /** @type {const} */ ([['manga', 'The Lamp at Kilometre Nine 2', true], ['comic', 'Bolt and Biscuit 3', false]])) {
      if (!on(kind, ['manga', 'comic', 'ask', 'rest'])) continue
      await check(`${where}: ${kind}, read ${rtl ? 'right to left' : 'left to right'}: out of the shelf, four pages on, one back, closed, and again at the same page`, async () => {
        const first = await open(title)
        assert.equal(first.rtl, rtl, 'the way it is read')
        assert.equal(first.page, 0)
        for (let i = 0; i < 4; i++) {
          await turn(true, rtl)
          await until(still, 'the page does not come to rest')
        }
        await turn(false, rtl)
        const left = (await until(still, 'the page does not come to rest')).reader
        assert.equal(left.place, 3, `the hand turned the other way: ${JSON.stringify(left)}`)
        await close()
        assert.equal(await ev(() => document.querySelectorAll('.reader').length), 0)
        const again = await open(title)
        assert.equal(again.page, left.page, 'it opens where it was left')
        assert.equal(again.rtl, rtl)
        await close()
      })
    }
    if (phone) {
      await check(`${where}: the disc went on sounding all that time`, async () => {
        const after = await now()
        assert.equal(after.playing, true)
        assert.equal(after.albumId, sounding.albumId)
        assert.ok(app.phone && !app.phone.heard.includes('pause'), 'nobody paused it')
      })
    }

    if (on('ask', ['manga', 'comic', 'ask', 'rest'])) {
      await check(`${where}: a series that nothing says how to read is asked about once, and the others of it follow`, async () => {
        await takeOut('Paper Boats 1')
        await page.waitForFunction(() => document.querySelector('.comic-ask[open]'), { timeout: 8000 })
        assert.match(await ev(() => document.querySelector('.comic-ask')?.textContent ?? ''), /Paper Boats/)
        // Not said: it goes back, and nothing is decided.
        if (phone) await /** @type {any} */ (app).tellPage({ event: 'back' })
        else await page.keyboard.press('Escape')
        await until((s) => !s.holds && !s.going, 'it does not go back')
        await takeOut('Paper Boats 1')
        await page.waitForFunction(() => document.querySelector('.comic-ask[open]'), { timeout: 8000 })
        await page.click('.comic-ask button:first-of-type')
        const s = await until((s) => s.holds === 'reading' && still(s), 'it does not open')
        assert.equal(s.reader.rtl, true)
        assert.equal(s.reader.asks, false, 'not twice')
        await wait(300)
        await close()
        assert.equal((await open('Paper Boats 2')).rtl, true, 'the next one is not asked')
        await close()
      })
    }

    if (on('rest', ['manga', 'comic', 'ask', 'rest'])) {
      await check(`${where}: all together, each opens as it is, and after starting again the shelf and the place are the same`, async () => {
        await ev(() => /** @type {any} */ (window).cds.showCollection('all'))
        await page.waitForFunction(() => /** @type {any} */ (window).cds.collection === 'all', { timeout: 8000 })
        await wait(400)
        const both = await ev(() => /** @type {any} */ (window).cds.rows.row().filter((/** @type {any} */ a) => a.volume).length)
        assert.equal(both, 23)
        const before = await open('Bolt and Biscuit 4')
        await turn(true, false)
        const { reader } = await until((s) => still(s) && s.reader.page !== before.page, 'the page does not turn')
        // Without closing it: as when Android takes the app away.
        await page.reload()
        await page.waitForFunction(() => /** @type {any} */ (window).cds?.begun && /** @type {any} */ (window).cds.collection === 'all', { timeout: 30000 })
        await wait(300)
        await settled(app)
        const covers = await comics()
        assert.equal(covers.made, 0, 'the covers are those of before')
        assert.equal((await open('Bolt and Biscuit 4')).page, reader.page)
        await close()
      })
    }
    assert.deepEqual(wrong, [])
  } catch (error) {
    console.error(where, wrong, await comics().catch(String))
    await page.screenshot({ path: 'shots/walk-wrong.png' }).catch(() => {})
    throw error
  } finally {
    await app.close()
  }
}
console.log(`${done} checks`)
process.exit(0)
