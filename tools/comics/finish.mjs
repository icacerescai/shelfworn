// node tools/comics/finish.mjs <stills|film|cost|letter> [today,matte,cloth,spot] [--phone] [--only flat,photo,dark,white,comic,manga]: the study of what
// covers are finished with, in the real app with six made-up volumes (the photograph is of 1910 and in the public domain). SHELFWORN_CARD=integrated
// leaves the fast card alone. The pictures go to dist/finish.
// The photograph is Prokudin-Gorskii-25.jpg of Wikimedia Commons, and goes in dist/finish/src before it is run.
//   stills  each on the shelf and in the hand, and its colour on the screen against its file     film  one turned slowly in the hand
//   cost    how long each picture takes until the card has done it     letter  where the guide's letter stands on a volume
import { Buffer } from 'node:buffer'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { freemem } from 'node:os'
import { join, resolve } from 'node:path'
import process from 'node:process'
import { parseArgs } from 'node:util'
import sharp from 'sharp'
import { drawBooks, nameOf, BOOKS, pageOf } from '../reader/draw.mjs'
import { zipOf } from '../reader/zip.mjs'
import { openApp, wait } from './app.mjs'

const { values, positionals: [what = 'stills', which = 'today,matte,cloth,spot'] } = parseArgs({ allowPositionals: true, options: { phone: { type: 'boolean' }, only: { type: 'string' } } })
const OUT = resolve('dist/finish')
const phone = Boolean(values.phone)
/** @type {Record<string, { title: string, author?: string }>} */
const VOLUMES = {
  flat: { title: 'Loudmouth', author: 'Vera Quill' }, photo: { title: 'The Long Bridge', author: 'Tomas Reed' }, dark: { title: 'Night Shift', author: 'Ines Marlow' },
  white: { title: 'White Goods', author: 'Paul Ash' }, comic: { title: 'Bolt and Biscuit' }, manga: { title: 'The Lamp at Kilometre Nine' }
}
const only = values.only?.split(',') ?? Object.keys(VOLUMES)
const [W, H] = [1200, 1840]
const words = (/** @type {string[]} */ lines, /** @type {number} */ x, /** @type {number} */ y, /** @type {number} */ size, /** @type {string} */ fill, face = 'Arial Black', gap = 0.98, anchor = 'start') => lines.map((l, i) => `<text x="${x}" y="${y + i * size * gap}" font-family="${face}" font-weight="900" font-size="${size}" fill="${fill}" text-anchor="${anchor}">${l}</text>`).join('')
const svg = (/** @type {string} */ inside) => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">${inside}</svg>`)

