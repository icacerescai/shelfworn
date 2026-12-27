// node web/tools/quijote-check.mjs [phone en | desk es | flat ...] [--shots]: takes the book of web/dist off the shelf with a disc playing, and reads its sample from the
// cover to the end, turning each page, as a telephone and as a computer, in both languages. And finds it on the page without 3D.
import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { SAYS } from '../app/words.js'
import { visit } from './visit.mjs'

const ID = 'book-don-quijote'
const wanted = process.argv.slice(2).filter((a) => !a.startsWith('--')).join(' ')
const shots = process.argv.includes('--shots')
if (shots) await mkdir('shots', { recursive: true })
const how = (/** @type {'en' | 'es'} */ lang) => ({ path: lang === 'es' ? '/es/' : '/', language: lang === 'es' ? 'es-AR' : 'en-US' })

for (const screen of /** @type {const} */ (['phone', 'desk'])) for (const lang of /** @type {const} */ (['en', 'es'])) {
  if (!`${screen} ${lang}`.includes(wanted)) continue
  const v = await visit({ screen, ...how(lang), reduced: true })
  const { page } = v
  const until = (/** @type {string} */ what, ms = 60000) => page.waitForFunction(`(({ comics, state, rows, now, player }) => ${what})(window.cds)`, { timeout: ms }).catch(() => { throw new Error(`Waited for: ${what}`) })
  try {
    await page.waitForSelector('#enter.ready', { timeout: 60000 })
    await page.click('#enter')
    await page.waitForSelector('#enter', { hidden: true, timeout: 60000 })
    await until(`comics && rows.placeOf('comic:${ID}') >= 0`)
    const book = await page.evaluate(async (id) => (await (await fetch('/api/comics')).json()).find((/** @type {any} */ b) => b.id === id), ID)
    assert.deepEqual([book.kind, book.author, book.samplePages.length], ['book', 'Miguel de Cervantes', 7])

    await page.evaluate("void window.cds.player.play('night-bus')")
    await until('now.playing && player.position().at > 0')
    await page.evaluate((id) => {
      const { cds } = /** @type {any} */ (window)
      cds.state.goal = cds.state.scroll = cds.rows.placeOf(`comic:${id}`)
      cds.wake()
    }, ID)
    await until('!state.then && !state.chosen && Number.isInteger(state.goal)')
    await v.wait(900)
    await page.evaluate('window.cds.choose(Math.round(window.cds.state.goal))')
    await until("comics.state().out?.phase === 'held'")
    if (shots) await page.screenshot({ path: `shots/quijote-${screen}-${lang}-cover.png` })
    await page.click('#read')
    await until('comics.state().reader?.ready && !comics.state().reader.moves')
    assert.equal(await page.$eval('.sample-hint', (e) => e.textContent), SAYS[lang].sample_book_hint)

    // A computer shows two pages at once, so the end comes in fewer turns.
    const seen = [await page.evaluate('window.cds.comics.state().reader.page')]
    while (await page.$eval('.sample-end', (e) => /** @type {HTMLElement} */ (e).hidden)) {
      assert.ok(seen.length < 8, `the end never came: ${seen}`)
      await page.keyboard.press('ArrowRight')
      await until(`comics.state().reader.page > ${seen.at(-1)} && comics.state().reader.sharp && !comics.state().reader.moves`)
      seen.push(await page.evaluate('window.cds.comics.state().reader.page'))
      if (shots) await page.screenshot({ path: `shots/quijote-${screen}-${lang}-${seen.length - 1}.png` })
    }
    const asked = new Set(v.sent.map(([path]) => path).filter((path) => path.startsWith(`/comics/pages/${ID}-`)))
    assert.equal(asked.size, 6, 'all six pages were read')
    const before = Number(await page.evaluate('window.cds.player.position().at'))
    await v.wait(600)
    const after = /** @type {{ playing: boolean, at: number }} */ (await page.evaluate('({ playing: window.cds.now.playing, at: window.cds.player.position().at })'))
    assert.ok(after.playing && after.at > before, `the music stopped: ${before} s, then ${after.at} s`)
    assert.deepEqual([v.errors, v.outside], [[], []])
    console.log(`ok  ${lang} ${screen}: the book opened and turned through ${seen.join(', ')} to its end, with the music going on`)
  } finally {
    await v.close()
  }
}

for (const lang of /** @type {const} */ (['en', 'es'])) {
  if (!`flat ${lang}`.includes(wanted)) continue
  const v = await visit({ screen: 'phone', ...how(lang), webgl: false })
  try {
    await v.page.waitForFunction(() => document.querySelectorAll('.comic-item').length === 4, { timeout: 60000 })
    const said = await v.page.$$eval('.comic-item', (all) => all.map((e) => [e.querySelector('h2')?.textContent, e.querySelector('p')?.textContent]).at(-1))
    assert.deepEqual(said, ['Don Quijote de la Mancha', 'Miguel de Cervantes'])
    await v.page.$$eval('.comic-item button', (all) => /** @type {HTMLElement} */ (all.at(-1)).click())
    assert.equal(await v.page.$$eval('.comic-item:last-child .comic-preview:not([hidden]) img', (all) => all.length), 6)
    console.log(`ok  ${lang}, without 3D: the book is there by its name, and shows its six pages`)
  } finally {
    await v.close()
  }
}
