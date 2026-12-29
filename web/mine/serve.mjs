// node web/mine/serve.mjs [port]: the trial, on this PC alone, with the rules a browser would get from the real server.
import { createReadStream } from 'node:fs'
import { readFile, stat } from 'node:fs/promises'
import { createServer } from 'node:http'
import { extname, join, normalize, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { HEADERS as SITE } from '../tools/serve.mjs'
import { buildMine, DIST } from './build.mjs'
import { addTo, wordOf } from './totals.mjs'

/** @type {Record<string, string>} */
const LINKS = JSON.parse(await readFile(new URL('../data/support.json', import.meta.url), 'utf8')).links
const POLICY = SITE['content-security-policy']
/** The site's policy, word for word, but for what each file cannot do without. @param {string} path */
export function policyFor(path) {
  // The app is in a frame of this same page, and of nobody else's.
  if (path === '/index.html') return `${POLICY}; frame-src 'self'`
  if (path === '/app.html') return POLICY.replace("frame-ancestors 'none'", "frame-ancestors 'self'")
  // Two workers open what is packed (CBR, CB7) and the pictures of a PDF with a program in WebAssembly, from this server.
  if (path === '/library.js' || path === '/vendor/pdfjs/build/pdf.worker.min.mjs') return POLICY.replace("script-src 'self'", "script-src 'self' 'wasm-unsafe-eval'")
  return POLICY
}
/** @type {Record<string, string>} */
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.wasm': 'application/wasm', '.glb': 'model/gltf-binary', '.mp3': 'audio/mpeg' }

/** @param {{ gave?: (path: string, bytes: number) => void, totals?: string }} [how] `gave`: told of what was sent; `totals`: the file of the counts */
export const serveMine = ({ gave, totals = join(DIST, '../mine-totals.json') } = {}) => createServer(async (req, res) => {
  const asked = new URL(req.url ?? '/', 'http://here').pathname
  if (process.env.COUNT === '1') {
    const word = wordOf(String(req.url), req.headers)
    if (word) void addTo(totals, word).catch(console.error)
  }
  const system = /^\/get\/(windows|android)$/.exec(asked)?.[1]
  if (system) return void res.writeHead(302, { ...SITE, location: LINKS[system], 'cache-control': 'no-store' }).end()
  const path = asked === '/' ? '/index.html' : asked
  const file = normalize(join(DIST, path))
  const headers = { ...SITE, 'content-security-policy': policyFor(path), 'content-type': TYPES[extname(file)] ?? 'application/octet-stream', 'cache-control': 'no-cache' }
  const info = file.startsWith(DIST + sep) ? await stat(file).catch(() => null) : null
  if (!info?.isFile()) return void res.writeHead(404, headers).end()
  const tag = `"${info.size}-${info.mtimeMs}"`
  if (req.headers['if-none-match'] === tag) return void res.writeHead(304, { ...headers, etag: tag }).end()
  const small = /\bbr\b/.test(String(req.headers['accept-encoding'])) ? await stat(`${file}.br`).catch(() => null) : null
  const size = (small ?? info).size
  res.writeHead(200, { ...headers, etag: tag, 'content-length': size, ...(small ? { 'content-encoding': 'br' } : {}) })
  gave?.(path, size)
  createReadStream(small ? `${file}.br` : file).pipe(res)
})
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await buildMine()
  const port = Number(process.argv[2]) || 47950
  serveMine().listen(port, '127.0.0.1', () => console.log(`http://127.0.0.1:${port}/`))
}
