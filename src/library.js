// Where the collection is: the first time, and whenever it changes. A panel with the folders there are, how much each has
// of music, comics and books, how the reading goes, and what is wrong with any of them.

import { createDirectionRepeater, isShown, watchControllers } from './controller-input.js'
import { comicsNow, placeSays } from './comics-folders.js'
import { PRIVACY } from './links.js'
import { firstWall, hangVolume } from './meanwhile.js'
import { controllerLabels, sayButtons } from './parts.js'
import { changesOf, placesOf, withPlace } from './places.js'
import { askUntil, stuckPanel } from './start.js'
import { setTheme, themeChosen, themeFrom, THEMES } from './theme.js'
import { leftAsItIs, usage, usageKnown } from './usage-here.js'
import { saysWhile } from './waits.js'
import { LANGUAGES, WORDS } from './words.js'

/** @typedef {import('../server/library/library.mjs').Status} Status */
/** @typedef {typeof import('./words.js').WORDS.en} Words */

const $ = (/** @type {string} */ id) => /** @type {HTMLElement} */ (document.getElementById(id))
const dialog = /** @type {HTMLDialogElement} */ ($('music'))
const consent = /** @type {HTMLDialogElement} */ ($('lookup-consent'))
const path = /** @type {HTMLInputElement} */ ($('path'))
const online = /** @type {HTMLInputElement} */ ($('online'))
const count = /** @type {HTMLInputElement} */ ($('count'))
const wait = (/** @type {number} */ ms) => new Promise((resolve) => setTimeout(resolve, ms))
/** @param {string} what @param {object} [body] @param {AbortSignal} [signal] @param {string} [of] */
async function ask(what, body = {}, signal, of = 'library') {
  const res = await fetch(`/api/${of}${what}`, { method: 'POST', body: JSON.stringify(body), signal })
  if (!res.ok) throw new Error(`${what}: ${res.status}`)
  return res.json()
}
const askComics = (/** @type {string} */ what, /** @type {object} */ body = {}) => ask(what, body, undefined, 'comics')
/** @param {AbortSignal} [signal] @param {string[]} [first] the discs on screen or playing: they are looked up before the others */
export const libraryNow = (signal, first) => /** @type {Promise<Status>} */ (ask('', { first }, signal))
/** There is a connection again: the lookups go on at once. */
export const connected = () => void ask('/connected').catch(() => {})

/** Ask once after a 0.1.0 upgrade. Closing leaves lookups off and asks again next time.
 * @param {Words} text @param {Status | null} status */
export async function askOnlineConsent(text, status) {
  if (!status?.needsOnlineConsent) return
  $('lookup-consent-title').textContent = text.consent_title
  $('lookup-consent-detail').textContent = text.consent_detail
  $('lookup-yes').textContent = text.consent_yes
  $('lookup-no').textContent = text.consent_no
  $('lookup-failed').hidden = true
  await new Promise((resolve) => {
    const close = () => resolve(undefined)
    consent.addEventListener('close', close, { once: true })
    for (const [id, on] of /** @type {const} */ ([['lookup-yes', true], ['lookup-no', false]])) {
      $(id).onclick = async () => {
        $('lookup-failed').hidden = true
        try {
          await ask('/online', { on })
          consent.close()
        } catch {
          // It stays open, so the choice can be made again.
          $('lookup-failed').textContent = text.consent_failed
          $('lookup-failed').hidden = false
        }
      }
    }
    consent.showModal()
    $('lookup-no').focus()
  })
}


/** Puts numbers in a text. @param {string} text @param {Record<string, string | number>} what */
export const fill = (text, what) => text.replace(/\{(\w+)\}/g, (_, key) => (typeof what[key] === 'number' ? what[key].toLocaleString(document.documentElement.lang) : what[key] ?? ''))
/** @param {Words} words @param {number} n */
export const discs = (words, n) => fill(n === 1 ? words.one_disc : words.discs, { n })

