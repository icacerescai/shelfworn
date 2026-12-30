// What a cover shows is what was printed on it. Made-up volumes in the real app, on the shelf and in the hand: how far each
// colour of a cover is from that of its file, whether its white is white and its black black, whether its back and its spine
// are of its colours, how deep its grain is seen from near, and that on a shelf that moves there is none to shimmer.
//
//   node tools/comics/print.mjs [--phone] [--only flat,view,dark,white,comic,manga] [--shots] [--photo <file>] [--gpu | --card integrated]
//   --shots: the pictures, in shots/print; --photo: a photograph of yours on the cover of the second
import assert from 'node:assert/strict'
import { Buffer } from 'node:buffer'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import process from 'node:process'
import { parseArgs } from 'node:util'
import sharp from 'sharp'
import { drawBooks, nameOf, BOOKS, pageOf } from '../reader/draw.mjs'
import { zipOf } from '../reader/zip.mjs'
import { openApp, wait } from './app.mjs'

const { values } = parseArgs({ options: { phone: { type: 'boolean' }, only: { type: 'string' }, shots: { type: 'boolean' }, photo: { type: 'string' }, gpu: { type: 'boolean' }, card: { type: 'string' } } })
const phone = Boolean(values.phone)
/** @type {Record<string, { title: string, author?: string }>} */
const VOLUMES = {
  flat: { title: 'Loudmouth', author: 'Vera Quill' }, view: { title: 'The Long Bridge', author: 'Tomas Reed' }, dark: { title: 'Night Shift', author: 'Ines Marlow' },
  white: { title: 'White Goods', author: 'Paul Ash' }, comic: { title: 'Bolt and Biscuit' }, manga: { title: 'The Lamp at Kilometre Nine' }
}
// The rest are for whoever changes the colours: these have the white, the black, the most colours, and a spine on either side.
const only = values.only?.split(',') ?? ['dark', 'white', 'manga']
const [W, H] = [1200, 1840]
const words = (/** @type {string[]} */ lines, /** @type {number} */ x, /** @type {number} */ y, /** @type {number} */ size, /** @type {string} */ fill, face = 'Arial Black', gap = 0.98, anchor = 'start') => lines.map((l, i) => `<text x="${x}" y="${y + i * size * gap}" font-family="${face}" font-weight="900" font-size="${size}" fill="${fill}" text-anchor="${anchor}">${l}</text>`).join('')
const svg = (/** @type {string} */ inside) => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">${inside}</svg>`)

