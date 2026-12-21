import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { openPage } from './browser.mjs'
import { pretendCollection } from './pretend.mjs'

await mkdir('stages/qa-ui', { recursive: true })
const { page, close } = await openPage({ width: 1366, height: 768, gpu: false, collection: pretendCollection(12), query: 'auto', open: true })
try {
  await page.waitForFunction(() => /** @type {any} */ (window).cds.shown(), { timeout: 60000 })
  const result = await page.evaluate(async () => {
    const { spineLabel } = await import(/** @type {string} */ ('/src/art.js'))
    const cover = new OffscreenCanvas(64, 64)
    const g = /** @type {OffscreenCanvasRenderingContext2D} */ (cover.getContext('2d'))
    g.fillStyle = '#b4a5c8'; g.fillRect(0, 0, 64, 64)
    g.fillStyle = '#ff55b4'; g.fillRect(0, 0, 8, 64)
    const original = OffscreenCanvasRenderingContext2D.prototype.fillText
    const printed = /** @type {{text: string, x: number, width: number}[]} */ ([])
    OffscreenCanvasRenderingContext2D.prototype.fillText = function (/** @type {string} */ text, /** @type {number} */ x, /** @type {number} */ y, /** @type {number | undefined} */ max) {
      printed.push({ text, x, width: this.measureText(text).width })
      return max === undefined ? original.call(this, text, x, y) : original.call(this, text, x, y, max)
    }
    try {
      const output = spineLabel(cover, { id: 'long-title', artist: 'The Very Long Artist '.repeat(60), title: 'A Long Record 名称 '.repeat(80), year: 2026, tracks: 10, hasCover: true })
      const canvas = document.createElement('canvas')
      canvas.width = output.width; canvas.height = output.height
      canvas.getContext('2d')?.drawImage(output, 0, 0)
      Object.assign(canvas.style, { position: 'fixed', zIndex: '999', left: '40px', top: '20px', height: '95vh', width: 'auto', background: '#222' })
      document.body.append(canvas)
      return printed
    } finally { OffscreenCanvasRenderingContext2D.prototype.fillText = original }
  })
  assert.ok(result.some(x => x.text.includes('…')), 'long names are truncated')
  assert.ok(result.every(x => x.x >= 0 && x.x + x.width <= 128 * 10.5), 'lettering fits the spine')
  await page.screenshot({ path: 'stages/qa-ui/spine-long.png' })
  console.log('ok  long spine is truncated inside the label')
} finally { await close() }
