// node tools/backdrops/theme-more.mjs [phone] [--theme light] [--only keys,serpent] [--to folder]: the corners of the app that room.mjs does not go
// into: the keys, the tutorial, what is said over the shelf, the dialogs, the focus, a book of text, the bar of each reader, and Serpent.
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import sharp from 'sharp'
import { zipOf } from '../reader/zip.mjs'
import { goTo, openBoth, STAGE, wait } from './app.mjs'
import { makeCollection } from './collection.mjs'

const { values, positionals } = parseArgs({ allowPositionals: true, options: { card: { type: 'string', default: 'fast' }, theme: { type: 'string' }, only: { type: 'string' }, to: { type: 'string', default: join(STAGE, '../claro-052/look') } } })
const phone = positionals.includes('phone')
await mkdir(values.to, { recursive: true })
// A book of text beside the drawn ones: every word of it is made up.
const { comics } = await makeCollection(join(STAGE, 'work/collection'))
const words = 'The lamps along the quay were lit one after another, and nobody in the town could say who had started the custom. On the third evening the ferry came in late, with its deck full of oranges and a piano that belonged to no one.'
const chapter = `<html xmlns="http://www.w3.org/1999/xhtml"><head><title>One</title></head><body><h1>One</h1>${`<p>${words}</p>`.repeat(14)}</body></html>`
await writeFile(join(comics, 'Zoe Arden - The Orange Ferry.epub'), zipOf(/** @type {[string, Buffer][]} */ ([
  ['mimetype', 'application/epub+zip'],
  ['META-INF/container.xml', '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>'],
  ['content.opf', '<?xml version="1.0" encoding="utf-8"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>The Orange Ferry</dc:title><dc:creator>Zoe Arden</dc:creator></metadata><manifest><item id="a" href="a.xhtml" media-type="application/xhtml+xml"/><item id="b" href="b.xhtml" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="a"/><itemref idref="b"/></spine></package>'],
  ['a.xhtml', chapter], ['b.xhtml', chapter]
].map(([name, text]) => [name, Buffer.from(text)]))))

