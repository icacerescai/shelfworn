import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import sharp from 'sharp'
import { openPage } from './browser.mjs'
import { pretendCollection } from './pretend.mjs'

await mkdir('shots/menu', { recursive: true })
for (const [width, height] of [[1366, 768], [1920, 1080]]) {
  const { page, close } = await openPage({ width, height, gpu: false, collection: pretendCollection(20, { art: true }), open: true })
  try {
    await page.evaluate(async () => {
      const cds = /** @type {any} */ (window).cds
      cds.freeze(false)
      while (!cds.ready()) await new Promise((resolve) => setTimeout(resolve, 50))
      cds.freeze(true)
      cds.render()
    })
    await page.evaluate(() => {
      const state = /** @type {any} */ (window)
      state.testButtons = Array.from({ length: 17 }, () => ({ pressed: false }))
      Object.defineProperty(navigator, 'getGamepads', { value: () => [{ id: 'Vendor: 054c', connected: true, buttons: state.testButtons }] })
      const e = new Event('gamepadconnected'); Object.defineProperty(e, 'gamepad', { value: navigator.getGamepads()[0] }); window.dispatchEvent(e)
    })
    await page.$eval('#more', (e) => /** @type {HTMLElement} */ (e).click())
    assert.deepEqual(await page.$$eval('#menu .section-tab', (tabs) => tabs.map((e) => e.textContent)), ['Music', 'Appearance', 'Video', 'Help'])
    assert.equal(await page.$$('#menu .main [data-key="skewed"]').then((items) => items.length), 0)
    assert.equal(await page.$$('#menu .main .language, #menu .main .wide[aria-label="Report a problem"], #menu .main .wide[aria-label="Sounds as you move"]').then((items) => items.length), 0)
    assert.equal(await page.$$('#menu .appearance .wide[aria-label="Sounds as you move"]').then((items) => items.length), 1)
    assert.equal(await page.$$('#menu .menu-help .language, #menu .menu-help .wide[aria-label="Report a problem"]').then((items) => items.length), 2)
    await page.keyboard.press('ArrowLeft')
    assert.equal(await page.$eval('#menu .section-tab[aria-current=page]', (e) => e.textContent), 'Help')
    await page.keyboard.press('e')
    assert.equal(await page.$eval('#menu .section-tab[aria-current=page]', (e) => e.textContent), 'Music')
    const pad = async (/** @type {number} */ index) => {
      await page.evaluate((i) => { /** @type {any} */ (window).testButtons[i].pressed = true }, index)
      await new Promise((resolve) => setTimeout(resolve, 100))
      await page.evaluate((i) => { /** @type {any} */ (window).testButtons[i].pressed = false }, index)
      await new Promise((resolve) => setTimeout(resolve, 100))
    }
    await pad(5)
    assert.equal(await page.$eval('#menu .section-tab[aria-current=page]', (e) => e.textContent), 'Appearance')
    await pad(4)
    assert.equal(await page.$eval('#menu .section-tab[aria-current=page]', (e) => e.textContent), 'Music')
    await pad(13)
    assert.ok(await page.evaluate(() => document.activeElement?.closest('#menu')))
    await pad(1)
    assert.equal(await page.$eval('#menu', (e) => /** @type {HTMLDialogElement} */ (e).open), false)
    await pad(9)
    assert.equal(await page.$eval('#menu', (e) => /** @type {HTMLDialogElement} */ (e).open), true)
    for (const lang of ['en', 'es']) {
      await page.$$eval('#menu .section-tab', (tabs) => /** @type {HTMLElement} */ (tabs[3]).click())
      await page.click(`#menu .menu-help .language [data-key=${lang}]`)
      assert.equal(await page.$eval('#menu .order-label', (e) => e.textContent), lang === 'es' ? 'Ordenar por' : 'Sort by')
      for (let i = 0; i < 4; i++) {
        await page.$$eval('#menu .section-tab', (tabs, n) => /** @type {HTMLElement} */ (tabs[n]).click(), i)
        await new Promise((resolve) => setTimeout(resolve, 250))
        if (i === 1) {
          const pictures = []
          for (const skin of ['classic', 'translucent', 'classic']) {
            await page.evaluate(() => /** @type {any} */ (window).cds.freeze(false))
            await page.click(`#menu .appearance [data-key=${skin}]`)
            assert.equal(await page.evaluate(() => /** @type {any} */ (window).cds.skin.get()), skin)
            assert.equal(await page.evaluate(() => localStorage.getItem('skin')), skin)
            await page.waitForFunction(() => /** @type {any} */ (window).cds.ready(), { timeout: 60000 })
            await page.evaluate(() => {
              const cds = /** @type {any} */ (window).cds
              cds.freeze(true)
              cds.render()
            })
            assert.equal(await page.evaluate(() => /** @type {any} */ (window).cds.placed().some((/** @type {any} */ c) => Boolean(c.skin.front))), skin === 'classic', 'the scene receives the selected skin')
            assert.equal(await page.$eval(`#menu .appearance [data-key=${skin}]`, (e) => e.getAttribute('aria-pressed')), 'true')
            const capture = await page.screenshot({ path: `shots/menu/${lang}-${width}x${height}-appearance-${skin}.png` })
            pictures.push(await sharp(capture).extract({ left: 0, top: 0, width: width - 500, height }).raw().toBuffer())
          }
          assert.notDeepEqual(pictures[0], pictures[1], 'the scene changes when a skin is selected')
        }
        const errors = await page.$eval('#menu', (menu) => {
          const problems = []
          const box = menu.getBoundingClientRect()
          const prompts = menu.querySelector('.menu-prompts')?.getBoundingClientRect()
          if (!prompts || prompts.bottom > box.bottom || prompts.bottom > innerHeight) problems.push('Controller prompts are outside the panel')
          const bg = getComputedStyle(menu).backgroundColor.match(/[\d.]+/g)?.map(Number) ?? []
          const rgb = bg.slice(0, 3).map((n) => n * bg[3] + 255 * (1 - bg[3]))
          const luminance = (/** @type {number[]} */ colors) => colors.map((c) => c / 255).map((c) => c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4).reduce((sum, c, n) => sum + c * [0.2126, 0.7152, 0.0722][n], 0)
          const walker = document.createTreeWalker(menu, NodeFilter.SHOW_TEXT)
          while (walker.nextNode()) {
            const node = /** @type {Text} */ (walker.currentNode)
            const parent = node.parentElement
            if (!parent || !node.textContent?.trim() || !parent.getClientRects().length) continue
            const range = document.createRange()
            for (const match of node.textContent.matchAll(/\S+/g)) {
              range.setStart(node, match.index)
              range.setEnd(node, match.index + match[0].length)
              const rects = [...range.getClientRects()].filter((rect) => rect.width > 0)
              if (rects.length > 1) problems.push(`Split word: ${match[0]}`)
              if (rects.some((rect) => rect.left < box.left - 1 || rect.right > box.right + 1)) problems.push(`Outside panel: ${match[0]}`)
            }
            const color = getComputedStyle(parent).color.match(/[\d.]+/g)?.slice(0, 3).map(Number) ?? []
            let opacity = 1
            for (let e = /** @type {HTMLElement | null} */ (parent); e && e !== menu; e = e.parentElement) opacity *= Number(getComputedStyle(e).opacity)
            const own = getComputedStyle(parent).backgroundColor.match(/[\d.]+/g)?.map(Number) ?? []
            const alpha = own.length > 3 ? own[3] : 1
            const background = own.length >= 3 ? own.slice(0, 3).map((c, n) => c * alpha + rgb[n] * (1 - alpha)) : rgb
            const foreground = color.map((c, n) => c * opacity + background[n] * (1 - opacity))
            const [a, b] = [luminance(foreground), luminance(background)].sort((x, y) => y - x)
            const contrast = (a + 0.05) / (b + 0.05)
            if (contrast < 4.5) problems.push(`Contrast ${contrast.toFixed(2)}: ${node.textContent.trim()}`)
          }
          return problems
        })
        assert.deepEqual(errors, [], `${lang} ${width} ${i}`)
        await page.evaluate(() => /** @type {any} */ (window).cds.render())
        await page.screenshot({ path: `shots/menu/${lang}-${width}x${height}-${['music', 'appearance', 'video', 'help'][i]}.png` })
      }
    }
    await page.$$eval('#menu .section-tab', (tabs) => /** @type {HTMLElement} */ (tabs[2]).click())
    await page.click('#menu .setting:last-of-type [data-key="30"]')
    assert.equal(await page.evaluate(() => /** @type {any} */ (window).cds.video.cap), 30)
    assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('video') ?? '{}').preset), 'custom')
    await page.reload()
    assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('video') ?? '{}').values.cap), 30)
    await page.waitForFunction(() => Boolean(/** @type {any} */ (window).cds))
    assert.equal(await page.evaluate(() => /** @type {any} */ (window).cds.skin.get()), 'classic', 'skin survives a reload')
  } finally { await close() }
}
