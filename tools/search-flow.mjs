// A made-up collection, one browser at a time: search, filters and the trip to a disc and volumes.
import assert from 'node:assert/strict'
import { copyFile, mkdir } from 'node:fs/promises'
import { openPage } from './browser.mjs'
import { pretendCollection } from './pretend.mjs'

const collection = pretendCollection(12)
const shelf = [
  { id: 'made-comic', series: 'Amber Voyage', number: 2, title: 'Blue Moon', author: 'Mira Rain', pages: 4, rtl: false, mark: 'made', kind: 'comic' },
  { id: 'made-book', series: 'A Quiet Valley', number: null, title: 'A Quiet Valley', author: 'Nora Snow', pages: 4, rtl: false, mark: 'made', kind: 'book' }
]
const status = { phase: 'ready', read: 2, total: 2, volumes: 2, version: 1, folders: [] }
const comics = /** @type {any} */ ({
  volumes: shelf, status: () => status, glance() {}, again() {}, async setFolders() {},
  page: async () => collection.cover(collection.albums[0].id)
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
    await page.waitForFunction(() => /** @type {any} */ (window).cds.shown(), { timeout: 60000 })
    await page.evaluate(() => /** @type {any} */ (window).cds.freeze(false))
    await page.keyboard.press('Tab')
    await page.focus('#search-button')
    await page.waitForFunction(() => {
      const button = /** @type {HTMLElement} */ (document.querySelector('#search-button'))
      const box = button.getBoundingClientRect()
      return box.width > 0 && button.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2))
    }, { timeout: 15000 })
    await click('#search-button')
    await page.waitForSelector('#search-panel .search-result', { timeout: 30000 })
    await page.waitForFunction(() => !/Looking|Buscando/.test(document.querySelector('.search-status')?.textContent ?? ''), { timeout: 30000 })
    await page.type('#search-panel input', 'nothing like this')
    assert.equal(await page.$eval('.search-status', (e) => e.textContent), phone ? 'No hay resultados.' : 'No results.')
    await page.$eval('#search-panel input', (e) => { const input = /** @type {HTMLInputElement} */ (e); input.value = ''; input.dispatchEvent(new Event('input', { bubbles: true })) })
    await page.select('.search-filters select:first-child', 'comics')
    await page.type('#search-panel input', 'amber')
    assert.equal(await page.$$eval('.search-result', (items) => items.length), 1)
    assert.equal(await page.$eval('.search-result', (e) => /** @type {HTMLElement} */ (e).dataset.id), 'comic:made-comic')
    await page.select('.search-filters select:first-child', 'all')
    await page.$eval('#search-panel input', (e) => { const input = /** @type {HTMLInputElement} */ (e); input.value = ''; input.dispatchEvent(new Event('input', { bubbles: true })) })
    await page.type('#search-panel input', 'o')
    await page.waitForFunction(() => [...document.querySelectorAll('.search-result img')].some((image) => image instanceof HTMLImageElement && image.src.includes('/api/cover/') && image.naturalWidth > 0))
    for (const theme of ['dark', 'light']) {
      await page.evaluate(async (theme) => { const path = '/src/theme.js'; (await import(path)).setTheme(theme) }, theme)
      await new Promise((resolve) => setTimeout(resolve, 500))
      const colours = await page.evaluate(() => [getComputedStyle(/** @type {Element} */ (document.querySelector('.search-result strong'))).color, getComputedStyle(/** @type {Element} */ (document.querySelector('#search-panel'))).color])
      assert.equal(colours[0], colours[1], `${theme}: result text uses the panel ink`)
      const name = `${phone ? 'telefono' : 'pc'}-${theme}.png`
      await page.screenshot({ path: `stages/buscar/${name}` })
      await copyFile(`stages/buscar/${name}`, `shots/buscar/${name}`)
    }
    await page.$eval('#search-panel input', (e) => { const input = /** @type {HTMLInputElement} */ (e); input.value = ''; input.dispatchEvent(new Event('input', { bubbles: true })) })
    await page.type('#search-panel input', 'Song 7')
    await page.waitForFunction(() => [...document.querySelectorAll('.search-result strong')].some((e) => e.textContent === 'Song 7'))
    const id = await page.$eval('.search-result', (e) => /** @type {HTMLElement} */ (e).dataset.id)
    await click('.search-result')
    await page.waitForFunction((wanted) => /** @type {any} */ (window).cds.state.chosen?.album.id === wanted, {}, id)
    await page.keyboard.press('Escape')
    await page.waitForFunction(() => !/** @type {any} */ (window).cds.state.chosen && !/** @type {any} */ (window).cds.state.then)
    await page.keyboard.press('/')
    await page.type('#search-panel input', 'Nora Snow')
    await page.waitForSelector('.search-result[data-id="comic:made-book"]')
    await click('.search-result[data-id="comic:made-book"]')
    await page.waitForFunction(() => /** @type {any} */ (window).cds.comics?.inHand()?.id === 'comic:made-book', { timeout: 30000 })
    console.log(`${phone ? 'phone' : 'PC'}: song and book found and chosen`)
    assert.equal(await page.$eval('#search-panel', (e) => /** @type {HTMLDialogElement} */ (e).open), false)
    // Measure the actual panel's input and next paint with 5,000 invented songs, without reading any files.
    const timing = await page.evaluate(async () => {
      const panelModule = '/src/search-panel.js', wordsModule = '/src/words.js'
      const { createSearch } = await import(panelModule)
      const { WORDS } = await import(wordsModule)
      const opener = document.createElement('button'), panel = document.createElement('dialog')
      document.body.append(opener, panel)
      const items = Array.from({ length: 10 }, (_, i) => ({ id: `measure-${i}`, title: `Record ${i}`, artist: 'Made up', year: 2000, tracks: 500, hasCover: false }))
      const ui = createSearch(opener, panel, { words: () => WORDS.en, things: async () => ({ items, failed: false }), tracks: async () => Array.from({ length: 500 }, (_, i) => ({ title: `Song ${i}` })), used: () => 0, choose: () => {}, away: false })
      await ui.open()
      const input = /** @type {HTMLInputElement} */ (panel.querySelector('input'))
      const times = []
      for (let i = 0; i < 12; i++) {
        input.value = i % 2 ? 'song 1' : 'song'
        const start = performance.now()
        input.dispatchEvent(new Event('input', { bubbles: true }))
        await new Promise((resolve) => requestAnimationFrame(resolve))
        times.push(performance.now() - start)
      }
      panel.close()
      await new Promise((resolve) => setTimeout(resolve, 0))
      opener.remove(); panel.remove()
      times.sort((a, b) => a - b)
      return { median: times[6], slowest: times.at(-1) }
    })
    console.log(`${phone ? 'phone' : 'PC'}: 5000 invented songs, input through next frame: median ${timing.median.toFixed(1)} ms, slowest ${timing.slowest?.toFixed(1)} ms`)
  } finally { await close() }
}
