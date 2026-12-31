// The page: the entrance, and from there the app itself, with its tabs.
import { isLight } from '../../src/theme.js'
import { createIntro, loadSounds } from '../../public/brand/shelfworn-intro.js'
import { framing } from './engine/framing.js'
import { phone } from './engine/phone.js'
import { findLevel } from './engine/quality.js'
import { renewed, without } from './engine/stage.js'
import { didTouch, handTouches } from './engine/touches.js'
import { languageFor } from './engine/words.js'
import { enterBy, pileOf, rehearse } from './entrance.js'
import { FIRST, forgetOldCrate } from './first-view.js'
import { frameFor, isLidPage, isPage, PAGES } from './frame.js'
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
forgetOldCrate() // before the app reads what is kept
/** The view asked for by the address, else the one left there the last time. */
const firstView = () => query.get('view') ?? kept('view') ?? FIRST
/** An address that names where it goes has no door (straight.js): who asks for the sample shelf, or for a page of the site. */
const straight = 'straight' in document.documentElement.dataset
/** How long the controls stay for somebody who has just come in, in milliseconds. */
const NEW = 9000

// --- Words ------------------------------------------------------------------------------------------

let silentDoor = kept('silent') === '1'
let language = location.pathname === '/es/' || location.pathname === '/es/index.html' ? 'es' : languageFor(kept('language') ?? navigator.language)
/** @type {import('./pages.js').Support | null} */
let support = null
/** Whose music the samples are. @type {string[]} */
let artists = []
const syncDoorSound = () => {
  const says = SAYS[language]
  const soundBtn = document.getElementById('door-sound')
  if (soundBtn) {
    soundBtn.setAttribute('aria-pressed', silentDoor ? 'true' : 'false')
    soundBtn.setAttribute('aria-label', silentDoor ? says.door_unmute : says.door_mute)
    soundBtn.title = silentDoor ? says.door_unmute : says.door_mute
  }
}
const speak = () => {
  document.documentElement.lang = language
  write(language, support, artists)
  syncDoorSound()
}
speak()
/** Says whose the music is. @param {{ artist: string }[]} albums */
function name(albums) {
  artists = [...new Set(albums.map((a) => a.artist))].filter((a) => !['Shelfworn', 'Various Artists', 'Nobody in Particular', 'Your Handwriting'].includes(a))
  speak()
}
/** @type {Promise<void> | null} */
let flatShown = null
/** @type {(() => void) | null} */
let abortDoor = null
let appFailed = false
const showFlat = () => (flatShown ??= (async () => {
  abortDoor?.()
  for (const id of ['door', 'signature', 'pieces']) document.getElementById(id)?.remove()
  name(await showPlain(language))
})())
void fetch('/support.json').then((res) => res.json()).then((all) => {
  support = all
  speak()
})