const { page, close, wrong } = await openBoth({ phone, gpu: values.card === 'integrated' ? 'integrated' : true, query: [phone ? '' : 'full&sharp=1', values.theme ? `theme=${values.theme}` : ''].filter(Boolean).join('&') })
const run = (/** @type {() => void | Promise<void>} */ what) => page.evaluate(what)
const pink = { medium: 'music', view: 'arc', name: 'Take One Out' }
const open = (/** @type {string} */ medium, /** @type {string} */ name) => async () => {
  await goTo(page, { medium, view: 'arc', name })
  await run(() => {
    const { cds } = /** @type {any} */ (window)
    const slot = Math.round(cds.state.goal)
    cds.comics.take(cds.rows.album(slot), slot)
  })
  await page.waitForFunction('cds.comics.holds() === "hand"', { timeout: 15000 })
  await run(() => /** @type {any} */ (window).cds.comics.open())
  await page.waitForFunction(() => document.querySelector('.reader.open, .text-reader.open'), { timeout: 15000 })
  await wait(1500)
}
const shelf = () => goTo(page, pink)
/** What is asked for, and how it is left. @type {Record<string, () => Promise<unknown>>} */
const SHOTS = {
  keys: () => shelf().then(() => run(() => /** @type {HTMLDialogElement} */ (document.getElementById('help')).showModal())),
  tutorial: () => shelf().then(() => run(() => void /** @type {any} */ (window).cds.tutorial.start({ manual: true, hasDiscs: true, blocked: false }))),
  notice: () => shelf().then(() => run(() => {
    const note = /** @type {HTMLElement} */ (document.getElementById('note'))
    const [says, act, shut] = ['note-says', 'note-act', 'note-close'].map((id) => /** @type {HTMLElement} */ (document.getElementById(id)))
    says.textContent = 'Some folders can no longer be read'
    act.textContent = 'Choose again'
    act.hidden = shut.hidden = false
    note.className = 'on wrong'
  })),
  asks: () => shelf().then(() => run(() => {
    for (const [id, text] of [['lookup-consent-title', 'Look for what is missing?'], ['lookup-consent-detail', 'It asks for the covers and the words of your discs. Nothing else leaves this device.'], ['lookup-yes', 'Look for them'], ['lookup-no', 'Not now']]) /** @type {HTMLElement} */ (document.getElementById(id)).textContent = text
    ;/** @type {HTMLDialogElement} */ (document.getElementById('lookup-consent')).showModal()
  })),
  look: () => shelf().then(async () => {
    await run(() => document.getElementById('more')?.click())
    await wait(400)
    await run(() => /** @type {HTMLElement} */ (document.querySelectorAll('#menu .section-tab')[1]).click())
  }),
  focus: () => shelf().then(async () => {
    await page.keyboard.press('Tab')
    await run(() => /** @type {HTMLElement} */ (document.querySelectorAll('#views button')[1]).focus())
  }),
  text: open('books', 'The Orange Ferry'),
  textbar: async () => { await page.keyboard.press('Enter'); await wait(500) },
  comicbar: async () => { await open('comics', 'Bloom Circuit')(); await page.keyboard.press('Enter'); await wait(500) },
  serpent: async () => {
    await shelf()
    await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'no-preference' }])
    await run(() => {
      const { cds } = /** @type {any} */ (window)
      // A chord that nobody hears: some notes high and some low.
      const notes = () => Array.from({ length: 32 }, (_, i) => -14 - i * 0.6 - (30 + 22 * Math.sin(performance.now() / 90)) * Math.abs(Math.sin(i * 1.7 + 0.6)))
      Object.assign(cds.now, { playing: true, albumId: cds.rows.album(Math.round(cds.state.goal)).id })
      cds.snake.ear = { hear: notes, resume() {}, stop() {}, close() {} }
      cds.snake.head = Math.round(cds.state.goal)
      cds.snake.on = true
      cds.wake()
    })
    await wait(3500)
    // Its light goes with the music, slowly: here it is seen when there is the most.
    await run(() => { setInterval(() => { for (const d of /** @type {any} */ (window).cds.serpent.discs()) d.glow = 1 }, 8) })
    await page.waitForFunction(() => /** @type {any} */ (window).cds.serpent.discs().every((/** @type {{ there: number }} */ d) => d.there > 0.98), { timeout: 25000 }).catch(() => console.log('the serpent was still coming'))
  }
}
await run(() => /** @type {any} */ (window).cds.hud.come(6e6))
await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }])
try {
  for (const [name, go] of Object.entries(SHOTS)) {
    if (values.only && !values.only.split(',').includes(name)) continue
    try {
      await go()
      await wait(700)
      const path = join(values.to, `${phone ? 'phone-' : ''}${name}-black${values.theme ? `-${values.theme}-edge` : ''}.png`)
      const picture = sharp(Buffer.from(await page.screenshot({ optimizeForSpeed: true })))
      await (phone ? picture.extract({ left: 0, top: 0, width: 1080, height: 2340 }) : picture).png({ compressionLevel: 6 }).toFile(path)
      console.log(path)
    } catch (error) {
      console.log(`not taken: ${name}: ${error instanceof Error ? error.message : error}`)
    }
    if (name === 'text' && (!values.only || values.only.includes('textbar'))) continue
    await run(() => {
      const { cds } = /** @type {any} */ (window)
      cds.tutorial.skip()
      cds.comics.reader()?.close()
      document.querySelectorAll('dialog[open]').forEach((d) => /** @type {HTMLDialogElement} */ (d).close())
      const note = /** @type {HTMLElement} */ (document.getElementById('note'))
      note.className = ''
    })
    for (let i = 0; i < 5 && await page.evaluate(() => Boolean(/** @type {any} */ (window).cds.comics.holds())); i++) {
      await page.keyboard.press('Escape')
      await wait(700)
    }
  }
} finally {
  await close()
  if (wrong.length) console.error('the page complained:', wrong)
}
process.exit()
