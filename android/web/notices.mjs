// What others made that the APK and the site carry, and the words that have to go with it. Both are built through here, and a build
// stops when it carries something of others that is not in this list.
import { readdir, readFile } from 'node:fs/promises'
import { join, relative, resolve } from 'node:path'
import { build as esbuild } from 'esbuild'

const ROOT = resolve(import.meta.dirname, '../..')

/** Its name, where its licence is, and which files are it: what was bundled by its place here, and what was copied by its place there. @typedef {[name: string, licence: string, files?: RegExp]} Notice */
/** @type {Notice[]} */
export const OTHERS = [
  ['three.js', 'node_modules/three/LICENSE', /node_modules\/three\//],
  ['buffer', 'node_modules/buffer/LICENSE', /node_modules\/buffer\//],
  ['base64-js', 'node_modules/base64-js/LICENSE', /node_modules\/base64-js\//],
  ['ieee754', 'node_modules/ieee754/LICENSE', /node_modules\/ieee754\//],
  ['libarchive 3.8.12', 'licenses/libarchive.txt', /vendor\/shelfworn-archive\./],
  ['XZ Utils (liblzma 5.8.5)', 'licenses/xz.txt'],
  ['zlib 1.4', 'licenses/zlib.txt'],
  ['bzip2 1.0.6', 'licenses/bzip2.txt'],
  ['Emscripten 7.0.5, which compiled those four', 'licenses/emscripten.txt'],
  ['musl, the C library that Emscripten puts with them', 'licenses/musl.txt'],
  ['pdf.js (pdfjs-dist)', 'node_modules/pdfjs-dist/LICENSE', /vendor\/pdfjs\/build\/pdf\.(?:worker\.)?min\./],
  ['core-js 3.51.0 (via pdfjs-dist)', 'licenses/core-js.txt'],
  ['OpenJPEG (via pdfjs-dist)', 'node_modules/pdfjs-dist/wasm/LICENSE_OPENJPEG', /pdfjs\/wasm\/openjpeg\./],
  ['OpenJPEG, what pdf.js puts around it', 'node_modules/pdfjs-dist/wasm/LICENSE_PDFJS_OPENJPEG'],
  ['PDFium JBIG2 (via pdfjs-dist)', 'node_modules/pdfjs-dist/wasm/LICENSE_JBIG2', /pdfjs\/wasm\/jbig2\./],
  ['PDFium JBIG2, what pdf.js puts around it', 'node_modules/pdfjs-dist/wasm/LICENSE_PDFJS_JBIG2'],
  ['QCMS (via pdfjs-dist)', 'node_modules/pdfjs-dist/wasm/LICENSE_QCMS', /pdfjs\/wasm\/qcms_bg\./],
  ['QCMS, what pdf.js puts around it', 'node_modules/pdfjs-dist/wasm/LICENSE_PDFJS_QCMS'],
  ['Liberation Sans 1.07.4 (via pdfjs-dist). Its source: https://packages.debian.org/source/bookworm/fonts-liberation', 'node_modules/pdfjs-dist/standard_fonts/LICENSE_LIBERATION', /standard_fonts\/(?:LICENSE_LIBERATION$|Liberation)/],
  ['Foxit fonts, from PDFium (via pdfjs-dist). Their source: https://pdfium.googlesource.com/pdfium/', 'node_modules/pdfjs-dist/standard_fonts/LICENSE_FOXIT', /standard_fonts\/(?:LICENSE_FOXIT$|Foxit)/],
  ['CMaps of Adobe (via pdfjs-dist)', 'node_modules/pdfjs-dist/cmaps/LICENSE', /pdfjs\/cmaps\//],
  ['B-Side, its tag reader and its rules to work out the discs', 'server/library/LICENSE'],
  ['Apple Lossless, what Apple published of the format', 'licenses/alac.txt'],
  ['FidelityFX Super Resolution 1, its idea to stretch', 'licenses/fsr1.txt'],
  ['Schibsted Grotesk', 'public/font/OFL.txt', /(?:^|\/)schibsted-grotesk/],
  ['Atkinson Hyperlegible', 'public/font/OFL-atkinson-hyperlegible.txt', /(?:^|\/)atkinson-hyperlegible/],
  ['Literata', 'public/font/OFL-literata.txt', /(?:^|\/)literata/],
  ['Inter', 'public/font/OFL-inter.txt', /(?:^|\/)inter-/]
]
/** What gives away that somebody else made a file. What was written here after the work of others does not show: that is named by hand. */
const THEIRS = /(?:^|\/)(?:node_modules|vendor)\/|\.(?:wasm|woff2?|ttf|otf|pfb|bcmap|icc)$/

/** @param {string[]} files @returns {string[]} those of others that the list does not name */
export const unnamed = (files) => files.filter((file) => THEIRS.test(file) && !OTHERS.some(([, , of]) => of?.test(file)))

/** What esbuild has put in something since this began. @type {Set<string>} */
const bundled = new Set()
/** esbuild's own, which also takes note of what it puts in. */
export const build = /** @type {typeof esbuild} */ (async (/** @type {import('esbuild').BuildOptions} */ options) => {
  const made = await esbuild({ ...options, metafile: true })
  for (const { inputs } of Object.values(made.metafile.outputs)) for (const [file, { bytesInOutput }] of Object.entries(inputs)) if (bytesInOutput) bundled.add(file)
  return made
})

/** Stops if something in a finished folder, or bundled into it, has no notice. @param {string} folder */
export async function named(folder) {
  const copied = (await readdir(folder, { recursive: true, withFileTypes: true })).filter((e) => e.isFile()).map((e) => relative(folder, join(e.parentPath, e.name)).replaceAll('\\', '/'))
  const missing = unnamed([...bundled, ...copied])
  if (missing.length) throw new Error(`These are of others, and android/web/notices.mjs does not name them: ${missing.join(', ')}`)
}

/** The licences, one after another, each under the name of what it is of. @param {Notice[]} list */
export async function textsOf(list) {
  const rule = '-'.repeat(60)
  return (await Promise.all(list.map(async ([name, file]) => `${rule}\n${name}\n${rule}\n\n${(await readFile(join(ROOT, file), 'utf8')).replace(/\r/g, '').trim()}`))).join('\n\n')
}