/** How the lookups go: what is left, and what it waits for. @param {Words} words @param {Status} status */
export function lookupsSay(words, { online, phase, discs: all, asking, left, lookups }) {
  if (!online || phase !== 'ready' || !all) return ''
  if (!asking) return words.asked_all
  const what = /** @type {const} */ (['names', 'art', 'lyrics']).flatMap((kind) => (left[kind] ? [fill(words[`asking_${kind}`], { discs: discs(words, left[kind]) })] : [])).join(words.comma)
  return fill({ going: words.asking, waiting: words.asking_waiting, busy: words.asking_busy, later: words.asking_later }[lookups], { what })
}

/** @typedef {import('./places.js').Place} Place */
/** @typedef {import('./places.js').What} What */
/** @typedef {{ music: Status, comics: import('./comics-folders.js').Told | null }} Told what the server says of the folders; `comics`: null where there are none of those */
/** @type {Words} */
let words
/** @type {Told} */
let told
/** Unticked here, and still in the collection: they are taken away on the way to it. By their key. @type {Set<string>} */
const off = new Set()
/** Folders that are not saved yet, because the list that was kept is damaged: they are saved together, once the person goes on. @type {Map<string, Place>} */
const loose = new Map()
/** Each opening, and each thing asked of the server, leaves the one before behind. */
let turn = 0
/** The turn of an opening that waits for the server with the panel still closed. */
let coming = 0
/** Something is being saved, or a window to choose a folder is open. */
let busy = false
/** The discs on screen when the panel was opened; null the first time, when there is nothing behind it. @type {number | null} */
let onScreen = null
export const forVersion = (/** @type {number | null} */ version) => (onScreen = version)
/** The shelf is what is wanted, and it is the one behind the panel. */
let shown = () => {}

const ALL = { music: true, comics: true, books: true }
const key = (/** @type {string} */ path) => path.toLowerCase()
const both = async (/** @type {AbortSignal} */ signal = AbortSignal.timeout(60000)) => {
  const [music, comics] = await Promise.all([libraryNow(signal), comicsNow(undefined, signal).catch(() => told?.comics ?? null)])
  return { music, comics }
}
const kept = () => ({ music: told.music.folders.map((f) => f.path), comics: told.comics?.folders.map((f) => f.path) ?? [], only: told.comics?.only })
const recovering = () => Boolean(told.music.recovering || told.comics?.recovering)
const reading = () => [told.music, told.comics].some((s) => s?.phase === 'looking' || s?.phase === 'reading')
/** The library is in the page, on a telephone and in the browser: it would begin again with it. What it reads now ends first. */
const mustEnd = () => Boolean(/** @type {{ shelfworn?: { inPage?: boolean } }} */ (window).shelfworn?.inPage) && reading()
const something = () => Boolean(told.music.discs || told.comics?.volumes)
/** @returns {Place[]} */
function placesNow() {
  const saved = placesOf(kept())
  // Which ones were for comics was lost: those of the music may have them, as when they were chosen.
  if (told.comics?.recovering && !told.comics.folders.length) for (const place of saved) Object.assign(place, ALL)
  return [...saved, ...[...loose.values()].filter((p) => !saved.some((s) => key(s.path) === key(p.path)))]
}
const ticked = () => placesNow().filter((p) => !off.has(key(p.path)))

const firstLanguages = $('first-languages')
firstLanguages.append(...Object.entries(LANGUAGES).map(([lang, name]) => Object.assign(document.createElement('button'), { type: 'button', lang, textContent: name })))
firstLanguages.addEventListener('click', (event) => {
  const lang = event.target instanceof HTMLButtonElement ? event.target.lang : ''
  if (!(lang in WORDS)) return
  const before = words
  const again = redo
  words = WORDS[/** @type {keyof typeof WORDS} */ (lang)]
  document.documentElement.lang = lang
  try { localStorage.setItem('language', lang) } catch { /* the choice works for this visit */ }
  const current = $('music-says').textContent
  const said = Object.keys(before).find((k) => before[/** @type {keyof Words} */ (k)] === current)
  if (said) say(words[/** @type {keyof Words} */ (said)], again)
  translate()
  draw()
})

