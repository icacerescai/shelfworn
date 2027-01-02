/** What the comics tests share: a folder of made-up files, the builders two of them need, and the phone's bundle looking at that folder. */
import { closeSync, openSync, readSync } from 'node:fs'
import { mkdir, mkdtemp, open, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { after } from 'node:test'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { bundleLibrary } from '../../android/web/build.mjs'

/** A temporary folder for one test file, gone when it ends, and `put` to write a file in it. */
export async function tempRoot(/** @type {string} */ name) {
  const root = await mkdtemp(join(tmpdir(), `shelfworn-${name}-`))
  after(() => rm(root, { recursive: true, force: true }))
  return {
    root,
    async put(/** @type {string} */ rel, /** @type {Buffer | string} */ bytes) {
      const path = join(root, rel)
      await mkdir(dirname(path), { recursive: true })
      await writeFile(path, bytes)
      return path
    }
  }
}

/** Starts the app on a port of its own. */
export async function listening(/** @type {import('node:http').Server} */ app) {
  await new Promise((done) => app.listen(0, '127.0.0.1', () => done(null)))
  return {
    base: `http://127.0.0.1:${/** @type {import('node:net').AddressInfo} */ (app.address()).port}`,
    close() {
      app.close()
      app.closeAllConnections()
    }
  }
}

/** The shelf as the phone runs it, bundled to `outfile`. */
export async function phoneBundle(/** @type {string} */ outfile) {
  await bundleLibrary(fileURLToPath(new URL('comics-library.js', import.meta.url)), outfile)
  /** @type {typeof import('./comics-library.js')} */
  const phone = await import(pathToFileURL(outfile).href)
  return phone
}

/** Gives the phone the folder `root` as its music, with nothing kept. `read` counts the bytes it was given. */
export function lookAt(/** @type {typeof import('./comics-library.js')} */ phone, /** @type {string} */ root) {
  const given = { read: 0 }
  const says = async (/** @type {string} */ at) => {
    const s = await stat(join(root, at))
    return { dir: s.isDirectory(), size: s.isDirectory() ? 0 : s.size, mtime: Math.round(s.mtimeMs) }
  }
  phone.use({
    store: { get: async () => undefined, put: async () => {}, move: async () => {}, remove: async () => {} },
    music: {
      stat: says,
      list: async (at) => Promise.all((await readdir(join(root, at))).map(async (name) => ({ name, ...await says(`${at}/${name}`) }))),
      async read(at, from, length) {
        const file = await open(join(root, at))
        try {
          const { bytesRead, buffer } = await file.read(new Uint8Array(length), 0, length, from)
          given.read += bytesRead
          return { bytes: buffer.subarray(0, bytesRead), size: (await file.stat()).size }
        } finally {
          await file.close()
        }
      }
    }
  })
  return given
}

/** What the unpacker needs on the phone: its WASM, and a way to read a file in `root` without waiting. */
export async function unpacksOn(/** @type {typeof import('./comics-library.js')} */ phone, /** @type {string} */ root) {
  const wasm = new Uint8Array(await readFile(new URL('../../server/library/comics/vendor/shelfworn-archive.wasm', import.meta.url)))
  phone.setWasmBinaryLoader(async () => wasm)
  phone.setSyncFileReader((at, from, length) => {
    const file = openSync(join(root, at), 'r')
    try {
      const bytes = Buffer.alloc(length)
      return bytes.subarray(0, readSync(file, bytes, 0, length, from))
    } finally {
      closeSync(file)
    }
  })
}

/** The 512 bytes before a file in a POSIX tar. @param {string | Buffer} name its first 100 bytes @param {number} size @param {{ type?: string, corruptChecksum?: boolean }} [opts] */
export function tarHead(name, size, { type = '0', corruptChecksum = false } = {}) {
  const head = Buffer.alloc(512)
  Buffer.from(name).copy(head, 0, 0, 100)
  head.write('0000644\0', 100)
  head.write(`${size.toString(8).padStart(11, '0')}\0`, 124)
  head.write(type, 156)
  head.write('ustar\0', 257)
  head.write('00', 263)
  head.fill(' ', 148, 156)
  let sum = head.reduce((all, byte) => all + byte, 0)
  if (corruptChecksum) sum ^= 0x55
  head.write(`${sum.toString(8).padStart(6, '0')}\0 `, 148)
  return head
}

/** A tar of `[name, data]` entries; a name over 100 bytes goes in a GNU long-name block before it. @param {[string, Buffer | string][]} items @param {{ corruptChecksum?: boolean }} [opts] */
export function tar(items, { corruptChecksum = false } = {}) {
  const padded = (/** @type {Buffer} */ data) => [data, Buffer.alloc((512 - (data.length % 512)) % 512)]
  const parts = items.flatMap(([name, raw]) => {
    const data = Buffer.from(raw), long = Buffer.from(`${name}\0`)
    const before = long.length > 101 ? [tarHead('././@LongLink', long.length, { type: 'L' }), ...padded(long)] : []
    return [...before, tarHead(name, data.length, { corruptChecksum }), ...padded(data)]
  })
  return Buffer.concat([...parts, Buffer.alloc(1024)])
}

/**
 * Generates a valid multi-page classic-xref PDF in pure JS with optional Info metadata, ViewerPreferences, and Encrypt flag.
 * @param {number} pageCount
 * @param {{ title?: string, author?: string, creator?: string, year?: number, r2l?: boolean, encrypt?: boolean, padBytes?: number }} [opts]
 */
export function makeClassicPdf(pageCount, { title = '', author = '', creator = '', year, r2l = false, encrypt = false, padBytes = 0 } = {}) {
  /** @type {string[]} */
  const chunks = ['%PDF-1.4\n%\xff\xff\xff\xff\n']
  /** @type {number[]} */
  const offsets = [0]
  let len = Buffer.byteLength(chunks[0], 'latin1')
  const addObj = (/** @type {string} */ body) => {
    const id = offsets.length
    offsets.push(len)
    const str = `${id} 0 obj\n${body}\nendobj\n`
    chunks.push(str)
    len += Buffer.byteLength(str, 'latin1')
    return id
  }
  const vp = r2l ? ' /ViewerPreferences << /Direction /R2L >>' : ''
  addObj(`<< /Type /Catalog /Pages 2 0 R${vp} >>`) // 1
  const kids = Array.from({ length: pageCount }, (_, i) => `${i + 4} 0 R`).join(' ')
  addObj(`<< /Type /Pages /Kids [${kids}] /Count ${pageCount} >>`) // 2
  const infoParts = [
    title ? `/Title (${title})` : '',
    author ? `/Author (${author})` : '',
    creator ? `/Creator (${creator})` : '',
    year ? `/CreationDate (D:${year}0101000000Z)` : ''
  ].filter(Boolean).join(' ')
  addObj(`<< ${infoParts} >>`) // 3
  for (let i = 0; i < pageCount; i++) {
    addObj(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] >>`)
  }
  if (padBytes > 0) {
    const pad = `%${'x'.repeat(padBytes)}\n`
    chunks.push(pad)
    len += pad.length
  }
  const xrefOff = len
  const lines = [`xref\n0 ${offsets.length}\n0000000000 65535 f \n`]
  for (let i = 1; i < offsets.length; i++) lines.push(`${String(offsets[i]).padStart(10, '0')} 00000 n \n`)
  const enc = encrypt ? ' /Encrypt << /Filter /Standard /V 2 /R 3 >>' : ''
  lines.push(`trailer\n<< /Size ${offsets.length} /Root 1 0 R /Info 3 0 R${enc} >>\nstartxref\n${xrefOff}\n%%EOF\n`)
  chunks.push(lines.join(''))
  return Buffer.from(chunks.join(''), 'latin1')
}
