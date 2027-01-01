// In the library's worker: the folder the person chose, as the Android half gives it (android/web/bridge.d.ts), so that
// the library over it is the same one. Every byte is read here, from the browser, and goes no further than this page.

/** @typedef {{ files: Map<string, File | FileSystemFileHandle>, dirs: Map<string, Dir> , handle?: FileSystemDirectoryHandle }} Dir with a `handle`, what is in it is asked for each time */
/** By the name each chosen folder goes by, such as `/Music`. @type {Map<string, Dir>} */
const roots = new Map()
/** @type {() => void} */
let begin = () => {}
/** The files that have said their size and date since these folders were given. The library counts a folder only once all
 * of it has answered, which in a large one on a telephone is minutes: the page is told as they come (reading.js). */
const answered = new Set()
const tells = new BroadcastChannel('looked')
let told = 0
const tell = () => {
  told = performance.now()
  tells.postMessage(answered.size)
}
/** The library asks for its folders as soon as it is made: it waits until the page has said which ones there are. */
const begun = new Promise((resolve) => { begin = () => resolve(null) })
const dir = () => /** @type {Dir} */ ({ files: new Map(), dirs: new Map() })

/** Files that came one by one, each with its place, become folders. @param {[string, File][]} files */
function treeOf(files) {
  const top = dir()
  for (const [path, file] of files) {
    const parts = path.split('/').filter(Boolean)
    const name = /** @type {string} */ (parts.pop())
    let at = top
    for (const part of parts) {
      if (!at.dirs.has(part)) at.dirs.set(part, dir())
      at = /** @type {Dir} */ (at.dirs.get(part))
    }
    at.files.set(name, file)
  }
  return top
}
addEventListener('message', (/** @type {MessageEvent<{ roots?: { path: string, handle?: FileSystemDirectoryHandle, files?: [string, File][] }[] }>} */ { data }) => {
  if (!data?.roots) return
  for (const { path, handle, files } of data.roots) roots.set(path, handle ? { ...dir(), handle } : treeOf(files ?? []))
  known.clear()
  answered.clear()
  ways.clear()
  lists.clear()
  begin()
})

/** What Android calls each thing that goes wrong. */
class Trouble extends Error {}
const says = (/** @type {unknown} */ error) => {
  if (error instanceof Trouble) return error.message
  const name = error instanceof DOMException ? error.name : ''
  return name === 'NotFoundError' || name === 'TypeMismatchError' ? 'gone' : name === 'NotAllowedError' || name === 'SecurityError' ? 'closed' : 'failed'
}
/** The way to each folder that was gone to: walking there again costs a question to the browser for each step. @type {Map<string, Promise<Dir>>} */
const ways = new Map()
/** @param {string} path @returns {Promise<Dir>} */
function dirAt(path) {
  const way = ways.get(path) ?? walkTo(path)
  ways.set(path, way)
  way.catch(() => ways.delete(path))
  return way
}
/** @param {string} path @returns {Promise<Dir>} */
async function walkTo(path) {
  const root = [...roots.keys()].find((r) => path === r || path.startsWith(`${r}/`))
  if (!root) throw new Trouble('away')
  if (path === root) return /** @type {Dir} */ (roots.get(root))
  const cut = path.lastIndexOf('/')
  const [at, name] = [await dirAt(path.slice(0, cut)), path.slice(cut + 1)]
  const next = at.handle ? { ...dir(), handle: await at.handle.getDirectoryHandle(name) } : at.dirs.get(name)
  if (!next) throw new Trouble('gone')
  return next
}
/** Every file that was looked at, by its place: only its name, size and date are held, and its bytes stay on the disk. @type {Map<string, File>} */
const known = new Map()
/** @param {string} path @returns {Promise<File>} */
async function fileAt(path) {
  const was = known.get(path)
  if (was) return was
  const cut = path.lastIndexOf('/')
  const [at, name] = [await dirAt(path.slice(0, cut)), path.slice(cut + 1)]
  const found = at.handle ? await at.handle.getFileHandle(name) : at.files.get(name)
  if (!found) throw new Trouble('gone')
  const file = found instanceof File ? found : await found.getFile()
  known.set(path, file)
  return file
}
const FRESH = 3000 // milliseconds a list serves: music and comics each go through the same folders, one just after the other
/** @type {Map<string, ReturnType<typeof listNow>>} */
const lists = new Map()
/** @param {string} path */
function list(path) {
  const was = lists.get(path)
  if (was) return was
  const now = listNow(path)
  lists.set(path, now)
  const forget = () => { if (lists.get(path) === now) lists.delete(path) }
  now.then(() => setTimeout(forget, FRESH), () => { forget(); ways.delete(path) })
  return now
}
/** @param {string} path */
async function listNow(path) {
  const at = await dirAt(path)
  /** @type {{ name: string, dir: boolean, file?: File | FileSystemFileHandle }[]} */
  const all = []
  if (at.handle) for await (const [name, one] of /** @type {any} */ (at.handle).entries()) all.push({ name, dir: one.kind === 'directory', file: one.kind === 'file' ? one : undefined })
  else all.push(...[...at.dirs.keys()].map((name) => ({ name, dir: true })), ...[...at.files].map(([name, file]) => ({ name, dir: false, file })))
  const entries = await Promise.all(all.map(async ({ name, dir, file }) => {
    if (!file) return { name, dir, size: 0, mtime: 0 }
    const it = file instanceof File ? file : await file.getFile().catch(() => null)
    if (it) {
      known.set(`${path}/${name}`, it)
      answered.add(`${path}/${name}`)
      if (performance.now() - told > 100) tell()
    }
    return it && { name, dir, size: it.size, mtime: it.lastModified }
  }))
  tell()
  return entries.filter((e) => e !== null)
}

