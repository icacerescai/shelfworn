import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { openPage } from './browser.mjs'
import { pretendCollection } from './pretend.mjs'

const phase = process.argv.includes('--baseline') ? 'before' : 'after'
const dir = 'stages/qa-ui'
await mkdir(dir, { recursive: true })
const collection = pretendCollection(12)
collection.albums[0].title = ''
collection.albums[0].artist = ''
const { page, close } = await openPage({ width: 1366, height: 768, gpu: false, collection, query: 'auto', open: true })
try {
  await page.waitForFunction(() => /** @type {any} */ (window).cds.shown(), { timeout: 60000 })
  const out = []
  for (const skin of ['translucent', 'classic']) {
    await page.evaluate((skin) => { const c = /** @type {any} */ (window).cds; c.freeze(false); c.skin.set(skin); c.speak('es') }, skin)
    assert.equal(await page.evaluate(() => /** @type {any} */ (window).cds.albums[0].title), 'Temas sueltos')
    await page.keyboard.press('?')
    await new Promise((resolve) => setTimeout(resolve, 400))
    const active = await page.evaluate(() => {
      const e = /** @type {HTMLElement} */ (document.querySelector('#languages button[aria-pressed=true]'))
      return { focused: document.activeElement === e, mark: getComputedStyle(e, '::after').content }
    })
    await page.screenshot({ path: `${dir}/${phase}-${skin}-help.png` })
    await page.keyboard.press('Escape')
    await page.click('#more')
    await page.click('#menu .section-tab:nth-of-type(3)')
    await page.waitForSelector('#menu .appearance:not([hidden]) .choice button')
    const state = await page.evaluate(() => {
      const e = /** @type {HTMLElement} */ (document.querySelector('#menu .appearance .choice button[aria-pressed=true]'))
      e.focus()
      const marker = getComputedStyle(/** @type {Element} */ (e.firstElementChild), '::before')
      return { pressed: e.getAttribute('aria-pressed'), outline: getComputedStyle(e).outlineWidth, marker: marker.visibility }
    })
    await page.screenshot({ path: `${dir}/${phase}-${skin}-focus.png` })
    const other = await page.evaluate(() => {
      const e = /** @type {HTMLElement} */ (document.querySelector('#menu .appearance .choice button[aria-pressed=false]'))
      e.focus()
      const active = /** @type {HTMLElement} */ (document.querySelector('#menu .appearance .choice button[aria-pressed=true]'))
      return { focus: getComputedStyle(e).outlineWidth, active: getComputedStyle(/** @type {Element} */ (active.firstElementChild), '::before').visibility }
    })
    assert.deepEqual(other, { focus: '2px', active: 'visible' }, 'focus and active state remain distinct')
    await page.hover('#menu .appearance .choice button[aria-pressed=false]')
    await page.screenshot({ path: `${dir}/${phase}-${skin}-hover.png` })
    const cdp = await page.createCDPSession()
    const ax = await cdp.send('Accessibility.getFullAXTree')
    await writeFile(`${dir}/${phase}-${skin}-accessibility.json`, JSON.stringify(ax, null, 2))
    out.push({ skin, active, state })
    await page.click('#menu .section-tab:nth-of-type(4)')
    await page.$eval('#menu .setting button', (e) => /** @type {HTMLElement} */ (e).focus())
    const hintBefore = await page.$eval('.video-hint', e => e.textContent)
    await page.evaluate(() => /** @type {any} */ (window).cds.speak('en'))
    const hintAfter = await page.$eval('.video-hint', e => e.textContent)
    assert.ok(hintBefore && hintAfter && hintBefore !== hintAfter, 'video hint changes language')
    assert.notEqual(await page.evaluate(() => /** @type {any} */ (window).cds.albums[0].title), 'Temas sueltos')
    await page.keyboard.press('Escape')
    await page.keyboard.press('?')
    await page.screenshot({ path: `${dir}/${phase}-${skin}-help-en.png` })
    await page.keyboard.press('Escape')
  }
  await writeFile(`${dir}/${phase}-states.json`, JSON.stringify(out, null, 2))
  assert.ok(out.every(x => x.active.focused && x.active.mark !== 'none'), 'active help language is marked and focused')
  assert.ok(out.every(x => x.state.outline === '2px' && x.state.marker === 'hidden'), 'focused active choice has a ring without the overlaid marker')
  console.log('ok  language and menu focus states in both skins')
} finally { await close() }

