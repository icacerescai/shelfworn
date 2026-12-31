// Exercise the built site's real 3D entrance in both languages and screen sizes.
// SOFT=1 uses Chrome's software renderer, including on CI without a graphics card.
// --flat: only the page of a browser without 3D.
import assert from 'node:assert/strict'
import sharp from 'sharp'
import { grounds } from './grounds.mjs'
import { visit } from './visit.mjs'

let failures = 0
// Cloudflare's injected beacon is blocked by the site's CSP; it does not run on the site.
const relevant = (/** @type {string[]} */ errors) => errors.filter((error) => !/static\.cloudflareinsights\.com\/beacon\.min\.js.*Content Security Policy.*blocked/i.test(error))
if (!process.argv.includes('--flat')) for (const path of ['/', '/es/']) for (const screen of /** @type {const} */ (['desk', 'phone'])) {
  const v = await visit({ path, screen, reduced: true })
  try {
    await v.page.waitForFunction(() => document.body.classList.contains('flat') || document.querySelector('#enter.ready'), { timeout: 120000 })
    assert.equal(await v.page.evaluate(() => document.body.classList.contains('flat')), false, `fell back to the flat page: ${v.errors.join('; ')}`)
    assert.deepEqual(relevant(v.errors), [], 'browser errors before the entrance')
    // By keyboard each of the three things of the door is reached, and shows that it is there.
    for (const [id, ring] of [['enter', '#enter .box'], ['own-shelf', '#own-shelf'], ['door-sound', '#door-sound']]) {
      await v.page.keyboard.press('Tab')
      assert.deepEqual(await v.page.$eval(ring, (e) => [document.activeElement?.id, getComputedStyle(e).outlineStyle]), [id, 'solid'], `Tab does not show ${id}`)
    }
    /** Whether Enter on a link is left for the link. @param {string} link */
    const follows = async (link) => assert.equal(await v.page.$eval(link, (a) => {
      /** @type {HTMLElement} */ (a).focus()
      const pressed = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })
      a.dispatchEvent(pressed)
      return pressed.defaultPrevented
    }), false, `Enter on ${link} does not open it`)
    // The other way in is a link, and the keys are its own.
    await follows('#own-shelf')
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
    await grounds(v)
    // The other language stands before the menu and the rest, and with those away, as on a page, where the menu was.
    const corner = await v.page.$eval('#more', (e) => e.getBoundingClientRect().right)
    const inCorner = (/** @type {boolean} */ there) => v.page.waitForFunction((corner, there) => (Math.abs(/** @type {HTMLElement} */ (document.querySelector('#other')).getBoundingClientRect().right - corner) < 2) === there, { timeout: 60000 }, corner, there)
    await inCorner(false)
    await v.page.$eval('[data-tab=support]', (e) => /** @type {HTMLElement} */ (e).click())
    await inCorner(true)
    // On a page the keys reach its links, and Enter opens them.
    await v.page.waitForFunction(() => !document.querySelector('#support-words')?.hasAttribute('inert'), { timeout: 60000 })
    const reached = []
    for (let i = 0; i < 12 && !reached.at(-1)?.startsWith('support-words'); i++) {
      await v.page.keyboard.press('Tab')
      reached.push(await v.page.evaluate(() => `${document.activeElement?.closest('section')?.id ?? ''}:${document.activeElement?.tagName}#${document.activeElement?.id}`))
    }
    assert.ok(reached.at(-1)?.startsWith('support-words'), `Tab never reaches the page: ${reached.join(' ')}`)
    await follows('#support-words a[href]')
    await v.page.$eval('[data-tab=collection]', (e) => /** @type {HTMLElement} */ (e).click())
    await inCorner(false)
    await v.page.waitForFunction(() => { const { state } = /** @type {any} */ (window).cds; return !state.chosen && !state.then && !state.back.length }, { timeout: 120000 })
    // Light and dark are one press away, in the app's menu. The site comes light, where an empty picture would not show.
    const light = () => v.page.evaluate(() => document.documentElement.dataset.theme === 'light')
    assert.equal(await light(), true, 'the site does not come light')
    await v.page.$eval('#more', (e) => /** @type {HTMLElement} */ (e).click()) // the app may have put its buttons away by now, as nothing moves
    await v.page.waitForSelector('#menu[open] .look-btn', { visible: true, timeout: 30000 })
    await v.page.click('#menu .look-btn')
    assert.equal(await light(), false, 'the button of the menu does not turn the light off')
    await v.page.keyboard.press('Escape')
    await v.page.waitForSelector('#menu:not([open])', { timeout: 30000 })
    await v.wait(1500)
    // Look at the collection area, excluding navigation: a visible canvas alone could still be black.
    const screenshot = await v.page.screenshot({ type: 'png' })
    const { width = 0, height = 0 } = await sharp(screenshot).metadata()
    const picture = await sharp(screenshot).extract({ left: Math.floor(width * 0.15), top: Math.floor(height * 0.2), width: Math.floor(width * 0.7), height: Math.floor(height * 0.6) }).removeAlpha().greyscale().raw().toBuffer()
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
// Without 3D the same page is flat, and still says whose the music is.
for (const [path, by] of /** @type {const} */ ([['/', /public domain, by [^.,]+(, [^.]+)?\. Their/], ['/es/', /dominio público, de [^.,]+(, [^.]+)?\. Las/]])) {
  const v = await visit({ path, screen: 'desk', webgl: false, reduced: true })
  try {
    await v.page.waitForSelector('body.flat #plain li', { timeout: 30000 })
    // The list of discs can come a moment after the words do.
    await v.page.waitForFunction(() => document.querySelector('[data-say="credit_music"]')?.textContent?.includes('Komiku'), { timeout: 10000 }).catch(() => {})
    const says = await v.page.$eval('[data-say="credit_music"]', (e) => e.textContent ?? '')
    assert.match(says, by)
    assert.match(says, /Komiku/)
    console.log(`ok ${path} without 3D: ${says}`)
  } catch (error) {
    failures++
    console.error(`FAIL ${path} without 3D:`, error)
  } finally {
    await v.close()
  }
}
// The short address of the Discord goes on by itself, and without scripts, as what reads its card, it stays.
for (const scripts of [true, false]) {
  const went = /** @type {string[]} */ ([])
  const v = await visit({
    path: '/discord/', screen: 'desk', webgl: false, before: async (page) => {
      await page.setJavaScriptEnabled(scripts)
      await page.setRequestInterception(true)
      page.on('request', (r) => {
        if (new URL(r.url()).hostname === '127.0.0.1') return void r.continue()
        went.push(r.url())
        void r.respond({ status: 200, contentType: 'text/html', body: '<link rel="icon" href="data:,">' })
      })
    }
  })
  try {
    await v.wait(1500)
    assert.deepEqual(went, scripts ? ['https://discord.gg/RUcyUeeeKd'] : [])
    if (!scripts) assert.equal(await v.page.title(), 'The Shelfworn Discord')
    assert.deepEqual(relevant(v.errors), [])
    console.log(`ok /discord/ ${scripts ? 'goes on to the invitation' : 'without scripts: stays, with its button'}`)
  } catch (error) {
    failures++
    console.error(`FAIL /discord/ ${scripts ? 'with' : 'without'} scripts:`, error, v.errors)
  } finally {
    await v.close()
  }
}
if (failures) process.exitCode = 1
process.exit()
