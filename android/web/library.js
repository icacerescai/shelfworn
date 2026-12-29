// A worker: the PC's own library over the telephone's folders, and what the PC's server answers about it.
import { openComics } from '../../server/library/comics/shelf.mjs'
import { createLrclib } from '../../server/library/lrclib.mjs'
import { openLibrary } from '../../server/library/library.mjs'
import { createOnline } from '../../server/library/online.mjs'
import { createTurns } from '../../server/limits.mjs'
import { serve } from './calls.js'
import { DATA, trouble, use } from './node/fs-promises.js'
import { keptOnce } from './once.js'
import { store } from './store.js'

URL.parse ??= (/** @type {string | URL} */ url, /** @type {string | URL | undefined} */ base) => {
  try {
    return new URL(url, base)
  } catch {
    return null
  }
}

/** What Node calls each thing that goes wrong. @type {Record<string, string>} */
const CODES = { gone: 'ENOENT', closed: 'EACCES', away: 'ENODEV' }
/** @param {string} what @param {Record<string, string | number>} how */
async function native(what, how) {
  const res = await fetch(`/native/${what}?${new URLSearchParams(Object.entries(how).map(([k, v]) => [k, String(v)]))}`)
  if (res.ok) return res
  const { error } = await res.json().catch(() => ({ error: 'failed' }))
  throw trouble(CODES[error] ?? 'EIO', String(how.path))
}
const own = store('shelfworn')
/** @type {import('./node/fs-promises.js').Music} */
const music = {
  list: async (path) => (await (await native('list', { path })).json()).entries,
  stat: async (path) => (await native('stat', { path })).json(),
  async read(path, from, length) {
    const res = await native('file', { path, from, length })
    return { bytes: new Uint8Array(await res.arrayBuffer()), size: Number(res.headers.get('x-size')) }
  }
}
use({ store: own, music })

/** The way out to the internet, which the Android half goes: what it brings, as `fetch` would have. @type {typeof fetch} */
const out = async (url, { headers, signal } = {}) => {
  const { accept = '' } = /** @type {Record<string, string>} */ (headers ?? {})
  const res = await fetch(`/native/ask?${new URLSearchParams({ url: String(url), accept: accept.startsWith('image/') ? 'image' : 'json' })}`, { signal })
  if (!res.ok) {
    // `away`: nobody could be reached. Anything else, such as `slow`, is only this answer that did not come.
    const { error } = await res.json().catch(() => ({ error: 'failed' }))
    throw Object.assign(new Error(error), error === 'away' ? { cause: { code: 'ENETUNREACH' } } : {})
  }
  const status = Number(res.headers.get('x-status'))
  const said = ['location', 'retry-after'].flatMap((name) => /** @type {[string, string][]} */ (res.headers.has(`x-${name}`) ? [[name, res.headers.get(`x-${name}`)]] : []))
  const bare = status < 200 || status === 204 || (status >= 300 && status < 400)
  if (bare) await res.body?.cancel()
  return new Response(bare ? null : res.body, { status: Math.max(200, status), headers: said })
}

/** The formats this telephone can play. */
const plays = new Set(new URLSearchParams(location.search).get('formats')?.split(','))
/**
 * What the app keeps can be read. When it cannot, as with no space left, nothing is known of the folders: that is a failure
 * to say, and not a first time, where choosing one folder would give the permission of all the others back.
 */
