// node server/index.mjs [--open]: serves the page and, with --open, shows it in its own window.
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { createApp } from './app.mjs'
import { freeOnCard } from './card.mjs'
import { openComics } from './library/comics/shelf.mjs'
import { openLibrary } from './library/library.mjs'
import { createLrclib } from './library/lrclib.mjs'
import { createOnline } from './library/online.mjs'
import { chooseFolder } from './library/scan.mjs'
import { closeBrowser, closeLeftover, openWindow } from './window.mjs'

const PORT = Number(process.env.PORT) || 47800
const address = `http://127.0.0.1:${PORT}/`
const open = process.argv.includes('--open')
const extra = process.argv.filter((a) => a.startsWith('--window-'))

/** @type {NodeJS.Timeout | undefined} */
let leaving
/** Opened from the shortcut there is no console to close: it stops with its last window. */
function onWindows(/** @type {number} */ windows) {
  clearTimeout(leaving)
  if (!open || windows > 0) return
  // A reload closes and opens again at once.
  leaving = setTimeout(async () => {
    closeBrowser()
    await Promise.all([library.settle(), comics.close()])
    process.exit()
  }, 1500)
}

// Optional: { "output": "aimp" } lets AIMP make the sound, through B-Side, instead of the page.
// And { "outside": "the-pc.example.ts.net" }: the one name a telephone may come by, through something
// that brings it over HTTPS to the next port, which is only for that: there it can look and listen, and
// nothing it says of itself opens AIMP or the rest of the PC.
const { output = 'direct', outside = '' } = JSON.parse(await readFile(new URL('../config.json', import.meta.url), 'utf8').catch(() => '{}'))
if (typeof outside !== 'string' || !/^([a-z0-9-]+(\.[a-z0-9-]+)+(:\d+)?)?$/.test(outside)) throw new Error('config.json: "outside" is one whole name in small letters, like the-pc.example.ts.net')
const { shrink } = outside ? await import('./shrink.mjs') : { shrink: undefined }

void freeOnCard() // wakes the card, so the page has its answer sooner
// Somebody who had B-Side already said where the music is.
const library = await openLibrary({ before: join(process.env.LOCALAPPDATA || '', 'B-Side', 'cache', 'library.json') })
const comics = await openComics()
const app = createApp(library, { output, onWindows, library, comics, choose: chooseFolder })
if (outside) {
  const away = createApp(library, { outside, shrink })
  away.on('error', (error) => console.error(`Nobody can come from outside: ${error.message}`))
  away.listen(PORT + 1, '127.0.0.1', () => console.log(`For ${outside}: http://127.0.0.1:${PORT + 1}/`))
}
void library.refresh().catch(console.error)
void comics.refresh()
library.watch()
library.complete(createOnline())
library.useLyrics(createLrclib())
app.on('error', (/** @type {NodeJS.ErrnoException} */ error) => {
  if (error.code !== 'EADDRINUSE') throw error
  console.log(`Already open at ${address}`)
  if (open) openWindow(address, extra)
})
app.listen(PORT, '127.0.0.1', () => {
  console.log(address)
  if (!open) return
  closeLeftover()
  openWindow(address, extra)
})
