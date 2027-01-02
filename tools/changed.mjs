// What was changed here, put to the test in under two minutes: the types, the style, the unit tests, and in a hidden Chrome the
// checks that were themselves changed and one that uses the shelf. GitHub runs all that the change can break.
//
//   npm run changed
import { execFileSync, spawn } from 'node:child_process'
import { PARTS } from './page-checks.mjs'
import { TOGETHER } from './what-changed.mjs'

const MOST = 120 // seconds: no check of the page starts after them
const from = performance.now()
const seconds = () => (performance.now() - from) / 1000
const git = (/** @type {string[]} */ ...args) => execFileSync('git', args, { encoding: 'utf8' }).split('\n').map((line) => line.trim()).filter(Boolean)

// What it goes on top of: main or a version, whichever has the fewest changes left to it.
const [base] = git('for-each-ref', '--format=%(refname:short)', 'refs/remotes/origin')
  .filter((name) => name.startsWith('origin/') && TOGETHER.test(name.slice('origin/'.length)))
  .map((name) => ({ name, ahead: Number(git('rev-list', '--count', `${name}..HEAD`)) }))
  .sort((a, b) => a.ahead - b.ahead)
const changed = [...git('diff', '--name-only', '--no-renames', '--merge-base', base.name), ...git('ls-files', '--others', '--exclude-standard')]
console.log(`${changed.length} files changed since ${base.name}`)

/** @param {string} what @param {string[]} args @returns {Promise<boolean>} */
const run = (what, args) => new Promise((resolve) => {
  const start = seconds()
  let said = ''
  const child = spawn(process.execPath, args, { stdio: ['ignore', 'pipe', 'pipe'] })
  for (const out of [child.stdout, child.stderr]) out.on('data', (text) => { said += text })
  child.on('close', (code) => {
    if (code) console.log(said)
    console.log(`${code ? 'FAILED' : 'ok'} ${(seconds() - start).toFixed(0)} s: ${what}`)
    resolve(!code)
  })
})

const page = Object.values(PARTS).flat().filter((command) => changed.includes(command.split(' ')[1]))
if (changed.some((file) => /^(src|public|server)\//.test(file))) page.unshift('node tools/keyboard-flow.mjs')
/** One Chrome at a time. */
const pages = async () => {
  let right = true
  for (const command of new Set(page)) {
    if (seconds() > MOST) console.log(`left to GitHub: ${command}`)
    else right = await run(command, command.split(' ').slice(1)) && right
  }
  return right
}
const all = await Promise.all([
  run('types', ['node_modules/typescript/bin/tsc', '-p', '.', '--incremental', '--tsBuildInfoFile', 'dist/types.json']),
  run('style', ['node_modules/eslint/bin/eslint.js', '.', '--cache', '--cache-location', 'dist/style.json']),
  run('unit tests', ['--test', '--test-reporter=dot', 'test/*.test.mjs']),
  pages()
])
console.log(`${all.every(Boolean) ? 'All right' : 'Something FAILED'}, in ${seconds().toFixed(0)} s`)
process.exitCode = all.every(Boolean) ? 0 : 1
