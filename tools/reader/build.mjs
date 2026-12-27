// node tools/reader/build.mjs [folder]: the trial page of the reader as a folder, dist/reader if none is said.
// `index.html` asks for its pages beside it; `reader-in-one-file.html` has them all inside, to be sent to a phone.
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'
import { BOOKS, drawBooks, nameOf } from './draw.mjs'

const HERE = dirname(fileURLToPath(import.meta.url))
const ROOT = resolve(HERE, '../..')
const NODE = join(ROOT, 'android/web/node')

/** @type {import('esbuild').BuildOptions} */
const shared = { bundle: true, format: 'iife', target: 'chrome111', minify: true, legalComments: 'none', absWorkingDir: ROOT, logLevel: 'warning', write: false }
/** What server/library/comics/ takes from Node, over the files that were picked. @type {import('esbuild').Plugin} */
const picked = {
  name: 'picked',
  setup(b) {
    b.onResolve({ filter: /^\.\/formats\.mjs$/ }, ({ importer }) => importer.endsWith('volume.mjs') ? { path: join(HERE, 'formats.js') } : undefined)
    b.onResolve({ filter: /^node:/ }, ({ path }) => ({ path: path === 'node:fs/promises' ? join(HERE, 'picked.js') : join(NODE, `${path.slice(5)}.js`) }))
  }
}
const textOf = async (/** @type {string} */ entry, /** @type {import('esbuild').BuildOptions} */ more = {}) => /** @type {import('esbuild').OutputFile[]} */ ((await build({ ...shared, ...more, entryPoints: [entry] })).outputFiles)[0].text

/** @param {string} to @param {boolean} [whole] also the one with everything inside */
export async function buildTrial(to, whole = true) {
  const pages = join(to, 'pages')
  await mkdir(pages, { recursive: true })
  const [sounds, decode, files, main, page, ...styles] = await Promise.all([
    Promise.all(['soft', 'crisp'].map(async (set) => [set, `data:audio/mpeg;base64,${await readFile(join(ROOT, `public/paper/${set}.mp3`), 'base64')}`])),
    textOf(join(ROOT, 'src/reader/decode.js')), textOf(join(HERE, 'files.js'), { plugins: [picked], inject: [join(NODE, 'globals.js')] }), textOf(join(HERE, 'main.js')),
    readFile(join(HERE, 'index.html'), 'utf8'), readFile(join(ROOT, 'src/reader/reader.css'), 'utf8'), readFile(join(HERE, 'trial.css'), 'utf8'), drawBooks(pages)
  ])
  const books = BOOKS.map(({ id, series, number, title, pages, rtl, at }) => ({ id, series, number, title, pages, rtl, at }))
  const script = `globalThis.TRIAL=${JSON.stringify({ decode, files, books, sounds: Object.fromEntries(sounds) })};${main}`.replaceAll('</script', '<\\/script')
  const filled = page.replace('/*STYLE*/', () => styles.slice(0, 2).join('\n')).replace('/*SCRIPT*/', () => script)
  await writeFile(join(to, 'index.html'), filled.replace('<!--PAGES-->', ''))
  if (!whole) return { script: script.length }
  const inside = await Promise.all(BOOKS.flatMap(({ id, pages: many }) => Array.from({ length: many }, async (_, n) => `<script type="text/plain" id="${nameOf(id, n)}">${await readFile(join(pages, nameOf(id, n)), 'base64')}</script>`)))
  await writeFile(join(to, 'reader-in-one-file.html'), filled.replace('<!--PAGES-->', () => inside.join('\n')))
  return { script: script.length }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const to = resolve(process.argv[2]?.startsWith('--') ? join(ROOT, 'dist/reader') : process.argv[2] ?? join(ROOT, 'dist/reader'))
  if (process.argv.includes('--again')) await rm(to, { recursive: true, force: true })
  const { script } = await buildTrial(to, !process.argv.includes('--quick'))
  if (!process.argv.includes('--quick')) console.log(`${to}\nits script: ${Math.round(script / 1024)} KB`)
}
