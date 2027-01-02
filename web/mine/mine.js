// The page around the app: it asks for a folder, keeps it open, and shows each cover as it is read. Then the app itself comes.
import { ask } from '../../android/web/calls.js'
import { FIRST, forgetOldCrate } from '../app/first-view.js'
import { CHOICE, startCounting, tell } from '../app/measure.js'
import { hasNoApp } from '../app/system.js'
import { holds, watchLinks } from '../app/watch.js'
import support from '../data/support.json' with { type: 'json' }
import { choosesFolders } from './folders.js'
import { MINE } from './says.js'

/** @typedef {{ path: string, handle?: FileSystemDirectoryHandle, files?: [string, File][] }} Root */
/** @typedef {{ roots: { path: string, handle?: FileSystemDirectoryHandle }[], n: number, covers: Blob[] }} Shelf what is kept for the next time */

const $ = (/** @type {string} */ id) => /** @type {HTMLElement} */ (document.getElementById(id))
Object.assign(window, { mineRuns: true }) // for old.js
/** Each language has its own address, with its words in it before this runs (build.mjs). */
const lang = /** @type {import('./says.js').Language} */ (document.documentElement.lang)
const t = MINE[lang]
const fill = (/** @type {string} */ text, /** @type {Record<string, string | number>} */ what) => text.replace(/\{(\w+)\}/g, (_, k) => (typeof what[k] === 'number' ? what[k].toLocaleString(lang) : String(what[k] ?? '')))
const wait = (/** @type {number} */ ms) => new Promise((resolve) => setTimeout(resolve, ms))
const mark = (/** @type {string} */ name) => void (performance.getEntriesByName(name).length || performance.mark(name))

// --- What is kept -----------------------------------------------------------------------------------

/** @type {Promise<IDBDatabase>} */
const kept = new Promise((done, failed) => {
  const asked = indexedDB.open('mine', 1)
  asked.onupgradeneeded = () => asked.result.createObjectStore('shelf')
  asked.onsuccess = () => done(asked.result)
  asked.onerror = () => failed(asked.error)
})
/** @template T @param {IDBTransactionMode} mode @param {(s: IDBObjectStore) => IDBRequest<T>} what @returns {Promise<T>} */
const inKept = async (mode, what) => {
  const asked = what((await kept).transaction('shelf', mode).objectStore('shelf'))
  return new Promise((done, failed) => {
    asked.onsuccess = () => done(asked.result)
    asked.onerror = () => failed(asked.error)
  })
}
const keep = (/** @type {Partial<Shelf>} */ more) => {
  Object.assign(shelf, more)
  return inKept('readwrite', (s) => s.put(shelf, 'shelf')).catch(console.warn)
}
/** @type {Shelf} */
const shelf = { roots: [], n: 0, covers: [] }

// --- The library ------------------------------------------------------------------------------------

/** What this browser can play: some have no decoder for some, and some have no decoders to lend at all. */
async function formats() {
  const has = async (/** @type {string} */ codec) => {
    if (!('AudioDecoder' in globalThis)) return false
    return AudioDecoder.isConfigSupported({ codec, sampleRate: 44100, numberOfChannels: 2 }).then((r) => Boolean(r.supported), () => codec === 'flac' || codec === 'vorbis') // those two are told more by each file
  }
  const lent = await Promise.all(/** @type {const} */ ([['MP3', 'mp3'], ['AAC', 'mp4a.40.2'], ['Opus', 'opus'], ['Vorbis', 'vorbis'], ['FLAC', 'flac']]).map(async ([name, codec]) => (await has(codec) ? name : '')))
  return [...lent.filter(Boolean), 'ALAC', 'WAV', 'AIFF']
}
/** @type {Worker | null} */
let library = null
/** @type {Map<string, Root>} */
const open = new Map()
/** Brings the library up over the folders there are, or tells it of one more. */
async function give(/** @type {Root[]} */ roots) {
  for (const root of roots) open.set(root.path, root)
  if (!library) {
    library = new Worker(`/library.js?formats=${(await formats()).join(',')}`, { type: 'module' })
    library.addEventListener('error', () => say(t.failed))
  }
  library.postMessage({ roots })
}
const call = async (/** @type {string} */ url, /** @type {object} */ how = {}) => {
  const { status, body } = await ask(url, 'POST', JSON.stringify(how))
  if (status !== 200) throw new Error(`${url}: ${status}`)
  return JSON.parse(String(body))
}
/** Two folders can have the same name, and each needs its own. @param {string} name @param {FileSystemDirectoryHandle} [handle] */
async function placeFor(name, handle) {
  for (let n = 1; ; n++) {
    const path = `/${name.replaceAll('/', ' ') || 'Shelf'}${n > 1 ? ` (${n})` : ''}`
    const was = shelf.roots.find((r) => r.path === path)
    // One with no handle is known by its name alone: it is the same one chosen again.
    if (!was || !was.handle || !handle || (await was.handle.isSameEntry(handle).catch(() => false))) return path
  }
}

