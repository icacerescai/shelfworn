// The page where somebody sees their own folder on the shelf, as plain files inside the site (web/build.mjs). It is the app's page
// (src/) and the library of the app for Android (android/web/, server/library/), over a folder that the visitor chooses.
import { createHash } from 'node:crypto'
import { cp, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { dirname, extname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'
import { bundleLibrary, japaneseTables, shared as android } from '../../android/web/build.mjs'
import { MINE } from './says.js'

const HERE = dirname(fileURLToPath(import.meta.url))
const ROOT = resolve(HERE, '../..')
const shared = { ...android, target: ['chrome111', 'firefox130', 'safari16.4'] }
/** Cases that stay made on the card, seen or not. On a computer the app fills it with 72, some 9 MB each: a page in a browser has other pages beside it. */
const KEPT = ['handheld ? 18 : 72', 'handheld ? 18 : 24']

/** @type {import('esbuild').Plugin} */
const seams = {
  name: 'seams',
  setup(b) {
    b.onResolve({ filter: /^\.\/words\.js$/ }, ({ importer }) => (dirname(importer) === join(ROOT, 'src') ? { path: join(HERE, 'words.js') } : undefined))
    b.onResolve({ filter: /^\/brand\// }, ({ path }) => ({ path, external: true }))
    b.onLoad({ filter: /[\\/]src[\\/]main\.js$/ }, async ({ path }) => {
      const text = await readFile(path, 'utf8')
      if (!text.includes(KEPT[0])) throw new Error('src/main.js keeps its cases in another way: web/mine/build.mjs has the old one')
      return { contents: text.replace(KEPT[0], KEPT[1]), loader: 'js' }
    })
  }
}
/** The start page is of the app: its colours and its shapes are those of the app's own page, and are written once. @type {import('esbuild').Plugin} */
const palettes = {
  name: 'palettes',
  setup(b) {
    b.onResolve({ filter: /^palettes$/ }, () => ({ path: join(ROOT, 'public/style.css'), namespace: 'palettes' }))
    b.onLoad({ filter: /./, namespace: 'palettes' }, async ({ path }) => {
      const css = await readFile(path, 'utf8')
      const [from, to] = [css.indexOf('/* theme */'), css.indexOf('/* end of shapes')]
      if (from < 0 || to < from) throw new Error('public/style.css no longer says where its colours and shapes are')
      return { contents: css.slice(from, to), loader: 'css' }
    })
  }
}
/** An address of the app's own files, at the start of a text of the code or of a page. */
const OWN = /(["'`(])\/(?=(?:src|font|paper|models|vendor|brand|backdrops)\/|(?:style\.css|icon\.svg|library\.js|app\.html|mine\.css|mine\.js|old\.js|theme-start\.js)\b)/g
const TEXT = new Set(['.js', '.css', '.html'])
/** Where the pages are, in each language. */
export const PLACES = /** @type {const} */ ({ en: '/mine/', es: '/es/mine/', ja: '/ja/mine/' })

/** The app's page with the die beside the views (web/app/foot.css), if it does not have it there already. @param {string} page */
function footed(page) {
  if (page.includes('id="foot"')) return page
  const die = /<button id="surprise"[^>]*><\/button>\r?\n/.exec(page)?.[0]
  const views = /<nav id="views"[^>]*><\/nav>/.exec(page)?.[0]
  if (!die || !views) throw new Error('public/index.html changed')
  return page.replace(die, '').replace(views, `<div id="foot">${views}${die.trim()}</div>`)
}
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
  await japaneseTables(join(to, 'vendor/pdfjs'))
  for (const f of ['reader.css', 'text-reader.css']) await cp(join(ROOT, 'src/reader', f), join(to, 'src/reader', f))
  await cp(join(HERE, 'old.js'), join(to, 'old.js'))
  // The app tells its server the language by a cookie: here there is no server to tell.
  const page = { ...shared, inject: [join(HERE, 'fetch.js')], plugins: [seams], define: { ...shared.define, 'document.cookie': 'globalThis.untold' } }
  const app = (/** @type {string} */ file) => build({ ...page, entryPoints: [join(ROOT, file)], outfile: join(to, file) })
  await Promise.all([
    build({ ...shared, entryPoints: [join(HERE, 'mine.css')], outfile: join(to, 'mine.css'), external: ['/font/*'], plugins: [palettes] }),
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
  // The app's page is the one of the PC, but for its scripts, which are in one file each.
  const html = await readFile(join(to, 'index.html'), 'utf8')
  const bare = html.replace(/<script type="importmap">.*?<\/script>\r?\n/, '').replaceAll(/(href|src)="(?=(?:icon|font|style))/g, '$1="/')
  const usual = bare.replace('<html ', '<html data-usual="light" ') // as the site it is opened from
  if (bare.includes('importmap') || usual === bare) throw new Error('public/index.html changed')
  await rm(join(to, 'index.html'))
  await writeFile(join(to, 'app.html'), footed(usual))
  const added = await Promise.all([join(HERE, 'inner.css'), join(HERE, '../app/foot.css')].map((file) => readFile(file, 'utf8')))
  await writeFile(join(to, 'style.css'), [await readFile(join(to, 'style.css'), 'utf8'), ...added].join('\n'))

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
  for (const lang of /** @type {const} */ (['en', 'es', 'ja'])) {
    const other = lang === 'en' ? 'es' : 'en'
    // The rest of the site is not in Japanese yet.
    const values = { ...MINE[lang], ...links, privacy_at: lang === 'es' ? '/es/privacy/' : '/privacy/', lang, home: lang === 'es' ? '/es/' : '/', there: PLACES[other], other_lang: other }
    await mkdir(join(site, PLACES[lang]), { recursive: true })
    await writeFile(join(site, PLACES[lang], 'index.html'), template.replace(/{{(\w+)}}/g, (_, key) => String(/** @type {Record<string, any>} */ (values)[key] ?? (() => { throw new Error(`Unknown text: ${key}`) })())))
  }
}
