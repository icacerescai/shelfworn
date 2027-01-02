// Exercise the built site's real 3D entrance in every language and both screen sizes.
// SOFT=1 uses Chrome's software renderer, including on CI without a graphics card.
// --flat: only the page of a browser without 3D.
import assert from 'node:assert/strict'
import sharp from 'sharp'
import { readInEveryState } from '../../tools/pill-states.mjs'
import { findPaths } from '../find/build.mjs'
import { grounds } from './grounds.mjs'
import { visit } from './visit.mjs'

let failures = 0
// Cloudflare's injected beacon is blocked by the site's CSP; it does not run on the site.
const relevant = (/** @type {string[]} */ errors) => errors.filter((error) => !/static\.cloudflareinsights\.com\/beacon\.min\.js.*Content Security Policy.*blocked/i.test(error))
if (!process.argv.includes('--flat')) for (const path of /** @type {const} */ (['/', '/es/', '/ja/'])) for (const screen of /** @type {const} */ (['desk', 'phone'])) {
  const v = await visit({ path, screen, reduced: true })
  const told = {
    '/': { bar: ['Home', screen === 'desk' ? 'Use my folder' : 'My folder', 'Download', 'Support'], privacy: 'Privacy /privacy/', rows: 'Español null,日本語 null,Controls null', circle: ['EN', 'en'] },
    '/es/': { bar: ['Inicio', screen === 'desk' ? 'Usar mi carpeta' : 'Mi carpeta', 'Descargar', 'Apoyar'], privacy: 'Privacidad /es/privacy/', rows: 'English null,日本語 null,Controles null', circle: ['ES', 'es'] },
    '/ja/': { bar: ['ホーム', screen === 'desk' ? 'フォルダーを開く' : 'フォルダー', 'ダウンロード', '支援'], privacy: 'プライバシー (英語) /privacy/', rows: 'English null,Español null,操作方法 null', circle: ['JA', 'ja'] }
  }[path]
  try {
    await v.page.waitForFunction(() => document.body.classList.contains('flat') || document.querySelector('#enter.ready'), { timeout: 120000 })
    assert.equal(await v.page.evaluate(() => document.body.classList.contains('flat')), false, `fell back to the flat page: ${v.errors.join('; ')}`)
    assert.deepEqual(relevant(v.errors), [], 'browser errors before the entrance')
    // By keyboard each of the two things of the door is reached, and shows that it is there.
    for (const [id, ring] of [['enter', '#enter .box'], ['door-sound', '#door-sound']]) {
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
    // Behind the door, from the first, the covers of what is inside, all of them drawn.
    await v.page.waitForFunction(() => { const all = [...document.querySelectorAll('#door > .wall img')]; return all.length > 40 && all.every((i) => /** @type {HTMLImageElement} */ (i).complete && /** @type {HTMLImageElement} */ (i).naturalWidth > 0) }, { timeout: 60000 })
    // The pink piece is the way in.
    if (screen === 'phone') await v.page.tap('#enter')
    else await v.page.click('#enter')
    await v.page.waitForSelector('#door', { hidden: true, timeout: 120000 })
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
    // The bar: the logo and three words in this order, whole on the screen, none over another.
    const bar = await v.page.$$eval('#home, #pages > *', (all) => all.map((e) => { const r = e.getBoundingClientRect(); return { says: /** @type {HTMLElement} */ (e).innerText || e.getAttribute('aria-label'), left: r.left, right: r.right, inside: r.left >= 0 && r.right <= innerWidth } }))
    assert.deepEqual(bar.map((w) => w.says), told.bar)
    assert.ok(bar.every((w, i) => w.inside && (i === 0 || w.left >= bar[i - 1].right - 1)), `the words of the bar do not fit: ${JSON.stringify(bar)}`)
    // The die is beside the views, at their height.
    const [views, die] = await v.page.$$eval('#views, #surprise', (all) => all.map((e) => e.getBoundingClientRect().toJSON()))
    assert.ok(die.left >= views.right && Math.abs((die.top + die.bottom) / 2 - (views.top + views.bottom) / 2) < 2 && die.right <= (await v.page.evaluate(() => innerWidth)), `the die is not beside the views: ${JSON.stringify([views, die])}`)
    assert.equal(await v.page.evaluate(() => /** @type {any} */ (window).cds.state.view), 'floor', 'it does not open on the floor')
    // What stands in a corner, and the die, are circles of one size. At the foot of a telephone there is no room for two of
    // them: what they open is in the menu.
    const round = await v.page.$$eval('#other, #help-button, #more, #surprise, #github, #discord', (all) => all.map((e) => ({ id: e.id, shown: e.checkVisibility(), size: `${Math.round(e.getBoundingClientRect().width)}x${Math.round(e.getBoundingClientRect().height)}` })))
    // Upright on a telephone the language and the help are in the menu.
    assert.deepEqual(round.filter((e) => e.shown).map((e) => e.id), screen === 'desk' ? ['other', 'more', 'help-button', 'surprise', 'github', 'discord'] : ['more', 'surprise'])
    assert.equal(new Set(round.filter((e) => e.shown).map((e) => e.size)).size, 1, `the circles differ: ${JSON.stringify(round)}`)
    assert.equal(await v.page.$$eval('#menu .out-row', (rows) => rows.map((row) => `${row.textContent} ${row.getAttribute('href')}`).join()), `GitHub https://github.com/icacerescai/shelfworn,Discord /discord/,${told.privacy},${told.rows}`)
    assert.deepEqual(await v.page.$eval('#other', (e) => [e.textContent, e.getAttribute('lang')]), told.circle)
    // The other language stands before the menu and the rest, and with those away, as on a page, where the menu was.
    const corner = await v.page.$eval('#more', (e) => e.getBoundingClientRect().right)
    if (screen === 'phone') {
      // One row at the top and one at the foot, both from 16 to 16.
      const box = (/** @type {string} */ what) => v.page.$eval(what, (e) => { const r = e.getBoundingClientRect(); return [Math.round(r.left), Math.round(innerWidth - r.right), Math.round(r.top), Math.round(innerHeight - r.bottom), Math.round(r.height)] })
      const [tabs, more, foot] = [await box('#tabs'), await box('#more'), await box('#foot')]
      assert.deepEqual([tabs[0], more[1], tabs[2], more[2], foot[0], foot[1], foot[3]], [16, 16, 16, 16, 16, 16, 16], `the two rows: ${JSON.stringify({ tabs, more, foot })}`)
      assert.deepEqual([tabs[4], more[4], foot[4]], [48, 48, 48])
    }
    const inCorner = (/** @type {boolean} */ there) => v.page.waitForFunction((corner, there) => (Math.abs(/** @type {HTMLElement} */ (document.querySelector('#other')).getBoundingClientRect().right - corner) < 2) === there, { timeout: 60000 }, corner, there)
    if (screen === 'desk') await inCorner(false)
    await v.page.$eval('[data-tab=support]', (e) => /** @type {HTMLElement} */ (e).click())
    if (screen === 'desk') await inCorner(true)
    // On a page the keys reach its links, and Enter opens them.
    await v.page.waitForFunction(() => !document.querySelector('#support-words')?.hasAttribute('inert'), { timeout: 60000 })
    const reached = []
    for (let i = 0; i < 12 && !reached.at(-1)?.startsWith('support-words'); i++) {
      await v.page.keyboard.press('Tab')
      reached.push(await v.page.evaluate(() => `${document.activeElement?.closest('section')?.id ?? ''}:${document.activeElement?.tagName}#${document.activeElement?.id}`))
    }
    assert.ok(reached.at(-1)?.startsWith('support-words'), `Tab never reaches the page: ${reached.join(' ')}`)
    await follows('#support-words a[href]')
    // The app's bar for what is in the hand would lie over the words.
    assert.equal(await v.page.$eval('#close-up', (e) => e.checkVisibility()), false, 'the bar of the app is over the page')
    // What is pressed on the page is read in every state it can be in.
    await readInEveryState(v.page, 'the page of support', 3)
    await v.page.$eval('[data-tab=download]', (e) => /** @type {HTMLElement} */ (e).click())
    await v.page.waitForFunction(() => !document.querySelector('#download-words')?.hasAttribute('inert'), { timeout: 60000 })
    await readInEveryState(v.page, 'the page of the download', 2)
    await v.page.$eval('[data-tab=collection]', (e) => /** @type {HTMLElement} */ (e).click())
    if (screen === 'desk') await inCorner(false)
    await v.page.waitForFunction(() => { const { state } = /** @type {any} */ (window).cds; return !state.chosen && !state.then && !state.back.length }, { timeout: 120000 })
    // Light and dark are one press away, in the app's menu. The site comes light, where an empty picture would not show.
    const light = () => v.page.evaluate(() => document.documentElement.dataset.theme === 'light')
    assert.equal(await light(), true, 'the site does not come light')
    await v.page.$eval('#more', (e) => /** @type {HTMLElement} */ (e).click()) // the app may have put its buttons away by now, as nothing moves
    await v.page.waitForSelector('#menu[open] .look-btn', { visible: true, timeout: 30000 })
    await readInEveryState(v.page, 'the menu', 3)
    // The third language is there on every screen, and turns the page to it and back to where it was.
    const speaks = () => v.page.evaluate(() => [document.documentElement.lang, document.querySelector('[data-tab=support]')?.textContent])
    const [was, third] = [await speaks(), path === '/ja/' ? ['es', 'Apoyar'] : ['ja', '支援']]
    assert.equal(await v.page.$eval('#menu .third-row', (e) => e.checkVisibility()), true, 'the third language is not in the menu')
    await v.page.$eval('#menu .third-row', (e) => /** @type {HTMLElement} */ (e).click())
    assert.deepEqual(await speaks(), third)
    for (let i = 0; i < 2 && (await speaks())[0] !== was[0]; i++) await v.page.$eval('#menu [data-say=other_name]', (e) => /** @type {HTMLElement} */ (e).click())
    if ((await speaks())[0] !== was[0]) await v.page.$eval('#menu .third-row', (e) => /** @type {HTMLElement} */ (e).click())
    assert.deepEqual(await speaks(), was)
    // The views are at the foot and not said again in the menu.
    assert.equal(await v.page.$eval('#menu .view-block', (e) => e.checkVisibility()), false, 'the menu says the views again')
    // With the menu open the circles of the foot go, and the glass under them with them.
    await v.page.waitForFunction(() => ['github', 'discord'].every((id) => getComputedStyle(/** @type {Element} */ (document.getElementById(id))).opacity === '0'), { timeout: 30000 })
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
// Who comes from a person's own page to look at the sample shelf has pressed already, and is not asked again. The crate that
// the page before kept without being asked is forgotten once; one chosen since is kept.
for (const [path, by, kept, opens] of /** @type {const} */ ([
  ['/', 'desk', { view: 'shelf' }, 'shelf'],
  ['/es/', 'phone', { view: 'crate' }, 'floor'],
  ['/', 'phone', { view: 'crate', 'floor-first': '1' }, 'crate']
])) {
  const v = await visit({ path, screen: by, reduced: true, hash: '#look', before: async (page) => { await page.evaluateOnNewDocument((kept) => { for (const [k, x] of Object.entries(kept)) localStorage.setItem(k, x) }, kept) } })
  try {
    await v.page.waitForFunction(() => !document.querySelector('#door') && /** @type {any} */ (window).cds?.shown() && !document.body.classList.contains('outside'), { timeout: 120000 })
    assert.equal(await v.page.evaluate(() => location.hash), '')
    assert.equal(await v.page.evaluate(() => /** @type {any} */ (window).cds.state.view), opens, 'it does not open in the view it should')
    assert.deepEqual(relevant(v.errors), [])
    console.log(`ok ${path}#look: the collection, with no door, on ${opens}`)
  } catch (error) {
    failures++
    console.error(`FAIL ${path}#look:`, error, v.errors)
  } finally {
    await v.close()
  }
}
// A shared address of a page of the site goes to it: the door is never seen.
for (const [path, by, page] of /** @type {const} */ ([['/', 'desk', 'download'], ['/es/', 'phone', 'support']])) {
  const v = await visit({
    path, screen: by, hash: `#${page}`, before: async (p) => {
      await p.evaluateOnNewDocument(() => {
        const look = () => {
          if (document.getElementById('enter')?.checkVisibility({ visibilityProperty: true })) Object.assign(window, { doorSeen: true })
          requestAnimationFrame(look)
        }
        requestAnimationFrame(look)
      })
    }
  })
  try {
    await v.page.waitForSelector(`#${page}-words:not([inert])`, { timeout: 120000 })
    assert.equal(await v.page.evaluate(() => 'doorSeen' in window), false, 'the door was shown')
    assert.equal(await v.page.$('#door'), null)
    // Upright, the language is in the menu, so a page keeps the button that opens it.
    if (by === 'phone') await v.page.waitForFunction(() => document.getElementById('more')?.checkVisibility({ opacityProperty: true, visibilityProperty: true }), { timeout: 30000 })
    assert.deepEqual(relevant(v.errors), [])
    console.log(`ok ${path}#${page}: straight to it, with no door`)
  } catch (error) {
    failures++
    console.error(`FAIL ${path}#${page}:`, error, v.errors)
  } finally {
    await v.close()
  }
}
// Without 3D the same page is flat, and still says whose the music is.
for (const [path, by] of /** @type {const} */ ([['/', /public domain, by [^.,]+(, [^.]+)?\. Their/], ['/es/', /dominio público, de [^.,]+(, [^.]+)?\. Las/], ['/ja/', /パブリック ドメインです \(アーティスト: [^)]+\)。ジャケット/]])) {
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
// The pages for who looks for one thing: whole at the narrowest, on a telephone and on a computer, by day and by night, with their picture, and all
// that is pressed is read and has room for a finger.
{
  const v = await visit({ path: findPaths[0], screen: 'desk', webgl: false, reduced: true })
  try {
    for (const path of findPaths) for (const theme of ['light', 'dark']) for (const width of [320, 393, 1440]) {
      const where = `${path} at ${width}, ${theme}`
      await v.page.evaluate((theme) => localStorage.setItem('theme', theme), theme)
      await v.page.setViewport({ width, height: 2400, isMobile: width < 1000, hasTouch: width < 1000 })
      await v.page.goto(new URL(path, v.page.url()).href, { waitUntil: 'load' })
      const seen = await v.page.evaluate(() => ({
        theme: document.documentElement.dataset.theme ?? 'dark', wide: document.documentElement.scrollWidth - innerWidth,
        cut: [...document.querySelectorAll('h1, h2, p, a')].filter((e) => e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).display !== 'inline').map((e) => e.textContent),
        drawn: /** @type {HTMLImageElement} */ (document.querySelector('#picture')).naturalWidth,
        small: [...document.querySelectorAll('a')].filter((e) => e.getBoundingClientRect().height < 44).map((e) => e.textContent)
      }))
      assert.deepEqual(seen, { theme, wide: 0, cut: [], drawn: 1600, small: [] }, where)
      await readInEveryState(v.page, where, 7)
    }
    assert.deepEqual(relevant(v.errors), [])
    assert.deepEqual(v.outside, [])
    console.log(`ok the ${findPaths.length} pages of web/find/, at three widths, by day and by night`)
  } catch (error) {
    failures++
    console.error('FAIL web/find/:', error, v.errors)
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
