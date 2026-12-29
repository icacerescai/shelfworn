// The page, the albums, their covers and the DJ, on 127.0.0.1 only.
import { createHash, timingSafeEqual } from 'node:crypto'
import { createServer } from 'node:http'
import { createReadStream } from 'node:fs'
import { readFile, stat } from 'node:fs/promises'
import { pipeline } from 'node:stream/promises'
import { promisify } from 'node:util'
import { brotliCompress, gzip } from 'node:zlib'
import { release, version as system } from 'node:os'
import { extname, join, normalize, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { freeOnCard } from './card.mjs'
import { askDj, djCall } from './dj.mjs'
import { createKeep, createTurns } from './limits.mjs'
import { distribution } from './linux.mjs'
import { browseAllowed, browseFolders, farEnd } from './library/scan.mjs'

const ROOT = fileURLToPath(new URL('..', import.meta.url))
const MOUNTS = { '/src/': 'src', '/vendor/three/': 'node_modules/three', '/vendor/pdfjs/': 'node_modules/pdfjs-dist', '/': 'public' }
/** @type {Record<string, string>} */
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.glb': 'model/gltf-binary', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.mp3': 'audio/mpeg', '.wasm': 'application/wasm' }

/** What a report of a problem says of this PC: no name of it, nor of anybody. */
const ABOUT = { version: JSON.parse(await readFile(join(ROOT, 'package.json'), 'utf8')).version, ...(process.platform === 'linux' ? { linux: `${await distribution()} ${release()} ${process.env.XDG_SESSION_TYPE ?? ''}` } : { windows: `${system()} ${release()}` }) }
/** All there is for the page outside, besides its own files: orders to AIMP, the music's folders, this PC's card and whatever comes later are not. */
const OUTSIDE = /^\/api\/(albums$|config$|(cover|disc-art|tracks|lyrics|audio)\/)/
/** The one script written in the page itself says where three.js is: it is let in by what it says. */
const WRITTEN = [...(await readFile(join(ROOT, 'public', 'index.html'), 'utf8')).matchAll(/<script(?![^>]*\ssrc=)[^>]*>([^]*?)<\/script>/g)].map(([, text]) => `'sha256-${createHash('sha256').update(text).digest('base64')}'`)
/** What the page may load, run and ask: only this server's, and what it makes itself (`blob:`). A worker goes by what comes with its own file. */
const POLICY = [
  "default-src 'none'", `script-src ${["'self'", "'wasm-unsafe-eval'", ...WRITTEN].join(' ')}`, "style-src 'self'", "style-src-attr 'unsafe-inline'", "img-src 'self' blob:", "font-src 'self'", "connect-src 'self' blob:", "media-src blob:",
  "base-uri 'none'", "form-action 'none'", "frame-ancestors 'none'"
].join('; ')
/** Part of every file's tag: a browser told that its copy is still good goes on with the policy it came with. */
const RULES = createHash('sha1').update(POLICY).digest('hex').slice(0, 8)
/** What opens the PC's folders or gives orders to AIMP: never without the page's own word for it. */
const OURS = /^\/api\/(library|dj|comics)(\/|$)/
/** Where the program's window shows the key that the server gave it. */
export const KEY = 'x-shelfworn-key'
const same = (/** @type {string} */ a, /** @type {string} */ b) => {
  const [x, y] = [Buffer.from(a), Buffer.from(b)]
  return x.length === y.length && timingSafeEqual(x, y)
}
const TOO_LARGE = Symbol('too_large')
/** What a proxy says of whom it brings. `tailscale serve` always does, and nobody who comes through it can take it away. */
const BROUGHT = ['forwarded', 'x-forwarded-for', 'x-forwarded-host']
/** The sides a cover is made smaller to for the page outside, in pixels. */
const SIZES = ['512', '1024']
const WEEK = 'private, max-age=604800'
const KEPT = 64 << 20 // bytes of small covers and squeezed files
const SLOW = 30000 // milliseconds without taking a byte of a cover
const squeeze = { br: promisify(brotliCompress), gzip: promisify(gzip) }

