// What a jewel case lets be seen of what is inside. Four made-up discs, in both looks, on the shelf, in the hand and open: how far
// each colour of the cover and of the disc is from that of its file, how wide the open case comes, and how high its letters are.
//
//   node tools/cases.mjs [--phone] [--look classic,translucent] [--only flat,view,dark,white,twin] [--at shelf,hand,open] [--size 393x873x2.29] [--query <q>] [--shots <folder>] [--theme dark,light] [--turn 0.3,-0.4] [--swing 0.5] [--dressed] [--photo <file>] [--card integrated]
//   --check: fails if a colour in the hand or open is not its file's, or if turned to -0.8 no window crosses the plastic, or more than one;
//   --theme: by day, and with several the case in the hand is looked at in each; --turn: pictures with the case turned so far, in radians; --swing: and open; --dressed: with the page's buttons in the pictures; --photo: a photograph of yours on the cover of the second
import assert from 'node:assert/strict'
import { Buffer } from 'node:buffer'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import process from 'node:process'
import { parseArgs } from 'node:util'
import sharp from 'sharp'
import { openLibrary } from '../server/library/library.mjs'
import { openPage } from './browser.mjs'
import { flacFile } from './made.mjs'
import { openPhone } from './made-phone.mjs'

const { values } = parseArgs({ options: { phone: { type: 'boolean' }, look: { type: 'string' }, only: { type: 'string' }, at: { type: 'string' }, size: { type: 'string' }, query: { type: 'string' }, shots: { type: 'string' }, turn: { type: 'string' }, theme: { type: 'string', default: 'dark' }, swing: { type: 'string' }, dressed: { type: 'boolean' }, check: { type: 'boolean' }, photo: { type: 'string' }, gpu: { type: 'boolean' }, card: { type: 'string' } } })
const phone = Boolean(values.phone)
// A colour takes no fine pixels to be measured.
const [width, height, scale] = (values.size ?? (phone ? values.check ? '393x873x1' : '393x873x2.29' : '1440x810x1')).split('x').map(Number)
const gpu = values.card === 'integrated' ? 'integrated' : Boolean(values.gpu)
const wait = (/** @type {number} */ ms) => new Promise((resolve) => setTimeout(resolve, ms))

/** @type {Record<string, { title: string, artist: string, songs: number, twin?: boolean }>} */
const DISCS = {
  flat: { title: 'Loudmouth', artist: 'Ana Quill', songs: 10 }, dark: { title: 'Night Shift', artist: 'Bea Marlow', songs: 20 },
  view: { title: 'The Long Bridge', artist: 'Cleo Reed', songs: 45 }, white: { title: 'White Goods', artist: 'Dora Ash', songs: 14 },
  twin: { title: 'Two Winters', artist: 'Edda Lowe', songs: 24, twin: true }
}
const names = values.only?.split(',') ?? Object.keys(DISCS)
const SONGS = [
  'Turn On The Lights Before You Leave Tonight', 'Harbour', 'Nobody Told The Weather (Slow Version)', 'Seven Stairs', 'I Was Only Going Out For Bread', 'Paper Boats', 'What The Neighbours Heard Through The Wall',
  'Low Tide', 'Kilometre Nine', 'A Letter I Never Meant To Send You', 'Tin Roof', 'Everything Is Closed On Sundays (feat. Bea Marlow)', 'Marigold', 'The Last Bus Goes At Twenty Past Eleven', 'Slow Down', 'Orange Peel', 'Half Of The Moon Is Mine', 'Static'
]
const S = 1200
const svg = (/** @type {string} */ inside) => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${S}" height="${S}">${inside}</svg>`)
/** Ink at its very edges, so that no margin of one colour is cut off. @param {string} ink */
const rim = (ink) => `<rect x="4" y="4" width="1192" height="1192" fill="none" stroke="${ink}" stroke-width="8"/>`
const text = (/** @type {string} */ says, /** @type {number} */ x, /** @type {number} */ y, /** @type {number} */ size, /** @type {string} */ fill) => `<text x="${x}" y="${y}" font-family="Arial Black" font-size="${size}" fill="${fill}">${says}</text>`

