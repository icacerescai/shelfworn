// node web/tools/share.mjs: draws web/static/share.jpg, what is seen of the page when its address is shared: the real
// collection of web/dist with the name over it. Build again afterwards.
import { readFile } from 'node:fs/promises'
import sharp from 'sharp'
import { visit } from './visit.mjs'

const [W, H] = [1200, 630]
const v = await visit({ screen: 'desk', reduced: true })
try {
  await v.page.setViewport({ width: W, height: H, deviceScaleFactor: 2 })
  await v.page.waitForSelector('#enter.ready', { timeout: 45000 })
  await v.page.focus('#enter')
  await v.page.keyboard.press('Enter')
  await v.page.waitForSelector('#enter', { hidden: true, timeout: 45000 })
  await v.page.evaluate(() => {
    const { cds } = /** @type {any} */ (window)
    const at = cds.rows.placeOf('cliff-road')
    cds.still({ view: 'floor', since: 60, goal: at, scroll: at })
  })
  await v.wait(4000)
  await v.page.evaluate(() => {
    /** @type {HTMLElement | null} */ (document.activeElement)?.blur() // coming in with a key leaves a line around the picture
    for (const e of document.querySelectorAll('#tabs, #views, #note, #guides')) /** @type {HTMLElement} */ (e).style.display = 'none'
  })
  const seen = await v.page.screenshot({ type: 'png' })
  const name = (await readFile(new URL('../static/wordmark.svg', import.meta.url), 'utf8'))
  const shade = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"><defs><linearGradient id="g" x1="0" y1="1" x2=".35" y2="0"><stop offset=".12" stop-color="#000" stop-opacity=".94"/><stop offset=".42" stop-color="#000" stop-opacity=".72"/><stop offset=".75" stop-color="#000" stop-opacity="0"/></linearGradient></defs><rect width="${W}" height="${H}" fill="url(#g)"/></svg>`
  const mark = await sharp(Buffer.from(name), { density: 200 }).resize({ width: 470 }).png().toBuffer()
  await sharp(await sharp(seen).resize(W, H).toBuffer()).composite([{ input: Buffer.from(shade) }, { input: mark, left: 56, top: H - 56 - 118 }]).jpeg({ quality: 84, mozjpeg: true }).toFile('web/static/share.jpg')
  console.log('web/static/share.jpg', v.errors)
} finally {
  await v.close()
}
process.exit()
