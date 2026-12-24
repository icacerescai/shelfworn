// A worker: the PC's own library over the telephone's folders, and what the PC's server answers about it.
import { createLrclib } from '../../server/library/lrclib.mjs'
import { openLibrary } from '../../server/library/library.mjs'
import { createOnline } from '../../server/library/online.mjs'
import { safeImage } from './image-limits.js'
import { serve } from './calls.js'
import { DATA, trouble, use } from './node/fs-promises.js'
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
use({
  store: store('shelfworn'),
  music: {
    list: async (path) => (await (await native('list', { path })).json()).entries,
    stat: async (path) => (await native('stat', { path })).json(),
    async read(path, from, length) {
      const res = await native('file', { path, from, length })
      return { bytes: new Uint8Array(await res.arrayBuffer()), size: Number(res.headers.get('x-size')) }
    }
  }
})

/** The way out to the internet, which the Android half goes: what it brings, as `fetch` would have. @type {typeof fetch} */
const out = async (url, { headers, signal } = {}) => {
  const { accept = '' } = /** @type {Record<string, string>} */ (headers ?? {})
  const res = await fetch(`/native/ask?${new URLSearchParams({ url: String(url), accept: accept.startsWith('image/') ? 'image' : 'json' })}`, { signal })
  if (!res.ok) throw new Error('no connection')
  const status = Number(res.headers.get('x-status'))
  const said = ['location', 'retry-after'].flatMap((name) => /** @type {[string, string][]} */ (res.headers.has(`x-${name}`) ? [[name, res.headers.get(`x-${name}`)]] : []))
  const bare = status < 200 || status === 204 || (status >= 300 && status < 400)
  if (bare) await res.body?.cancel()
  return new Response(bare ? null : res.body, { status: Math.max(200, status), headers: said })
}

/** The formats this telephone can play. */
const plays = new Set(new URLSearchParams(location.search).get('formats')?.split(','))
const opening = openLibrary({ data: DATA, find: async () => [] }).then((library) => {
  void library.refresh().catch(console.error)
  library.watch()
  library.complete(createOnline({ get: out }))
  library.useLyrics(createLrclib({ get: out }))
  return library
})
/** @typedef {Awaited<typeof opening>} Library */
let coverRefreshing = false

/** A disc's tracks. The PC plays some formats that a telephone may not. @param {Library} library @param {string} id */
const tracksOf = (library, id) => library.tracks(id).map((t) => (t.trouble || plays.has(t.codec) ? t : { ...t, trouble: 'format' }))
/** @param {{ bytes: Uint8Array, type: string } | null} image */
const picture = (image) => (image && safeImage(image.bytes) ? { body: new Blob([/** @type {Uint8Array<ArrayBuffer>} */ (image.bytes)], { type: image.type }) } : { status: 404, body: '{"error":"no cover"}' })

serve(async ({ url, body }) => {
  const library = await opening
  const { pathname, searchParams } = new URL(url, location.origin)
  const [, , what, id = ''] = pathname.split('/')
  const say = (/** @type {unknown} */ answer) => ({ body: JSON.stringify(answer) })
  if (what === 'albums') return say(library.albums)
  if (what === 'tracks') return say(tracksOf(library, id))
  if (what === 'songs') {
    // Where each lies too, for the player: and one whose file went says so before it is tried.
    return say(await Promise.all(tracksOf(library, id).map(async (t) => {
      const file = await library.audio(t.id)
      return { ...t, path: file?.path, trouble: t.trouble ?? file?.missing ?? null }
    })))
  }
  if (what === 'lyrics') return say(await library.lyrics(id))
  if (what === 'cover') {
    const requested = searchParams.get('size')
    const size = requested === '512' ? 512 : 1024
    const from = await library.coverLocation(id)
    // Small originals cost less to read as they are than to make and keep a second copy.
    if (from && from.length > 128 * 1024 && from.length <= 8 * 1024 * 1024) {
      const query = new URLSearchParams(Object.entries({ ...from, size }).map(([key, value]) => [key, String(value)]))
      const reduced = await fetch(`/native/cover?${query}`).catch(() => null)
      if (reduced?.ok) return { body: await reduced.blob() }
      if (reduced?.status === 409) {
        if (!coverRefreshing) {
          coverRefreshing = true
          void library.refresh().catch(console.error).finally(() => { coverRefreshing = false })
        }
        return picture(null)
      }
    }
    return picture(await library.cover(id))
  }
  if (what === 'disc-art') return picture(await library.discArt(id, searchParams.get('disc') === '2' ? 2 : 1))
  if (what === 'card') return say({ free: null })
  if (what !== 'library') return { status: 404, body: '{"error":"not found"}' }
  const how = body ? JSON.parse(body) : {}
  if (id === 'find') return say(await library.find())
  if (id === 'folders') await library.setFolders(how.folders)
  else if (id === 'refresh') void library.refresh()
  else if (id === 'online') await library.setOnline(how.on === true)
  else if (id) return { status: 404, body: '{"error":"not found"}' }
  return say(library.status())
})
