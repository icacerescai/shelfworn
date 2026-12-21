// A test installer, apart from the program: another name, another identity, another folder of data, and the commit it
// was made from written in About. It is not installed here, and nothing of the program's own is touched.
//
//   node tools/test-installer.mjs [--out stages/test-installer]
//
// It writes the installer and its SHA-256 beside it.
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { parseArgs } from 'node:util'

const { values } = parseArgs({ options: { out: { type: 'string', default: 'stages/test-installer' } } })
const git = (/** @type {string[]} */ ...args) => spawnSync('git', args, { encoding: 'utf8' }).stdout.trim()
if (git('status', '--porcelain', '--untracked-files=no')) throw new Error('The working tree has changes: the commit written in About would not be what was built.')
const commit = git('rev-parse', 'HEAD').slice(0, 12)
const out = resolve(values.out, commit)
await rm(out, { recursive: true, force: true })
await mkdir(out, { recursive: true })
let config = await readFile('electron-builder.yml', 'utf8')
const change = (/** @type {RegExp} */ from, /** @type {string} */ to) => {
  if (!from.test(config)) throw new Error(`electron-builder.yml has no ${from}`)
  config = config.replace(from, to)
}
change(/^appId: .*$/m, 'appId: dev.shelfworn.test')
change(/^productName: .*$/m, 'productName: Shelfworn Test')
change(/^directories: .*$/m, `directories: { output: "${out.replaceAll('\\', '/')}", buildResources: desktop }`)
change(/artifactName: .*/, 'artifactName: Shelfworn-Test-Setup.exe')
change(/shortcutName: .*/, 'shortcutName: Shelfworn Test')
change(/include: desktop\/installer\.nsh/, 'include: desktop/test-installer.nsh')
config += `extraMetadata:\n  shelfwornBuild: ${commit}\n`
const file = join(out, 'config.yml')
await writeFile(file, config)
const built = spawnSync(process.execPath, ['node_modules/electron-builder/cli.js', '--win', '--publish', 'never', '--config', file], { stdio: 'inherit' })
if (built.status !== 0) throw new Error('electron-builder failed')
const setup = join(out, 'Shelfworn-Test-Setup.exe')
const hash = createHash('sha256').update(await readFile(setup)).digest('hex').toUpperCase()
await writeFile(`${setup}.sha256`, `${hash}  Shelfworn-Test-Setup.exe\n`)
console.log(`${setup}\nSHA-256 ${hash}\nfrom ${commit}`)