// --- Choosing ---------------------------------------------------------------------------------------

const picker = /** @type {{ showDirectoryPicker?: (how: object) => Promise<FileSystemDirectoryHandle> }} */ (/** @type {any} */ (window)).showDirectoryPicker
const byFolder = 'webkitdirectory' in HTMLInputElement.prototype
/** @param {FileList | null} list @returns {[string, File][]} without the chosen folder's own name, which comes first in each */
const placesOf = (list) => [...(list ?? [])].map((f) => [f.webkitRelativePath.split('/').slice(1).join('/') || f.name, f])
/** @returns {Promise<Root | null>} */
async function choose() {
  mark('chosen button')
  if (picker) {
    try {
      const handle = await picker.call(window, { id: 'shelf', mode: 'read', startIn: 'music' })
      return { path: await placeFor(handle.name, handle), handle }
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return null
      throw error
    }
  }
  const input = /** @type {HTMLInputElement} */ ($(byFolder ? 'folder' : 'files'))
  input.value = ''
  const files = await new Promise((/** @type {(l: FileList | null) => void} */ done) => {
    input.onchange = () => done(input.files)
    input.oncancel = () => done(null)
    input.click()
  })
  if (!files?.length) return null
  return { path: await placeFor(files[0].webkitRelativePath.split('/')[0]), files: placesOf(files) }
}
/** Every file under what was dropped, where the browser gives no lasting hold of it. @param {FileSystemEntry} entry @param {string} at @param {[string, File][]} into */
async function walk(entry, at, into) {
  if (entry.isFile) return void into.push([at + entry.name, await new Promise((done, failed) => /** @type {FileSystemFileEntry} */ (entry).file(done, failed))])
  const reader = /** @type {FileSystemDirectoryEntry} */ (entry).createReader()
  for (;;) {
    const some = /** @type {FileSystemEntry[]} */ (await new Promise((done, failed) => reader.readEntries(done, failed)))
    if (!some.length) return
    for (const one of some) await walk(one, `${at}${entry.name}/`, into)
  }
}
/** @param {DataTransfer} data @returns {Promise<Root[]>} */
async function dropped(data) {
  // All asked for before the first wait: once the drop is over the browser gives nothing more.
  const items = [...data.items].filter((i) => i.kind === 'file')
  const entries = items.map((i) => i.webkitGetAsEntry())
  const handles = await Promise.all(items.map((i) => /** @type {any} */ (i).getAsFileSystemHandle?.().catch(() => null)))
  /** @type {Root[]} */
  const roots = []
  /** @type {[string, File][]} */
  const loose = []
  for (const [i, entry] of entries.entries()) {
    const handle = handles[i]
    if (handle?.kind === 'directory') roots.push({ path: await placeFor(handle.name, handle), handle })
    else if (entry?.isDirectory) {
      /** @type {[string, File][]} */
      const files = []
      await walk(entry, '', files)
      roots.push({ path: await placeFor(entry.name), files: files.map(([path, f]) => [path.split('/').slice(1).join('/'), f]) })
    } else if (entry) await walk(entry, '', loose)
  }
  if (loose.length) roots.push({ path: await placeFor({ en: 'Loose', es: 'Sueltos', ja: '単独のファイル' }[lang]), files: loose })
  return roots
}

// --- The page ---------------------------------------------------------------------------------------

