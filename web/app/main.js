// The page: the entrance, and from there the app itself, with its tabs.
import { createIntro, loadSounds } from '../../public/brand/shelfworn-intro.js'
import { framing } from './engine/framing.js'
import { phone } from './engine/phone.js'
import { findLevel } from './engine/quality.js'
import { renewed, without } from './engine/stage.js'
import { didTouch, handTouches } from './engine/touches.js'
import { languageFor } from './engine/words.js'
import { enterBy, pileOf, rehearse } from './entrance.js'
import { frameFor, isPage, PAGES } from './frame.js'
import { createPages, write } from './pages.js'
import { showPlain } from './plain.js'
import { keepUnderBar } from './strip.js'
import { SAYS } from './words.js'

const $ = (/** @type {string} */ id) => /** @type {HTMLElement} */ (document.getElementById(id))
const query = new URLSearchParams(location.search)
const still = matchMedia('(prefers-reduced-motion: reduce)')
/** @param {string} key @param {string} [value] */
function kept(key, value) {
  try {
    if (value !== undefined) localStorage.setItem(key, value)
    return localStorage.getItem(key)
  } catch {
    return null // a browser that keeps nothing
  }
}
keepUnderBar()
const FIRST = 'crate'
/** How long the controls stay for somebody who has just come in, in milliseconds. */
const NEW = 9000

// --- Words ------------------------------------------------------------------------------------------

let language = location.pathname === '/es/' || location.pathname === '/es/index.html' ? 'es' : languageFor(kept('language') ?? navigator.language)
/** @type {import('./pages.js').Support | null} */
let support = null
/** Whose music the samples are. @type {string[]} */
let artists = []
const speak = () => {
  document.documentElement.lang = language
  write(language, support, artists)
}
speak()
/** Says whose the music is. @param {{ artist: string }[]} albums */
function name(albums) {
  artists = [...new Set(albums.map((a) => a.artist))].filter((a) => !['Shelfworn', 'Various Artists', 'Nobody in Particular', 'Your Handwriting'].includes(a))
  speak()
}
const showFlat = async () => name(await showPlain(language))
void fetch('/support.json').then((res) => res.json()).then((all) => {
  support = all
  speak()
})

/** The two cases that are pages have a name in each language, on their spines too. One that is out waits to be back. @param {any} cds */
function nameCases(cds) {
  for (const album of cds.albums) {
    if (!isPage(album.id) || cds.state.chosen?.album === album) continue
    const title = SAYS[language][/** @type {'support_tab' | 'download_tab'} */ (`${album.id}_tab`)]
    if (album.title === title) continue
    album.title = title
    const painted = cds.skins.get(album.id)?.skin
    cds.skins.delete(album.id)
    painted?.print.dispose()
    painted?.label.dispose()
    cds.wake()
  }
}

// --- The app, loaded in the dark --------------------------------------------------------------------

/** What the recordings are decoded for, and sounded at. */
const RATE = 48000
/** Stopped with its first five cases in a pile. */
const app = (async () => {
  // Now, and once for the signature and for what is done: decoding them stops the picture, and later there is one moving.
  const sounds = loadSounds(/** @type {any} */ (new OfflineAudioContext(1, 1, RATE)))
  await Promise.race([import('../../src/main.js'), new Promise((_, reject) => (without.lost = reject))])
  const { cds } = /** @type {any} */ (window)
  renewed.draw = () => cds.wake()
  if (location.pathname === '/es/' || location.pathname === '/es/index.html') cds.speak(language)
  cds.freeze(true)
  name(cds.albums)
  frameFor(cds)
  const pages = createPages(cds)
  nameCases(cds)
  addEventListener('pointerup', () => cds.wake()) // let go where it already was, the picture has nothing new to draw
  /** @type {string | null} */
  let chosen = null
  framing.before = () => {
    const id = cds.state.chosen?.album.id ?? null
    if (id !== chosen) {
      chosen = id
      queueMicrotask(() => {
        pages.follow()
        nameCases(cds)
      })
    }
    queueMicrotask(pages.settle)
  }
  const at = Math.max(0, cds.rows.placeOf('take-one-out'))
  cds.still({ view: 'pile', since: 60, goal: at, scroll: at })
  const from = performance.now()
  while (!cds.shown() && performance.now() - from < 20000) await new Promise((resolve) => setTimeout(resolve, 60))
  if (!phone) {
    cds.still({ view: FIRST, since: 60 })
    await findLevel(cds)
    cds.still({ view: 'pile', since: 60 })
  }
  addEventListener('click', (e) => e.target instanceof Element && e.target.closest('a.main') && didTouch('button'))
  const files = /** @type {Record<string, { data: Float32Array<ArrayBuffer>, start: number, gain: number }>} */ (await sounds)
  return { cds, pages, sounds: files }
})()
app.then(() => (still.matches ? undefined : rehearse($('signature'), createIntro))).then(() => $('enter').classList.add('ready'), (error) => {
  console.warn(error)
  void showFlat()
})

// A computer can take the graphics card away from the page, and give it back or not. Without it there is no picture: if
// it does not come back soon, the same discs go on flat.
const PATIENCE = 6000
let waiting = 0
$('stage').addEventListener('webglcontextlost', () => {
  document.body.classList.add('dark')
  const giveUp = () => {
    if (document.hidden) return void (waiting = window.setTimeout(giveUp, PATIENCE)) // it is not given back to a page nobody sees
    void app.then(({ cds }) => {
      cds.freeze(true)
      void cds.player.pause()
      for (const open of document.querySelectorAll('dialog[open]')) /** @type {HTMLDialogElement} */ (open).close()
      void showFlat()
    })
  }
  clearTimeout(waiting)
  waiting = window.setTimeout(giveUp, PATIENCE)
})
$('stage').addEventListener('webglcontextrestored', () => {
  clearTimeout(waiting)
  document.body.classList.remove('dark')
})