const web = globalThis.fetch.bind(globalThis)
/** The library asks for its files by an address, which on Android the app answers. @type {typeof fetch} */
globalThis.fetch = async (what, how) => {
  const url = new URL(String(what), location.origin)
  if (url.origin !== location.origin || !url.pathname.startsWith('/native/')) return web(what, how)
  // Nothing is looked up from here: that would say outside what the person has.
  if (url.pathname === '/native/ask') return Response.json({ error: 'away' }, { status: 503 })
  await begun
  const path = url.searchParams.get('path') ?? ''
  try {
    if (url.pathname === '/native/list') return Response.json({ entries: await list(path) })
    if (url.pathname === '/native/stat') {
      const file = roots.has(path) ? null : await fileAt(path).catch((error) => dirAt(path).then(() => null, () => { throw error }))
      if (!file) await dirAt(path)
      return Response.json(file ? { dir: false, size: file.size, mtime: file.lastModified } : { dir: true, size: 0, mtime: 0 })
    }
    const file = await fileAt(path)
    const from = Number(url.searchParams.get('from'))
    return new Response(await file.slice(from, from + Number(url.searchParams.get('length'))).arrayBuffer(), { headers: { 'x-size': String(file.size) } })
  } catch (error) {
    known.delete(path)
    return Response.json({ error: says(error) }, { status: 404 })
  }
}

/** The same, for the program that opens a CBR or a CB7, which cannot wait for its bytes (server/library/comics/wasm-archive.mjs). */
class AtOnce {
  #address = new URL(location.href)
  status = 0
  responseType = ''
  /** @type {ArrayBuffer | null} */
  response = null
  /** @param {string} _how @param {string} address */
  open(_how, address) { this.#address = new URL(address, location.origin) }
  send() {
    const how = this.#address.searchParams
    const file = known.get(how.get('path') ?? '')
    if (!file) return void (this.status = 404)
    const from = Number(how.get('from'))
    this.response = new (/** @type {any} */ (globalThis).FileReaderSync)().readAsArrayBuffer(file.slice(from, from + Number(how.get('length'))))
    this.status = 200
  }
}
Object.assign(globalThis, { XMLHttpRequest: AtOnce })
