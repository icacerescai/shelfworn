// Every text of the page, seen or only read aloud, is in the language chosen: after changing it in
// either direction with the app open, and after opening it with one kept that is not the browser's.
// Hidden and silent, with an invented collection.
//
//   node tools/languages.mjs [--gpu]
import assert from 'node:assert/strict'
import { parseArgs } from 'node:util'
import { WORDS } from '../src/words.js'
import { ORDERS } from '../src/order.js'
import { openPage } from './browser.mjs'
import { pretendCollection } from './pretend.mjs'

/** @typedef {import('../src/words.js').Language} Language */
const { values } = parseArgs({ options: { gpu: { type: 'boolean' } } })
const collection = pretendCollection(60)
for (const [i, album] of collection.albums.entries()) {
  album.artist = `${String.fromCharCode(65 + Math.floor(i / 3))} ${album.artist}`
  if (i % 3 === 1) album.year = null
}
const { page, close } = await openPage({ width: 640, height: 400, gpu: Boolean(values.gpu), query: 'sharp=0.2', collection })
// A word is said for a second, and without a card one change of language takes longer: here it stays.
await page.evaluateOnNewDocument(() => {
  const later = window.setTimeout
  window.setTimeout = /** @type {any} */ ((/** @type {() => void} */ act, /** @type {number} */ ms) => later(act, ms === 1000 ? 60000 : ms))
})
const step = (/** @type {string} */ text) => console.log(`ok  ${text}`)
const other = (/** @type {Language} */ l) => /** @type {Language} */ (l === 'en' ? 'es' : 'en')

/** What each element says or is called. */
const texts = () => page.evaluate(() => {
  const out = [document.title]
  const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, (n) => (n.parentElement?.closest('script, kbd, [data-set=language]') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT))
  while (walk.nextNode()) out.push(walk.currentNode.textContent?.trim() ?? '')
  for (const e of document.querySelectorAll('[aria-label], [title], [placeholder]')) for (const name of ['aria-label', 'title', 'placeholder']) out.push(e.getAttribute(name) ?? '')
  return out.filter(Boolean)
})
/** Those that can only be the other language's. @param {Language} language */
async function strangers(language) {
  const mine = new Set(Object.values(WORDS[language]))
  const theirs = Object.values(WORDS[other(language)]).filter((w) => !mine.has(w))
  const decade = language === 'en' ? /^Años \d+$/ : /^\d{4}s$/
  return (await texts()).filter((t) => decade.test(t) || theirs.some((w) => t === w || t.endsWith(`: ${w}`)))
}
/** With the button of Settings; and looks at the next picture. @param {Language} language */
async function choose(language) {
  await page.evaluate((language) => {
    /** @type {HTMLElement} */ (document.querySelector(`#settings [data-set=language] [data-key=${language}]`)).click()
  }, language)
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))))
}
const note = () => page.$eval('#note', (e) => e.textContent ?? '')
/** @param {Record<string, string>} kept */
async function open(kept) {
  await page.evaluate((kept) => {
    localStorage.clear()
    for (const [key, value] of Object.entries(kept)) localStorage.setItem(key, value)
  }, kept)
  await page.reload()
  await page.waitForFunction(() => /** @type {any} */ (window).cds?.shown(), { timeout: 60000 })
  await page.keyboard.press('3')
  await page.waitForFunction(() => document.querySelectorAll('#guides .on').length > 0, { timeout: 20000 })
}

try {
  for (const from of /** @type {Language[]} */ (['es', 'en'])) {
    const to = other(from)
    // The browser asks for English, so one of the two is never the browser's.
    for (const order of ['artist', 'album', 'year']) {
      await open({ language: from, order, guides: 'on' })
      assert.deepEqual(await strangers(from), [], `kept ${from}, ordered by ${order}`)
    }
    step(`${from}: kept from before, with each order`)

    /** Something is said, the language changes, and the same is said in the other. @param {string} what @param {() => Promise<unknown>} act */
    const said = async (what, act) => {
      await act()
      const before = await note()
      assert.ok(before, `${what}: nothing was said`)
      await choose(to)
      for (const end = Date.now() + 8000; Date.now() < end && (await strangers(to)).length;) await new Promise((done) => setTimeout(done, 200)) // a guide on its way out
      assert.deepEqual(await strangers(to), [], `${what}, from ${from} to ${to}`)
      assert.notEqual(await note(), '', what)
      await choose(from)
      assert.equal(await note(), before, `${what}: and back`)
    }
    for (const order of ORDERS) await said(`the order after ${order}`, () => page.keyboard.press('s')) // all round, to the year again
    step(`${from} to ${to}: the order, the guides, the views, the help and what is read aloud`)
    const groups = new Set()
    for (let n = 0; n < 12 && !groups.has(WORDS[from].no_year); n++) {
      await said('the next years', () => page.keyboard.press('PageDown'))
      groups.add(await note())
    }
    assert.ok(groups.has(WORDS[from].no_year) && groups.size > 2, [...groups].join())
    step(`${from} to ${to}: the years it went to, and those with none`)

    await page.keyboard.press('Enter')
    await page.waitForFunction(() => /** @type {any} */ (window).cds.state.chosen?.list, { timeout: 20000 })
    await page.keyboard.press('Enter')
    await page.waitForFunction(() => /** @type {any} */ (window).cds.state.chosen?.open === 1, { timeout: 20000 })
    await said('a track that is not there', async () => {
      await page.keyboard.press('Space')
      // It goes on to the next one until there are none left.
      await page.waitForFunction((w) => document.getElementById('note')?.textContent === `Song 10: ${w}`, { timeout: 20000 }, WORDS[from].file_gone)
    })
    step(`${from} to ${to}: close up, and a trouble with the track's name`)
  }
} finally {
  await close()
}
process.exit()