/** @returns {Promise<Record<string, Buffer>>} */
async function drawCovers() {
  const sky = `<defs><linearGradient id="a" x2="0" y2="1"><stop offset="0" stop-color="#6fa3c8"/><stop offset=".55" stop-color="#e9c9a0"/><stop offset=".56" stop-color="#4d6b3a"/><stop offset="1" stop-color="#22331c"/></linearGradient></defs><rect width="${S}" height="${S}" fill="url(#a)"/>${Array.from({ length: 40 }, (_, i) => `<circle cx="${(i * 397) % S}" cy="${690 + ((i * 211) % 480)}" r="${8 + (i % 5) * 7}" fill="${['#c8452e', '#e8b63c', '#7fa04a', '#f1e8d8'][i % 4]}"/>`).join('')}`
  const png = (/** @type {string} */ of) => sharp(svg(of)).png().toBuffer()
  return {
    flat: await png(`<rect width="${S}" height="${S}" fill="#d8232a"/><rect x="0" y="0" width="600" height="420" fill="#ffd21f"/><rect x="600" y="820" width="600" height="380" fill="#1f56c4"/><rect x="0" y="820" width="600" height="380" fill="#2f9e58"/><rect x="600" y="0" width="600" height="420" fill="#f4f1ea"/>${rim('#111')}`),
    dark: await png(`<rect width="${S}" height="${S}" fill="#101420"/>${Array.from({ length: 9 }, (_, i) => `<path d="M${90 + i * 128} 760 q64 -120 0 -240" stroke="#2f6f9a" stroke-width="${10 + (i % 3) * 8}" fill="none"/>`).join('')}${text('NIGHT SHIFT', 90, 300, 130, '#c9d3e4')}${rim('#39435c')}`),
    view: values.photo ? await sharp(values.photo).resize(S, S, { fit: 'cover' }).png().toBuffer() : await png(sky),
    twin: await png(`<rect width="${S}" height="${S}" fill="#2b4a5e"/><circle cx="600" cy="700" r="380" fill="#e9e2cf"/>${text('TWO WINTERS', 110, 230, 120, '#f2c14e')}${rim('#16262f')}`),
    white: await png(`<rect width="${S}" height="${S}" fill="#f7f6f2"/><rect x="380" y="330" width="440" height="540" rx="36" fill="none" stroke="#15161a" stroke-width="14"/>${text('WHITE GOODS', 90, 230, 120, '#15161a')}${rim('#15161a')}`)
  }
}
/** A disc of its own, in four colours. */
const discArt = () => sharp(svg(`<clipPath id="c"><circle cx="600" cy="600" r="596"/></clipPath><rect width="${S}" height="${S}" fill="#fff"/><g clip-path="url(#c)"><rect width="600" height="600" fill="#e2572b"/><rect x="600" width="600" height="600" fill="#20242c"/><rect y="600" width="600" height="600" fill="#3a7ca5"/><rect x="600" y="600" width="600" height="600" fill="#ddd2b4"/></g>`)).png().toBuffer()

/** @param {string} to @param {Record<string, Buffer>} covers @param {Buffer} art */
async function makeMusic(to, covers, art) {
  for (const name of names) {
    const { title, artist, songs, twin } = DISCS[name]
    const dir = join(to, artist, title)
    await mkdir(dir, { recursive: true })
    await writeFile(join(dir, 'cover.png'), covers[name])
    if (!['white', 'twin'].includes(name)) await writeFile(join(dir, 'disc.png'), art)
    for (let n = 1; n <= songs; n++) await writeFile(join(dir, `${String(n).padStart(2, '0')}.flac`), flacFile({ artist, album: title, title: SONGS[(n - 1) % SONGS.length], number: twin ? ((n - 1) % (songs / 2)) + 1 : n, year: 1990, ...(twin ? { disc: n > songs / 2 ? 2 : 1 } : {}) }, { seconds: 180 }))
  }
}

