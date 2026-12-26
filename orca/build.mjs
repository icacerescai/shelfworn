// Reproducible de-vendored esbuild pipeline for the Shelfworn Orca plugin.
// SPDX-License-Identifier: GPL-3.0-or-later
//
// Usage:
//   node orca/build.mjs [--worker-out <path>]
//
// Builds directly from repo-root src/ and server/library/ with zero copied sources:
//   orca/panel/panel.js          Now Playing classic jewel-case panel
//   orca/panel/local.js          Shelfworn Local 3D shelf, direct audio & DJ scratch panel
//   orca/panel/feeder-worker.js  Web Worker wrapping src/players/feeder.js
//   orca/panel/reel-worklet.js   AudioWorklet bundling src/players/reel.js
//   orca/panel/assets/*          case.glb, double.glb, and public/font/*.woff2 + OFL*.txt
//
// Optional:
//   --worker-out <path>          Bundle orca/worker/main.mjs (including server/library/*)
//                                into a single Node 24 ESM file for packaged staging.

import { createHash } from 'node:crypto'
import { copyFile, mkdir, readdir, readFile, stat } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'
import { FILES } from '../src/lettering.js'

const ORCA_DIR = dirname(fileURLToPath(import.meta.url))
const ROOT_DIR = resolve(ORCA_DIR, '..')
const PANEL_DIR = join(ORCA_DIR, 'panel')
const MAX_PANEL_FILE_BYTES = 1024 * 1024 // Orca 1 MiB per-file panel limit

const rootPkg = JSON.parse(await readFile(join(ROOT_DIR, 'package.json'), 'utf8'))
const threePkg = JSON.parse(await readFile(join(ROOT_DIR, 'node_modules/three/package.json'), 'utf8'))

/** @param {string[]} argv */
function parseArgs(argv) {
  let workerOut = ''
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--worker-out' && argv[i + 1]) {
      workerOut = resolve(argv[++i])
    }
  }
  return { workerOut }
}

const { workerOut } = parseArgs(process.argv.slice(2))

const banner = [
  '/*!',
  ` * Shelfworn for Orca (${rootPkg.version})`,
  ' * SPDX-License-Identifier: GPL-3.0-or-later',
  ` * Built from repository src/ with three.js ${threePkg.version} (MIT),`,
  ' * AMD FidelityFX Super Resolution 1 EASU shader idea (MIT), and ALAC decoder (Apache-2.0).',
  ' * See ./LICENSES.md for complete notices.',
  ' */'
].join('\n')

/** Rewrite upstream root-relative model and font URLs inside src/ without editing src/. */
const ASSET_REWRITES = [
  ['/models/case.glb', './assets/case.glb'],
  ['/models/double.glb', './assets/double.glb'],
  ['/font/', './assets/font/']
]

/** @type {import('esbuild').Plugin} */
const addressesPlugin = {
  name: 'orca-addresses',
  setup(b) {
    b.onLoad({ filter: /\.js$/ }, async ({ path }) => {
      if (path.includes('node_modules')) return undefined
      const source = await readFile(path, 'utf8')
      let rewritten = source
      for (const [from, to] of ASSET_REWRITES) {
        if (rewritten.includes(from)) rewritten = rewritten.replaceAll(from, to)
      }
      if (rewritten === source) return undefined
      return { contents: rewritten, loader: 'js' }
    })
  }
}

/** Redirect src/sounds/open.js's ./mp4.js import to our read-only fMP4 wrapper without editing src/. */
const FMP4_WRAPPER = join(PANEL_DIR, 'src/local/fmp4.js')
/** @type {import('esbuild').Plugin} */
const fmp4Plugin = {
  name: 'orca-fmp4-reader',
  setup(b) {
    b.onResolve({ filter: /^\.\/mp4\.js$/ }, (args) => {
      if (/[\\/]src[\\/]sounds[\\/]open\.js$/u.test(args.importer)) {
        return { path: FMP4_WRAPPER }
      }
      return undefined
    })
  }
}

