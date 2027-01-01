// The page: the entrance, and from there the app itself, with its tabs.
import { isLight } from '../../src/theme.js'
import { createIntro, loadSounds } from '../../public/brand/shelfworn-intro.js'
import { framing } from './engine/framing.js'
import { phone } from './engine/phone.js'
import { findLevel } from './engine/quality.js'
import { renewed, without } from './engine/stage.js'
import { didTouch, handTouches } from './engine/touches.js'
import { languageFor } from './engine/words.js'
import { enterBy, rehearse } from './entrance.js'
import { pilePlace } from './engine/pile.js'
import { ownFolder, savedShelf } from './own.js'
import { seconds, startCounting, tell } from './measure.js'
import { watch, watchLinks } from './watch.js'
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
/** The graphics card was taken away and not given back. */
let lost = false
const showFlat = () => (flatShown ??= (async () => {
  abortDoor?.()
  for (const id of ['door', 'signature', 'pieces']) document.getElementById(id)?.remove()
  tell('no_3d', { why: lost ? 'lost' : document.createElement('canvas').getContext('webgl2') ? 'failed' : 'no webgl' })
  name(await showPlain(language))
})())
void fetch('/support.json').then((res) => res.json()).then((all) => {
  support = all
  watchLinks(all.links ?? {})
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
startCounting(SHELFWORN_VERSION)
if (!straight) tell('door')
// Whoever had a folder of their own goes back to it from the pink piece, and "Use my folder" asks for one right here.
let keptFolder = false
void savedShelf().then((yes) => (keptFolder = yes))
$('own').addEventListener('click', (e) => void ownFolder(e))

/** Whether the signature plays on the way in. Without it the shelf comes at once. */
const SIGNATURE = true
/** @type {Promise<void> | null} */
let comicsJoined = null
/** What the app is told of the sample volumes, or null if their list did not come. */
async function askVolumes() {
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
  if (!list?.length) return null
  const pagesMap = Object.fromEntries(list.map((v) => [v.id, v.samplePages]))
  const files = Object.fromEntries(list.map((v) => [v.id, v.file]))
  Object.assign(globalThis, { __webComicPages: pagesMap, __webRange: (/** @type {string} */ id, /** @type {number} */ from, /** @type {number} */ length) => partOf(String(files[id]), from, length) })
  return list.map(({ id, series, number, title, author, pages, rtl, kind, mark, mode }) => ({ id, series, number, title, author, pages, rtl, kind, mark, ...(mode ? { mode } : {}) }))
}
/** Asked for as the page loads, beside the app itself. */
let volumesAsked = askVolumes()
// Its code too: it is wanted as soon as the app is there.
void import('../../src/comics.js').catch(() => {})
const sampleVolumes = async () => {
  const shelf = await volumesAsked
  if (!shelf) volumesAsked = askVolumes()
  return shelf ?? (await volumesAsked)
}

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
  const privacy = /** @type {HTMLElement} */ ($('privacy').cloneNode(true))
  privacy.removeAttribute('id')
  privacy.className = 'row-action out-row privacy-row'
  settingsRow?.before(privacy)
  // Upright on a telephone the top has one row: the language and the help are in the menu instead.
  for (const [say, button] of /** @type {const} */ ([['other_name', 'other'], ['controls', 'help-button']])) {
    const row = Object.assign(document.createElement('button'), { type: 'button', className: 'row-action out-row narrow-row', textContent: SAYS[language][say] })
    row.dataset.say = say
    if (say === 'other_name') row.lang = language === 'en' ? 'es' : 'en'
    row.addEventListener('click', () => $(button).click())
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
  // The comics and the books are on the shelf before anybody sees it: the three land together. Neither their list
  // nor their code holds the shelf back if it is slow: they join it later.
  const within = (/** @type {Promise<any>} */ what, /** @type {number} */ ms) => Promise.race([what, new Promise((resolve) => setTimeout(resolve, ms, null))])
  const volumes = await within(volumesAsked, 1500)
  let late = false
  const together = Boolean(volumes) && Boolean(await within(cds.joinComics(volumes, () => !late).catch(() => false), 2500)) && Boolean(cds.comics)
  late = !together
  if (together) comicsJoined = Promise.resolve()
  const row = cds.rows.row().map((/** @type {{ volume?: { kind: string } }} */ thing) => thing.volume?.kind)
  const at = pilePlace(row, Math.max(0, cds.rows.placeOf('take-one-out')))
  // The clock is stopped, and a volume's cover is put on it as the shelf is laid out: with volumes, the wait lays it out.
  const until = async (/** @type {() => boolean} */ done, /** @type {number} */ ms) => {
    for (const from = performance.now(); !done() && performance.now() - from < ms;) {
      await new Promise((resolve) => setTimeout(resolve, together ? 30 : 60))
      if (together) cds.arrange()
    }
  }
  if (together) {
    // In the pile the volumes wait out of the picture: their covers are asked for where they will be seen, and first,
    // while those of the discs are made.
    cds.still({ view: FIRST, since: 60, goal: at, scroll: at })
    await until(() => cds.comics.state().ready, 4000)
  }
  cds.still({ view: 'pile', since: 60, goal: at, scroll: at })
  await until(() => cds.shown(), 20000)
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
  () => (entered || still.matches || !SIGNATURE ? undefined : rehearse($('signature'), createIntro)),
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
      lost = true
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
/** The sample volumes are on the shelf from the start; if their list was slow, they come once the shelf is idle. @param {any} cds */
function joinComicsLater(cds) {
  if (comicsJoined) return
  comicsJoined = (async () => {
    const shelf = await sampleVolumes()
    if (!shelf) return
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

/** Enters the collection with or without sound according to the speaker toggle; the signature plays while the shelf is read behind it. */
async function enterDoor() {
  if (entered || appFailed || flatShown) return
  if (keptFolder && !straight) return void location.assign(/** @type {HTMLAnchorElement} */ ($('own')).href)
  entered = true
  const silent = silentDoor || straight
  const pressed = performance.now()
  if (!straight) tell('door_press')
  removeEventListener('keydown', onDoorKey)
  const context = new AudioContext({ sampleRate: RATE })
  if (!silent) void context.resume() // the tap is what lets it
  $('door').classList.add('gone')
  $('enter').setAttribute('tabindex', '-1')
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
    const plain = still.matches || straight || !SIGNATURE
    const ready = Promise.race([app, cancelled])
    ready.catch(() => {})
    if (!plain) {
      // The pink piece fades out right where it is, losing its word on the way, and the signature starts from there.
      const files = /** @type {Record<string, { data: Float32Array<ArrayBuffer>, start: number, gain: number }>} */ (await Promise.race([decodedSounds, cancelled]))
      if (aborted || appFailed) return
      await Promise.race([Promise.allSettled([...document.querySelectorAll('#enter .box')].flatMap((box) => box.getAnimations()).filter((a) => a instanceof CSSTransition).map((a) => a.finished)), cancelled])
      if (aborted || appFailed) return
      host = document.createElement('div')
      $('signature')?.append(host)
      intro = createIntro(host, {
        version: 'short',
        theme: isLight() ? 'light' : 'dark',
        sound: !silent,
        audioContext: context,
        sounds: Object.fromEntries(Object.entries(files).map(([name, { data, start, gain }]) => [name, { src: data, start, gain }]))
      })
      const play = intro.play.bind(intro)
      intro.play = async (from = 0) => { await Promise.race([play(from), cancelled]) }
    }
    const inside = ready.then((the) => {
      if (plain ? silentDoor : silent) {
        the.cds.sound.muted = true
        the.cds.player.volume(0)
        the.cds.menu.draw()
      }
      return the.cds
    })
    inside.catch(() => {})
    await enterBy({ intro, host, ready: inside, pieces: /** @type {any} */ ($('pieces')), first: firstView() })
    const { cds, pages, sounds } = await ready
    if (aborted) return
    if (!straight) tell('shelf_ready', { seconds: seconds((performance.now() - pressed) / 1000) })
    watch(cds, () => fetch('/api/comics').then((r) => r.json()))
    abortDoor = null
    for (const id of ['door', 'signature', 'pieces']) document.getElementById(id)?.remove()
    $('stage').focus({ preventScroll: true })
    await handTouches({ context, files: sounds })
    if (plain && !silent) didTouch('take')
    const rememberMute = () => setTimeout(() => kept('silent', cds.sound.muted ? '1' : ''), 0)
    addEventListener('keydown', (e) => { if (e.key === 'm' || e.key === 'M') rememberMute() })
    $('menu').addEventListener('click', rememberMute)
    $('menu').addEventListener('input', rememberMute)
    cds.hud.come(NEW)
    const asked = location.hash.slice(1)
    history.replaceState(null, '', location.pathname + location.search)
    if (isPage(asked)) setTimeout(() => pages.go(asked), straight ? 200 : 1300)
    // The sample volumes come once the entrance has settled, so the first view stays light and crisp.
    setTimeout(() => joinComicsLater(cds), isPage(asked) ? 2600 : plain ? 250 : 1050)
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
  $('enter').classList.add('pressing')
  setTimeout(() => void enterDoor(), 80)
}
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
