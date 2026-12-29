// node tools/comics/slow-book.mjs [--only pc|phone]: a book whose file takes long says that it is on its way, in the person's
// language, and one that does not never flashes it. Until there is a page to read, no finger, key, wheel or controller turns
// one, sounds or moves the place that is kept, and one step back always leaves. And its file is opened once, for its cover,
// for the page it opens at and for its reader, with its photographs away from the graphics card. The files are held back here, and not slow. One hidden Chrome after the other.
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import process from 'node:process'
import sharp from 'sharp'
import { plugPad, pulsePad, unplugPad } from '../pad.mjs'
import { openApp, settled, wait } from './app.mjs'
import { photoPdf } from './pdf.mjs'

const only = process.argv[2] === '--only' ? process.argv[3] : null
const root = await mkdtemp(join(tmpdir(), 'shelfworn-slow-'))
const shots = join('shots', 'slow-book')
await mkdir(shots, { recursive: true })
await writeFile(join(root, 'Made Photos.pdf'), await photoPdf({ pages: 30, width: 300, height: 200 }))
/** @type {string[]} */
const wrong = []

/** @param {boolean} phone */
async function look(phone) {
  const where = phone ? 'telephone' : 'PC'
  const app = await openApp({ phone, discs: 3, folders: [root] })
  const { page } = app
  const cdp = await page.createCDPSession()
  const is = (/** @type {boolean} */ good, /** @type {string} */ what, /** @type {unknown} */ said) => {
    console.log(`  ${good ? 'ok   ' : 'WRONG'} ${where}: ${what}: ${JSON.stringify(said)} (${(performance.now() / 1000).toFixed(0)} s)`)
    if (!good) wrong.push(`${where}: ${what}`)
  }
  const until = (/** @type {string} */ what, timeout = 30000) => page.waitForFunction(`(() => { const comics = window.cds?.comics, s = comics?.state(); return ${what} })()`, { timeout, polling: 30 })

  // --- Its file, held back from here -------------------------------------------------------------------------
  /** @type {Promise<unknown> | null} */
  let gate = null
  let letGo = () => {}
  const hold = () => {
    gate = new Promise((resolve) => { letGo = () => { gate = null; if (app.phone) app.phone.files = null; resolve(null) } })
    if (app.phone) app.phone.files = gate
  }
  if (app.comics) {
    const { readRange } = app.comics
    app.comics.readRange = async (...how) => {
      await gate
      return readRange(...how)
    }
  }

  const act = (/** @type {'back' | 'open'} */ what) => page.evaluate((what) => void /** @type {any} */ (window).cds.comics[what](), what)
  const take = async () => {
    await page.evaluate(() => { const { comics } = /** @type {any} */ (window).cds; comics.take(comics.items[0], 0) })
    await until("s.out?.phase === 'held'")
  }
  const toShelf = async () => {
    await act('back')
    await until('!s.out && !s.going')
  }
  /** What is said of the wait, as it is seen. */
  const said = () => page.evaluate(() => {
    const e = document.getElementById('waits')
    const seen = e && getComputedStyle(e).visibility === 'visible' && Number(getComputedStyle(e).opacity) > 0.5
    const { left = 0, right = 0, top = 0, bottom = 0 } = e?.getBoundingClientRect() ?? {}
    return { text: seen ? e.textContent : null, role: e?.tagName === 'OUTPUT' || e?.getAttribute('role') === 'status', inside: left >= 0 && top >= 0 && right <= innerWidth && bottom <= innerHeight, over: seen ? Number(getComputedStyle(e).zIndex) : 0 }
  })
  /** Everything that turns a page, once each: a finger across and on a side, keys, the wheel and a controller. */
  const allHands = async () => {
    const { w, h } = await page.evaluate(() => ({ w: innerWidth, h: innerHeight }))
    const touch = (/** @type {'touchStart' | 'touchMove' | 'touchEnd'} */ type, /** @type {number[][]} */ points) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map(([x, y]) => ({ x, y })) })
    for (let i = 0; i < 2; i++) {
      await touch('touchStart', [[w * 0.85, h / 2]])
      for (const x of [0.7, 0.5, 0.3, 0.15]) await touch('touchMove', [[w * x, h / 2]])
      await touch('touchEnd', [])
    }
    await touch('touchStart', [[w * 0.9, h / 2]])
    await touch('touchEnd', [])
    // The middle, whose bar is not to be there either: then going back would only shut that.
    await touch('touchStart', [[w / 2, h / 2]])
    await touch('touchEnd', [])
    await wait(350)
    for (const key of /** @type {const} */ (['ArrowRight', 'Space', 'PageDown', 'End'])) await page.keyboard.press(key)
    await page.mouse.move(w / 2, h / 2)
    await page.mouse.wheel({ deltaY: 200 })
    await plugPad(page, 'Made-up pad')
    await pulsePad(page, 'button', 5)
    await pulsePad(page, 'button', 15)
    await unplugPad(page)
    await wait(300)
  }
  /** The pages heard to turn, what is open, and the place that is kept. */
  const now = () => page.evaluate(() => new Promise((done) => {
    const { cds, turned } = /** @type {any} */ (window)
    const asked = indexedDB.open('shelfworn-reader', 1)
    asked.onsuccess = () => {
      const got = asked.result.transaction('kept').objectStore('kept').get(`place:${cds.comics.items[0].volume.id}`)
      got.onsuccess = () => {
        asked.result.close()
        done({ sounds: turned, page: cds.comics.reader()?.state().page ?? null, kept: got.result ?? 0 })
      }
    }
  }))
  const clear = () => page.evaluate(() => { /** @type {any} */ (window).turned = 0 })

  try {
    if (phone) {
      await page.evaluate(() => { const { cds } = /** @type {any} */ (window); cds.freeze(false); cds.tutorial?.skip(); cds.settings.open('general') })
      await wait(250)
      for (const what of ['[data-set=comicFolders]', '#comics[open] .choose:not([disabled])', '#comics[open]:has(.folders li:nth-child(2)) > .row .main']) {
        await page.waitForSelector(what, { timeout: 15000 })
        await page.click(what)
      }
    } else {
      await settled(app)
      await page.evaluate(() => { const { cds } = /** @type {any} */ (window); cds.freeze(false); cds.tutorial?.skip() })
    }
    await until('comics?.items.length === 1')
    await page.evaluate(() => /** @type {any} */ (window).cds.showCollection('books'))
    await until("window.cds.collection === 'books' && window.cds.shown() && s.ready && !s.coming", 60000)
    await page.evaluate(() => {
      const w = /** @type {any} */ (window)
      const clock = window.setTimeout
      // Each page is a sound of its own; what is heard under the hand is one that goes on for ever, and is not counted.
      w.turned = 0
      const { start } = AudioBufferSourceNode.prototype
      AudioBufferSourceNode.prototype.start = function (/** @type {number | undefined} */ when, /** @type {number | undefined} */ from) {
        if (!this.loop) w.turned++
        return start.call(this, when, from)
      }
      // What is opened away from the page takes so many milliseconds more to be asked for.
      w.lag = 0
      // And of its pages only so many are opened, however fast the machine, until all of them are let go.
      w.few = Infinity
      /** @type {(() => void)[]} */
      const stay = []
      w.all = () => { w.few = Infinity; for (const send of stay.splice(0)) send() }
      const { postMessage } = Worker.prototype
      Worker.prototype.postMessage = function (/** @type {any[]} */ ...what) {
        const send = () => postMessage.apply(this, /** @type {any} */ (what))
        if (what[0]?.job && what[0].data && w.few-- <= 0) stay.push(send)
        else if (w.lag) clock(send, w.lag)
        else send()
      }
      // What the photographs of its pages are drawn from.
      w.photos = { frames: 0, pictures: 0 }
      const { drawImage } = OffscreenCanvasRenderingContext2D.prototype
      OffscreenCanvasRenderingContext2D.prototype.drawImage = function (/** @type {any[]} */ ...how) {
        if (how[0] instanceof VideoFrame) w.photos.frames++
        else if (how[0] instanceof ImageBitmap) w.photos.pictures++
        return drawImage.apply(this, /** @type {any} */ (how))
      }
      // How long nothing was seen to happen, and whether that was said.
      const look = () => {
        const { out, holds } = w.cds.comics.state()
        const root = document.querySelector('.reader')
        const waits = out && (holds === 'moving' || holds === 'reading') && (out.phase === 'held' || out.phase === 'open') && !root?.classList.contains('open')
        const time = performance.now()
        // It is only looked at with each picture: the wait began at most that long before it is seen here.
        w.stood = waits ? (w.stood ?? w.looked ?? time) : null
        w.looked = time
        if (w.stood) w.longest = Math.max(w.longest ?? 0, time - w.stood)
        if (document.querySelector('#waits.on')) w.flashed = true
        requestAnimationFrame(look)
      }
      look()
      // The sign waits its time by a clock. With `late`, that time is up just after there is a page to read.
      /** @type {Map<unknown, () => void>} */
      const signs = new Map()
      const set = (/** @type {() => void} */ then, /** @type {number | undefined} */ ms, /** @type {unknown[]} */ ...more) => {
        const id = clock(then, w.late && ms === 400 ? 1e6 : ms, ...more)
        if (w.late && ms === 400) {
          signs.set(id, then)
          w.caught++
        }
        return id
      }
      const clear = window.clearTimeout
      Object.assign(window, { setTimeout: set, clearTimeout: (/** @type {number | undefined} */ id) => { signs.delete(id); clear(id) } })
      new MutationObserver(() => {
        if (!document.querySelector('.reader.open')) return
        // A wait ends as the page comes, and not with the last picture without it.
        if (w.stood) w.longest = Math.max(w.longest, performance.now() - w.stood)
        w.stood = null
        if (!w.late) return
        w.late = false
        clock(() => { for (const then of signs.values()) then() }, 0)
      }).observe(document.body, { subtree: true, attributes: true, attributeFilter: ['class'] })
    })

    // --- One that opens fast ---------------------------------------------------------------------------------
    await take()
    await wait(1500)
    await page.evaluate(() => Object.assign(window, { longest: 0, flashed: false, few: 8 }))
    await act('open')
    await until("document.querySelector('.reader.open')")
    await wait(300)
    const fast = await page.evaluate(() => { const { longest, flashed } = /** @type {any} */ (window); return { longest: Math.round(longest), flashed: Boolean(flashed) } })
    // On a machine where even this one takes long, it is right to say so.
    is(!fast.flashed || fast.longest >= 400, 'a book that opens fast does not flash that it is opening', fast)
    const photos = await page.evaluate(() => /** @type {any} */ (window).photos)
    is(photos.pictures > 0 && !photos.frames, 'none of its photographs is drawn from a video frame, of which the card keeps a copy', photos)
    // Leafing past those there is something of. The rest are held from here, however long both themes are looked at.
    await page.evaluate(() => { /** @type {any} */ (window).few = 0 })
    const { blank } = await page.evaluate(() => /** @type {any} */ (window).cds.comics.reader().state())
    for (let i = 0; i < 14; i++) {
      await page.keyboard.press('ArrowRight')
      await wait(60)
    }
    await until('!s.reader.moves')
    const size = page.viewport()
    const scale = Number(size?.deviceScaleFactor ?? 1)
    const middle = { left: Math.round(Number(size?.width) * scale * 0.7), top: Math.round(Number(size?.height) * scale * 0.5), width: 4, height: 4 }
    const theme = await page.evaluate(() => /** @type {any} */ (window).cds.theme.get())
    /** @type {Record<string, number>} */
    const light = {}
    for (const at of ['dark', 'light']) {
      await page.evaluate((at) => /** @type {any} */ (window).cds.theme.set(at), at)
      await wait(700)
      const picture = await page.screenshot({ path: `${shots}/${phone ? 'phone' : 'pc'}-paper-${at}.png` })
      // Cut first and measured after: `stats` looks at the whole of what it is given.
      const at70 = await sharp(await sharp(picture).extract(middle).toBuffer()).stats()
      light[at] = Math.round(at70.channels[0].mean)
    }
    const bare = await page.evaluate(() => { const { ready, blank } = /** @type {any} */ (window).cds.comics.reader().state(); return { ready, blank } })
    await page.evaluate((theme) => /** @type {any} */ (window).cds.theme.set(theme), theme)
    is(!bare.ready && bare.blank > blank && Object.values(light).every((light) => light > 110), 'a page that is not there yet is paper in both themes, and not a hole in the book', { ...bare, light })
    await page.evaluate(() => /** @type {any} */ (window).all())
    await until('s.reader.ready')
    await page.keyboard.press('Home')
    await until('s.reader.page === 0 && !s.reader.moves')
    await act('back')
    await until("s.holds === 'hand' && s.out?.phase === 'held'")
    await toShelf()
    hold()
    await take()
    await wait(900)
    await page.evaluate(() => Object.assign(window, { flashed: false, late: true, caught: 0 }))
    await act('open')
    await until("s.holds === 'reading'")
    await wait(200)
    letGo()
    await until("document.querySelector('.reader.open')")
    await wait(300)
    const late = await page.evaluate(() => { const { flashed, caught } = /** @type {any} */ (window); return { flashed: Boolean(flashed), caught } })
    is(!late.flashed && late.caught > 0, 'its time is up just after the page is there, and it does not come over it', late)
    // And here all of them work, or that nothing sounds below would say nothing.
    await clear()
    await page.keyboard.press('ArrowRight')
    await until('s.reader.page === 1')
    await wait(500)
    const turns = /** @type {{ sounds: number }} */ (await now())
    is(turns.sounds > 0, 'with its page there, a key turns it and it is heard', turns)
    await page.keyboard.press('ArrowLeft')
    await until('s.reader.page === 0 && !s.reader.moves')
    await act('back')
    await until("s.holds === 'hand' && s.out?.phase === 'held'")
    await toShelf()

    // --- Its reader is there, and its first page is not --------------------------------------------------------
    hold()
    await take()
    await page.evaluate(() => { /** @type {any} */ (window).asked = performance.now() })
    await act('open')
    await until("s.holds === 'reading'")
    await until("document.querySelector('#waits.on')", 5000).catch(() => {})
    await wait(300)
    const slow = await said()
    is(slow.text === 'Opening…' && slow.role && slow.inside, 'while its first page does not come, it says that the book is opening', slow)
    await page.screenshot({ path: `${shots}/${phone ? 'phone' : 'pc'}-first.png` })
    await clear()
    await allHands()
    const nothing = /** @type {{ sounds: number, page: number, kept: number }} */ (await now())
    is(!nothing.sounds && nothing.page === 0 && nothing.kept === 0, 'nothing turns, sounds or moves the place while there is no page', nothing)
    await act('back')
    const left = await until("s.holds === 'hand'", 3000).then(() => true, () => false)
    await wait(900)
    is(left && !(await said()).text, 'one step back leaves, and it is no longer said', { left, ...await said() })
    if (!left) await act('back').then(() => until("s.holds === 'hand'"))
    await act('open')
    await until("s.holds === 'reading'")
    await allHands()
    letGo()
    await until("document.querySelector('.reader.open')")
    await wait(900)
    const came = { .../** @type {{ page: number, kept: number }} */ (await now()), ...await said() }
    is(came.page === 0 && came.kept === 0 && !came.text, 'it opens at its page and not where hands went meanwhile, and it is no longer said', came)

    // --- Left at another page: its cover waits for the print of it --------------------------------------------
    await clear()
    await page.keyboard.press('ArrowRight')
    await page.keyboard.press('ArrowRight')
    await until('s.reader.page >= 2 && !s.reader.moves')
    const at = /** @type {{ page: number, kept: number }} */ (await now())
    await act('back')
    await until("s.holds === 'hand' && s.out?.phase === 'held'")
    await toShelf()
    await page.evaluate(() => /** @type {HTMLElement} */ (document.querySelector('#settings [data-set=language] [data-key=es]')).click())
    hold()
    await take()
    await act('open')
    await until("document.querySelector('#waits.on')", 5000).catch(() => {})
    await wait(300)
    const still = { ...await said(), phase: await page.evaluate(() => /** @type {any} */ (window).cds.comics.state().out.phase) }
    is(still.text === 'Abriendo…' && still.phase === 'held', 'while its cover is still, it says so in Spanish', still)
    await page.screenshot({ path: `${shots}/${phone ? 'phone' : 'pc'}-still.png` })
    await clear()
    await allHands()
    const calm = /** @type {{ sounds: number, kept: number }} */ (await now())
    is(!calm.sounds && calm.kept === at.kept, 'nothing sounds or moves the place while its cover is still', calm)
    await page.keyboard.press('Escape')
    is(await until("s.holds === 'hand'", 3000).then(() => true, () => false), 'and one step back leaves', await page.evaluate(() => /** @type {any} */ (window).cds.comics.state().holds))
    await act('open')
    letGo()
    await until("document.querySelector('.reader.open')")
    await wait(900)
    const again = { .../** @type {{ page: number, kept: number }} */ (await now()), ...await said() }
    is(again.page === at.page && again.kept === at.kept && !again.text, 'it opens where it was left', again)
    await act('back')
    await until("s.holds === 'hand' && s.out?.phase === 'held'")
    await wait(1200)
    await page.evaluate(() => { /** @type {any} */ (window).lag = 8000 })
    await act('open')
    await until("s.out?.phase === 'open'")
    await wait(1500)
    const worn = { ...await said(), seen: await page.evaluate(() => Boolean(document.querySelector('.reader.open'))) }
    is(!worn.text && !worn.seen, 'once the volume is open at that page, it is not said over it', worn)
    await page.evaluate(() => { /** @type {any} */ (window).lag = 0 })
    await until("document.querySelector('.reader.open')")
    await act('back')
    await until("s.holds === 'hand' && s.out?.phase === 'held'")
    await toShelf()

    // --- And one that cannot be read --------------------------------------------------------------------------
    await rm(join(root, 'Made Photos.pdf'))
    await take()
    await act('open')
    await until("document.querySelector('.reader.open')", 60000)
    await wait(900)
    const lost = await page.evaluate(() => /** @type {HTMLElement | null} */ (document.querySelector('.reader-note:not([hidden])'))?.textContent ?? '')
    is(/no se puede abrir/.test(lost) && !(await said()).text, 'one whose file is gone says that, and not that it is opening', { lost, ...await said() })
    await act('back')
    is(await until("s.holds === 'hand'", 5000).then(() => true, () => false), 'and it can be left', null)
  } finally {
    letGo()
    await app.close()
  }
}

try {
  for (const phone of [false, true]) if (!only || only === (phone ? 'phone' : 'pc')) {
    await look(phone)
    await writeFile(join(root, 'Made Photos.pdf'), await photoPdf({ pages: 30, width: 300, height: 200 }))
  }
} finally {
  await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(() => {})
}
if (wrong.length) {
  console.error(`${wrong.length} wrong:\n${wrong.map((w) => `  ${w}`).join('\n')}`)
  process.exitCode = 1
} else console.log('A slow book says so, and nothing turns until it is seen.')
