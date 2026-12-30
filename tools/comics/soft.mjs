// node tools/comics/soft.mjs <stills|film|cost|same|light> [today|soft|cream|hard] [--phone] [--only comic,manga,novel,album,heavy] [--folder where]: the sketch
// of soft covers and paper, in the real app with made-up volumes, on a clock of this tool's own, so that both draw the same
// moments. The pictures go to dist/soft. SHELFWORN_CARD=integrated leaves the fast card alone.
//   stills  the same moments, one picture of each       film  every picture, sixty a second
//   cost    how long each picture takes until the card has done it, today beside soft, and what they have in memory
//   same    whether the page that is read is the same, pixel by pixel, with and without it
//   light   that the page keeps its light, and shows no gap, as the reader takes it from the volume: no graphics card is needed
import assert from 'node:assert/strict'
import { Buffer } from 'node:buffer'
import { access, mkdir, readFile, writeFile } from 'node:fs/promises'
import { freemem } from 'node:os'
import { join, resolve } from 'node:path'
import process from 'node:process'
import { parseArgs } from 'node:util'
import sharp from 'sharp'
import { waitForCard } from '../card.mjs'
import { countCard } from '../processes.mjs'
import { BOOKS, drawBooks, nameOf, pageOf } from '../reader/draw.mjs'
import { zipOf } from '../reader/zip.mjs'
import { openApp, settled, wait } from './app.mjs'

const { values, positionals: [what = 'stills', how = 'soft'] } = parseArgs({ allowPositionals: true, options: { phone: { type: 'boolean' }, only: { type: 'string' }, folder: { type: 'string' } } })
const OUT = resolve('dist/soft')
const phone = Boolean(values.phone)
/** What each is called on the shelf, and the page it opens at. @type {Record<string, { title: string, at: number }>} */
const VOLUMES = { comic: { title: 'Bolt and Biscuit', at: 6 }, manga: { title: 'The Lamp at Kilometre Nine', at: 12 }, novel: { title: 'The Ferry Clerk', at: 2 }, album: { title: 'Salt Lantern', at: 6 }, heavy: { title: 'The Heavy', at: 12 } }
const only = values.only?.split(',') ?? (what === 'cost' ? ['comic', 'manga'] : ['comic', 'manga', 'novel'])

