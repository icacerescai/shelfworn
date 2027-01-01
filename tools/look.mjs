// node tools/look.mjs [--only pc,phone,side,tv,android] [--scenes menu,book,first] [--lang en|es] [--letters 1.3] [--shots folder] [--fine] [--all]: what docs/look.md
// says, asked of every screen there is, in light and dark: the colours, the pill, the solid panels and the block; and that all
// of it is read, touched and seen when the keyboard gets there. Over a made-up collection, on the processor's own drawing;
// `--fine` draws on the card and twice as large, for pictures that are to be looked at.
import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import process from 'node:process'
import { parseArgs } from 'node:util'
import { openComics } from '../server/library/comics/shelf.mjs'
import { openLibrary } from '../server/library/library.mjs'
import { openPage } from './browser.mjs'
import { openApp, settled, wait } from './comics/app.mjs'
import { addFolder } from './folders.mjs'
import { broken, enlarge, unringed } from './look-rule.mjs'
import { makeIllustrated, makeShelves } from './made-shelves.mjs'
import { pillStates } from './pill-states.mjs'

const { values } = parseArgs({ options: { only: { type: 'string' }, scenes: { type: 'string' }, lang: { type: 'string' }, letters: { type: 'string' }, shots: { type: 'string' }, all: { type: 'boolean' }, fine: { type: 'boolean' } } })
const drawn = values.fine ? { gpu: /** @type {const} */ ('integrated'), scale: 2 } : { gpu: false, scale: 1 }
if (values.shots) await mkdir(values.shots, { recursive: true })
const SIZES = { pc: [1440, 810], phone: [393, 851], side: [851, 393], tv: [960, 540] } // what a television with Android gives to a page
const ways = values.only?.split(',') ?? ['pc', 'phone', 'side', 'android']
const wanted = values.scenes?.split(',')
const FOUND = { at: 'found', version: '9.9.9', size: 9e7, ask: true, daily: true }

/** What is wrong, once each, with where it was seen. @type {Map<string, Set<string>>} */
const wrong = new Map()
let screens = 0
/** What is pressed, each time it was asked in every state. */
let asked = 0

/** @param {import('puppeteer-core').Page} page @param {string} way @param {boolean} finger */
function eyes(page, way, finger) {
  /** One screen, in both themes. @param {string} what @param {() => Promise<unknown>} [ready] what goes away by itself is brought again */
  return async function look(what, ready = async () => {}) {
    if (wanted && !wanted.some((w) => what.startsWith(w))) return
    for (const theme of ['dark', 'light']) {
      await page.evaluate(async (to) => {
        const { cds } = /** @type {any} */ (window)
        if (cds?.theme) return cds.theme.set(to)
        const { setTheme } = await import(/** @type {string} */ ('/src/theme.js'))
        setTheme(to)
      }, theme)
      if (values.letters) await page.evaluate(enlarge, Number(values.letters))
      await ready()
      // What moves in or changes colour has got there.
      await page.evaluate(async () => {
        const on = () => document.getAnimations().filter((a) => a.effect?.getComputedTiming().iterations !== Infinity)
        // On a slow PC what was asked is drawn later, and only then begins to change: twice in a row with nothing on its way.
        for (let still = 0, left = 40; still < 2 && left; left--) {
          const all = on()
          for (const a of all) a.finish()
          still = all.length ? 0 : still + 1
          await new Promise((then) => requestAnimationFrame(() => setTimeout(then, 40)))
        }
      })
      for (const { rule, what: which, is } of await page.evaluate(broken, { finger })) {
        const line = `${rule.padEnd(8)} ${which}: ${is}`
        wrong.set(line, (wrong.get(line) ?? new Set()).add(`${way} ${what} ${theme}`))
      }
      // And what is pressed is read while it is, and off and on.
      const states = await pillStates(page)
      asked += states.asked
      for (const line of states.wrong) wrong.set(`state    ${line}`, (wrong.get(`state    ${line}`) ?? new Set()).add(`${way} ${what} ${theme}`))
      screens++
      if (values.shots) await page.screenshot({ path: join(values.shots, `${way}-${what}-${theme}.png`) })
      // The keyboard, once: its ring is of the same ink in both.
      if (theme === 'light' && !values.letters) {
        await page.keyboard.press('Shift')
        for (const line of await page.evaluate(unringed)) wrong.set(`keyboard ${line}`, (wrong.get(`keyboard ${line}`) ?? new Set()).add(`${way} ${what}`))
      }
    }
  }
}

