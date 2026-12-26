import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { openPage } from './browser.mjs'
import { pretendCollection } from './pretend.mjs'

await mkdir('shots/joined', { recursive: true })
for (const [name, seconds] of /** @type {[string, number][]} */ ([['new', 0], ['half', 86400], ['heavy', 864000]])) {
  const { page, close } = await openPage({ width: 360, height: 780, gpu: 'integrated', mobile: true, collection: pretendCollection(8), open: true,
    before: async (page) => {
      await page.evaluateOnNewDocument((seconds) => {
        localStorage.setItem('worn', JSON.stringify({ on: true, level: 0.5 }))
        localStorage.setItem('uses', JSON.stringify(Array.from({ length: 8 }, (_, i) => [`l${String(i).padStart(12, '0')}`, 1, seconds, 0])))
        localStorage.setItem('tutorial', 'done')
      }, seconds)
    }
  })
  try {
    const info = await page.evaluate(async () => {
      const cds = /** @type {any} */ (window).cds
      cds.freeze(false)
      while (!cds.ready()) await new Promise((resolve) => setTimeout(resolve, 50))
      await new Promise((resolve) => setTimeout(resolve, 1500))
      cds.freeze(true)
      cds.hold(cds.levels().length - 1)
      cds.render(); cds.render()
      return { handheld: matchMedia('(pointer: coarse)').matches && Math.min(screen.width, screen.height) <= 600, video: cds.stage.videoState(), wear: cds.wear.get(cds.albums[0].id), card: cds.stage.card }
    })
    assert.equal(info.handheld, true)
    assert.equal(info.video.least, true)
    assert.equal(info.video.wearCompiled, true)
    if (name === 'half') assert.equal(info.wear, 0.5)
    if (name === 'heavy') assert.ok(info.wear > 0.9)
    if (name === 'new') assert.equal(info.wear, 0)
    await page.screenshot({ path: `shots/joined/low-shelf-${name}.png` })
    await page.evaluate(async () => {
      const cds = /** @type {any} */ (window).cds
      await cds.bringClose(cds.albums[0], { yaw: -0.2 })
      for (let i = 0; i < 120; i++) cds.step(0.05)
      cds.render()
    })
    await page.screenshot({ path: `shots/joined/low-hand-${name}.png` })
    console.log(`${name}: ${JSON.stringify(info)}`)
  } finally { await close() }
}
