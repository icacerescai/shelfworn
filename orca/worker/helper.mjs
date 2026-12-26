// SPDX-License-Identifier: GPL-3.0-or-later
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { lstat, readdir, realpath } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { artworkUrl, controlResults, isNativeRevision, objectWith, validateState } from './contract.mjs'

const executableName = 'Shelfworn.Media.exe'
const maxLine = 600 * 1024
const decoder = new TextDecoder('utf-8', { fatal: true })
/** @param {string} code */
const staticError = code => Object.assign(new Error(code), { code })

/** @param {string} file @param {AbortSignal} [signal] */
async function digest(file, signal) {
  const hash = createHash('sha256')
  for await (const block of createReadStream(file, { signal })) hash.update(block)
  return hash.digest('hex')
}

// The generated module pins every executable/runtime file in the reviewed build.
/** @param {string} directory @param {Record<string, string>} expected @param {AbortSignal} [signal] */
export async function verifiedExecutable(directory, expected, signal) {
  if (!objectWith(expected, Object.keys(expected)) || !Object.hasOwn(expected, executableName)) throw staticError('unavailable')
  const checkedDir = await realpath(directory)
  if (checkedDir.toLowerCase() !== directory.toLowerCase()) throw staticError('unavailable')
  const names = await readdir(checkedDir)
  if (names.length !== Object.keys(expected).length) throw staticError('unavailable')
  /** @type {Array<[string, import('node:fs').BigIntStats]>} */
  const stamps = []
  for (const name of names) {
    const runtimeFile = name === executableName || /^[a-zA-Z0-9_.-]+\.(?:dll|deps\.json|runtimeconfig\.json)$/u.test(name)
    if (!runtimeFile || !Object.hasOwn(expected, name) ||
        !/^[a-f0-9]{64}$/u.test(expected[name])) throw staticError('unavailable')
    const file = join(checkedDir, name)
    const before = await lstat(file, { bigint: true })
    if (!before.isFile() || before.isSymbolicLink() || before.size > 128n * 1024n * 1024n ||
        await digest(file, signal) !== expected[name]) throw staticError('unavailable')
    stamps.push([file, before])
  }
  for (const [file, before] of stamps) {
    const after = await lstat(file, { bigint: true })
    if (!after.isFile() || before.ino !== after.ino || before.size !== after.size ||
        before.mtimeNs !== after.mtimeNs || before.ctimeNs !== after.ctimeNs) throw staticError('unavailable')
  }
  signal?.throwIfAborted()
  return join(checkedDir, executableName)
}

/** @param {AbortSignal} signal @param {{ state: (s: any) => void, lost: () => void }} listeners */
export async function launchHelper(signal, listeners) {
  if (process.platform !== 'win32' || process.arch !== 'x64') throw staticError('unavailable')
  const directory = fileURLToPath(new URL('../bin/win-x64', import.meta.url))
  const { default: expected } = await import('./build-identity.mjs')
  const executable = await verifiedExecutable(directory, expected, signal)
  /** @type {Record<string, string | undefined>} */
  const env = { DOTNET_EnableDiagnostics: '0' }
  for (const [key, value] of Object.entries(process.env)) {
    if (/^(systemroot|windir)$/iu.test(key)) env[key] = value
  }
  const child = spawn(executable, [], {
    cwd: directory, env, shell: false, windowsHide: true, stdio: ['pipe', 'pipe', 'ignore']
  })
  return connectHelper(child, listeners)
}