/** One of each: a comic, a manga, an album in boards and a novel, all made up. */
async function makeShelf() {
  const to = join(OUT, 'comics')
  if (await access(join(to, 'made.txt')).then(() => true, () => false)) return to
  const pages = resolve('dist/reader/pages')
  await drawBooks(pages)
  const one = async (/** @type {string} */ folder, /** @type {string} */ series, /** @type {string} */ like, /** @type {number} */ count, hue = 0, /** @type {[number, number] | null} */ size = null) => {
    const book = /** @type {typeof BOOKS[number]} */ (BOOKS.find((b) => b.id === like))
    const fit = (/** @type {Buffer} */ file) => (size ? sharp(file).resize(...size, { fit: 'fill' }).webp({ quality: 88 }).toBuffer() : file)
    const cover = await sharp(Buffer.from(pageOf({ ...book, series, number: 1 }, 0).svg)).modulate({ hue }).webp({ quality: 88 }).toBuffer()
    const files = await Promise.all(Array.from({ length: count - 1 }, async (_, i) => /** @type {[string, Buffer]} */ ([`${String(i + 2).padStart(3, '0')}.webp`, await fit(await readFile(join(pages, nameOf(like, 1 + (i % (book.pages - 1))))))])))
    await mkdir(join(to, folder), { recursive: true })
    await writeFile(join(to, folder, `${series} 01.cbz`), zipOf([['001.webp', await fit(cover)], ...files]))
  }
  await one('Comics', VOLUMES.comic.title, 'comic', 32)
  await one('Comics', VOLUMES.album.title, 'comic', 48, 150, [1500, 1980])
  await one('Manga', VOLUMES.manga.title, 'manga', 200)
  const cover = await sharp(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="1840"><rect width="1200" height="1840" fill="#24404a"/><circle cx="600" cy="780" r="250" fill="#e3b26a"/><path d="M0 980 Q300 900 600 980 T1200 980 V1840 H0z" fill="#17292f"/><path d="M420 960 h360 l-70 120 h-220z" fill="#d8d0bd"/><g fill="#efe6d2" text-anchor="middle" font-family="Georgia, serif"><text x="600" y="300" font-size="130">The Ferry Clerk</text><text x="600" y="1660" font-size="64">Nobody Inparticular</text></g></svg>')).jpeg({ quality: 90 }).toBuffer()
  const LINES = ['The last ferry left without its clerk, who stood on the pier with the day\'s tickets still warm in his pocket.', 'He had counted them twice. There were forty-one, and the boat had carried forty.', 'Across the water the lamps of the other town came on one after another, as if somebody were walking there with a match.', '“You will want your supper,” said the woman who sold rope, “and you will want it before the rain.”', 'He thanked her, and stayed where he was. A ticket is a promise, and this one had been made to nobody he could name.', 'When the rain did come it came sideways, and took the names off the boats.']
  const chapter = (/** @type {number} */ n) => `<html xmlns="http://www.w3.org/1999/xhtml"><head><title>${n}</title></head><body><h2>Chapter ${n}</h2>${Array.from({ length: 26 }, (_, i) => `<p>${[0, 1, 2].map((k) => LINES[(n + i * 2 + k) % LINES.length]).join(' ')}</p>`).join('')}</body></html>`
  const list = [1, 2, 3, 4, 5, 6]
  const opf = `<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>${VOLUMES.novel.title}</dc:title><dc:creator>Nobody Inparticular</dc:creator><dc:language>en</dc:language></metadata><manifest><item id="cover" href="cover.jpg" media-type="image/jpeg" properties="cover-image"/>${list.map((n) => `<item id="c${n}" href="c${n}.xhtml" media-type="application/xhtml+xml"/>`).join('')}</manifest><spine>${list.map((n) => `<itemref idref="c${n}"/>`).join('')}</spine></package>`
  await mkdir(join(to, 'Novels'), { recursive: true })
  await writeFile(join(to, 'Novels', `${VOLUMES.novel.title}.epub`), zipOf([['mimetype', Buffer.from('application/epub+zip')], ['META-INF/container.xml', Buffer.from('<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>')], ['content.opf', Buffer.from(opf)], ['cover.jpg', cover], ...list.map((n) => /** @type {[string, Buffer]} */ ([`c${n}.xhtml`, Buffer.from(chapter(n))]))]))
  await writeFile(join(to, 'made.txt'), 'made up by tools/comics/soft.mjs')
  return to
}

/** Runs in the page: from here on its time only goes by when it is told to. */
function holdClock() {
  const w = /** @type {any} */ (window)
  let now = performance.now()
  /** @type {Map<number, FrameRequestCallback>} */
  let queue = new Map()
  let last = 1e6
  performance.now = () => now
  window.requestAnimationFrame = (act) => (queue.set(++last, act), last)
  window.cancelAnimationFrame = (id) => void queue.delete(id)
  w.tick = (/** @type {number} */ ms) => {
    now += ms
    const all = queue
    queue = new Map()
    for (const act of all.values()) act(now)
    for (const a of document.getAnimations()) {
      a.pause()
      const next = Number(a.currentTime ?? 0) + ms
      if (next >= Number(a.effect?.getComputedTiming().endTime ?? 0)) a.finish()
      else a.currentTime = next
    }
  }
  const one = new Uint8Array(4)
  /** The same, and how long it was until the card had drawn it. @param {number} ms */
  w.timed = (ms) => {
    const began = w.realNow()
    w.tick(ms)
    const gl = /** @type {HTMLCanvasElement} */ (document.querySelector('.reader canvas') ?? document.getElementById('stage')).getContext('webgl2')
    gl?.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, one)
    return w.realNow() - began
  }
}