/** The covers, as files. */
async function drawCovers() {
  const pages = resolve('dist/reader/pages')
  await drawBooks(pages)
  // Without a photograph, what is hard in one: a sky that goes slowly from one colour to another, and small things of many.
  const photo = await (values.photo ? sharp(values.photo).resize(W, H, { fit: 'cover', position: 'left' }) : sharp(svg(`<defs><linearGradient id="a" x2="0" y2="1"><stop offset="0" stop-color="#6fa3c8"/><stop offset=".55" stop-color="#e9d9bd"/><stop offset="1" stop-color="#d99a6c"/></linearGradient><filter id="n" x="0" y="0" width="1" height="1"><feTurbulence type="fractalNoise" baseFrequency=".02 .05" numOctaves="4" seed="7"/><feColorMatrix values="0.9 0 0 0 -.1 0 .9 0 0 -.02 0 0 .7 0 -.12 0 0 0 0 1"/></filter></defs><rect width="${W}" height="${H}" fill="url(#a)"/><rect y="1150" width="${W}" height="690" filter="url(#n)"/>`))).png().toBuffer()
  const book = (/** @type {string} */ id) => sharp(Buffer.from(pageOf(/** @type {typeof BOOKS[number]} */ (BOOKS.find((b) => b.id === id)), 0).svg)).png().toBuffer()
  return {
    flat: await sharp(svg(`<rect width="${W}" height="${H}" fill="#d8232a"/>${words(['LOUD', 'MOUTH'], 90, 420, 236, '#fff')}<circle cx="600" cy="1120" r="300" fill="#111"/><circle cx="600" cy="1120" r="190" fill="#ffd21f"/>${words(['VERA QUILL'], 90, 1700, 100, '#fff', 'Arial')}`)).png().toBuffer(),
    view: await sharp(photo).composite([{ input: svg(`${words(['THE LONG', 'BRIDGE'], 1110, 230, 150, '#7a1d12', 'Georgia', 1.05, 'end')}${words(['TOMAS REED'], 1110, 1740, 84, '#fff', 'Georgia', 1, 'end')}`) }]).png().toBuffer(),
    dark: await sharp(svg(`<rect width="${W}" height="${H}" fill="#101420"/>${Array.from({ length: 9 }, (_, i) => `<path d="M${90 + i * 128} 760 q64 -120 0 -240" stroke="#2f6f9a" stroke-width="${6 + (i % 3) * 5}" fill="none"/>`).join('')}<ellipse cx="600" cy="1050" rx="330" ry="140" fill="#e8743b"/><path d="M880 1050 l190 -130 v260z" fill="#e8743b"/><circle cx="400" cy="1020" r="24" fill="#101420"/>${words(['NIGHT', 'SHIFT'], 90, 300, 210, '#e9e2cf', 'Georgia')}${words(['INES MARLOW'], 90, 1700, 84, '#e9e2cf', 'Georgia')}`)).png().toBuffer(),
    white: await sharp(svg(`<rect width="${W}" height="${H}" fill="#f7f6f2"/><rect x="330" y="620" width="540" height="760" rx="36" fill="none" stroke="#15161a" stroke-width="14"/><circle cx="600" cy="1050" r="190" fill="none" stroke="#15161a" stroke-width="14"/><circle cx="600" cy="1050" r="120" fill="#1f6fd1"/><circle cx="430" cy="710" r="26" fill="#15161a"/>${words(['White', 'Goods'], 90, 280, 190, '#15161a', 'Georgia')}${words(['Paul Ash'], 90, 1690, 90, '#15161a', 'Georgia')}`)).png().toBuffer(),
    comic: await book('comic'), manga: await book('manga')
  }
}
/** @param {string} to @param {Awaited<ReturnType<typeof drawCovers>>} covers */
async function makeShelf(to, covers) {
  const pages = resolve('dist/reader/pages')
  for (const folder of ['Comics', 'Manga', 'Novels']) await mkdir(join(to, folder), { recursive: true })
  for (const [like, folder, count] of /** @type {[string, string, number][]} */ ([['comic', 'Comics', 32], ['manga', 'Manga', 200]])) {
    const own = /** @type {typeof BOOKS[number]} */ (BOOKS.find((b) => b.id === like)).pages
    const rest = await Promise.all(Array.from({ length: count - 1 }, async (_, i) => /** @type {[string, Buffer]} */ ([`${String(i + 2).padStart(3, '0')}.webp`, await readFile(join(pages, nameOf(like, 1 + (i % (own - 1)))))])))
    await writeFile(join(to, folder, `${VOLUMES[like].title} 01.cbz`), zipOf([['001.png', covers[/** @type {'comic'} */ (like)]], ...rest]))
  }
  const text = (/** @type {string} */ s) => Buffer.from(s)
  for (const name of /** @type {const} */ (['flat', 'view', 'dark', 'white'])) {
    const { title, author } = VOLUMES[name]
    const chapter = text(`<html xmlns="http://www.w3.org/1999/xhtml"><head><title>1</title></head><body><h2>1</h2>${'<p>Nothing happened that day, and it took until the evening for anybody to notice.</p>'.repeat(60)}</body></html>`)
    const opf = text(`<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="i"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="i">made-up-${name}</dc:identifier><dc:title>${title}</dc:title><dc:creator>${author}</dc:creator><dc:language>en</dc:language></metadata><manifest><item id="cover" href="cover.png" media-type="image/png" properties="cover-image"/><item id="c1" href="c1.xhtml" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="c1"/></spine></package>`)
    await writeFile(join(to, 'Novels', `${title}.epub`), zipOf([['mimetype', text('application/epub+zip')], ['META-INF/container.xml', text('<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>')], ['content.opf', opf], ['cover.png', covers[name]], ['c1.xhtml', chapter]]))
  }
}

const lin = Float64Array.from({ length: 256 }, (_, v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4))
const shown = (/** @type {number} */ v) => 255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055)
/** A colour of light, as an eye tells it from others. @param {number[]} of @returns {[number, number, number]} */
function lab([r, g, b]) {
  const f = (/** @type {number} */ t) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116)
  const [x, y, z] = [f((0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.9505), f(0.2126 * r + 0.7152 * g + 0.0722 * b), f((0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.089)]
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)]
}
const apart = (/** @type {number[]} */ a, /** @type {number[]} */ b) => Math.hypot(...lab(a).map((v, i) => v - lab(b)[i]))
const chroma = (/** @type {number[]} */ of) => Math.hypot(lab(of)[1], lab(of)[2])
const mean = (/** @type {number[]} */ of) => of.reduce((a, b) => a + b, 0) / of.length
const part = (/** @type {number[]} */ of, /** @type {number} */ at) => [...of].sort((a, b) => a - b)[Math.min(of.length - 1, Math.floor(of.length * at))]
const spread = (/** @type {number[]} */ of) => { const m = mean(of); return Math.sqrt(mean(of.map((v) => (v - m) ** 2))) }