const lin = Float64Array.from({ length: 256 }, (_, v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4))
/** A colour of light, as an eye tells it from others. @param {number[]} of */
function lab([r, g, b]) {
  const f = (/** @type {number} */ t) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116)
  const [x, y, z] = [f((0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.9505), f(0.2126 * r + 0.7152 * g + 0.0722 * b), f((0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.089)]
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)]
}
const mean = (/** @type {number[]} */ of) => of.reduce((a, b) => a + b, 0) / of.length
const part = (/** @type {number[]} */ of, /** @type {number} */ at) => [...of].sort((a, b) => a - b)[Math.min(of.length - 1, Math.floor(of.length * at))]

/** @typedef {{ data: Buffer, width: number, height: number }} Picture */
/** @param {Buffer | Uint8Array} file @returns {Promise<Picture>} */
const read = async (file) => { const { data, info } = await sharp(file).flatten({ background: '#fff' }).toColourspace('srgb').raw().toBuffer({ resolveWithObject: true }); return { data, width: info.width, height: info.height } }
/** @param {Picture} of @param {number} x @param {number} y */
const point = ({ data, width, height }, x, y) => { const i = 3 * (Math.max(0, Math.min(height - 1, Math.floor(y))) * width + Math.max(0, Math.min(width - 1, Math.floor(x)))); return [lin[data[i]], lin[data[i + 1]], lin[data[i + 2]]] }

/** Pieces of a print, from 0 to 1 of it: of a disc only what is printed, away from its middle and its rim. @param {boolean} round */
const spots = (round) => Array.from({ length: 20 * 20 }, (_, i) => [0.05 + (0.9 * ((i % 20) + 0.5)) / 20, 0.05 + (0.9 * (Math.floor(i / 20) + 0.5)) / 20]).filter(([u, v]) => { const r = Math.hypot(u - 0.5, v - 0.5) * 2; return !round || (r > 0.42 && r < 0.86) })
/** The colour of a small square round a point. @param {(u: number, v: number) => number[]} at @param {number} u @param {number} v */
const about = (at, u, v) => { const all = Array.from({ length: 25 }, (_, i) => at(u + ((i % 5) - 2) * 0.005, v + (Math.floor(i / 5) - 2) * 0.005)); return [0, 1, 2].map((k) => mean(all.map((c) => c[k]))) }

const root = await mkdtemp(join(tmpdir(), 'shelfworn-cases-'))
const music = join(root, 'Music')
const [covers, art] = [await drawCovers(), await discArt()]
await makeMusic(music, covers, art)
/** What `--check` does not let by. @type {string[]} */
const wrong = []
const shots = values.shots ? resolve(values.shots) : null
if (shots) await mkdir(shots, { recursive: true })
const query = values.query ?? ''
/** @returns {Promise<{ page: import('puppeteer-core').Page, close: () => Promise<unknown> }>} */
async function open() {
  if (phone) {
    const it = await openPhone({ gpu, scale, songs: music })
    await it.page.setViewport({ width, height, deviceScaleFactor: scale, isMobile: true, hasTouch: true })
    await it.page.goto(`http://127.0.0.1:${it.port}/?${query}`)
    await it.page.waitForFunction(() => /** @type {HTMLDialogElement} */ (document.getElementById('music')).open, { timeout: 15000 })
    await it.page.evaluate(async () => {
      const get = (/** @type {string} */ id) => /** @type {HTMLButtonElement} */ (document.getElementById(id))
      while (get('choose').disabled) await new Promise((then) => setTimeout(then, 50))
      get('choose').click()
      while (get('done').hidden || get('done').disabled) await new Promise((then) => setTimeout(then, 50))
      get('done').click()
    })
    return it
  }
  const library = await openLibrary({ data: join(root, 'data'), before: '' })
  await library.setFolders([music])
  await library.refresh()
  return openPage({ width, height, scale, gpu, library, first: true, query: gpu ? query : `${query}&light` })
}
const app = await open()
const { page } = app
const ev = /** @type {typeof page.evaluate} */ (page.evaluate.bind(page))
const begun = () => page.waitForFunction(() => { const { cds } = /** @type {any} */ (window); return cds?.begun && cds.shown() }, { timeout: 90000 })