/** @param {any} child @param {{ state: (s: any) => void, lost: () => void }} listeners */
export function connectHelper(child, { state, lost }) {
  let closed = false
  let ended = false
  /** @type {Promise<void> | undefined} */
  let closePromise
  let nextId = 0
  const frame = Buffer.allocUnsafe(maxLine)
  let pendingBytes = 0
  /** @type {Map<number, { finish: (error: Error | null, result?: any) => void, method: string, revision?: string }>} */
  const pending = new Map()
  const exit = new Promise(resolve => child.once('close', resolve))

  function shutDown() {
    if (closePromise) return closePromise
    closed = true
    for (const request of pending.values()) request.finish(staticError('unavailable'))
    pendingBytes = 0
    child.stdout.off('data', read)
    child.stdout.resume()
    child.stdin.end()
    const kill = setTimeout(() => {
      if (!ended && child.pid !== undefined) child.kill()
    }, 300)
    kill.unref()
    closePromise = exit.finally(() => clearTimeout(kill))
    return closePromise
  }

  function gone() {
    if (closed) return
    void shutDown()
    lost()
  }

  function onClose() {
    ended = true
    gone()
    child.off('error', gone)
    child.stdin.off('error', gone)
    child.stdout.off('error', gone)
    child.stdout.off('end', gone)
  }

  /** @param {Uint8Array} line */
  function accept(line) {
    const message = JSON.parse(decoder.decode(line))
    if (objectWith(message, ['state']) && validateState(message.state)) {
      state(message.state)
      return
    }
    if (!Number.isSafeInteger(message?.id) || message.id <= 0 || message.id > nextId) throw staticError('unavailable')
    const request = pending.get(message.id)
    if (!request) return // An already-cancelled request.
    if (request.method === 'control') {
      if (!objectWith(message, ['id', 'result']) || !controlResults.has(message.result)) throw staticError('unavailable')
      request.finish(null, message.result)
      return
    }
    if (request.method === 'select') {
      if (objectWith(message, ['id', 'error', 'state']) && message.error === 'unknown_source' && validateState(message.state)) {
        state(message.state)
        request.finish(staticError('unknown_source'))
        return
      }
      if (!objectWith(message, ['id', 'state']) || !validateState(message.state)) throw staticError('unavailable')
      state(message.state)
      request.finish(null, message.state)
      return
    }
    if (!objectWith(message, ['id', 'revision', 'art']) || !isNativeRevision(message.revision) ||
        message.revision !== request.revision) throw staticError('unavailable')
    request.finish(null, artworkUrl(message.art))
  }

  /** @param {Buffer} chunk */
  function read(chunk) {
    try {
      for (let offset = 0; offset < chunk.length;) {
        const newline = chunk.indexOf(10, offset)
        const end = newline === -1 ? chunk.length : newline
        const length = end - offset
        if (pendingBytes + length > maxLine) throw staticError('unavailable')
        chunk.copy(frame, pendingBytes, offset, end)
        pendingBytes += length
        if (newline === -1) return
        const line = frame.subarray(0, pendingBytes)
        pendingBytes = 0
        accept(line)
        if (closed) return
        offset = end + 1
      }
    } catch {
      gone()
    }
  }

  child.on('error', gone)
  child.once('close', onClose)
  child.stdin.on('error', gone)
  child.stdout.on('error', gone)
  child.stdout.on('data', read)
  child.stdout.once('end', gone)

  /** @param {string} method @param {Record<string, any>} input @param {AbortSignal} [signal] */
  function request(method, input, signal) {
    if (closed) return Promise.reject(staticError('unavailable'))
    if (pending.size >= 8) return Promise.reject(staticError('rate_limited'))
    signal?.throwIfAborted()
    const id = ++nextId
    if (id > 2147483647) {
      gone()
      return Promise.reject(staticError('unavailable'))
    }
    return new Promise((resolve, reject) => {
      const cancel = () => finish(staticError('cancelled'))
      const timer = setTimeout(gone, 3000)
      /** @param {Error | null} error @param {any} [result] */
      function finish(error, result) {
        clearTimeout(timer)
        signal?.removeEventListener('abort', cancel)
        pending.delete(id)
        if (error) reject(error)
        else resolve(result)
      }
      pending.set(id, { finish, method, revision: input.revision })
      signal?.addEventListener('abort', cancel, { once: true })
      child.stdin.write(JSON.stringify({ id, method, ...input }) + '\n')
    })
  }

  return { request, close: shutDown }
}