const firstThemes = $('first-themes')
firstThemes.append(...THEMES.map((theme) => Object.assign(document.createElement('button'), { type: 'button', value: theme })))
firstThemes.addEventListener('click', (event) => {
  const theme = event.target instanceof HTMLButtonElement ? event.target.value : ''
  if (!theme) return
  setTheme(themeFrom(theme))
  try { localStorage.setItem('theme', theme) } catch { /* as with the language */ }
  ;/** @type {{ shelfworn?: { ground?: (theme: string) => void } }} */ (window).shelfworn?.ground?.(theme)
  translate()
})

function translate() {
  for (const e of dialog.querySelectorAll('[data-word]')) e.textContent = words[/** @type {keyof Words} */ (/** @type {HTMLElement} */ (e).dataset.word)]
  path.placeholder = words.or_write
  path.setAttribute('aria-label', words.or_write)
  $('again').setAttribute('aria-label', words.refresh_collection)
  for (const [what, { button }] of kinds) button.setAttribute('aria-label', fill(words.pick_for, { what: words[NAMES[what]] }))
  firstLanguages.setAttribute('aria-label', words.language)
  for (const b of firstLanguages.children) b.setAttribute('aria-pressed', String(/** @type {HTMLElement} */ (b).lang === document.documentElement.lang))
  firstThemes.setAttribute('aria-label', words.look_theme)
  for (const b of /** @type {HTMLCollectionOf<HTMLButtonElement>} */ (firstThemes.children)) {
    b.textContent = words[`look_theme_${/** @type {import('./theme.js').Theme} */ (b.value)}`]
    b.setAttribute('aria-pressed', String(b.value === themeChosen()))
  }
}

// On a first run the menu is not built until a collection exists. Give the folder dialog its own
// controller input until the main menu takes over; the native Windows folder picker is outside this page.
const firstDirections = createDirectionRepeater()
const firstHint = document.createElement('p')
firstHint.className = 'small'
firstHint.hidden = true
dialog.append(firstHint)
let firstHeld = /** @type {boolean[]} */ ([])
let firstPad = ''
/** @param {number} time */
function firstController(time) {
  if (document.querySelector('#menu .menu-pages')) return false
  const pad = navigator.getGamepads?.().find((p) => p?.connected)
  const identity = pad ? `${pad.index}:${pad.id}` : ''
  if (identity !== firstPad) { firstPad = identity; firstHeld = []; firstDirections.reset() }
  document.body.classList.toggle('controller-connected', Boolean(pad))
  if (pad && document.activeElement === $('choose') && walks()) $('browse').focus()
  firstHint.hidden = !pad || !words
  if (pad && words) {
    const { accept, back } = controllerLabels(pad.id)
    sayButtons(firstHint, words.menu_pad_hint, { accept, back })
  }
  const pressed = pad ? pad.buttons.map((b) => b.pressed) : []
  const directions = firstDirections.read(pressed, pad?.axes ?? [], time)
  const hit = (/** @type {number} */ i) => pressed[i] && !firstHeld[i]
  const stuck = /** @type {HTMLDialogElement | null} */ (document.getElementById('stuck'))
  const activeDialog = stuck?.open ? stuck : consent.open ? consent : dialog
  if (activeDialog.open) {
    if (hit(1)) {
      if (activeDialog.dispatchEvent(new Event('cancel', { cancelable: true }))) activeDialog.close()
    } else if (directions.length) {
      const items = [...activeDialog.querySelectorAll('button:not([disabled]), input:not([disabled]), summary')].filter((e) => e instanceof HTMLElement && isShown(e))
      const index = items.indexOf(/** @type {Element} */ (document.activeElement))
      const step = directions.some((i) => i === 12 || i === 14) ? -1 : 1
      const next = items[(index < 0 ? 0 : index + step + items.length) % items.length]
      if (next instanceof HTMLElement) next.focus()
    } else if (hit(0) && document.activeElement instanceof HTMLElement) document.activeElement.click()
  }
  firstHeld = pressed
}
watchControllers(firstController)

/** A controller cannot drive the system's window, and there is a list of the folders in the page: the styles say where. */
const walks = () => $('browse').getClientRects().length > 0

