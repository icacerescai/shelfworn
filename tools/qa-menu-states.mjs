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
  await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }])
  await page.waitForFunction(() => /** @type {any} */ (window).cds.shown(), { timeout: 60000 })
  if (phase === 'before') await page.addStyleTag({ content: '#menu :is(.choice button, .tile)[aria-pressed=true]:focus span::before, #menu .section-tab[aria-current=page]:focus span::before { visibility: visible !important }' })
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
    await page.keyboard.press('Tab') // the ring is only for who uses the keys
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
    await page.evaluate(() => {
      const w = /** @type {any} */ (window)
      w.pad = { id: 'Vendor: 054c', connected: true, buttons: Array.from({ length: 17 }, () => ({ pressed: false })), axes: [0, 0, 0, 0] }
      Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: () => [w.pad] })
      const event = new Event('gamepadconnected'); Object.defineProperty(event, 'gamepad', { value: w.pad }); window.dispatchEvent(event)
    })
    await page.screenshot({ path: `${dir}/${phase}-${skin}-pad.png` })
    const cdp = await page.createCDPSession()
    const ax = await cdp.send('Accessibility.getFullAXTree')
    await writeFile(`${dir}/${phase}-${skin}-accessibility.json`, JSON.stringify(ax, null, 2))
    assert.ok(ax.nodes.some(n => n.role?.value === 'button' && n.properties?.some(p => p.name === 'pressed' && p.value?.value === 'true')), 'accessibility tree exposes the active choice')
    out.push({ skin, active, state })
    await page.click('#menu .section-tab:nth-of-type(2)')
    const disabled = await page.$eval('#menu button[disabled]', e => ({ opacity: getComputedStyle(e).opacity, cursor: getComputedStyle(e).cursor }))
    assert.ok(Number(disabled.opacity) < 0.5 && disabled.cursor === 'default', 'disabled controls are distinct')
    await page.screenshot({ path: `${dir}/${phase}-${skin}-disabled.png` })
    await page.click('#menu .section-tab:nth-of-type(3)')
    await page.click('#menu [data-sub=video]')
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
    for (const lang of ['en', 'es']) {
      await page.evaluate((lang) => { const w = /** @type {any} */ (window); w.cds.speak(lang); /** @type {HTMLDialogElement} */ (document.getElementById('music')).showModal() }, lang)
      const style = await page.$eval('#music', e => getComputedStyle(e).backgroundColor)
      const border = await page.$eval('#path', e => getComputedStyle(e).borderWidth)
      assert.equal(style, 'rgba(17, 14, 21, 0.97)')
      assert.equal(border, '1px')
      await page.screenshot({ path: `${dir}/${phase}-${skin}-music-${lang}.png` })
      await page.evaluate(() => /** @type {HTMLDialogElement} */ (document.getElementById('music')).close())
    }
  }
  await writeFile(`${dir}/${phase}-states.json`, JSON.stringify(out, null, 2))
  assert.ok(out.every(x => x.active.focused && x.active.mark !== 'none'), 'active help language is marked and focused')
  assert.ok(out.every(x => x.state.outline === '2px' && x.state.marker === 'hidden'), 'focused active choice has a ring without the overlaid marker')
  console.log('ok  language and menu focus states in both skins')
} finally { await close() }