/**
 * `count` albums that show the collection's breadth: the first of every artist, then the second,
 * and so on, kept in the library's own order (artist, then year).
 * @template {{ artist: string }} T
 * @param {T[]} albums
 * @param {number} count
 * @returns {T[]}
 */
export function pick(albums, count) {
  /** @type {Map<string, number>} */
  const seen = new Map()
  const ranked = albums.map((album, order) => {
    const round = seen.get(album.artist) ?? 0
    seen.set(album.artist, round + 1)
    return { album, order, round }
  })
  return ranked
    .sort((a, b) => a.round - b.round || a.order - b.order)
    .slice(0, count)
    .sort((a, b) => a.order - b.order)
    .map((x) => x.album)
}

/** The file a URL path names, or null when it would leave its folder. @param {string} path */
export function fileFor(path, root = ROOT) {
  const mount = Object.keys(MOUNTS).find((m) => path.startsWith(m)) ?? '/'
  const base = join(root, MOUNTS[/** @type {keyof typeof MOUNTS} */ (mount)])
  const file = normalize(join(base, path === '/' ? 'index.html' : path.slice(mount.length)))
  return file.startsWith(base + sep) ? file : null
}

/** The bytes a Range header asks for out of `size`, or null when it makes no sense. @param {string | undefined} range @param {number} size */
export function rangeOf(range, size) {
  if (size <= 0) return null
  if (range === undefined) return { from: 0, to: size - 1 }
  const [, a, b] = /^bytes=(\d*)-(\d*)$/.exec(range) ?? []
  if (!a && !b) return null
  const from = a ? Number(a) : Math.max(0, size - Number(b))
  const to = a && b ? Math.min(Number(b), size - 1) : size - 1
  return from <= to && from < size ? { from, to } : null
}

/**
 * @typedef {import('./library/library.mjs').Library} Library
 * @param {Pick<Library, 'albums' | 'cover'> & { tracks: (albumId: string) => { id: string, title: string, seconds: number }[],
 *   discArt?: Library['discArt'],
 *   coverSource?: (id: string, discArt: boolean) => string,
 *   coverReadRecovered?: () => void,
 *   lyrics?: (id: string) => Promise<import('./library/lyrics.mjs').Lyrics | null>,
 *   audio: (id: string) => Promise<{ path: string, size: number, missing: string | null, type?: string } | null> }} collection
 * @param {object} [options]
 * @param {typeof askDj} [options.ask] @param {string} [options.output] @param {typeof freeOnCard} [options.card] @param {(open: number) => void} [options.onWindows]
 * @param {string} [options.outside] this server is the one for outside: it answers only to this name, and only to look and listen. Anyone can write any name on what they send, so who is at this PC is told by the port, never by the name
 * @param {string} [options.key] who does not show it gets nothing: another person of this same PC can write any name too
 * @param {(bytes: Buffer, side: number) => Promise<{ bytes: Buffer, type: string }>} [options.shrink]
 * @param {number} [options.coverTimeout] maximum wait for a cover read
 * @param {number} [options.pageTimeout] maximum wait for a page of a comic with nothing going on
 * @param {typeof browseFolders} [options.folderBrowser] @param {typeof farEnd} [options.folderTarget]
 * @param {Pick<Library, 'status' | 'find' | 'refresh' | 'setFolders' | 'setOnline'> & Partial<Pick<Library, 'first' | 'connected'>>} [options.library] @param {Pick<import('./library/comics/shelf.mjs').Comics, 'volumes' | 'status' | 'refresh' | 'setFolders' | 'glance' | 'page'> & Partial<Pick<import('./library/comics/shelf.mjs').Comics, 'setKind' | 'readRange' | 'bookMeta' | 'bookChapter' | 'bookResource' | 'progress'>>} [options.comics] the person's comics and manga @param {(title: string) => Promise<string | null>} [options.choose] Windows' window to choose a folder
 */