/** A program behind the page that finds a newer version, and somebody who has been here before. @param {import('puppeteer-core').Page} page */
const behind = (page) => page.evaluateOnNewDocument((found) => {
  const w = /** @type {any} */ (window)
  navigator.getGamepads = () => (w.testPad ? [w.testPad] : []) // one that is plugged in here would move the shelf
  for (const name of ['tutorial', 'seen']) localStorage.setItem(name, name === 'seen' ? '1' : 'existing')
  sessionStorage.setItem('signed', '1')
  w.shelfworn = { version: '0.0.1', build: null, quit() {}, updates: { listen(/** @type {any} */ hear) { w.hearUpdate = hear }, ask: async (/** @type {string} */ what) => (what === 'skip' ? { ...found, ask: false } : { at: 'idle', daily: true }) } }
}, FOUND)

/** Another collection, and all of it there. It goes dark first, and that takes from half a second to some on a busy PC. @param {import('puppeteer-core').Page} page @param {'all' | 'music'} to */
async function collection(page, to) {
  await page.waitForFunction((to) => {
    const { cds } = /** @type {any} */ (window)
    cds.showCollection(to)
    const row = cds.rows.row()
    return row.length > 0 && !cds.state.then && !cds.state.chosen && row.some((/** @type {any} */ i) => i.volume) === (to === 'all')
  }, { timeout: 60000, polling: 100 }, to)
}

/** The pictures are for everybody to see: no folder of the PC where they are taken. These are as long as they come. Runs in the page. */
function madeUpPaths() {
  const all = ['D:\\Shelf', '\\\\nas\\Everything that was kept from the old house\\Comics and manga', 'E:\\Books']
  const names = [...document.querySelectorAll('#folders label > span')]
  names.forEach((e, i) => e.replaceChildren(...all[(i + 1) % all.length].split(/(?<=\\)/).map((part) => Object.assign(document.createElement('span'), { textContent: part }))))
  for (const small of document.querySelectorAll('.one small')) {
    const line = small.firstElementChild
    if (!line) continue
    small.replaceChildren(...all.slice(0, 2).map((path) => {
      const copy = /** @type {HTMLElement} */ (line.cloneNode(true))
      const cut = path.lastIndexOf('\\')
      ;[copy.children[0].textContent, copy.children[1].textContent] = [path.slice(0, cut), path.slice(cut)]
      return copy
    }))
  }
}

/** A volume to the hand from its own place in the row, as when it is pressed. Runs in the page. @param {string} title */
function take(title) {
  const { cds } = /** @type {any} */ (window)
  const slot = cds.rows.row().findIndex((/** @type {any} */ i) => (i.volume?.series ?? i.title).includes(title) || i.title.includes(title))
  if (slot < 0) throw new Error(`${title} is not on the shelf`)
  cds.state.scroll = cds.state.goal = slot
  cds.choose(slot)
}

