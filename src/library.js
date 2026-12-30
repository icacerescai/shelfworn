// Where the music is: the first time, and whenever it changes. A panel with the folders there are,
// how the reading goes, and what is wrong with any of them.

import { createDirectionRepeater, watchControllers } from './controller-input.js'
import { comicsNow, folderSays } from './comics-folders.js'
import { PRIVACY } from './links.js'
import { firstWall } from './meanwhile.js'
import { askUntil, stuckPanel } from './start.js'
import { saysWhile } from './waits.js'
import { LANGUAGES, WORDS } from './words.js'

/** @typedef {import('../server/library/library.mjs').Status} Status */
/** @typedef {typeof import('./words.js').WORDS.en} Words */
/** @typedef {{ path: string, on: boolean, says: string, wrong: boolean, lost?: boolean, empty?: boolean, found?: { discs: number, more: boolean } }} Line `lost`: nobody can go into it now; `empty`: it has no music */

const $ = (/** @type {string} */ id) => /** @type {HTMLElement} */ (document.getElementById(id))
const dialog = /** @type {HTMLDialogElement} */ ($('music'))
const consent = /** @type {HTMLDialogElement} */ ($('lookup-consent'))
const path = /** @type {HTMLInputElement} */ ($('path'))
const online = /** @type {HTMLInputElement} */ ($('online'))
const wait = (/** @type {number} */ ms) => new Promise((resolve) => setTimeout(resolve, ms))
/** @param {string} what @param {object} [body] @param {AbortSignal} [signal] */
async function ask(what, body = {}, signal) {
  const res = await fetch(`/api/library${what}`, { method: 'POST', body: JSON.stringify(body), signal })
  if (!res.ok) throw new Error(`${what}: ${res.status}`)
  return res.json()
}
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
  const what = /** @type {const} */ (['names', 'art', 'lyrics']).flatMap((kind) => (left[kind] ? [fill(words[`asking_${kind}`], { discs: discs(words, left[kind]) })] : [])).join(', ')
  return fill({ going: words.asking, waiting: words.asking_waiting, busy: words.asking_busy, later: words.asking_later }[lookups], { what })
}

/** @type {Words} */
let words
/** @type {Line[]} */
let lines = []
/** Folders currently saved on the server, in lowercase, to detect whether Show my collection changed anything. @type {string[]} */
let savedFolders = []
/** Each opening leaves the one before behind. */
let turn = 0
/** The turn of an opening that waits for the server with the panel still closed. */
let coming = 0
let busy = false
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
  const key = Object.keys(before).find((k) => before[/** @type {keyof Words} */ (k)] === current)
  if (key) say(words[/** @type {keyof Words} */ (key)], again)
  translateMusic()
  draw()
})

function translateMusic() {
  // The first time, with comics there too, the panel is for the whole collection: one part for each medium.
  const both = onScreen === null && !$('comics-part').hidden
  $('music-title').dataset.word = both ? 'where_collection' : 'where_music'
  for (const e of dialog.querySelectorAll('[data-word]')) e.textContent = words[/** @type {keyof Words} */ (/** @type {HTMLElement} */ (e).dataset.word)]
  path.placeholder = words.or_write
  path.setAttribute('aria-label', words.or_write)
  firstLanguages.setAttribute('aria-label', words.language)
  for (const b of firstLanguages.children) b.setAttribute('aria-pressed', String(/** @type {HTMLElement} */ (b).lang === document.documentElement.lang))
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
  if (pad && document.activeElement === $('choose')) $('browse').focus()
  firstHint.hidden = !pad || !words
  if (pad && words) {
    const sony = /054c/i.test(pad.id), xbox = /045e/i.test(pad.id)
    firstHint.textContent = words.menu_pad_hint.replace('{accept}', sony ? '✕' : xbox ? 'A' : '1').replace('{back}', sony ? '○' : xbox ? 'B' : '2')
  }
  const pressed = pad ? pad.buttons.map((b) => b.pressed) : []
  const directions = firstDirections.read(pressed, pad?.axes ?? [], time)
  const hit = (/** @type {number} */ i) => pressed[i] && !firstHeld[i]
  const stuck = /** @type {HTMLDialogElement | null} */ (document.getElementById('stuck'))
  const comics = /** @type {HTMLDialogElement | null} */ (document.getElementById('comics'))
  const activeDialog = stuck?.open ? stuck : consent.open ? consent : comics?.open ? comics : dialog
  if (activeDialog.open) {
    if (hit(1)) {
      if (activeDialog.dispatchEvent(new Event('cancel', { cancelable: true }))) activeDialog.close()
    } else if (directions.length) {
      const items = [...activeDialog.querySelectorAll('button:not([disabled]), input:not([disabled])')].filter((e) => e instanceof HTMLElement && e.getClientRects().length > 0)
      const index = items.indexOf(/** @type {Element} */ (document.activeElement))
      const step = directions.some((i) => i === 12 || i === 14) ? -1 : 1
      const next = items[(index < 0 ? 0 : index + step + items.length) % items.length]
      if (next instanceof HTMLElement) next.focus()
    } else if (hit(0) && document.activeElement instanceof HTMLElement) document.activeElement.click()
  }
  firstHeld = pressed
}
watchControllers(firstController)

