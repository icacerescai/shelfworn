// A made-up collection, one browser at a time: search, filters, the trip to a disc and to volumes, and a controller.
import assert from 'node:assert/strict'
import { copyFile, mkdir } from 'node:fs/promises'
import { openPage } from './browser.mjs'
import { cover, pretendCollection } from './pretend.mjs'

const collection = pretendCollection(12)
const shelf = [
  { id: 'made-comic', series: 'Amber Voyage', number: 2, title: 'Blue Moon', author: 'Mira Rain', pages: 4, rtl: false, mark: 'made', kind: 'comic' },
  { id: 'made-book', series: 'A Quiet Valley', number: null, title: 'A Quiet Valley', author: 'Nora Snow', pages: 4, rtl: false, mark: 'made', kind: 'book' }
]
const status = { phase: 'ready', read: 2, total: 2, volumes: 2, version: 1, folders: [] }
// Each volume has a cover of its own, and none is a disc's.
const comics = /** @type {any} */ ({
  volumes: shelf, status: () => status, glance() {}, again() {}, async setFolders() {},
  page: async (/** @type {string} */ id) => ({ bytes: cover(id === 'made-comic' ? 20 : 33), type: 'image/png' })
})
await mkdir('stages/buscar', { recursive: true })
await mkdir('shots/buscar', { recursive: true })
for (const phone of [false, true]) {
  const { page, close } = await openPage({
    width: phone ? 393 : 1366, height: phone ? 851 : 768, mobile: phone, gpu: false, collection, comics, query: 'auto', open: true,
    before: async (page) => page.evaluateOnNewDocument((language) => { localStorage.setItem('language', language); localStorage.setItem('theme', 'dark') }, phone ? 'es' : 'en')
  })
  try {
    const click = (/** @type {string} */ selector) => phone ? page.tap(selector) : page.click(selector)
    const settle = () => new Promise((resolve) => setTimeout(resolve, 400))
    const empty = () => page.$eval('#search-panel input', (e) => { const input = /** @type {HTMLInputElement} */ (e); input.value = ''; input.dispatchEvent(new Event('input', { bubbles: true })) })
    const listed = () => page.$$eval('.search-result', (items) => items.map((e) => /** @type {HTMLElement} */ (e).dataset.entry ?? ''))
    await page.waitForFunction(() => /** @type {any} */ (window).cds.shown(), { timeout: 60000 })
    await page.evaluate(() => /** @type {any} */ (window).cds.freeze(false))
    await page.keyboard.press('Tab')
    await page.focus('#search-button')
    await page.waitForFunction(() => {
      const button = /** @type {HTMLElement} */ (document.querySelector('#search-button'))
      const box = button.getBoundingClientRect()
      return box.width > 0 && button.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2))
    }, { timeout: 15000 })
    // Up there are the search and the menu, in that order, alike and side by side.
    await page.evaluate(() => /** @type {any} */ (window).cds.hud.come(60000))
    await settle()
    const top = await page.evaluate(() => {
      const box = (/** @type {Element} */ e) => e.getBoundingClientRect()
      const [lupa, menu] = [box(/** @type {Element} */ (document.querySelector('#search-button'))), box(/** @type {Element} */ (document.querySelector('#more')))]
      const others = [...document.querySelectorAll('body > button')].filter((e) => !['search-button', 'more'].includes(e.id) && e.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && box(e).top < 120 && box(e).right > innerWidth / 2).map((e) => e.id)
      return { gap: menu.left - lupa.right, tops: Math.abs(menu.top - lupa.top), sizes: [lupa.width, menu.width, lupa.height, menu.height], right: innerWidth - menu.right, others }
    })
    assert.ok(top.gap >= 0 && top.gap <= 16 && top.tops < 1 && top.sizes[0] === top.sizes[1] && top.sizes[2] === top.sizes[3] && top.right < 32, `the search beside the menu: ${JSON.stringify(top)}`)
    assert.deepEqual(top.others, [])
    await click('#search-button')
    await page.waitForSelector('#search-panel .search-result', { timeout: 30000 })
    await page.waitForFunction(() => !/Looking|Buscando/.test(document.querySelector('.search-status')?.textContent ?? ''), { timeout: 30000 })
    // Behind the sheet nothing is left of what it covers: not the glass under the buttons, which the card draws.
    await page.waitForFunction(() => /** @type {any} */ (window).cds.glass.draw() === 0, { timeout: 15000, polling: 250 })
    // What is shown and in what order are asked with the pills of the menu, not with the browser's lists.
    assert.equal(await page.$$eval('#search-panel select', (e) => e.length), 0)
    assert.deepEqual(await page.$$eval('#search-panel .shows button', (all) => all.map((e) => e.textContent)), phone ? ['Todo', 'Música', 'Cómics', 'Libros'] : ['All', 'Music', 'Comics', 'Books'])
    assert.equal(await page.$$eval('#search-panel .order-choice button:not([hidden])', (all) => all.length), 5)
    // Back is an arrow at the left of the title, as in the bar. The one cross is in the field, the app's, and only with something typed.
    const back = await page.evaluate(() => {
      const arrow = /** @type {HTMLElement} */ (document.querySelector('#search-panel .search-close'))
      return { path: arrow.querySelector('path')?.getAttribute('d'), before: arrow.getBoundingClientRect().right <= /** @type {Element} */ (document.querySelector('#search-title')).getBoundingClientRect().left }
    })
    assert.deepEqual(back, { path: 'M19 12H5M11 6l-6 6 6 6', before: true })
    const crosses = () => page.$$eval('#search-panel :is(.search-close, .search-clear)', (all) => all.map((e) => e.getClientRects().length > 0))
    assert.deepEqual(await crosses(), [true, false])
    // The orders are one line.
    assert.equal(await page.$$eval('#search-panel .order-choice button:not([hidden])', (all) => new Set(all.map((e) => Math.round(e.getBoundingClientRect().top))).size), 1)
    if (phone) {
      // A keyboard over the lower 340 px of the page: three results, whole, are still above it.
      await page.type('#search-panel input', 'o')
      await page.evaluate(() => {
        Object.defineProperty(window.visualViewport, 'height', { configurable: true, get: () => 511 })
        window.visualViewport?.dispatchEvent(new Event('resize'))
      })
      for (const [theme, name] of [['dark', 'ceniza'], ['light', 'claro']]) {
        await page.evaluate(async (theme) => { const path = '/src/theme.js'; (await import(path)).setTheme(theme) }, theme)
        await settle()
        const whole = await page.evaluate(() => {
          const sheet = /** @type {Element} */ (document.querySelector('#search-panel')).getBoundingClientRect()
          return [...document.querySelectorAll('.search-result')].filter((e) => { const r = e.getBoundingClientRect(); return r.top >= sheet.top && r.bottom <= Math.min(sheet.bottom, 511) }).length
        })
        assert.ok(whole >= 3, `${whole} results are whole above the keyboard`)
        await page.screenshot({ path: `stages/buscar/telefono-teclado-${name}.png`, clip: { x: 0, y: 0, width: 393, height: 511 } })
        await copyFile(`stages/buscar/telefono-teclado-${name}.png`, `shots/buscar/telefono-teclado-${name}.png`)
      }
      await page.evaluate(async () => {
        delete (/** @type {any} */ (window.visualViewport).height)
        window.visualViewport?.dispatchEvent(new Event('resize'))
        const path = '/src/theme.js'; (await import(path)).setTheme('dark')
      })
      await empty()
    }
    await page.type('#search-panel input', 'nothing like this')
    assert.deepEqual(await crosses(), [true, true])
    // Where the browser has its cross, at the end of the line, a press now only places the cursor.
    const end = await page.$eval('#search-panel input', (e) => { const box = e.getBoundingClientRect(), style = getComputedStyle(e); return { x: box.right - parseFloat(style.paddingRight) - 6, y: box.y + box.height / 2 } })
    await (phone ? page.touchscreen.tap(end.x, end.y) : page.mouse.click(end.x, end.y))
    await settle()
    assert.equal(await page.$eval('#search-panel input', (e) => /** @type {HTMLInputElement} */ (e).value), 'nothing like this', 'the browser cross is still there')
    assert.equal(await page.$eval('.search-status', (e) => e.textContent), phone ? 'No hay resultados.' : 'No results.')
    await click('#search-panel .search-clear')
    assert.equal(await page.$eval('#search-panel input', (e) => /** @type {HTMLInputElement} */ (e).value), '')
    assert.deepEqual(await crosses(), [true, false])

    // Each result wears its own cover: the discs theirs, the comic and the book the first page of theirs.
    await page.waitForSelector('.search-result[data-id="comic:made-book"]')
    await page.$$eval('.search-result img', (all) => all.forEach((e) => { /** @type {HTMLImageElement} */ (e).loading = 'eager' }))
    await page.waitForFunction(() => [...document.querySelectorAll('.search-result img')].every((e) => e instanceof HTMLImageElement && e.complete && e.naturalWidth > 0), { timeout: 30000 })
    // Its own is the one it is most like, of all there are: a small picture of stripes is never the same to the dot.
    const worn = await page.evaluate(async (volumes) => {
      const dots = (/** @type {CanvasImageSource} */ of) => {
        const canvas = Object.assign(document.createElement('canvas'), { width: 8, height: 8 })
        const context = /** @type {CanvasRenderingContext2D} */ (canvas.getContext('2d'))
        context.imageSmoothingQuality = 'high'
        context.drawImage(of, 0, 0, 8, 8)
        return context.getImageData(0, 0, 8, 8).data
      }
      const apart = (/** @type {Uint8ClampedArray} */ a, /** @type {Uint8ClampedArray} */ b) => a.reduce((sum, v, i) => sum + Math.abs(v - b[i]), 0) / a.length
      const sources = await Promise.all([...Array.from({ length: 12 }, (_, i) => `l${String(i).padStart(12, '0')}`), ...volumes].map(async (id) => {
        const source = id.startsWith('comic:') ? `/api/comic/${id.slice(6)}/0` : `/api/cover/${id}`
        return { id, dots: dots(await createImageBitmap(await (await fetch(source)).blob(), { resizeWidth: 96, resizeHeight: 96, resizeQuality: 'high' })) }
      }))
      return [...document.querySelectorAll('.search-result')].map((row) => {
        const own = dots(/** @type {HTMLImageElement} */ (row.querySelector('img')))
        return { id: String(/** @type {HTMLElement} */ (row).dataset.id), like: sources.map((s) => ({ id: s.id, off: apart(own, s.dots) })).sort((a, b) => a.off - b.off)[0].id }
      })
    }, shelf.map((v) => `comic:${v.id}`))
    assert.equal(worn.length, 14)
    for (const { id, like } of worn) assert.equal(like, id, `${id} wears the cover of ${like}`)
    assert.equal(new Set(await page.$$eval('.search-result img', (all) => all.map((e) => /** @type {HTMLImageElement} */ (e).src))).size, 14)

    // Discs and volumes before songs, and of each what begins with what was typed before what only holds it.
    await page.type('#search-panel input', 'o')
    const mixed = await listed()
    const songs = mixed.map((id) => /:\d+$/.test(id))
    assert.deepEqual(songs, [...songs].sort((a, b) => Number(a) - Number(b)), `songs after discs and volumes: ${mixed.join(' ')}`)
    assert.ok(songs.includes(true) && songs.includes(false))
    await empty()
    await page.type('#search-panel input', 'n')
    assert.equal((await listed())[0], 'comic:made-book', 'what begins with it is first, though its author is Nora')
    for (const theme of ['dark', 'light']) {
      await empty()
      await page.type('#search-panel input', 'o')
      await page.evaluate(async (theme) => { const path = '/src/theme.js'; (await import(path)).setTheme(theme) }, theme)
      await settle()
      const colours = await page.evaluate(() => [getComputedStyle(/** @type {Element} */ (document.querySelector('.search-result strong'))).color, getComputedStyle(/** @type {Element} */ (document.querySelector('#search-panel'))).color])
      assert.equal(colours[0], colours[1], `${theme}: result text uses the panel ink`)
      for (const [state, text] of [['', ''], ['-escrito', 'o']]) {
        await empty()
        if (text) await page.type('#search-panel input', text)
        await settle()
        const name = `${phone ? 'telefono' : 'pc'}-${theme}${state}.png`
        await page.screenshot({ path: `stages/buscar/${name}` })
        await copyFile(`stages/buscar/${name}`, `shots/buscar/${name}`)
      }
    }
    await empty()
    await click('#search-panel .shows button[data-key="comics"]')
    await page.type('#search-panel input', 'amber')
    assert.deepEqual(await listed(), ['comic:made-comic'])
    await click('#search-panel .shows button[data-key="all"]')
    await empty()
    await page.type('#search-panel input', 'Song 7')
    await page.waitForFunction(() => [...document.querySelectorAll('.search-result strong')].some((e) => e.textContent === 'Song 7'))
    const id = await page.$eval('.search-result', (e) => /** @type {HTMLElement} */ (e).dataset.id)
    await click('.search-result')
    await page.waitForFunction((wanted) => /** @type {any} */ (window).cds.state.chosen?.album.id === wanted, {}, id)
    // With something out, the next press is for it: the search has not taken the focus back.
    assert.notEqual(await page.evaluate(() => document.activeElement?.id), 'search-button')
    const away = async () => {
      await page.keyboard.press('Escape')
      await page.waitForFunction(() => { const cds = /** @type {any} */ (window).cds; return !cds.state.chosen && !cds.state.then && !cds.comics?.holds() }, { timeout: 30000 })
    }
    await away()
    for (const volume of ['made-book', 'made-comic']) {
      await page.keyboard.press('/')
      await page.type('#search-panel input', volume === 'made-book' ? 'Nora Snow' : 'Blue Moon')
      await page.waitForSelector(`.search-result[data-id="comic:${volume}"]`)
      await click(`.search-result[data-id="comic:${volume}"]`)
      await page.waitForFunction((wanted) => /** @type {any} */ (window).cds.comics?.inHand()?.id === wanted, { timeout: 30000 }, `comic:${volume}`)
      assert.equal(await page.$eval('#search-panel', (e) => /** @type {HTMLDialogElement} */ (e).open), false)
      await away()
    }
    console.log(`${phone ? 'phone' : 'PC'}: a song, a book and a comic found and chosen`)

    // A controller cannot reach what is at the corner of the screen: the menu has the search, and from there to a comic in hand.
    await page.evaluate(() => {
      const w = /** @type {any} */ (window)
      w.fakePad = { id: 'Vendor: 054c', connected: true, mapping: 'standard', axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false })) }
      Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: () => [w.fakePad] })
      const event = new Event('gamepadconnected')
      Object.defineProperty(event, 'gamepad', { value: w.fakePad })
      window.dispatchEvent(event)
    })
    const press = async (/** @type {number} */ i) => {
      await page.evaluate((n) => { /** @type {any} */ (window).fakePad.buttons[n].pressed = true }, i)
      await new Promise((resolve) => setTimeout(resolve, 150))
      await page.evaluate((n) => { /** @type {any} */ (window).fakePad.buttons[n].pressed = false }, i)
      await new Promise((resolve) => setTimeout(resolve, 150))
    }
    const focused = (/** @type {string} */ selector) => page.evaluate((s) => Boolean(document.activeElement?.matches(s)), selector)
    /** Presses `way` until the focus is on `selector`. */
    const to = async (/** @type {number} */ way, /** @type {string} */ selector) => {
      for (let i = 0; i < 20 && !await focused(selector); i++) await press(way)
      assert.ok(await focused(selector), `the controller reaches ${selector}: it is on ${await page.evaluate(() => document.activeElement?.outerHTML.slice(0, 120))}`)
    }
    const [CROSS, CIRCLE, OPTIONS, DOWN, RIGHT] = [0, 1, 9, 13, 15]
    await settle()
    // Options, and the search is a row of the menu.
    await press(OPTIONS)
    await page.waitForFunction(() => /** @type {HTMLDialogElement} */ (document.querySelector('#menu')).open)
    await to(DOWN, '#menu .search-btn')
    await press(CROSS)
    await page.waitForFunction(() => /** @type {HTMLDialogElement} */ (document.querySelector('#search-panel')).open)
    await page.waitForSelector('.search-result[data-id="comic:made-comic"]')
    // Circle goes back out of it.
    await press(CIRCLE)
    await page.waitForFunction(() => !/** @type {HTMLDialogElement} */ (document.querySelector('#search-panel')).open)
    await press(OPTIONS)
    await to(DOWN, '#menu .search-btn')
    await press(CROSS)
    await page.waitForSelector('.search-result[data-id="comic:made-comic"]')
    await to(DOWN, '#search-panel .shows button')
    await to(RIGHT, '#search-panel .shows button[data-key="comics"]')
    await press(CROSS)
    await page.waitForFunction(() => document.querySelectorAll('.search-result').length === 1)
    await to(DOWN, '.search-result[data-id="comic:made-comic"]')
    await press(CROSS)
    await page.waitForFunction(() => /** @type {any} */ (window).cds.comics?.inHand()?.id === 'comic:made-comic', { timeout: 30000 })
    // And the next press is for the comic.
    await settle()
    await press(CIRCLE)
    await page.waitForFunction(() => !/** @type {any} */ (window).cds.comics?.inHand(), { timeout: 30000 })
    assert.equal(await page.$eval('#search-panel', (e) => /** @type {HTMLDialogElement} */ (e).open), false)
    console.log(`${phone ? 'phone' : 'PC'}: search opened and a comic chosen with a controller`)
  } finally { await close() }
}