/** One by one: where each kind comes from, and a folder for it alone. */
const NAMES = /** @type {const} */ ({ music: 'show_music', comics: 'one_comics', books: 'show_books' })
const kinds = /** @type {What[]} */ (Object.keys(NAMES)).map((what) => /** @type {const} */ ([what, { from: $(`from-${what}`), button: /** @type {HTMLButtonElement} */ ($(`pick-${what}`)) }]))
const oneByOne = /** @type {HTMLDetailsElement} */ ($('one-by-one'))

/** The lines on the screen, by the key of their folder. They stay while it reads: the keys may be on one of them. @type {Map<string, { item: HTMLElement, box: HTMLInputElement, says: HTMLElement, again: HTMLButtonElement }>} */
const rows = new Map()
/** @param {Place} place */
function rowOf(place) {
  const [item, label, box, name, says, again] = /** @type {[HTMLElement, HTMLElement, HTMLInputElement, HTMLElement, HTMLElement, HTMLButtonElement]} */ (['li', 'label', 'input', 'span', 'small', 'button'].map((tag) => document.createElement(tag)))
  box.type = 'checkbox'
  box.addEventListener('change', () => {
    if (box.checked) off.delete(key(place.path))
    else off.add(key(place.path))
    draw()
  })
  name.append(...place.path.split(/(?<=[\\/])/).map((part) => Object.assign(document.createElement('span'), { textContent: part })))
  label.append(box, name, says)
  Object.assign(again, { type: 'button', className: 'solid', hidden: true })
  again.addEventListener('click', () => void chooseAgain(place.path))
  item.append(label, again)
  return { item, box, says, again }
}
const put = (/** @type {HTMLElement} */ e, /** @type {string} */ text) => { if (e.textContent !== text) e.textContent = text }
/** One line for each. The start and the end are apart, so that one with no room for it is cut in the middle: its last folder says which it is. @param {HTMLElement} e @param {string[]} paths */
function putPaths(e, paths) {
  if (e.title === paths.join('\n')) return
  e.title = paths.join('\n')
  e.replaceChildren(...paths.map((path) => {
    const [line, start, end] = ['span', 'span', 'span'].map((tag) => document.createElement(tag))
    const letters = [...path]
    const last = letters.length - Math.max(letters.lastIndexOf('\\'), letters.lastIndexOf('/'))
    const cut = letters.length - (last <= ENDS ? last : Math.min(ENDS, Math.floor(letters.length / 2)))
    line.className = 'path'
    start.textContent = letters.slice(0, cut).join('')
    end.textContent = letters.slice(cut).join('')
    line.append(start, end)
    return line
  }))
}
const ENDS = 18 // letters of the end that are always seen, at the most

function draw() {
  const places = placesNow(), first = onScreen === null
  const wanted = new Set(places.map((p) => key(p.path)))
  for (const [at, { item }] of rows) if (!wanted.has(at)) { item.remove(); rows.delete(at) }
  for (const place of places) {
    let row = rows.get(key(place.path))
    if (!row) {
      rows.set(key(place.path), row = rowOf(place))
      $('folders').append(row.item)
    }
    const { says, wrong, lost } = placeSays(words, place, told)
    row.box.checked = !off.has(key(place.path))
    put(row.says, loose.has(key(place.path)) ? '' : says)
    row.says.classList.toggle('wrong', wrong)
    put(row.again, words.choose_again)
    row.again.hidden = !lost
    row.again.toggleAttribute('disabled', busy)
  }
  for (const [what, { from, button }] of kinds) {
    putPaths(from, places.filter((p) => p[what] && !off.has(key(p.path))).map((p) => p.path))
    button.toggleAttribute('disabled', busy)
  }
  // The first time what is wanted is a folder, until there is something to see.
  const seen = (something() && !(first && mustEnd())) || recovering()
  dialog.classList.toggle('new', first && !places.length)
  $('music-begin').hidden = !first || Boolean(places.length)
  for (const id of ['choose', 'browse']) {
    put($(id), places.length ? words.add_folder : words.choose_folder)
    $(id).classList.toggle('main', first && !seen)
  }
  for (const id of ['choose', 'browse', 'path']) $(id).toggleAttribute('disabled', busy)
  $('done').hidden = first && !seen
  $('done').toggleAttribute('disabled', busy || !seen || !ticked().length)
  $('again').hidden = !places.length
  $('again').setAttribute('aria-disabled', String(busy || reading()))
  $('lookups').hidden = first && !places.length
  $('quit').hidden = !leave || !first
  const bar = /** @type {HTMLProgressElement} */ ($('reading'))
  bar.hidden = !reading()
  const [read, total] = [told.music.read + (told.comics?.read ?? 0), told.music.total + (told.comics?.total ?? 0)]
  if (total) Object.assign(bar, { max: total, value: read })
  else bar.removeAttribute('value')
}

