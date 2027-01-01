// The numbers of how it is used, in the program itself: what leaves the PC is caught by a server of this same PC, over a
// made-up collection full of words that are nowhere else. And that opening takes the same with nowhere to send them, with a
// server that never answers, and with none there. It needs a free PC for a moment, and the program is never seen.
//
//   node tools/usage-program.mjs [--program dist/win-unpacked/Shelfworn.exe] [--times 3]
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { openLibrary } from '../server/library/library.mjs'
import { clean } from '../src/usage-list.js'
import { openProgram } from './app.mjs'
import { flacFile } from './made.mjs'

const { values } = parseArgs({ options: { program: { type: 'string' }, times: { type: 'string', default: '3' } } })
const WORDS = ['Zarzamora', 'Quetzalcoatl', 'Murcielago', 'Xilofonista']
const wait = (/** @type {number} */ ms) => new Promise((resolve) => setTimeout(resolve, ms))
const step = (/** @type {string} */ text) => console.log(`ok  ${text} (${(performance.now() / 1000).toFixed(0)} s)`)

const root = await mkdtemp(join(tmpdir(), 'shelfworn-usage-'))
const music = join(root, WORDS[0])
for (let i = 0; i < 6; i++) {
  const dir = join(music, WORDS[i % 4], `${WORDS[(i + 1) % 4]} ${i}`)
  await mkdir(dir, { recursive: true })
  // Their headers are right and there is no sound in them: playing one is an error of its own.
  await writeFile(join(dir, `${WORDS[2]}.flac`), flacFile({ artist: WORDS[i % 4], album: `${WORDS[(i + 1) % 4]} ${i}`, title: WORDS[3], number: 1 }, { seconds: 180 }))
}
const data = join(root, 'data')
const library = await openLibrary({ data, before: '', find: async () => [] })
await library.setFolders([music])
await library.refresh()
await library.settle()

