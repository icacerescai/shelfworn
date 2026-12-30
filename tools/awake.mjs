// node tools/awake.mjs: what the page of the telephone asks of Android about the screen. It is kept on while something
// is read, and, once the person asks for that in Settings, while the disc in the hand sounds. What Android does with
// it, and the ten minutes of a reader that nobody touches, are in android/app/src/androidTest/.../AwakeTest.kt.
import assert from 'node:assert/strict'
import { Buffer } from 'node:buffer'
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import process from 'node:process'
import sharp from 'sharp'
import { comicsCome, openApp, settled, wait } from './comics/app.mjs'
import { zipOf } from './reader/zip.mjs'
import { addFolder } from './folders.mjs'

const root = await mkdtemp(join(tmpdir(), 'shelfworn-awake-'))
await mkdir(root, { recursive: true })
const picture = await sharp({ create: { width: 400, height: 600, channels: 3, background: '#d9c9a4' } }).jpeg().toBuffer()
await writeFile(join(root, 'Lamp 1.cbz'), zipOf(Array.from({ length: 12 }, (_, i) => /** @type {[string, Buffer]} */ ([`${10 + i}.jpg`, picture]))))
await writeFile(join(root, 'Harbour.epub'), zipOf(/** @type {[string, string][]} */ ([
  ['mimetype', 'application/epub+zip'],
  ['META-INF/container.xml', '<container><rootfiles><rootfile full-path="book.opf"/></rootfiles></container>'],
  ['book.opf', '<package><metadata><title>Harbour</title><language>en</language></metadata><manifest><item id="c" href="c.xhtml" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="c"/></spine></package>'],
  ['c.xhtml', `<html><body>${'<p>The harbour was quiet that morning, and nobody had yet counted the boats.</p>'.repeat(60)}</body></html>`]
]).map(([name, body]) => /** @type {[string, Buffer]} */ ([name, Buffer.from(body)]))))

const app = await openApp({ phone: true, discs: 3, folders: [root] })
const { page, phone, tellPage, wrong } = /** @type {typeof app & { phone: any, tellPage: (what: unknown) => Promise<unknown> }} */ (app)
const ok = (/** @type {string} */ text) => console.log(`ok  ${text}`)
const told = () => phone.heard.filter((/** @type {string} */ order) => order === 'awake').length
/** Waits for the screen to be asked for so, and says what was asked if it is not. @param {boolean} reading @param {boolean} disc @param {string} when */
async function asked(reading, disc, when) {
  for (const end = performance.now() + 10000; performance.now() < end; await wait(50)) if (phone.awake.reading === reading && phone.awake.disc === disc) break
  assert.deepEqual(phone.awake, { reading, disc }, when)
}
/** Nothing new is asked: each telling would start a reader's ten minutes again. */
async function quiet(/** @type {() => unknown} */ act, /** @type {string} */ when) {
  const before = told()
  await act()
  await wait(700)
  assert.equal(told(), before, `${when}: it was said again`)
}
const cds = (/** @type {string} */ doing) => page.evaluate(`window.cds.${doing}`)
/** The switch in Settings, pressed or only read, and Settings shut again. */
async function theSwitch(press = false) {
  await cds('settings.open()')
  await page.waitForSelector('#settings[open] [data-section=appearance]')
  await page.evaluate(() => /** @type {HTMLElement} */ (document.querySelector('#settings [data-section=appearance]')).click())
  await page.waitForSelector('#settings [data-set=awake]', { timeout: 5000 })
  if (press) await page.evaluate(() => /** @type {HTMLElement} */ (document.querySelector('#settings [data-set=awake]')).click())
  await wait(300)
  const says = await page.$eval('#settings [data-set=awake]', (e) => ({ name: e.textContent ?? '', on: (e.matches('[aria-checked]') ? e : e.querySelector('[aria-checked]'))?.getAttribute('aria-checked') }))
  await page.evaluate(() => /** @type {HTMLDialogElement} */ (document.getElementById('settings')).close())
  return says
}

