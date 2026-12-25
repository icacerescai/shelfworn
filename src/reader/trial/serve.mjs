// node src/reader/trial/serve.mjs [port]: gives dist/reader to this PC and to a phone on the same network.
import { readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { networkInterfaces } from 'node:os'
import { extname, join, normalize, resolve, sep } from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'

const TYPES = /** @type {Record<string, string>} */ ({ '.html': 'text/html; charset=utf-8', '.webp': 'image/webp' })
/** @param {string} folder */
export const serve = (folder) => createServer(async (req, res) => {
  const path = decodeURIComponent(new URL(req.url ?? '/', 'http://here').pathname)
  const file = normalize(join(folder, path === '/' ? 'index.html' : path))
  const body = file.startsWith(folder + sep) ? await readFile(file).catch(() => null) : null
  res.writeHead(body ? 200 : 404, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream', 'cache-control': 'no-cache' }).end(body)
})

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = Number(process.argv[2]) || 47910
  serve(fileURLToPath(new URL('../../../dist/reader', import.meta.url))).listen(port, () => {
    for (const { address, family, internal } of Object.values(networkInterfaces()).flatMap((all) => all ?? [])) if (family === 'IPv4') console.log(`${internal ? 'on this PC ' : 'on a phone '} http://${address}:${port}/`)
  })
}
