// node tools/comics/looks.mjs <name> <folder of comics> [phone|pc] [shelf|hand|open]: pictures of what a volume and its pages
// look like, always from the same places, in dist/paper/<name>-*.png: on the shelf, in the hand beside a CD's case, and open,
// still and with a page half way over. On the graphics card, in a hidden Chrome.
import { mkdir } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'
import { openApp, settled, wait } from './app.mjs'

const OUT = fileURLToPath(new URL('../../dist/paper', import.meta.url))
const [name, folder, ...asked] = process.argv.slice(2)
if (!name || !folder) throw new Error('node tools/comics/looks.mjs <name> <folder> [phone|pc] [shelf|hand|open]')
const on = (/** @type {string} */ what, /** @type {string[]} */ of) => !asked.some((a) => of.includes(a)) || asked.includes(what)
await mkdir(OUT, { recursive: true })

for (const where of ['pc', 'phone'].filter((w) => on(w, ['phone', 'pc']))) {
  const phone = where === 'phone'
  const app = await openApp({ phone, discs: 12, gpu: true, folders: [resolve(folder)], scale: phone ? 2 : 1, width: phone ? 393 : 1440, height: phone ? 851 : 810 })
  const { page } = app
  const ev = /** @type {typeof page.evaluate} */ (page.evaluate.bind(page))
  const shot = async (/** @type {string} */ what) => {
    const path = join(OUT, `${name}-${where}-${what}.png`)
    await page.screenshot({ path: /** @type {`${string}.png`} */ (path) })
    console.log(path)
  }
  /** @param {(s: any) => unknown} is */
  async function until(is, most = 20000) {
    const end = performance.now() + most
    for (;;) {
      const s = await ev(() => /** @type {any} */ (window).cds.comics.state())
      if (is(s)) return s
      if (performance.now() > end) throw new Error(JSON.stringify(s))
      await wait(40)
    }
  }
  try {
    if (phone) {
      await ev(() => /** @type {any} */ (window).cds.settings.open('general'))
      await wait(300)
      await ev((/** @type {string} */ what) => /** @type {HTMLElement} */ (document.querySelector(what)).click(), '[data-set=comicFolders]')
      await wait(300)
      await ev((/** @type {string} */ what) => /** @type {HTMLElement} */ (document.querySelector(what)).click(), '#comics .choose')
      await wait(200)
      await ev((/** @type {string} */ what) => /** @type {HTMLElement} */ (document.querySelector(what)).click(), '#comics > .row .main')
      await page.waitForFunction(() => /\d/.test(document.querySelector('#comics .says')?.textContent ?? ''), { timeout: 20000 })
      await wait(600)
      await ev((/** @type {string} */ what) => /** @type {HTMLElement} */ (document.querySelector(what)).click(), '#comics > .row .main')
    } else await page.waitForFunction(() => /** @type {any} */ (window).cds?.begun && /** @type {any} */ (window).cds.comics?.items.length, { timeout: 30000 })
    await ev(() => {
      const { cds } = /** @type {any} */ (window)
      cds.tutorial.skip()
      document.querySelectorAll('dialog[open]').forEach((d) => /** @type {HTMLDialogElement} */ (d).close())
      cds.showCollection('comics')
    })
    await page.waitForFunction(() => /** @type {any} */ (window).cds.collection === 'comics', { timeout: 15000 })
    await wait(800)
    await settled(app)

    if (on('shelf', ['shelf', 'hand', 'open'])) {
      for (const [collection, views] of /** @type {const} */ ([['comics', ['skewed', 'shelf', 'crate', 'floor', 'wave', 'arc']], ['all', ['shelf', 'skewed']]])) {
        await ev((/** @type {string} */ to) => /** @type {any} */ (window).cds.showCollection(to), collection)
        await wait(900)
        for (const view of views) {
          await ev((/** @type {string} */ view, /** @type {boolean} */ all) => {
            const { cds } = /** @type {any} */ (window)
            cds.state.goal = Math.floor(cds.rows.row().length / 2) - (all ? 3 : 0)
            cds.show(view)
          }, view, collection === 'all')
          await wait(2400)
          await settled(app)
          await wait(400)
          await shot(`shelf-${collection === 'all' ? 'with-discs-' : ''}${view}`)
        }
      }
      await ev(() => /** @type {any} */ (window).cds.showCollection('comics'))
      await wait(900)
      await ev(() => /** @type {any} */ (window).cds.show('skewed'))
      await wait(1800)
    }

    const volumes = await ev(() => /** @type {any} */ (window).cds.rows.row().map((/** @type {any} */ a) => ({ title: a.title, rtl: /** @type {any} */ (window).cds.comics.rtl(a) })))
    const comic = Math.max(0, volumes.findIndex((/** @type {any} */ v) => !v.rtl))
    const manga = volumes.findIndex((/** @type {any} */ v) => v.rtl)
    for (const [kind, slot] of /** @type {[string, number][]} */ ([['comic', comic], ['manga', manga]])) {
      if (slot < 0) continue
      const front = async () => {
        await ev((/** @type {number} */ slot) => {
          const { cds } = /** @type {any} */ (window)
          cds.state.goal = slot
          cds.wake()
        }, slot)
        await wait(1200)
        await settled(app)
      }
      if (on('hand', ['shelf', 'hand', 'open'])) {
        await front()
        const real = await ev(() => typeof /** @type {any} */ (window).cds.comics.hand === 'function')
        if (real) {
          await ev((/** @type {number} */ slot) => /** @type {any} */ (window).cds.choose(slot), slot)
          await until((s) => s.holds === 'hand' && s.out.phase === 'held' && s.out.wears)
        } else {
          await ev(() => /** @type {any} */ (window).cds.freeze(true))
          await wait(200)
        }
        const side = volumes[slot].rtl ? -1 : 1
        for (const [what, yaw, pitch] of /** @type {[string, number, number][]} */ ([['front', 0.42 * side, 0.1], ['light', -0.32 * side, 0.3], ['spine', 1.2 * side, 0.12], ['edge', -1.15 * side, 0.14], ['back', Math.PI + 0.35 * side, 0.1]])) {
          await ev((/** @type {any} */ { real, slot, yaw, pitch, phone }) => {
            const { cds } = /** @type {any} */ (window)
            if (real) return void (cds.comics.hand({ yaw, pitch }), cds.wake())
            // The same place in the hand, before there was one.
            const p = cds.placed()[cds.slots().indexOf(slot)]
            const { height, width } = cds.comics.sizeOf?.(p) ?? { height: p.book.box.max.y * 2, width: p.book.box.max.x * 2 }
            const tan = Math.tan((cds.lens() * Math.PI) / 360)
            const away = Math.max(height / 2 / tan / 0.74, width / 2 / tan / (innerWidth / innerHeight) / (phone ? 0.74 : 0.8))
            const [a, b] = [yaw / 2, pitch / 2]
            const q = p.quaternion.clone().set(Math.sin(b) * Math.cos(a), Math.cos(b) * Math.sin(a), Math.sin(b) * Math.sin(a), Math.cos(b) * Math.cos(a))
            cds.stage.draw([{ ...p, position: p.position.clone().set(0, height * 0.02, -away), quaternion: q, scale: p.position.clone().set(1, 1, 1), focus: 0 }], { fov: cds.lens(), wide: 0, fade: 1, close: 1, bend: 0, dim: 0, flat: 0, zoom: { z: 1, x: 0, y: 0 } })
          }, { real, slot, yaw, pitch, phone })
          await wait(real ? 500 : 120)
          await shot(`hand-${kind}-${what}`)
        }
        if (real) {
          await ev(() => /** @type {any} */ (window).cds.stepBack())
          await until((s) => !s.holds && !s.going)
        } else await ev(() => /** @type {any} */ (window).cds.freeze(false))
      }
      if (on('open', ['shelf', 'hand', 'open'])) {
        await front()
        await ev((/** @type {number} */ slot) => /** @type {any} */ (window).cds.choose(slot), slot)
        await until((s) => s.holds === 'reading' || s.holds === 'hand')
        await ev(() => /** @type {any} */ (window).cds.comics.open?.())
        await until((s) => s.reader?.ready && s.reader.sharp && !s.reader.moves)
        await wait(400)
        if (kind === 'comic') await shot(`open-${kind}-cover`)
        await ev(() => /** @type {any} */ (window).cds.comics.reader().goTo(4))
        await until((s) => s.reader.ready && s.reader.sharp && !s.reader.moves && s.reader.page >= 3)
        await wait(500)
        await shot(`open-${kind}-still`)
        const { width, height } = /** @type {{ width: number, height: number }} */ (page.viewport())
        const X = (/** @type {number} */ x) => width * (volumes[slot].rtl ? 1 - x : x)
        // The same drag, held where it is: the page stays under the hand.
        const cdp = await page.createCDPSession()
        const touch = (/** @type {'touchStart' | 'touchMove' | 'touchEnd'} */ type, /** @type {number} */ x, /** @type {number} */ y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x: X(x), y: height * y, id: 0 }] })
        if (phone) await touch('touchStart', 0.93, 0.7)
        else {
          await page.mouse.move(X(0.86), height * 0.7)
          await page.mouse.down()
        }
        for (const [k, at] of [0.86, 0.8, 0.72, 0.62].entries()) {
          if (phone) await touch('touchMove', at, 0.7 - k * 0.02)
          else await page.mouse.move(X(at), height * (0.7 - k * 0.02))
          await wait(40)
        }
        await wait(500)
        await shot(`open-${kind}-lifted`)
        for (const at of [0.55, 0.48, phone ? 0.4 : 0.44]) {
          if (phone) await touch('touchMove', at, 0.62)
          else await page.mouse.move(X(at), height * 0.62)
          await wait(40)
        }
        await wait(500)
        await shot(`open-${kind}-turning`)
        if (phone) await touch('touchEnd', 0, 0)
        else await page.mouse.up()
        await wait(700)
        for (let i = 0; i < 4 && (await ev(() => /** @type {any} */ (window).cds.comics.state().holds)); i++) {
          await ev(() => /** @type {any} */ (window).cds.stepBack())
          await wait(1500)
        }
        await until((s) => !s.holds && !s.going)
      }
    }

    if (on('hand', ['shelf', 'hand', 'open'])) {
      // What it has to be as good as.
      await ev(() => /** @type {any} */ (window).cds.showCollection('music'))
      await wait(1200)
      await settled(app)
      await ev(() => /** @type {any} */ (window).cds.choose(3))
      await wait(2600)
      for (const [what, yaw, pitch] of /** @type {[string, number, number][]} */ ([['front', 0.42, 0.1], ['light', -0.32, 0.3], ['spine', 1.2, 0.12]])) {
        await ev((/** @type {number} */ yaw, /** @type {number} */ pitch) => {
          const { cds } = /** @type {any} */ (window)
          Object.assign(cds.state.chosen, { yaw, pitch, dyaw: 0, dpitch: 0 })
          cds.wake()
        }, yaw, pitch)
        await wait(600)
        await shot(`disc-${what}`)
      }
    }
  } finally {
    await app.close()
  }
}
process.exit(0)
