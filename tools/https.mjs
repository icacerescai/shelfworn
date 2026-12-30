// Stands in for what brings a telephone to the PC: HTTPS on one side, the server's own HTTP on the
// other, and the name it was called by kept. Its certificate is made for the occasion (with openssl,
// which comes with Git) and thrown away.
import './own-folder.mjs'
import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { request } from 'node:http'
import { createHash, X509Certificate } from 'node:crypto'
import { createServer } from 'node:https'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

/**
 * `key`: the certificate's, by which a browser can be told to trust it; `carried`: bytes by the first words of their path; `refused`: what was not given; `lost`: while true, no connection lives.
 * @typedef {{ port: number, key: string, carried: Map<string, number>, refused: string[], lose: (lost: boolean) => void, stop: () => void }} Way
 */
/** @param {string} name @param {number} to the server's port @returns {Promise<Way>} */
export async function bringHere(name, to) {
  const dir = await mkdtemp(join(tmpdir(), 'cds-3d-https-'))
  const git = 'C:/Program Files/Git/mingw64/bin/openssl.exe'
  execFileSync(existsSync(git) ? git : 'openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1', '-subj', `/CN=${name}`, '-keyout', join(dir, 'key'), '-out', join(dir, 'cert')], { stdio: 'ignore', windowsHide: true, env: { ...process.env, MSYS_NO_PATHCONV: '1' } })
  const [key, cert] = await Promise.all([readFile(join(dir, 'key')), readFile(join(dir, 'cert'))])
  await rm(dir, { recursive: true, force: true })
  /** @type {Way['carried']} */
  const carried = new Map()
  /** @type {string[]} */
  const refused = []
  let lost = false
  const server = createServer({ key, cert }, (req, res) => {
    if (lost) return void req.socket.destroy()
    const kind = (req.url ?? '').split('?')[0].replace(/^\/(api\/[a-z]+|[a-z]+).*$/, '$1')
    const on = request({ host: '127.0.0.1', port: to, path: req.url, method: req.method, headers: req.headers }, (from) => {
      if ((from.statusCode ?? 502) >= 400) refused.push(`${from.statusCode} ${kind}`)
      res.writeHead(from.statusCode ?? 502, from.headers)
      from.on('data', (part) => carried.set(kind, (carried.get(kind) ?? 0) + part.length))
      from.pipe(res)
    })
    on.on('error', () => res.destroy())
    res.on('close', () => on.destroy())
    req.pipe(on)
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(null)))
  return {
    port: /** @type {import('node:net').AddressInfo} */ (server.address()).port,
    key: createHash('sha256').update(new X509Certificate(cert).publicKey.export({ type: 'spki', format: 'der' })).digest('base64'),
    carried,
    refused,
    lose(now) {
      lost = now
      if (lost) server.closeAllConnections()
    },
    stop() {
      server.close()
      server.closeAllConnections()
    }
  }
}