/** @typedef {{ data: Buffer, width: number, height: number }} Picture */
/** @param {Buffer | Uint8Array} file @returns {Promise<Picture>} */
const read = async (file) => { const { data, info } = await sharp(file).removeAlpha().toColourspace('srgb').raw().toBuffer({ resolveWithObject: true }); return { data, width: info.width, height: info.height } }
/** The point of a picture there, as light. @param {Picture} of @param {number} x @param {number} y */
const point = ({ data, width, height }, x, y) => { const i = 3 * (Math.max(0, Math.min(height - 1, Math.floor(y))) * width + Math.max(0, Math.min(width - 1, Math.floor(x)))); return [lin[data[i]], lin[data[i + 1]], lin[data[i + 2]]] }

/** A cover, in so many pieces across and down, each of so many points: its edges are left out, and what is on its spine's side, where it folds. */
const [ACROSS, DOWN, EACH] = [16, 24, 6]
const spot = (/** @type {number} */ i, /** @type {number} */ of) => 0.07 + (0.88 * i) / of
/** @param {(u: number, v: number) => number[] | null} at @returns {{ light: number[], rough: number }[]} each piece: its light, and how much its points differ, in steps of the screen */
function pieces(at) {
  return Array.from({ length: ACROSS * DOWN }, (_, n) => {
    const all = Array.from({ length: EACH * EACH }, (_, m) => at(spot((n % ACROSS) + ((m % EACH) + 0.5) / EACH, ACROSS), spot(Math.floor(n / ACROSS) + (Math.floor(m / EACH) + 0.5) / EACH, DOWN)))
    const seen = /** @type {number[][]} */ (all.filter(Boolean))
    if (seen.length < all.length) return { light: [], rough: 0 }
    return { light: [0, 1, 2].map((k) => mean(seen.map((c) => c[k]))), rough: Math.max(...[0, 1, 2].map((k) => spread(seen.map((c) => shown(c[k]))))) }
  })
}

const root = await mkdtemp(join(tmpdir(), 'shelfworn-print-'))
const shots = resolve('shots/print')
if (values.shots) await mkdir(shots, { recursive: true })
const covers = await drawCovers()
await makeShelf(root, covers)
const app = await openApp({ phone, discs: 2, gpu: values.card === 'integrated' ? 'integrated' : Boolean(values.gpu), folders: [root], query: 'sharp=1', ...(phone ? { width: 393, height: 851, scale: 2 } : { width: 1440, height: 900 }) })
const { page } = app
const ev = /** @type {typeof page.evaluate} */ (page.evaluate.bind(page))
/** @type {string[]} */
const wrong = []
const says = (/** @type {boolean} */ right, /** @type {string} */ text) => { console.log(`${right ? 'ok ' : 'NO '} ${text}`); if (!right) wrong.push(text) }