/** Where a print is in the picture: a square of so many centimetres each way from the middle of the disc, so deep in the case. @param {number} slot @param {number} half @param {number} z */
const lies = (slot, half, z) => ev((slot, half, z) => {
  const { cds } = /** @type {any} */ (window)
  const p = cds.placed()[cds.state.chosen ? 0 : cds.slots().indexOf(slot)]
  const { from, right, up } = cds.stage.planeOf(p, { at: [0.73, 0, z], right: [half, 0, 0], up: [0, half, 0] })
  return { plane: [from, right, up].map((v) => [v.x, v.y, v.z]), spin: p.spin ?? 0 }
}, slot, half, z)
/** What the case takes of the window, and the pixels of the page for a centimetre of its lid. */
const takes = () => ev(() => {
  const { cds } = /** @type {any} */ (window)
  const [p] = cds.placed()
  const [x0, y0, x1, y1] = cds.stage.extent([p])
  const { from, right, up } = cds.stage.planeOf(p, { at: [-13.4, 0, -0.3], right: [1, 0, 0], up: [0, 1, 0] })
  const at = (/** @type {number} */ a, /** @type {number} */ b) => { const w = from.z + right.z * a + up.z * b; return [(from.x + right.x * a + up.x * b) / w, (from.y + right.y * a + up.y * b) / w] }
  const long = (/** @type {number[]} */ a, /** @type {number[]} */ b) => Math.hypot(a[0] - b[0], a[1] - b[1])
  return { wide: ((x1 - x0) / 2) * innerWidth, high: ((y1 - y0) / 2) * innerHeight, top: ((1 - y1) / 2) * innerHeight, bottom: ((1 - y0) / 2) * innerHeight, along: long(at(-0.5, 0), at(0.5, 0)), across: long(at(0, -0.5), at(0, 0.5)), list: cds.state.chosen.list?.wide, size: cds.state.chosen.list.layout.size, line: cds.state.chosen.list.layout.rows[0].height, more: cds.state.chosen.list.layout.rows.filter((/** @type {any} */ r, /** @type {number} */ _, /** @type {any[]} */ all) => r.height > Math.min(...all.map((a) => a.height)) + 0.01).length, shown: cds.state.chosen.list.slide.most ? cds.state.chosen.list.layout.rows.filter((/** @type {any} */ r) => cds.state.chosen.list.slide.shows(r)).length : 0, lid: [[-7, 7], [7, 7], [-7, -7], [7, -7]].map(([a, b]) => at(a * 0.8, b * 0.8)), drawn: cds.stage.size.x }
})
/**
 * How sharp the letters are: how much of the way from the ground to the ink is gone in one pixel of the screen, where most is.
 * Of letters printed on the pixels themselves some two thirds. @param {number[][]} corners of the part of the lid that is looked at
 */
