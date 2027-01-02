// node web/tools/serve.mjs [port]: web/dist as the home server gives it: the same headers, parts of a file, and the small versions.
import { createReadStream } from 'node:fs'
import { stat } from 'node:fs/promises'
import { createServer } from 'node:http'
import { extname, join, normalize, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { rangeOf } from '../../server/app.mjs'

/** Another build can be given, to measure one against the other. */
const DIST = process.env.DIST ? resolve(process.env.DIST) : fileURLToPath(new URL('../dist', import.meta.url))
/** @type {Record<string, string>} */
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.xml': 'application/xml; charset=utf-8', '.woff2': 'font/woff2', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.png': 'image/png', '.ico': 'image/x-icon', '.ogg': 'audio/ogg', '.mp3': 'audio/mpeg', '.txt': 'text/plain; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.wasm': 'application/wasm', '.glb': 'model/gltf-binary', '.json': 'application/json' }
/** What the page needs and nothing else. The same list is in web/README.md, for Caddy. */
export const HEADERS = {
  'content-security-policy': "default-src 'none'; script-src 'self'; worker-src 'self'; connect-src 'self'; img-src 'self' blob:; media-src 'self'; font-src 'self'; style-src 'self'; style-src-attr 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer', 'permissions-policy': 'camera=(), microphone=(), geolocation=(), payment=()', 'cross-origin-opener-policy': 'same-origin'
}

/** A folder with its content in its name: what is in it never changes. */
const LASTING = /^\/mine\/[0-9A-F]{8}\//
const POLICY = HEADERS['content-security-policy']
/** The same policy for each file, but for what a person's own shelf (web/mine/) cannot do without. The same is in web/README.md, for Caddy. @param {string} path */
export function policyFor(path) {
  // The app is in a frame of that page, and of nobody else's.
  if (/^\/((es|ja)\/)?mine\/(index\.html)?$/.test(path)) return `${POLICY}; frame-src 'self'`
  if (/^\/mine\/[0-9A-F]{8}\/app\.html$/.test(path)) return POLICY.replace("frame-ancestors 'none'", "frame-ancestors 'self'")
  // Two workers open what is packed (CBR, CB7) and the pictures of a PDF with a program in WebAssembly, from this same place.
  if (/^\/mine\/[0-9A-F]{8}\/(library\.js|vendor\/pdfjs\/build\/pdf\.worker\.min\.mjs)$/.test(path)) return POLICY.replace("script-src 'self'", "script-src 'self' 'wasm-unsafe-eval'")
  return POLICY
}

/** @param {(path: string, bytes: number) => void} [gave] told what was sent, as small as it went @param {(path: string) => Promise<boolean | void> | boolean | void} [gate] optional hold/fail hook for checks */
export const serve = (gave, gate) => createServer(async (req, res) => {
  let path
  try {
    path = decodeURIComponent(new URL(req.url ?? '/', 'http://here').pathname)
  } catch {
    res.writeHead(400, HEADERS).end()
    return
  }
  if (gate && (await gate(path)) === false) {
    res.writeHead(503, { ...HEADERS, 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-cache' }).end('unavailable')
    return
  }
  const file = normalize(join(DIST, path.endsWith('/') ? `${path}index.html` : path))
  const info = file.startsWith(DIST + sep) ? await stat(file).catch(() => null) : null
  if (!info?.isFile()) {
    res.writeHead(404, { ...HEADERS, 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-cache' })
    return void createReadStream(join(DIST, '404.html')).on('error', () => res.end()).pipe(res)
  }
  const small = !req.headers.range && /\bbr\b/.test(String(req.headers['accept-encoding'])) && (await stat(`${file}.br`).catch(() => null))
  const size = small ? small.size : info.size
  const range = rangeOf(req.headers.range, size)
  if (!range) return void res.writeHead(416, HEADERS).end()
  res.writeHead(req.headers.range ? 206 : 200, {
    ...HEADERS, 'content-security-policy': policyFor(path), 'content-type': TYPES[extname(file)] ?? 'application/octet-stream', 'content-length': range.to - range.from + 1, 'accept-ranges': 'bytes', 'cache-control': LASTING.test(path) ? 'public, max-age=31536000, immutable' : 'no-cache',
    ...(small ? { 'content-encoding': 'br' } : {}), ...(req.headers.range ? { 'content-range': `bytes ${range.from}-${range.to}/${size}` } : {})
  })
  gave?.(path, range.to - range.from + 1)
  createReadStream(small ? `${file}.br` : file, { start: range.from, end: range.to }).pipe(res)
})

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const port = Number(process.argv[2]) || 47900
  serve().listen(port, '127.0.0.1', () => console.log(`http://127.0.0.1:${port}/`))
}