/** What `#music-retry` does, while what is said is that something failed. @type {(() => void) | null} */
let redo = null
/** @param {string} text @param {(() => void) | null} [again] */
function say(text, again = null) {
  put($('music-says'), text)
  redo = again
  $('music-retry').hidden = !again
}
/** Says what failed where it is seen, with the keys on what asks again. @param {string} text @param {() => void} again */
function failed(text, again) {
  busy = false
  draw()
  say(text, again)
  $('music-retry').focus()
}
/** What failed before is not said while it is tried again. */
const retrying = () => void (redo && say(''))
$('music-retry').addEventListener('click', () => {
  const again = redo
  say('')
  again?.()
})

/**
 * What is wanted of each folder goes to the library and to the comics; nothing is asked of the one that stays as it was.
 * @param {Place[]} places @param {boolean} [recovered] the person saw the whole list, after the one that was kept was damaged
 */
async function save(places, recovered = false) {
  const was = kept(), { music, comics } = changesOf(was, places)
  if (music || (recovered && told.music.recovering)) await ask('/folders', { folders: music ?? was.music, recovered })
  if (told.comics && (comics || (recovered && told.comics.recovering))) await askComics('/folders', { ...(comics ?? { folders: was.comics, only: was.only ?? {} }), recovered })
}

/** The discs whose covers were asked for, by their version. */
let hung = -1
/** The first time there is nothing behind the panel: the covers are hung there as they are read. */
async function hangCovers() {
  const { music, comics } = told
  for (const v of comics?.shelf ?? []) hangVolume(v)
  if (!music.discs || music.version === hung) return
  hung = music.version
  for (const a of await fetch('/api/albums?n=all').then((r) => r.json())) if (a.hasCover) firstWall().cover(a.was ?? a.id, `/api/cover/${a.id}`) // once, though its name changes as its songs are read
}

/** Follows the reading until it ends. @param {number} mine @returns {Promise<boolean>} whether it did, and nothing else was asked meanwhile */
async function follow(mine) {
  for (;;) {
    try {
      const now = await both()
      if (mine !== turn) return false
      told = now
    } catch {
      if (mine === turn) failed(words.failed_reading, () => void follow(mine))
      return false
    }
    draw()
    if (onScreen === null) void hangCovers().catch(() => {})
    if (!reading()) {
      say(told.comics?.settingsUnavailable ? words.comics_unavailable : something() || !placesNow().length ? '' : words.no_music)
      return true
    }
    say(words.reading_folders)
    await wait(300)
  }
}

/** Asks something of the server, and follows what comes of it. @param {string} wrong what is said if it fails @param {() => Promise<void>} what @param {() => void} again @returns {Promise<boolean>} */
async function order(wrong, what, again) {
  const mine = ++turn
  retrying()
  busy = true
  draw()
  try {
    told = await both()
    await what()
  } catch {
    if (mine === turn) failed(wrong, again)
    return false
  }
  busy = false
  return mine === turn && follow(mine)
}