/** @param {(s: any) => unknown} is */
async function until(is) {
  for (const end = Date.now() + 40000; ; await wait(40)) {
    const s = await ev(() => /** @type {any} */ (window).cds.comics.state())
    if (is(s)) return
    if (Date.now() > end) throw new Error(JSON.stringify(s).slice(0, 600))
  }
}
/** Brings one to the front of the shelf. @param {string} name @returns {Promise<number>} */
async function show(name) {
  await ev((to) => /** @type {any} */ (window).cds.showCollection(to), name === 'comic' || name === 'manga' ? 'comics' : 'books')
  await page.waitForFunction((/** @type {string} */ title) => /** @type {any} */ (window).cds.rows.row().some((/** @type {any} */ a) => a.title.startsWith(title)), { timeout: 20000 }, VOLUMES[name].title)
  const slot = await ev((title) => {
    const { cds } = /** @type {any} */ (window)
    const slot = cds.rows.row().findIndex((/** @type {any} */ a) => a.title.startsWith(title))
    cds.state.goal = slot
    cds.wake()
    return slot
  }, VOLUMES[name].title)
  await page.waitForFunction(() => { const { cds } = /** @type {any} */ (window); return cds.state.scroll === cds.state.goal && cds.shown() }, { timeout: 60000 })
  await wait(400)
  return slot
}
/** The one in front, or in the hand: where its front is in the picture, and which of its points nothing covers. @param {number} slot */
const lies = (slot) => ev((slot, across, down) => {
  const { cds } = /** @type {any} */ (window)
  const all = cds.placed()
  const out = all.find((/** @type {any} */ a) => a.book?.out)
  const p = out ?? all[cds.slots().indexOf(slot)]
  const { x, y } = p.book.box.max
  const [k, kUp] = [p.scale?.x ?? 1, p.scale?.y ?? 1]
  const { from, right, up } = cds.stage.planeOf(p, { at: [0, 0, 0.63], right: [k, 0, 0], up: [0, kUp, 0] })
  const at = (/** @type {number} */ u, /** @type {number} */ v) => { const [a, b] = [(u * 2 - 1) * x, (1 - v * 2) * y]; const w = from.z + right.z * a + up.z * b; return [(from.x + right.x * a + up.x * b) / w, (from.y + right.y * a + up.y * b) / w] }
  const i = all.indexOf(p)
  // A little more of it than is looked at.
  const free = Array.from({ length: across * down }, (_, n) => out ? true : [[0, 0], [1, 0], [0, 1], [1, 1]].every(([a, b]) => { const q = at(0.07 + (0.88 * ((n % across) + a)) / across, 0.07 + (0.88 * (Math.floor(n / across) + b)) / down); return cds.stage.pick(all, ...q) === i }))
  return { from: [from.x, from.y, from.z], right: [right.x * x, right.y * x, right.z * x], up: [up.x * y, up.y * y, up.z * y], free }
}, slot, ACROSS, DOWN)
/** @param {string} name @param {number} slot */
async function seen(name, slot) {
  const { from, right, up, free } = await lies(slot)
  const file = Buffer.from(await page.screenshot({ type: 'png' }))
  if (values.shots) await writeFile(join(shots, `${phone ? 'phone-' : ''}${name}.png`), file)
  const picture = await read(file)
  const scale = picture.width / (phone ? 393 : 1440)
  return pieces((u, v) => {
    if (!free[Math.min(DOWN - 1, Math.floor(((v - 0.07) / 0.88) * DOWN)) * ACROSS + Math.min(ACROSS - 1, Math.floor(((u - 0.07) / 0.88) * ACROSS))]) return null
    const [a, b] = [u * 2 - 1, 1 - v * 2]
    const w = from[2] + right[2] * a + up[2] * b
    return point(picture, ((from[0] + right[0] * a + up[0] * b) / w) * scale, ((from[1] + right[1] * a + up[1] * b) / w) * scale)
  })
}
/** A small piece of the picture in the middle of the page: of what is held, whichever way it is turned. @param {string} name */
async function middle(name) {
  const file = Buffer.from(await page.screenshot({ type: 'png' }))
  if (values.shots) await writeFile(join(shots, `${phone ? 'phone-' : ''}${name}.png`), file)
  return read(file)
}
const rgb = (/** @type {number[]} */ of) => of.map((v) => Math.round(shown(v))).join(' ')

