// node tools/backdrops/room-sheets.mjs: the three sheets of the night room with the light of the cover, 1600 wide, from the pictures of room.mjs.
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import puppeteer from 'puppeteer-core'
import sharp from 'sharp'
import { CHROME, onlyHere } from '../browser.mjs'
import { STAGE } from './app.mjs'

const FROM = join(STAGE, 'room')
const font = (await readFile(fileURLToPath(new URL('../../public/font/schibsted-grotesk.woff2', import.meta.url)))).toString('base64')
/** `across`: how many side by side. @typedef {{ across: number, of: [string, string][] }} Row */
/** @type {Record<string, { title: string, says: string, rows: Row[] }>} */
const SHEETS = {
  'sheet-1-fuerza': {
    title: 'El cuarto de noche, con la luz de la tapa', says: 'La misma escena con tres fuerzas. Las lámparas no cambian nunca: el color de la tapa se suma como una luz más, sobre los libros que tiene cerca.',
    rows: [
      { across: 2, of: [['pink-night', 'Sin luz de la tapa: el cuarto solo'], ['pink-room-soft', 'Suave'], ['pink-room', 'Media (la que elegiría)'], ['pink-room-strong', 'Fuerte']] },
      { across: 4, of: [['green-night', 'Verde: el cuarto solo'], ['green-room-soft', 'Suave'], ['green-room', 'Media'], ['green-room-strong', 'Fuerte']] }
    ]
  },
  'sheet-2-tapas': {
    title: 'Tapas difíciles, con la fuerza media', says: 'Con una tapa gris, blanca o casi negra queda el cuarto de siempre. Con una de color, solo cambia la luz de los libros.',
    rows: [{ across: 3, of: [['pink-room', 'Rosa fuerte'], ['magenta-room', 'Magenta'], ['orange-room', 'Naranja'], ['green-room', 'Verde'], ['blue-room', 'Azul oscuro'], ['yellow-room', 'Amarillo'], ['dark-room', 'Casi negra'], ['white-room', 'Blanca'], ['grey-room', 'Gris']] }]
  },
  'sheet-3-situaciones': {
    title: 'En el teléfono y en lo demás, con la fuerza media', says: 'Con algo en la mano el cuarto baja a la mitad. El lector sigue con su fondo oscuro de siempre.',
    rows: [
      { across: 7, of: [['phone-pink-room', 'Arc'], ['phone-skewed-room', 'Cascade'], ['phone-green-room', 'Tapa verde'], ['phone-out-room', 'Disco afuera'], ['phone-open-room', 'Caja abierta'], ['phone-lyrics-room', 'Letra'], ['phone-hand-room', 'Cómic en la mano']] },
      { across: 3, of: [['out-room', 'Disco afuera'], ['open-room', 'Caja abierta'], ['lyrics-room', 'Letra'], ['hand-room', 'Cómic en la mano'], ['reading-room', 'Leyendo'], ['menu-room', 'Menú'], ['pink-room', 'Arc'], ['skewed-room', 'Cascade'], ['wave-room', 'Wave'], ['shelf-room', 'Shelf'], ['crate-room', 'Crate'], ['floor-room', 'Floor']] }
    ]
  }
}
const profile = await mkdtemp(join(tmpdir(), 'shelfworn-sheets-'))
const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, userDataDir: profile, args: ['--disable-gpu', '--force-color-profile=srgb', onlyHere()] })
try {
  const page = await browser.newPage()
  await page.setViewport({ width: 1600, height: 1000 })
  for (const [name, { title, says, rows }] of Object.entries(SHEETS)) {
    const drawn = await Promise.all(rows.map(async ({ across, of }) => `<div style="grid-template-columns: repeat(${across}, 1fr)">${(await Promise.all(of.map(async ([file, what]) => {
      const picture = await sharp(join(FROM, `${file}.png`)).resize(Math.round(1544 / across)).jpeg({ quality: 94, chromaSubsampling: '4:4:4' }).toBuffer()
      return `<figure><img src="data:image/jpeg;base64,${picture.toString('base64')}"><figcaption>${what}</figcaption></figure>`
    }))).join('')}</div>`))
    await page.setContent(`<!doctype html><meta charset="utf-8"><style>
      @font-face { font-family: S; src: url(data:font/woff2;base64,${font}); font-weight: 400 900; }
      * { box-sizing: border-box; margin: 0 } body { width: 1600px; background: #1c1722; color: #f5ebdd; font: 400 21px/1.42 S; padding: 34px 28px 30px }
      h1 { font-size: 40px; font-weight: 650; letter-spacing: -.03em; line-height: 1.1 } h1 + p { margin: 8px 0 24px; color: #cfc4b8; max-width: 1300px }
      div { display: grid; gap: 14px 10px; margin-top: 16px } img { display: block; width: 100%; border-radius: 8px } figcaption { margin-top: 6px; font-size: 17px; color: #cfc4b8 }
    </style><h1>${title}</h1><p>${says}</p>${drawn.join('')}`, { waitUntil: 'load' })
    await page.evaluate(() => document.fonts.ready)
    const to = join(FROM, `${name}.png`)
    await writeFile(to, await sharp(Buffer.from(await page.screenshot({ fullPage: true }))).png({ compressionLevel: 9 }).toBuffer())
    console.log(to)
  }
} finally {
  await Promise.race([browser.close(), new Promise((r) => setTimeout(r, 3000))])
  browser.process()?.kill()
  await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(() => {})
}
process.exit()