/** The covers, as files. */
async function drawCovers() {
  const pages = resolve('dist/reader/pages')
  await drawBooks(pages)
  const photo = await sharp(join(OUT, 'src/Prokudin-Gorskii-25.jpg')).resize(W, H, { fit: 'cover', position: 'left' }).toBuffer()
  const book = (/** @type {string} */ id) => sharp(Buffer.from(pageOf(/** @type {typeof BOOKS[number]} */ (BOOKS.find((b) => b.id === id)), 0).svg)).png().toBuffer()
  return {
    flat: await sharp(svg(`<rect width="${W}" height="${H}" fill="#d8232a"/>${words(['LOUD', 'MOUTH'], 90, 420, 236, '#fff')}<circle cx="600" cy="1120" r="300" fill="#111"/><circle cx="600" cy="1120" r="190" fill="#ffd21f"/>${words(['VERA QUILL'], 90, 1700, 100, '#fff', 'Arial')}`)).png().toBuffer(),
    photo: await sharp(photo).composite([{ input: svg(`${words(['THE LONG', 'BRIDGE'], 1110, 230, 150, '#7a1d12', 'Georgia', 1.05, 'end')}${words(['TOMAS REED'], 1110, 1740, 84, '#fff', 'Georgia', 1, 'end')}`) }]).png().toBuffer(),
    dark: await sharp(svg(`<rect width="${W}" height="${H}" fill="#101420"/>${Array.from({ length: 9 }, (_, i) => `<path d="M${90 + i * 128} 760 q64 -120 0 -240" stroke="#2f6f9a" stroke-width="${6 + (i % 3) * 5}" fill="none"/>`).join('')}<ellipse cx="600" cy="1050" rx="330" ry="140" fill="#e8743b"/><path d="M880 1050 l190 -130 v260z" fill="#e8743b"/><circle cx="400" cy="1020" r="24" fill="#101420"/>${words(['NIGHT', 'SHIFT'], 90, 300, 210, '#e9e2cf', 'Georgia')}${words(['INES MARLOW'], 90, 1700, 84, '#e9e2cf', 'Georgia')}`)).png().toBuffer(),
    white: await sharp(svg(`<rect width="${W}" height="${H}" fill="#f7f6f2"/><rect x="330" y="620" width="540" height="760" rx="36" fill="none" stroke="#15161a" stroke-width="14"/><circle cx="600" cy="1050" r="190" fill="none" stroke="#15161a" stroke-width="14"/><circle cx="600" cy="1050" r="120" fill="#1f6fd1"/><circle cx="430" cy="710" r="26" fill="#15161a"/>${words(['White', 'Goods'], 90, 280, 190, '#15161a', 'Georgia')}${words(['Paul Ash'], 90, 1690, 90, '#15161a', 'Georgia')}`)).png().toBuffer(),
    comic: await book('comic'), manga: await book('manga')
  }
}
async function makeShelf() {
  const to = join(OUT, 'shelf')
  const covers = await drawCovers()
  await mkdir(join(OUT, 'covers'), { recursive: true })
  for (const [name, file] of Object.entries(covers)) await writeFile(join(OUT, 'covers', `${name}.png`), file)
  const pages = resolve('dist/reader/pages')
  for (const folder of ['Comics', 'Manga', 'Novels']) await mkdir(join(to, folder), { recursive: true })
  for (const [like, folder, count] of /** @type {[string, string, number][]} */ ([['comic', 'Comics', 32], ['manga', 'Manga', 200]])) {
    const own = /** @type {typeof BOOKS[number]} */ (BOOKS.find((b) => b.id === like)).pages
    const rest = await Promise.all(Array.from({ length: count - 1 }, async (_, i) => /** @type {[string, Buffer]} */ ([`${String(i + 2).padStart(3, '0')}.webp`, await readFile(join(pages, nameOf(like, 1 + (i % (own - 1)))))])))
    await writeFile(join(to, folder, `${VOLUMES[like].title} 01.cbz`), zipOf([['001.png', covers[/** @type {'comic'} */ (like)]], ...rest]))
  }
  const text = (/** @type {string} */ s) => Buffer.from(s)
  for (const name of /** @type {const} */ (['flat', 'photo', 'dark', 'white'])) {
    const { title, author } = VOLUMES[name]
    const chapter = text(`<html xmlns="http://www.w3.org/1999/xhtml"><head><title>1</title></head><body><h2>1</h2>${'<p>Nothing happened that day, and it took until the evening for anybody to notice.</p>'.repeat(60)}</body></html>`)
    const opf = text(`<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="i"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="i">made-up-${name}</dc:identifier><dc:title>${title}</dc:title><dc:creator>${author}</dc:creator><dc:language>en</dc:language></metadata><manifest><item id="cover" href="cover.png" media-type="image/png" properties="cover-image"/><item id="c1" href="c1.xhtml" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="c1"/></spine></package>`)
    await writeFile(join(to, 'Novels', `${title}.epub`), zipOf([['mimetype', text('application/epub+zip')], ['META-INF/container.xml', text('<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>')], ['content.opf', opf], ['cover.png', covers[name]], ['c1.xhtml', chapter]]))
  }
  return to
}

