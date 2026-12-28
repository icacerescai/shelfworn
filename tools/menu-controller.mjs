import assert from 'node:assert/strict'
import { mkdir, readFile } from 'node:fs/promises'
import { openPage } from './browser.mjs'
import { pretendCollection } from './pretend.mjs'

// Real browser check for the Glass Sheet menu, second levels, controller hints, "?" button and 4-step tutorial.
// Pass --shots to save desktop (1280x720) and phone (360x800, 320x640, 800x360) captures in both languages.
const shots = process.argv.includes('--shots')
if (shots) await mkdir('shots/menu', { recursive: true })
const { version } = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'))

const { page, close } = await openPage({ width: 1280, height: 720, gpu: false, collection: pretendCollection(20), open: true })
try {
  await page.evaluate(async () => {
    const cds = /** @type {any} */ (window).cds
    cds.freeze(false)
    while (!cds.ready()) await new Promise((resolve) => setTimeout(resolve, 50))
    cds.freeze(true)
    cds.render()
    const state = /** @type {any} */ (window)
    state.testButtons = Array.from({ length: 17 }, () => ({ pressed: false }))
    state.testPad = null
    Object.defineProperty(navigator, 'getGamepads', { value: () => state.testPad ? [state.testPad] : [] })
  })
  await page.evaluate((v) => { /** @type {any} */ (window).shelfworn = { version: v } }, version)

  const setPad = async (/** @type {string | null} */ id) => {
    await page.evaluate((padId) => {
      const w = /** @type {any} */ (window)
      w.testPad = padId === null ? null : { id: padId, connected: true, buttons: w.testButtons, axes: [0, 0, 0, 0] }
      const event = new Event(padId === null ? 'gamepaddisconnected' : 'gamepadconnected')
      Object.defineProperty(event, 'gamepad', { value: w.testPad })
      window.dispatchEvent(event)
    }, id)
    await new Promise((resolve) => setTimeout(resolve, 150))
  }
  const pad = async (/** @type {number} */ i) => {
    await page.evaluate((n) => { /** @type {any} */ (window).testButtons[n].pressed = true }, i)
    await new Promise((resolve) => setTimeout(resolve, 120))
    await page.evaluate((n) => { /** @type {any} */ (window).testButtons[n].pressed = false }, i)
    await new Promise((resolve) => setTimeout(resolve, 120))
  }
  /** The phone's sheet slides in from under the screen: a tap aimed at a tab before it is there falls on what comes after it. */
  const sheetThere = () => page.waitForFunction(() => { const m = /** @type {HTMLDialogElement} */ (document.querySelector('#menu')); return m.open && m.getAnimations({ subtree: true }).every((a) => a.playState !== 'running') }, { timeout: 10000 })
  /** It is closed, and has been told so: what it does then is done. */
  const menuClosed = () => page.waitForFunction(() => !/** @type {HTMLDialogElement} */ (document.querySelector('#menu')).open, { timeout: 10000 }).then(() => new Promise((resolve) => setTimeout(resolve, 60)))

  // 1. First-run 4-step tutorial: appears once on a fresh profile, advances on real actions, can be skipped and repeated.
  await page.waitForFunction(() => !/** @type {HTMLElement} */ (document.getElementById('tutorial')).hidden, { timeout: 10000 })
  assert.equal(await page.evaluate(() => /** @type {any} */ (window).cds.tutorial.step()), 0)
  if (shots) {
    await page.evaluate(() => { /** @type {any} */ (window).cds.hud.come(); /** @type {any} */ (window).cds.render() })
    await page.screenshot({ path: 'shots/menu/en-1280x720-tutorial-step1.png' })
  }
  await page.keyboard.press('Escape')
  assert.equal(await page.$eval('#tutorial', (e) => /** @type {HTMLElement} */ (e).hidden), true, 'Escape skips tutorial')
  assert.equal(await page.evaluate(() => localStorage.getItem('tutorial')), 'skipped')

  // "?" button opens Menu directly to Help; Interactive guide repeats the 4-step tutorial from step 1.
  await page.evaluate(() => /** @type {any} */ (window).cds.hud.come(60000))
  await page.$eval('#help-button', (e) => /** @type {HTMLElement} */ (e).click())
  assert.equal(await page.$eval('#menu', (e) => /** @type {HTMLDialogElement} */ (e).open), true)
  assert.equal(await page.$eval('#menu .section-tab[aria-current=page]', (e) => e.textContent), 'Help')
  await page.$eval('#menu [data-act=tutorial]', (e) => /** @type {HTMLElement} */ (e).click())
  assert.equal(await page.$eval('#menu', (e) => /** @type {HTMLDialogElement} */ (e).open), false)
  assert.equal(await page.evaluate(() => /** @type {any} */ (window).cds.tutorial.step()), 0, 'Help repeats tutorial from step 0')
  await page.keyboard.press('ArrowRight')
  assert.equal(await page.evaluate(() => /** @type {any} */ (window).cds.tutorial.step()), 1, 'browsing advances tutorial to step 2')
  await page.evaluate(() => /** @type {any} */ (window).cds.tutorial.done('open'))
  assert.equal(await page.evaluate(() => /** @type {any} */ (window).cds.tutorial.step()), 2)
  await page.evaluate(() => /** @type {any} */ (window).cds.tutorial.done('play'))
  assert.equal(await page.evaluate(() => /** @type {any} */ (window).cds.tutorial.step()), 3)
  await page.$eval('#more', (e) => /** @type {HTMLElement} */ (e).click())
  assert.equal(await page.evaluate(() => /** @type {any} */ (window).cds.tutorial.active()), false, 'opening menu finishes step 4')
  assert.equal(await page.evaluate(() => localStorage.getItem('tutorial')), 'done')
  await page.$eval('#menu', (e) => /** @type {HTMLDialogElement} */ (e).close())
  await menuClosed()

  // 2. Lyrics unit-on-page check (preserved from existing CI; runs with modal dialog closed).
  const lyricCheck = await page.evaluate(async () => {
    const { createVerses } = await import(/** @type {string} */ ('/src/verses.js'))
    const { Vector3 } = await import(/** @type {string} */ ('three'))
    const marker = document.body.appendChild(document.createElement('div'))
    const chosen = /** @type {number[]} */ ([])
    const lyrics = createVerses(marker, (/** @type {number} */ at) => chosen.push(at), () => true)
    lyrics.bring({ lines: ['First', 'Second'], times: [2, 12] })
    lyrics.show(1)
    lyrics.place({ from: new Vector3(0, 0, 1), right: new Vector3(10, 0, 0), up: new Vector3(0, -10, 0) })
    lyrics.light(0)
    const box = /** @type {HTMLElement} */ (marker.nextElementSibling)
    const synced = [...box.querySelectorAll('p')]
    synced[1].click()
    const focused = lyrics.focus(1)
    const activated = lyrics.activate()
    const clickable = synced.every((line) => line.classList.contains('seek-line'))
    lyrics.bring({ lines: ['Plain'], times: null })
    const plain = /** @type {HTMLParagraphElement} */ (box.querySelector('p'))
    plain.click()
    const result = { clickable, focused, activated, chosen, plain: plain.classList.contains('seek-line'), plainFocus: lyrics.focus(1) }
    box.remove()
    marker.remove()
    return result
  })
  assert.deepEqual(lyricCheck, { clickable: true, focused: true, activated: true, chosen: [12, 2], plain: false, plainFocus: false })

  // 3. Single fuchsia block per screen: only on open section tab, never on selected choices inside #menu.
  await page.$eval('#more', (e) => /** @type {HTMLElement} */ (e).click())
  const activeStyle = await page.$eval('#menu .section-tab[aria-current=page]', (e) => {
    const style = getComputedStyle(e)
    const marker = getComputedStyle(/** @type {Element} */ (e.firstElementChild), '::before')
    return { background: style.backgroundColor, color: style.color, marker: marker.content, mark: marker.backgroundColor }
  })
  assert.equal(activeStyle.background, 'rgba(0, 0, 0, 0)')
  assert.deepEqual([activeStyle.marker, activeStyle.mark], ['""', 'rgb(224, 86, 143)'])
  const innerFuchsia = await page.$$eval('#menu .choice button[aria-pressed=true] span', (spans) =>
    spans.filter((s) => getComputedStyle(s, '::before').backgroundColor === 'rgb(224, 86, 143)').length
  )
  assert.equal(innerFuchsia, 0, 'no extra fuchsia blocks on selected choices inside the menu')

  // Controller vendor labels & hidden closed-menu hints while menu is open.
  assert.equal(await page.$eval('.menu-prompts', (e) => /** @type {HTMLElement} */ (e).hidden), true)
  assert.equal(await page.$eval('.section-arrow', (e) => e.textContent), '←')
  for (const [id, expected, right, menuLabel] of [['Vendor: 045e', 'LB', 'RB', '≡'], ['Vendor: 054c', 'L1', 'R1', 'Options'], ['Unknown', 'L', 'R', 'Menu']]) {
    await setPad(id)
    assert.ok((await page.$eval('.section-arrow', (e) => e.textContent))?.includes(expected))
    assert.equal(await page.$eval('.menu-prompts', (e) => /** @type {HTMLElement} */ (e).hidden), false)
    assert.equal(await page.$eval('.view-pad-left', (e) => e.textContent), expected)
    assert.equal(await page.$eval('.view-pad-right', (e) => e.textContent), right)
    assert.ok((await page.$eval('.menu-pad-hint', (e) => e.textContent))?.startsWith(`${menuLabel}:`))
    assert.equal(await page.$eval('.view-pad-left', (e) => getComputedStyle(e).display), 'none')
  }
  await setPad(null)
  assert.equal(await page.$eval('.menu-prompts', (e) => /** @type {HTMLElement} */ (e).hidden), true)
  for (const selector of ['.view-pad-left', '.view-pad-right', '.menu-pad-hint']) assert.equal(await page.$eval(selector, (e) => /** @type {HTMLElement} */ (e).hidden), true)

  // 4. Controller navigation across all 3 sections, Size control, and both Level 2 subviews.
  await setPad('Wireless Controller (Vendor: 054c Product: 0ce6)')
  await pad(9)
  assert.equal(await page.$eval('#menu', (e) => /** @type {HTMLDialogElement} */ (e).open), false)
  for (const selector of ['.view-pad-left', '.view-pad-right', '.menu-pad-hint']) assert.equal(await page.$eval(selector, (e) => getComputedStyle(e).display === 'none'), false)
  await page.evaluate(() => { document.body.classList.add('quiet'); document.body.classList.remove('coming') })
  await new Promise((resolve) => setTimeout(resolve, 350))
  assert.equal(await page.$eval('#more', (e) => getComputedStyle(e).opacity), '1')
  await page.evaluate(() => document.body.classList.remove('quiet'))
  const view = await page.evaluate(() => /** @type {any} */ (window).cds.state.view)
  await pad(5)
  assert.notEqual(await page.evaluate(() => /** @type {any} */ (window).cds.state.view), view)
  await pad(4)
  assert.equal(await page.evaluate(() => /** @type {any} */ (window).cds.state.view), view)

  await pad(9)
  assert.equal(await page.$eval('#menu', (e) => /** @type {HTMLDialogElement} */ (e).open), true)
  // Focused active tab suppresses fuchsia block so white border and fuchsia never clash.
  const focusedTabMarker = await page.$eval('#menu .section-tab[aria-current=page] span', (e) => getComputedStyle(e, '::before').visibility)
  assert.equal(focusedTabMarker, 'hidden', 'white focus border hides fuchsia block on focused section tab')

  /** The icon of a button that is only an icon stands in its middle. @param {string} where @param {number} count how many such buttons are in sight */
  const centred = async (where, count) => {
    await page.waitForFunction(() => /** @type {Element} */ (document.querySelector('#menu')).getAnimations({ subtree: true }).every((a) => a.playState !== 'running'), { timeout: 10000 })
    const off = await page.$$eval('#menu :is(.tbtn, .round, .jump-btn, .size-step)', (all) => all.filter((e) => e.getClientRects().length).map((e) => {
      const [button, icon] = [e, /** @type {Element} */ (e.querySelector('svg'))].map((part) => part.getBoundingClientRect())
      return { act: /** @type {HTMLElement} */ (e).dataset.act, x: icon.x + icon.width / 2 - button.x - button.width / 2, y: icon.y + icon.height / 2 - button.y - button.height / 2 }
    }))
    assert.equal(off.length, count, `${where}: ${JSON.stringify(off)}`)
    assert.deepEqual(off.filter((o) => Math.abs(o.x) > 1 || Math.abs(o.y) > 1), [], `${where}: icons off their button's centre`)
  }
  /** The size readout, and whether Normal size has nothing to do. */
  const size = () => page.evaluate(() => [document.querySelector('#menu .size-value')?.textContent, /** @type {HTMLButtonElement} */ (document.querySelector('#menu [data-act=normal]')).disabled])

  await pad(5)
  assert.equal(await page.$eval('#menu .section-tab[aria-current=page]', (e) => e.textContent), 'Look & Video')
  await pad(4)
  assert.equal(await page.$eval('#menu .section-tab[aria-current=page]', (e) => e.textContent), 'Collection')
  await pad(13)
  assert.ok(await page.evaluate(() => document.activeElement?.closest('#menu .main')), 'D-pad down enters Music options')
  await centred('desktop Music', 8)
  for (const jump of ['first', 'groupBefore', 'groupAfter', 'last']) {
    const label = await page.$eval(`#menu [data-act=${jump}]`, (e) => e.getAttribute('aria-label'))
    assert.ok(label?.trim(), `${jump} has accessible label`)
    await page.$eval(`#menu [data-act=${jump}]`, (e) => /** @type {HTMLElement} */ (e).click())
    assert.equal(await page.$eval('#menu', (e) => /** @type {HTMLDialogElement} */ (e).open), true, `${jump} keeps menu open`)
  }

  // Look & Video: Size control (closer, farther below 100%, and normal reset) + Movement sounds + Level 2 Fine-tune.
  await page.$$eval('#menu .section-tab', (tabs) => /** @type {HTMLElement} */ (tabs[1]).click())
  assert.equal(await page.$eval('#menu [data-act=farther]', (e) => /** @type {HTMLButtonElement} */ (e).disabled), false, 'Farther is enabled at normal size')
  assert.deepEqual(await size(), ['100%', true], 'a PC is at its normal size')
  await centred('desktop Look', 2)
  await page.$eval('#menu [data-act=farther]', (e) => /** @type {HTMLElement} */ (e).click())
  assert.ok(await page.evaluate(() => /** @type {any} */ (window).cds.zoom.toZ < 1), 'Size - goes farther than normal')
  await page.$eval('#menu [data-act=normal]', (e) => /** @type {HTMLElement} */ (e).click())
  assert.equal(await page.evaluate(() => /** @type {any} */ (window).cds.zoom.toZ), 1, 'Size Normal resets from farther')
  await page.$eval('#menu [data-act=closer]', (e) => /** @type {HTMLElement} */ (e).click())
  assert.ok(await page.evaluate(() => /** @type {any} */ (window).cds.zoom.toZ > 1), 'Size + zooms in')
  await page.$eval('#menu [data-act=normal]', (e) => /** @type {HTMLElement} */ (e).click())
  assert.equal(await page.evaluate(() => /** @type {any} */ (window).cds.zoom.toZ), 1, 'Size Normal resets zoom')

  const effectSlider = '#menu .appearance input[type=range]'
  await page.$eval(effectSlider, (e) => /** @type {HTMLInputElement} */ (e).focus())
  await pad(14)
  assert.ok(Number(await page.$eval(effectSlider, (e) => /** @type {HTMLInputElement} */ (e).value)) < 1)
  assert.equal(await page.evaluate(() => localStorage.getItem('touch-volume')), await page.$eval(effectSlider, (e) => /** @type {HTMLInputElement} */ (e).value))
  assert.equal(await page.evaluate(() => localStorage.getItem('volume')), null)

  await page.$eval('#menu [data-sub=video]', (e) => /** @type {HTMLElement} */ (e).click())
  assert.equal(await page.$eval('#menu .video-fine', (e) => /** @type {HTMLElement} */ (e).hidden), false)
  await page.$eval('#menu .setting[data-setting=cap] button[data-key="30"]', (e) => /** @type {HTMLElement} */ (e).click())
  assert.equal(await page.$eval('#menu', (e) => /** @type {HTMLDialogElement} */ (e).open), true)
  assert.equal(await page.evaluate(() => /** @type {HTMLElement} */ (document.activeElement).dataset.key), '30')
  await pad(1)
  assert.equal(await page.$eval('#menu', (e) => /** @type {HTMLDialogElement} */ (e).open), true, 'first Circle exits Level 2 to Level 1')
  assert.equal(await page.$eval('#menu .video-fine', (e) => /** @type {HTMLElement} */ (e).hidden), true)
  await pad(1)
  assert.equal(await page.$eval('#menu', (e) => /** @type {HTMLDialogElement} */ (e).open), false, 'second Circle closes menu')
  await menuClosed()

  // 5. Desktop captures (1280x720) in EN and ES across all sections, Level 2, controller focus, and "?" shelf.
  for (const lang of ['en', 'es']) {
    await page.$eval('#more', (e) => /** @type {HTMLElement} */ (e).click())
    assert.equal(await page.$eval('#menu .section-tab', (e) => e.getAttribute('aria-current')), 'page', 'opened again, it is at its first section')
    await page.$$eval('#menu .section-tab', (tabs) => /** @type {HTMLElement} */ (tabs[2]).click())
    await page.waitForFunction(() => { const m = /** @type {HTMLDialogElement} */ (document.querySelector('#menu')); return m.open && m.getAnimations({ subtree: true }).every((a) => a.playState !== 'running') }, { timeout: 10000 })
    await page.click(`#menu .menu-help .language [data-key=${lang}]`)
    assert.ok((await page.$eval('.menu-help .about-line', (e) => e.textContent))?.includes(`Shelfworn ${version}`))

    for (const mode of ['keyboard', 'dualsense']) {
      await setPad(mode === 'dualsense' ? 'Wireless Controller (Vendor: 054c Product: 0ce6)' : null)
      for (let i = 0; i < 3; i++) {
        await page.$$eval('#menu .section-tab', (tabs, n) => /** @type {HTMLElement} */ (tabs[n]).click(), i)
        await new Promise((resolve) => setTimeout(resolve, 160))
        if (mode === 'dualsense' && i === 0) await page.$eval('#menu .main .choice button[aria-pressed=true]', (e) => /** @type {HTMLElement} */ (e).focus())
        const selected = await page.$$eval('#menu .section-tab', (tabs) => tabs.map((e) => ({ current: e.getAttribute('aria-current'), marker: getComputedStyle(/** @type {Element} */ (e.firstElementChild), '::before').backgroundColor })))
        assert.equal(selected.filter((item) => item.marker === 'rgb(224, 86, 143)' && item.current === 'page').length, 1)
        assert.ok(selected.filter((item) => item.current !== 'page').every((item) => item.marker !== 'rgb(224, 86, 143)'))
        assert.equal(await page.$eval('.menu-prompts', (e) => /** @type {HTMLElement} */ (e).hidden), mode === 'keyboard')
        if (shots) {
          await page.evaluate(() => /** @type {any} */ (window).cds.render())
          await page.screenshot({ path: `shots/menu/desk-${lang}-${['music', 'look', 'help'][i]}-${mode}.png` })
        }
        if (shots && mode === 'keyboard' && i === 1) {
          await page.$eval('#menu [data-sub=video]', (e) => /** @type {HTMLElement} */ (e).click())
          await new Promise((resolve) => setTimeout(resolve, 120))
          await page.evaluate(() => /** @type {any} */ (window).cds.render())
          await page.screenshot({ path: `shots/menu/desk-${lang}-video-l2.png` })
          await page.$eval('#menu .video-fine .sub-back', (e) => /** @type {HTMLElement} */ (e).click())
        }
      }
      await page.$eval('#menu', (e) => /** @type {HTMLDialogElement} */ (e).close())
      await menuClosed()
      await page.evaluate(() => { document.body.classList.remove('quiet'); /** @type {any} */ (window).cds.hud.come(60000); /** @type {any} */ (window).cds.render() })
      await page.waitForFunction(() => Number(getComputedStyle(/** @type {Element} */ (document.querySelector('#more'))).opacity) > 0.98, { timeout: 10000 })
      if (shots && mode === 'keyboard') {
        await page.screenshot({ path: `shots/menu/desk-${lang}-closed-help-trigger.png` })
        if (lang === 'es') {
          await page.evaluate(() => { /** @type {any} */ (window).cds.tutorial.start({ manual: true, hasDiscs: true, blocked: false }); /** @type {any} */ (window).cds.render() })
          await new Promise((resolve) => setTimeout(resolve, 120))
          await page.screenshot({ path: 'shots/menu/es-1280x720-tutorial-step1.png' })
          await page.evaluate(() => /** @type {any} */ (window).cds.tutorial.skip())
        }
      }
      if (mode === 'keyboard') await page.$eval('#more', (e) => /** @type {HTMLElement} */ (e).click())
    }
  }

  // 6. Phone captures (360x800 portrait, 320x640 narrow, 800x360 landscape) in EN and ES.
  await setPad(null)
  await page.setViewport({ width: 360, height: 800, deviceScaleFactor: 2, isMobile: true, hasTouch: true })
  // Flipping hasTouch reloads the page in Chromium; wait for window.cds to finish loading.
  await page.waitForFunction(() => /** @type {any} */ (window).cds?.ready?.(), { timeout: 60000 })
  await page.evaluate((v) => { /** @type {any} */ (window).shelfworn = { version: v }; /** @type {any} */ (window).cds.freeze(true); /** @type {any} */ (window).cds.fit(); /** @type {any} */ (window).cds.render() }, version)
  await new Promise((resolve) => setTimeout(resolve, 350))
  for (const lang of ['en', 'es']) {
    await page.evaluate((l) => /** @type {any} */ (window).cds.speak(l), lang)
    await page.evaluate(() => { document.body.classList.remove('quiet'); /** @type {any} */ (window).cds.hud.come(60000); /** @type {any} */ (window).cds.render() })
    await new Promise((resolve) => setTimeout(resolve, 250))
    if (shots) await page.screenshot({ path: `shots/menu/phone-${lang}-360x800-shelf-help.png` })
    await page.evaluate(() => /** @type {any} */ (window).cds.tutorial.start({ manual: true, hasDiscs: true, blocked: false }))
    await new Promise((resolve) => setTimeout(resolve, 150))
    if (shots) await page.screenshot({ path: `shots/menu/phone-${lang}-360x800-tutorial-step1.png` })
    await page.evaluate(() => /** @type {any} */ (window).cds.tutorial.skip())

    await page.tap('#more')
    await sheetThere()
    const tabHandles = await page.$$('#menu .section-tab')
    for (let i = 0; i < 3; i++) {
      await tabHandles[i].tap()
      await new Promise((resolve) => setTimeout(resolve, 160))
      const fit = await page.$eval('#menu', (e) => ({ ov: e.scrollWidth - e.clientWidth, blur: getComputedStyle(e).backdropFilter }))
      assert.ok(fit.ov <= 1, `phone 360px overflow on ${lang} tab ${i}`)
      assert.equal(fit.blur, 'none', 'phone menu uses flat smoked glass with no blur')
      if (i === 0) {
        const jumpBoxes = await page.$$eval('#menu .jump-btn', (all) => all.map((e) => { const r = e.getBoundingClientRect(); return { act: /** @type {HTMLElement} */ (e).dataset.act, w: r.width, h: r.height } }))
        assert.equal(jumpBoxes.length, 4, 'four shelf jump buttons in Music')
        assert.ok(jumpBoxes.every((b) => b.w >= 48 && b.h >= 48), `jump targets >= 48px on phone (${JSON.stringify(jumpBoxes)})`)
        await centred(`phone Music ${lang}`, 8)
      }
      if (i === 1) {
        assert.deepEqual(await size(), [lang === 'es' ? '80 %' : '80%', true], 'a phone held upright is at its normal size, farther than a PC')
        await centred(`phone Look ${lang}`, 2)
      }
      if (shots) {
        await page.evaluate(() => /** @type {any} */ (window).cds.render())
        await page.screenshot({ path: `shots/menu/phone-${lang}-360x800-${['music', 'look', 'help'][i]}.png` })
        if (i === 1) {
          await page.$eval('#menu [data-sub=video]', (e) => e.scrollIntoView({ block: 'center' }))
          await page.tap('#menu [data-sub=video]')
          await new Promise((resolve) => setTimeout(resolve, 120))
          await page.screenshot({ path: `shots/menu/phone-${lang}-360x800-video-l2.png` })
          await page.tap('#menu .video-fine .sub-back')
        }
        if (i === 2) {
          await page.$eval('#menu [data-sub=controls]', (e) => e.scrollIntoView({ block: 'center' }))
          await page.tap('#menu [data-sub=controls]')
          await new Promise((resolve) => setTimeout(resolve, 120))
          await page.screenshot({ path: `shots/menu/phone-${lang}-360x800-controls-l2.png` })
          await page.tap('#menu .help-controls .sub-back')
        }
      }
    }
    await page.$eval('#menu', (e) => /** @type {HTMLDialogElement} */ (e).close())
    await menuClosed()
  }
  if (shots) {
    // 320px narrow + 800x360 landscape Music and Look captures in EN and ES.
    for (const lang of ['en', 'es']) {
      await page.evaluate((l) => /** @type {any} */ (window).cds.speak(l), lang)
      await page.setViewport({ width: 320, height: 640, deviceScaleFactor: 2, isMobile: true, hasTouch: true })
      await page.evaluate(() => { /** @type {any} */ (window).cds.fit(); /** @type {any} */ (window).cds.hud.come(60000); /** @type {any} */ (window).cds.render() })
      await new Promise((resolve) => setTimeout(resolve, 150))
      await page.tap('#more')
      await sheetThere()
      await (await page.$$('#menu .section-tab'))[0].tap()
      await new Promise((resolve) => setTimeout(resolve, 450))
      const narrowJumps = await page.$$eval('#menu .jump-btn', (all) => all.map((e) => { const r = e.getBoundingClientRect(); return { w: r.width, h: r.height } }))
      assert.ok(narrowJumps.every((b) => b.w >= 48 && b.h >= 48), `320px jump targets >= 48px (${lang}: ${JSON.stringify(narrowJumps)})`)
      await page.evaluate(() => /** @type {any} */ (window).cds.render())
      await page.screenshot({ path: `shots/menu/phone-${lang}-320x640-music.png` })
      if (lang === 'es') {
        await (await page.$$('#menu .section-tab'))[1].tap()
        await new Promise((resolve) => setTimeout(resolve, 200))
        await page.evaluate(() => /** @type {any} */ (window).cds.render())
        await page.screenshot({ path: 'shots/menu/phone-es-320x640-look.png' })
        await (await page.$$('#menu .section-tab'))[0].tap()
      }
      await page.setViewport({ width: 800, height: 360, deviceScaleFactor: 2, isMobile: true, hasTouch: true })
      await page.evaluate(() => { /** @type {any} */ (window).cds.fit(); /** @type {any} */ (window).cds.render() })
      await new Promise((resolve) => setTimeout(resolve, 450))
      await page.evaluate(() => /** @type {any} */ (window).cds.render())
      await page.screenshot({ path: `shots/menu/phone-${lang}-800x360-landscape-music.png` })
      if (lang === 'es') {
        await (await page.$$('#menu .section-tab'))[1].tap()
        await new Promise((resolve) => setTimeout(resolve, 200))
        await page.evaluate(() => /** @type {any} */ (window).cds.render())
        await page.screenshot({ path: 'shots/menu/phone-es-800x360-landscape-look.png' })
      }
      await page.$eval('#menu', (e) => /** @type {HTMLDialogElement} */ (e).close())
      await menuClosed()
    }
  }
  console.log('ok  menu sections, second levels, single fuchsia mark, Size control, tutorial and "?" trigger passed')
} finally {
  await close()
}
