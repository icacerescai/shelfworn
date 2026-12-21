// A test installer, apart from the program: another name, identity, install folder, shortcuts and folder of data, and
// the commit it was made from written in About. It installs beside Shelfworn, and nothing of the program's own is touched.
//
//   node tools/test-installer.mjs [--out stages/test-installer]
//
// It writes the installer and its SHA-256 beside it.
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { shared, TEST, testConfig } from './test-installer-config.mjs'

const { values } = parseArgs({ options: { out: { type: 'string', default: 'stages/test-installer' } } })
const git = (/** @type {string[]} */ ...args) => spawnSync('git', args, { encoding: 'utf8' }).stdout.trim()
if (git('status', '--porcelain', '--untracked-files=no')) throw new Error('The working tree has changes: the commit written in About would not be what was built.')
const commit = git('rev-parse', 'HEAD').slice(0, 12)
const out = resolve(values.out, commit)
await rm(out, { recursive: true, force: true })
await mkdir(out, { recursive: true })
const program = await readFile('electron-builder.yml', 'utf8')
const config = testConfig(program, commit, out)
const same = shared(program, config, JSON.parse(await readFile('package.json', 'utf8')).name)
if (same.length) throw new Error(`The test installer would install over Shelfworn: it shares ${same.join(', ')}`)
const file = join(out, 'config.yml')
await writeFile(file, config)
const built = spawnSync(process.execPath, ['node_modules/electron-builder/cli.js', '--win', '--publish', 'never', '--config', file], { stdio: 'inherit' })
if (built.status !== 0) throw new Error('electron-builder failed')
const setup = join(out, TEST.artifactName)
const hash = createHash('sha256').update(await readFile(setup)).digest('hex').toUpperCase()
await writeFile(`${setup}.sha256`, `${hash}  ${TEST.artifactName}\n`)
console.log(`${setup}\nSHA-256 ${hash}\nfrom ${commit}`)
