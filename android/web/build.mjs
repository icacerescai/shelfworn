// node android/web/build.mjs [folder]: the page and its workers as the Android app carries them, out of src/ and server/library/.
import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { basename, dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'

const HERE = dirname(fileURLToPath(import.meta.url))
const ROOT = resolve(HERE, '../..')
export const { version } = JSON.parse(await readFile(join(ROOT, 'package.json'), 'utf8'))

/** What server/library/ takes from Node, and what it gets here. */
const NODE = { crypto: 'crypto.js', 'fs/promises': 'fs-promises.js', fs: 'fs.js', path: 'path.js', child_process: 'child_process.js', module: 'module.js', url: 'url.js' }
/** @type {import('esbuild').Plugin} */
const node = {
  name: 'node',
  setup(b) {
    b.onResolve({ filter: /^(?:node:)?(?:crypto|fs\/promises|fs|path|child_process|module|url)$/ }, ({ path }) => {
      const name = path.startsWith('node:') ? path.slice(5) : path
      const own = NODE[/** @type {keyof typeof NODE} */ (name)]
      return own ? { path: join(HERE, 'node', own) } : { errors: [{ text: `${path} has no stand-in in android/web/node/` }] }
    })
    b.onResolve({ filter: /^node:/ }, ({ path }) => ({ errors: [{ text: `${path} has no stand-in in android/web/node/` }] }))
    // On Android WebView, Emscripten's Node branch is unreachable; fold it to false so tests running the bundle in Node use the worker/wasmBinary path too.
    b.onLoad({ filter: /shelfworn-archive\.mjs$/ }, async ({ path }) => ({
      contents: (await readFile(path, 'utf8')).replace('globalThis.process?.versions?.node&&globalThis.process?.type!="renderer"', 'false'),
      loader: 'js'
    }))
  }
}
/** @type {import('esbuild').BuildOptions} */
export const shared = { bundle: true, format: 'esm', target: 'chrome111', minify: true, legalComments: 'none', metafile: true, absWorkingDir: ROOT, logLevel: 'warning', define: { SHELFWORN_VERSION: JSON.stringify(version), SHELFWORN_STAGES: String(process.env.STAGES === '1') } }

/** server/library/ and whatever asks for it, as one file for a worker. @param {string} entry @param {string} outfile */
export const bundleLibrary = (entry, outfile) => build({ ...shared, entryPoints: [entry], outfile, plugins: [node], inject: [join(HERE, 'node/globals.js')] })

/** Where the page asks for one of these, it gets the telephone's own. */
const SEAMS = { './players/player.js': 'player.js', './quality.js': 'quality.js', './words.js': 'words.js', './gestures.js': 'gestures.js' }
/** @type {import('esbuild').Plugin} */
const seams = {
  name: 'seams',
  setup(b) {
    b.onResolve({ filter: /^\.\// }, ({ path, importer }) => {
      const own = SEAMS[/** @type {keyof typeof SEAMS} */ (path)]
      return own && dirname(importer) === join(ROOT, 'src') ? { path: join(HERE, own) } : undefined
    })
    b.onResolve({ filter: /^\/brand\// }, ({ path }) => ({ path, external: true }))
  }
}
/** What the page may load and run: its own files, and what it makes itself. The Android half lets nothing else out either. */
const POLICY = [
  "default-src 'none'", "script-src 'self' 'wasm-unsafe-eval'", "worker-src 'self'", "style-src 'self'", "style-src-attr 'unsafe-inline'", "img-src 'self' blob:", "font-src 'self'", "connect-src 'self' blob:", "media-src blob:", "base-uri 'none'", "form-action 'none'"
].join('; ')

/** What goes in the APK that others made, and where its licence is. Their own words have to go with it. @type {[string, string][]} */
const OTHERS = [
  ['three.js', 'node_modules/three/LICENSE'],
  ['buffer', 'node_modules/buffer/LICENSE'],
  ['base64-js', 'node_modules/base64-js/LICENSE'],
  ['ieee754', 'node_modules/ieee754/LICENSE'],
  ['libarchive 3.8.12', 'licenses/libarchive.txt'],
  ['XZ Utils (liblzma 5.8.5)', 'licenses/xz.txt'],
  ['zlib 1.4', 'licenses/zlib.txt'],
  ['bzip2 1.0.6', 'licenses/bzip2.txt'],
  ['pdf.js (pdfjs-dist)', 'node_modules/pdfjs-dist/LICENSE'],
  ['core-js 3.51.0 (via pdfjs-dist)', 'licenses/core-js.txt'],
  ['OpenJPEG (via pdfjs-dist)', 'node_modules/pdfjs-dist/wasm/LICENSE_OPENJPEG'],
  ['PDFium JBIG2 (via pdfjs-dist)', 'node_modules/pdfjs-dist/wasm/LICENSE_JBIG2'],
  ['QCMS (via pdfjs-dist)', 'node_modules/pdfjs-dist/wasm/LICENSE_QCMS'],
  ['Liberation Sans 1.07.4 (via pdfjs-dist). Its source: https://packages.debian.org/source/bookworm/fonts-liberation', 'node_modules/pdfjs-dist/standard_fonts/LICENSE_LIBERATION'],
  ['Foxit fonts, from PDFium (via pdfjs-dist). Their source: https://pdfium.googlesource.com/pdfium/', 'node_modules/pdfjs-dist/standard_fonts/LICENSE_FOXIT'],
  ['The CMaps of Adobe (via pdfjs-dist)', 'node_modules/pdfjs-dist/cmaps/LICENSE'],
  ['B-Side, its tag reader and its rules to work out the discs', 'server/library/LICENSE'],
  ['FidelityFX Super Resolution 1, its idea to stretch', 'licenses/fsr1.txt'],
  ['Schibsted Grotesk', 'public/font/OFL.txt'],
  ['Atkinson Hyperlegible', 'public/font/OFL-atkinson-hyperlegible.txt'],
  ['Literata', 'public/font/OFL-literata.txt'],
  ['Inter', 'public/font/OFL-inter.txt'],
  ['AndroidX, Media3, Guava, Kotlin and what they bring (Copyright The Android Open Source Project, The Guava Authors, JetBrains s.r.o. and contributors)', 'licenses/apache-2.0.txt']
]
async function licences() {
  const text = async (/** @type {string} */ file) => (await readFile(join(ROOT, file), 'utf8')).replace(/\r/g, '').trim()
  const rule = '-'.repeat(60)
  const others = await Promise.all(OTHERS.map(async ([name, file]) => `${rule}\n${name}\n${rule}\n\n${await text(file)}`))
  return [`Shelfworn ${version}\nCopyright (C) the Shelfworn contributors\n\nThis program is free software, under the GNU General Public License, version 3 or later, and comes with no warranty. Its source is at https://github.com/icacerescai/shelfworn`, ...others, `${rule}\nShelfworn\n${rule}\n\n${await text('LICENSE')}`].join('\n\n')
}

/** Changes one thing that has to be there. @param {string} text @param {RegExp} what @param {string} to */
function swap(text, what, to) {
  if (!what.test(text)) throw new Error(`public/index.html has no ${what}`)
  return text.replace(what, () => to)
}

/** The tables of pdf.js that say which character each code is, for PDFs that only name their font: the Japanese ones, 0.4 MB of 1.2. The installer carries the same (electron-builder.yml). @param {string} to the folder of pdf.js */
export const japaneseTables = (to) => cp(join(ROOT, 'node_modules/pdfjs-dist/cmaps'), join(to, 'cmaps'), { recursive: true, filter: (path) => !/^(Adobe-(CNS|GB|Korea)|B5|CNS|ET|GB|HK|KSC|Uni(CNS|GB|KS))/.test(basename(path)) })

/** What that build of pdf.js calls and does not bring: Chrome has it from 119, and the app is for 111 and later. The page and the worker each need it. */
export const RESOLVERS = 'Promise.withResolvers??=function(){let a,b;const promise=new this((c,d)=>{a=c;b=d});return{promise,resolve:a,reject:b}};\n'

/** Makes the whole page in a folder, which is emptied first. @param {string} to @returns {Promise<string[]>} the packages that went in it */
export async function buildPage(to) {
  await rm(to, { recursive: true, force: true })
  await mkdir(join(to, 'src'), { recursive: true })
  await mkdir(join(to, 'src/reader'), { recursive: true })
  await mkdir(join(to, 'src/volume'), { recursive: true })
  await mkdir(join(to, 'vendor/pdfjs/build'), { recursive: true })
  await mkdir(join(to, 'vendor/pdfjs/wasm'), { recursive: true })
  await cp(join(ROOT, 'server/library/comics/vendor/shelfworn-archive.wasm'), join(to, 'vendor/shelfworn-archive.wasm'))
  // The build for browsers that are behind: a phone's WebView can be, and on Android 8 and 9 it goes no further than 138.
  for (const f of ['pdf.min.mjs', 'pdf.worker.min.mjs']) await writeFile(join(to, 'vendor/pdfjs/build', f), RESOLVERS + await readFile(join(ROOT, 'node_modules/pdfjs-dist/legacy/build', f), 'utf8'))
  for (const f of ['openjpeg.wasm', 'jbig2.wasm', 'qcms_bg.wasm']) await cp(join(ROOT, 'node_modules/pdfjs-dist/wasm', f), join(to, 'vendor/pdfjs/wasm', f))
  await cp(join(ROOT, 'node_modules/pdfjs-dist/standard_fonts'), join(to, 'vendor/pdfjs/standard_fonts'), { recursive: true })
  await japaneseTables(join(to, 'vendor/pdfjs'))
  await cp(join(ROOT, 'src/reader/reader.css'), join(to, 'src/reader/reader.css'))
  await cp(join(ROOT, 'src/reader/text-reader.css'), join(to, 'src/reader/text-reader.css'))
  await cp(join(ROOT, 'public'), to, { recursive: true, filter: (path) => !path.endsWith('.d.ts') })
  // The server tells the language to its own page by a cookie: here there is no server.
  const page = { ...shared, inject: [join(HERE, 'fetch.js')], plugins: [seams], define: { ...shared.define, 'document.cookie': 'globalThis.untold' } }
  const made = await Promise.all([
    build({ ...page, entryPoints: [join(HERE, 'main.js')], outfile: join(to, 'src/main.js') }),
    build({ ...page, entryPoints: [join(ROOT, 'src/painter.js')], outfile: join(to, 'src/painter.js') }),
    build({ ...page, entryPoints: [join(ROOT, 'src/signature-painter.js')], outfile: join(to, 'src/signature-painter.js') }),
    build({ ...page, entryPoints: [join(ROOT, 'src/reader/decode.js')], outfile: join(to, 'src/reader/decode.js') }),
    build({ ...page, external: ['/vendor/*'], entryPoints: [join(ROOT, 'src/reader/pdf-worker.js')], outfile: join(to, 'src/reader/pdf-worker.js') }),
    build({ ...page, entryPoints: [join(ROOT, 'src/volume/wear-worker.js')], outfile: join(to, 'src/volume/wear-worker.js') }),
    bundleLibrary(join(HERE, 'library.js'), join(to, 'library.js'))
  ])
  await writeFile(join(to, 'licences.txt'), await licences())
  const html = await readFile(join(to, 'index.html'), 'utf8')
  const bare = swap(html, /<script type="importmap">.*?<\/script>\r?\n/, '')
  await writeFile(join(to, 'index.html'), swap(bare, /<meta charset="utf-8" \/>\r?\n/, `<meta charset="utf-8" />\n<meta http-equiv="content-security-policy" content="${POLICY}" />\n`))
  await writeFile(join(to, 'style.css'), `${await readFile(join(to, 'style.css'), 'utf8')}\n${await readFile(join(HERE, 'android.css'), 'utf8')}`)
  const inputs = made.flatMap(({ metafile }) => Object.keys(metafile?.inputs ?? {}))
  return [...new Set(inputs.flatMap((path) => /node_modules\/((?:@[^/]+\/)?[^/]+)/.exec(path)?.[1] ?? []))].sort()
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await buildPage(resolve(process.argv[2] ?? join(ROOT, 'dist/android')))
