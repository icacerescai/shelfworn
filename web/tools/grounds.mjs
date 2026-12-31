// The controls are read on their glass, which is in the picture and can come well after they do: until it has, each is
// read on a ground of its own, and once it has, on the glass alone.
import assert from 'node:assert/strict'

const CONTROLS = '#views, #more, #help-button, #surprise'

/** @param {Awaited<ReturnType<typeof import('./visit.mjs').visit>>} v past the entrance */
export async function grounds(v) {
  const { page } = v
  const seen = () => page.evaluate((controls) => [...document.querySelectorAll(controls)].filter((e) => e.checkVisibility({ opacityProperty: true, visibilityProperty: true }))
    .map((e) => ({ id: e.id, ground: getComputedStyle(e).backgroundColor !== 'rgba(0, 0, 0, 0)' })), CONTROLS)
  await page.waitForFunction(() => !document.body.classList.contains('arriving'), { timeout: 30000 })
  // A picture without glass, as the one left while they were away, and no other after it: then they come back.
  await page.evaluate(() => { /** @type {any} */ (window).cds.hud.come(600000); document.body.classList.add('quiet') })
  await v.wait(1000)
  await page.evaluate(() => { const { cds } = /** @type {any} */ (window); cds.render(); cds.freeze(true) })
  await v.wait(300)
  await page.evaluate(() => document.body.classList.remove('quiet'))
  await v.wait(1000)
  const without = await seen()
  assert.ok(without.length >= 2, `too few controls to look at: ${JSON.stringify(without)}`)
  assert.deepEqual(without.filter((c) => !c.ground).map((c) => c.id), [], 'read over the discs, with no glass in the picture and no ground')
  await page.evaluate(() => /** @type {any} */ (window).cds.freeze(false))
  await page.waitForFunction((controls) => [...document.querySelectorAll(controls)].filter((e) => e.checkVisibility({ opacityProperty: true, visibilityProperty: true }))
    .every((e) => getComputedStyle(e).backgroundColor === 'rgba(0, 0, 0, 0)'), { timeout: 60000 }, CONTROLS)
}