const bare = (/** @type {string} */ path) => key(path).replace(/[\\/]+$/, '')
/** One more folder: it is saved, and read at once. @param {string} path @param {Partial<Record<What, boolean>>} what what is looked for in it */
async function add(path, what) {
  if (recovering()) {
    loose.set(key(path), withPlace([], path, what)[0])
    off.delete(key(path))
    return draw()
  }
  const read = await order(words.failed_saving, async () => {
    // One that was unticked begins anew, for what it is wanted now.
    const there = placesOf(kept()).some((p) => key(p.path) === key(path))
    await save(withPlace(placesOf(kept()).filter((p) => key(p.path) !== key(path) || !off.has(key(path))), path, what))
    off.delete(key(path))
    // It may be one that was lost, and is there again.
    if (there) await refreshBoth()
  }, () => void add(path, what))
  // The first time the keys go on to what is wanted next, if they are still where the folder was asked for.
  if (read && onScreen === null && something() && [$('choose'), $('browse'), document.body].includes(/** @type {HTMLElement} */ (document.activeElement))) $('done').focus()
  if (!read || placesNow().some((p) => bare(p.path) === bare(path))) return
  const other = placesNow().find((p) => /^[\\/]/.test(bare(path).slice(bare(p.path).length)) && bare(path).startsWith(bare(p.path)))
  if (other) say(fill(words.folder_inside, { path, other: other.path }))
}

/** The system's window to choose a folder. @param {string} title @param {() => void} again @param {string} [at] a folder that is lost, to find it again @returns {Promise<string | null>} */
async function choose(title, again, at) {
  if (busy) return null
  retrying()
  busy = true
  draw()
  const got = await ask('/choose', { title, at }).catch(() => null)
  busy = false
  draw()
  if (got?.picker === false && 'no_picker' in words) say(String(words.no_picker))
  else if (!got) {
    failed(words.failed_picker, again)
    oneByOne.open = true // where it can be written
  } else if (got.refuses && !got.path && !at && onScreen === null && !something() && 'download_refused' in words) say(String(words.download_refused))
  return got?.path ?? null
}
/** @param {Partial<Record<What, boolean>>} what @param {HTMLElement} from the button that was pressed @param {string} title */
async function pick(what, from, title) {
  if (walks()) return browse('', what, from)
  const path = await choose(title, () => void pick(what, from, title))
  // The button lost the focus while it was off, and a remote would be left with none.
  if (!redo) from.focus()
  if (path) await add(path, what)
}
$('choose').addEventListener('click', () => void pick(ALL, $('choose'), words.where_collection))
for (const [what, { button }] of kinds) button.addEventListener('click', () => void pick({ [what]: true }, button, String(button.getAttribute('aria-label'))))

/** A folder that nobody can go into is chosen again: the same one, or where it is now. It is used for the same as before. @param {string} path */
async function chooseAgain(path) {
  const got = await choose(words.where_collection, () => void chooseAgain(path), path)
  if (!got) return
  await order(words.failed_saving, () => takesPlace(path, got), () => void chooseAgain(path))
  $('choose').focus()
}
/** The same folder is read again, with all that is known of it; another one is used for what the first was. @param {string} path @param {string} got */
async function takesPlace(path, got) {
  if (key(got) === key(path)) return refreshBoth()
  const was = placesOf(kept()).find((p) => key(p.path) === key(path))
  await save(withPlace(placesOf(kept()).filter((p) => p !== was && key(p.path) !== key(path)), got, was))
}
/** The same, asked from the shelf, with the screen closed. @param {string} title @param {string} path @returns {Promise<{ path?: string | null, picker?: false }>} */
export async function findAgain(title, path) {
  const got = await ask('/choose', { title, at: path })
  if (!got.path) return got
  told = await both()
  await takesPlace(path, got.path)
  return got
}
const refreshBoth = async () => void await Promise.all([ask('/refresh'), told.comics && askComics('/refresh')])

let following = false
/** Says how the lookups go for as long as the panel is open and they are on. */
async function followLookups() {
  if (following) return
  following = true
  while (dialog.open && online.checked) {
    await wait(2000)
    if (document.hidden || !dialog.open || !online.checked) continue
    const status = await libraryNow().catch(() => null)
    const text = status && online.checked ? lookupsSay(words, status) : null
    if (text !== null && $('asking').textContent !== text) $('asking').textContent = text
  }
  following = false
}

