// node web/mine/base.mjs [50|1000]: the PC's own library and page over the same made-up folder, to compare with.
import { execFile } from 'node:child_process'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { openPage } from '../../tools/browser.mjs'
import { openComics } from '../../server/library/comics/shelf.mjs'
import { openLibrary } from '../../server/library/library.mjs'
import { made } from './made.mjs'
const folder = await made(Number(process.argv[2]) || 1000)
const data = await mkdtemp(join(tmpdir(), 'mine-base-'))
const from = performance.now()
const [library, comics] = [await openLibrary({ data, find: async () => [] }), await openComics({ data })]
await Promise.all([library.setFolders([folder], true), comics.setFolders([folder], true)])
while (library.status().phase !== 'ready' || comics.status().phase !== 'ready') await new Promise((r) => setTimeout(r, 30))
console.log(`PC: whole read ${Math.round(performance.now() - from)} ms, ${library.albums.length} discs, ${comics.volumes.length} volumes`)
const { page, close } = await openPage({ width: 1280, height: 800, gpu: true, collection: library, library, comics, query: '' })
await page.evaluate(() => localStorage.setItem('collection', 'all'))
await page.reload()
await page.waitForFunction(() => /** @type {any} */ (window).cds?.shown?.(), { timeout: 30000 })
await new Promise((r) => setTimeout(r, 1200))
const root = page.browser().process()?.pid
const { stdout } = await promisify(execFile)('powershell', ['-NoProfile', '-Command', `$all = Get-CimInstance Win32_Process | Select-Object ProcessId, ParentProcessId, PrivatePageCount; $ids = @(${root}); do { $n = $ids.Count; $ids += @($all | Where-Object { $ids -contains $_.ParentProcessId -and $ids -notcontains $_.ProcessId } | ForEach-Object ProcessId) } while ($ids.Count -gt $n); [math]::Round(($all | Where-Object { $ids -contains $_.ProcessId } | Measure-Object PrivatePageCount -Sum).Sum / 1MB)`])
console.log(`PC: memory on the shelf ${stdout.trim()} MB, in the same Chrome, without the PC's server`)
await close()
await rm(data, { recursive: true, force: true })
process.exit()