const say = (/** @type {string} */ text) => void ($('says').textContent = text)
const names = (/** @type {{ path: string }[]} */ roots) => roots.map((r) => r.path.slice(1)).join(lang === 'ja' ? '、' : ', ')
const show = (/** @type {boolean} */ on, /** @type {string[]} */ ...ids) => { for (const id of ids) $(id).hidden = !on }
/** Whether a folder can be dropped now. */
let dropsWelcome = true
/** On a telephone there is seldom a folder to choose. */
const touch = matchMedia('(pointer: coarse)').matches
/** So there the sample shelf goes first. Not on an iPhone or an iPad that can choose one: they have no app, and this is theirs. Android asking for the pages of a computer says it is a Linux. */
const sampleFirst = touch && !(hasNoApp(navigator.userAgent) && !/Linux/i.test(navigator.userAgent) && choosesFolders())
const row = (/** @type {string} */ id) => /** @type {HTMLElement} */ ($(id).parentElement)
/** Puts the strong one of the two, and where it goes: the sample shelf goes before the folder, or after what is of it. @param {boolean} strong @param {boolean} back */
function sample(strong, back) {
  $('sample').classList.toggle('plain', !strong)
  $('main').classList.toggle('plain', strong)
  if (strong) row('main').before(row('sample'))
  else (back ? row('second') : $('drop')).after(row('sample')) // the hint is a row by itself
}
if (sampleFirst) sample(true, false) // at once, before anything is read: that is how most arrive
/** The start page, for somebody new or for who comes back; and what happened, if something did. */
function start(why = '') {
  const back = shelf.roots.length > 0
  const byHand = back && !shelf.roots.every((r) => r.handle)
  const what = { n: shelf.n, folders: names(shelf.roots) }
  $('title').textContent = back ? t.back : t.title
  $('lead').textContent = back ? fill(byHand ? t.again_says : t.back_says, what) : t.lead
  $('main').textContent = back ? fill(byHand ? t.again : t.open, what) : t.choose
  $('main').removeAttribute('disabled') // its words were there before this could answer to it
  $('main').onclick = () => void begin(back && !byHand ? () => reopen(true) : choose)
  $('drop').textContent = picker || byFolder ? (touch ? '' : t.drop) : t.many
  show(true, 'lead', 'main', 'drop', 'sample', 'ways')
  show(!('AudioDecoder' in globalThis), 'unheard')
  show(back, 'second')
  sample(sampleFirst && !back, back)
  show(false, 'reading', 'dots')
  dropsWelcome = true
  $('wall').replaceChildren(...shelf.covers.map((blob) => Object.assign(new Image(), { src: URL.createObjectURL(blob) })))
  say(why)
}
/** The start page with nothing to press but the ways out. @param {string} why */
function stop(why) {
  start()
  dropsWelcome = false
  show(false, 'lead', 'unheard', 'main', 'second', 'drop')
  sample(true, false) // with nothing to choose, it is what there is to press
  $('cannot').textContent = why
  show(true, 'cannot')
}