/** Whether the box of the telemetry was before the eyes: on a small screen the list of folders may have it further down, and then the menu asks. */
let countSeen = false
if (usage.there) {
  new IntersectionObserver((all) => { countSeen ||= all.some((e) => e.isIntersecting) }, { threshold: 0.9 }).observe(count)
  count.addEventListener('change', () => void usage.turn(count.checked))
  $('count-privacy').setAttribute('href', PRIVACY)
}

/** To the shelf. What is new on it is there once the page starts again. */
function goOn() {
  if (onScreen === null) {
    // The first time everything that was found is on it.
    try {
      if (told.comics?.volumes && (!told.music.discs || !localStorage.getItem('collection'))) localStorage.setItem('collection', told.music.discs ? 'all' : 'comics')
    } catch { /* then it starts with the music */ }
    // Left as it is, the box is a no.
    if (countSeen && dialog.open && usage.asks()) leftAsItIs()
    return location.reload()
  }
  // Read while the shelf is seen, it says by itself when there are new ones.
  if (told.music.version !== onScreen && !mustEnd()) return location.reload()
  dialog.close()
  shown()
}
$('done').addEventListener('click', async () => {
  if (busy) return
  const again = () => $('done').click()
  if (off.size || recovering()) {
    const places = ticked()
    let gone = false
    const read = await order(words.failed_saving, async () => {
      await save(places, true)
      off.clear()
      loose.clear()
      told = await both()
      gone = something() && !(onScreen === null && mustEnd())
      if (gone) goOn()
    }, again)
    // With nothing known of them yet, once they were read.
    if (read && !gone && something()) goOn()
    return
  }
  try { told = await saysWhile(words.comics_opening, both()) } catch { return failed(words.failed_reading, again) }
  // The question itself can begin another look at the comics, and Done is not there while it lasts: nobody could go on.
  if (onScreen === null && mustEnd() && !(await follow(++turn))) return
  if (something()) goOn()
  else draw()
})

/**
 * @param {Words} to @param {number | null} version the discs on screen, or null when there are none yet
 * @param {{ put: (dialog: HTMLDialogElement) => void, shown: () => void }} [inside] `put`: opens it as a page of Settings; `shown`: the shelf is what is wanted
 */
export async function openCollection(to, version, inside) {
  words = to
  shown = inside?.shown ?? shown
  onScreen = version
  const mine = ++turn
  if (!dialog.open) coming = mine
  const now = await saysWhile(words.comics_opening, askUntil(both, stuckPanel({
    says: { slow: words.folders_slow, failed: words.failed_reading, again: words.start_again }, again: words.retry,
    leave: version === null ? undefined : words.back // with no collection behind it there is nothing to go back to
  })))
  if (!now || mine !== turn) return
  told = now
  // They were read while the signature played.
  if (version === null && something() && !reading() && !recovering()) return goOn()
  off.clear()
  loose.clear()
  busy = false
  browser.hidden = true
  oneByOne.open = false
  firstLanguages.hidden = firstThemes.hidden = version !== null
  translate()
  online.checked = told.music.online
  if (version === null && !placesNow().length) usage.fresh()
  // It stays once it is ticked, for whoever thinks again.
  if (version === null) void usageKnown.then(() => { if (usage.asks()) $('counting').hidden = false })
  $('asking').textContent = lookupsSay(words, told.music)
  say(told.comics?.settingsUnavailable ? words.comics_unavailable : recovering() ? words.comics_recovered : version === null && placesNow().length ? words.no_music : '')
  draw()
  if (!dialog.open) {
    if (inside) inside.put(dialog)
    else dialog.showModal()
    coming = 0
    // Begin at the labelled heading: Enter must not change language or open a picker.
    if (version === null) $('music-title').focus()
  }
  void followLookups()
  if (recovering()) {
    // Those that are still known are there to be ticked.
    const known = await ask('/known').catch(() => null)
    if (mine !== turn) return
    for (const path of known?.paths ?? []) {
      if (placesNow().some((p) => key(p.path) === key(path))) continue
      loose.set(key(path), withPlace([], path)[0])
      off.add(key(path))
    }
    return draw()
  }
  if (reading()) await follow(mine)
}

