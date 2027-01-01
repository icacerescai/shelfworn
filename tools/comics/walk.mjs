// node tools/comics/walk.mjs [phone|pc] [hand|sound|manga|comic|ask|rest ...]: goes the whole way as a person does, with real touches, mouse
// and keys: a volume is taken out of the shelf to the hand, turned and looked at, opened, its pages are turned, it is closed, and
// it opens again where it was left, while a disc goes on sounding. One hidden Chrome at a time, without the graphics card.
import assert from 'node:assert/strict'
import process from 'node:process'
import { TAKES } from '../../src/reader/takes.js'
import { openApp, settled, wait } from './app.mjs'
import { addFolder, SEE } from '../folders.mjs'
import { plugPad, readPad, unplugPad } from '../pad.mjs'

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
  /** Brings a volume to the front, and a hand touches it where it is. @param {string} title @param {() => Promise<void>} [beforeTap] */
  async function takeOut(title, beforeTap) {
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
    await beforeTap?.()
    await tap(at.x, at.y)
  }
  /** To the hand, and no further: there it stays, shut. @param {string} title */
  async function toHand(title, /** @type {() => Promise<void>} */ beforeTap = async () => {}) {
    await takeOut(title, beforeTap)
    return until((s) => s?.holds === 'hand' && s.out.phase === 'held', `${title} does not come to the hand`)
  }
  const open = async (/** @type {string} */ title) => {
    await toHand(title)
    await tap(.../** @type {[number, number]} */ (await ev(() => [innerWidth / 2, innerHeight / 2])))
    const s = await until((s) => s?.holds === 'reading' && still(s), `${title} does not open`)
    await wait(300)
    return s.reader
  }
  /** One step back, as each does it: the Back of Android, or Escape. */
  const stepBack = () => (phone ? /** @type {any} */ (app).tellPage({ event: 'back' }) : page.keyboard.press('Escape'))
  /** From its pages to the hand, and from there to the shelf. */
  async function close() {
    if ((await comics()).holds === 'reading') {
      await stepBack()
      await until((s) => s.holds === 'hand' && s.out.phase === 'held' && s.out.cover === 0, 'it does not come back to the hand')
    }
    await stepBack()
    await until((s) => !s.holds && !s.going, 'it does not go back')
  }

  try {
    if (phone) {
      await check(`${where}: the folder of the comics is chosen from the menu, and what is not opened yet is said`, async () => {
        await ev(() => /** @type {any} */ (window).cds.settings.open('general')) // on a phone it is out of sight until it is asked for
        await wait(250)
        await addFolder(page, { go: false })
        // The made-up .cbr has no archive bytes: the format is supported, but this file is broken.
        assert.deepEqual(await ev(() => [...document.querySelectorAll('#folders small')].map((e) => e.textContent)), ['12 discs', '23 comics. Could not be read: 1 (Comic Manga/Paper Boats/Paper Boats 04.cbr).'])
        const squeezed = await ev(() => [...document.querySelectorAll('#folders label')].filter((label) => Number(label.querySelector('span')?.getBoundingClientRect().width) < label.getBoundingClientRect().width * 0.3).map((label) => label.textContent))
        assert.deepEqual(squeezed, [], 'what is said of a folder leaves no room for its name')
        await page.click(SEE)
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

    if (on('sound', ['hand', 'sound', 'manga', 'comic', 'ask', 'rest'])) {
      await check(`${where}: what is done with a volume is heard as that, and once: out, open, a page, shut, back`, async () => {
        await page.evaluate(async (/** @type {Record<string, Record<string, number[][]>>} */ TAKES) => {
          const names = Object.values(TAKES).flatMap((set) => Object.entries(set).flatMap(([name, marks]) => marks.map(([, long]) => ({ name, long }))))
          const start = AudioBufferSourceNode.prototype.start
          const all = /** @type {any} */ (window).heard = /** @type {string[]} */ ([])
          AudioBufferSourceNode.prototype.start = function (/** @type {number[]} */ ...how) {
            const name = this.buffer?.sampleRate === 44100 && names.find(({ long }) => Math.abs(long * 44100 - (this.buffer?.length ?? 0)) < 2)?.name // the app's other sounds have the rate of what they are heard through
            if (name && !this.loop) all.push(name)
            return start.apply(this, /** @type {[]} */ (how))
          }
          // Where the first page of all is loudest, in the file as this browser opens it: no more than a moment from its mark.
          const file = await new OfflineAudioContext(1, 1, 44100).decodeAudioData(await (await fetch('/paper/crisp.mp3')).arrayBuffer())
          const [from, long] = TAKES.crisp.turns[0]
          const first = file.getChannelData(0).findIndex((v) => Math.abs(v) > 0.004) / file.sampleRate
          if (first < from - 0.01 || first > from + long / 2) throw new Error(`the takes are not where they should be: ${first} and not ${from}`)
        }, TAKES)
        const heard = async () => (await ev(() => /** @type {any} */ (window).heard.splice(0))).filter((/** @type {string} */ name) => name !== 'flicks')
        await toHand('The Lamp at Kilometre Nine 3', async () => {
          // The shelf has reached the book. Let its browse sound finish starting
          // before measuring the tap: a 400 ms shelf clip has the same length as
          // a quick page take when the audio device runs at 44.1 kHz.
          await wait(200)
          await heard()
        })
        assert.deepEqual(await heard(), ['out'])
        await stepBack()
        await until((s) => !s.holds && !s.going, 'it does not go back')
        assert.deepEqual(await heard(), ['back'], 'one that was not opened is heard to shut')
        let { rtl } = await open('The Lamp at Kilometre Nine 3')
        await heard()
        for (let i = 0; i < 2; i++) {
          // A tap asks for a whole turn. A drag can already be almost finished
          // when released on a slow runner, where it rightly makes a landing sound.
          if (phone) {
            const { width, height } = /** @type {{ width: number, height: number }} */ (page.viewport())
            await tap(width * (rtl ? 0.06 : 0.94), height * 0.5)
          } else await turn(true, rtl)
          await until((s) => still(s) && s.reader.place === i + 1, 'it does not turn')
        }
        const pages = await heard()
        assert.ok(pages.length === 2 && pages.every((/** @type {string} */ name) => ['quick', 'turns'].includes(name)), `${pages}`)
        await close()
        assert.deepEqual(await heard(), ['close', 'back'])
        await open('The Lamp at Kilometre Nine 3')
        assert.deepEqual(await heard(), ['out', 'open'])
        await close()
      })
    }

    if (on('hand', ['hand', 'sound', 'manga', 'comic', 'ask', 'rest'])) {
      await check(`${where}: in the hand it stays shut, is turned to its back and held closer, and goes back unread; Read opens it`, async () => {
        await toHand('The Lamp at Kilometre Nine 2')
        const { width, height } = /** @type {{ width: number, height: number }} */ (page.viewport())
        const facing = () => ev(() => /** @type {any} */ (window).cds.comics.facing())
        const shown = () => ev(() => ['views', 'close-up', 'read', 'play'].filter((id) => (/** @type {HTMLElement} */ (document.getElementById(id)).getClientRects().length > 0)))
        assert.deepEqual(await shown(), ['close-up', 'read'])
        const from = await facing()
        const [x, y] = [width * 0.3, height * 0.5]
        if (phone) {
          await send('touchStart', [[x, y]])
          for (let i = 1; i <= 10; i++) {
            await wait(16)
            await send('touchMove', [[x + i * width * 0.05, y]])
          }
          await wait(120)
          await send('touchEnd', [])
        } else {
          await page.mouse.move(x, y)
          await page.mouse.down()
          for (let i = 1; i <= 10; i++) await page.mouse.move(x + i * width * 0.05, y)
          await wait(120)
          await page.mouse.up()
        }
        const turned = (await facing()).yaw - from.yaw
        assert.ok(turned > 1, `it turns with the hand: ${turned}`)
        assert.equal((await comics()).holds, 'hand', 'a drag does not open it')
        if (!phone) {
          // A pad's right stick looks around it too, up as much as sideways, and the volume stays.
          await plugPad(page, 'Vendor: 054c')
          await readPad(page)
          const loud = () => ev(() => /** @type {any} */ (window).cds.sound.level)
          const push = async (/** @type {number} */ across, /** @type {number} */ down) => {
            await ev((across, down) => { /** @type {any} */ (window).fakePad.axes.splice(2, 2, across, down) }, across, down)
            await readPad(page)
            await ev(() => { /** @type {any} */ (window).fakePad.axes.fill(0) })
            await readPad(page)
            return facing()
          }
          const [was, level] = [await facing(), await loud()]
          const above = await push(0, -0.9)
          assert.ok(above.pitch > was.pitch && above.yaw === was.yaw, `up looks from above: ${JSON.stringify([was, above])}`)
          const aside = await push(-0.9, 0)
          assert.ok(aside.yaw < above.yaw && aside.pitch === above.pitch, `sideways: ${JSON.stringify([above, aside])}`)
          assert.equal(await loud(), level, 'and the volume was never touched')
          await unplugPad(page)
        }
        if (phone) {
          await send('touchStart', [[width * 0.4, y], [width * 0.6, y]])
          for (let i = 1; i <= 6; i++) await send('touchMove', [[width * (0.4 - i * 0.04), y], [width * (0.6 + i * 0.04), y]])
          await send('touchEnd', [])
        } else {
          await page.keyboard.press('+')
          await page.keyboard.press('+')
          await page.keyboard.press('ArrowLeft')
        }
        assert.ok((await comics()).out.closer > 1.3, 'it comes closer')
        await tap(width * 0.04, height * 0.5) // beside it there is nothing, though the shelf is behind
        await wait(150)
        assert.equal((await comics()).holds, 'hand')
        await close()
        assert.equal(await ev(() => document.querySelectorAll('.reader').length), 0)
        await toHand('The Lamp at Kilometre Nine 2')
        // Opened as a hand left it turned, it comes to its front; and a hand that is on it as it shuts turns nothing.
        await ev(() => /** @type {any} */ (window).cds.comics.nudge(2, 0.4))
        await ev(() => /** @type {HTMLElement} */ (document.getElementById('read')).click())
        await until((s) => s.holds === 'reading' && still(s), 'Read does not open it')
        assert.deepEqual(await facing(), { yaw: 0, pitch: 0 }, 'opened, it is still turned')
        await ev(() => { const { comics } = /** @type {any} */ (window).cds; comics.shutPages(); comics.turnBy(0.4, 0.1, 0.016); comics.push(2, 0); comics.nudge(1, 0) })
        await until((s) => s.holds === 'hand' && s.out.phase === 'held' && s.out.cover === 0, 'it does not come back to the hand')
        assert.deepEqual(await facing(), { yaw: 0, pitch: 0 }, 'a hand turned it as it shut')
        await close()
      })
    }

    for (const [kind, title, rtl] of /** @type {const} */ ([['manga', 'The Lamp at Kilometre Nine 2', true], ['comic', 'Bolt and Biscuit 3', false]])) {
      if (!on(kind, ['hand', 'sound', 'manga', 'comic', 'ask', 'rest'])) continue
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

    if (!phone && on('hand', ['hand', 'sound', 'manga', 'comic', 'ask', 'rest'])) {
      await check(`${where}: one that goes back is not left in front of the next, taken out at once`, async () => {
        await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'no-preference' }])
        await toHand('Bolt and Biscuit 1')
        await ev(() => /** @type {any} */ (window).cds.freeze(true))
        const goes = (/** @type {number} */ n) => ev((n) => { for (let i = 0; i < n; i++) /** @type {any} */ (window).cds.advance(1 / 60) }, n)
        for (const key of /** @type {const} */ (['Escape', 'ArrowRight', 'Enter'])) {
          await page.keyboard.press(key)
          await goes(4)
        }
        let met = 0
        for (let i = 0; i < 40; i++) {
          await goes(2)
          const { going, out, seen } = await ev(() => {
            const { cds } = /** @type {any} */ (window)
            const { going, out } = cds.comics.state()
            return { going, out, seen: cds.placed().filter((/** @type {any} */ p) => p.book?.out && (p.fade ?? 1) > 0.01).length }
          })
          if (!going || !(out?.pull > 0.7)) continue
          met++
          assert.equal(seen, 1, `both are seen, with the next ${out.pull.toFixed(2)} of its way out`)
        }
        assert.ok(met > 3, 'the two were never out at once, and this proves nothing')
        await ev(() => /** @type {any} */ (window).cds.freeze(false))
        await until((s) => s.holds === 'hand' && s.out.phase === 'held', 'the next does not come to the hand')
        await close()
        await page.emulateMediaFeatures([])
      })
    }
    if (!phone && on('side', ['hand', 'sound', 'manga', 'comic', 'ask', 'rest'])) {
      await check(`${where}: the side wanted in Settings is that of what is not begun, and the button of the reader changes it for a series`, async () => {
        const wanted = async (/** @type {string} */ side) => {
          await ev(() => /** @type {any} */ (window).cds.settings.open('reading'))
          await page.click(`#settings [data-set=side] [data-key=${side}]`)
          await ev(() => /** @type {any} */ (window).cds.settings.close())
          await wait(300)
        }
        const goesOn = async (/** @type {boolean} */ rtl) => {
          const from = (await until(still, 'the page does not come to rest')).reader.place
          await turn(true, rtl)
          await until((s) => still(s) && s.reader.place === from + 1, `the arrow of its side does not go on, read ${rtl ? 'right to left' : 'left to right'}`)
        }
        assert.equal((await open('Bolt and Biscuit 3')).rtl, false)
        await goesOn(false)
        await close()
        await wanted('rtl')
        assert.equal((await open('Bolt and Biscuit 3')).rtl, false, 'one that was begun stays as it was read')
        await close()
        assert.equal((await open('Salt Lantern 1')).rtl, true, 'one not begun follows')
        await goesOn(true)
        await ev(() => /** @type {HTMLElement} */ (document.querySelector('.reader-ltr')).click())
        await until((s) => still(s) && s.reader.rtl === false, 'the reading options do not change the side')
        await goesOn(false)
        await close()
        assert.equal((await open('Salt Lantern 2')).rtl, false, 'and its series keeps what was chosen there')
        await close()
        await wanted('auto')
      })
    }

    if (on('ask', ['hand', 'sound', 'manga', 'comic', 'ask', 'rest'])) {
      await check(`${where}: a series that nothing says how to read is asked about once, and the others of it follow`, async () => {
        const read = async () => {
          await tap(.../** @type {[number, number]} */ (await ev(() => [innerWidth / 2, innerHeight / 2])))
          await page.waitForFunction(() => document.querySelector('.comic-ask[open]'), { timeout: 8000 })
        }
        await toHand('Paper Boats 1')
        await read()
        assert.match(await ev(() => document.querySelector('.comic-ask')?.textContent ?? ''), /Paper Boats/)
        // Not said: it stays in the hand, and nothing is decided.
        await stepBack()
        await until((s) => s.holds === 'hand', 'it does not stay in the hand')
        await wait(200)
        await read()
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

    if (on('rest', ['hand', 'sound', 'manga', 'comic', 'ask', 'rest'])) {
      await check(`${where}: all together, each opens as it is, and after starting again the shelf and the place are the same`, async () => {
        await ev(() => /** @type {any} */ (window).cds.showCollection('all'))
        await page.waitForFunction(() => /** @type {any} */ (window).cds.collection === 'all', { timeout: 8000 })
        await wait(400)
        const both = await ev(() => /** @type {any} */ (window).cds.rows.row().filter((/** @type {any} */ a) => a.volume).length)
        assert.equal(both, 23)
        // The restart assertion below requires every cover to have actually reached IndexedDB first.
        await page.waitForFunction((expected) => new Promise((done, fail) => {
          const ask = indexedDB.open('shelfworn-reader')
          ask.onerror = () => fail(ask.error)
          ask.onsuccess = () => {
            const db = ask.result
            const count = db.transaction('smalls').objectStore('smalls').count(IDBKeyRange.bound(['cover', ''], ['cover', '\uffff']))
            count.onerror = () => { db.close(); fail(count.error) }
            count.onsuccess = () => { db.close(); done(count.result === expected) }
          }
        }), { timeout: 120000 }, both)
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
