// node web/tools/share.mjs: render the app's mixed-media trial with its original covers, then make the share card.
import { execFileSync } from 'node:child_process'
import sharp from 'sharp'

execFileSync(process.execPath, ['tools/volume/capture.mjs', '--filter=view-floor', '--round=share'], { stdio: 'inherit' })
const picture = await sharp('shots/volume/share/view-floor-1280x720.png').extract({ left: 21, top: 0, width: 1238, height: 650 }).resize(1200, 630).toBuffer()
const overlay = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630"><defs><linearGradient id="shade" x1="0" y1="1" x2="0" y2="0"><stop stop-color="#08060b" stop-opacity=".95"/><stop offset=".48" stop-color="#08060b" stop-opacity="0"/></linearGradient></defs><rect width="1200" height="630" fill="url(#shade)"/><rect x="56" y="495" width="30" height="8" fill="#e0568f"/><text x="56" y="552" fill="#f5ebdd" font-family="Arial,sans-serif" font-size="64" font-weight="700">Shelfworn</text></svg>`
await sharp(picture).composite([{ input: Buffer.from(overlay) }]).jpeg({ quality: 88, mozjpeg: true }).toFile('web/static/share.jpg')
console.log('web/static/share.jpg (1200 × 630)')