const readable = () => own.get(`${DATA}/settings.json`)
const opened = keptOnce(() => readable().then(() => openLibrary({ data: DATA, find: async () => [] })).then((library) => {
  void library.refresh().catch(console.error)
  library.watch()
  library.complete(createOnline({ get: out }))
  library.useLyrics(createLrclib({ get: out }))
  return library
}))
void opened().catch(console.error) // before the page asks
const comicsOpened = keptOnce(() => readable().then(() => openComics({ data: DATA })).then((comics) => {
  void comics.refresh()
  return comics
}))
/** Each page being taken out of its volume is twice in memory, pressed and not: no more than two, whoever asks. */
const pages = createTurns(2, 1000)
/** The comics, manga, and books, as the PC's server answers about them. @param {string} what @param {string} id @param {string} n @param {string[]} rest @param {any} how @param {URLSearchParams} search */
async function ofComics(what, id, n, rest, how, search) {
  const comics = await comicsOpened()
  if (what === 'book') {
    const over = await pages.take()
    try {
      if (!over) return { status: 503, body: '{"error":"busy"}' }
      if (n === 'meta') {
        const meta = await comics.bookMeta(id).catch(() => null)
        return meta ? { body: JSON.stringify(meta) } : { status: 404, body: '{"error":"not found"}' }
      }
      if (n === 'chapter' && /^\d{1,5}$/.test(rest[0] ?? '')) {
        const ch = await comics.bookChapter(id, Number(rest[0])).catch(() => null)
        return ch ? { body: JSON.stringify(ch) } : { status: 404, body: '{"error":"not found"}' }
      }
      if (n === 'res' && rest.length) {
        const href = decodeURIComponent(rest.join('/'))
        const asset = await comics.bookResource(id, href).catch(() => null)
        return asset ? { body: /** @type {Uint8Array<ArrayBuffer>} */ (asset.bytes), type: asset.type } : { status: 404, body: '{"error":"not found"}' }
      }
      return { status: 404, body: '{"error":"not found"}' }
    } finally {
      over?.()
    }
  }
  if (what === 'comic-progress') {
    return { body: JSON.stringify(comics.progress(id)) }
  }
  if (what === 'comic-range') {
    const over = await pages.take()
    const chunk = over ? await comics.readRange(id, Number(search.get('from') ?? '0'), Number(search.get('length') ?? '0')).catch(() => null) : null
    over?.()
    if (!chunk) return { status: 404, body: '{"error":"not found"}' }
    return { body: /** @type {Uint8Array<ArrayBuffer>} */ (chunk.bytes), type: 'application/octet-stream', headers: { 'x-size': String(chunk.size) } }
  }
  if (what === 'comic') {
    const over = await pages.take()
    const page = over && /^\d{1,5}$/.test(n) ? await comics.page(id, Number(n)).catch((/** @type {{ code?: string }} */ { code }) => ({ code: code ?? 'failed' })) : null
    over?.()
    if (!page) return { status: 404, body: '{"error":"not found"}' }
    return 'bytes' in page ? { body: /** @type {Uint8Array<ArrayBuffer>} */ (page.bytes), type: page.type } : { status: 422, body: JSON.stringify({ error: page.code }) }
  }
  if (id === 'folders') await comics.setFolders(how.folders, how.recovered === true, how.only)
  else if (id === 'kind') {
    if (!(await comics.setKind(how.id, how.kind))) return { status: 400, body: '{"error":"invalid kind"}' }
  }
  else if (id === 'refresh') void comics.refresh()
  else if (!id) comics.glance()
  else return { status: 404, body: '{"error":"not found"}' }
  return { body: JSON.stringify({ ...comics.status(), ...(how.version === comics.status().version ? {} : { shelf: comics.volumes }) }) }
}
/** @typedef {Awaited<ReturnType<typeof opened>>} Library */

/** A disc's tracks. The PC plays some formats that a telephone may not. @param {Library} library @param {string} id */
const tracksOf = (library, id) => library.tracks(id).map((t) => (t.trouble || plays.has(t.codec) ? t : { ...t, trouble: 'format' }))
/** @param {{ bytes: Uint8Array, type: string } | null} image */
const picture = (image) => (image ? { body: /** @type {Uint8Array<ArrayBuffer>} */ (image.bytes), type: image.type } : { status: 404, body: '{"error":"no cover"}' })

serve(async ({ url, body }) => {
  const { pathname, searchParams } = new URL(url, location.origin)
  const [, , what, id = '', n = '', ...rest] = pathname.split('/')
  if (what === 'comics' || what === 'comic' || what === 'comic-range' || what === 'comic-progress' || what === 'book') return ofComics(what, id, n, rest, body ? JSON.parse(body) : {}, searchParams)
  const library = await opened()
  const say = (/** @type {unknown} */ answer) => ({ body: JSON.stringify(answer) })
  if (what === 'albums') return say(library.albums)
  if (what === 'tracks') return say(tracksOf(library, id))
  if (what === 'songs') {
    // Where each lies too, and its disc for the player's notification.
    const { title: album, artist } = library.albums.find((a) => a.id === id) ?? { title: '', artist: '' }
    return say(await Promise.all(tracksOf(library, id).map(async (t) => {
      const file = await library.audio(t.id)
      return { ...t, albumId: id, album, artist, path: file?.path, trouble: t.trouble ?? file?.missing ?? null }
    })))
  }
  if (what === 'audio') {
    // A piece of a track, for a page that makes the sound itself: on a telephone Android does, and nobody asks for this.
    const file = await library.audio(id)
    if (!file || file.missing) return { status: file ? 409 : 404, body: JSON.stringify({ error: file?.missing ?? 'file_gone' }) }
    const from = Number(searchParams.get('from'))
    if (from >= file.size) return { status: 416, body: '' }
    const { bytes, size } = await music.read(file.path, from, Number(searchParams.get('length')))
    return { status: 206, body: /** @type {Uint8Array<ArrayBuffer>} */ (bytes), type: file.type, headers: { 'content-range': `bytes ${from}-${from + bytes.length - 1}/${size}` } }
  }
  if (what === 'lyrics') return say(await library.lyrics(id))
  if (what === 'cover') return picture(await library.cover(id))
  if (what === 'disc-art') return picture(await library.discArt(id, searchParams.get('disc') === '2' ? 2 : 1))
  if (what === 'card') return say({ free: null })
  if (what !== 'library') return { status: 404, body: '{"error":"not found"}' }
  const how = body ? JSON.parse(body) : {}
  if (id === 'find') return say(await library.find())
  if (id === 'folders') await library.setFolders(how.folders, how.recovered === true)
  else if (id === 'refresh') void library.refresh()
  else if (id === 'online') await library.setOnline(how.on === true)
  else if (id === 'connected') library.connected()
  else if (id === 'keep') await library.settle()
  else if (id) return { status: 404, body: '{"error":"not found"}' }
  library.first(how.first)
  return say(library.status())
})