try {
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
  await ev(() => {
    /** @type {any} */ (window).cds.tutorial.skip()
    document.querySelectorAll('dialog[open]').forEach((d) => /** @type {HTMLDialogElement} */ (d).close())
    for (const e of document.querySelectorAll('body > :not(#stage)')) if (e instanceof HTMLElement && !e.querySelector('#stage')) e.style.display = 'none'
  })
  for (const name of only) {
    // As small as it is on the page, or what is thinner than a piece's points would be missed.
    const print = await read(await sharp(covers[/** @type {'flat'} */ (name)]).resize(300, 460, { fit: 'fill' }).png().toBuffer())
    const file = pieces((u, v) => point(print, u * print.width, v * print.height))
    const light = (/** @type {number[]} */ c) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]
    // What is one colour all over it: there its white, its black, and its grain are to be seen.
    // Nor is it beside anything else, which would come into it.
    const alone = (/** @type {number} */ i) => [-ACROSS - 1, -ACROSS, -ACROSS + 1, -1, 0, 1, ACROSS - 1, ACROSS, ACROSS + 1].every((d) => { const at = file[i + d]; return at && Math.abs((i % ACROSS) - ((i + d) % ACROSS)) < 2 && at.rough < 0.6 && apart(at.light, file[i].light) < 1 })
    const plain = file.map((p, i) => ({ i, light: light(p.light) })).filter((p) => alone(p.i))
    /** @param {string} where @param {Awaited<ReturnType<typeof seen>>} now @param {{ off: number, most: number, rough: [number, number] }} may */
    const tell = (where, now, may) => {
      const there = file.map((_, i) => i).filter((i) => now[i].light.length)
      const off = there.map((i) => apart(now[i].light, file[i].light))
      const all = (/** @type {{ light: number[] }[]} */ of) => [0, 1, 2].map((k) => mean(there.map((i) => of[i].light[k])))
      const own = plain.filter((p) => now[p.i].light.length)
      const [pale, deep] = [own.reduce((a, b) => (b.light > a.light ? b : a), own[0]), own.reduce((a, b) => (b.light < a.light ? b : a), own[0])]
      const rough = own.length ? part(own.map((p) => now[p.i].rough), 0.5) : 0
      const [a, b] = [part(off, 0.5), part(off, 0.9)]
      says(a <= may.off && b <= may.most && (own.length < 20 || (rough >= may.rough[0] && rough <= may.rough[1])), `${name}, ${where}: ${a.toFixed(1)} from its file, and nine tenths of it within ${b.toFixed(1)}; ${Math.round((100 * chroma(all(now))) / Math.max(1, chroma(all(file))))} % of its colour${own.length ? `; palest ${rgb(now[pale.i].light)} for ${rgb(file[pale.i].light)}, deepest ${rgb(now[deep.i].light)} for ${rgb(file[deep.i].light)}; grain ${rough.toFixed(2)}` : ''}; ${there.length} of ${file.length} pieces in sight`)
    }
    const slot = await show(name)
    tell('on the shelf', await seen(`${name}-shelf`, slot), { off: 6, most: 9, rough: [0, 1.2] })
    // The shelf goes on by a fifth of a volume at a time: nothing on it may come and go.
    /** @type {number[]} */
    const rough = []
    // Each picture stands still until it is taken.
    await ev(() => {
      const w = /** @type {any} */ (window)
      const [real, waiting] = [w.requestAnimationFrame, /** @type {FrameRequestCallback[]} */ ([])]
      w.requestAnimationFrame = (/** @type {FrameRequestCallback} */ act) => waiting.push(act) + 1e6
      w.goesOn = () => { w.requestAnimationFrame = real; for (const act of waiting) real.call(w, act) }
    })
    await wait(60)
    for (let i = 1; i <= 3; i++) {
      await ev((to) => { const { cds } = /** @type {any} */ (window); cds.still({ scroll: to, goal: to }) }, slot + i * 0.094)
      const now = await seen(`${name}-moves-${i}`, slot)
      const own = plain.filter((p) => now[p.i].light.length)
      if (own.length >= 20) rough.push(part(own.map((p) => now[p.i].rough), 0.5)) // not the worst: a neighbour's shadow lies on some
    }
    if (rough.length) says(Math.max(...rough) <= 1.1, `${name}, as the shelf moves: its plain colours stay plain, within ${Math.max(...rough).toFixed(2)} steps of 255`)
    await ev((slot) => { const { cds } = /** @type {any} */ (window); cds.still({ scroll: slot, goal: slot }); /** @type {any} */ (window).goesOn(); cds.choose(slot) }, slot)
    await until((s) => s.holds === 'hand' && s.out.phase === 'held' && s.out.wears)
    await wait(400)
    await ev(() => /** @type {any} */ (window).cds.comics.hold(true))
    tell('in the hand', await seen(`${name}-hand`, slot), { off: 4, most: 6, rough: [0.4, 5.5] })
    // Its back and its spine have the ground of its front, or a colour that is on it.
    for (const [side, yaw] of /** @type {[string, number][]} */ ([['back', Math.PI], ['spine', name === 'manga' ? -Math.PI / 2 : Math.PI / 2]])) {
      await ev((yaw) => { const { cds } = /** @type {any} */ (window); cds.comics.hand({ yaw, pitch: 0 }); cds.render() }, yaw)
      const picture = await middle(`${name}-${side}`)
      const [x, y] = [picture.width / 2, picture.height / 2]
      const strip = Array.from({ length: 60 }, (_, i) => point(picture, side === 'back' ? x - Math.min(picture.height * 0.19, picture.width * 0.3) : x, y + (i - 30) * (picture.height / 90)))
      // The one there is most of: the rest is lettering.
      const usual = strip.map((c) => ({ c, like: strip.filter((d) => apart(c, d) < 3).length })).reduce((a, b) => (b.like > a.like ? b : a)).c
      const off = Math.min(...file.map((p) => apart(p.light, usual)))
      says(off <= 9, `${name}, its ${side}: ${rgb(usual)}, ${off.toFixed(1)} from a colour of its front`)
    }
    await ev(() => { const { cds } = /** @type {any} */ (window); cds.comics.hold(false); cds.stepBack() })
    await until((s) => !s.holds && !s.going)
  }
} finally {
  await app.close()
  await rm(root, { recursive: true, force: true }).catch(() => {})
}
assert.deepEqual(wrong, [])
process.exit()