/** @param {string} which */
async function open(which) {
  while (freemem() < 1.5e9) await (console.log('waiting: less than 1.5 GB free'), wait(5000))
  const folder = values.folder ? resolve(values.folder) : await makeShelf()
  const size = phone ? { width: 393, height: 851, scale: 2 } : what === 'film' || what === 'light' ? { width: 960, height: 840 } : { width: 1440, height: 900 }
  // The phone page is opened by another way, that neither reads SHELFWORN_CARD nor waits for the fast card.
  const mine = process.env.SHELFWORN_CARD === 'integrated'
  if (phone && !mine) await waitForCard()
  const app = await openApp({ phone, discs: 2, gpu: mine ? 'integrated' : what !== 'light', folders: [folder], query: `sharp=${what === 'light' ? 0.3 : 1}${which === 'today' ? '&covers=stiff' : ''}`, ...size })
  const { page } = app
  // A PC that asks for less movement, as those of the checks do, would have nothing to film.
  await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'no-preference' }])
  const ev = /** @type {typeof page.evaluate} */ (page.evaluate.bind(page))
  const click = (/** @type {string} */ on) => ev((on) => /** @type {HTMLElement} */ (document.querySelector(on)).click(), on)
  if (phone) {
    for (const on of ['#more', '[data-act=comicFolders]', '#comics .choose']) await (click(on), wait(400))
    await click('#comics > .row .main')
    await page.waitForFunction(() => /\d/.test(document.querySelector('#comics .says')?.textContent ?? ''), { timeout: 20000 })
    await wait(500)
    await click('#comics > .row .main')
  }
  await page.waitForFunction(() => /** @type {any} */ (window).cds?.begun && /** @type {any} */ (window).cds.comics?.items.length, { timeout: 30000 })
  await ev(() => {
    const { cds } = /** @type {any} */ (window)
    cds.tutorial.skip()
    document.querySelectorAll('dialog[open]').forEach((d) => /** @type {HTMLDialogElement} */ (d).close())
  })
  const state = () => ev(() => /** @type {any} */ (window).cds.comics.state())
  /** @param {(s: any) => unknown} is @param {boolean} [held] the clock is this tool's */
  async function until(is, held = false) {
    for (const end = Date.now() + 25000; ; await wait(20)) {
      if (held) await ev(() => /** @type {any} */ (window).tick(0))
      const s = await state()
      if (is(s)) return s
      if (Date.now() > end) throw new Error(JSON.stringify(s).slice(0, 900))
    }
  }
  /** Brings one to the front, left open at its page: a volume that was never read has no pages to open to. @param {string} name @returns {Promise<number>} its place */
  async function ready(name) {
    const { title, at } = VOLUMES[name]
    await ev((to) => /** @type {any} */ (window).cds.showCollection(to), name === 'novel' ? 'books' : 'comics')
    await wait(500)
    const find = () => ev((title) => /** @type {any} */ (window).cds.rows.row().findIndex((/** @type {any} */ a) => a.title.startsWith(title)), title)
    let slot = await find()
    for (const end = Date.now() + 20000; slot < 0 && Date.now() < end; slot = await find()) await wait(100)
    assert.ok(slot >= 0, `${title} is not on the shelf`)
    await ev((slot, which) => {
      const { comics, rows } = /** @type {any} */ (window).cds
      comics.setCream(which === 'cream')
      comics.setCovers(rows.row()[slot].volume.series, which === 'hard' ? 'hard' : 'auto')
    }, slot, which)
    await ev((slot) => {
      const { cds } = /** @type {any} */ (window)
      cds.state.goal = slot
      cds.wake()
    }, slot)
    await wait(700)
    await settled(app)
    await ev((slot) => /** @type {any} */ (window).cds.choose(slot), slot)
    await until((s) => s.holds === 'hand' && s.out.phase === 'held')
    await ev(() => /** @type {any} */ (window).cds.comics.open())
    if (name !== 'novel') await until((s) => s.reader?.ready && !s.reader.moves)
    else await until((s) => s.reader && s.reader.openings > 2)
    await ev((at, novel) => {
      const reader = /** @type {any} */ (window).cds.comics.reader()
      if (novel) for (let i = 0; i < at; i++) reader.turn(1)
      else reader.goTo(at)
    }, at, name === 'novel')
    if (name !== 'novel') await until((s) => s.reader.ready && s.reader.sharp && !s.reader.moves && s.reader.page >= at - 1)
    await wait(300)
    await ev(() => /** @type {any} */ (window).cds.comics.reader().close())
    await until((s) => s.holds === 'hand' && s.out.phase === 'held')
    await ev(() => /** @type {any} */ (window).cds.stepBack())
    await until((s) => !s.holds && !s.going)
    await wait(300)
    return slot
  }
  /**
   * The same journey each time, in moments of a sixtieth: taken, turned a little by the hand, opened, and two pages turned.
   * @param {string} name @param {number} slot @param {(moment: string) => Promise<unknown>} each
   */
  async function journey(name, slot, each) {
    // Of its light only what goes from the volume to the reader is looked at: what comes before has the same time in a third of the moments.
    const go = async (/** @type {string} */ moment, /** @type {number} */ times) => { for (let i = 0; i < times; i += what === 'light' && moment !== 'read' ? 3 : 1) await each(moment) }
    await go('shelf', 8)
    await ev((slot) => /** @type {any} */ (window).cds.choose(slot), slot)
    await go('take', 62)
    await until((s) => s.holds === 'hand', true)
    await ev(() => /** @type {any} */ (window).cds.comics.push(-3.4, 0))
    await go('hand', 34)
    await ev(() => /** @type {any} */ (window).cds.comics.open())
    await until((s) => s.out?.phase === 'opening', true)
    for (let i = 0; i < 150; i++) {
      await each('open')
      // Under the reader of pictures it is never quite open: nothing goes on from here.
      const now = await state()
      if (now.out.phase === 'open' || (i > 56 && now.holds === 'reading' && name !== 'novel')) break
    }
    await until((s) => (name === 'novel' ? s.reader : s.reader?.ready && s.reader.sharp), true)
    await wait(300)
    await go('read', 16)
    if (what === 'light') return
    for (let k = 0; k < 2; k++) {
      await ev(() => /** @type {any} */ (window).cds.comics.reader().turn(1))
      await go('turn', 34)
      if (name !== 'novel') await until((s) => s.reader.ready && s.reader.sharp, true)
    }
  }
  const moves = await page.createCDPSession()
  await moves.send('Animation.enable')
  const rate = (/** @type {number} */ playbackRate) => moves.send('Animation.setPlaybackRate', { playbackRate })
  /** The page from the start, with its own time. */
  const again = async () => {
    await rate(1)
    await page.reload()
    await page.waitForFunction(() => /** @type {any} */ (window).cds?.begun && /** @type {any} */ (window).cds.comics?.items.length, { timeout: 30000 })
  }
  const hold = async () => {
    // The controls are not what is looked at, and the glass under them stays for a while once they are gone.
    if (what !== 'cost') await ev(() => { for (const e of document.querySelectorAll('#views, #media, #close-up button, #fresh, #more, #help-button, #surprise, #note, #hint')) /** @type {HTMLElement} */ (e).style.display = 'none' })
    await ev(holdClock)
    // What the style sheet moves waits as well: one that begins between two moments would go on by itself until the next.
    await rate(0)
    await wait(60)
  }
  return { app, page, ev, until, ready, journey, hold, again, state }
}