/** @param {string} folder @param {string} finish @param {string} [more] */
async function open(folder, finish, more = `sharp=${process.env.SHARP ?? 1}`) {
  while (freemem() < 1.5e9) await (console.log('waiting: less than 1.5 GB free'), wait(5000))
  const gpu = process.env.SHELFWORN_CARD === 'integrated' ? 'integrated' : true
  const size = phone ? { width: 393, height: 851, scale: 2 } : { width: 1440, height: 900 }
  const app = await openApp({ phone, discs: 2, gpu, folders: [folder], query: `${more}${finish === 'today' ? '' : `&finish=${finish}`}`, ...size })
  const { page } = app
  const ev = /** @type {typeof page.evaluate} */ (page.evaluate.bind(page))
  if (phone) {
    const click = (/** @type {string} */ on) => ev((on) => /** @type {HTMLElement} */ (document.querySelector(on)).click(), on)
    for (const on of ['#more', '[data-act=comicFolders]', '#comics .choose']) await (click(on), wait(600))
    await page.waitForFunction(() => !(/** @type {HTMLButtonElement} */ (document.querySelector('#comics > .row .main')).disabled), { timeout: 20000 })
    await click('#comics > .row .main')
    await page.waitForFunction(() => /\d/.test(document.querySelector('#comics .says')?.textContent ?? ''), { timeout: 20000 })
    await wait(500)
    await click('#comics > .row .main')
  }
  await page.waitForFunction(() => /** @type {any} */ (window).cds?.begun && /** @type {any} */ (window).cds.comics?.items.length, { timeout: 60000 })
  await ev((hide) => {
    /** @type {any} */ (window).cds.tutorial.skip()
    document.querySelectorAll('dialog[open]').forEach((d) => /** @type {HTMLDialogElement} */ (d).close())
    if (hide) for (const e of document.querySelectorAll('body > :not(#stage)')) if (e instanceof HTMLElement && !e.querySelector('#stage')) e.style.display = 'none'
  }, what !== 'letter')
  /** @param {(s: any) => unknown} is */
  const until = async (is) => {
    for (const end = Date.now() + 40000; ; await wait(40)) {
      const s = await ev(() => /** @type {any} */ (window).cds.comics.state())
      if (is(s)) return
      if (Date.now() > end) throw new Error(JSON.stringify(s).slice(0, 600))
    }
  }
  /** Brings one to the front of the shelf. A novel in cloth is bound in boards, as they are. @param {string} name @returns {Promise<number>} */
  async function show(name) {
    await ev((to) => /** @type {any} */ (window).cds.showCollection(to), name === 'comic' || name === 'manga' ? 'comics' : 'books')
    await page.waitForFunction((/** @type {string} */ title) => /** @type {any} */ (window).cds.rows.row().some((/** @type {any} */ a) => a.title.startsWith(title)), { timeout: 20000 }, VOLUMES[name].title)
    const slot = await ev((title, boards) => {
      const { cds } = /** @type {any} */ (window)
      const slot = cds.rows.row().findIndex((/** @type {any} */ a) => a.title.startsWith(title))
      cds.comics.setCovers(cds.rows.row()[slot].volume.series, boards ? 'hard' : 'auto')
      cds.state.goal = slot
      cds.wake()
      return slot
    }, VOLUMES[name].title, finish === 'cloth' && name !== 'comic' && name !== 'manga')
    await wait(1500)
    await page.waitForFunction(() => { const { cds } = /** @type {any} */ (window); return cds.state.scroll === cds.state.goal && cds.shown() }, { timeout: 60000 })
    await wait(500)
    return slot
  }
  async function take(/** @type {number} */ slot) {
    await ev((slot) => /** @type {any} */ (window).cds.choose(slot), slot)
    await until((s) => s.holds === 'hand' && s.out.phase === 'held' && s.out.wears)
    await wait(2200)
  }
  const back = async () => {
    await ev(() => /** @type {any} */ (window).cds.stepBack())
    await until((s) => !s.holds && !s.going)
  }
  /** Where the middle nine tenths of a cover are in the picture. */
  const corners = () => ev(() => {
    const { cds } = /** @type {any} */ (window)
    const p = cds.placed().find((/** @type {any} */ a) => a.book?.out) ?? cds.placed()[cds.slots().indexOf(Math.round(cds.state.goal))]
    const { x, y } = p.book.box.max
    const [k, kUp] = [p.scale.x, p.scale.y]
    const plane = cds.stage.planeOf(p, { at: [0, 0, 0.63], right: [k, 0, 0], up: [0, kUp, 0] })
    const { from, right, up } = plane
    return [[-0.9, 0.9], [0.9, 0.9], [0.9, -0.9], [-0.9, -0.9]].map(([u, v]) => { const w = from.z + right.z * u * x + up.z * v * y; return [(from.x + right.x * u * x + up.x * v * y) / w, (from.y + right.y * u * x + up.y * v * y) / w] })
  })
  return { app, page, ev, show, take, back, until, corners }
}

