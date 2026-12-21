import assert from 'node:assert/strict'
import { openPage } from './browser.mjs'
import { pretendCollection } from './pretend.mjs'

const { page, close } = await openPage({ width: 1366, height: 768, gpu: false, collection: pretendCollection(20), query: 'auto', open: true })
try {
  await page.evaluate(async () => {
    const cds = /** @type {any} */ (window).cds
    cds.freeze(false)
    while (!cds.ready()) await new Promise((resolve) => setTimeout(resolve, 50))
    cds.freeze(true)
    cds.still({ view: 'shelf', since: 99, scroll: 0, goal: 0 })
  })
  const results = []
  for (const name of ['high', 'ultra']) {
    const actual = await page.evaluate((preset) => {
      const cds = /** @type {any} */ (window).cds
      cds.videoPage.choose(preset)
      cds.render()
      const level = cds.quality.level()
      const gl = cds.stage.renderer.getContext()
      const limit = gl.getInternalformatParameter(gl.RENDERBUFFER, cds.stage.modest ? gl.R11F_G11F_B10F : gl.RGBA16F, gl.SAMPLES)[0]
      return { preset, values: cds.video, level, effective: cds.levels()[level], actualSamples: Math.min(cds.levels()[level].samples, limit), size: { x: cds.stage.size.x, y: cds.stage.size.y }, stored: JSON.parse(localStorage.getItem('video') ?? '{}').preset }
    }, name)
    assert.equal(actual.stored, name)
    results.push(actual)
    await page.screenshot({ path: `shots/menu/video-${name}-effective.png` })
    console.log(JSON.stringify(actual))
  }
  assert.ok(results[1].size.x > results[0].size.x, 'Ultra draws more pixels than High before adaptive quality responds')
  await page.reload()
  await page.waitForFunction(() => Boolean(/** @type {any} */ (window).cds), { timeout: 60000 })
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('video') ?? '{}').preset), 'ultra')
} finally { await close() }
