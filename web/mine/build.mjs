// node web/mine/build.mjs [folder]: the trial of a person's own shelf in a browser, as plain files. It is the app's page (src/)
// and the library of the Android app (android/web/, server/library/), over a folder that the visitor chooses.
import { cp, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { dirname, extname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { brotliCompress, constants } from 'node:zlib'
import { build } from 'esbuild'
import { bundleLibrary, shared as android } from '../../android/web/build.mjs'

const HERE = dirname(fileURLToPath(import.meta.url))
const ROOT = resolve(HERE, '../..')
export const DIST = join(ROOT, 'dist/mine')
const shared = { ...android, target: ['chrome111', 'firefox130', 'safari16.4'], define: { ...android.define, SHELFWORN_COUNT: String(process.env.COUNT === '1') } }
/** @type {import('esbuild').Plugin} */
const seams = {
  name: 'seams',
  setup(b) {
    b.onResolve({ filter: /^\.\/words\.js$/ }, ({ importer }) => (dirname(importer) === join(ROOT, 'src') ? { path: join(HERE, 'words.js') } : undefined))
    b.onResolve({ filter: /^\/brand\// }, ({ path }) => ({ path, external: true }))
  }
}
export async function buildMine(to = DIST) {
  await rm(to, { recursive: true, force: true })
  for (const folder of ['src/reader', 'src/volume', 'src/players', 'vendor/pdfjs/build', 'vendor/pdfjs/wasm']) await mkdir(join(to, folder), { recursive: true })
  await cp(join(ROOT, 'public'), to, { recursive: true, filter: (path) => !path.endsWith('.d.ts') })
  await cp(join(ROOT, 'server/library/comics/vendor/shelfworn-archive.wasm'), join(to, 'vendor/shelfworn-archive.wasm'))
  for (const f of ['pdf.min.mjs', 'pdf.worker.min.mjs']) await cp(join(ROOT, 'node_modules/pdfjs-dist/legacy/build', f), join(to, 'vendor/pdfjs/build', f))
  for (const f of ['openjpeg.wasm', 'jbig2.wasm', 'qcms_bg.wasm']) await cp(join(ROOT, 'node_modules/pdfjs-dist/wasm', f), join(to, 'vendor/pdfjs/wasm', f))
  await cp(join(ROOT, 'node_modules/pdfjs-dist/standard_fonts'), join(to, 'vendor/pdfjs/standard_fonts'), { recursive: true })
  for (const f of ['reader.css', 'text-reader.css']) await cp(join(ROOT, 'src/reader', f), join(to, 'src/reader', f))
  await cp(join(HERE, 'mine.css'), join(to, 'mine.css'))
  const page = { ...shared, inject: [join(HERE, 'fetch.js')], plugins: [seams], define: { ...shared.define, 'document.cookie': 'globalThis.untold' } }
  const app = (/** @type {string} */ file) => build({ ...page, entryPoints: [join(ROOT, file)], outfile: join(to, file) })
  await Promise.all([
    build({ ...shared, entryPoints: [join(HERE, 'mine.js')], outfile: join(to, 'mine.js') }),
    build({ ...shared, entryPoints: [join(HERE, 'reading.js')], outfile: join(to, 'reading.js') }),
    build({ ...page, entryPoints: [join(HERE, 'app.js')], outfile: join(to, 'src/main.js') }),
    ...['src/painter.js', 'src/signature-painter.js', 'src/reader/decode.js', 'src/volume/wear-worker.js', 'src/players/feeder.js'].map(app),
    // These two run where the sound is made, and ask nobody for anything.
    ...['src/players/reel.js', 'src/players/listen.js'].map((file) => build({ ...shared, entryPoints: [join(ROOT, file)], outfile: join(to, file) })),
    bundleLibrary(join(HERE, 'library.js'), join(to, 'library.js'))
  ])
  // The app's page is the one of the PC, but for its scripts, which are in one file each.
  const html = await readFile(join(to, 'index.html'), 'utf8')
  const bare = html.replace(/<script type="importmap">.*?<\/script>\r?\n/, '').replaceAll(/(href|src)="(?=(?:icon|font|style))/g, '$1="/')
  if (bare.includes('importmap')) throw new Error('public/index.html changed')
  await writeFile(join(to, 'app.html'), bare)
  await writeFile(join(to, 'index.html'), await readFile(join(HERE, 'index.html'), 'utf8'))
  await writeFile(join(to, 'style.css'), `${await readFile(join(to, 'style.css'), 'utf8')}\n${await readFile(join(HERE, 'inner.css'), 'utf8')}`)
  const br = promisify(brotliCompress)
  const small = (await readdir(to, { recursive: true, withFileTypes: true })).filter((e) => e.isFile() && ['.js', '.mjs', '.css', '.html', '.svg', '.glb', '.wasm'].includes(extname(e.name)))
  await Promise.all(small.map(async (e) => {
    const bytes = await readFile(join(e.parentPath, e.name))
    await writeFile(join(e.parentPath, `${e.name}.br`), await br(bytes, { params: { [constants.BROTLI_PARAM_QUALITY]: 9 } }))
  }))
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await buildMine(process.argv[2] ? resolve(process.argv[2]) : DIST)
  console.log('dist/mine is ready')
}