/** @param {'pc' | 'phone' | 'side' | 'tv'} way */
async function around(way) {
  const [width, height] = SIZES[way]
  const finger = way !== 'pc' && way !== 'tv'
  const asked = (/** @type {string[]} */ ...names) => !wanted || wanted.some((w) => names.some((name) => name.startsWith(w) || w.startsWith(name)))
  const app = await openApp({ ...drawn, width, height, mobile: finger, discs: 14, folders: [await makeShelves(), ...(asked('pdf', 'pad-pdf', 'illustrated', 'pad-illustrated') ? [await makeIllustrated()] : [])], before: behind })
  const { page } = app
  const look = eyes(page, way, finger)
  const cds = (/** @type {string} */ what) => page.evaluate(`(() => { const { cds } = window; return ${what} })()`)
  const come = () => cds('cds.hud.come(60000)')
  /** One is plugged in, or taken away. */
  const pad = (/** @type {boolean} */ on) => page.evaluate((on) => {
    const w = /** @type {any} */ (window)
    const gamepad = { id: 'Wireless Controller (Vendor: 054c Product: 0ce6)', connected: on, buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })), axes: [0, 0, 0, 0] }
    w.testPad = on ? gamepad : null
    const event = new Event(on ? 'gamepadconnected' : 'gamepaddisconnected')
    Object.defineProperty(event, 'gamepad', { value: gamepad })
    window.dispatchEvent(event)
  }, on)
  try {
    await settled(app)
    await page.waitForFunction(() => /** @type {any} */ (window).cds.comics?.items.length > 12, { timeout: 60000 })
    await page.evaluate((lang, finger) => {
      const { cds } = /** @type {any} */ (window)
      if (finger) for (const [side, px] of [['top', 32], ['bottom', 24]]) document.documentElement.style.setProperty(`--safe-${side}`, `${px}px`)
      cds.speak(lang)
      cds.tutorial.skip()
    }, values.lang ?? 'es', finger)
    await collection(page, 'all')
    await wait(900)
    await settled(app)

    // --- The shelf, and what comes over it ---
    await look('shelf', come)
    if (asked('surprise')) {
      // The page hides again what it has no reason to show.
      await look('surprise', async () => {
        await page.evaluate(async () => {
          const { WORDS } = await import(/** @type {string} */ ('/src/words.js'))
          const get = (/** @type {string} */ id) => /** @type {HTMLElement} */ (document.getElementById(id))
          get('fresh').textContent = WORDS[document.documentElement.lang].new_discs
          for (const id of ['surprise', 'fresh']) get(id).hidden = false
        })
        await come()
      })
      await page.evaluate(() => { for (const id of ['surprise', 'fresh']) /** @type {HTMLElement} */ (document.getElementById(id)).hidden = true })
    }
    if (asked('note')) {
      await page.evaluate(() => {
        const get = (/** @type {string} */ id) => /** @type {HTMLElement} */ (document.getElementById(id))
        get('note-says').textContent = 'No se pudo leer el disco. ¿Está conectado?'
        get('note-act').textContent = 'Reintentar'
        for (const id of ['note-act', 'note-close']) get(id).hidden = false
        get('note').classList.add('on', 'wrong')
      })
      await look('note', come)
      await page.evaluate(() => /** @type {HTMLElement} */ (document.getElementById('note')).classList.remove('on', 'wrong'))
    }
    if (asked('waits')) {
      await page.evaluate(() => { const e = document.getElementById('waits'); if (e) { e.textContent = 'Abriendo…'; e.classList.add('on') } })
      await look('waits')
      await page.evaluate(() => document.getElementById('waits')?.classList.remove('on'))
    }
    if (asked('tutorial')) {
      await cds('cds.tutorial.start({ manual: true, hasDiscs: true, blocked: false })')
      await wait(400)
      await look('tutorial', come)
      await cds('cds.tutorial.skip()')
    }
    if (asked('menu')) {
      await cds('cds.menu.open()')
      await wait(450)
      await look('menu')
      await page.evaluate(() => { const e = document.querySelector('#menu'); e?.scrollTo(0, 1e5) })
      await look('menu-end')
      await cds('cds.menu.close()')
      await wait(300)
    }
    // With a controller: what its buttons do is said beside what they do it to. The words are the longest there are.
    if (asked('pad')) {
      await pad(true)
      await wait(300)
      // On a telephone held upright there is no room for those of the views.
      const hints = way === 'phone' ? 1 : 3
      const said = await page.$$eval('.view-pad-hint, .menu-pad-hint', (all) => all.filter((e) => e.checkVisibility()).length)
      if (said !== hints) throw new Error(`with a controller, ${said} of the ${hints} hints over the shelf are there`)
      await look('pad', come)
      await cds('cds.menu.open()')
      await wait(450)
      await look('pad-menu')
      await cds('cds.menu.close()')
      await collection(page, 'music')
      await wait(400)
      await cds('cds.choose(1)')
      await wait(1800)
      await page.evaluate(() => { const e = document.getElementById('disc-pad-hint'); if (e) e.hidden = false }) // only an album of two discs has it
      await look('pad-disc', come)
      await page.evaluate(() => { const e = document.getElementById('disc-pad-hint'); if (e) e.hidden = true })
      await cds('cds.leave()')
      await wait(1200)
      await collection(page, 'all')
      await wait(500)
      await pad(false)
    }
    if (asked('question')) {
      await page.evaluate((found) => /** @type {any} */ (window).hearUpdate(found), FOUND)
      await page.waitForFunction(() => /** @type {HTMLDialogElement | null} */ (document.querySelector('.update-card'))?.open, { timeout: 30000 })
      await look('question')
      for (const [name, state] of /** @type {[string, object][]} */ ([['going', { at: 'downloading', version: '9.9.9', size: 9e7, got: 4e7 }], ['failed', { at: 'failed', version: '9.9.9', size: 9e7, why: 'net' }]])) {
        await page.evaluate((state) => /** @type {any} */ (window).hearUpdate(state), state)
        if (await page.$('.update-card[open]')) await look(`question-${name}`)
      }
      await page.evaluate(() => /** @type {HTMLDialogElement} */ (document.querySelector('.update-card')).close())
    }

    // --- Settings, every section and what opens from it ---
    if (asked('settings')) {
      /** It opens where it was asked only when it was shut. @param {string} section */
      const to = async (section) => {
        await cds('cds.settings.close()')
        await wait(250)
        await cds(`cds.settings.open('${section}')`)
        await wait(250)
        const at = await page.evaluate(() => /** @type {HTMLElement | null} */ (document.querySelector('#settings .set-place:not([hidden])'))?.dataset.place)
        if (at !== section) throw new Error(`Settings was asked for ${section}, and it is at ${at}`)
      }
      for (const section of ['general', 'appearance', 'sound', 'reading', 'controls', 'updates', 'support', 'about']) {
        if (!asked(`settings-${section}`)) continue
        await to(section)
        await look(`settings-${section}`)
        const more = await page.evaluate(() => { const e = [...document.querySelectorAll('#settings .set-pages, #settings .set-place:not([hidden])')].find((e) => e.scrollHeight > e.clientHeight + 40); e?.scrollTo(0, 1e5); return Boolean(e) })
        if (more) await look(`settings-${section}-end`)
        if (section === 'appearance') {
          await page.$eval('#settings [data-set="fine"]', (e) => /** @type {HTMLElement} */ (e).click())
          await wait(250)
          await look('settings-appearance-fine')
        }
        if (section === 'general') {
          await page.$eval('#settings [data-set="unopened"]', (e) => /** @type {HTMLElement} */ (e).click())
          await wait(250)
          await look('settings-general-unopened')
          await to('general')
          await page.$eval('#settings [data-set="forgetUses"]', (e) => /** @type {HTMLElement} */ (e).click())
          await page.waitForSelector('#forget-uses[open]')
          await look('settings-general-forget')
          await page.$eval('#forget-uses', (e) => /** @type {HTMLDialogElement} */ (e).close())
          await page.$eval('#settings [data-set="folders"]', (e) => /** @type {HTMLElement} */ (e).click())
          await page.waitForSelector('#music[open]', { timeout: 10000 })
          await wait(500)
          await look('settings-general-folders', () => page.evaluate(madeUpPaths))
          // The keyboard went by the list of sections, and each one shows what it has.
          await to('general')
          await page.$eval('#settings [data-set="folders"]', (e) => /** @type {HTMLElement} */ (e).click())
          await page.waitForSelector('#music[open]', { timeout: 10000 })
          await wait(500)
          await page.evaluate(() => { for (const e of document.querySelectorAll('#music details')) /** @type {HTMLDetailsElement} */ (e).open = true })
          await look('settings-general-folders-one', () => page.evaluate(madeUpPaths))
          await to('general')
        }
        if (finger && section === 'general') {
          await page.$eval('#settings .set-back', (e) => /** @type {HTMLElement} */ (e).click())
          await wait(250)
          await look('settings-general-list')
        }
      }
      await cds('cds.settings.close()')
      await wait(300)
    }
    // Two questions that only come in their time.
    for (const id of ['stuck', 'lookup-consent']) {
      if (!asked(id)) continue
      await page.evaluate(async (id) => {
        const { WORDS } = await import(/** @type {string} */ ('/src/words.js'))
        const words = WORDS[document.documentElement.lang]
        const says = { 'stuck-says': words.folders_slow, 'stuck-again': words.retry, 'stuck-leave': words.back, 'lookup-consent-title': words.consent_title, 'lookup-consent-detail': words.consent_detail, 'lookup-yes': words.consent_yes, 'lookup-no': words.consent_no, 'lookup-failed': words.consent_failed }
        for (const [name, text] of Object.entries(says)) {
          if (!text) throw new Error(`there are no words for ${name}`)
          Object.assign(/** @type {HTMLElement} */ (document.getElementById(name)), { textContent: text, hidden: false })
        }
        /** @type {HTMLDialogElement} */ (document.getElementById(id)).showModal()
      }, id)
      await look(id)
      await page.$eval(`#${id}`, (e) => /** @type {HTMLDialogElement} */ (e).close())
    }

    // --- A disc in the hand, a comic and a book ---
    if (asked('disc')) {
      await collection(page, 'music')
      await wait(400)
      await cds('cds.choose(1)')
      await wait(1800)
      await look('disc', come)
      await cds('cds.leave()')
      await wait(1200)
      await collection(page, 'all')
      await wait(500)
    }
    for (const [what, title] of [['comic', 'Salt Lantern'], ['pdf', 'Hills'], ['illustrated', 'Plates'], ['book', 'Orchard']]) {
      if (!asked(what, `pad-${what}`)) continue
      await page.waitForFunction(() => !(/** @type {any} */ (window).cds.comics.state().holds), { timeout: 40000 }) // the one before is in its place
      await page.evaluate(take, title)
      await page.waitForFunction(() => /** @type {any} */ (window).cds.comics.state().out?.phase === 'held', { timeout: 40000 })
      await wait(500)
      await look(`${what}-held`, come)
      await page.evaluate(() => void /** @type {any} */ (window).cds.comics.open())
      await page.waitForFunction(() => /** @type {any} */ (window).cds.comics.state().holds === 'reading', { timeout: 40000 })
      await wait(1500)
      const bar = what === 'comic' || what === 'pdf' ? '.reader-bar' : '.text-reader-bar'
      const shown = async () => {
        for (let i = 0; i < 6 && !(await page.$eval(bar, (e) => e.matches('.shown'))); i++) {
          if (finger) await page.touchscreen.tap(width / 2, height / 2)
          else await page.mouse.click(width / 2, height / 2)
          await wait(500)
        }
        await page.$eval(bar, (e) => e.dispatchEvent(new Event('pointerdown', { bubbles: true })))
      }
      await look(what, shown)
      // With a controller the bar has one button more.
      if (asked(`pad-${what}`)) {
        await pad(true)
        // It is there from the next time the bar comes.
        const press = () => (finger ? page.touchscreen.tap(width / 2, height / 2) : page.mouse.click(width / 2, height / 2))
        for (let i = 0; i < 6 && (await page.$eval(bar, (e) => e.matches('.shown'))); i++) await press().then(() => wait(500))
        await shown()
        if (!(await page.$$eval(`${bar} button`, (all, says) => all.some((b) => b.checkVisibility() && says.includes(b.textContent ?? '')), ['Zoom', 'Acercar']))) throw new Error(`with a controller, the bar of a ${what} has no zoom`)
        await look(`pad-${what}`, shown)
        await pad(false)
      }
      const buttons = await page.$$eval(`${bar} button`, (all) => all.length)
      for (let i = 1; i < buttons; i++) {
        // Each button that opens a panel, and the panel.
        await shown()
        const opens = await page.evaluate((bar, i) => {
          const button = /** @type {HTMLElement} */ (document.querySelectorAll(`${bar} button`)[i])
          if (!button?.matches('[aria-expanded="false"]') || !button.checkVisibility()) return false
          button.click()
          return true
        }, bar, i)
        if (!opens) continue
        await wait(350)
        await look(`${what}-panel${i}`, shown)
        await page.evaluate((bar, i) => /** @type {HTMLElement} */ (document.querySelectorAll(`${bar} button`)[i])?.click(), bar, i)
      }
      await page.evaluate(() => /** @type {any} */ (window).cds.comics.reader().close())
      await wait(1500)
      await page.evaluate(() => /** @type {any} */ (window).cds.comics.back())
      await wait(1500)
    }
    const thrown = app.wrong.filter((w) => !w.startsWith('Failed to load resource'))
    if (thrown.length) wrong.set(`errors   the page: ${thrown[0]}`, new Set([way]))
  } finally {
    await app.close()
  }
}

