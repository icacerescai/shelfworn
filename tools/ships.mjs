// No file that ships depends on the computer it was built on: not in the program for Windows, in the APK or on the site.
//
//   node tools/ships.mjs <folder | file | apk>...
//
// The program is looked at as it is packed (electron-builder.yml, for the Setup and the Portable, which carry the same one), the
// site as it is made (web/build.mjs), and the APK by tools/android-apk.mjs. What goes in them is in test/ships.test.mjs.
import { readdir, readFile, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { inflateRawSync } from 'node:zlib'

/** The folder of a person, in Windows, in a shell of Windows, and in the other systems. An address of the web is not one. */
const OWN = /(?:(?<![A-Za-z])[A-Za-z]:[\\/]{1,4}(?:Users|Documents and Settings)[\\/]{1,4}|(?<![\w.])(?:\/mnt)?\/[a-z]\/Users\/|(?<![\w.])\/(?:Users|home)\/)([^\\/\p{Cc}"'`<>|:*?$\s]{1,40})[\\/]/giu
/** Nobody's: those machines are made for one build and thrown away. */
const NOBODY = new Set(['runner', 'runneradmin', 'public', 'default'])

/** How many times a file says whose computer it comes from. @param {Buffer} bytes @returns {number} */
export function ownIn(bytes) {
  let times = 0
  // Programs for Windows have their text in two bytes a letter, from an even place or from an odd one.
  for (const text of [bytes.toString('latin1'), bytes.toString('utf16le'), bytes.subarray(1).toString('utf16le')]) {
    for (const [, name] of text.matchAll(OWN)) if (!NOBODY.has(name.toLowerCase())) times++
  }
  return times
}

/** The files of an APK, opened. @param {Buffer} b @returns {Generator<[string, Buffer]>} */
function* unzipped(b) {
  const end = b.lastIndexOf(Buffer.from('PK\x05\x06', 'latin1'))
  for (let at = b.readUInt32LE(end + 16), n = b.readUInt16LE(end + 10); n > 0; n--) {
    const [long, extra, note] = [28, 30, 32].map((k) => b.readUInt16LE(at + k))
    const from = b.readUInt32LE(at + 42)
    const data = from + 30 + b.readUInt16LE(from + 26) + b.readUInt16LE(from + 28)
    const packed = b.subarray(data, data + b.readUInt32LE(at + 20))
    yield [b.toString('utf8', at + 46, at + 46 + long), b.readUInt16LE(at + 10) ? inflateRawSync(packed) : packed]
    at += 46 + long + extra + note
  }
}

/** @param {string} path @returns {AsyncGenerator<string>} */
async function* filesIn(path) {
  if (!(await stat(path)).isDirectory()) return void (yield path)
  for (const name of (await readdir(path)).sort()) yield* filesIn(join(path, name))
}

/** Looks at each file, and says which are not as they would be from any other computer. @param {string[]} paths @returns {Promise<{ files: number, own: string[] }>} */
export async function look(paths) {
  let files = 0
  const own = /** @type {string[]} */ ([])
  const see = (/** @type {string} */ name, /** @type {Buffer} */ bytes) => {
    files++
    const times = ownIn(bytes)
    if (times) own.push(`${name} (${times})`)
  }
  for (const path of paths) for await (const file of filesIn(path)) {
    const bytes = await readFile(file)
    if (/\.(apk|zip)$/i.test(file)) for (const [name, inside] of unzipped(bytes)) see(`${file}: ${name}`, inside)
    else see(file, bytes)
  }
  return { files, own }
}

/** The same, for whoever builds: it does not go on with one. @param {string[]} paths @returns {Promise<number>} how many files there are */
export async function sameAnywhere(paths) {
  const { files, own } = await look(paths)
  if (!files) throw new Error(`there is nothing in ${paths.join(', ')}`)
  if (own.length) throw new Error(`these depend on the computer they were built on, and ship:\n  ${own.join('\n  ')}`)
  return files
}

/** As electron-builder asks for it, with the program packed and nothing made of it yet. @param {{ appOutDir: string }} packed */
export default async function packed({ appOutDir }) {
  console.log(`  • ${await sameAnywhere([appOutDir])} files are the same wherever they are built`)
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  console.log(`ok  ${await sameAnywhere(process.argv.slice(2))} files are the same wherever they are built`)
}