const frame = /** @type {HTMLIFrameElement} */ ($('app'))
/** The app is brought while the folder is read, so it is there when its shelf is. */
const fetchAhead = () => { for (const href of ['/src/main.js', '/models/case.glb']) void fetch(href).then((r) => r.arrayBuffer()).catch(() => {}) }
const folders = (/** @type {{ path: string }[]} */ roots) => Promise.all(['library', 'comics'].map((of) => call(`/api/${of}/folders`, { folders: roots.map((r) => r.path), recovered: true })))
/** How much there is once all is read, for the page of the next time: until then what the library says is only a part. */
async function count() {
  for (;;) {
    await wait(1000)
    const [music, comics] = await Promise.all([call('/api/library'), call('/api/comics')])
    if ([music, comics].every((s) => s.phase === 'ready' || s.phase === 'new')) {
      holds(music.discs, comics.shelf ?? null, comics.volumes)
      return keep({ n: music.discs + comics.volumes })
    }
  }
}
/** Whether the app has drawn something: it says its covers are ready before it has, and until then it is black, in either light. */
const drawn = () => /** @type {any} */ (frame.contentWindow).cds?.shown?.() && !frame.contentDocument?.body.classList.contains('bare')
const PATIENCE = 20000 // milliseconds the app has to come: past them it is seen as it is, for it says itself what stops it
/** Reads what was given, and opens the shelf. @param {Root[]} roots */
async function shelve(roots) {
  if (!roots.length) return
  mark('given')
  tell('folder', { did: 'chosen' })
  dropsWelcome = false
  show(false, 'unheard', 'main', 'second', 'drop', 'ways', 'sample')
  $('lead').textContent = ''
  const again = roots.every((r) => shelf.roots.some((was) => was.path === r.path))
  say(again ? t.opening : fill(t.looking, { n: 0 }))
  show(true, 'dots')
  fetchAhead()
  if (!again) $('wall').replaceChildren()
  await give(roots)
  if (!again) await folders(roots)
  const over = new AbortController()
  // What is known already needs no reading to be waited for: the shelf opens as it was, and what is new comes to it.
  const first = again ? null : await (await import('./reading.js')).follow({ say, fill, words: t, call, wall: $('wall'), bar: $('reading'), over: over.signal, wait, mark })
  if (first && !first.n) {
    // It is as if it had not been chosen: a shelf there was before is still the one to come back to.
    tell('folder', { did: 'nothing' })
    await folders(shelf.roots)
    start(fill(t[first.why], { folder: names(roots) }))
    if (!shelf.roots.length) $('main').textContent = t.other
    return
  }
  await keep({ roots: again ? shelf.roots.map((was) => ({ ...was, ...withHandle(roots.find((r) => r.path === was.path)) })) : roots.map((r) => ({ path: r.path, ...withHandle(r) })), n: first?.n ?? shelf.n })
  // The made-up shelf keeps its own under the same name, and that says nothing of this one.
  if (first) localStorage.setItem('collection', first.music && first.comics ? 'all' : first.comics ? 'comics' : 'music')
  if (!localStorage.getItem('language')) localStorage.setItem('language', lang)
  forgetOldCrate()
  if (!localStorage.getItem('view')) localStorage.setItem('view', FIRST) // the showiest one, the first time
  sessionStorage.setItem('signed', '1') // the covers were what there was to see while it loads
  void navigator.storage?.persist?.().catch(() => {})
  mark('app asked for')
  frame.hidden = false
  frame.src = '/app.html'
  const from = performance.now()
  while (!drawn() && performance.now() - from < PATIENCE) await wait(50)
  mark('shelf shown')
  over.abort()
  frame.classList.add('in')
  frame.focus()
  void count().catch(console.warn)
  if (first) await keep({ covers: await first.covers() })
  setTimeout(() => $('wall').replaceChildren(), 600)
}
const withHandle = (/** @type {Root | undefined} */ root) => (root?.handle ? { handle: root.handle } : {})
/** @param {() => Promise<Root | Root[] | null>} how */
async function begin(how) {
  try {
    if (how === choose) tell('folder', { did: 'tapped' })
    const got = await how()
    if (got) await shelve([got].flat())
    else if (how === choose) {
      tell('folder', { did: 'cancelled' })
      say(t.unchosen)
    }
  } catch (error) {
    const name = error instanceof DOMException ? error.name : ''
    if (name !== 'NotAllowedError' && name !== 'NotFoundError') console.error(error)
    tell('folder', { did: 'failed' })
    start(name === 'NotAllowedError' ? t.denied : name === 'NotFoundError' ? t.gone : t.failed)
  }
}
/** The folders of the last time, with the browser's leave. @param {boolean} asking */
async function reopen(asking) {
  /** @type {Root[]} */
  const roots = []
  for (const { path, handle } of shelf.roots) {
    const may = /** @type {any} */ (handle)
    let state = await may.queryPermission({ mode: 'read' })
    if (state !== 'granted' && asking) state = await may.requestPermission({ mode: 'read' })
    if (state !== 'granted') {
      if (asking) throw new DOMException('not let in', 'NotAllowedError')
      return null
    }
    // A folder that is not there any more is found out here, and not by a shelf where nothing opens.
    await may.keys().next()
    roots.push({ path, handle })
  }
  return roots
}

