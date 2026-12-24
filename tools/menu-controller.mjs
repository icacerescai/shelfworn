import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { readFile } from 'node:fs/promises'
import { openPage } from './browser.mjs'
import { pretendCollection } from './pretend.mjs'

// The pictures are for a person: node tools/menu-controller.mjs --shots
const shots = process.argv.includes('--shots')
if (shots) await mkdir('shots/menu', { recursive: true })
const { version } = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'))
for (const [width, height] of [[1366, 768], [1920, 1080]]) {
  const { page, close } = await openPage({ width, height, gpu: false, collection: pretendCollection(20), open: true })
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
    await page.evaluate((version) => { /** @type {any} */ (window).shelfworn = { version } }, version)
    const setPad = async (/** @type {string | null} */ id) => {
      await page.evaluate((id) => {
        const w = /** @type {any} */ (window)
        w.testPad = id === null ? null : { id, connected: true, buttons: w.testButtons, axes: [0, 0, 0, 0] }
        const event = new Event(id === null ? 'gamepaddisconnected' : 'gamepadconnected')
        Object.defineProperty(event, 'gamepad', { value: w.testPad })
        window.dispatchEvent(event)
      }, id)
      await new Promise((resolve) => setTimeout(resolve, 150))
    }
    const pad = async (/** @type {number} */ i) => {
      await page.evaluate((i) => { /** @type {any} */ (window).testButtons[i].pressed = true }, i)
      await new Promise((resolve) => setTimeout(resolve, 120))
      await page.evaluate((i) => { /** @type {any} */ (window).testButtons[i].pressed = false }, i)
      await new Promise((resolve) => setTimeout(resolve, 120))
    }
    // The browser says that a dialog closed with its next picture, and only then is the menu back at its first
    // section. Opened again before that, it would lose the section just chosen.
    const menuClosed = () => page.waitForFunction(() => !/** @type {HTMLDialogElement} */ (document.querySelector('#menu')).open && document.querySelector('#menu .section-tab')?.getAttribute('aria-current') === 'page', { timeout: 10000 })
    // What a pad does is the same at any size: once. How the menu looks is seen at both.
    if (width === 1366) {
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
      await page.$eval('#more', (e) => /** @type {HTMLElement} */ (e).click())
      const activeStyle = await page.$eval('#menu .section-tab[aria-current=page]', (e) => {
        const style = getComputedStyle(e)
        const marker = getComputedStyle(/** @type {Element} */ (e.firstElementChild), '::before')
        return { background: style.backgroundColor, color: style.color, marker: marker.content, mark: marker.backgroundColor }
      })
      assert.equal(activeStyle.background, 'rgba(0, 0, 0, 0)', 'the open section has no pill, only the marker the other choices have')
      assert.deepEqual([activeStyle.marker, activeStyle.mark], ['""', 'rgb(224, 86, 143)'])
      assert.equal(await page.$eval('.menu-prompts', (e) => /** @type {HTMLElement} */ (e).hidden), true)
      assert.equal(await page.$eval('.menu-help .help-intro:nth-of-type(4)', (e) => /** @type {HTMLElement} */ (e).hidden), true)
      assert.equal(await page.$eval('.section-arrow', (e) => e.textContent), '←')
      for (const [id, expected, right, menu] of [['Vendor: 045e', 'LB', 'RB', '≡'], ['Vendor: 054c', 'L1', 'R1', 'Options'], ['Unknown', 'L', 'R', 'Menu']]) {
        await setPad(id)
        assert.ok((await page.$eval('.section-arrow', (e) => e.textContent))?.includes(expected))
        assert.equal(await page.$eval('.menu-prompts', (e) => /** @type {HTMLElement} */ (e).hidden), false)
        assert.equal(await page.$eval('.view-pad-left', (e) => e.textContent), expected)
        assert.equal(await page.$eval('.view-pad-right', (e) => e.textContent), right)
        assert.ok((await page.$eval('.menu-pad-hint', (e) => e.textContent))?.startsWith(`${menu}:`))
        assert.equal(await page.$eval('.view-pad-left', (e) => getComputedStyle(e).display), 'none', 'the closed-menu hint is hidden while the menu is open')
      }
      await setPad(null)
      assert.equal(await page.$eval('.menu-prompts', (e) => /** @type {HTMLElement} */ (e).hidden), true)
      for (const selector of ['.view-pad-left', '.view-pad-right', '.menu-pad-hint']) assert.equal(await page.$eval(selector, (e) => /** @type {HTMLElement} */ (e).hidden), true)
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
      await pad(5)
      assert.equal(await page.$eval('#menu .section-tab[aria-current=page]', (e) => e.textContent), 'Appearance')
      await pad(4)
      assert.equal(await page.$eval('#menu .section-tab[aria-current=page]', (e) => e.textContent), 'Music')
      await pad(13)
      assert.ok(await page.evaluate(() => document.activeElement?.closest('#menu .main')), 'D-pad down from a section enters its options')
      const firstFocus = await page.evaluate(() => document.activeElement?.getAttribute('aria-label'))
      await page.evaluate(() => { /** @type {any} */ (window).testPad.axes[1] = 0.9 })
      await new Promise((resolve) => setTimeout(resolve, 170))
      await page.evaluate(() => { /** @type {any} */ (window).testPad.axes[1] = 0 })
      await new Promise((resolve) => setTimeout(resolve, 100))
      assert.notEqual(await page.evaluate(() => document.activeElement?.getAttribute('aria-label')), firstFocus, 'left stick moves among options')
      await page.$$eval('#menu .section-tab', (tabs) => /** @type {HTMLElement} */ (tabs[1]).click())
      const effectSlider = '#menu .appearance input[type=range]'
      await page.$eval(effectSlider, (e) => /** @type {HTMLInputElement} */ (e).focus())
      await pad(14)
      assert.ok(Number(await page.$eval(effectSlider, (e) => /** @type {HTMLInputElement} */ (e).value)) < 1)
      assert.equal(await page.evaluate(() => localStorage.getItem('touch-volume')), await page.$eval(effectSlider, (e) => /** @type {HTMLInputElement} */ (e).value))
      assert.equal(await page.evaluate(() => localStorage.getItem('volume')), null)
      assert.equal(await page.$eval('#menu', (e) => /** @type {HTMLDialogElement} */ (e).open), true)
      await page.$$eval('#menu .section-tab', (tabs) => /** @type {HTMLElement} */ (tabs[2]).click())
      await page.$eval('#menu .setting[data-setting=cap] button[data-key="30"]', (e) => /** @type {HTMLElement} */ (e).click())
      assert.equal(await page.$eval('#menu', (e) => /** @type {HTMLDialogElement} */ (e).open), true)
      assert.equal(await page.evaluate(() => /** @type {HTMLElement} */ (document.activeElement).dataset.key), '30')
      await pad(1)
      assert.equal(await page.$eval('#menu', (e) => /** @type {HTMLDialogElement} */ (e).open), false)
      await menuClosed()
    }
    for (const lang of ['en', 'es']) {
      await page.$eval('#more', (e) => /** @type {HTMLElement} */ (e).click())
      await page.$$eval('#menu .section-tab', (tabs) => /** @type {HTMLElement} */ (tabs[3]).click())
      // What moves cannot be clicked: the menu unfolds, and so does its section.
      await page.waitForFunction(() => { const menu = /** @type {HTMLDialogElement} */ (document.querySelector('#menu')); return menu.open && menu.getAnimations({ subtree: true }).every((a) => a.playState !== 'running') }, { timeout: 10000 })
      await page.click(`#menu .menu-help .language [data-key=${lang}]`)
      assert.ok((await page.$eval('.menu-help .help-intro', (e) => e.textContent))?.includes(`Shelfworn ${version}`))
      for (const mode of ['keyboard', 'dualsense']) {
        await setPad(mode === 'dualsense' ? 'Wireless Controller (Vendor: 054c Product: 0ce6)' : null)
        for (let i = 0; i < 4; i++) {
          await page.$$eval('#menu .section-tab', (tabs, n) => /** @type {HTMLElement} */ (tabs[n]).click(), i)
          await new Promise((resolve) => setTimeout(resolve, 200))
          const selected = await page.$$eval('#menu .section-tab', (tabs) => tabs.map((e) => ({ current: e.getAttribute('aria-current'), background: getComputedStyle(e).backgroundColor, marker: getComputedStyle(/** @type {Element} */ (e.firstElementChild), '::before').backgroundColor })))
          assert.equal(selected.filter((item) => item.marker === 'rgb(224, 86, 143)' && item.current === 'page').length, 1)
          assert.ok(selected.every((item) => item.background === 'rgba(0, 0, 0, 0)'), 'no section is a pill')
          assert.ok(selected.filter((item) => item.current !== 'page').every((item) => item.marker !== 'rgb(224, 86, 143)'))
          if (i === 2) {
            await page.$eval('#menu .menu-pages', (e) => { e.scrollTop = e.scrollHeight })
            const markers = await page.$$eval('#menu .video .choice button[aria-pressed=true]', (buttons) => buttons.map((e) => {
              const label = /** @type {HTMLElement} */ (e.querySelector('span'))
              const marker = getComputedStyle(label, '::before')
              const box = e.getBoundingClientRect()
              const labelBox = label.getBoundingClientRect()
              const transform = new DOMMatrixReadOnly(marker.transform)
              const x = labelBox.left - box.left + parseFloat(marker.left) + transform.m41
              const y = labelBox.top - box.top + parseFloat(marker.top) + transform.m42
              return { x, y, w: parseFloat(marker.width), h: parseFloat(marker.height), width: box.width, height: box.height }
            }))
            assert.ok(markers.length > 0 && markers.every(({ x, y, w, h, width, height }) => x >= 0 && y >= 0 && x + w <= width && y + h <= height))
            await page.$eval('#menu .menu-pages', (e) => { e.scrollTop = 0 })
          }
          assert.equal(await page.$eval('.menu-prompts', (e) => /** @type {HTMLElement} */ (e).hidden), mode === 'keyboard')
          if (!shots) continue
          await page.evaluate(() => /** @type {any} */ (window).cds.render())
          await page.screenshot({ path: `shots/menu/${lang}-${width}x${height}-${['music', 'appearance', 'video', 'help'][i]}-${mode}.png` })
        }
        await page.$eval('#menu', (e) => /** @type {HTMLDialogElement} */ (e).close())
        await menuClosed()
        await page.evaluate(() => { document.body.classList.remove('quiet'); /** @type {any} */ (window).cds.hud.come(); /** @type {any} */ (window).cds.render() })
        await page.waitForFunction(() => Number(getComputedStyle(/** @type {Element} */ (document.querySelector('#more'))).opacity) > 0.98, { timeout: 10000 })
        if (shots) await page.screenshot({ path: `shots/menu/${lang}-${width}x${height}-closed-${mode}.png` })
        if (mode === 'keyboard') await page.$eval('#more', (e) => /** @type {HTMLElement} */ (e).click())
      }
    }
  } finally { await close() }
}
