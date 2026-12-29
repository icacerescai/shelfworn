// What stays of the volumes on the graphics card, with a collection far larger than what is in sight: gone over from end to
// end and back, and with one of them read over the shelf. Each has a ceiling, and going a little on and back every volume has its
// cover. The card is counted from what the page asks of it: no card is needed, and without one the ceilings are checked.
//
//   node tools/comics/kept.mjs [pc|phone ...] [--volumes 90] [--every 110] [--view shelf] [--card] [--views] [--detail]
//
// `--card`: drawn by this PC's own, at the pace of a screen: how many wait for their covers is only told so. `--views`: what each view has in reach.
// `--detail`: the dimensions and total of each kind of live texture, and which stand-in variants exist.
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { link, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import sharp from 'sharp'
import { SHOW_CHOSEN } from '../made-phone.mjs'
import { countCard } from '../processes.mjs'
import { zipOf } from '../reader/zip.mjs'
import { openApp, wait } from './app.mjs'

const { values, positionals } = parseArgs({ allowPositionals: true, options: { volumes: { type: 'string', default: '90' }, card: { type: 'boolean' }, every: { type: 'string', default: '110' }, view: { type: 'string' }, views: { type: 'boolean' }, detail: { type: 'boolean' } } })
const VOLUMES = Number(values.volumes)
/** Milliseconds from one volume to the next, as a finger goes that does not stop. */
const EVERY = Number(values.every)

/** Volumes of the usual size on the shelf and little on the disk: only the cover is as large as a scan. @param {string} to */
async function makeMany(to) {
  const folder = join(to, 'Manga', 'Many')
  await mkdir(folder, { recursive: true })
  const drawn = (/** @type {number} */ w, /** @type {number} */ h, /** @type {string} */ colour) => sharp({ create: { width: w, height: h, channels: 3, background: colour } }).composite([{ input: randomBytes(64 * 96 * 3), raw: { width: 64, height: 96, channels: 3 }, tile: true, blend: 'soft-light' }]).jpeg({ quality: 80 }).toBuffer()
  const page = await drawn(600, 880, '#f4f0e6')
  const nameOf = (/** @type {number} */ n) => join(folder, `Many ${String(n).padStart(3, '0')}.cbz`)
  for (const [i, colour] of ['#c0392b', '#2e86c1'].entries()) await writeFile(nameOf(i + 1), zipOf([['000.jpg', await drawn(1400, 2050, colour)], ...Array.from({ length: 179 }, (_, n) => /** @type {[string, Buffer]} */ ([`${String(n + 1).padStart(3, '0')}.jpg`, page]))]))
  for (let n = 3; n <= VOLUMES; n++) await link(nameOf(((n - 1) % 2) + 1), nameOf(n))
}

/**
 * Without a card, which is told as little free: megabytes of textures at most once all was gone over and under the reader, and volumes made. Before they were
 * kept by what the device has it was 428, 483 and 80 on the PC, and 141, 187 and 26 on the telephone. The prints of the discs are told apart and are not in the
 * ceilings: on the PC they were 22 to 68 of those megabytes, by how fast it was, with the same 171 and 126 of the volumes.
 */
const CEILINGS = { pc: { over: 200, read: 150, made: 36 }, phone: { over: 103, read: 118, made: 25 } }
/** @type {string[]} */
const bad = []

const root = await mkdtemp(join(tmpdir(), 'shelfworn-kept-'))
try {
  await makeMany(root)
  for (const where of positionals.length ? positionals : ['pc', 'phone']) {
    const phone = where === 'phone'
    const app = await openApp({ phone, discs: 30, ...(phone ? { scale: 2.75 } : { width: 1366, height: 768, query: 'auto' }), folders: [root], gpu: values.card ?? false })
    const { page } = app
    const cds = (/** @type {string} */ what) => page.evaluate(`(() => { const { cds } = window; return ${what} })()`)
    const until = (/** @type {string} */ what, ms = 60000) => page.waitForFunction(`(() => { const { cds } = window; return ${what} })()`, { timeout: ms, polling: 100 })
    const card = () => page.evaluate(() => /** @type {any} */ (window).cardHas())
    /** @type {string[]} */
    const pageErrors = []
    page.on('pageerror', (error) => pageErrors.push(String(error)))
    try {
      await page.evaluateOnNewDocument(countCard)
      await page.reload()
      await until('cds?.begun')
      if (!phone) await cds('cds.freeze(false)')
      if (phone) {
        await page.evaluate(() => {
          const folders = /** @type {HTMLElement} */ (document.querySelector('[data-set=comicFolders]'))
          folders.click()
        })
        await page.waitForSelector('#comics .choose:enabled').catch(async (error) => {
          const state = await page.evaluate(() => {
            const panel = /** @type {HTMLDialogElement | null} */ (document.querySelector('#comics'))
            const choose = /** @type {HTMLButtonElement | null} */ (panel?.querySelector('.choose'))
            return {
              dialogs: [...document.querySelectorAll('dialog[open]')].map((dialog) => dialog.id),
              comicsOpen: panel?.open ?? false,
              chooseDisabled: choose?.disabled ?? null,
              says: panel?.querySelector('.says')?.textContent ?? null,
              progress: panel?.querySelector('progress')?.outerHTML ?? null
            }
          }).catch((failure) => ({ error: String(failure) }))
          console.error('phone comics setup:', JSON.stringify({ state, pageErrors }))
          throw error
        })
        await page.click('#comics .choose')
        await page.waitForSelector(SHOW_CHOSEN)
        await page.click(SHOW_CHOSEN)
      }
      await until(`cds.comics?.items.length === ${VOLUMES}`)
      await cds('cds.tutorial?.skip()')
      const ready = "cds.collection === 'comics' && cds.shown() && cds.comics.state().ready && !cds.comics.state().coming"
      // The fine disc print is useful on the music shelf but has no use on a shelf of volumes only.
      if (phone) {
        await until('!cds.state.then')
        await cds("cds.showCollection('music')")
        await until("cds.collection === 'music' && cds.shown() && cds.closeReady()")
      }
      await cds("cds.showCollection('comics')")
      await until(ready)
      if (phone) assert.equal(await cds('cds.closeReady()'), false, 'a shelf of volumes keeps no close-up disc print')
      // Each picture that is drawn says how many of those in it have something else in their place.
      const watchBare = () => {
        const w = /** @type {any} */ (window)
        const { stage, comics } = w.cds
        const { draw } = stage
        w.bare = { pictures: 0, some: 0, volumes: 0 }
        stage.draw = (/** @type {any[]} */ cases, /** @type {any} */ view, /** @type {any} */ turned) => {
          draw(cases, view, turned)
          // Behind one in the hand it is dark: nobody sees what is there.
          const n = view.dusk > 0.98 ? 0 : cases.filter((c) => c.book && c.seen !== false && !comics.wears(c.album)).length
          w.bare.pictures++
          if (n) w.bare.some++
          w.bare.volumes += n
        }
      }
      await page.evaluate(watchBare)
      const bare = () => page.evaluate(() => { const w = /** @type {any} */ (window); const was = w.bare ?? { pictures: 0, some: 0, volumes: 0 }; w.bare = { pictures: 0, some: 0, volumes: 0 }; return was })
      /** Megabytes of the discs' prints: as many are painted as the computer had time for before the comics came, and it is not of the volumes. */
      const ofDiscs = () => page.evaluate(() => {
        let mb = 0
        for (const { skin } of /** @type {any} */ (window).cds.skins.values()) for (const t of [skin?.print, skin?.print2, skin?.front, skin?.label]) if (t) mb += (t.image.width * t.image.height * 4 * 4) / 3 / 1e6
        return Math.round(mb)
      })
      const say = async (/** @type {string} */ name, transient = false) => {
        const [all, discs, s, b] = [await card(), await ofDiscs(), /** @type {any} */ (await cds('cds.comics.state()')), await bare()]
        const c = { ...all, textures: all.textures - discs }
        if (!phone || !transient || values.detail) console.log(`${where.padEnd(6)}${name.padEnd(30)} textures ${String(c.textures).padStart(4)} MB and ${String(discs).padStart(2)} of the discs, targets ${String(c.targets).padStart(3)}, shapes ${c.shapes}, volumes made ${String(s.objects).padStart(3)}; without their cover ${b.volumes} in ${b.some} of ${b.pictures} pictures`)
        if (values.detail) console.log(`detail ${where} ${name}: ${JSON.stringify(await page.evaluate(() => ({ textures: /** @type {any} */ (window).cardDetails(), standIns: /** @type {any} */ (window).cds.comics.standIns() })))}`)
        return { ...c, ...s, bare: b }
      }
      /** From one place to another, a volume each so often, as a finger that goes on. @param {number} from @param {number} to @param {number} every */
      async function along(from, to, every) {
        await page.evaluate((from, to, every) => new Promise((done) => {
          const { cds } = /** @type {any} */ (window)
          let n = from
          const going = setInterval(() => {
            n += Math.sign(to - from)
            cds.state.goal = n
            cds.wake()
            if (n === to) { clearInterval(going); done(null) }
          }, every)
        }), from, to, every)
        await until(`cds.state.scroll === cds.state.goal && ${ready}`)
        await wait(600)
      }
      await say('just opened')
      if (values.views) for (const view of ['wave', 'shelf', 'arc', 'crate', 'floor', 'skewed']) {
        await cds(`cds.show('${view}')`)
        await wait(2500)
        await until(ready)
        const { inIt, back } = /** @type {any} */ (await page.evaluate(() => {
          const { cds } = /** @type {any} */ (window)
          const seen = cds.placed().filter((/** @type {any} */ p) => p.book)
          const far = seen.filter((/** @type {any} */ p) => p.seen !== false)
          const facing = far.map((/** @type {any} */ p) => { const { x, y, z, w } = p.quaternion; const n = { x: 2 * (x * z + w * y), y: 2 * (y * z - w * x), z: 1 - 2 * (x * x + y * y) }; return -(n.x * p.position.x + n.y * p.position.y + n.z * p.position.z) })
          return { inIt: `${seen.length} in reach, ${far.length} in the picture`, back: facing.filter((/** @type {number} */ v) => v < 0).length }
        }))
        console.log(`${view}: ${inIt}, ${back} with the back to the eye`)
      }
      if (values.view) {
        await cds(`cds.show('${values.view}')`)
        await wait(2500)
        await until(ready)
      }
      await bare()
      await along(0, VOLUMES - 1, EVERY)
      const first = await say('gone over, first time', true)
      await along(VOLUMES - 1, 0, EVERY)
      const back = await say('and back', true)
      // A slow machine goes by faster than covers are made, and one that was never made does not come back: each is made once first.
      await page.waitForFunction((/** @type {number} */ all) => new Promise((done, failed) => {
        const asked = indexedDB.open('shelfworn-reader', 1)
        asked.onerror = () => failed(asked.error)
        asked.onsuccess = () => {
          const keys = asked.result.transaction('smalls').objectStore('smalls').getAllKeys(IDBKeyRange.bound(['cover'], ['cover', []]))
          keys.onerror = () => failed(keys.error)
          keys.onsuccess = () => { asked.result.close(); done(keys.result.length === all) }
        }
      }), { timeout: 120000, polling: 200 }, VOLUMES)
      await bare()
      // Nor does the card draw meanwhile, and the page does all the rest: without one a picture takes longer than from one volume to
      // the next, and a cover comes back in a few pictures.
      await page.evaluate(() => {
        const w = /** @type {any} */ (window)
        const gl = /** @type {any} */ (WebGL2RenderingContext.prototype)
        const calls = ['drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced'].map((name) => [name, gl[name]])
        for (const [name] of calls) gl[name] = () => {}
        w.drawAgain = () => { for (const [name, how] of calls) gl[name] = how; w.cds.wake() }
      })
      const made = await cds('cds.comics.state().made')
      await along(0, 25, EVERY)
      await along(25, 0, EVERY)
      await page.evaluate(() => /** @type {any} */ (window).drawAgain())
      await wait(600)
      const again = /** @type {number} */ (await cds('cds.comics.state().made')) - Number(made)
      const little = await say('a little on and back', true)
      // What draws the book is made in the hand, once, and serves the next reading: without a card Chrome does not give all of it back.
      await page.evaluate(() => {
        const w = /** @type {any} */ (window)
        const own = /** @type {any} */ (HTMLCanvasElement.prototype).getContext
        w.desks = new Set()
        HTMLCanvasElement.prototype.getContext = /** @type {any} */ (function (/** @type {string} */ type, /** @type {any[]} */ ...rest) {
          if (type === 'webgl2') w.desks.add(this)
          return own.call(this, type, ...rest)
        })
      })
      const desks = () => page.evaluate(() => /** @type {any} */ (window).desks.size)
      await cds('cds.comics.take(cds.comics.items[0], 0)')
      await until("cds.comics.state().out?.phase === 'held' && cds.comics.state().out.wears")
      await wait(1500)
      await say('one in the hand')
      await cds('cds.comics.open()')
      await until("cds.comics.state().holds === 'reading' && cds.comics.reader().state().ready")
      await wait(1500)
      const read = await say('being read')
      for (let again = 0; again < 2; again++) {
        await cds('cds.comics.back()')
        await until("cds.comics.state().out?.phase === 'held' && cds.comics.state().out.wears")
        if (again) break
        await cds('cds.comics.open()')
        await until("cds.comics.state().holds === 'reading' && cds.comics.reader().state().ready")
      }
      if (await desks() !== 1) bad.push(`${where}: ${await desks()} drawing contexts for two readings`)
      await cds('cds.comics.back()')
      await until(`!cds.comics.state().holds && !cds.comics.state().going && ${ready}`)
      await wait(600)
      await say('back on the shelf')
      // The first pass above still checks the real transient peak. For a number that can be compared across machines,
      // start again after the collection and its small covers are known, fill the disc-glimpse cache, and take the same
      // short journey from the same place. The old peak checks stay: this must not hide a high transient allocation.
      let settled = null
      if (phone && !values.card) {
        await cds("cds.showCollection('music')")
        await until("cds.collection === 'music' && cds.shown()")
        await page.reload()
        await until(`cds?.begun && cds.collection === 'music' && cds.shown() && cds.comics?.items.length === ${VOLUMES}`)
        await page.evaluate(watchBare)
        await until(`cds.comics.items.every((item) => item.volume.pages === 180)`)
        await until('cds.glimpses()?.onCard === 30 && cds.glimpses().done', 120000)
        await cds("cds.showCollection('comics')")
        await until(ready)
        await along(0, 25, EVERY)
        await along(25, 0, EVERY)
        settled = await say('gone over, settled')
      }
      if (!values.card) {
        const most = CEILINGS[phone ? 'phone' : 'pc']
        const check = (/** @type {boolean} */ is, /** @type {string} */ what) => void (is || bad.push(`${where}: ${what}`))
        for (const it of [first, back, little, ...(settled ? [settled] : [])]) {
          check(it.textures <= most.over, `${it.textures} MB of textures once gone over`)
          check(it.objects <= most.made, `${it.objects} volumes stay made`)
        }
        check(read.textures <= most.read, `${read.textures} MB of textures under the reader`)
        check(again === 0, `${again} covers were made again, a little on and back: they are kept to be taken from there`)
        check(little.bare.some <= little.bare.pictures * 0.05, `without their covers in ${little.bare.some} of ${little.bare.pictures} pictures, a little on and back`)
      }
      assert.deepEqual(app.wrong, [])
    } finally { await app.close() }
  }
} finally { await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }) }
assert.deepEqual(bad, [])
console.log('ok: few stay on the card, fewer under the reader, and those that come back have their covers')
process.exit()
