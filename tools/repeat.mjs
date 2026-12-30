// Runs one check several times, to see whether it always says the same: a check that fails now and then stops everybody. Some at
// once, as many as this machine has room for, which also makes the page as slow as it is on GitHub's. Of one that fails all is shown.
//
//   node tools/repeat.mjs 4 tools/comics/play.mjs
//   node tools/repeat.mjs 4 tools/covers-come.mjs --only pc
import { spawn } from 'node:child_process'
import { availableParallelism } from 'node:os'

const [times, ...what] = process.argv.slice(2)
if (!(Number(times) > 0) || !what.length) throw new Error('how many times, and which check: node tools/repeat.mjs 4 tools/comics/play.mjs')
const from = performance.now()
const seconds = (/** @type {number} */ since) => `${((performance.now() - since) / 1000).toFixed(0)} s`
let [next, bad] = [1, 0]
/** @param {number} n */
const once = (n) => new Promise((/** @type {(value?: unknown) => void} */ done) => {
  const began = performance.now()
  const it = spawn(process.execPath, what, { stdio: ['ignore', 'pipe', 'pipe'] })
  let said = ''
  for (const out of [it.stdout, it.stderr]) out.on('data', (some) => { said += some })
  it.on('close', (status) => {
    if (status !== 0) bad++
    console.log(`${status === 0 ? 'ok' : `${said}\nFAILED`} ${n} of ${times}, ${seconds(began)}`)
    done()
  })
})
// Each has a browser whose picture the processor draws: four cores for each.
await Promise.all(Array.from({ length: Math.max(1, availableParallelism() >> 2) }, async () => { while (next <= Number(times)) await once(next++) }))
console.log(`${what.join(' ')}: ${Number(times) - bad} of ${times} well, in ${seconds(from)}`)
process.exit(bad ? 1 : 0)
