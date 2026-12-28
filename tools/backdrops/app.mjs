// The app with the made-up collection of collection.mjs, on the PC or as a telephone's page, for the pictures and the times.
import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { openComics } from '../../server/library/comics/shelf.mjs'
import { openLibrary } from '../../server/library/library.mjs'
import { openPage } from '../browser.mjs'
import { COMICS, openPhone } from '../made-phone.mjs'
import { makeCollection, namesOf } from './collection.mjs'

export const STAGE = fileURLToPath(new URL('../../stages/fondos-052/', import.meta.url))
export const wait = (/** @type {number} */ ms) => new Promise((resolve) => setTimeout(resolve, ms))
/** Whoever plays has the card. */
export function leaveIfPlaying() {
  if (existsSync(join(homedir(), '.config/escritorio/modo-juego.on')) || /javaw/i.test(execFileSync('tasklist', ['/fo', 'csv', '/nh'], { encoding: 'utf8' }))) {
    console.log('somebody plays: the graphics card is theirs')
    process.exit(3)
  }
}

/** Chosen before the page is there, as by somebody who had chosen it another day. @param {import('puppeteer-core').Page} page @param {string} theme */
export const withTheme = (page, theme) => page.evaluateOnNewDocument((theme) => localStorage.setItem('theme', theme), theme)
/** @param {{ phone?: boolean, gpu?: boolean | 'integrated', query?: string, width?: number, height?: number, more?: string[], theme?: string }} [how] */
export async function openBoth({ theme, phone = false, gpu = true, query = '', width = 1920, height = 1080, more = [] } = {}) {
  if (gpu) leaveIfPlaying()
  const { music, comics: folder } = await makeCollection(join(STAGE, 'work/collection'))
  if (phone) {
    const it = await openPhone({ discs: 34, gpu, scale: 2.75, comics: folder, names: namesOf, more })
    await it.page.goto(`http://127.0.0.1:${it.port}/?${query}`)
    await it.page.waitForFunction(() => /** @type {HTMLDialogElement} */ (document.getElementById('music')).open, { timeout: 20000 })
    await it.page.evaluate(async () => {
      const get = (/** @type {string} */ id) => /** @type {HTMLButtonElement} */ (document.getElementById(id))
      while (get('choose').disabled) await new Promise((then) => setTimeout(then, 50))
      get('choose').click()
      while (get('done').disabled) await new Promise((then) => setTimeout(then, 50))
      get('done').click()
    })
    it.phone.picks = COMICS
    await it.page.waitForFunction(() => /** @type {any} */ (window).cds?.begun, { timeout: 40000 })
    // Its comics, chosen as a person does.
    const press = (/** @type {string} */ what) => it.page.evaluate((what) => /** @type {HTMLElement} */ (document.querySelector(what)).click(), what)
    await press('#more')
    await wait(300)
    await press('[data-act=comicFolders]')
    await wait(300)
    await it.page.waitForFunction(() => document.querySelector('#comics[open] .choose:not([disabled])'), { timeout: 15000 })
    await press('#comics .choose')
    await it.page.waitForFunction(() => document.querySelectorAll('#comics .folders label').length > 1, { timeout: 15000 }).catch(() => {})
    await press('#comics > .row .main')
    await it.page.waitForFunction(() => /\d/.test(document.querySelector('#comics .says')?.textContent ?? ''), { timeout: 20000 })
    await wait(500)
    await press('#comics > .row .main')
    await it.page.waitForFunction(() => /** @type {any} */ (window).cds.comics?.items.length, { timeout: 20000 })
    await tidyUp(it.page, theme)
    return { page: it.page, close: it.close, wrong: it.wrong }
  }
  const root = await mkdtemp(join(tmpdir(), 'shelfworn-backdrops-'))
  const library = await openLibrary({ data: join(root, 'data'), before: '' })
  await library.setFolders([music])
  await library.refresh()
  const comics = await openComics({ data: join(root, 'data') })
  await comics.setFolders([folder])
  await comics.settled()
  /** @type {string[]} */
  const wrong = []
  const it = await openPage({
    width, height, gpu, library, comics, query, first: true, more,
    before: async (page) => {
      if (theme) await withTheme(page, theme)
      page.on('pageerror', (e) => wrong.push(e instanceof Error ? e.stack ?? String(e) : String(e)))
      page.on('console', (m) => m.type() === 'error' && wrong.push(m.text()))
    }
  })
  await it.page.waitForFunction(() => /** @type {any} */ (window).cds?.begun && /** @type {any} */ (window).cds.comics?.items.length, { timeout: 40000 })
  await it.page.evaluate(async () => {
    const { cds } = /** @type {any} */ (window)
    for (const { volume } of cds.comics.items) if (!/^[A-Z0-9 ]+$/.test(volume.series)) await fetch('/api/comics/kind', { method: 'POST', body: JSON.stringify({ id: volume.id, kind: 'book' }) })
  })
  await it.page.reload()
  await it.page.waitForFunction(() => /** @type {any} */ (window).cds?.begun && /** @type {any} */ (window).cds.comics?.items.length, { timeout: 40000 })
  await tidyUp(it.page, theme)
  return { page: it.page, wrong, close: () => it.close().then(() => rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(() => {})) }
}
/** Nothing over the shelf but its own controls. @param {import('puppeteer-core').Page} page @param {string} [theme] */
async function tidyUp(page, theme) {
  await page.evaluate((theme) => {
    const { cds } = /** @type {any} */ (window)
    cds.tutorial.skip()
    document.querySelectorAll('dialog[open]').forEach((d) => /** @type {HTMLDialogElement} */ (d).close())
    if (theme) cds.theme.set(theme)
  }, theme)
}
/** Goes to a medium, a view and a place on the shelf, and waits until it is all there. @param {import('puppeteer-core').Page} page @param {{ medium: string, view: string, at?: number, name?: string, backdrop?: string | null }} to `name`: the title in front */
export async function goTo(page, { medium, view, at = 0, name, backdrop }) {
  await page.evaluate((medium) => /** @type {any} */ (window).cds.showCollection(medium), medium)
  await page.waitForFunction((medium) => /** @type {any} */ (window).cds.collection === medium, { timeout: 15000 }, medium)
  await page.evaluate((view, at, name, backdrop) => {
    const { cds } = /** @type {any} */ (window)
    if (backdrop !== undefined) cds.backdrop.set(backdrop)
    const slot = name ? cds.rows.row().findIndex((/** @type {any} */ a) => a.title === name || a.volume?.title === name) : at
    if (slot < 0) throw new Error(`no ${name}`)
    if (cds.state.view !== view || cds.state.goal !== slot) cds.still({ view, since: 99, scroll: slot, goal: slot }) // there at once
    cds.wake()
  }, view, at, name, backdrop === undefined ? undefined : backdrop)
  await wait(120)
  await page.waitForFunction(() => {
    const { cds } = /** @type {any} */ (window)
    return cds.shown() && cds.backdrop.settled() && Math.abs(cds.state.scroll - cds.state.goal) < 0.001 && cds.state.since > 1.9
  }, { timeout: 8000 }).catch(async (error) => {
    throw new Error(`${error.message}: ${await page.evaluate(() => { const { cds } = /** @type {any} */ (window); return JSON.stringify({ shown: cds.shown(), settled: cds.backdrop.settled(), scroll: cds.state.scroll, goal: cds.state.goal, since: cds.state.since, medium: cds.collection, comics: cds.comics?.state() }) })}`)
  })
}