/** Inline repo-root package.json version into server/library/online.mjs when bundling the worker. */
const ONLINE_PKG_READ = "JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'))"
/** @type {import('esbuild').Plugin} */
const workerPkgPlugin = {
  name: 'orca-worker-pkg',
  setup(b) {
    b.onLoad({ filter: /server[\\/]library[\\/]online\.mjs$/ }, async ({ path }) => {
      const source = await readFile(path, 'utf8')
      if (!source.includes(ONLINE_PKG_READ)) {
        throw new Error(`Expected package.json read in ${path} changed; update orca/build.mjs`)
      }
      const contents = source.replace(ONLINE_PKG_READ, JSON.stringify({ version: rootPkg.version }))
      return { contents, loader: 'js' }
    })
  }
}

/** @param {string} filePath */
async function checkFile(filePath, { enforceLimit = true } = {}) {
  const bytes = await readFile(filePath)
  const info = await stat(filePath)
  if (enforceLimit && info.size >= MAX_PANEL_FILE_BYTES) {
    throw new Error(`File ${filePath} is ${info.size} bytes, exceeding Orca's 1 MiB per-file limit`)
  }
  return {
    file: filePath,
    bytes: info.size,
    sha256: createHash('sha256').update(bytes).digest('hex')
  }
}

/** @param {string} entry @param {string} outName */
async function buildPanelBundle(entry, outName) {
  const outFile = join(PANEL_DIR, outName)
  await build({
    entryPoints: [entry],
    outfile: outFile,
    bundle: true,
    format: 'esm',
    platform: 'browser',
    target: 'es2022',
    minify: true,
    legalComments: 'none',
    absWorkingDir: ROOT_DIR,
    banner: { js: banner },
    plugins: [addressesPlugin, fmp4Plugin],
    logLevel: 'warning'
  })
  return checkFile(outFile, { enforceLimit: true })
}

const bundles = []
bundles.push(await buildPanelBundle(join(PANEL_DIR, 'src/now-playing/main.js'), 'panel.js'))
bundles.push(await buildPanelBundle(join(PANEL_DIR, 'src/local/main.js'), 'local.js'))
bundles.push(await buildPanelBundle(join(PANEL_DIR, 'src/local/feeder-worker.js'), 'feeder-worker.js'))
bundles.push(await buildPanelBundle(join(ROOT_DIR, 'src/players/reel.js'), 'reel-worklet.js'))

// Stage 3D models and all src/lettering.js fonts + OFL notices from public/.
const assetsDir = join(PANEL_DIR, 'assets')
const fontDir = join(assetsDir, 'font')
await mkdir(fontDir, { recursive: true })

const stagedAssets = []
for (const model of ['case.glb', 'double.glb']) {
  const dest = join(assetsDir, model)
  await copyFile(join(ROOT_DIR, 'public/models', model), dest)
  stagedAssets.push(await checkFile(dest, { enforceLimit: true }))
}

const fontFiles = [...new Set(FILES.map(([, file]) => file.replace(/^\/font\//, '')))]
for (const fontFile of fontFiles) {
  const dest = join(fontDir, fontFile)
  await copyFile(join(ROOT_DIR, 'public/font', fontFile), dest)
  stagedAssets.push(await checkFile(dest, { enforceLimit: true }))
}
for (const name of (await readdir(join(ROOT_DIR, 'public/font'))).filter((f) => f.endsWith('.txt'))) {
  const dest = join(fontDir, name)
  await copyFile(join(ROOT_DIR, 'public/font', name), dest)
  stagedAssets.push(await checkFile(dest, { enforceLimit: true }))
}

let workerBundle = null
if (workerOut) {
  await mkdir(dirname(workerOut), { recursive: true })
  await build({
    entryPoints: [join(ORCA_DIR, 'worker/main.mjs')],
    outfile: workerOut,
    bundle: true,
    format: 'esm',
    platform: 'node',
    target: 'node24',
    minify: false,
    legalComments: 'none',
    absWorkingDir: ROOT_DIR,
    external: ['./build-identity.mjs'],
    plugins: [workerPkgPlugin],
    logLevel: 'warning'
  })
  workerBundle = await checkFile(workerOut, { enforceLimit: true })
}

console.log(JSON.stringify({
  version: rootPkg.version,
  threeVersion: threePkg.version,
  bundles,
  stagedAssetsCount: stagedAssets.length,
  workerBundle
}, null, 2))
