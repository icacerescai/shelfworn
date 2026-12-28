// node tools/backdrops/room.mjs [pc|phone] [--only pink,out] [--with night,room] [--to folder] [--theme light --glass edge]: the night room with the light of the cover, in
// every situation of the shelf: hard covers, the six views, a case out, open, with lyrics, and a comic in the hand and being read.
import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import sharp from 'sharp'
import { openComics } from '../../server/library/comics/shelf.mjs'
import { openLibrary } from '../../server/library/library.mjs'
import { openPage } from '../browser.mjs'
import { goTo, openBoth, STAGE, wait } from './app.mjs'

const { values, positionals } = parseArgs({ allowPositionals: true, options: { card: { type: 'string', default: 'fast' }, only: { type: 'string' }, with: { type: 'string', default: 'room' }, to: { type: 'string', default: join(STAGE, 'room') }, theme: { type: 'string' }, glass: { type: 'string', default: 'edge' } } })
const phone = positionals.includes('phone')
/** @typedef {{ medium: string, view: string, name: string, then?: 'out' | 'open' | 'back' | 'classic' | 'lyrics' | 'hand' | 'reading' | 'menu' }} Shot */
const disc = (/** @type {string} */ name, view = 'arc', /** @type {Shot['then']} */ then = undefined) => /** @type {Shot} */ ({ medium: 'music', view, name, then })
/** @type {Record<string, Shot>} */
const SHOTS = {
  pink: disc('Take One Out'), green: disc('Greenhouse'), dark: disc('Last Line Home'), white: disc('Side A'), grey: disc('Grey Weather'), blue: disc('Still Awake'), magenta: disc('Magenta Room'), yellow: disc('Yellow Hours'),
  orange: { medium: 'books', view: 'arc', name: 'Letters to a Bridge' },
  skewed: disc('Take One Out', 'skewed'), wave: disc('Take One Out', 'wave'), shelf: disc('Take One Out', 'shelf'), crate: disc('Take One Out', 'crate'), floor: disc('Take One Out', 'floor'),
  out: disc('Magenta Room', 'arc', 'out'), open: disc('Greenhouse', 'arc', 'open'), lyrics: disc('Take One Out', 'arc', 'lyrics'),
  back: disc('Magenta Room', 'arc', 'back'), classic: disc('Take One Out', 'arc', 'classic'),
  menu: disc('Take One Out', 'arc', 'menu'), music: disc('Take One Out', 'skewed'),
  comics: { medium: 'comics', view: 'arc', name: 'Bloom Circuit' }, books: { medium: 'books', view: 'arc', name: 'Letters to a Bridge' },
  hand: { medium: 'comics', view: 'arc', name: 'Bloom Circuit', then: 'hand' }, reading: { medium: 'comics', view: 'arc', name: 'Bloom Circuit', then: 'reading' }
}
const LINES = ['The lamp is on in the corner', 'and the needle finds the groove', 'somebody left the window open', 'the whole street hums along', '', 'Take one out and hold it', 'it was summer on that side', 'every cover is a doorway', 'every shelf, a place to hide', '', 'Leave the lights the way they are', 'we have nowhere else to be']
await mkdir(values.to, { recursive: true })
const theme = values.theme ? `theme=${values.theme}&glass=${values.glass}` : ''
const ending = values.theme ? `-${values.theme}-${values.glass}` : ''
const { page, close, wrong } = await openBoth({ phone, gpu: values.card === 'integrated' ? 'integrated' : true, query: [phone ? '' : 'full&sharp=1', theme].filter(Boolean).join('&') })
await wait(900)
// Everything is there at once: what is looked at is where it ends.
await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }])
await page.evaluate((lines) => {
  const { lyrics } = /** @type {any} */ (window).cds
  const words = { lines, times: lines.map((_, i) => 2 + i * 3) }
  /** Its lyrics, only while the picture of them is taken. @param {boolean} on */
  const sing = (on) => Object.assign(lyrics, { now: () => (on ? words : null), line: () => 5, asking: () => false, follow: async () => {} })
  Object.assign(window, { sing })
}, LINES)
await page.evaluate(() => /** @type {any} */ (window).cds.hud.come(6e6))
await wait(1500) // what was said at first has gone
const wants = (/** @type {string} */ what, /** @type {string} */ why) => page.waitForFunction(what, { timeout: 15000 }).catch((e) => { throw new Error(`${why}: ${e.message}`) })
/** What is seen before there is any music. */
async function firstScreen() {
  const data = await mkdtemp(join(tmpdir(), 'shelfworn-first-'))
  const it = await openPage({ width: phone ? 393 : 1920, height: phone ? 851 : 1080, scale: phone ? 2.75 : 1, mobile: phone, gpu: true, first: true, query: theme ? `full&${theme}` : '', library: await openLibrary({ data, before: '', find: async () => [] }), comics: await openComics({ data }) })
  try {
    await it.page.waitForSelector('#music[open]')
    await wait(1500)
    const path = join(values.to, `${phone ? 'phone-' : ''}first-black${ending}.png`)
    await it.page.screenshot({ path: /** @type {`${string}.png`} */ (path) })
    console.log(path)
  } finally {
    await it.close()
    await rm(data, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(() => {})
  }
}
try {
  for (const [name, to] of Object.entries(SHOTS)) {
    if (values.only && !values.only.split(',').includes(name)) continue
    const then = to.then
    for (const [turn, how] of values.with.split(',').entries()) {
      if (!turn) {
        await goTo(page, { ...to, backdrop: how === 'black' ? null : how })
        if (then === 'out' || then === 'open' || then === 'lyrics' || then === 'back' || then === 'classic') {
          await page.evaluate(async (then) => {
            const { cds } = /** @type {any} */ (window)
            const album = cds.rows.album(Math.round(cds.state.goal))
            if (then === 'classic') cds.skin.set('classic')
            if (then === 'lyrics') Object.assign(cds.now, { playing: true, albumId: album.id, trackId: 'made-up' })
            await cds.bringClose(album, then === 'open' || then === 'classic' ? { open: 1, opening: true } : then === 'back' ? { yaw: Math.PI - 0.42, pitch: 0.12 } : {})
            if (then === 'lyrics') {
              /** @type {any} */ (window).sing(true)
              cds.toggleLyrics()
            }
            cds.wake()
          }, then)
          await wants(`cds.state.chosen${then === 'lyrics' ? '?.words >= 1' : ''}`, name)
        }
        if (then === 'menu') await page.click('#more')
        if (then === 'hand' || then === 'reading') {
          await page.evaluate(() => {
            const { cds } = /** @type {any} */ (window)
            const slot = Math.round(cds.state.goal)
            cds.comics.take(cds.rows.album(slot), slot)
          })
          await wants('cds.comics.holds() === "hand"', name)
          if (then === 'reading') {
            await page.evaluate(() => /** @type {any} */ (window).cds.comics.open())
            await wants('cds.comics.state().reader?.ready && !cds.comics.state().reader.moves', name)
          }
        }
      } else await page.evaluate((how) => /** @type {any} */ (window).cds.backdrop.set(how === 'black' ? null : how), how)
      if (then !== 'reading') await wants('cds.backdrop.settled()', `${name} with ${how}`)
      await page.evaluate(() => {
        document.getElementById('note')?.classList.remove('on')
        document.body.classList.remove('quiet');
        /** @type {any} */ (window).cds.wake()
      })
      await wait(then ? 900 : 330)
      const path = join(values.to, `${phone ? 'phone-' : ''}${name}-${how}${ending}.png`)
      const picture = sharp(Buffer.from(await page.screenshot({ optimizeForSpeed: true })))
      await (phone ? picture.extract({ left: 0, top: 0, width: 1080, height: 2340 }) : picture).png({ compressionLevel: 6 }).toFile(path)
      console.log(path)
    }
    // Back on the shelf, with nothing playing.
    if (then) {
      await page.evaluate(async () => {
        const { cds } = /** @type {any} */ (window)
        const page = /** @type {any} */ (window)
        page.sing(false)
        cds.skin.set('translucent')
        Object.assign(cds.now, { playing: false, albumId: null, trackId: null })
        cds.comics.reader()?.close()
        document.querySelectorAll('dialog[open]').forEach((d) => /** @type {HTMLDialogElement} */ (d).close())
        if (cds.state.chosen) cds.leave()
      })
      for (let i = 0; i < 6 && await page.evaluate(() => { const { cds } = /** @type {any} */ (window); return Boolean(cds.state.chosen || cds.comics.holds()) }); i++) {
        await page.keyboard.press('Escape')
        await wait(700)
      }
    }
  }
} finally {
  await close()
  if (!values.only || values.only.split(',').includes('first')) await firstScreen()
  if (wrong.length) console.error('the page complained:', wrong)
}
process.exit(wrong.length ? 1 : 0)
