// node tools/backdrops/sheets.mjs: one sheet for each direction, 1600 wide, with its pictures, the same ones over black, and what it costs.
// The pictures come from shoot.mjs; what is said of them, from stages/fondos-052/says.json.
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import puppeteer from 'puppeteer-core'
import sharp from 'sharp'
import { CHROME, onlyHere } from '../browser.mjs'
import { STAGE } from './app.mjs'

/** @type {Record<string, { title: string, idea: string, cost: string, size: string, weak: string, more?: [string, string][] }>} `more`: other pictures of it, with what they are */
const says = JSON.parse(await readFile(join(STAGE, 'says.json'), 'utf8'))
const font = (await readFile(fileURLToPath(new URL('../../public/font/schibsted-grotesk.woff2', import.meta.url)))).toString('base64')
const picture = async (/** @type {string} */ name, /** @type {number} */ width) => `data:image/jpeg;base64,${(await sharp(join(STAGE, `${name}.png`)).resize(width).jpeg({ quality: 93, chromaSubsampling: '4:4:4' }).toBuffer()).toString('base64')}`
const profile = await mkdtemp(join(tmpdir(), 'shelfworn-sheets-'))
const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, userDataDir: profile, args: ['--disable-gpu', '--force-color-profile=srgb', onlyHere()] })
try {
  const page = await browser.newPage()
  await page.setViewport({ width: 1600, height: 1000 })
  for (const [name, { title, idea, cost, size, weak, more = [] }] of Object.entries(says)) {
    await page.setContent(`<!doctype html><meta charset="utf-8"><style>
      @font-face { font-family: S; src: url(data:font/woff2;base64,${font}); font-weight: 400 900; }
      * { box-sizing: border-box; margin: 0 } body { width: 1600px; background: #1c1722; color: #f5ebdd; font: 400 21px/1.42 S; padding: 34px 28px 30px }
      h1 { font-size: 40px; font-weight: 650; letter-spacing: -.03em; line-height: 1.1 } header p { margin: 8px 0 24px; color: #cfc4b8; max-width: 1300px }
      img { display: block; border-radius: 8px } .big { display: grid; grid-template-columns: 1014px 520px; gap: 10px } .big div { display: grid; gap: 10px; align-content: start }
      .big img { width: 100% } .low { display: grid; grid-template-columns: 372px 372px 97px 1fr; gap: 10px; margin-top: 26px } .low img { height: 209px }
      .low section { padding-left: 22px; font-size: 19px } .low b { font-weight: 650; color: #fff } .low p + p { margin-top: 9px } .more { display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px; margin-top: 10px } .more img { width: 100% } small { display: block; margin-top: 7px; font-size: 16px; color: #b9afa6 }
    </style><header><h1>${title}</h1><p>${idea}</p></header>
    <div class="big"><div><img src="${await picture(`${name}-music`, 1014)}"><img src="${await picture(`${name}-comics`, 1014)}"></div><img src="${await picture(`${name}-phone`, 520)}"></div>
    ${more.length ? `<div class="more">${(await Promise.all(more.map(async ([file, what]) => `<div><img src="${await picture(file, 1000)}"><small>${what}</small></div>`))).join('')}</div>` : ''}
    <div class="low"><div><img src="${await picture('black-music', 744)}"><small>Hoy: negro liso, los mismos lugares</small></div><img src="${await picture('black-comics', 744)}"><img src="${await picture('black-phone', 194)}">
    <section><p><b>Tiempo por cuadro:</b> ${cost}</p><p><b>Descarga:</b> ${size}</p><p><b>Punto débil:</b> ${weak}</p></section></div>`, { waitUntil: 'load' })
    await page.evaluate(() => document.fonts.ready)
    const out = join(STAGE, `sheet-${name}.png`)
    await writeFile(out, await sharp(Buffer.from(await page.screenshot({ fullPage: true }))).png({ compressionLevel: 9 }).toBuffer())
    console.log(out)
  }
} finally {
  await Promise.race([browser.close(), new Promise((r) => setTimeout(r, 3000))])
  browser.process()?.kill()
  await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(() => {})
}
process.exit()