$('other').addEventListener('click', () => {
  language = language === 'en' ? 'es' : 'en'
  kept('language', language)
  speak()
  void app.then(({ cds, pages }) => {
    cds.speak(language)
    pages.credit()
    nameCases(cds)
  }, () => showFlat())
})

/** @type {Promise<void> | null} */
let comicsJoined = null
let lastTouch = 0
let pointerDown = false
addEventListener('pointerdown', () => { pointerDown = true; lastTouch = performance.now() }, true)
addEventListener('pointermove', () => { if (pointerDown) lastTouch = performance.now() }, true)
addEventListener('pointerup', () => { pointerDown = false; lastTouch = performance.now() }, true)
addEventListener('pointercancel', () => { pointerDown = false; lastTouch = performance.now() }, true)
addEventListener('wheel', () => { lastTouch = performance.now() }, { passive: true, capture: true })
addEventListener('keydown', () => { lastTouch = performance.now() }, true)

/** Loads the three made-up volumes strictly after the entrance and splices them onto the shelf only while idle. @param {any} cds */
function joinComicsLater(cds) {
  if (comicsJoined) return
  comicsJoined = (async () => {
    /** @type {{ id: string, series: string, number: number, title: string, author: string, pages: number, rtl: boolean, kind: 'manga' | 'comic', mark: string, samplePages: string[] }[] | null} */
    let list = null
    for (const delay of [0, 1500, 3500, 7000]) {
      if (delay) await new Promise((r) => setTimeout(r, delay))
      try {
        const res = await fetch('/api/comics')
        if (!res.ok) continue
        list = await res.json()
        break
      } catch {
        // Quiet retry on transient network failure.
      }
    }
    if (!list?.length) return
    /** @type {Record<string, string[]>} */
    const pagesMap = {}
    for (const v of list) pagesMap[v.id] = v.samplePages
    Object.assign(globalThis, { __webComicPages: pagesMap })
    const shelf = list.map(({ id, series, number, title, pages, rtl, kind, mark }) => ({ id, series, number, title, pages, rtl, kind, mark }))
    const quiet = () => !pointerDown && performance.now() - lastTouch >= 400 && !cds.state.chosen && !cds.state.then
    for (let tries = 0; tries < 3; tries++) {
      try {
        for (;;) {
          while (!quiet()) await new Promise((r) => setTimeout(r, 250))
          if (await cds.joinComics(shelf, quiet)) return
          await new Promise((r) => setTimeout(r, 250))
        }
      } catch {
        await new Promise((r) => setTimeout(r, 2000 * (tries + 1)))
      }
    }
  })().catch(() => { comicsJoined = null })
}

// --- Coming in --------------------------------------------------------------------------------------

$('enter').addEventListener('click', async () => {
  const context = new AudioContext({ sampleRate: RATE })
  void context.resume() // the tap is what lets it
  $('enter').classList.add('gone')
  $('enter').setAttribute('tabindex', '-1')
  const { cds, pages, sounds } = await app
  // The signature has the same box, so the door's is gone before it begins.
  await Promise.allSettled([...document.querySelectorAll('#enter .box')].flatMap((box) => box.getAnimations()).filter((a) => a instanceof CSSTransition).map((a) => a.finished))
  const host = document.createElement('div')
  $('signature').append(host)
  const intro = createIntro(host, { version: 'stack', theme: 'dark', sound: true, audioContext: context, sounds: Object.fromEntries(Object.entries(sounds).map(([name, { data, start, gain }]) => [name, { src: data, start, gain }])) })
  await enterBy({ intro, host, cds, still: still.matches, pieces: /** @type {any} */ ($('pieces')), piles: () => pileOf(cds), first: query.get('view') ?? FIRST })
  for (const id of ['enter', 'signature', 'pieces']) $(id).remove()
  $('stage').focus({ preventScroll: true })
  // With no pieces to see falling, the door still makes the sound it promised.
  await handTouches({ context, files: sounds })
  if (still.matches) didTouch('take')
  cds.hud.come(NEW)
  const asked = location.hash.slice(1)
  history.replaceState(null, '', location.pathname + location.search)
  if (isPage(asked)) setTimeout(() => pages.go(asked), 1300)
  // Bring the sample comics after the entrance transition settles so the first view stays light and crisp.
  setTimeout(() => joinComicsLater(cds), isPage(asked) ? 2600 : still.matches ? 250 : 1050)
}, { once: true })
// Who asked for less movement gets another view at once, not its cases flying there.
$('views').addEventListener('click', (e) => {
  const view = /** @type {HTMLElement | null} */ (/** @type {Element} */ (e.target).closest('[data-view]'))?.dataset.view
  if (!view || !still.matches) return
  e.stopImmediatePropagation()
  void app.then(({ cds }) => {
    if (view !== cds.state.view) didTouch('view')
    cds.still({ view, since: 60 })
    cds.freeze(false)
    $('stage').animate({ opacity: [0, 1] }, 240)
  })
}, true)
addEventListener('hashchange', () => void app.then(({ pages }) => PAGES.some((p) => `#${p}` === location.hash) && pages.go(location.hash.slice(1))))