/** The first time, with nothing chosen yet: some music that was found, or none. @param {'pc' | 'phone' | 'side'} way */
async function first(way) {
  const [width, height] = SIZES[way]
  const finger = way !== 'pc'
  const data = await mkdtemp(join(tmpdir(), 'shelfworn-look-'))
  const empty = join(data, 'Empty')
  await mkdir(empty)
  const library = await openLibrary({ data, before: '', find: async () => [] })
  const comics = await openComics({ data })
  const app = await openPage({ ...drawn, width, height, mobile: finger, library, comics, query: '&light', first: true, choose: async () => empty, before: (page) => page.evaluateOnNewDocument(() => { navigator.getGamepads = () => [] }) })
  const { page } = app
  try {
    await page.waitForSelector('#music[open] #choose:enabled', { timeout: 30000 })
    if (finger) await page.evaluate(() => { for (const [side, px] of [['top', 32], ['bottom', 24]]) document.documentElement.style.setProperty(`--safe-${side}`, `${px}px`) })
    await wait(500)
    const look = eyes(page, way, finger)
    await look('first')
    await page.click('#one-by-one summary')
    await look('first-more')
    await page.click('#one-by-one summary')
    // Where it stays when what was chosen has nothing to put on a shelf.
    await addFolder(page, { go: false })
    await page.evaluate(() => {
      for (const e of document.querySelectorAll('#music details')) /** @type {HTMLDetailsElement} */ (e).open = true
    })
    await page.evaluate(madeUpPaths)
    await look('first-nothing')
  } finally {
    await app.close()
    await rm(data, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(() => {})
  }
}

/** The page of the Android app, where it is not that of the PC: its own styles, its folders and its licences. */
async function android() {
  const app = await openApp({ ...drawn, phone: true, discs: 6 })
  const { page } = app
  try {
    await settled(app)
    const look = eyes(page, 'android', true)
    const cds = (/** @type {string} */ what) => page.evaluate(`(() => { const { cds } = window; return ${what} })()`)
    await cds("(cds.speak('es'), cds.tutorial.skip())")
    await wait(500)
    await look('shelf', () => cds('cds.hud.come(60000)'))
    await cds('cds.menu.open()')
    await wait(450)
    await look('menu')
    await cds('cds.menu.close()')
    await wait(300)
    await cds("cds.settings.open('about')")
    await wait(300)
    await look('settings-about')
    await page.$eval('#settings .licences', (e) => /** @type {HTMLElement} */ (e).click())
    await page.waitForSelector('#licences[open]')
    await wait(400)
    await look('settings-licences')
    await page.$eval('#licences', (e) => /** @type {HTMLDialogElement} */ (e).close())
    await cds('cds.settings.close()')
    await wait(300)
    await cds("cds.settings.open('general')")
    await wait(300)
    await page.$eval('#settings [data-set="folders"]', (e) => /** @type {HTMLElement} */ (e).click())
    await page.waitForSelector('#music[open]', { timeout: 10000 })
    await page.evaluate(() => { for (const e of document.querySelectorAll('#music details')) /** @type {HTMLDetailsElement} */ (e).open = true })
    await wait(400)
    await look('settings-folders')
    await addFolder(page)
    // A series that does not say which way it is read.
    await page.waitForFunction(() => /** @type {any} */ (window).cds.comics?.items.some((/** @type {any} */ i) => i.volume.series === 'Paper Boats'), { timeout: 60000 })
    await cds('cds.settings.close()')
    await wait(500)
    await collection(page, 'all')
    await page.waitForFunction(() => /** @type {any} */ (window).cds.rows.row().some((/** @type {any} */ i) => i.volume?.series === 'Paper Boats'), { timeout: 30000 })
    await page.evaluate(take, 'Paper Boats')
    await page.waitForFunction(() => /** @type {any} */ (window).cds.comics.state().out?.phase === 'held', { timeout: 40000 })
    await page.evaluate(() => void /** @type {any} */ (window).cds.comics.open())
    await page.waitForSelector('.comic-ask[open]', { timeout: 20000 })
    await look('way')
  } finally {
    await app.close()
  }
}

const SCREENS = values.scenes?.split(',') ?? []
for (const way of /** @type {('pc' | 'phone' | 'side' | 'tv')[]} */ (ways.filter((w) => w !== 'android'))) {
  if (!SCREENS.length || SCREENS.some((s) => !s.startsWith('first'))) await around(way)
  if (!SCREENS.length || SCREENS.some((s) => s.startsWith('first'))) if (way !== 'tv') await first(way)
}
if (ways.includes('android')) await android()
const lines = [...wrong].sort(([a], [b]) => a.localeCompare(b))
const LEAST = 60
for (const [line, where] of values.all ? lines : lines.slice(0, LEAST)) console.log(`BAD ${line}\n      ${[...where].slice(0, 3).join(', ')}${where.size > 3 ? ` and ${where.size - 3} more` : ''}`)
if (!values.all && lines.length > LEAST) console.log(`… and ${lines.length - LEAST} more: --all says them.`)
const counts = lines.reduce((/** @type {Record<string, number>} */ all, [line]) => { const rule = line.split(' ')[0]; all[rule] = (all[rule] ?? 0) + 1; return all }, {})
console.log(lines.length ? `${lines.length} faults in ${screens} screens: ${JSON.stringify(counts)}` : `ok  ${screens} screens as docs/look.md says, and ${asked} times what is pressed is read in every state it can be in`)
process.exit(lines.length ? 1 : 0)
