// node web/build.mjs: makes web/dist, the whole site as plain files, from the app's own engine (src/) and web/.
import { createHash } from 'node:crypto'
import { cp, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { dirname, extname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { brotliCompress, constants, gzip } from 'node:zlib'
import { build } from 'esbuild'
import sharp from 'sharp'
import { FILES } from '../src/lettering.js'
import { gainOf } from './app/loudness.js'
import { writeBook } from './books.mjs'
import { FRONT, SAYS } from './app/words.js'
import { buildFind, findLinks, findPaths } from './find/build.mjs'
import { buildMine, palettes, PLACES } from './mine/build.mjs'
import { sameAnywhere } from '../tools/ships.mjs'

const WEB = dirname(fileURLToPath(import.meta.url))
const ROOT = resolve(WEB, '..')
const DIST = join(WEB, 'dist')
const GOOGLE = 'google7450c9bd884d9220.html'
/** Where it will be: a link that is shared needs its picture's whole address. */
const SITE = 'https://shelfworn.dev'

/** Where the engine asks for one of these, it gets the page's own, which wraps it. */
const SEAMS = { './stage.js': 'stage.js', './players/player.js': 'player.js', './players/headset.js': 'headset.js', './quality.js': 'quality.js', './library.js': 'library.js', './settings.js': 'settings.js', './reader/reader.js': 'reader.js', './views/index.js': 'views.js', './layouts.js': 'layouts.js', './words.js': 'words.js', './signature.js': 'signature.js', './touches.js': 'touches.js' }
/** @type {import('esbuild').Plugin} */
const seams = {
  name: 'seams',
  setup(b) {
    b.onResolve({ filter: /^\.\// }, ({ path, importer }) => {
      const own = SEAMS[/** @type {keyof typeof SEAMS} */ (path)]
      return own && dirname(importer) === join(ROOT, 'src') ? { path: join(WEB, 'app/engine', own) } : undefined
    })
    // The brand's drawing is one file, for the page and for the worker that draws the signature: it is brought once.
    b.onResolve({ filter: /shelfworn-intro(\.[0-9A-F]{8})?\.js$/ }, () => ({ path: /** @type {{ to: string }} */ (assets.get(BRAND)).to, external: true }))
  }
}
const BRAND = '/brand/shelfworn-intro.js'

/** @type {import('esbuild').BuildOptions} */
const shared = { bundle: true, format: 'esm', target: 'es2022', minify: true, legalComments: 'none', absWorkingDir: ROOT, logLevel: 'warning' }

/**
 * What is asked for by an address written in the code. Cloudflare has browsers keep some kinds of files for hours,
 * so what can change carries its content in its name, and the code gets that name. And it keeps a copy near whoever asks
 * only of some kinds: .bin is one, .glb is not.
 * @type {Map<string, { bytes: Uint8Array, to: string, used: boolean }>}
 */
const assets = new Map()
/**
 * A cover is asked for by a name that has its content in it, which is what `hasCover` carries here, and in one of two
 * sizes. These are the app's own lines that ask for one.
 * @type {Map<string, { to: string, used: boolean }>}
 */
const lines = new Map([
  ["`/api/cover/${album.id}${reduced ? `?size=${size > 512 ? 1024 : 512}` : ''}`", { to: "`/covers/${reduced && size <= 512 ? 'small' : 'whole'}/${album.hasCover}.webp`", used: false }],
  ['`/api/cover/${id}?size=512`', { to: '`/covers/small/${album.hasCover}.webp`', used: false }],
  ['const answer = await fetch(`/api/comic/${id}/${n}`)', { to: 'const _p = globalThis.__webComicPages?.[id]; const _u = _p?.[n] ?? `/api/comic/${id}/${n}`; const answer = await fetch(_u)', used: false }],
  // Nothing is unpacked here, so there is nobody to ask how it goes.
  ['await fetch(`/api/comic-progress/${id}`).then((r) => (r.ok ? r.json() : null)).catch(() => null)', { to: 'null', used: false }],
  // A PDF is a file of the site, read by its parts; and on the shelf it wears the cover drawn for it, or pdf.js would be brought for that.
  ['const res = await fetch(`/api/comic-range/${id}?from=${from}&length=${length}`)', { to: 'const res = await globalThis.__webRange(id, from, length)', used: false }],
  ["if (volume.mode === 'pdf') return renderSinglePdfPage(id, n, maxSide)", { to: "if (volume.mode === 'pdf' && n > 0) return renderSinglePdfPage(id, n, maxSide)", used: false }]
])
const signed = (/** @type {string} */ path, /** @type {Uint8Array} */ bytes) => path.replace(/\.\w+$/, (end) => `.${createHash('sha256').update(bytes).digest('hex').slice(0, 8).toUpperCase()}${end}`)
function readdress(/** @type {string} */ text) {
  for (const [path, asset] of assets) {
    if (!text.includes(path)) continue
    asset.used = true
    text = text.replaceAll(path, asset.to)
  }
  for (const [line, swap] of lines) {
    if (!text.includes(line)) continue
    swap.used = true
    text = text.replaceAll(line, swap.to)
  }
  return text
}
/** @type {import('esbuild').Plugin} */
const addresses = {
  name: 'addresses',
  setup(b) {
    b.onLoad({ filter: /\.(js|css)$/ }, async ({ path }) => (path.includes('node_modules') ? undefined : { contents: readdress(await readFile(path, 'utf8')), loader: path.endsWith('.css') ? 'css' : 'js' }))
  }
}
// The faces, before the painter is built: it asks for them by their address, and the site keeps each under static/.
// The page's own first, because '/font/x' is also the end of '/static/font/x', which by then has its own name.
for (const [path, file] of /** @type {[string, string][]} */ ([['/static/font/schibsted-grotesk.woff2', '/font/schibsted-grotesk.woff2'], ...FILES.map(([, at]) => [at, at])])) {
  const bytes = await readFile(join(ROOT, 'public', file))
  assets.set(path, { bytes, to: signed(path.startsWith('/static/') ? path : `/static${path}`, bytes), used: false })
}
const drawing = (await build({ ...shared, entryPoints: [join(ROOT, 'public', BRAND)], write: false })).outputFiles[0]
assets.set(BRAND, { bytes: drawing.contents, to: signed(BRAND, drawing.contents), used: false })
const [painter, listen, decode, wearWorker, signer] = await Promise.all(['src/painter.js', 'src/players/listen.js', 'src/reader/decode.js', 'src/volume/wear-worker.js', 'src/signature-painter.js'].map(async (file) => (await build({ ...shared, entryPoints: [join(ROOT, file)], write: false, plugins: [seams, addresses] })).outputFiles[0]))
const choice = (await build({ ...shared, entryPoints: [join(WEB, 'app/choice.js')], write: false })).outputFiles[0]
const readerStyle = Buffer.from(readdress(await readFile(join(ROOT, 'src/reader/reader.css'), 'utf8')))
// It brings reader.css by a name beside its own, and here that file goes by its signed one.
const textSource = readdress(await readFile(join(ROOT, 'src/reader/text-reader.css'), 'utf8'))
if (!textSource.includes("@import 'reader.css';")) throw new Error('text-reader.css no longer imports reader.css the way the site rewrites it')
const textStyle = Buffer.from(textSource.replace("@import 'reader.css';", `@import '${signed('/src/reader/reader.css', readerStyle)}';`))
// pdf.js, for the sample PDF, and the app's own worker of it.
const [pdf, pdfWorking] = await Promise.all(['pdf.min.mjs', 'pdf.worker.min.mjs'].map((file) => readFile(join(ROOT, 'node_modules/pdfjs-dist/legacy/build', file))))
const pdfWorkingTo = signed('/vendor/pdfjs/build/pdf.worker.min.mjs', pdfWorking)
assets.set('/vendor/pdfjs/build/pdf.worker.min.mjs', { bytes: pdfWorking, to: pdfWorkingTo, used: false })
const pdfWorker = Buffer.from(readdress((await build({ ...shared, external: ['/vendor/*'], entryPoints: [join(ROOT, 'src/reader/pdf-worker.js')], write: false })).outputFiles[0].text))
const [softPaper, crispPaper] = await Promise.all(['public/paper/soft.mp3', 'public/paper/crisp.mp3'].map((file) => readFile(join(ROOT, file))))
const softPaperTo = signed('/paper/soft.mp3', softPaper)
const crispPaperTo = signed('/paper/crisp.mp3', crispPaper)
lines.set('`/paper/${sound}.mp3`', { to: `(sound === 'crisp' ? '${crispPaperTo}' : '${softPaperTo}')`, used: false })
for (const [path, bytes] of /** @type {[string, Uint8Array][]} */ ([
  ['/src/painter.js', painter.contents],
  ['/src/signature-painter.js', signer.contents],
  ['/src/players/listen.js', listen.contents],
  ['/src/reader/decode.js', decode.contents],
  ['/src/volume/wear-worker.js', wearWorker.contents],
  ['/src/reader/reader.css', readerStyle],
  ['/src/reader/text-reader.css', textStyle],
  ['/src/reader/pdf-worker.js', pdfWorker],
  ['/vendor/pdfjs/build/pdf.min.mjs', pdf],
  ['/models/case.glb', await readFile(join(ROOT, 'public/models/case.glb'))],
  // The app's, and after it what only the site has to know before its first picture.
  ['/theme-start.js', Buffer.concat(await Promise.all([join(ROOT, 'public/theme-start.js'), join(WEB, 'app/straight.js')].map((file) => readFile(file))))],
  ['/static/discord.jpg', await readFile(join(WEB, 'static/discord.jpg'))],
  ['/discord.js', await readFile(join(WEB, 'app/discord.js'))],
  ['/choice.js', choice.contents],
  ['/static/icon-180.png', await readFile(join(WEB, 'static/icon-180.png'))],
  ['/static/icono-32.svg', await readFile(join(WEB, 'static/icono-32.svg'))]
])) assets.set(path, { bytes, to: signed(path, bytes).replace(/\.glb$/, '.bin'), used: false })
assets.set('/paper/soft.mp3', { bytes: softPaper, to: softPaperTo, used: true })
assets.set('/paper/crisp.mp3', { bytes: crispPaper, to: crispPaperTo, used: true })
/** What is seen when the address is shared: in Japanese it has its own words. The page is told which (below). */
for (const file of ['share.jpg', 'share.ja.jpg']) {
  const bytes = await readFile(join(WEB, 'static', file))
  assets.set(`/static/${file}`, { bytes, to: signed(`/static/${file}`, bytes), used: true })
}
// The page of a lost address asks for the font by the name it has now.
const lostStyle = Buffer.from(readdress(await readFile(join(WEB, '404.css'), 'utf8')))
assets.set('/404.css', { bytes: lostStyle, to: signed('/404.css', lostStyle), used: false })
// That of the pages of web/find/, with the colours of the app's own.
const findStyle = (await build({ ...shared, entryPoints: [join(WEB, 'find/find.css')], write: false, external: ['/static/*'], plugins: [palettes, addresses] })).outputFiles[0].contents
assets.set('/find.css', { bytes: findStyle, to: signed('/find.css', findStyle), used: false })

await rm(DIST, { recursive: true, force: true })
await mkdir(join(DIST, 'api/tracks'), { recursive: true })
for (const size of ['small', 'whole']) await mkdir(join(DIST, 'covers', size), { recursive: true })

const app = await build({
  ...shared, entryPoints: { app: join(WEB, 'app/main.js'), site: join(WEB, 'app/site.css') }, outdir: DIST, splitting: true, metafile: true, plugins: [seams, addresses],
  entryNames: '[name].[hash]', chunkNames: 'part.[hash]', assetNames: '[name].[hash]', loader: { '.woff2': 'file', '.ogg': 'file', '.svg': 'file' }, external: ['/static/*'],
  // The app tells its server the language by a cookie: here there is no server to tell.
  define: { 'document.cookie': 'globalThis.untold', SHELFWORN_VERSION: JSON.stringify(JSON.parse(await readFile(join(ROOT, 'package.json'), 'utf8')).version) }
})
// Verify no three.js module is ever duplicated across chunks (and core three.js lives in exactly one shared chunk).
const threeSeen = new Map()
for (const [file, out] of Object.entries(/** @type {NonNullable<typeof app.metafile>} */ (app.metafile).outputs)) {
  for (const input of Object.keys(out.inputs)) {
    if (!input.includes('node_modules/three/')) continue
    const list = threeSeen.get(input) ?? []
    list.push(file)
    threeSeen.set(input, list)
  }
}
const dupThree = [...threeSeen.entries()].filter(([, files]) => files.length > 1)
if (dupThree.length) throw new Error(`three.js module duplicated across chunks: ${dupThree.map(([k, v]) => `${k} -> ${v.join(', ')}`).join('; ')}`)

const read = async (/** @type {string} */ file) => JSON.parse(await readFile(join(WEB, 'data', file), 'utf8'))
/** The samples, and the two cases that are the page's own tabs. @type {{ id: string, title: string, artist: string, year: number | null, licence?: string, page?: string, tracks: { title: string, seconds?: number, file?: string, lufs?: number }[] }[]} */
const discs = [...(await read('discs.json')), ...(await read('pages.json'))]
const music = new Set(await readdir(join(WEB, 'discs/audio')).catch(() => []))
const missing = discs.flatMap((d) => d.tracks).filter((t) => t.file && !music.has(t.file))
if (missing.length) console.warn(`${missing.length} tracks have no music here yet: node web/tools/music.mjs brings it`)
const json = (/** @type {string} */ at, /** @type {unknown} */ what) => writeFile(join(DIST, 'api', at), JSON.stringify(what))
/** The name each disc's cover goes by. @type {Map<string, string>} */
const covers = new Map()
// Only those of the discs on the shelf go out: the tools of tools/ paint with others there too.
for (const file of (await readdir(join(WEB, 'discs/covers'))).filter((f) => discs.some((d) => f === `${d.id}.webp`))) {
  const whole = await readFile(join(WEB, 'discs/covers', file))
  const small = await sharp(whole).resize(512, 512).webp({ quality: 80, effort: 6 }).toBuffer()
  const name = signed(file, Buffer.concat([whole, small]))
  covers.set(file.replace('.webp', ''), name.replace('.webp', ''))
  await Promise.all([writeFile(join(DIST, 'covers/whole', name), whole), writeFile(join(DIST, 'covers/small', name), small)])
}
await json('albums', discs.map(({ id, title, artist, year, tracks, licence, page }) => ({ id, title, artist, year, tracks: tracks.length, hasCover: covers.get(id), licence, page: page ?? (tracks.some((t) => t.file) ? '/credits.txt' : undefined) })))
/** Sample comics, manga and a book with signed covers and interior sample pages (loaded lazily after the first view). @type {{ id: string, series: string, number: number | null, title: string, author: string, pages: number, rtl: boolean, kind: 'manga' | 'comic' | 'book', samplePages?: number, mark: string, file?: string }[]} */
const comicDefs = await read('comics.json')
await mkdir(join(DIST, 'comics/covers'), { recursive: true })
await mkdir(join(DIST, 'comics/pages'), { recursive: true })
const comicsApi = []
for (const vol of comicDefs) {
  const fullCover = await readFile(join(WEB, 'comics/covers', `${vol.id}.webp`))
  const smallCover = await sharp(fullCover).resize(512).webp({ quality: 80, effort: 6 }).toBuffer()
  const coverName = signed(`/comics/covers/${vol.id}.webp`, smallCover)
  await writeFile(join(DIST, coverName), smallCover)
  const pageUrls = [coverName]
  // A whole book has its own file in web/books, and of the others only a few drawn pages are here.
  const whole = vol.file ? await writeBook(DIST, vol.id, join(WEB, 'books', vol.file)) : null
  for (let i = 1; i <= (vol.samplePages ?? 0); i++) {
    const bytes = await readFile(join(WEB, 'comics/pages', `${vol.id}-${i}.webp`))
    const name = signed(`/comics/pages/${vol.id}-${i}.webp`, bytes)
    await writeFile(join(DIST, name), bytes)
    pageUrls.push(name)
  }
  comicsApi.push({ id: vol.id, series: vol.series, number: vol.number, title: vol.title, author: vol.author, pages: vol.pages, rtl: vol.rtl, kind: vol.kind, mark: `${vol.mark}-${coverName.slice(-13, -5)}`, cover: coverName, samplePages: pageUrls, ...whole })
}
await json('comics', comicsApi)
await json('config', { output: 'direct', away: true })
await json('card', { free: null })
/** A sampler has tracks of other discs: each file is copied once. @type {Map<string, { file: string, gain: number }>} */
const sounds = new Map()
await mkdir(join(DIST, 'audio'))
for (const { file, lufs } of discs.flatMap((d) => d.tracks)) {
  if (!file || lufs === undefined || !music.has(file)) continue
  const bytes = await readFile(join(WEB, 'discs/audio', file))
  const to = signed(`/audio/${file}`, bytes)
  sounds.set(file, { file: to, gain: gainOf(lufs) })
  await writeFile(join(DIST, to), bytes)
}
for (const { id, tracks } of discs) {
  await json(`tracks/${id}`, tracks.map(({ title, seconds = 0, file = '' }, i) => ({ id: `${id}-${i + 1}`, title, seconds, ...sounds.get(file) })))
}
await Promise.all([
  ...[...assets.values()].map(async ({ to, bytes }) => {
    await mkdir(dirname(join(DIST, to)), { recursive: true })
    await writeFile(join(DIST, to), bytes)
  }),
  mkdir(join(DIST, 'static/font'), { recursive: true }).then(async () => {
    for (const file of (await readdir(join(ROOT, 'public/font'))).filter((name) => name.endsWith('.txt'))) await cp(join(ROOT, 'public/font', file), join(DIST, 'static/font', file))
  }),
  cp(join(WEB, 'static/favicon.ico'), join(DIST, 'favicon.ico')),
  // Google's proof that the site is ours, as Google gave it. It looks again from time to time, so it stays in every version.
  cp(join(WEB, 'static', GOOGLE), join(DIST, GOOGLE)),
  readFile(join(WEB, '404.html'), 'utf8').then((page) => writeFile(join(DIST, '404.html'), readdress(page))),
  writeFile(join(DIST, 'robots.txt'), `User-agent: *\nAllow: /\nSitemap: ${SITE}/sitemap.xml\n`),
  writeFile(join(DIST, 'sitemap.xml'), `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${[...Object.values(FRONT), ...findPaths].map((path) => `  <url><loc>${SITE}${path}</loc></url>\n`).join('')}</urlset>\n`),
  // What the site counts, in words, in each language.
  ...[['privacy.html', 'privacy'], ['privacy.es.html', 'es/privacy']].map(([from, to]) => readFile(join(WEB, from), 'utf8').then(async (page) => {
    await mkdir(join(DIST, to), { recursive: true })
    await writeFile(join(DIST, to, 'index.html'), readdress(page).replaceAll('{{here}}', SITE))
  })),
  readFile(join(WEB, 'discord.html'), 'utf8').then(async (page) => {
    await mkdir(join(DIST, 'discord'))
    await writeFile(join(DIST, 'discord/index.html'), readdress(page).replaceAll('{{here}}', SITE))
  }),
  cp(join(WEB, 'data/support.json'), join(DIST, 'support.json')),
  Promise.all(['web/CREDITS.md', 'node_modules/three/LICENSE', 'licenses/fsr1.txt'].map((file) => readFile(join(ROOT, file), 'utf8'))).then(([ours, three, stretch]) => writeFile(join(DIST, 'credits.txt'), `${ours}\n\nthree.js\n\n${three}\n\nFidelityFX Super Resolution 1\n\n${stretch}`))
])

const made = Object.entries(/** @type {NonNullable<typeof app.metafile>} */ (app.metafile).outputs)
const named = (/** @type {RegExp} */ what) => `/${made.map(([file]) => file.split('/').at(-1) ?? '').find((name) => what.test(name))}`
/** The buttons under what is in the hand are the app's, as its page has them: what the site has of its own is the licence of the music. */
const appPage = (await readFile(join(ROOT, 'public/index.html'), 'utf8')).replaceAll('\r\n', '\n')
const closeUp = /<div id="close-up" hidden>\n[\s\S]*?\n<\/div>/.exec(appPage)?.[0].replace(/\n<\/div>$/, '\n  <a id="licence" target="_blank" rel="noopener" hidden></a>\n</div>')
if (!closeUp) throw new Error('public/index.html has no #close-up as build.mjs looks for it')
/** Each page has its own address, metadata and real text before JavaScript runs. */
const template = readdress(await readFile(join(WEB, 'index.html'), 'utf8')).replaceAll('{{here}}', SITE)
const languages = {
  en: { title: 'Music player, comic reader and EPUB reader | Shelfworn', share_title: 'Shelfworn: music player, comic and manga reader, EPUB reader', description: 'Free on Windows and Android, and in your browser on Mac, Linux, iPhone and iPad. Your music, comics and books on a 3D shelf.', share_alt: 'The Shelfworn logo, Your collection, back on the shelf, and Music, Comics and manga, Books, beside a CD case, a manga volume and a book', locale: 'en_US', noscript_description: 'Free for Windows and Android: a music player (FLAC, MP3), a comic and manga reader (CBZ, CBR) and an EPUB reader. Your own files on a 3D shelf.', noscript_javascript: 'The interactive collection on this page needs JavaScript.', artists: 'other people', features: ['Plays FLAC, WAV, MP3, M4A, Ogg Vorbis and Opus files as CD cases on a 3D shelf', 'Opens comics and manga in CBZ, CBR, CB7, CBT, ZIP, PDF and image folders, in either reading direction', 'Opens EPUB and PDF books', 'Shows lyrics from the song or from an .lrc file'] },
  es: { title: 'Reproductor de música, lector de cómics y EPUB | Shelfworn', share_title: 'Shelfworn: reproductor de música, lector de cómics, manga y EPUB', description: 'Gratis en Windows y Android, y en el navegador en Mac, Linux, iPhone y iPad. Tu música, cómics y libros en un estante 3D.', share_alt: 'El logo de Shelfworn y, en inglés, Tu colección, de vuelta en el estante, y Música, Cómics y manga, Libros, junto a una caja de CD, un tomo de manga y un libro', locale: 'es_AR', noscript_description: 'Gratis para Windows y Android: reproductor de música (FLAC, MP3), lector de cómics y manga (CBZ, CBR) y lector de EPUB. Tus archivos en un estante 3D.', noscript_javascript: 'La colección interactiva de esta página necesita JavaScript.', artists: 'otras personas', features: ['Reproduce archivos FLAC, WAV, MP3, M4A, Ogg Vorbis y Opus como cajas de CD en un estante 3D', 'Abre cómics y manga en CBZ, CBR, CB7, CBT, ZIP, PDF y carpetas de imágenes, en los dos sentidos de lectura', 'Abre libros EPUB y PDF', 'Muestra la letra que está en la canción o en un archivo .lrc'] },
  ja: { title: '音楽プレーヤー、マンガ ビューアー、EPUB リーダー | Shelfworn', share_title: 'Shelfworn: 音楽プレーヤー、マンガとコミックのビューアー、EPUB リーダー', description: 'Windows と Android ではアプリで、Mac、Linux、iPhone、iPad ではブラウザーで、無料で使えます。手元にある音楽、マンガ、本が 3D の棚に並びます。', share_alt: 'Shelfworn のロゴと、「コレクションを、もう一度棚に」「音楽 · マンガ、コミック · 本」の文字。横に CD ケース、マンガ、本', locale: 'ja_JP', noscript_description: 'Windows と Android で無料で使える、音楽プレーヤー (FLAC、MP3)、マンガとコミックのビューアー (CBZ、CBR)、EPUB リーダーです。手元にあるファイルが 3D の棚に並びます。', noscript_javascript: 'このページのコレクションを動かすには JavaScript が必要です。', artists: 'さまざまなアーティスト', features: ['FLAC、WAV、MP3、M4A、Ogg Vorbis、Opus のファイルを、3D の棚に並ぶ CD ケースとして再生', 'CBZ、CBR、CB7、CBT、ZIP、PDF、画像のフォルダーのマンガとコミックを、右開きでも左開きでも表示', 'EPUB と PDF の本を表示', '曲に入っている歌詞や .lrc ファイルの歌詞を表示'] }
}
/** The covers of the made-up shelf, a volume among every few discs, as many as fill the largest window behind the door. */
const hung = [...covers.values()].map((name) => `/covers/small/${name}.webp`)
for (const [i, { cover }] of comicsApi.entries()) hung.splice(i * 3 + 1, 0, cover)
const wall = Array.from({ length: 84 }, (_, i) => `<img src="${hung[i % hung.length]}" alt="">`).join('')
const support = await read('support.json')
const { version } = JSON.parse(await readFile(join(ROOT, 'package.json'), 'utf8'))
/** @param {import('./app/words.js').Language} lang */
function page(lang) {
  const words = languages[lang]
  const path = FRONT[lang]
  const share = /** @type {{ to: string }} */ (assets.get(lang === 'ja' ? '/static/share.ja.jpg' : '/static/share.jpg')).to
  const alternate_locales = Object.values(languages).filter((other) => other !== words).map(({ locale }) => `<meta property="og:locale:alternate" content="${locale}" />`).join('\n')
  const data = { '@context': 'https://schema.org', '@type': 'SoftwareApplication', name: 'Shelfworn', operatingSystem: 'Windows 10, Windows 11, Android 8 or newer', applicationCategory: 'MultimediaApplication', description: words.description, url: `${SITE}${path}`, downloadUrl: [support.links.windows, support.links.portable, support.links.android].filter(Boolean), softwareVersion: version, inLanguage: Object.keys(languages), license: 'https://spdx.org/licenses/GPL-3.0-or-later.html', image: `${SITE}${share}`, featureList: words.features, sameAs: support.links.source, offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' } }
  const primarySupport = support.links?.fourthwall || support.links?.sponsors || support.sponsors
  const noscript_support = primarySupport ? ` · <a href="${primarySupport}">${support.links?.fourthwall ? SAYS[lang].support_card_paypal : SAYS[lang].donate}</a>` : ''
  const values = { ...SAYS[lang], ...support.links, noscript_support, ...words, share, alternate_locales, lang, own_shelf_at: PLACES[lang], find_links: findLinks, wall, url: `${SITE}${path}`, structured_data: JSON.stringify(data).replaceAll('<', '\\u003c'), close_up: closeUp, app: named(/^app\..*\.js$/), site: named(/^site\..*\.css$/) }
  return template.replace(/{{(\w+)}}/g, (_, key) => String(/** @type {Record<string, string>} */ (values)[key] ?? (() => { throw new Error(`Unknown page value: ${key}`) })()))
    .replace(/(<(\w+)[^>]* data-say="(\w+)"[^>]*>)[^<]*(<\/\2>)/g, (_, opens, _tag, key, closes) => opens + SAYS[lang][/** @type {keyof typeof SAYS.en} */ (key)].replace('{artists}', words.artists) + closes)
}
await buildFind(DIST, { site: SITE, links: support.links, signed, readdress })
const html = Object.entries(FRONT).map(([lang, path]) => ({ path, text: page(/** @type {keyof typeof FRONT} */ (lang)) }))
const lost = [...assets, ...lines].filter(([, { used }]) => !used).map(([path]) => path)
if (lost.length) throw new Error(`Nobody asks for ${lost.join(', ')}: its address changed in the code, and build.mjs has the old one`)
for (const { path, text } of html) {
  await mkdir(join(DIST, path), { recursive: true })
  await writeFile(join(DIST, path, 'index.html'), text)
}

// A person's own folder on the shelf, at /mine/, /es/mine/ and /ja/mine/.
await buildMine(DIST, support.links)

// Made small here, once, so the home server only hands them over. Not support.json: it can be changed where it is served.
const SMALLER = new Set(['.js', '.mjs', '.glb', '.wasm', '.css', '.html', '.svg', '.bin', '.json', '.txt'])
const [br, gz] = [promisify(brotliCompress), promisify(gzip)]
await sameAnywhere([DIST])
for (const entry of await readdir(DIST, { recursive: true, withFileTypes: true })) {
  if (!entry.isFile() || !SMALLER.has(extname(entry.name)) || entry.name === 'support.json') continue
  const file = join(entry.parentPath, entry.name)
  const bytes = await readFile(file)
  await Promise.all([
    br(bytes, { params: { [constants.BROTLI_PARAM_QUALITY]: 11 } }).then((b) => writeFile(`${file}.br`, b)),
    gz(bytes, { level: 9 }).then((b) => writeFile(`${file}.gz`, b))
  ])
}
console.log('web/dist is ready')