/** How a volume is held: as it comes to the hand, turned to the lamp, and to its spine. The hand moves it, so none leans back by itself. @type {[string, number, number][]} */
const HELD = [['hand', NaN, 0], ['lit', -0.62, 0.34], ['edge', 1.0, 0.24]]

/** Runs in the page: from here on it draws only when it is told to, and says how long it was until the card had done it. */
function holdClock() {
  const w = /** @type {any} */ (window)
  const real = performance.now.bind(performance)
  let now = real()
  /** @type {Map<number, FrameRequestCallback>} */
  let queue = new Map()
  let last = 1e6
  performance.now = () => now
  window.requestAnimationFrame = (act) => (queue.set(++last, act), last)
  window.cancelAnimationFrame = (id) => void queue.delete(id)
  const one = new Uint8Array(4)
  const gl = /** @type {HTMLCanvasElement} */ (document.getElementById('stage')).getContext('webgl2')
  w.timed = () => {
    const began = real()
    now += 1000 / 60
    const all = queue
    queue = new Map()
    for (const act of all.values()) act(now)
    gl?.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, one)
    return real() - began
  }
}
const middle = (/** @type {number[]} */ of) => [...of].sort((a, b) => a - b)[of.length >> 1]

const folder = await makeShelf()
if (what === 'stills') {
  /** @type {any[]} */
  const told = []
  for (const finish of which.split(',')) {
    const it = await open(folder, finish)
    try {
      const to = join(OUT, phone ? 'stills-phone' : 'stills', finish)
      await mkdir(to, { recursive: true })
      const shot = async (/** @type {string} */ name) => it.page.screenshot({ path: /** @type {`${string}.png`} */ (join(to, `${name}.png`)) })
      for (const name of only) {
        const slot = await it.show(name)
        await shot(`${name}-shelf`)
        told.push({ finish, name, where: 'shelf', corners: await it.corners() })
        await it.take(slot)
        for (const [as, yaw, pitch] of HELD) {
          if (!Number.isNaN(yaw)) {
            await it.ev((yaw, pitch, rtl) => { const { cds } = /** @type {any} */ (window); cds.comics.hold(true); cds.comics.facing({ yaw: rtl ? -yaw : yaw, pitch }); cds.wake() }, yaw, pitch, name === 'manga')
            await it.until((s) => Math.abs(s.out.pitch - pitch) < 0.01)
            await wait(350)
          }
          await shot(`${name}-${as}`)
          told.push({ finish, name, where: as, corners: await it.corners() })
        }
        await it.ev(() => /** @type {any} */ (window).cds.comics.hold(false))
        await it.back()
      }
      if (it.app.wrong.length) console.log(finish, 'the page said', it.app.wrong.slice(0, 3).map((w) => w.slice(0, 700)))
    } finally {
      await it.app.close()
    }
    await writeFile(join(OUT, `told${phone ? '-phone' : ''}-${which}.json`), JSON.stringify(told))
    console.log(finish, 'done')
  }
}
if (what === 'film') {
  const [finish] = which.split(',')
  const it = await open(folder, finish)
  try {
    const to = join(OUT, 'film', finish)
    await mkdir(to, { recursive: true })
    await it.take(await it.show(only[0]))
    await it.ev(() => /** @type {any} */ (window).cds.comics.hold(true))
    // To the lamp, round by the spine to the back, and home by the pages: ten seconds.
    for (let i = 0; i < 300; i++) {
      const t = i / 300
      await it.ev((yaw, pitch) => { const { cds } = /** @type {any} */ (window); cds.comics.facing({ yaw, pitch }); cds.wake() }, 2 * Math.PI * (t - Math.sin(2 * Math.PI * t) / (2 * Math.PI) * 0.55), 0.22 * Math.sin(2 * Math.PI * t))
      await it.ev(() => new Promise((then) => requestAnimationFrame(() => requestAnimationFrame(then))))
      await it.page.screenshot({ path: /** @type {`${string}.jpeg`} */ (join(to, `${String(i).padStart(4, '0')}.jpeg`)), quality: 95, clip: { x: 360, y: 60, width: 720, height: 720 } })
    }
  } finally {
    await it.app.close()
  }
}
if (what === 'cost') {
  const list = which.split(',')
  /** @type {Record<string, Record<string, number[]>>} */
  const all = {}
  for (const finish of [...list, ...[...list].reverse()]) {
    const it = await open(folder, finish)
    try {
      const slot = await it.show(only[0])
      await it.ev(holdClock)
      const run = async (/** @type {string} */ where, /** @type {boolean} */ held) => {
        const ms = await it.ev((held, slot) => {
          const { cds, timed } = /** @type {any} */ (window)
          const took = []
          for (let i = 0; i < 150; i++) {
            if (held) cds.comics.facing({ yaw: 0.5 * Math.sin(i / 20), pitch: 0.1 })
            else cds.state.goal = slot + (i % 60 < 30 ? 0 : 1)
            cds.wake()
            took.push(timed())
          }
          return took.slice(30)
        }, held, slot)
        ;(all[where] ??= {})[finish] ??= []
        all[where][finish].push(middle(ms))
      }
      await run('shelf', false)
      await it.ev((slot) => { const { cds, timed } = /** @type {any} */ (window); cds.state.goal = slot; for (let i = 0; i < 90; i++) { cds.wake(); timed() } cds.choose(slot) }, slot)
      for (let i = 0; i < 12; i++) {
        await it.ev(() => { const { cds, timed } = /** @type {any} */ (window); for (let i = 0; i < 12; i++) { cds.wake(); timed() } })
        await wait(150)
      }
      await it.until((s) => s.holds === 'hand' && s.out.wears)
      await it.ev(() => /** @type {any} */ (window).cds.comics.hold(true))
      await run('hand', true)
      if (it.app.wrong.length) console.log(finish, it.app.wrong[0].slice(0, 500))
    } finally {
      await it.app.close()
    }
  }
  for (const [where, by] of Object.entries(all)) console.log(phone ? 'phone' : 'pc', only[0], where, Object.entries(by).map(([finish, ms]) => `${finish} ${ms.map((m) => m.toFixed(2)).join(' / ')}`).join('   '))
}
if (what === 'letter') {
  const it = await open(folder, which.split(',')[0])
  try {
    await it.ev(() => { const { cds } = /** @type {any} */ (window); cds.guides.on = true; cds.wake() })
    await mkdir(join(OUT, 'letter'), { recursive: true })
    for (const name of only) {
      await it.show(name)
      await wait(1500)
      console.log(name, JSON.stringify(await it.ev(() => [...document.querySelectorAll('#guides span')].map((e) => { const { x, y, width, height } = e.getBoundingClientRect(); return [e.textContent, e.className, ...[x, y, width, height].map(Math.round)] }))), 'the cover', JSON.stringify((await it.corners()).map((p) => p.map(Math.round))))
      await it.page.screenshot({ path: /** @type {`${string}.png`} */ (join(OUT, 'letter', `${phone ? 'phone' : 'pc'}-${name}.png`)) })
    }
  } finally {
    await it.app.close()
  }
}