/** The folders of this PC, in the page: a controller cannot drive the window Windows opens. */
const browser = $('browser')
/** For what the folder is wanted, and the button that asked. @type {[Partial<Record<What, boolean>>, HTMLElement]} */
let browsing = [ALL, $('browse')]
/** @param {string} where @param {Partial<Record<What, boolean>>} [what] @param {HTMLElement} [from] */
async function browse(where, what = browsing[0], from = browsing[1]) {
  browsing = [what, from]
  const got = /** @type {{ path: string, parent: string | null, folders: { name: string, path: string }[], error?: string }} */ (await ask('/browse', { path: where, selected: ticked().map((p) => p.path) }).catch(() => ({ error: 'x' })))
  if (got.error) return failed(words.browse_wrong, () => void browse(where))
  retrying()
  browser.hidden = false
  browser.dataset.path = got.path
  $('browse-path').textContent = got.path || words.browse_drives
  $('browse-add').toggleAttribute('disabled', !got.path)
  const entry = (/** @type {string} */ label, /** @type {string} */ to) => {
    const item = document.createElement('li')
    const button = Object.assign(document.createElement('button'), { type: 'button', textContent: label })
    button.addEventListener('click', () => void browse(to))
    item.append(button)
    return item
  }
  $('browse-list').replaceChildren(...(got.parent === null ? [] : [entry('← ' + words.browse_up, got.parent)]), ...got.folders.map((f) => entry(f.name, f.path)))
  ;($('browse-list').querySelector('button') ?? $('browse-close')).focus()
}
$('browse').addEventListener('click', () => void browse('', ALL, $('browse')))
$('browse-add').addEventListener('click', () => {
  browser.hidden = true
  browsing[1].focus()
  if (browser.dataset.path) void add(browser.dataset.path, browsing[0])
})
$('browse-close').addEventListener('click', () => {
  browser.hidden = true
  browsing[1].focus()
})
// A program that is a window of its own can be left from here, also with no keyboard.
const leave = /** @type {{ shelfworn?: { quit?: () => void } }} */ (window).shelfworn?.quit
if (leave) $('quit').addEventListener('click', () => leave())
$('look-up-privacy').setAttribute('href', PRIVACY)
/** What was written there joins the others. */
function written() {
  const folder = path.value.trim().replace(/^"(.*)"$/, '$1')
  path.value = ''
  if (/^([a-z]:|\\\\[^\\/]+[\\/][^\\/]+)/i.test(folder)) void add(/^[a-z]:$/i.test(folder) ? `${folder}\\` : folder, ALL)
  else if (folder) say(words.whole_path)
}
path.addEventListener('change', written)
$('write').addEventListener('submit', (e) => {
  e.preventDefault()
  written()
})
$('add').addEventListener('submit', (e) => e.preventDefault())
online.addEventListener('change', async () => {
  const next = online.checked
  $('asking').textContent = ''
  retrying()
  try {
    const status = await ask('/online', { on: next })
    usage.note('changed', 'lookups')
    if (online.checked === next) $('asking').textContent = lookupsSay(words, status)
    void followLookups()
  } catch {
    if (online.checked === next) online.checked = !next
    failed(words.failed_choice, () => {
      online.checked = next
      online.dispatchEvent(new Event('change'))
    })
  }
})
$('again').addEventListener('click', async () => {
  if (busy || reading()) return
  const was = `${told.music.version} ${told.comics?.version}`
  if (await order(words.failed_scanning, refreshBoth, () => $('again').click()) && something() && was === `${told.music.version} ${told.comics?.version}`) say(words.nothing_new)
})
// With no collection behind it there is nothing to go back to.
dialog.addEventListener('cancel', (e) => {
  if (onScreen === null) e.preventDefault()
})
dialog.addEventListener('click', (e) => {
  const box = dialog.getBoundingClientRect()
  const out = e.clientX < box.left || e.clientX > box.right || e.clientY < box.top || e.clientY > box.bottom
  if (e.target === dialog && e.detail && out && onScreen !== null) dialog.close()
})
// The browser says it closed a moment after it did: by then the panel may have been asked for again, and that opening goes on.
dialog.addEventListener('close', () => {
  if (!dialog.open && coming !== turn) turn++
})
