/* global process, console */
// Alternate baseline and candidate to reduce time-of-day and thermal bias. No child runs overlap.
import { appendFile, readFile, writeFile } from 'node:fs/promises'
import { spawn } from 'node:child_process'
import { basename, dirname, resolve } from 'node:path'

const flags = process.argv.slice(2).filter(arg => arg.startsWith('--'))
const paths = process.argv.slice(2).filter(arg => !arg.startsWith('--')).map(path => resolve(path))
if (paths.length !== 2 || paths[0] === paths[1] || paths.some(path => dirname(path) !== resolve('docs') || !basename(path).startsWith('cover-paired-'))) throw new Error('Give two distinct docs/cover-paired-*.jsonl paths')
const resume = flags.includes('--resume')
const completed = await Promise.all(paths.map(async path => {
  if (!resume) { await writeFile(path, '', { flag: 'wx' }); return [] }
  const text = await readFile(path, 'utf8')
  return text.split(/\r?\n/).filter(Boolean).map(line => JSON.parse(line))
}))
const images = flags.includes('--small') ? ['small'] : flags.includes('--large') ? ['large'] : ['small', 'large']
const chosen = flags.find(arg => arg.startsWith('--case='))?.slice(7).split(',')
if (chosen && (chosen.length !== 3 || !['40', '500'].includes(chosen[0]) || !['small', 'large'].includes(chosen[1]) || !['4', '6'].includes(chosen[2]))) throw new Error('Invalid --case')
const cases = chosen ? [[Number(chosen[0]), chosen[1], Number(chosen[2])]] : flags.includes('--smoke') ? [[40, 'small', 4]] : flags.includes('--short') ? [[40, 'small', 4], [40, 'large', 4]] : flags.includes('--windows') ? [[40, 'large', 4]] : [40, 500].flatMap(n => images.flatMap(image => [4, 6].map(slow => [n, image, slow])))
const repeats = flags.includes('--smoke') ? 1 : 5

async function run(which, scenario, repeat) {
  const args = ['benchmarks/cover-speed.mjs', `--case=${scenario.join(',')}`, '--repeats=1', ...(flags.includes('--windows') ? ['--windows'] : []), ...(flags.includes('--software') ? ['--software'] : []), ...(which === 0 ? ['--baseline'] : [])]
  const child = spawn(process.execPath, args, { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
  let output = ''
  let errors = ''
  child.stdout.setEncoding('utf8').on('data', chunk => { output += chunk })
  child.stderr.setEncoding('utf8').on('data', chunk => { errors += chunk })
  const code = await new Promise((done, failed) => { child.once('error', failed); child.once('close', done) })
  if (code !== 0) throw new Error(`Benchmark child failed (${code}): ${errors}`)
  const rows = output.trim().split(/\r?\n/).filter(Boolean).map(line => ({ ...JSON.parse(line), repeat }))
  if (rows.length !== 2) throw new Error(`Expected two openings, got ${rows.length}: ${errors}`)
  await appendFile(paths[which], rows.map(row => JSON.stringify(row)).join('\n') + '\n')
}

for (const scenario of cases) for (let repeat = 1; repeat <= repeats; repeat++) {
  for (const which of repeat % 2 ? [0, 1] : [1, 0]) {
    const matching = completed[which].filter(row => row.n === scenario[0] && row.image === scenario[1] && row.slow === scenario[2] && row.repeat === repeat)
    if (matching.length === 2 && matching.some(row => row.opening === 'cold') && matching.some(row => row.opening === 'second')) continue
    if (matching.length) throw new Error(`Incomplete or duplicate pair in ${paths[which]} for ${scenario.join('/')} repeat ${repeat}`)
    await run(which, scenario, repeat)
  }
  console.log(`${scenario.join('/')} repeat ${repeat}/${repeats}`)
}
