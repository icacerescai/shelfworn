// node tools/backdrops/try-room.mjs [soft|medium|strong] [--check]: opens the real window of Shelfworn with a made-up collection and the room behind the shelf, to try it by hand.
// Its data is in a folder of its own, stages/fondos-052/probar: neither the installed Shelfworn nor anybody's music is looked at. It goes on by itself once it is open.
// `--check`: beyond every screen and silent, to see that it opens as it should, and it is closed.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { existsSync, readdirSync } from 'node:fs'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { openComics } from '../../server/library/comics/shelf.mjs'
import { openLibrary } from '../../server/library/library.mjs'
import { openProgram } from '../app.mjs'
import { leaveIfPlaying, STAGE, wait } from './app.mjs'
import { makeCollection } from './collection.mjs'

leaveIfPlaying()
const ROOT = fileURLToPath(new URL('../../', import.meta.url))
const check = process.argv.includes('--check')
const room = process.argv.includes('soft') ? 'room-soft' : process.argv.includes('strong') ? 'room-strong' : 'room'
// This folder may have no Electron of its own: any other of the project's folders on this PC lends it.
const beside = join(ROOT, '..')
const electron = [ROOT, ...readdirSync(beside).map((name) => join(beside, name))].map((at) => join(at, 'node_modules/electron/dist/electron.exe')).find(existsSync)
if (!electron) throw new Error('There is no Electron here: npm install')

const home = join(STAGE, 'probar')
const data = join(home, 'data')
if (!existsSync(join(data, 'ready.txt'))) {
  console.log('making the made-up collection, only this time')
  const { music, comics: folder } = await makeCollection(join(STAGE, 'work/collection'))
  await mkdir(data, { recursive: true })
  await writeFile(join(data, 'settings.json'), JSON.stringify({ folders: [], online: false, lookupConsent: 'answered' })) // nobody is asked about discs that do not exist
  const library = await openLibrary({ data, before: '' })
  await library.setFolders([music])
  await library.refresh()
  await library.settle()
  const comics = await openComics({ data })
  await comics.setFolders([folder])
  await comics.settled()
  for (const { id, series } of comics.volumes) if (!/^[A-Z0-9 ]+$/.test(series)) await comics.setKind(id, 'book')
  await comics.close()
  await writeFile(join(data, 'ready.txt'), 'made up by tools/backdrops/try-room.mjs')
}
const settings = JSON.parse(await readFile(join(data, 'settings.json'), 'utf8'))
assert.ok(settings.folders.every((/** @type {string} */ f) => f.startsWith(STAGE.slice(0, -1))), 'only made-up music')
const env = { SHELFWORN_DATA: data, LOCALAPPDATA: join(home, 'local'), SHELFWORN_ROOM: room }
const main = fileURLToPath(new URL('./window.mjs', import.meta.url))
if (check) {
  const it = await openProgram({ program: electron, flags: [main], env })
  try {
    await it.page.waitForFunction(() => /** @type {any} */ (window).cds?.begun && /** @type {any} */ (window).cds.backdrop.get(), { timeout: 60000 })
    await it.page.waitForFunction(() => /** @type {any} */ (window).cds.comics?.items.length, { timeout: 60000 })
    await wait(4000)
    console.log(await it.page.evaluate(() => {
      const { cds } = /** @type {any} */ (window)
      return JSON.stringify({ room: cds.backdrop.get(), settled: cds.backdrop.settled(), discs: cds.albums.length, volumes: cds.comics.items.length, tutorial: localStorage.getItem('tutorial'), dialogs: document.querySelectorAll('dialog[open]').length })
    }))
    await it.page.screenshot({ path: join(STAGE, 'work/window.png') })
  } finally {
    await it.close().catch(() => it.child.kill())
  }
  process.exit()
}
spawn(electron, [main], { env: { ...process.env, ...env }, detached: true, stdio: 'ignore' }).unref()
console.log(`open, with ${room}. Its own data: ${data}`)
process.exit()
