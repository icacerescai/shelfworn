// The page around the app: it asks for a folder, keeps it open, and shows each cover as it is read. Then the app itself comes.
import { ask } from '../../android/web/calls.js'
import { MINE } from './says.js'

/** @typedef {{ path: string, handle?: FileSystemDirectoryHandle, files?: [string, File][] }} Root */
/** @typedef {{ roots: { path: string, handle?: FileSystemDirectoryHandle }[], n: number, covers: Blob[] }} Shelf what is kept for the next time */

/** Whether this server keeps its few totals, and this browser asked to be left out of them: then what it asks for says so. */
const nav = /** @type {Navigator & { globalPrivacyControl?: boolean }} */ (navigator)
const leftOut = () => localStorage.getItem('no-count') === '1' || nav.doNotTrack === '1' || nav.globalPrivacyControl === true
const named = (/** @type {string} */ address) => (SHELFWORN_COUNT && leftOut() ? `${address}?no-count` : address)

const $ = (/** @type {string} */ id) => /** @type {HTMLElement} */ (document.getElementById(id))
let language = /** @type {'en' | 'es'} */ (/^es\b/i.test(localStorage.getItem('language') ?? navigator.language) ? 'es' : 'en')
const t = () => MINE[language]
const fill = (/** @type {string} */ text, /** @type {Record<string, string | number>} */ what) => text.replace(/\{(\w+)\}/g, (_, k) => (typeof what[k] === 'number' ? what[k].toLocaleString(language) : String(what[k] ?? '')))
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
const shelf = { roots: [], n: 0, covers: [], ...(await inKept('readonly', (s) => s.get('shelf')).catch(() => null)) }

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
    library.addEventListener('error', () => say(t().failed))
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
  if (loose.length) roots.push({ path: await placeFor(language === 'es' ? 'Sueltos' : 'Loose'), files: loose })
  return roots
}

/** @type {() => void} */
let go = () => {}

// --- The page ---------------------------------------------------------------------------------------

const say = (/** @type {string} */ text) => void ($('says').textContent = text)
const names = () => shelf.roots.map((r) => r.path.slice(1)).join(', ')
function write() {
  document.documentElement.lang = language
  const back = shelf.roots.length > 0
  const byHand = back && !shelf.roots.every((r) => r.handle)
  const what = { n: shelf.n, folders: names() }
  $('title').textContent = back ? t().back : t().title
  $('lead').textContent = back ? fill(byHand ? t().again_says : t().back_says, what) : t().lead
  $('main').textContent = back ? fill(byHand ? t().again : t().open, what) : t().choose
  $('second').textContent = t().other
  $('second').hidden = !back
  $('drop').textContent = picker || byFolder ? (matchMedia('(pointer: coarse)').matches ? '' : t().drop) : t().many
  $('stays').textContent = t().stays
  $('how').textContent = t().how
  $('how-says').textContent = t().how_says
  $('over').textContent = t().drop_now
  $('language').textContent = language === 'en' ? 'Español' : 'English'
  $('counting').hidden = !SHELFWORN_COUNT
  $('counts-word').textContent = t().counts
  $('counts-says').textContent = t().counts_says
}
const frame = /** @type {HTMLIFrameElement} */ ($('app'))
/** The app is brought while the folder is read, so it is there when its shelf is. */
const fetchAhead = () => { for (const href of ['/src/main.js', '/models/case.glb']) void fetch(href).then((r) => r.arrayBuffer()).catch(() => {}) }
/** How much there is once all is read, for the page of the next time: until then what the library says is only a part. */
async function count() {
  for (;;) {
    await wait(1000)
    const [music, comics] = await Promise.all([call('/api/library'), call('/api/comics')])
    if ([music, comics].every((s) => s.phase === 'ready' || s.phase === 'new')) return keep({ n: music.discs + comics.volumes })
  }
}
/** Reads what was given and shows it. @param {Root[]} roots */
async function show(roots) {
  if (!roots.length) return
  mark('given')
  for (const id of ['main', 'second', 'drop', 'language']) $(id).hidden = true
  $('lead').textContent = ''
  fetchAhead()
  const again = roots.every((r) => shelf.roots.some((was) => was.path === r.path))
  await give(roots)
  const both = ['/api/library', '/api/comics']
  if (!again) {
    const paths = [...new Set([...shelf.roots.map((r) => r.path), ...roots.map((r) => r.path)])]
    await Promise.all(both.map((url) => call(`${url}/folders`, { folders: paths, recovered: true })))
  }
  const enough = new AbortController()
  go = () => enough.abort()
  // What is known already needs no reading to be waited for: the shelf opens as it was, and what is new comes to it.
  const { n, discs, volumes, ready, covers } = again ? { n: shelf.n, discs: 0, volumes: 0, ready: false, covers: null } : await (await import(/** @type {string} */ (named('/reading.js')))).follow({ say, fill, words: t(), call, wall: $('wall'), bar: $('reading'), main: $('main'), go: () => go(), enough: enough.signal, wait, mark })
  if (ready) mark('whole read')
  if (!n && !again) {
    $('title').textContent = t().title
    say(t().none)
    $('main').hidden = false
    $('main').textContent = t().other
    $('main').onclick = () => void begin(choose)
    return
  }
  $('main').hidden = true
  await keep({ roots: [...shelf.roots.filter((r) => !roots.some((x) => x.path === r.path)), ...roots.map(({ path, handle }) => ({ path, ...(handle ? { handle } : {}) }))], n })
  if (!localStorage.getItem('collection')) localStorage.setItem('collection', discs && volumes ? 'all' : volumes ? 'comics' : 'music')
  sessionStorage.setItem('signed', '1') // the covers were what there was to see while it loads
  void navigator.storage?.persist?.().catch(() => {})
  frame.hidden = false
  frame.src = named('/app.html')
  const inside = () => /** @type {any} */ (frame.contentWindow).cds
  while (!inside()?.shown?.()) await wait(50)
  mark('shelf shown')
  frame.classList.add('in')
  frame.focus()
  if (covers) await keep({ covers: await covers() })
  setTimeout(() => $('wall').replaceChildren(), 600)
  void count().catch(console.warn)
}
/** @param {() => Promise<Root | Root[] | null>} how */
async function begin(how) {
  try {
    const got = await how()
    if (got) await show([got].flat())
  } catch (error) {
    console.error(error)
    write()
    $('main').hidden = false
    say(error instanceof DOMException && error.name === 'NotAllowedError' ? t().denied : t().failed)
  }
}
/** The folders of the last time, with the browser's leave. @param {boolean} asking */
async function reopen(asking) {
  /** @type {Root[]} */
  const roots = []
  for (const { path, handle } of shelf.roots) {
    if (!handle) continue
    const may = /** @type {any} */ (handle)
    let state = await may.queryPermission({ mode: 'read' })
    if (state !== 'granted' && asking) state = await may.requestPermission({ mode: 'read' })
    if (state !== 'granted') {
      if (asking) throw new DOMException('not let in', 'NotAllowedError')
      return null
    }
    roots.push({ path, handle })
  }
  return roots
}

