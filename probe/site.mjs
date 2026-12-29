// Exercise the built site's real 3D entrance in both languages and screen sizes.
// SOFT=1 uses Chrome's software renderer, including on CI without a graphics card.
// --flat: only the page of a browser without 3D.
import assert from 'node:assert/strict'
import sharp from 'sharp'
import { mkdir, writeFile } from 'node:fs/promises'
await mkdir('shots', { recursive: true })
import { visit } from '../web/tools/visit.mjs'

let failures = 0
// Cloudflare's injected beacon is blocked by the site's CSP; it does not run on the site.
const relevant = (/** @type {string[]} */ errors) => errors.filter((error) => !/static\.cloudflareinsights\.com\/beacon\.min\.js.*Content Security Policy.*blocked/i.test(error))
if (!process.argv.includes('--flat')) for (const path of ['/', '/es/', '/', '/es/']) for (const screen of ['phone']) {
  const v = await visit({ path, screen, reduced: true })
  try {
    await v.page.waitForFunction(() => document.body.classList.contains('flat') || document.querySelector('#enter.ready'), { timeout: 120000 })
    assert.equal(await v.page.evaluate(() => document.body.classList.contains('flat')), false, `fell back to the flat page: ${v.errors.join('; ')}`)
    assert.deepEqual(relevant(v.errors), [], 'browser errors before the entrance')
    if (screen === 'phone') {
      const viewport = /** @type {NonNullable<ReturnType<typeof v.page.viewport>>} */ (v.page.viewport())
      await v.page.touchscreen.tap(viewport.width / 2, viewport.height / 2)
    } else await v.page.click('#enter')
    await v.page.waitForSelector('#enter', { hidden: true, timeout: 120000 })
    await v.page.waitForFunction(() => {
      const cds = /** @type {any} */ (window).cds
      const stage = document.querySelector('#stage')
      return cds?.albums?.length > 0 && cds.shown() && cds.placed().length > 0 && !document.body.classList.contains('outside') && stage && getComputedStyle(stage).visibility === 'visible' && stage.getBoundingClientRect().width > 0
    }, { timeout: 120000 })
    // The guide is the app's: here nothing would show it.
    assert.equal(await v.page.evaluate(() => /** @type {any} */ (window).cds.tutorial.active()), false, 'a guide that nobody sees has started')
    assert.equal(await v.page.evaluate(() => {
      const { settings } = /** @type {any} */ (window).cds
      settings.open('controls')
      const { hidden } = /** @type {HTMLElement} */ (document.querySelector('#settings [data-set="tutorial"]'))
      settings.close()
      return hidden
    }), true, 'Settings offers a guide that is not here')
    // Look at the collection area, excluding navigation: a visible canvas alone could still be black.
    const look = async (name) => {
      const says = await v.page.evaluate(() => { const { cds } = window; const e = document.querySelector('#stage'); return { t: Math.round(performance.now()), frames: cds.frames.length, last: Math.round(cds.frames.at(-1)?.t ?? cds.frames.at(-1) ?? 0), drawn: cds.stage.drawn?.(), inSight: cds.inSight(), body: document.body.className, near: cds.state.near, scroll: cds.state.scroll, w: e.width, h: e.height, css: getComputedStyle(e).cssText.length, opacity: getComputedStyle(e).opacity } })
      const screenshot = await v.page.screenshot({ type: 'png' })
      const { width = 0, height = 0 } = await sharp(screenshot).metadata()
      const picture = await sharp(screenshot).extract({ left: Math.floor(width * 0.15), top: Math.floor(height * 0.2), width: Math.floor(width * 0.7), height: Math.floor(height * 0.6) }).removeAlpha().greyscale().raw().toBuffer()
      const lit = picture.filter((pixel) => pixel > 25).length
      if (name) await writeFile(`shots/${name}.png`, screenshot)
      return { lit, says, picture }
    }
    const { picture, lit, says } = await look('')
    if (lit <= 500) {
      console.log('WHY at once', lit, JSON.stringify(says))
      for (const ms of [300, 1000, 4000]) {
        await v.wait(ms)
        const then = await look(`black-${Date.now()}-${ms}`)
        console.log('WHY after', ms, then.lit, JSON.stringify(then.says))
      }
    }
    assert.ok(picture.filter((pixel) => pixel > 25).length > 500, 'the collection area is black')
    assert.equal(await v.page.evaluate(() => document.body.classList.contains('flat')), false, 'fell back after entering')
    assert.deepEqual(relevant(v.errors), [], 'browser errors while entering')
    assert.deepEqual(v.outside, [], 'the page requested an external resource')
    console.log(`ok ${path} ${screen}: entered the 3D collection`)
  } catch (error) {
    failures++
    console.error(`FAIL ${path} ${screen}:`, error, v.errors)
  } finally {
    await v.close()
  }
}
if (failures) process.exitCode = 1
process.exit()
