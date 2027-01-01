// A made-up collection, one browser at a time: search, filters, the trip to a disc and to volumes, and a controller.
import assert from 'node:assert/strict'
import { copyFile, mkdir } from 'node:fs/promises'
import { openPage } from './browser.mjs'
import { readInEveryState } from './pill-states.mjs'
import { cover, pretendCollection } from './pretend.mjs'

const collection = pretendCollection(12)
const shelf = [
  { id: 'made-comic', series: 'Amber Voyage', number: 2, title: 'Blue Moon', author: 'Mira Rain', pages: 4, rtl: false, mark: 'made', kind: 'comic' },
  { id: 'made-book', series: 'A Quiet Valley', number: null, title: 'A Quiet Valley', author: 'Nora Snow', pages: 4, rtl: false, mark: 'made', kind: 'book' },
  // One whose pages cannot be read: it has no cover to show.
  { id: 'made-blank', series: 'Blank Spine', number: null, title: 'Blank Spine', author: 'Kit Frost', pages: 4, rtl: false, mark: 'made', kind: 'comic' }
]
const status = { phase: 'ready', read: 3, total: 3, volumes: 3, version: 1, folders: [] }
// Each volume has a cover of its own, and none is a disc's.
const comics = /** @type {any} */ ({
  volumes: shelf, status: () => status, glance() {}, again() {}, async setFolders() {},
  page: async (/** @type {string} */ id) => {
    if (id === 'made-blank') throw new Error('made so')
    return { bytes: cover(id === 'made-comic' ? 20 : 33), type: 'image/png' }
  }
})
await mkdir('stages/buscar', { recursive: true })
await mkdir('shots/buscar', { recursive: true })
for (const phone of [false, true]) {
  const { page, close } = await openPage({
    width: phone ? 393 : 1366, height: phone ? 851 : 768, mobile: phone, gpu: false, collection, comics, query: 'auto',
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
    // Of the glass over the shelf only the menu's is left, and the field's: nothing of what the panel covers.
    await page.waitForFunction(() => /** @type {any} */ (window).cds.glass.draw() === 2, { timeout: 15000, polling: 250 })
    // What is shown and in what order are asked with the pills of the menu, not with the browser's lists.
    // On a telephone the field is at the top, in the line of the menu, and what is found is as far from the sides as they are.
    if (phone) {
      // Its stretch from the lupa is over.
      await page.waitForFunction(() => !document.getAnimations().some((a) => a.id === 'stretch'), { timeout: 15000 })
      const at = await page.evaluate(() => {
        const box = (/** @type {string} */ of) => /** @type {Element} */ (document.querySelector(of)).getBoundingClientRect()
        const [menu, field, card] = [box('#more'), box('#search-panel .search-field'), box('#search-panel .search-card')]
        const round = Math.round
        return { line: round(field.top - menu.top), left: round(field.left), beside: round(menu.left - field.right), right: round(innerWidth - menu.right), card: [round(card.left), round(innerWidth - card.right)] }
      })
      assert.deepEqual(at, { line: 0, left: at.right, beside: 8, right: at.right, card: [at.right, at.right] }, 'the search is not at the top, or not as far from the sides as the menu')
    }
    assert.equal(await page.$$eval('#search-panel select', (e) => e.length), 0)
    assert.deepEqual(await page.$$eval('#search-panel .shows button', (all) => all.map((e) => e.textContent)), phone ? ['Todo', 'Música', 'Cómics', 'Libros'] : ['All', 'Music', 'Comics', 'Books'])
    assert.equal(await page.$$eval('#search-panel .order-choice button:not([hidden])', (all) => all.length), 5)
    // Back is an arrow at the left of the field, which is the lupa stretched. The one cross is in the field, the app's, and only with something typed.
    const back = await page.evaluate(() => {
      const arrow = /** @type {HTMLElement} */ (document.querySelector('#search-panel .search-close'))
      return { path: arrow.querySelector('path')?.getAttribute('d'), before: arrow.getBoundingClientRect().right <= /** @type {Element} */ (document.querySelector('#search-panel input')).getBoundingClientRect().left }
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
        const { whole, seen } = await page.evaluate(() => {
          const tall = (/** @type {Element} */ e) => [Math.round(e.getBoundingClientRect().top), Math.round(e.getBoundingClientRect().bottom)]
          const sheet = /** @type {Element} */ (document.querySelector('#search-panel .search-results')).getBoundingClientRect()
          const rows = [...document.querySelectorAll('.search-result')]
          return {
            whole: rows.filter((e) => { const r = e.getBoundingClientRect(); return r.top >= sheet.top && r.bottom <= Math.min(sheet.bottom, 511) }).length,
            seen: JSON.stringify({ parts: [...document.querySelectorAll('#search-panel :is(.search-field, .search-card, .search-results)')].map(tall), rows: rows.slice(0, 4).map(tall) }),
          }
        })
        assert.ok(whole >= 3, `${whole} results are whole above the keyboard: ${seen}`)
        // The way to more of them is the end of what slides, and takes no room from them.
        assert.ok(await page.$$eval('#search-panel .search-more', (all) => all.every((e) => e.parentElement?.className === 'search-results' && e === e.parentElement.lastElementChild)))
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
    // What is said while songs come has its place after what is found: nothing that is read moves when it comes.
    const moved = await page.evaluate(() => {
      const [first, status] = [/** @type {Element} */ (document.querySelector('.search-result')), /** @type {Element} */ (document.querySelector('.search-status'))]
      const before = first.getBoundingClientRect().top
      status.textContent = 'Searching songs…'
      const after = first.getBoundingClientRect().top
      status.textContent = ''
      return after - before
    })
    assert.equal(moved, 0)
    // Where the orders do not fit in their line, the edge they go on past fades.
    const fades = () => page.$eval('#search-panel .order-choice', (e) => [e.scrollWidth > e.clientWidth + 1, e.classList.contains('more-after'), e.classList.contains('more-before')])
    if (phone) {
      assert.deepEqual(await fades(), [true, true, false])
      await page.$eval('#search-panel .order-choice', (e) => { e.scrollLeft = e.scrollWidth })
      await page.waitForFunction(() => document.querySelector('#search-panel .order-choice.more-before:not(.more-after)'))
      await page.$eval('#search-panel .order-choice', (e) => { e.scrollLeft = 0 })
    } else assert.deepEqual(await fades(), [false, false, false])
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

    // Each result wears its own cover: the discs theirs, the comic and the book the first page of theirs. What has none has
    // the drawing of its kind.
    await page.waitForSelector('.search-result[data-id="comic:made-blank"] .search-picture svg')
    await page.waitForFunction(() => document.querySelectorAll('.search-result img').length === 14, { timeout: 30000 })
    assert.equal(await page.$$eval('.search-result[data-id="comic:made-blank"] img', (all) => all.length), 0)
    await page.waitForSelector('.search-result[data-id="comic:made-book"]')
    // Each picture is inside its own line: a list longer than its panel never squeezes them into each other.
    assert.deepEqual(await page.$$eval('.search-result', (all) => all.filter((e) => { const r = e.getBoundingClientRect(), p = /** @type {Element} */ (e.querySelector('.search-picture')).getBoundingClientRect(); return p.top < r.top - 0.5 || p.bottom > r.bottom + 0.5 }).map((e) => e.textContent)), [])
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
      return [...document.querySelectorAll('.search-result')].filter((row) => row.querySelector('img')).map((row) => {
        const own = dots(/** @type {HTMLImageElement} */ (row.querySelector('img')))
        return { id: String(/** @type {HTMLElement} */ (row).dataset.id), like: sources.map((s) => ({ id: s.id, off: apart(own, s.dots) })).sort((a, b) => a.off - b.off)[0].id }
      })
    }, ['comic:made-comic', 'comic:made-book'])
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
        await readInEveryState(page, `the search, ${name}`, 8)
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
    const [id, entry] = await page.$eval('.search-result', (e) => [/** @type {HTMLElement} */ (e).dataset.id ?? '', /** @type {HTMLElement} */ (e).dataset.entry ?? ''])
    // These songs have no sound in them: what is asked of the player is heard here.
    await page.evaluate(() => {
      const w = /** @type {any} */ (window)
      w.asked = []
      w.cds.player.play = (/** @type {string[]} */ ...what) => { w.asked.push(what); return Promise.resolve() }
    })
    await click('.search-result')
    await page.waitForFunction((wanted) => /** @type {any} */ (window).cds.state.chosen?.album.id === wanted, {}, id)
    assert.deepEqual(await page.evaluate(() => /** @type {any} */ (window).asked), [[id, collection.tracks(id)[Number(entry.split(':')[1])].id]], 'the song that was chosen is not the one asked for')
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
    const [CROSS, CIRCLE, SQUARE, TRIANGLE, R1, R2, OPTIONS, DOWN, RIGHT] = [0, 1, 2, 3, 5, 7, 9, 13, 15]
    const open = (/** @type {boolean} */ on) => page.waitForFunction((on) => /** @type {HTMLDialogElement} */ (document.querySelector('#search-panel')).open === on, {}, on)
    const typed = () => page.$eval('#search-panel input', (e) => /** @type {HTMLInputElement} */ (e).value)
    await settle()
    // Options, and the search is a row of the menu.
    await press(OPTIONS)
    await page.waitForFunction(() => /** @type {HTMLDialogElement} */ (document.querySelector('#menu')).open)
    await to(DOWN, '#menu .search-btn')
    await press(CROSS)
    await open(true)
    // With the controller its keyboard is there, on its first letter. Cross types, Triangle is a space, Square erases.
    await page.waitForFunction(() => document.activeElement?.matches('#search-panel .key.letter'))
    assert.equal(await page.evaluate(() => document.activeElement?.textContent), 'a')
    await press(CROSS)
    await press(TRIANGLE)
    await press(RIGHT)
    await press(CROSS)
    assert.equal(await typed(), 'a b')
    for (let i = 0; i < 3; i++) await press(SQUARE)
    assert.equal(await typed(), '')
    // Circle goes back out of it.
    await press(CIRCLE)
    await open(false)
    // And from the shelf Triangle is the search at once.
    await settle()
    await press(TRIANGLE)
    await open(true)
    await page.waitForSelector('.search-result[data-id="comic:made-comic"]')
    // With the keyboard at the foot the sheet ends with a whole line: none of what is found is read by halves.
    await settle()
    assert.deepEqual(await page.evaluate(() => {
      const list = /** @type {Element} */ (document.querySelector('#search-panel .search-results'))
      const end = list.getBoundingClientRect().bottom
      return { slides: list.scrollHeight > list.clientHeight, cut: [...list.children].filter((e) => { const r = e.getBoundingClientRect(); return r.height > 0 && r.top < end - 0.5 && r.bottom > end + 0.5 }).length }
    }), { slides: true, cut: 0 })
    // The triggers change the kind, as on the shelf, and R1 goes to what was found.
    await press(R2)
    await press(R2)
    await page.waitForFunction(() => document.querySelectorAll('.search-result').length === 2)
    await press(R1)
    await page.waitForFunction(() => document.activeElement?.matches('.search-result'))
    await to(RIGHT, '.search-result[data-id="comic:made-comic"]')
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

// A disc whose songs are better named after the page has them: the search learns it as the app learns that the library changed.
{
  const made = pretendCollection(3)
  const tracks = made.tracks
  let first = 'Amber Harbour'
  made.tracks = (id) => tracks(id).map((track, i) => (i ? track : { ...track, title: first }))
  let discs = 3
  const library = /** @type {any} */ ({ status: () => ({ phase: 'ready', read: 3, total: 3, discs, version: 1, art: 0, songs: 0, online: false, folders: [{ path: 'made', trouble: null, closed: 0, discs }] }), glance() {}, again() {} })
  const { page, close } = await openPage({ width: 1366, height: 768, gpu: false, collection: made, library, query: 'auto' })
  try {
    await page.waitForFunction(() => /** @type {any} */ (window).cds.shown(), { timeout: 60000 })
    const found = async (/** @type {string} */ typed, /** @type {number} */ many) => {
      await page.keyboard.press('/')
      await page.waitForSelector('#search-panel[open] .search-result')
      await page.type('#search-panel input', typed)
      await page.waitForFunction((many) => !/Looking/.test(document.querySelector('.search-status')?.textContent ?? '') && document.querySelectorAll('.search-result').length === many, { timeout: 30000 }, many).catch(async (error) => {
        const seen = await page.evaluate(() => [/** @type {HTMLInputElement} */ (document.querySelector('#search-panel input')).value, ...[...document.querySelectorAll('.search-result, .search-status')].map((e) => e.textContent)])
        throw new Error(`"${typed}" was to list ${many}; typed and listed: ${JSON.stringify(seen)}`, { cause: error })
      })
      await page.click('#search-panel .search-close')
      await page.waitForFunction(() => !(/** @type {HTMLDialogElement} */ (document.querySelector('#search-panel')).open))
    }
    await found('amber', 3)
    first = 'Lantern at Noon'
    discs = 4
    // The page looks at its library every few seconds: the search asks for the songs again the next time it is opened.
    await new Promise((resolve) => setTimeout(resolve, 100))
    await page.waitForResponse((response) => response.url().endsWith('/api/library'), { timeout: 60000 })
    await page.waitForResponse((response) => response.url().endsWith('/api/library'), { timeout: 60000 })
    await found('lantern', 3)
    await found('amber', 0)
    console.log('a song that was renamed is found by its new name')
    // The browser says that a dialog shut at its next picture, which a slow machine takes long to draw. Shut and opened
    // again before that, the search looks through the songs all the same.
    await page.keyboard.press('/')
    await page.waitForSelector('#search-panel[open] .search-result')
    await page.evaluate(() => {
      const panel = /** @type {HTMLDialogElement} */ (document.querySelector('#search-panel'))
      panel.close()
      ;/** @type {HTMLButtonElement} */ (document.querySelector('#search-button')).click()
    })
    await page.type('#search-panel input', 'lantern')
    await page.waitForFunction(() => document.querySelector('.search-status')?.textContent === '' && document.querySelectorAll('.search-result').length === 3, { timeout: 30000 })
    console.log('a search opened again at once looks through the songs')
  } finally { await close() }
}