/** @type {{ headers: import('node:http').IncomingHttpHeaders, body: string }[]} */
const asked = []
let answers = true
const server = createServer((req, res) => {
  let body = ''
  req.on('data', (d) => (body += d)).on('end', () => { asked.push({ headers: req.headers, body }); if (answers) res.end('{}') })
})
await new Promise((done) => server.listen(0, '127.0.0.1', () => done(null)))
const address = `http://127.0.0.1:${/** @type {import('node:net').AddressInfo} */ (server.address()).port}/`
const open = (/** @type {Record<string, string>} */ env = {}) => openProgram({ program: values.program ?? resolve('node_modules/electron/dist/electron.exe'), flags: values.program ? [] : [resolve('.')], env: { SHELFWORN_DATA: data, LOCALAPPDATA: data, SHELFWORN_USAGE: '', ...env } })
/** @param {import('puppeteer-core').Page} page */
const begun = (page) => page.waitForFunction(() => /** @type {any} */ (window).cds?.begun && !document.getElementById('signature'), { timeout: 60000 })
/** Keeps what the person said, as if they had seen the box before. @param {import('puppeteer-core').Page} page */
const seen = (page) => page.evaluate(() => new Promise((done) => {
  const base = indexedDB.open('shelfworn-reader', 1)
  base.onsuccess = () => {
    const change = base.result.transaction('kept', 'readwrite')
    change.objectStore('kept').put({ seen: true, choice: true }, 'usage')
    change.oncomplete = () => { base.result.close(); done(null) }
  }
}))
const soon = () => {
  const late = window.setTimeout
  window.setTimeout = /** @type {any} */ ((/** @type {TimerHandler} */ what, /** @type {number} */ ms, /** @type {unknown[]} */ ...more) => late(what, ms === 60000 ? 300 : ms, ...more))
}
try {
  {
    const { page, close } = await open()
    await begun(page)
    assert.equal(await page.evaluate(() => 'usage' in /** @type {any} */ (window).shelfworn), false)
    await page.evaluate(() => /** @type {HTMLElement} */ (document.querySelector('#more')).click())
    assert.equal(await page.$eval('.count-row', (e) => /** @type {HTMLElement} */ (e).hidden), true)
    await seen(page)
    await close()
    assert.equal(asked.length, 0)
    step('with no address the page does not hear of it, and has neither box nor switch')
  }
  {
    const { page, close } = await open({ SHELFWORN_USAGE: address })
    await begun(page)
    await page.evaluateOnNewDocument(soon)
    await page.reload({ waitUntil: 'domcontentloaded' })
    await begun(page)
    const told = await page.evaluate(() => { const { app, version, system, country } = /** @type {any} */ (window).shelfworn.usage; return { app, version, system, country } })
    assert.match(told.country, /^[A-Z]{2}$/)
    assert.ok(clean({ name: 'used', value: 'yes', week: '2027-01-04', tenure: 'before', ...told }), JSON.stringify(told))
    // It is searched, chosen and played, and it fails: what may be told of it is in the list.
    await page.evaluate(() => /** @type {HTMLElement} */ (document.querySelector('#search-button')).click())
    await page.waitForFunction(() => document.querySelector('#search-panel[open] input'))
    await page.$eval('#search-panel input', (e, word) => { Object.assign(e, { value: word }); e.dispatchEvent(new Event('input', { bubbles: true })) }, WORDS[1])
    await page.waitForFunction(() => document.querySelector('.search-result'))
    await page.evaluate(() => /** @type {HTMLElement} */ (document.querySelector('.search-close')).click())
    await page.evaluate(() => /** @type {any} */ (window).cds.player.play(/** @type {any} */ (window).cds.rows.album(0).id))
    for (const end = performance.now() + 15000; !asked.some(({ body }) => body.includes('"error"')) && performance.now() < end;) await wait(100)
    const all = asked.flatMap(({ body }) => JSON.parse(body))
    console.log(`    ${all.map(({ payload: { name, data } }) => `${name}: ${data.value}${data.file ? ` (${data.file})` : ''}`).join(', ')}`)
    assert.ok(all.some(({ payload }) => payload.name === 'used') && all.some(({ payload }) => payload.name === 'error'))
    const whole = JSON.stringify(asked).toLowerCase()
    for (const word of [...WORDS, process.env.USERNAME ?? WORDS[0], process.env.COMPUTERNAME ?? WORDS[0]]) assert.ok(!whole.includes(word.toLowerCase()), word)
    for (const { headers } of asked) {
      assert.equal(headers['user-agent'], 'Shelfworn')
      assert.equal(headers['accept-language'], '*', 'nor the language, which can say the country')
      for (const name of ['cookie', 'referer', 'origin', 'x-shelfworn']) assert.equal(headers[name], undefined, name)
    }
    console.log(`    what goes with it: ${Object.keys(asked[0].headers).join(', ')}`)
    const before = asked.length
    await page.evaluate(() => { const b = /** @type {HTMLElement} */ (document.querySelector('[data-set=usage]')); b.click() })
    await page.reload({ waitUntil: 'domcontentloaded' })
    await begun(page)
    await wait(1500)
    assert.equal(asked.length, before, 'off, nothing more leaves')
    await seen(page)
    await close()
    step('what leaves the PC is of the list, and with the switch off nothing does')
  }
  const times = /** @type {Record<string, number[]>} */ ({ closed: [], mute: [], gone: [] })
  answers = false
  for (let i = 0; i < Number(values.times); i++) for (const how of Object.keys(times)) {
    const { page, close } = await open(how === 'closed' ? {} : { SHELFWORN_USAGE: how === 'mute' ? address : 'http://127.0.0.1:1/' })
    // The opening itself, as a person has it: the page writes down when its signature goes.
    await page.evaluate(() => {
      let there = false
      const look = () => { if (document.getElementById('signature')) there = true; else if (there) /** @type {any} */ (window).left ??= performance.now() }
      look()
      new MutationObserver(look).observe(document, { subtree: true, childList: true })
    })
    await page.waitForFunction(() => /** @type {any} */ (window).left, { timeout: 60000 })
    times[how].push(Math.round(await page.evaluate(() => /** @type {any} */ (window).left)))
    await close()
  }
  const middle = Object.fromEntries(Object.entries(times).map(([how, all]) => [how, [...all].sort((a, b) => a - b)[all.length >> 1]]))
  console.log(`    milliseconds until the signature has gone: ${JSON.stringify(times)}`)
  for (const how of ['mute', 'gone']) assert.ok(middle[how] - middle.closed < 400, `${how} is later`)
  step('opening takes the same, whatever there is at the other end')
} finally {
  server.closeAllConnections()
  server.close()
  await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 })
}
