// What a check leaves in the temporary folder goes when it ends, also when it fails. Importing this gives the run a folder of
// its own in there, and that is the temporary one from then on, for this program and for those it opens: Chrome, Electron,
// Shelfworn. That one is removed, whole, and no other: what was there before is somebody else's. With KEEP=1 it stays.
//
// `npm test` has it too, once for each file. One that is killed cleans nothing, but whoever ran it does, if it has this.
import { spawn } from 'node:child_process'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'

const folder = mkdtempSync(join(tmpdir(), 'sw-')) // short: some of what is made inside comes close to the longest path of Windows
process.env.TEMP = process.env.TMP = process.env.TMPDIR = folder

process.once('exit', () => {
  if (process.env.KEEP === '1') return void console.error(`kept: ${folder}`)
  try { rmSync(folder, { recursive: true, force: true, maxRetries: 2, retryDelay: 100 }) } catch { /* something in it is open yet */ }
  if (!existsSync(folder)) return
  // A Chrome that is still closing: another waits for it, a minute at most, and nobody waits for that one.
  const later = 'const { rmSync } = require("fs"), until = Date.now() + 60000; (function again() { try { rmSync(process.argv[1], { recursive: true, force: true }) } catch { if (Date.now() < until) setTimeout(again, 500) } })()'
  spawn(process.execPath, ['-e', later, folder], { detached: true, stdio: 'ignore', windowsHide: true, cwd: dirname(process.execPath) }).unref() // from elsewhere: where a program stands cannot be removed
})
for (const signal of /** @type {const} */ (['SIGINT', 'SIGTERM', 'SIGHUP'])) {
  process.on(signal, () => { if (process.listenerCount(signal) === 1) process.exit(1) }) // whoever listens too ends it their way
}