await mkdir(OUT, { recursive: true })
if (what === 'film' || what === 'stills' || what === 'light') {
  const it = await open(how)
  try {
    const cdp = await it.page.createCDPSession()
    const shot = async (/** @type {string} */ path) => {
      const png = path.endsWith('png')
      const { data } = await cdp.send('Page.captureScreenshot', { format: png ? 'png' : 'jpeg', ...(png ? {} : { quality: 94 }), optimizeForSpeed: true })
      await writeFile(path, Buffer.from(data, 'base64'))
    }
    /** @type {Record<string, number>} */
    const slots = {}
    let held = false
    for (const name of only) {
      if (held) { // its time goes by again, for the next one to be made ready
        await it.again()
      }
      slots[name] = await it.ready(name)
      await it.hold()
      held = true
      const to = join(OUT, what, how, name)
      if (what !== 'light') await mkdir(to, { recursive: true })
      /** The light of each picture, once the cover is over. @type {number[]} */
      const light = []
      /** @type {Record<string, number>} */
      const seen = {}
      let n = 0
      await it.journey(name, slots[name], async (moment) => {
        await it.ev((ms) => /** @type {any} */ (window).tick(ms), (what === 'light' && !['open', 'read'].includes(moment) ? 3 : 1) * 1000 / 60)
        const k = seen[moment] = (seen[moment] ?? 0) + 1
        if (what === 'light') {
          if ((moment !== 'open' || k < 44) && moment !== 'read') return
          const { data } = await cdp.send('Page.captureScreenshot', { format: 'png', optimizeForSpeed: true })
          const { channels } = await sharp(Buffer.from(data, 'base64')).removeAlpha().stats()
          return void light.push(channels.reduce((sum, c) => sum + c.mean / 3, 0))
        }
        if (what === 'film') return shot(join(to, `${String(n++).padStart(4, '0')}.jpg`))
        // The moments where most happens.
        if (/** @type {Record<string, number[]>} */ ({ take: [16, 24, 62], hand: [5, 12, 34], open: [20, 26, 32, 40, 50], read: [16], turn: [8, 12, 34] })[moment]?.includes(k)) await shot(join(to, `${phone ? 'phone-' : ''}${moment}-${String(k).padStart(2, '0')}.png`))
      })
      if (what === 'light') {
        const steps = light.slice(1).map((v, i) => v - light[i])
        const most = steps.reduce((a, b) => (Math.abs(b) > Math.abs(a) ? b : a), 0)
        console.log(`${name}: ${light.length} pictures from the volume to the reader, and from one to the next its light goes by ${most.toFixed(1)} of 255 at most`)
        assert.ok(light.length > 20, `${name}: the reader took over before it was looked at`)
        assert.ok(Math.abs(most) <= 3, `${name}: a jump of light where the reader takes over: ${steps.map((v) => v.toFixed(1)).join(' ')}`)
        continue
      }
      console.log(how, name, JSON.stringify(seen))
    }
    // A novel is asked for the pictures of its pages, today as well, and has none.
    if (it.app.wrong) assert.deepEqual(it.app.wrong.filter((w) => !only.includes('novel') || !w.includes('404')), [])
  } finally {
    await it.app.close()
  }
} else if (what === 'cost' || what === 'same') {
  /** @type {Record<string, Record<string, number[]>>} */
  const all = {}
  const orders = what === 'same' ? ['today', 'soft'] : ['today', 'soft', 'soft', 'today']
  for (const which of orders) {
    const it = await open(which)
    try {
      await it.page.evaluateOnNewDocument(countCard)
      await it.page.evaluateOnNewDocument(() => { const now = performance.now.bind(performance); Object.assign(window, { realNow: now }) })
      await it.again()
      for (const name of only) {
        const slot = await it.ready(name)
        await it.hold()
        if (what === 'same') {
          await it.journey(name, slot, () => it.ev(() => /** @type {any} */ (window).tick(1000 / 60)))
          await it.page.screenshot({ path: /** @type {`${string}.png`} */ (join(OUT, `same-${name}-${which}.png`)) })
        } else {
          await it.journey(name, slot, async (moment) => {
            const ms = await it.ev(() => /** @type {any} */ (window).timed(1000 / 60))
            ;((all[`${name} ${moment}`] ??= {})[which] ??= []).push(ms)
          })
          const has = await it.ev(() => /** @type {any} */ (window).cardHas())
          const heap = Number((await it.page.metrics()).JSHeapUsedSize) / 1e6
          ;((all[`${name} heap MB`] ??= {})[which] ??= []).push(heap)
          for (const k of ['textures', 'shapes', 'targets']) ((all[`${name} ${k} MB`] ??= {})[which] ??= []).push(has[k])
        }
        await it.again()
      }
      if (what === 'cost') console.log(which, await it.ev(() => { const gl = document.createElement('canvas').getContext('webgl2', { powerPreference: 'high-performance' }); const e = gl?.getExtension('WEBGL_debug_renderer_info'); return e && gl?.getParameter(e.UNMASKED_RENDERER_WEBGL) }))
    } finally {
      await it.app.close()
    }
  }
  const at = (/** @type {number[]} */ of, /** @type {number} */ q) => [...of].sort((a, b) => a - b)[Math.floor((of.length - 1) * q)]
  if (what === 'cost') for (const [key, { today, soft }] of Object.entries(all)) {
    console.log(key.padEnd(20), ['today', 'soft'].map((w, i) => { const of = [today, soft][i]; return `${w} ${at(of, 0.5).toFixed(2)}${key.endsWith('MB') ? '' : ` (95%: ${at(of, 0.95).toFixed(2)}, ${of.length})`}` }).join('   '))
  } else for (const name of only) {
    const [a, b] = await Promise.all(['today', 'soft'].map((w) => sharp(join(OUT, `same-${name}-${w}.png`)).removeAlpha().raw().toBuffer()))
    let [differ, most] = [0, 0]
    for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) [differ, most] = [differ + 1, Math.max(most, Math.abs(a[i] - b[i]))]
    console.log(`${name}: ${differ} of ${a.length} values differ, by ${most} at most`)
    if (differ) process.exitCode = 1
  }
}
process.exit()