/** The page cases and Thank You disc have a name in each language, on their spines too. One that is out waits to be back. @param {any} cds */
function nameCases(cds) {
  for (const album of cds.albums) {
    if (!isLidPage(album.id) || cds.state.chosen?.album === album) continue
    const title = album.id === 'thanks' ? SAYS[language].thanks_title : SAYS[language][/** @type {'support_tab' | 'download_tab'} */ (`${album.id}_tab`)]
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
// Decode the tiny embedded entrance sounds right away so pressing the door starts the signature immediately while 3D loads behind it.
const decodedSounds = loadSounds(/** @type {any} */ (new OfflineAudioContext(1, 1, RATE)))
/** Stopped with its first five cases in a pile. */
const app = (async () => {
  await Promise.race([import('../../src/main.js'), new Promise((_, reject) => (without.lost = reject))])
  const { cds } = /** @type {any} */ (window)
  renewed.draw = () => cds.wake()
  if (location.pathname === '/es/' || location.pathname === '/es/index.html') cds.speak(language)
  cds.freeze(true)
  name(cds.albums)
  frameFor(cds)
  const pages = createPages(cds)
  nameCases(cds)
  // A telephone has no room at the foot: what is in its corner is in the menu too.
  const settingsRow = $('menu').querySelector('.settings-row')
  for (const link of $('out').children) {
    const row = /** @type {HTMLElement} */ (link.cloneNode(true))
    row.removeAttribute('id')
    row.className = 'row-action out-row brand'
    row.append(/** @type {string} */ (row.getAttribute('aria-label')))
    settingsRow?.before(row)
  }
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
    queueMicrotask(() => {
      pages.syncThanks()
      pages.settle()
    })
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
  const files = /** @type {Record<string, { data: Float32Array<ArrayBuffer>, start: number, gain: number }>} */ (await decodedSounds)
  return { cds, pages, sounds: files }
})()
let entered = false
app.then(
  () => (entered || still.matches ? undefined : rehearse($('signature'), createIntro)),
  (error) => {
    appFailed = true
    console.warn(error)
    void showFlat()
  }
).then(() => {
  if (appFailed || flatShown) return
  document.getElementById('enter')?.classList.add('ready')
  if (straight) void enterDoor()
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
    }, () => {})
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

/** A part of a sample PDF, answered as the app's library answers it. @param {string} file @param {number} from @param {number} length */
async function partOf(file, from, length) {
  const res = await fetch(file, { headers: { range: `bytes=${from}-${from + length - 1}` } })
  if (!res.ok) return res
  const bytes = await res.arrayBuffer()
  // Whoever gives the whole file instead of a part of it is cut here.
  const whole = res.status === 206 ? res.headers.get('content-range')?.split('/')[1] : String(bytes.byteLength)
  return new Response(res.status === 206 ? bytes : bytes.slice(from, from + length), { headers: { 'x-size': whole ?? '' } })
}
/** Loads the sample volumes strictly after the entrance and splices them onto the shelf only while idle. @param {any} cds */
function joinComicsLater(cds) {
  if (comicsJoined) return
  comicsJoined = (async () => {
    /** @type {{ id: string, series: string, number: number | null, title: string, author: string, pages: number, rtl: boolean, kind: 'manga' | 'comic' | 'book', mark: string, samplePages: string[], mode?: 'text' | 'pdf', file?: string }[] | null} */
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
    const files = Object.fromEntries(list.map((v) => [v.id, v.file]))
    Object.assign(globalThis, { __webComicPages: pagesMap, __webRange: (/** @type {string} */ id, /** @type {number} */ from, /** @type {number} */ length) => partOf(String(files[id]), from, length) })
    const shelf = list.map(({ id, series, number, title, author, pages, rtl, kind, mark, mode }) => ({ id, series, number, title, author, pages, rtl, kind, mark, ...(mode ? { mode } : {}) }))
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

/** Enters the collection with or without sound according to the speaker toggle; the signature plays whole as the loading screen while 3D finishes behind it. */
async function enterDoor() {
  if (entered || appFailed || flatShown) return
  entered = true
  const silent = silentDoor || straight
  removeEventListener('keydown', onDoorKey)
  const context = new AudioContext({ sampleRate: RATE })
  if (!silent) void context.resume() // the tap is what lets it
  $('door').classList.add('gone')
  $('enter').classList.add('gone')
  $('enter').setAttribute('tabindex', '-1')
  $('try').setAttribute('tabindex', '-1')
  $('door-sound').setAttribute('tabindex', '-1')
  let aborted = false
  let failDoor = () => {}
  const cancelled = new Promise((_, reject) => { failDoor = () => reject(new Error('app-failed')) })
  cancelled.catch(() => {})
  /** @type {ReturnType<typeof createIntro> | null} */
  let intro = null
  /** @type {HTMLDivElement | null} */
  let host = null
  abortDoor = () => {
    if (aborted) return
    aborted = true
    intro?.destroy()
    intro = null
    host?.remove()
    host = null
    void context.close().catch(() => {})
    for (const id of ['door', 'signature', 'pieces']) document.getElementById(id)?.remove()
    failDoor()
  }
  try {
    if (still.matches || straight) {
      host = document.createElement('div')
      $('signature')?.append(host)
      intro = createIntro(host, { version: 'stack', theme: isLight() ? 'light' : 'dark', sound: false })
      intro.seek(intro.duration)
      const { cds, pages, sounds } = await Promise.race([app, cancelled])
      if (aborted) return
      if (silentDoor) {
        cds.sound.muted = true
        cds.player.volume(0)
        cds.menu.draw()
      }
      await enterBy({ intro, host, cds, still: true, pieces: /** @type {any} */ ($('pieces')), piles: () => pileOf(cds), first: firstView() })
      abortDoor = null
      for (const id of ['door', 'signature', 'pieces']) document.getElementById(id)?.remove()
      $('stage').focus({ preventScroll: true })
      await handTouches({ context, files: sounds })
      if (!silent) didTouch('take')
      const rememberMute = () => setTimeout(() => kept('silent', cds.sound.muted ? '1' : ''), 0)
      addEventListener('keydown', (e) => { if (e.key === 'm' || e.key === 'M') rememberMute() })
      $('menu').addEventListener('click', rememberMute)
      $('menu').addEventListener('input', rememberMute)
      cds.hud.come(NEW)
      const asked = location.hash.slice(1)
      history.replaceState(null, '', location.pathname + location.search)
      if (isPage(asked)) setTimeout(() => pages.go(asked), straight ? 200 : 1300)
      setTimeout(() => joinComicsLater(cds), isPage(asked) ? 2600 : 250)
      return
    }

    // Start the full signature animation immediately (loading happens behind it); the pink piece fades out right where it is, losing its word on the way.
    const files = /** @type {Record<string, { data: Float32Array<ArrayBuffer>, start: number, gain: number }>} */ (await Promise.race([decodedSounds, cancelled]))
    if (aborted || appFailed) return
    await Promise.race([Promise.allSettled([...document.querySelectorAll('#try .box')].flatMap((box) => box.getAnimations()).filter((a) => a instanceof CSSTransition).map((a) => a.finished)), cancelled])
    if (aborted || appFailed) return
    host = document.createElement('div')
    $('signature')?.append(host)
    intro = createIntro(host, {
      version: 'stack',
      theme: isLight() ? 'light' : 'dark',
      sound: !silent,
      audioContext: context,
      sounds: Object.fromEntries(Object.entries(files).map(([name, { data, start, gain }]) => [name, { src: data, start, gain }]))
    })
    /** @type {Awaited<typeof app> | null} */
    let readyApp = null
    const realPlay = intro.play.bind(intro)
    intro.play = async (from = 0) => {
      await Promise.race([realPlay(from), cancelled])
      if (aborted) throw new Error('app-failed')
      readyApp = await Promise.race([app, cancelled])
    }
    const cdsProxy = new Proxy({}, {
      get(_, prop) {
        const value = readyApp?.cds[prop]
        return typeof value === 'function' ? value.bind(readyApp?.cds) : value
      }
    })
    await enterBy({ intro, host, cds: cdsProxy, still: false, pieces: /** @type {any} */ ($('pieces')), piles: () => pileOf(/** @type {Awaited<typeof app>} */ (readyApp).cds), first: firstView() })
    const { cds, pages, sounds } = readyApp ?? await Promise.race([app, cancelled])
    if (aborted) return
    abortDoor = null
    if (silent) {
      cds.sound.muted = true
      cds.player.volume(0)
      cds.menu.draw()
    }
    for (const id of ['door', 'signature', 'pieces']) document.getElementById(id)?.remove()
    $('stage').focus({ preventScroll: true })
    await handTouches({ context, files: sounds })
    const rememberMute = () => setTimeout(() => kept('silent', cds.sound.muted ? '1' : ''), 0)
    addEventListener('keydown', (e) => { if (e.key === 'm' || e.key === 'M') rememberMute() })
    $('menu').addEventListener('click', rememberMute)
    $('menu').addEventListener('input', rememberMute)
    cds.hud.come(NEW)
    const asked = location.hash.slice(1)
    history.replaceState(null, '', location.pathname + location.search)
    if (isPage(asked)) setTimeout(() => pages.go(asked), 1300)
    // Bring the sample comics after the entrance transition settles so the first view stays light and crisp.
    setTimeout(() => joinComicsLater(cds), isPage(asked) ? 2600 : 1050)
  } catch {
    abortDoor?.()
    await showFlat()
  }
}
/** Enter or Space with nothing else in hand presses the pink key. @param {KeyboardEvent} e */
function onDoorKey(e) {
  if (entered || straight || document.body.classList.contains('flat') || e.altKey || e.metaKey || e.ctrlKey) return
  if (e.key !== 'Enter' && e.key !== ' ') return
  if (document.activeElement === document.getElementById('door-sound')) return
  e.preventDefault()
  if (document.activeElement === $('enter')) return void enterDoor()
  $('try').classList.add('pressing')
  setTimeout(() => $('try').click(), 80)
}
// Back from there, the key is up again.
addEventListener('pageshow', () => document.getElementById('try')?.classList.remove('pressing'))
addEventListener('keydown', onDoorKey)
// Enter on a link is the link's. The door and the app listen for it on the window, and would keep the link from opening.
document.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target instanceof Element && e.target.closest('a[href]')) e.stopPropagation() })
$('enter').addEventListener('click', () => void enterDoor(), { once: true })
$('door-sound').addEventListener('click', (e) => {
  e.stopPropagation()
  silentDoor = !silentDoor
  kept('silent', silentDoor ? '1' : '')
  syncDoorSound()
})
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
  }, () => {})
}, true)
addEventListener('hashchange', () => void app.then(({ pages }) => PAGES.some((p) => `#${p}` === location.hash) && pages.go(location.hash.slice(1)), () => {}))