/**
 * The button that chooses a lost folder again, where that is what gives the permission: on a telephone. Elsewhere, none.
 * @param {Words} words @param {string} path @param {boolean} busy @param {(path: string | null) => void} then with the folder chosen, or null when it could not be asked for
 */
export function againFor(words, path, busy, then) {
  if (!('choose_again' in words)) return []
  const button = Object.assign(document.createElement('button'), { type: 'button', className: 'solid', disabled: busy, textContent: String(words.choose_again) })
  button.addEventListener('click', async () => {
    const got = await ask('/again', { path }).catch(() => null)
    if (got?.path || !got) then(got?.path ?? null)
  })
  return [button]
}

function draw() {
  $('folders').replaceChildren(...lines.map((line) => {
    const [item, label, box, name, says] = ['li', 'label', 'input', 'span', 'small'].map((tag) => document.createElement(tag))
    Object.assign(box, { type: 'checkbox', checked: line.on, disabled: busy })
    box.addEventListener('change', () => {
      line.on = /** @type {HTMLInputElement} */ (box).checked
      draw()
    })
    name.textContent = line.path
    says.textContent = line.found ? line.found.discs ? `${line.found.more ? '+' : ''}${discs(words, line.found.discs)}` : words.folder_empty : line.says
    says.classList.toggle('wrong', line.wrong)
    label.append(box, name, says)
    item.append(label, ...(line.lost ? againFor(words, line.path, busy, (path) => {
      if (path) void follow(++turn, onScreen)
      else failed(words.failed_picker, () => {})
    }) : []))
    return item
  }))
  for (const id of ['choose', 'browse', 'path', 'again']) $(id).toggleAttribute('disabled', busy)
  if (busy) browser.hidden = true
  allowDone()
}
function allowDone() {
  $('done').toggleAttribute('disabled', busy || (!lines.some((l) => l.on) && !showComics))
}
/** What shows the comics that were read, the first time, when no folder of music is ticked. @type {(() => void) | null} */
let showComics = null
export function offerComics(/** @type {(() => void) | null} */ show) {
  showComics = show
  allowDone() // the list stays as it is: the keys may be on one of its boxes
}
/** The first time, by whichever button the person goes on: what is ticked is saved, and what no longer is, is not. */
export async function keepTicked() {
  const chosen = lines.filter((l) => l.on).map((l) => l.path)
  if (chosen.length === savedFolders.length && chosen.every((p, i) => p.toLowerCase() === savedFolders[i])) return
  await ask('/folders', { folders: chosen, recovered: true })
  savedFolders = chosen.map((p) => p.toLowerCase())
}
/** What `#music-retry` does, while what is said is that something failed. @type {(() => void) | null} */
let redo = null
/** @param {string} text @param {(() => void) | null} [again] */
function say(text, again = null) {
  $('music-says').textContent = text
  redo = again
  $('music-retry').hidden = !again
}
/** Says what failed where it is seen, with the keys on what asks again. @param {string} text @param {() => void} again */
function failed(text, again) {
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

/** @param {string} folder @param {boolean} [on] */
function add(folder, on = true) {
  const was = lines.find((l) => l.path.toLowerCase() === folder.toLowerCase())
  if (was) was.on = on
  else lines.push({ path: folder, on, says: '', wrong: false })
  draw()
}

/** @param {Status['folders'][number]} folder @returns {Line} */
function lineOf({ path, trouble, closed, skipped = [] }) {
  const problem = trouble ? words[/** @type {const} */ (`folder_${trouble}`)] : closed ? fill(words.folders_closed, { n: closed }) : ''
  const links = skipped.map((link) => fill(words.folder_link_skipped, { path: link }))
  return { path, on: true, says: [problem, ...links].filter(Boolean).join(' '), wrong: Boolean(trouble || links.length), lost: trouble === 'away' || trouble === 'closed', empty: trouble === 'empty' }
}

/** The comics and books as the server has them; null where there are none of those, or it does not say. @returns {Promise<import('../server/library/comics/shelf.mjs').Status | null>} */
const comicsTold = () => fetch('/api/comics', { method: 'POST', body: '{}' }).then((r) => (r.ok ? r.json() : null)).catch(() => null)
/**
 * What is added here is looked through for comics and books too, as the panel says, beside the folders they have. In the
 * first panel it is all that is ticked, also what was in the list already: it may have been saved on the way to the comics,
 * or be asked for again because their settings were damaged.
 * @param {string[]} added @param {string[]} ticked
 */
async function shareWithComics(added, ticked) {
  const told = added.length || onScreen === null ? await comicsTold() : null
  if (!told?.folders) return
  const recovered = onScreen === null && told.recovering === true
  const more = onScreen === null ? ticked : added
  if (more.length) await fetch('/api/comics/folders', { method: 'POST', body: JSON.stringify({ folders: [...told.folders.map((f) => f.path), ...more], recovered }) }).catch(() => null)
}
/** The first time, on the way to the comics that were read: those in what is ticked here are found too. */
export const shareTicked = () => shareWithComics([], lines.filter((l) => l.on).map((l) => l.path))
/** A folder with no music can have comics or books: then that is what it says, and nothing is wrong with it. @param {number} mine */
async function sayVolumes(mine) {
  if (!lines.some((l) => l.empty)) return
  const told = await comicsTold()
  if (mine !== turn) return
  for (const line of lines.filter((l) => l.empty)) {
    const folder = told?.folders?.find((f) => f.path === line.path)
    const n = folder?.volumes ?? 0
    // One with only a book that cannot be read would otherwise seem to have been looked at for nothing.
    const left = folder ? folderSays(words, { ...folder, trouble: null }) : ''
    if (!n && !left) continue
    const volumes = n === 1 ? words.comics_volume : fill(words.comics_volumes, { n })
    Object.assign(line, { says: n && left ? `${volumes}. ${left}` : left || volumes, wrong: false, empty: false })
  }
  draw()
}
/** Whether there are comics or books to show, waiting while they are read. @param {number} mine */
async function comicsFound(mine) {
  for (;;) {
    const told = await comicsTold()
    if (mine !== turn) return false
    if (told?.volumes) return true
    if (told?.phase !== 'looking' && told?.phase !== 'reading') return false
    say(words.comics_looking)
    await wait(300)
  }
}

/** The first time there is nothing behind the panel: the covers are hung there as they are read. @param {number} mine */
async function hangCovers(mine) {
  let [discs, volumes] = [-1, -1]
  while (mine === turn && dialog.open) {
    const [music, comics] = await Promise.all([libraryNow(), comicsNow(volumes).catch(() => null)])
    if (music.version !== discs && music.discs) for (const a of await fetch('/api/albums?n=all').then((r) => r.json())) if (a.hasCover) firstWall().cover(a.id, `/api/cover/${a.id}`)
    for (const v of comics?.shelf ?? []) firstWall().cover(v.id, `/api/comic/${v.id}/0`)
    ;[discs, volumes] = [music.version, comics?.version ?? volumes]
    if (![music, comics].some((s) => s?.phase === 'looking' || s?.phase === 'reading')) return
    await wait(300)
  }
}

/** Follows the reading until it ends; then the collection is shown anew. @param {number} mine @param {number | null} version the discs already on screen @param {boolean} [closeIfSame] */
async function follow(mine, version, closeIfSame = false) {
  busy = true
  draw()
  if (version === null) void hangCovers(mine).catch(() => {})
  for (;;) {
    /** @type {Status} */
    let s
    try {
      s = await libraryNow()
    } catch {
      if (mine !== turn) return
      busy = false
      $('reading').hidden = true
      draw()
      return failed(words.failed_reading, () => void follow(mine, version, closeIfSame))
    }
    if (mine !== turn) return
    const bar = /** @type {HTMLProgressElement} */ ($('reading'))
    bar.hidden = s.phase === 'ready'
    if (s.phase === 'ready') {
      busy = false
      savedFolders = s.folders.map((f) => f.path.toLowerCase())
      lines = s.folders.map(lineOf)
      draw()
      void sayVolumes(mine)
      $('look').hidden = true
      if (s.discs && s.version !== version) return location.reload()
      if (s.discs && closeIfSame && version !== null) return finish()
      // The first time with no music at all: a shelf of comics or books opens the same way.
      if (!s.discs && version === null && (await comicsFound(mine))) return location.reload()
      if (mine !== turn) return
      return say(s.discs ? words.nothing_new : words.no_music)
    }
    if (s.total) Object.assign(bar, { max: s.total, value: s.read })
    else bar.removeAttribute('value')
    say(s.total ? fill(words.reading, { read: s.read, total: s.total, discs: discs(words, s.discs) }) : fill(words.looking, { files: s.files }))
    $('look').hidden = !s.discs || version !== null
    await wait(300)
  }
}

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

/** The person is done with it, and wants the shelf. */
let finish = () => dialog.close()
/**
 * @param {Words} to @param {number | null} version the discs on screen, or null when there are none yet
 * @param {{ put: (dialog: HTMLDialogElement) => void, shown: () => void }} [inside] `put`: opens it as a page of Settings; `shown`: the shelf is what is wanted
 */
export async function openMusic(to, version, inside) {
  words = to
  finish = () => {
    dialog.close()
    inside?.shown()
  }
  onScreen = version
  const mine = ++turn
  if (!dialog.open) coming = mine
  firstLanguages.hidden = version !== null
  // The first time there is nothing behind it: it is the program that is left. Later it is a page of Settings.
  $('quit').hidden = !leave || version !== null
  translateMusic()
  $('again').hidden = version === null
  $('look').hidden = true
  $('reading').hidden = true
  busy = false
  const status = await saysWhile(words.comics_opening, askUntil(libraryNow, stuckPanel({
    says: { slow: words.folders_slow, failed: words.failed_reading, again: words.start_again }, again: words.retry,
    leave: version === null ? undefined : words.back // with no collection behind it there is nothing to go back to
  })))
  if (!status || mine !== turn) return
  // They were read while the signature played.
  if (version === null && status.phase === 'ready' && status.discs) return location.reload()
  online.checked = status.online
  $('asking').textContent = lookupsSay(words, status)
  savedFolders = status.folders.map((f) => f.path.toLowerCase())
  lines = status.folders.map(lineOf)
  say('')
  draw()
  if (!dialog.open) {
    if (inside) inside.put(dialog)
    else dialog.showModal()
    coming = 0
    // Begin at the labelled heading: Enter must not change language or open a picker.
    if (version === null) $('music-title').focus()
  }
  void followLookups()
  void sayVolumes(mine)
  if (status.phase === 'looking' || status.phase === 'reading') return follow(mine, version)
  if (status.phase !== 'new') return version === null && say(words.no_music)
  // The first time: what there is, to be confirmed with a click.
  say(words.searching)
  const found = /** @type {{ path: string, discs: number, more: boolean }[]} */ (await ask('/find').catch(() => []))
  if (mine !== turn) return
  for (const { path, discs: n, more } of found) {
    if (lines.some((l) => l.path === path)) continue
    lines.push({ path, on: n > 0, says: '', found: { discs: n, more }, wrong: false })
  }
  const any = found.some((f) => f.discs)
  say(any ? '' : words.found_none)
  draw()
  // Somebody may be writing one by now, or be in the list of folders: only what nobody chose yet is moved. The first
  // time with nothing found it stays on the heading: there is more than one way on, and Enter is to take none of them.
  const unmoved = [document.body, dialog, $(version === null ? 'music-title' : 'choose')].includes(/** @type {HTMLElement} */ (document.activeElement))
  if (!busy && unmoved && (any || version !== null)) $(any ? 'done' : document.body.classList.contains('controller-connected') ? 'browse' : 'choose').focus()
}

/** The discs on screen when the panel was opened. @type {number | null} */
let onScreen = null
export const forVersion = (/** @type {number | null} */ version) => (onScreen = version)

/** The folders of this PC, in the page: a controller cannot drive the window Windows opens. */
const browser = $('browser')
/** @param {string} where */
async function browse(where) {
  const got = /** @type {{ path: string, parent: string | null, folders: { name: string, path: string }[], error?: string }} */ (await ask('/browse', { path: where, selected: lines.filter((line) => line.on).map((line) => line.path) }).catch(() => ({ error: 'x' })))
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
$('browse').addEventListener('click', () => void browse(''))
$('browse-add').addEventListener('click', () => {
  if (browser.dataset.path) add(browser.dataset.path)
  browser.hidden = true
  $('done').focus()
})
$('browse-close').addEventListener('click', () => {
  browser.hidden = true
  $('browse').focus()
})
// A program that is a window of its own can be left from here, also with no keyboard.
const leave = /** @type {{ shelfworn?: { quit?: () => void } }} */ (window).shelfworn?.quit
if (leave) $('quit').addEventListener('click', () => leave())
$('look-up-privacy').setAttribute('href', PRIVACY)
$('choose').addEventListener('click', async () => {
  retrying()
  $('choose').toggleAttribute('disabled', true)
  const got = await ask('/choose', { title: words.where_music }).catch(() => null)
  if (got?.path) add(got.path)
  else draw()
  if (!got) return failed(words.failed_picker, () => $('choose').click())
  // The button lost the focus while it was off, and a remote would be left with none.
  $(got.path ? 'done' : 'choose').focus()
})
/** What was written there joins the others. */
function written() {
  const folder = path.value.trim().replace(/^"(.*)"$/, '$1')
  path.value = ''
  if (/^([a-z]:|\\\\[^\\/]+[\\/][^\\/]+)/i.test(folder)) add(/^[a-z]:$/i.test(folder) ? `${folder}\\` : folder)
  else if (folder) say(words.whole_path)
}
path.addEventListener('change', written)
$('add').addEventListener('submit', (e) => {
  e.preventDefault()
  written()
})
$('done').addEventListener('click', async () => {
  if (busy) return
  if (showComics && !lines.some((l) => l.on)) {
    // It may have been saved on the way to the comics, and unticked since.
    try { await keepTicked() } catch { return failed(words.failed_saving, () => $('done').click()) }
    return showComics()
  }
  const mine = ++turn
  const chosen = lines.filter((l) => l.on).map((l) => l.path)
  const sameFolders = onScreen !== null && chosen.length === savedFolders.length && chosen.every((p, i) => p.toLowerCase() === savedFolders[i])
  retrying()
  busy = true
  draw()
  if (sameFolders) {
    try {
      const s = await libraryNow()
      if (mine !== turn) return
      if (s.phase === 'looking' || s.phase === 'reading') return void follow(mine, onScreen, true)
      busy = false
      draw()
      if (s.discs && s.version !== onScreen) return location.reload()
      return finish()
    } catch {
      if (mine !== turn) return
      busy = false
      draw()
      return failed(words.failed_reading, () => $('done').click())
    }
  }
  try {
    const added = chosen.filter((p) => !savedFolders.includes(p.toLowerCase()))
    await ask('/folders', { folders: chosen, recovered: true })
    await shareWithComics(added, chosen)
  } catch {
    if (mine !== turn) return
    busy = false
    draw()
    return failed(words.failed_saving, () => $('done').click())
  }
  if (mine !== turn) return
  void follow(mine, onScreen, true)
})
online.addEventListener('change', async () => {
  const next = online.checked
  $('asking').textContent = ''
  retrying()
  try {
    const status = await ask('/online', { on: next })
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
  if (busy) return
  const mine = ++turn
  retrying()
  busy = true
  draw()
  try {
    await ask('/refresh', {})
  } catch {
    if (mine !== turn) return
    busy = false
    draw()
    return failed(words.failed_scanning, () => $('again').click())
  }
  if (mine !== turn) return
  void follow(mine, onScreen)
})
$('look').addEventListener('click', () => location.reload())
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