Object.assign(window, {
  /** The app's own panel of folders asks for one more. */
  async chooseFolder() {
    const got = await choose().catch(() => null)
    if (!got) return { path: null }
    await give([got])
    await keep({ roots: [...shelf.roots.filter((r) => r.path !== got.path), { path: got.path, ...(got.handle ? { handle: got.handle } : {}) }] })
    return { path: got.path }
  },
  async forget() {
    frame.remove()
    library?.terminate()
    ;(await kept).close()
    for (const { name } of await indexedDB.databases()) if (name) indexedDB.deleteDatabase(name)
    for (const name of await caches.keys()) await caches.delete(name)
    localStorage.clear()
    sessionStorage.clear()
    location.reload()
  }
})

write()
for (const blob of shelf.covers) {
  const tile = new Image()
  tile.src = URL.createObjectURL(blob)
  $('wall').append(tile)
}
const counts = /** @type {HTMLInputElement} */ ($('counts'))
counts.checked = !leftOut()
counts.addEventListener('change', () => (counts.checked ? localStorage.removeItem('no-count') : localStorage.setItem('no-count', '1')))
$('language').addEventListener('click', () => {
  language = language === 'en' ? 'es' : 'en'
  localStorage.setItem('language', language)
  write()
})
const back = shelf.roots.length > 0 && shelf.roots.every((r) => r.handle)
$('main').onclick = () => void begin(back ? () => reopen(true) : choose)
$('second').onclick = () => void begin(choose)
let over = 0
addEventListener('dragenter', (e) => { e.preventDefault(); over++; $('over').hidden = false })
addEventListener('dragleave', () => { if (!--over) $('over').hidden = true })
addEventListener('dragover', (e) => e.preventDefault())
addEventListener('drop', (e) => {
  e.preventDefault()
  over = 0
  $('over').hidden = true
  const { dataTransfer } = e
  if (dataTransfer) void begin(() => dropped(dataTransfer))
})
// One tab at a time: two libraries would write over each other's index, and both would answer.
void navigator.locks.request('mine', { ifAvailable: true }, async (lock) => {
  if (!lock) {
    for (const id of ['main', 'second', 'drop']) $(id).hidden = true
    return say(t().twice)
  }
  if (back) await begin(() => reopen(false))
  await new Promise(() => {})
})
