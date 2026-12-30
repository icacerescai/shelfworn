// node tools/comics/bound.mjs: the covers of a series, as the person says them in the menu with one of its volumes in the hand. It is made again
// at once, it is as it was said once the page is loaded again, and automatic brings it back. The same with cream paper. Made-up volumes.
// Pictures of the menu and of the volume, in dist/bound. SHELFWORN_CARD=integrated leaves the fast card alone.
import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { resolve } from 'node:path'
import process from 'node:process'
import { openApp, settled, wait } from './app.mjs'

const OUT = resolve('dist/bound')
await mkdir(OUT, { recursive: true })
const app = await openApp({ discs: 2, gpu: process.env.SHELFWORN_CARD === 'integrated' ? 'integrated' : true, width: 1280, height: 860 })
const { page } = app
/** @type {typeof page.evaluate} */
const ev = page.evaluate.bind(page)
const ready = async () => {
  await page.waitForFunction(() => /** @type {any} */ (window).cds?.begun && /** @type {any} */ (window).cds.comics?.items.length, { timeout: 30000 })
  await ev(() => {
    /** @type {any} */ (window).cds.tutorial.skip()
    document.querySelectorAll('dialog[open]').forEach((d) => /** @type {HTMLDialogElement} */ (d).close())
    const { cds } = /** @type {any} */ (window)
    cds.showCollection('comics')
  })
}
/** Into the hand. @param {string} title */
async function take(title) {
  await page.waitForFunction((title) => /** @type {any} */ (window).cds.rows.row().some((/** @type {any} */ a) => a.title.startsWith(title)), { timeout: 20000 }, title)
  await settled(app)
  await ev((title) => {
    const { cds } = /** @type {any} */ (window)
    const at = cds.rows.row().findIndex((/** @type {any} */ a) => a.title.startsWith(title))
    cds.state.goal = at
    cds.wake()
  }, title)
  await settled(app)
  await ev((title) => /** @type {any} */ (window).cds.choose(/** @type {any} */ (window).cds.rows.row().findIndex((/** @type {any} */ a) => a.title.startsWith(title))), title)
  await page.waitForFunction(() => { const s = /** @type {any} */ (window).cds.comics.state(); return s.holds === 'hand' && s.out.phase === 'held' && s.out.wears }, { timeout: 20000 })
}
const bound = () => ev(() => { const { comics } = /** @type {any} */ (window).cds; return comics.bound(comics.state().out.id) })
/** Until it is bound so. @param {boolean} hard */
const becomes = (hard) => page.waitForFunction((hard) => { const { comics } = /** @type {any} */ (window).cds; return comics.bound(comics.state().out?.id)?.hard === hard }, { timeout: 10000 }, hard)
const menu = async (/** @type {boolean} */ open) => {
  await ev((open) => (open ? /** @type {HTMLElement} */ (document.getElementById('more')).click() : /** @type {HTMLDialogElement} */ (document.getElementById('menu')).close()), open)
  await wait(700)
}
const press = (/** @type {string} */ on) => ev((on) => /** @type {HTMLElement} */ (document.querySelector(on)).click(), on)
const pressed = () => ev(() => [...document.querySelectorAll('#menu .cover-choice [aria-pressed="true"]')].map((e) => /** @type {HTMLElement} */ (e).dataset.key))
try {
  await ready()
  await menu(true)
  assert.ok(await ev(() => /** @type {HTMLElement} */ (document.querySelector('#menu .covers-block')).hidden), 'with nothing in the hand nothing is asked')
  await menu(false)
  await take('Bolt and Biscuit')
  assert.deepEqual([(await bound()).hard, (await bound()).binding], [false, 'stapled'], 'few pages: stapled, and of card')
  await menu(true)
  assert.deepEqual(await pressed(), ['auto'])
  await page.screenshot({ path: `${OUT}/menu-auto.png` })
  await press('#menu .cover-choice [data-key="hard"]')
  await becomes(true)
  assert.equal((await bound()).binding, 'glued', 'boards are never stapled')
  assert.deepEqual(await pressed(), ['hard'])
  await page.screenshot({ path: `${OUT}/menu-hard.png` })
  await menu(false)
  await page.screenshot({ path: `${OUT}/hand-hard.png` })
  await press('#more:not([hidden]), #close-up:not([hidden]) #row-menu') // with a volume in the hand it is beside Back
  await press('#menu .settings-row')
  await press('#settings [data-section="reading"]')
  await press('#settings [data-set="cream"]')
  assert.equal(await ev(() => /** @type {any} */ (window).cds.comics.cream()), true)
  assert.equal(await ev(() => document.querySelector('#settings [data-set="cream"]')?.getAttribute('aria-checked')), 'true')
  await page.screenshot({ path: `${OUT}/settings-cream.png` })
  await wait(400)

  await page.reload()
  await ready()
  assert.equal(await ev(() => /** @type {any} */ (window).cds.comics.cream()), true, 'paper is as it was left')
  await take('Bolt and Biscuit 2')
  assert.deepEqual([(await bound()).hard, (await bound()).binding], [true, 'glued'], 'the series is as it was said, in another of its volumes')
  await menu(true)
  assert.deepEqual(await pressed(), ['hard'])
  await press('#menu .cover-choice [data-key="auto"]')
  await becomes(false)
  assert.equal((await bound()).binding, 'stapled')
  assert.deepEqual(app.wrong, [])
  console.log('bound: said, kept, and given back')
} finally {
  await app.close()
}
