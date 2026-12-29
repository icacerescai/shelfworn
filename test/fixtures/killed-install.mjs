// Puts in place an update that is already downloaded, and dies after so many of the things it does to the disk, as when the power goes.
import disk from 'node:fs/promises'
import { syncBuiltinESMExports } from 'node:module'

const [folder, launcher, key, after] = process.argv.slice(2)
let left = Infinity
const steps = /** @type {Record<string, any>} */ (disk)
for (const name of ['rename', 'rm', 'unlink', 'writeFile', 'copyFile', 'link', 'mkdir']) {
  const real = steps[name]
  steps[name] = async (/** @type {any[]} */ ...what) => {
    const done = await real(...what)
    if (--left === 0) process.kill(process.pid, 'SIGKILL')
    return done
  }
}
syncBuiltinESMExports()
const { createUpdater } = await import('../../desktop/updater.mjs')
const updater = createUpdater({ source: { list: '', files: '', keys: [key] }, version: '0.5.2', kind: 'portable', folder, launcher, fetch, leave() {} })
await updater.settle()
left = Number(after)
const { at } = await updater.install()
console.log(at)