export function createApp(collection, { ask = askDj, output = 'direct', card = freeOnCard, onWindows = () => {}, outside = '', key = '', shrink, library, comics, choose = async () => null, coverTimeout = SLOW, pageTimeout = SLOW * 2, folderBrowser = browseFolders, folderTarget = farEnd } = {}) {
  let windows = 0
  const away = outside !== ''
  /** Squeezed files and small covers, as they were sent. */
  const once = createKeep(KEPT, (made) => (made?.bytes ?? made)?.length ?? 0)
  const turns = createTurns(4, 400)
  const pages = createTurns(4, 100)
  const stalled = new Set()
  /** @type {Map<string, number>} */
  const pending = new Map()
  let readingCount = 0
  /** @type {string[]} */
  let browseOffered = []
  return createServer(async (req, res) => {
    const send = (/** @type {number} */ status, /** @type {any} */ body, type = 'application/json; charset=utf-8', cache = 'no-store') => {
      res.writeHead(status, { 'content-type': type, 'cache-control': cache, 'x-content-type-options': 'nosniff' })
      res.end(type.startsWith('application/json') ? JSON.stringify(body) : body)
    }
    try {
      // Only this server's own page, at the port it is really at: no other site, no other name that resolves
      // here, and nobody brought from outside, who could write this PC's name on all they send.
      const host = req.headers.host ?? ''
      const origin = req.headers.origin
      const port = req.socket.localPort
      const here = [`127.0.0.1:${port}`, `localhost:${port}`].includes(host) && !BROUGHT.some((name) => name in req.headers)
      if (!(away ? host === outside : here) || (origin !== undefined && origin !== `${away ? 'https' : 'http'}://${host}`)) return send(403, { error: 'forbidden' })
      if (key && !same(String(req.headers[KEY] ?? ''), key)) return send(403, { error: 'forbidden' })
      const url = new URL(req.url ?? '/', `http://${host}`)
      const path = decodeURIComponent(url.pathname)
      // The browser itself says when it is another site that asks, also where there is no origin. A link to the page is let in.
      const from = req.headers['sec-fetch-site'] ?? 'same-origin'
      if (!['same-origin', 'none'].includes(String(from)) && !(path === '/' && req.headers['sec-fetch-mode'] === 'navigate')) return send(403, { error: 'forbidden' })

      if (away && path.startsWith('/api/') && !OUTSIDE.test(path)) return send(403, { error: 'only_here' })
      // A browser says whose page asks with every POST, and not with a GET: so all of these are asked for by POST.
      if (OURS.test(path) && origin === undefined) return send(403, { error: 'forbidden' })
      /** Over a telephone's connection every byte counts. @param {Buffer | string} body @param {string} type @param {string} tag what it is, and which version */
      const squeezed = async (body, type, tag, more = {}) => {
        const how = away ? /** @type {const} */ (['br', 'gzip']).find((h) => new RegExp(`\\b${h}\\b`).test(String(req.headers['accept-encoding']))) : undefined
        const bytes = how ? await once(`${how} ${tag}`, () => squeeze[how](body)) : body
        res.writeHead(200, { 'content-type': type, 'cache-control': 'no-cache', etag: `"${tag}"`, 'x-content-type-options': 'nosniff', ...more, ...(how ? { 'content-encoding': how, vary: 'accept-encoding' } : {}) })
        res.end(bytes)
      }

      /** What was sent with it, or `TOO_LARGE` when it is too much. @param {number} most */
      const sent = async (most) => {
        /** @type {Buffer[]} */
        const chunks = []
        let total = 0
        for await (const chunk of req) {
          const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
          if ((total += buf.length) > most) return TOO_LARGE
          chunks.push(buf)
        }
        const text = Buffer.concat(chunks).toString('utf8')
        if (!text) return {}
        const parsed = JSON.parse(text)
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new SyntaxError('object expected')
        return parsed
      }
      if (/^\/api\/library(\/|$)/.test(path)) {
        if (!library) return send(404, { error: 'not found' })
        if (req.method !== 'POST') return send(405, { error: 'POST only' })
        const body = await sent(65536)
        if (body === TOO_LARGE) return send(413, { error: 'too large' })
        if (path === '/api/library/find') return send(200, await library.find())
        if (path === '/api/library/browse') {
          const where = String(body.path ?? '').slice(0, 1000)
          const chosen = Array.isArray(body.selected) ? body.selected.filter((/** @type {any} */ p) => typeof p === 'string' && p.length < 1000).slice(0, 32) : []
          const selected = [...chosen, ...library.status().folders.map((f) => f.path).filter((p) => typeof p === 'string')]
          const destination = where ? await folderTarget(where) : null
          if (!browseAllowed(where, destination, selected, browseOffered)) return send(200, { error: 'not found' })
          const got = await folderBrowser(where).catch(() => null)
          if (!got) return send(200, { error: 'not found' })
          browseOffered = [got.parent ?? '', ...got.folders.map((f) => f.path)]
          return send(200, got)
        }
        if (path === '/api/library/choose') return send(200, { path: await choose(String(body.title ?? '').slice(0, 200)) })
        if (path === '/api/library/folders') await library.setFolders(body.folders, body.recovered === true)
        else if (path === '/api/library/refresh') void library.refresh()
        else if (path === '/api/library/online') await library.setOnline(body.on === true)
        else if (path === '/api/library/connected') library.connected?.()
        else if (path !== '/api/library') return send(404, { error: 'not found' })
        library.first?.(body.first)
        return send(200, library.status())
      }
      if (/^\/api\/comics(\/|$)/.test(path)) {
        if (!comics) return send(404, { error: 'not found' })
        if (req.method !== 'POST') return send(405, { error: 'POST only' })
        const body = await sent(65536)
        if (body === TOO_LARGE) return send(413, { error: 'too large' })
        if (path === '/api/comics/folders') await comics.setFolders(body.folders, body.recovered === true)
        else if (path === '/api/comics/kind') {
          if (!comics.setKind || !(await comics.setKind(body.id, body.kind))) return send(400, { error: 'invalid kind' })
        }
        else if (path === '/api/comics/refresh') void comics.refresh()
        else if (path === '/api/comics') comics.glance()
        else return send(404, { error: 'not found' })
        return send(200, { ...comics.status(), ...(body.version === comics.status().version ? {} : { shelf: comics.volumes }) })
      }
      if (path.startsWith('/api/dj/')) {
        if (req.method !== 'POST') return send(405, { error: 'POST only' })
        const body = await sent(4096)
        if (body === TOO_LARGE) return send(413, { error: 'too large' })
        const call = djCall(path.slice('/api/dj/'.length), body)
        if (!call) return send(400, { error: { code: 'not_allowed' } })
        const out = await ask(call)
        return send(out.status, out.body)
      }
      if (req.method !== 'GET') return send(405, { error: 'GET only' })
      if (path === '/api/alive') {
        // Held open for as long as the window is: how the server knows it can stop.
        res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store' })
        res.write(': here\n\n')
        onWindows(++windows)
        res.on('close', () => onWindows(--windows))
        return
      }
      if (path === '/api/albums') {
        const n = url.searchParams.get('n')
        const text = JSON.stringify(Number(n) > 0 ? pick(collection.albums, Number(n)) : collection.albums)
        return await squeezed(text, 'application/json; charset=utf-8', `albums-${createHash('sha1').update(text).digest('hex').slice(0, 16)}`)
      }
      if (path.startsWith('/api/cover/') || path.startsWith('/api/disc-art/')) {
        const medium = path.startsWith('/api/disc-art/')
        const id = path.slice(medium ? '/api/disc-art/'.length : '/api/cover/'.length)
        const size = url.searchParams.get('size')
        if (size && !(shrink && SIZES.includes(size))) return send(400, { error: 'no such size' })
        // Each can be large, and stays in memory until it has been taken. Who leaves before does not stop its
        // reading: its turn is over when both are.
        const done = await turns.take()
        if (!done) return send(503, { error: 'busy' })
        if (res.destroyed) return done()
        const source = collection.coverSource?.(id, medium) ?? id
        if (stalled.has(source) || readingCount >= 16) {
          done()
          return send(503, { error: 'cover unavailable' })
        }
        const taken = new Promise((resolve) => res.on('close', resolve).setTimeout(coverTimeout + SLOW, () => void res.destroy()))
        // The second disc of a case of two has its own: `?disc=2`.
        const disc = url.searchParams.get('disc') === '2' ? 2 : 1
        const read = () => medium ? collection.discArt?.(id, disc) ?? Promise.resolve(null) : collection.cover(id)
        readingCount++
        pending.set(source, (pending.get(source) ?? 0) + 1)
        const reading = Promise.resolve().then(() => size && shrink ? once(`${medium ? `medium ${disc} ` : ''}${size} ${id}`, async () => {
          const whole = await read()
          return whole && shrink(whole.bytes, Number(size))
        }) : read()).finally(() => {
          readingCount--
          const left = (pending.get(source) ?? 1) - 1
          if (left) pending.set(source, left)
          else {
            pending.delete(source)
            if (stalled.delete(source)) collection.coverReadRecovered?.()
          }
        })
        /** @type {ReturnType<typeof setTimeout> | undefined} */
        let timer
        const bounded = Promise.race([reading, /** @type {Promise<undefined>} */ (new Promise((resolve) => { timer = setTimeout(() => resolve(undefined), coverTimeout) }))]).finally(() => clearTimeout(timer))
        void Promise.allSettled([bounded, taken]).then(done)
        const cover = await bounded
        if (cover === undefined) {
          if (pending.has(source)) stalled.add(source)
          return send(504, { error: 'cover timed out' })
        }
        return cover ? send(200, cover.bytes, cover.type, size ? WEEK : 'private, max-age=3600') : send(404, { error: 'no cover' })
      }
      if (path.startsWith('/api/book/')) {
        const [, , , id, kind = '', ...rest] = path.split('/')
        if (!comics || !id) return send(404, { error: 'not found' })
        const done = await pages.take()
        if (!done) return send(503, { error: 'busy' })
        res.on('close', done).setTimeout(SLOW * 2, () => void res.destroy())
        if (res.destroyed) return done()
        if (kind === 'meta' && comics.bookMeta) {
          const meta = await comics.bookMeta(id).catch(() => null)
          return meta ? send(200, meta) : send(404, { error: 'not found' })
        }
        if (kind === 'chapter' && comics.bookChapter && /^\d{1,5}$/.test(rest[0] ?? '')) {
          const ch = await comics.bookChapter(id, Number(rest[0])).catch(() => null)
          return ch ? send(200, ch) : send(404, { error: 'not found' })
        }
        if (kind === 'res' && comics.bookResource && rest.length) {
          const href = rest.join('/')
          const asset = await comics.bookResource(id, href).catch(() => null)
          return asset ? send(200, asset.bytes, asset.type) : send(404, { error: 'not found' })
        }
        return send(404, { error: 'not found' })
      }
      if (path.startsWith('/api/comic-progress/')) {
        const id = path.slice('/api/comic-progress/'.length)
        if (!comics?.progress || !id || id.includes('/')) return send(404, { error: 'not found' })
        return send(200, comics.progress(id))
      }
      if (path.startsWith('/api/comic-range/')) {
        const id = path.slice('/api/comic-range/'.length)
        const from = Number(url.searchParams.get('from') ?? '0')
        const length = Number(url.searchParams.get('length') ?? '0')
        if (!comics?.readRange || !id || id.includes('/')) return send(404, { error: 'not found' })
        const done = await pages.take()
        if (!done) return send(503, { error: 'busy' })
        res.on('close', done).setTimeout(SLOW * 2, () => void res.destroy())
        if (res.destroyed) return done()
        const chunk = await comics.readRange(id, from, length).catch(() => null)
        if (!chunk) return send(404, { error: 'not found' })
        res.writeHead(200, { 'content-type': 'application/octet-stream', 'x-size': String(chunk.size), 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' })
        return void res.end(chunk.bytes)
      }
      if (path.startsWith('/api/comic/')) {
        const [, , , id, n = ''] = path.split('/')
        if (!comics || !/^\d{1,5}$/.test(n)) return send(404, { error: 'not found' })
        const done = await pages.take()
        if (!done) return send(503, { error: 'busy' })
        // It stays in memory until it was taken, and nobody can hold on to it for ever.
        let steps = -1
        res.on('close', done).setTimeout(pageTimeout, () => {
          const now = comics.progress?.(id)
          if (!now?.busy || now.steps === steps) return void res.destroy()
          steps = now.steps
          res.setTimeout(pageTimeout)
        })
        if (res.destroyed) return done()
        // A page that cannot be read is said by its number, and the rest of the volume is read.
        const page = await comics.page(id, Number(n)).catch((/** @type {{ code?: string }} */ { code }) => ({ code: code ?? 'failed' }))
        if (!page) return send(404, { error: 'not found' })
        return 'bytes' in page ? send(200, page.bytes, page.type) : send(422, { error: page.code })
      }
      if (path === '/api/card') return send(200, { free: await card() })
      if (path === '/api/config') return send(200, away ? { output: 'direct', away, library: false, comics: false, lyrics: Boolean(collection.lyrics) } : { output, away, library: Boolean(library), comics: Boolean(comics), lyrics: Boolean(collection.lyrics), about: ABOUT })
      if (path.startsWith('/api/tracks/')) return send(200, collection.tracks(path.slice('/api/tracks/'.length)))
      if (path.startsWith('/api/lyrics/')) return send(200, (await collection.lyrics?.(path.slice('/api/lyrics/'.length))) ?? null)
      if (path.startsWith('/api/audio/')) {
        const track = await collection.audio(path.slice('/api/audio/'.length))
        if (!track) return send(404, { error: 'file_gone' })
        if (track.missing) return send(409, { error: track.missing })
        const range = rangeOf(req.headers.range, track.size)
        if (!range) {
          res.writeHead(416, { 'content-range': `bytes */${track.size}` }).end()
          return
        }
        res.writeHead(req.headers.range ? 206 : 200, {
          'content-type': track.type ?? 'audio/flac', 'content-length': range.to - range.from + 1, 'accept-ranges': 'bytes', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff',
          ...(req.headers.range ? { 'content-range': `bytes ${range.from}-${range.to}/${track.size}` } : {})
        })
        // A listener that leaves half way is not a fault.
        await pipeline(createReadStream(track.path, { start: range.from, end: range.to }), res).catch(() => {})
        return
      }
      const file = fileFor(path)
      const info = file ? await stat(file).catch(() => null) : null
      if (!file || !info?.isFile()) return send(404, { error: 'not found' })
      const tag = `${path} ${info.size} ${Math.round(info.mtimeMs)} ${RULES}`.replace(/[^\x21\x23-\x7e]/g, '_')
      if (req.headers['if-none-match']?.includes(`"${tag}"`)) return res.writeHead(304, { 'cache-control': 'no-cache', etag: `"${tag}"` }).end()
      return await squeezed(await readFile(file), TYPES[extname(file)] ?? 'application/octet-stream', tag, { 'content-security-policy': POLICY })
    } catch (error) {
      if (!(error instanceof SyntaxError || error instanceof URIError)) console.error(error)
      if (!res.headersSent) send(error instanceof SyntaxError || error instanceof URIError ? 400 : 500, { error: 'failed' })
      else if (!res.writableEnded) res.destroy()
    }
  })
}