/** Every base there is of a shelf: this page's, the library's (android/web/library.js), the prints and small covers (src/kept.js), and the places (src/reader/keep.js). */
const KEPT_IN = ['mine', 'shelfworn', 'prints', 'glimpses', 'wall', 'shelfworn-reader']
Object.assign(window, {
  /** The app's own panel of folders asks for one more. */
  async chooseFolder() {
    const got = await choose().catch(() => null)
    if (!got) return { path: null }
    await give([got])
    await keep({ roots: [...shelf.roots.filter((r) => r.path !== got.path), { path: got.path, ...withHandle(got) }] })
    return { path: got.path }
  },
  async forget() {
    frame.remove()
    library?.terminate()
    ;(await kept).close()
    for (const name of KEPT_IN) await new Promise((done) => { const gone = indexedDB.deleteDatabase(name); gone.onsuccess = gone.onerror = gone.onblocked = done })
    // The pages of a large comic: a reader that has just been stopped can hold them for a moment more.
    const files = await navigator.storage?.getDirectory?.().catch(() => null)
    for (let n = 0; files && n < 10; n++) {
      const gone = await files.removeEntry('shelfworn-volume-cache', { recursive: true }).then(() => true, (error) => error.name === 'NotFoundError')
      if (gone) break
      await wait(100)
    }
    // The language, and whether visits are counted, are of the whole site and say nothing of the shelf.
    const ofTheSite = ['language', CHOICE].map((key) => /** @type {const} */ ([key, localStorage.getItem(key)]))
    localStorage.clear()
    for (const [key, value] of ofTheSite) if (value !== null) localStorage.setItem(key, value)
    sessionStorage.clear()
    location.reload()
  }
})

/** What this browser lacks for a shelf, if anything: told before a folder is asked for. @returns {Promise<'nofolder' | 'cannot' | 'flat' | 'unkept' | null>} */
async function lacks() {
  if (!picker && !choosesFolders()) return 'nofolder'
  if (!('locks' in navigator && 'BroadcastChannel' in window && 'OffscreenCanvas' in window)) return 'cannot'
  const gl = document.createElement('canvas').getContext('webgl2')
  if (!gl) return 'flat'
  gl.getExtension('WEBGL_lose_context')?.loseContext()
  try {
    Object.assign(shelf, await inKept('readonly', (s) => s.get('shelf')))
    return null
  } catch {
    return 'unkept'
  }
}

startCounting(SHELFWORN_VERSION)
watchLinks(support.links)
const lack = await lacks()
if (lack) stop(t[lack])
else start()
$('second').onclick = () => void begin(choose)
$('language').addEventListener('click', () => localStorage.setItem('language', $('language').lang))
let over = 0
/** The button's own words, while a folder is held over the page. */
let worded = ''
/** While it is held the button says what to do, in the same pill, and the hint under it keeps its place and says nothing. @param {boolean} on */
function held(on) {
  const main = $('main')
  if (on && !worded) {
    const { width, height } = getComputedStyle(main) // as laid out, whatever it is beating
    Object.assign(main.style, { minWidth: width, minHeight: height })
    worded = main.textContent ?? ''
    main.textContent = t.drop_now
  } else if (!on && worded) {
    if (main.textContent === t.drop_now) main.textContent = worded // the page can have said something else meanwhile
    Object.assign(main.style, { minWidth: '', minHeight: '' })
    worded = ''
  }
  $('drop').style.visibility = on ? 'hidden' : ''
}
addEventListener('dragenter', (e) => { e.preventDefault(); over++; held(dropsWelcome) })
addEventListener('dragleave', () => { if (!--over) held(false) })
addEventListener('dragover', (e) => e.preventDefault())
addEventListener('drop', (e) => {
  e.preventDefault()
  over = 0
  held(false)
  const { dataTransfer } = e
  if (dataTransfer && dropsWelcome) void begin(() => dropped(dataTransfer))
})
// One tab at a time: two libraries would write over each other's index, and both would answer.
if (!lack) void navigator.locks.request('mine', { ifAvailable: true }, async (lock) => {
  if (!lock) return stop(t.twice)
  // A folder picked on the front page is opened at once. Where the browser asks again, its name is on the button.
  const chosen = /** @type {FileSystemDirectoryHandle | undefined} */ (await inKept('readonly', (s) => s.get('chosen')))
  if (chosen) {
    await inKept('readwrite', (s) => s.delete('chosen'))
    const root = async () => ({ path: await placeFor(chosen.name, chosen), handle: chosen })
    const may = /** @type {any} */ (chosen)
    if ((await may.queryPermission({ mode: 'read' })) === 'granted') await begin(root)
    else {
      $('main').textContent = fill(t.open, { folders: chosen.name })
      $('main').onclick = () => void begin(async () => ((await may.requestPermission({ mode: 'read' })) === 'granted' ? root() : null))
    }
  } else if (shelf.roots.length && shelf.roots.every((r) => r.handle)) await begin(() => reopen(false))
  await new Promise(() => {})
})