try {
  await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]) // a volume is open at once
  await addFolder(page)
  await comicsCome(page, 'phone', 2)
  await cds('showCollection("music")')
  await settled(app)
  await asked(false, false, 'with the shelf in sight')

  const [first, second] = await page.evaluate(() => { const { cds } = /** @type {any} */ (window); return [cds.rows.album(0).id, cds.rows.album(1).id] })
  await page.evaluate((id) => /** @type {any} */ (window).cds.player.play(id), first)
  await page.waitForFunction(() => /** @type {any} */ (window).cds.now.playing, { timeout: 10000 })
  await wait(700)
  await asked(false, false, 'music with the shelf in sight')

  await cds('showCollection("all")')
  await settled(app)
  for (const [what, title] of [['a comic', 'Lamp 1'], ['a book', 'Harbour']]) {
    await page.evaluate((title) => { const { cds } = /** @type {any} */ (window); cds.choose(cds.rows.row().findIndex((/** @type {any} */ i) => i.volume && i.title === title)) }, title)
    await page.waitForFunction(() => /** @type {any} */ (window).cds.comics.state().holds === 'hand', { timeout: 15000 })
    await asked(false, false, `${what} in the hand, not read yet`)
    void cds('comics.open()').catch(() => {})
    // A comic whose way is not known asks which it is first.
    await page.waitForFunction(() => { const c = /** @type {any} */ (window).cds.comics.state(); return c.holds === 'asking' || Boolean(c.reader?.ready) }, { timeout: 20000 })
    if (await page.evaluate(() => /** @type {any} */ (window).cds.comics.state().holds === 'asking')) await page.keyboard.press('Enter')
    await page.waitForFunction(() => /** @type {any} */ (window).cds.comics.state().reader?.ready, { timeout: 20000 })
    await asked(true, false, `${what} open, with music sounding`)
    await quiet(() => phone.move({ index: 2, at: 0 }), `${what} open, the next song`)
    await quiet(() => phone.move({ playing: false }), `${what} open, the music paused`)
    await quiet(() => phone.move({ playing: true }), `${what} open, the music again`)
    // Back: out of the reader, and back to the shelf.
    for (let n = 0; n < 4 && await page.evaluate(() => Boolean(/** @type {any} */ (window).cds.comics.state().holds)); n++) {
      await tellPage({ event: 'back' })
      await wait(900)
    }
    await asked(false, false, `${what} shut`)
    ok(`${what} keeps the screen on while it is read, and no longer once it is shut`)
  }
  await cds('showCollection("music")')
  await settled(app)
  phone.move({ index: 0, at: 0, playing: true })
  await page.evaluate((id) => { const { cds } = /** @type {any} */ (window); cds.choose(cds.rows.placeOf(id)) }, first)
  await wait(700)
  await asked(false, false, 'a disc in the hand that sounds, and nothing set')
  const before = await theSwitch()
  assert.match(before.name, /Keep the screen on while a disc plays/)
  assert.equal(before.on, 'false', 'it starts off')
  ok('out of the box, music does not keep the screen on')

  assert.equal((await theSwitch(true)).on, 'true')
  await asked(false, true, 'set, with the disc in the hand sounding')
  await page.waitForFunction(() => document.body.classList.contains('quiet'), { timeout: 30000 })
  await quiet(() => phone.move({ index: 1, at: 0 }), 'the next song')
  await quiet(() => cds('toggleLid()'), 'its case opened')
  phone.move({ playing: false })
  await asked(false, false, 'paused')
  phone.move({ playing: true })
  await asked(false, true, 'sounding again')
  await tellPage({ event: 'back' })
  await wait(400)
  await tellPage({ event: 'back' })
  await asked(false, false, 'put back, with the shelf in sight and the music still sounding')
  assert.equal(phone.playing, true)
  await page.evaluate((id) => { const { cds } = /** @type {any} */ (window); cds.choose(cds.rows.placeOf(id)) }, second)
  await wait(700)
  await asked(false, false, 'another disc in the hand than the one that sounds')
  await tellPage({ event: 'back' })
  ok('once set, the disc in the hand keeps it on while it sounds, and only then')

  assert.deepEqual(wrong, [], 'the page complained')
} finally {
  await app.close()
}
process.exit()
