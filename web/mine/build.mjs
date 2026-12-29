// The page where somebody sees their own folder on the shelf, as plain files inside the site (web/build.mjs). It is the app's page
// (src/) and the library of the app for Android (android/web/, server/library/), over a folder that the visitor chooses.
import { createHash } from 'node:crypto'
import { cp, mkdir, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { dirname, extname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'
import { bundleLibrary, shared as android } from '../../android/web/build.mjs'
import { PRIVACY } from '../../src/links.js'
import { MINE } from './says.js'

const HERE = dirname(fileURLToPath(import.meta.url))
const ROOT = resolve(HERE, '../..')
const shared = { ...android, target: ['chrome111', 'firefox130', 'safari16.4'] }

/** @type {import('esbuild').Plugin} */
const seams = {
  name: 'seams',
  setup(b) {
    b.onResolve({ filter: /^\.\/words\.js$/ }, ({ importer }) => (dirname(importer) === join(ROOT, 'src') ? { path: join(HERE, 'words.js') } : undefined))
    b.onResolve({ filter: /^\/brand\// }, ({ path }) => ({ path, external: true }))
  }
}
/** What this page has of its own. All the rest of what it is made of is the app's, as it is. */
const OURS = new Set(['app.js', 'fetch.js', 'files.js', 'library.js', 'mine.css', 'mine.js', 'reading.js', 'says.js', 'words.js'].map((file) => `web/mine/${file}`))
/**
 * Stops the build if the shelf is made of anything but the app's own files, each one whole and as it is in the repository: with no
 * copy of its own, each version brings this page with it.
 * @param {Record<string, { bytes: number }>} inputs what esbuild says that it read
 */
export async function oneSource(inputs) {
  for (const [path, { bytes }] of Object.entries(inputs)) {
    if (path.startsWith('<') || path.includes('node_modules/') || OURS.has(path) || ['web/data/support.json', 'web/app/beat.css'].includes(path)) continue
    if (!/^(src|public|android\/web|server)\//.test(path)) throw new Error(`The web shelf is made of ${path}, which is not the app's`)
    // The app for Android tells this one, made elsewhere, that it is not in Node: android/web/build.mjs.
    if (path.endsWith('/shelfworn-archive.mjs')) continue
    if ((await stat(join(ROOT, path))).size !== bytes) throw new Error(`The web shelf changes ${path} as it is built`)
  }
}

/** An address of the app's own files, at the start of a text of the code or of a page. */
const OWN = /(["'`(])\/(?=(?:src|font|paper|models|vendor|brand|backdrops)\/|(?:style\.css|icon\.svg|library\.js|app\.html|mine\.css|mine\.js|old\.js)\b)/g
const TEXT = new Set(['.js', '.css', '.html'])
/** Where the pages are, in each language. */
export const PLACES = /** @type {const} */ ({ en: '/mine/', es: '/es/mine/' })

/**
 * All but the two pages goes in a folder named after what is in it: a browser may keep a file for hours (web/README.md, Cloudflare).
 * @param {string} site the folder of the site @param {{ windows: string, android: string }} links
 */
export async function buildMine(site, links) {
  const to = join(site, 'mine/new')
  await rm(join(site, 'mine'), { recursive: true, force: true })
  for (const folder of ['src/reader', 'src/volume', 'src/players', 'vendor/pdfjs/build', 'vendor/pdfjs/wasm']) await mkdir(join(to, folder), { recursive: true })
  await cp(join(ROOT, 'public'), to, { recursive: true, filter: (path) => !path.endsWith('.d.ts') })
  await cp(join(ROOT, 'server/library/comics/vendor/shelfworn-archive.wasm'), join(to, 'vendor/shelfworn-archive.wasm'))
  for (const f of ['pdf.min.mjs', 'pdf.worker.min.mjs']) await cp(join(ROOT, 'node_modules/pdfjs-dist/legacy/build', f), join(to, 'vendor/pdfjs/build', f))
  for (const f of ['openjpeg.wasm', 'jbig2.wasm', 'qcms_bg.wasm']) await cp(join(ROOT, 'node_modules/pdfjs-dist/wasm', f), join(to, 'vendor/pdfjs/wasm', f))
  await cp(join(ROOT, 'node_modules/pdfjs-dist/standard_fonts'), join(to, 'vendor/pdfjs/standard_fonts'), { recursive: true })
  for (const f of ['reader.css', 'text-reader.css']) await cp(join(ROOT, 'src/reader', f), join(to, 'src/reader', f))
  await cp(join(HERE, 'old.js'), join(to, 'old.js'))
  // The app tells its server the language by a cookie: here there is no server to tell.
  const page = { ...shared, inject: [join(HERE, 'fetch.js')], plugins: [seams], define: { ...shared.define, 'document.cookie': 'globalThis.untold' } }
  const app = (/** @type {string} */ file) => build({ ...page, entryPoints: [join(ROOT, file)], outfile: join(to, file) })
  const made = await Promise.all([
    build({ ...shared, entryPoints: [join(HERE, 'mine.css')], outfile: join(to, 'mine.css'), external: ['/font/*'] }),
    build({ ...shared, entryPoints: [join(HERE, 'mine.js')], outfile: join(to, 'mine.js'), external: ['./reading.js'] }),
    build({ ...shared, entryPoints: [join(HERE, 'reading.js')], outfile: join(to, 'reading.js') }),
    build({ ...page, entryPoints: [join(HERE, 'app.js')], outfile: join(to, 'src/main.js') }),
    ...['src/painter.js', 'src/signature-painter.js', 'src/reader/decode.js', 'src/volume/wear-worker.js', 'src/players/feeder.js'].map(app),
    // These two run where the sound is made, and ask nobody for anything.
    ...['src/players/reel.js', 'src/players/listen.js'].map((file) => build({ ...shared, entryPoints: [join(ROOT, file)], outfile: join(to, file) })),
    // And this one is a worker of pdf.js, which is another file beside it.
    build({ ...shared, external: ['/vendor/*'], entryPoints: [join(ROOT, 'src/reader/pdf-worker.js')], outfile: join(to, 'src/reader/pdf-worker.js') }),
    bundleLibrary(join(HERE, 'library.js'), join(to, 'library.js'))
  ])
  const inputs = Object.assign({}, ...made.map(({ metafile }) => metafile?.inputs))
  if (!inputs['src/main.js']) throw new Error('The web shelf is not made of src/main.js')
  await oneSource(inputs)
  // The app's page is the one of the PC, but for its scripts, which are in one file each.
  const html = await readFile(join(to, 'index.html'), 'utf8')
  const bare = html.replace(/<script type="importmap">.*?<\/script>\r?\n/, '').replaceAll(/(href|src)="(?=(?:icon|font|style))/g, '$1="/')
  if (bare.includes('importmap')) throw new Error('public/index.html changed')
  await rm(join(to, 'index.html'))
  await writeFile(join(to, 'app.html'), bare)
  await writeFile(join(to, 'style.css'), `${await readFile(join(to, 'style.css'), 'utf8')}\n${await readFile(join(HERE, 'inner.css'), 'utf8')}`)

  const all = (await readdir(to, { recursive: true, withFileTypes: true })).filter((e) => e.isFile()).map((e) => join(e.parentPath, e.name)).sort()
  const sum = createHash('sha256')
  for (const file of all) sum.update(relative(to, file).replaceAll('\\', '/')).update(await readFile(file))
  const at = `/mine/${sum.digest('hex').slice(0, 8).toUpperCase()}/`
  const placed = (/** @type {string} */ text) => text.replace(OWN, `$1${at}`)
  await Promise.all(all.filter((file) => TEXT.has(extname(file))).map(async (file) => writeFile(file, placed(await readFile(file, 'utf8')))))
  // Not renamed: Windows does not let go of a folder while something, such as its antivirus, looks at a file in it.
  await cp(to, join(site, at), { recursive: true })
  await rm(to, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
  const template = placed(await readFile(join(HERE, 'index.html'), 'utf8'))
  for (const lang of /** @type {const} */ (['en', 'es'])) {
    const other = lang === 'en' ? 'es' : 'en'
    const values = { ...MINE[lang], ...links, privacy_at: PRIVACY, lang, home: lang === 'en' ? '/' : '/es/', there: PLACES[other], other_lang: other }
    await mkdir(join(site, PLACES[lang]), { recursive: true })
    await writeFile(join(site, PLACES[lang], 'index.html'), template.replace(/{{(\w+)}}/g, (_, key) => String(/** @type {Record<string, any>} */ (values)[key] ?? (() => { throw new Error(`Unknown text: ${key}`) })())))
  }
}