async function sharpness(corners) {
  const [x0, x1, y0, y1] = [0, 1].flatMap((k) => { const all = corners.map((c) => c[k] * scale); return [Math.round(Math.min(...all)), Math.round(Math.max(...all))] })
  const shot = Buffer.from(await page.screenshot({ type: 'png' }))
  if (shots) await writeFile(join(shots, 'letters.png'), shot)
  const { data, width: w, height: h } = await read(shot)
  const luma = (/** @type {number} */ x, /** @type {number} */ y) => { const i = 3 * (Math.min(h - 1, y) * w + Math.min(w - 1, x)); return 0.21 * data[i] + 0.72 * data[i + 1] + 0.07 * data[i + 2] }
  const [steps, all] = /** @type {number[][]} */ ([[], []])
  for (let y = Math.max(0, y0); y < y1; y++) for (let x = Math.max(0, x0); x < x1; x++) { all.push(luma(x, y)); steps.push(Math.abs(luma(x + 1, y) - luma(x, y))) }
  return (part(steps, 0.995) / (part(all, 0.998) - part(all, 0.2))).toFixed(2)
}
const rows = /** @type {string[]} */ ([])
const tell = (/** @type {string} */ line) => { rows.push(line); console.log(line) }
try {
  await begun()
  await ev(() => { const { cds } = /** @type {any} */ (window); cds.tutorial.skip(); document.querySelectorAll('dialog[open]').forEach((d) => /** @type {HTMLDialogElement} */ (d).close()) })
  if (!values.dressed) await ev(() => { const sheet = new CSSStyleSheet(); sheet.replaceSync('body > :not(:has(#stage)):not(#stage) { visibility: hidden !important }'); document.adoptedStyleSheets.push(sheet) })
  const paint = (/** @type {string} */ theme) => ev((theme) => /** @type {any} */ (window).cds.theme.set(theme), theme)
  const themes = values.theme.split(',')
  await paint(themes[0])
  for (const look of (values.look ?? 'classic,translucent').split(',')) {
    await ev((look) => /** @type {any} */ (window).cds.skin.set(look), look)
    await wait(1500)
    for (const name of names) {
      const slot = await ev((title) => { const { cds } = /** @type {any} */ (window); const slot = cds.rows.row().findIndex((/** @type {any} */ a) => a.title === title); cds.state.goal = slot; cds.wake(); return slot }, DISCS[name].title)
      await page.waitForFunction(() => { const { cds } = /** @type {any} */ (window); return cds.state.scroll === cds.state.goal && cds.shown() }, { timeout: 60000 })
      await wait(500)
      /** @param {string} where @param {{ file: Buffer, half: number, z: number, round: boolean }[]} prints */
      const look1 = async (where, prints) => {
        const shot = Buffer.from(await page.screenshot({ type: 'png' }))
        if (shots) await writeFile(join(shots, `${look}-${name}-${where}.png`), shot)
        const picture = await read(shot)
        for (const { file, half, z, round } of prints) {
          const print = await read(await sharp(file).resize(400, 400).png().toBuffer())
          const { plane: [from, right, up], spin } = await lies(slot, half, z)
          const [c, s] = round ? [Math.cos(spin), Math.sin(spin)] : [1, 0] // on a case that lies on its side the disc is turned upright
          const off = spots(round).map(([u, v]) => {
            const is = about((u, v) => { const [x, y] = [u * 2 - 1, 1 - v * 2]; const [a, b] = [c * x + s * y, c * y - s * x]; const w = from[2] + right[2] * a + up[2] * b; return point(picture, ((from[0] + right[0] * a + up[0] * b) / w) * scale, ((from[1] + right[1] * a + up[1] * b) / w) * scale) }, u, v)
            const was = about((u, v) => point(print, u * 400, v * 400), u, v)
            const [p, q] = [lab(is), lab(was)]
            return { off: Math.hypot(...p.map((n, k) => n - q[k])), light: p[0] - q[0], colour: Math.hypot(p[1], p[2]) - Math.hypot(q[1], q[2]) }
          })
          const [middle, most] = [part(off.map((o) => o.off), 0.5), part(off.map((o) => o.off), 0.9)]
          if (/^(hand|open|turned1)$/.test(where) && middle > 1.5) wrong.push(`${look} ${name} ${where}: its colours are ${middle.toFixed(1)} from the file`)
          if (where === 'turned2' && !(most > 15 && middle < 15)) wrong.push(`${look} ${name}: turned, no window crosses the plastic, or it is all over it: ${middle.toFixed(1)} and ${most.toFixed(1)}`)
          tell(`${look} ${name} ${where} ${round ? 'disc ' : 'cover'}: ${part(off.map((o) => o.off), 0.5).toFixed(1)} from its file, nine tenths within ${part(off.map((o) => o.off), 0.9).toFixed(1)}; lightness ${mean(off.map((o) => o.light)).toFixed(1)}, colour ${mean(off.map((o) => o.colour)).toFixed(1)}`)
        }
      }
      const shut = look === 'classic' ? [{ file: covers[name], half: 5.82, z: 0.497, round: false }] : [{ file: covers[name], half: 5.65, z: 0.16, round: true }]
      // The page of the telephone has no picture of a disc from its folder: there it is plain silver.
      const inside = look === 'classic' ? (phone || ['white', 'twin'].includes(name) ? [] : [{ file: art, half: 5.65 * (600 / 596), z: 0.16, round: true }]) : shut
      const at = (values.at ?? 'shelf,hand,open').split(',')
      if (at.includes('shelf')) await look1('shelf', shut)
      if (at.some((w) => w !== 'shelf')) {
        await ev((slot) => /** @type {any} */ (window).cds.choose(slot), slot)
        await page.waitForFunction(() => { const { cds } = /** @type {any} */ (window); return cds.state.chosen?.finer && cds.state.near === 1 }, { timeout: 60000 })
        await wait(1500)
        for (const theme of themes) {
          await paint(theme)
          await ev(() => new Promise((then) => { requestAnimationFrame(() => requestAnimationFrame(then)) }))
          tell(theme)
          if (at.includes('hand')) await look1('hand', shut)
          for (const [n, yaw] of (values.turn ?? '').split(',').filter(Boolean).map(Number).entries()) {
            await ev((yaw) => { const { cds } = /** @type {any} */ (window); Object.assign(cds.state.chosen, { yaw, pitch: yaw * -0.35 }); cds.wake() }, yaw)
            await wait(400)
            await look1(`turned${n + 1}`, shut)
            await ev(() => { const { cds } = /** @type {any} */ (window); Object.assign(cds.state.chosen, { yaw: 0, pitch: 0 }); cds.wake() })
          }
        }
        if (at.includes('open')) {
          await ev(() => /** @type {any} */ (window).cds.toggleLid())
          await page.waitForFunction(() => { const { cds } = /** @type {any} */ (window); return cds.state.chosen?.open > 0.999 && cds.state.chosen.list }, { timeout: 60000 })
          await wait(1800)
          await look1('open', inside)
          const is = await takes()
          for (const [i, yaw] of (values.swing ?? '').split(',').filter(Boolean).map(Number).entries()) {
            await ev((yaw) => { const { cds } = /** @type {any} */ (window); Object.assign(cds.state.chosen, { pitch: yaw, yaw: yaw * 0.3 }); cds.wake() }, yaw)
            await wait(400)
            await look1(`open-turned${i + 1}`, [])
            await ev(() => { const { cds } = /** @type {any} */ (window); Object.assign(cds.state.chosen, { yaw: 0, pitch: 0 }); cds.wake() })
            await wait(300)
          }
          tell(`${look} ${name} open: ${is.wide.toFixed(0)} x ${is.high.toFixed(0)} of ${width} x ${height}, from ${is.top.toFixed(0)} to ${is.bottom.toFixed(0)}; ${DISCS[name].songs} songs, a capital ${(is.size * 0.7 * is.along).toFixed(1)} of the page's pixels and ${(is.size * 0.7 * is.along * scale).toFixed(1)} of the screen's, a line ${(is.line * is.along).toFixed(1)}, sharp ${await sharpness(is.lid)}${is.shown ? `, ${is.shown} at once, ${is.more} titles on more lines` : ''}; the list painted ${is.list} wide and shown ${(12.46 * is.across * scale).toFixed(0)}, the picture drawn ${is.drawn} wide for ${(width * scale).toFixed(0)}`)
        }
        await ev(() => /** @type {any} */ (window).cds.leave())
        await page.waitForFunction(() => { const { cds } = /** @type {any} */ (window); return !cds.state.chosen && cds.state.near === 0 }, { timeout: 60000 })
      }
    }
  }
} finally {
  if (shots) await writeFile(join(shots, 'numbers.txt'), rows.join('\n'))
  await app.close()
  await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(() => {})
}
if (values.check) assert.deepEqual(wrong, [])
process.exit()
