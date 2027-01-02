// What goes wrong on a telephone when things are not as they should be: a large collection shuffled, a PDF of 300 MB, folders
// that come and go, an app that Android ends behind the picker, no memory and no space, and Android's own buttons over the
// app's, and the whole screen on one with its camera in it. It says what it saw and takes
// pictures; only what is sure to be wrong makes it fail. On an emulator with root, with nothing of value on it.
//
//   node tools/android-qa.mjs <app.apk> --part shuffle | book | folders | low | sound | bars | full | hidden
import './own-folder.mjs'
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { cp, mkdir, mkdtemp, open, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs, promisify } from 'node:util'
import { countCard, inMB } from './card-memory.mjs'
import { adbWithin, canSee, centreOf, doorTo, nodesOf, pageAt, until, wait } from './android-press.mjs'
import { soundingFlac, wavFile, wordsFile } from './made.mjs'
import { bookOf, zipOf } from './reader/zip.mjs'

const { values, positionals: [apk] } = parseArgs({ allowPositionals: true, options: { part: { type: 'string', default: 'folders' }, app: { type: 'string', default: 'dev.shelfworn.app' } } })
const [APP, PART] = [values.app, values.part]
const SHOTS = fileURLToPath(new URL('../shots/qa/', import.meta.url))
const { adb, shell } = adbWithin(300000)
const shot = async (/** @type {string} */ name) => writeFile(join(SHOTS, `${name}.png`), await adb('exec-out', 'screencap', '-p'))
const began = performance.now()
const said = /** @type {string[]} */ ([])
const say = (/** @type {string} */ text) => {
  said.push(text)
  console.log(`qa  ${((performance.now() - began) / 1000).toFixed(0)} s  ${text}`)
}
/** What it finds is not thrown at once: the rest is looked at too. @type {string[]} */
const wrong = []
const holds = (/** @type {unknown} */ yes, /** @type {string} */ text) => { say(`${yes ? 'ok   ' : 'WRONG'} ${text}`); if (!yes) wrong.push(text) }
// --- The page ----------------------------------------------------------------------------------------------
const { connect, page, send, close } = doorTo({ adb, shell, app: APP, port: 9334, answer: 90000, where: (url) => url.startsWith('https://appassets'), ms: 60000 })
// `shown`: and the signature has left, which takes every press while it is over the shelf.
const state = () => page(() => {
  const { cds } = /** @type {any} */ (window)
  return { shown: Boolean(cds?.shown()) && !document.getElementById('signature'), dialog: [...document.querySelectorAll('dialog[open]')].at(-1)?.id ?? '', discs: cds?.albums.length ?? 0, out: Boolean(cds?.state.chosen), collection: cds?.collection, comics: cds?.comics?.state() ?? null, note: document.getElementById('note')?.classList.contains('on') ? document.getElementById('note-says')?.textContent : '' }
})
const tap = async (/** @type {{ x: number, y: number }} */ { x, y }) => { const [k, from] = [await page('devicePixelRatio'), await pageAt(shell)]; await shell(`input tap ${Math.round(from.x + x * k)} ${Math.round(from.y + y * k)}`) }
const middle = (/** @type {string} */ selector) => until(() => page((/** @type {string} */ s) => {
  const r = document.querySelector(s)?.getBoundingClientRect()
  return r?.width ? { x: r.x + r.width / 2, y: r.y + r.height / 2 } : null
}, selector), selector)
/** The library, asked as the page asks. @param {string} url @param {object} [how] */
const library = (url, how = {}) => page((/** @type {string} */ url, /** @type {string} */ body) => new Promise((done) => {
  const [api, answers] = [new BroadcastChannel('api'), new BroadcastChannel('api check')]
  const name = `check ${Math.random()}`
  answers.onmessage = ({ data }) => { if (data.answer !== name) return; api.postMessage({ came: name }); api.close(); answers.close(); done(typeof data.body === 'string' ? JSON.parse(data.body) : data.status) }
  api.postMessage({ ask: name, url, method: 'POST', body })
}), url, JSON.stringify(how))

// --- Android ----------------------------------------------------------------------------------------------
const onScreen = async (/** @type {RegExp} */ text) => {
  // On Android 14 it falls now and then while the screen changes, and what it said before would be taken for now.
  await until(async () => /dumped/.test(await shell('rm -f /sdcard/ui.xml; uiautomator dump /sdcard/ui.xml')), 'what is on the screen')
  return centreOf(nodesOf(await shell('cat /sdcard/ui.xml')), text)
}
async function tapOn(/** @type {RegExp} */ text, ms = 20000) {
  const { x, y } = await until(() => onScreen(text), `${text} on the screen`, ms)
  await shell(`input tap ${x} ${y}`)
  await wait(900)
}
const start = () => shell(`am start -W -n $(cmd package resolve-activity --brief ${APP} | tail -n 1)`)
const pick = async (/** @type {string} */ name) => {
  await wait(1500)
  // What is inside a folder comes after the folder: a look too soon would go back out of the picker.
  const there = () => until(() => onScreen(new RegExp(`^${name}$`)), name, 6000).then(Boolean, () => false)
  // It opens where it was the last time, inside a folder: back until Music is there. A list that is read again just then
  // loses the finger, so Music is touched again, and not gone back from: that would leave the picker.
  for (let i = 0; i < 5 && !(await there()); i++) {
    // While the telephone is new its list is read again each second, and a look in between finds nothing in it.
    const { x, y } = await until(() => onScreen(/^Music$/), 'Music', 9000).catch(() => null) ?? {}
    await shell(x ? `input tap ${x} ${y}` : 'input keyevent 4')
    await wait(1200)
  }
  await tapOn(new RegExp(`^${name}$`))
  await tapOn(/^use this folder$/i)
  await tapOn(/^allow$/i)
}
const session = async () => {
  const all = await shell('dumpsys media_session')
  const mine = all.slice(all.indexOf(`package=${APP}`))
  return { playing: /state=PlaybackState \{state=(?:\w+\()?(\d+)/.exec(mine)?.[1] === '3', about: /description=([^\n]*)/.exec(mine)?.[1]?.trim() ?? '' }
}
const memory = async () => {
  const of = async (/** @type {string} */ name) => Number(/TOTAL PSS:\s+(\d+)/.exec(await shell(`dumpsys meminfo ${name}`))?.[1] ?? 0) >> 10
  const pids = (await shell("ps -A -o PID,NAME | grep -i 'webview.*sandboxed' | awk '{print $1}'")).split(/\s+/).filter(Boolean)
  return { app: await of(APP), page: Math.max(0, ...(await Promise.all(pids.map(of)))) }
}
const root = await mkdtemp(join(tmpdir(), 'shelfworn-qa-'))
const music = join(root, 'QA')
const drawn = fileURLToPath(new URL('../web/discs/covers/', import.meta.url))
const covers = await readdir(drawn)
const tone = await readFile(new URL('../test/tone.flac', import.meta.url))
/** @param {number} many @param {string} [to] */
async function discs(many, to = music) {
  for (let i = 0; i < many; i++) {
    const dir = join(to, `Artist ${String(i % 40).padStart(2, '0')}`, `Album ${i}`)
    await mkdir(dir, { recursive: true })
    await cp(join(drawn, covers[i % covers.length]), join(dir, 'cover.webp'))
    await Promise.all(Array.from({ length: 8 }, (_, n) => writeFile(join(dir, `0${n + 1}.flac`), soundingFlac(tone, { artist: `Artist ${i % 40}`, album: `Album ${i}`, title: `Song ${n + 1}`, number: n + 1 }))))
  }
  const long = join(to, '000 Device', 'Long')
  await mkdir(long, { recursive: true })
  for (const n of [1, 2]) await writeFile(join(long, `0${n} - Note ${n}.wav`), wavFile(60, 180 + n * 40))
}
/** A PDF made of pictures that nothing presses, each of its own page. @param {string} path @param {number} pages @param {number} side */
async function pdf(path, pages, side) {
  const file = await open(path, 'w')
  let at = 0
  const offsets = [0]
  const put = async (/** @type {string | Buffer} */ what) => { const bytes = Buffer.from(what); await file.write(bytes); at += bytes.length }
  const object = async (/** @type {string} */ body, /** @type {Buffer | null} */ stream = null) => {
    offsets.push(at)
    await put(`${offsets.length - 1} 0 obj\n${body}\n`)
    if (stream) { await put('stream\n'); await put(stream); await put('\nendstream\n') }
    await put('endobj\n')
  }
  await put('%PDF-1.4\n')
  await object('<< /Type /Catalog /Pages 2 0 R >>')
  await object(`<< /Type /Pages /Kids [${Array.from({ length: pages }, (_, i) => `${3 + i * 3} 0 R`).join(' ')}] /Count ${pages} >>`)
  const picture = Buffer.alloc(side * side * 3)
  for (let i = 0; i < pages; i++) {
    for (let k = 0; k < picture.length; k++) picture[k] = (k * 7 + i * 31 + (k >> 10)) & 255
    const draw = Buffer.from('q 400 0 0 600 0 0 cm /P Do Q')
    await object(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 400 600] /Contents ${4 + i * 3} 0 R /Resources << /XObject << /P ${5 + i * 3} 0 R >> >> >>`)
    await object(`<< /Length ${draw.length} >>`, draw)
    await object(`<< /Type /XObject /Subtype /Image /Width ${side} /Height ${side} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Length ${picture.length} >>`, picture)
  }
  const table = at
  await put(`xref\n0 ${offsets.length}\n0000000000 65535 f \n${offsets.slice(1).map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${table}\n%%EOF\n`)
  await file.close()
  return at
}
const push = async (/** @type {string} */ from, /** @type {string} */ name) => { await shell(`rm -rf "/sdcard/Music/${name}"; mkdir -p /sdcard/Music`); await adb('push', '-q', from, `/sdcard/Music/${name}`) }
/** From nothing to the shelf, with one folder. */
async function first(name = 'QA') {
  await shell(`pm uninstall ${APP}`).catch(() => {})
  await adb('install', '-r', apk)
  await shell('locksettings set-disabled true; settings put system accelerometer_rotation 0; settings put system user_rotation 0; svc power stayon true; input keyevent 224; wm dismiss-keyguard; cmd media_session volume --stream 3 --set 3; logcat -c')
  await start()
  await connect()
  await until(async () => (await state()).dialog === 'music', 'the panel', 60000)
  await page(() => sessionStorage.setItem('signed', '1'))
  await wait(1000)
  // The picker is Android's: on 14 it is left now and then by the step back that looks for the folder.
  for (let again = 2; ; again--) {
    await start()
    await tap(await middle('#choose'))
    const lost = await pick(name).then(() => null, (error) => error)
    if (!lost) break
    await shot(`picker-lost-${again}`)
    say(`the picker was lost: ${lost}`)
    if (!again) throw lost
  }
  await until(() => page(() => document.querySelectorAll('#folders input').length === 1), 'the folder in the list')
  await until(() => page(canSee), 'what the folder has', 420000)
  await page(() => document.getElementById('done')?.click())
  await until(async () => { await connect(); return (await state()).shown }, 'the shelf', 420000)
  await wait(2500)
}
const again = async () => {
  await shell(`am force-stop ${APP}`)
  await wait(1000)
  await start()
  await connect()
  await until(async () => (await state()).shown, 'the shelf, again', 90000)
}
/** How long from the order to play until it sounds, as the page knows it. @param {string} mode */
const sounds = (mode) => page((/** @type {string} */ mode) => new Promise((done) => {
  const { cds } = /** @type {any} */ (window)
  void cds.setShuffle(mode)
  const from = performance.now()
  const album = cds.albums[Math.floor(cds.albums.length / 2)].id
  void cds.player.play(album)
  const look = () => {
    const at = cds.player.position()
    if (cds.now.playing && cds.now.albumId && at?.at > 0.05) return done(Math.round(performance.now() - from))
    if (performance.now() - from > 80000) return done(-1)
    setTimeout(look, 20)
  }
  setTimeout(look, 20)
}), mode)

await rm(SHOTS, { recursive: true, force: true })
await mkdir(SHOTS, { recursive: true })
await adb('root').catch(() => {})
await wait(3000)
await adb('wait-for-device')
try {
  if (PART === 'shuffle') {
    await discs(187)
    await push(music, 'QA')
    await first()
    say(`${(await state()).discs} discs, ${187 * 8 + 2} songs`)
    for (const mode of ['off', 'all']) {
      const cold = []
      const warm = []
      for (let i = 0; i < 3; i++) {
        await again()
        await wait(4000)
        cold.push(await sounds(mode))
        await page('cds.player.pause()')
        await wait(1000)
        warm.push(await sounds(mode))
        await page('cds.player.pause()')
        await wait(500)
      }
      say(`shuffle ${mode}: the first sound after ${cold.join(', ')} ms just opened, and ${warm.join(', ')} ms the next time`)
      if (mode === 'all') holds(Math.max(...warm) < 5000 && Math.min(...cold) > 0, 'shuffled, it sounds')
    }
    say(`memory: ${JSON.stringify(await memory())} MB`)
  }

  if (PART === 'book') {
    await discs(2)
    await mkdir(join(music, 'Books'))
    const size = await pdf(join(music, 'Books', 'Large.pdf'), 100, 1000)
    say(`a PDF of ${Math.round(size / 1e6)} MB, 100 pages`)
    await push(music, 'QA')
    await first()
    const comics = await until(async () => { const c = await library('/api/comics'); return c.phase === 'ready' && c }, 'the books, read', 120000)
    holds(comics.volumes === 1, `it is found: ${JSON.stringify(comics.folders)}`)
    say(`memory with it on the shelf: ${JSON.stringify(await memory())} MB`)
    await until(async () => (await page(() => { const { cds } = /** @type {any} */ (window); cds.showCollection('books'); return cds.collection })) === 'books', 'the shelf of books', 60000)
    await wait(6000)
    await shot('book-1-shelf')
    const centre = () => page('({ x: innerWidth / 2, y: innerHeight * 0.45 })')
    await tap(await centre())
    await until(async () => (await state()).comics?.holds === 'hand', 'it in the hand', 60000)
    await wait(3000)
    await shot('book-2-hand')
    const opened = performance.now()
    await tap(await centre())
    await until(async () => (await state()).comics?.reader, 'the reader', 60000)
    say(`it opened in ${Math.round(performance.now() - opened)} ms: ${JSON.stringify((await state()).comics.reader).slice(0, 300)}`)
    await wait(5000)
    await shot('book-3-open')
    const wide = Number([...(await shell('wm size')).matchAll(/(\d+)x/g)].at(-1)?.[1] ?? 720)
    for (let i = 0; i < 12; i++) { await shell(`input swipe ${wide * 0.8} 800 ${wide * 0.2} 800 200`); await wait(1500) }
    await shot('book-4-further')
    say(`after twelve pages: ${JSON.stringify((await state()).comics.reader).slice(0, 300)}, memory ${JSON.stringify(await memory())} MB`)
    await shell('settings put system user_rotation 1')
    await wait(4000)
    await shot('book-5-side')
    holds((await state()).comics?.reader, 'it goes on being read on its side')
    await shell('settings put system user_rotation 0')
    await wait(3000)
    const at = (await state()).comics.reader
    await shell('input keyevent 4')
    await until(async () => !(await state()).comics?.reader, 'Back leaves the reader', 15000).then(() => holds(true, 'Back leaves the reader'), () => holds(false, 'Back leaves the reader'))
    await again()
    say(`it was at ${JSON.stringify(at).slice(0, 200)}; the shelf is back with ${(await library('/api/comics')).volumes} book`)
  }

  if (PART === 'folders') {
    await discs(3)
    await push(music, 'QA')
    await mkdir(join(root, 'Books'))
    await pdf(join(root, 'Books', 'Small.pdf'), 4, 60)
    await writeFile(join(root, 'Books', 'Hurt.pdf'), '%PDF-1.4\nnothing else, and long enough to be looked at')
    await push(join(root, 'Books'), 'Books')
    await discs(1, join(root, 'More'))
    await push(join(root, 'More'), 'More')
    await first()
    const panel = async () => {
      const pressed = await page(() => {
        const w = /** @type {any} */ (window)
        w.failures = []
        for (const type of ['error', 'unhandledrejection']) addEventListener(type, (e) => w.failures.push(String(/** @type {any} */ (e).reason?.stack ?? /** @type {any} */ (e).message)))
        ;/** @type {HTMLElement} */ (document.querySelector('#settings [data-set=folders]')).click()
        return { page: performance.timeOrigin, begun: w.cds.begun }
      })
      await until(async () => (await state()).dialog === 'music', 'the panel of the folders').catch(async (error) => {
        say(`pressed in ${JSON.stringify(pressed)}, and now ${JSON.stringify(await page(() => ({ page: performance.timeOrigin, begun: /** @type {any} */ (window).cds?.begun, failures: /** @type {any} */ (window).failures, open: [...document.querySelectorAll('dialog[open]')].map((e) => e.id) })))}, ${JSON.stringify(await state())}`)
        for (const url of ['/api/library', '/api/comics']) say(`${url}: ${JSON.stringify(await Promise.race([library(url), wait(5000).then(() => 'no answer')])).slice(0, 600)}`)
        throw error
      })
      await wait(1200)
    }
    const lines = () => page(() => [...document.querySelectorAll('#folders li')].map((e) => e.textContent))
    // A second folder, of books, among those of music.
    await panel()
    await tap(await middle('#choose'))
    await pick('Books')
    await until(async () => (await lines()).length === 2, 'both folders')
    await until(() => page(canSee), 'what they have', 60000)
    await page(() => document.getElementById('done')?.click())
    await wait(5000)
    const books = await until(async () => { const c = await library('/api/comics'); return c.phase === 'ready' && c }, 'the books')
    holds(books.volumes === 1, `books in a folder added to the music are found: ${JSON.stringify(books.folders)}`)
    if ((await state()).dialog) await shell('input keyevent 4')
    await panel()
    await wait(1500)
    await shot('folders-1-panel')
    say(`the panel says: ${JSON.stringify(await lines())}`)
    holds(await page(() => [...document.querySelectorAll('#folders label')].every((label) => Number(label.querySelector('span')?.getBoundingClientRect().width) > label.getBoundingClientRect().width * 0.3)), 'what is said of a folder leaves room for its name')
    await shell('input keyevent 4')
    await wait(800)

    // Behind the picker the app is not seen: with no memory left Android ends it there, and starts it again with what was chosen.
    await panel()
    await tap(await middle('#choose'))
    await wait(2500)
    const old = (await shell(`pidof ${APP}`)).trim()
    await shell(`kill -9 ${old}`)
    await wait(1500)
    await pick('More')
    await wait(4000)
    await until(async () => { const pid = (await shell(`pidof ${APP}`)).trim(); return pid && pid !== old }, 'the app, started again')
    await connect()
    await wait(8000)
    await shot('folders-2-ended-behind-the-picker')
    const now = await state()
    say(`after Android ended it behind the picker: ${JSON.stringify(now)}`)
    const kept = (await library('/api/library')).folders.map((/** @type {any} */ f) => f.path)
    holds(now.dialog === 'music' && (await lines()).some((/** @type {string} */ l) => /More/.test(l)) || kept.some((/** @type {string} */ p) => /More/.test(p)), 'a folder chosen while Android ended the app is not lost')
    await again()

    // One is taken away, and then all.
    await panel()
    const untick = (/** @type {string} */ which) => page((/** @type {string} */ which) => {
      const next = () => /** @type {HTMLInputElement | undefined} */ ([...document.querySelectorAll('#folders li')].find((li) => li.textContent?.includes(which) && li.querySelector('input')?.checked)?.querySelector('input'))
      for (let box = next(); box; box = next()) box.click()
    }, which)
    await untick('Books')
    await untick('More')
    await page(() => document.getElementById('done')?.click())
    await wait(5000)
    say(`with the others taken away: music ${JSON.stringify((await library('/api/library')).folders.map((/** @type {any} */ f) => f.path))}, books ${JSON.stringify((await library('/api/comics')).folders.map((/** @type {any} */ f) => f.path))}`)
    if (!(await state()).dialog) await panel()
    await untick('')
    await wait(500)
    say(`the last folder of music ${await page(() => document.getElementById('done')?.hasAttribute('disabled')) ? 'cannot' : 'can'} be taken away`)
    await shot('folders-3-none')
  }

  if (PART === 'low') {
    await discs(4)
    await push(music, 'QA')
    await first()
    const before = (await state()).discs
    await page(() => void /** @type {any} */ (window).cds.player.play(/** @type {any} */ (window).cds.albums.find((/** @type {any} */ a) => a.artist === '000 Device').id))
    await until(async () => (await session()).playing, 'the music')
    // The page's own process is ended, as Android does when there is no memory left.
    await shell("for p in $(ps -A -o PID,NAME | grep -i 'webview.*sandboxed' | awk '{print $1}'); do kill -9 $p; done")
    await wait(1500)
    holds((await session()).playing, 'the music goes on when the page falls')
    await connect()
    await until(async () => (await state()).shown, 'the shelf, by itself', 60000)
    holds((await state()).discs === before, 'the page comes back by itself with its discs')
    holds(await until(() => page('cds.now.playing'), 'the page to know what sounds', 10000).catch(() => false), 'and it knows what sounds')
    for (const level of ['RUNNING_CRITICAL', 'UI_HIDDEN', 'COMPLETE']) await shell(`am send-trim-memory ${APP} ${level}`).catch(() => {})
    await wait(1500)
    holds((await session()).playing, 'and goes on when Android asks for memory')
    say(`memory: ${JSON.stringify(await memory())} MB`)
    // Behind another app, Android ends the whole of it.
    await page('cds.player.pause()')
    await shell('input keyevent 3')
    await wait(3000)
    await shell(`am kill ${APP}`)
    await wait(1000)
    say(`ended behind another app: ${(await shell(`pidof ${APP}`).catch(() => '')).trim() ? 'it is still there' : 'it is gone'}`)
    await start()
    await connect()
    await until(async () => (await state()).shown, 'the shelf after that', 60000)

    // No space left.
    const free = async () => Number((await shell('df -k /data | tail -1')).trim().split(/\s+/)[3])
    const all = await free()
    await shell(`fallocate -l ${(all - 1024) * 1024} /data/local/tmp/full 2>/dev/null || dd if=/dev/zero of=/data/local/tmp/full bs=1M count=${(all >> 10) - 1} 2>/dev/null`).catch(() => {})
    await shell('dd if=/dev/zero of=/data/local/tmp/full2 bs=4k 2>/dev/null').catch(() => {})
    say(`space left: ${await free()} kB of ${all}`)
    await page(() => void /** @type {any} */ (window).cds.player.play(/** @type {any} */ (window).cds.albums.find((/** @type {any} */ a) => a.artist === '000 Device').id))
    holds(await until(async () => (await session()).playing, 'music with no space', 15000).catch(() => false), 'it plays with no space left')
    const told = await library('/api/library/folders', { folders: (await library('/api/library')).folders.map((/** @type {any} */ f) => f.path) })
    say(`folders saved with no space: ${JSON.stringify(told).slice(0, 200)}`)
    await wait(3000)
    say(`and then: ${JSON.stringify(await state())}`)
    await shot('low-1-full')
    await shell(`am force-stop ${APP}`)
    await start()
    await connect().catch(() => {})
    // Its data cannot be read then. It is to say so, and not to ask for the folders as if it were the first time.
    const opened = await until(async () => { const { shown, dialog } = await state(); return shown ? 'the shelf' : dialog }, 'anything with no space', 60000).catch(() => 'nothing')
    await shot('low-2-full-opened')
    holds(['the shelf', 'stuck'].includes(opened), `with no space left it opens at ${opened}`)
    await shell('rm -f /data/local/tmp/full /data/local/tmp/full2')
    if (opened === 'stuck') {
      await wait(2000)
      await page(() => document.getElementById('stuck-again')?.click())
      holds(await until(async () => (await state()).shown, 'the shelf after Retry', 60000).catch(() => false), 'and Retry brings the shelf once there is space')
    }
    await again()
    holds((await state()).discs === before, 'with space again, everything is there')
  }

  // Out of sight it gives back what it drew with, the music goes on without a gap, and back it is as it was. The processor is the
  // card here, and its memory is outside Android: what Android calls Graphics has little of it. So three things are measured: what the page
  // asked the card for (the same on any telephone), what Android says, and what the emulator's own process has besides the telephone's memory.
  if (PART === 'hidden') {
    await discs(60)
    const [song, comic] = [join(music, '000 Device', 'Hour'), join(music, 'Read', 'Comics')]
    await Promise.all([song, comic].map((dir) => mkdir(dir, { recursive: true })))
    await writeFile(join(song, '01 - Hour.wav'), wavFile(1500, 220))
    const pages = await Promise.all(covers.slice(0, 12).map(async (name, i) => /** @type {[string, Buffer]} */ ([`0${10 + i}.webp`, await readFile(join(drawn, name))])))
    for (const n of [1, 2, 3, 4, 5, 6]) await writeFile(join(comic, `Made Up Comic ${n}.cbz`), zipOf([...pages.slice(n), ...pages.slice(0, n)]))
    await push(music, 'QA')
    await first()
    // As large as the screen where it was seen. The quality is held: this machine would go down to the coarsest.
    await shell('wm size 1080x2400; wm density 440')
    await connect()
    await send('Page.enable', {})
    await send('Page.addScriptToEvaluateOnNewDocument', { source: `(${countCard})()` })
    await page(() => void setTimeout(() => location.replace('/?sharp=1'), 50))
    await until(() => page('typeof cardHolds === "function" && Boolean(window.cds?.begun && cds.shown()) && !document.getElementById("signature")'), 'the shelf, counted', 120000)
    await page('cds.tutorial?.skip?.()')
    await until(async () => (await library('/api/comics')).phase === 'ready', 'the comics, read', 60000)
    const go = async (/** @type {number} */ to) => { await page(`cds.state.goal = ${to}, cds.wake()`); await until(() => page('cds.state.scroll === cds.state.goal && cds.shown()'), `place ${to}`, 60000) }
    for (const to of [6, 12, 18, 24]) await go(to)
    await until(() => page('cds.closeReady()'), 'all of the shelf', 60000)
    await page(() => void /** @type {any} */ (window).cds.player.play(/** @type {any} */ (window).cds.albums.find((/** @type {any} */ a) => a.title === 'Hour' || a.album === 'Hour' || a.artist === '000 Device').id))
    await until(async () => (await session()).playing, 'the music')
    await wait(3000)
    /** When the song would have begun, by Android's clock: it stays the same while there is no gap. */
    const began = async () => { const [, at, updated] = /state=PLAYING\(3\), position=(\d+).*?updated=(\d+)/.exec((await shell('dumpsys media_session')).split(`package=${APP}`)[1] ?? '') ?? []; return Number(updated) - Number(at) }
    const emulator = async () => {
      const pid = String(await readFile('shots/emulator.pid')).trim()
      const all = (await readdir('/proc')).filter((p) => /^\d+$/.test(p))
      let most = 0
      for (const p of all) {
        if (!/qemu-system/.test(await readFile(`/proc/${p}/cmdline`, 'utf8').catch(() => ''))) continue
        const maps = (await readFile(`/proc/${p}/smaps`, 'utf8').catch(() => '')).split(/^(?=[0-9a-f]+-[0-9a-f]+ )/m)
        const own = maps.filter((m) => Number(/^Size:\s+(\d+)/m.exec(m)?.[1] ?? 0) < 1 << 20).reduce((sum, m) => sum + Number(/^Pss:\s+(\d+)/m.exec(m)?.[1] ?? 0), 0)
        most = Math.max(most, own >> 10)
      }
      return most || `not found, ${pid}`
    }
    /** What Chrome says it has on the card, by who asked for it: the largest. */
    const chrome = async () => {
      const target = /** @type {any[]} */ (await (await fetch('http://127.0.0.1:9334/json')).json()).find((t) => t.type === 'page')
      const line = new WebSocket(target.webSocketDebuggerUrl)
      await new Promise((resolve) => { line.onopen = resolve })
      /** @type {any[]} */
      const events = []
      const heard = /** @type {Map<unknown, (said: any) => void>} */ (new Map())
      line.onmessage = ({ data }) => { const said = JSON.parse(data); if (said.method === 'Tracing.dataCollected') events.push(...said.params.value); heard.get(said.id ?? said.method)?.(said) }
      const ask = (/** @type {number} */ id, /** @type {string} */ method, params = {}) => new Promise((resolve) => { heard.set(id, resolve); line.send(JSON.stringify({ id, method, params })) })
      const limit = (/** @type {Promise<any>} */ what) => Promise.race([what, wait(15000).then(() => ({ error: { message: 'no answer' } }))])
      const begun = await limit(ask(1, 'Tracing.start', { transferMode: 'ReportEvents', traceConfig: { includedCategories: ['disabled-by-default-memory-infra'], excludedCategories: ['*'], memoryDumpConfig: { triggers: [] } } }))
      const dumped = begun.error ? begun : await limit(ask(2, 'Tracing.requestMemoryDump', { levelOfDetail: 'detailed' }))
      const over = new Promise((resolve) => heard.set('Tracing.tracingComplete', resolve))
      if (!begun.error) { void ask(3, 'Tracing.end'); await limit(over) }
      line.close()
      if (dumped.error) return dumped.error.message
      /** @type {Map<string, number>} */
      const sums = new Map()
      for (const { args } of events) for (const [name, { attrs }] of Object.entries(/** @type {Record<string, any>} */ (args?.dumps?.allocators ?? {}))) {
        if (!/^(gpu|skia|cc|canvas|media|shared_memory|webgl)/.test(name)) continue
        const short = name.replace(/0x[0-9a-f]+|\d+/gi, 'N').split('/').slice(0, 4).join('/')
        sums.set(short, (sums.get(short) ?? 0) + parseInt(attrs?.size?.value ?? '0', 16))
      }
      return [...sums].sort((a, b) => b[1] - a[1]).slice(0, 14).map(([name, bytes]) => `${name} ${inMB(bytes)}`).join(', ')
    }
    const measure = async () => {
      const told = await shell(`dumpsys meminfo ${APP}`)
      const of = (/** @type {RegExp} */ line) => Number(line.exec(told)?.[1] ?? 0) >> 10
      const asked = await page('cardHolds()')
      return { page: inMB(asked.all), android: of(/^\s*Graphics:\s+(\d+)/m), egl: of(/EGL mtrack\s+(\d+)/), gl: of(/GL mtrack\s+(\d+)/), dev: of(/Gfx dev\s+(\d+)/), app: of(/TOTAL PSS:\s+(\d+)/), emulator: await emulator(), most: asked.most }
    }
    const where = () => page('JSON.stringify({ view: cds.state.view, collection: cds.collection, goal: cds.state.goal, out: cds.state.chosen?.album.id ?? null, lid: Boolean(cds.state.chosen?.opening), holds: cds.comics?.state().holds, page: cds.comics?.reader()?.state().page ?? null })')
    /** Each picture of a film of the screen, small. @param {string} name */
    const film = async (name) => {
      await adb('pull', `/sdcard/${name}.mp4`, join(SHOTS, `${name}.mp4`))
      const { stdout } = await promisify(execFile)('ffmpeg', ['-v', 'error', '-i', join(SHOTS, `${name}.mp4`), '-vf', 'scale=36:80', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { encoding: 'buffer', maxBuffer: 1 << 28 })
      return Array.from({ length: Math.floor(stdout.length / 8640) }, (_, i) => stdout.subarray(i * 8640, (i + 1) * 8640))
    }
    const apart = (/** @type {Buffer} */ a, /** @type {Buffer} */ b) => a.reduce((sum, v, i) => sum + Math.abs(v - b[i]), 0) / a.length
    await page(() => document.addEventListener('visibilitychange', () => {
      const w = /** @type {any} */ (window)
      if (document.hidden) return
      const from = performance.now()
      requestAnimationFrame(() => setTimeout(() => { w.back = Math.round(performance.now() - from) }))
    }, { capture: true }))
    /** @param {string} name @param {string} what @param {number} [left] how much may be left of what the page had */
    const trip = async (name, what, left = 0.3) => {
      await wait(4000)
      const [place, shown, song] = [await where(), await measure(), await began()]
      await shot(`hidden-${name}-1-before`)
      say(`${what}, shown: ${JSON.stringify(shown)}`)
      if (name === 'shelf') say(`Chrome, shown: ${await chrome()}`)
      await shell('input keyevent 3')
      await wait(8000)
      const soon = await measure()
      holds(soon.page > shown.page * 0.95, `${what}: after eight seconds away nothing was let go, ${soon.page} of ${shown.page} MB`)
      await wait(70000)
      const hidden = await measure()
      say(`${what}, hidden: ${JSON.stringify(hidden)}`)
      if (name === 'shelf') say(`Chrome, hidden: ${await chrome()}`)
      holds(hidden.page < shown.page * left, `${what}: hidden, the page keeps ${hidden.page} of ${shown.page} MB`)
      const filming = shell(`screenrecord --time-limit 9 --size 540x1200 /sdcard/${name}.mp4`)
      await wait(2000)
      await page('window.back = 0')
      await start()
      await filming
      await shot(`hidden-${name}-2-back`)
      say(`${what}: its first picture came ${await page('window.back')} ms after it was seen again`)
      const pictures = await film(name)
      const [home, last] = [pictures[0], pictures[pictures.length - 1]]
      // Either the home screen or the app as it was: nothing else in between.
      const between = pictures.map((p) => Math.min(apart(p, home), apart(p, last)))
      const worst = Math.max(...between)
      holds(worst < 12, `${what}: nothing flashes in ${pictures.length} pictures of its return (${worst.toFixed(1)} of 255 at most, picture ${between.indexOf(worst)}; the home screen is ${apart(home, last).toFixed(1)} away)`)
      holds(await where() === place, `${what}: it is where it was, ${place}`)
      const gap = Math.abs(await began() - song)
      holds((await session()).playing && gap < 150, `${what}: the music went on without a gap (${gap} ms)`)
    }
    await trip('shelf', 'the shelf')
    await page(`cds.choose(${await page('Math.round(cds.state.goal)')})`)
    await until(() => page('cds.state.chosen?.out === 1'), 'the case in the hand', 60000)
    await page('cds.toggleLid()')
    await until(() => page('cds.state.chosen?.open === 1 && Boolean(cds.state.chosen.list)'), 'the lid, open', 60000)
    await trip('case', 'an open case')
    await page('cds.leave()')
    await until(() => page('!cds.state.chosen'), 'the shelf again', 60000)
    await page('cds.showCollection("comics")')
    await until(() => page('cds.collection === "comics" && cds.comics.state().ready'), 'the comics', 60000)
    await page('cds.comics.take(cds.comics.items[1], 1)')
    await until(() => page('cds.comics.state().out?.phase === "held"'), 'one in the hand', 60000)
    await page('void cds.comics.open()')
    await until(() => page('document.querySelector(".comic-ask .ways button:last-child")?.click(), cds.comics.reader()?.state().ready && !cds.comics.reader().state().moves'), 'its pages', 60000)
    await page('cds.comics.reader().turn(1)')
    await until(() => page('cds.comics.reader().state().page > 0 && !cds.comics.reader().state().moves'), 'its second page', 60000)
    await trip('comic', 'a comic that is read', 0.9) // the shelf under it was given back as it opened
  }

  // The bar of the hour, the three buttons and the camera are outside the page, on black strips: nothing to press is to be
  // under them, and what is on the shelf is 16 from each side of the page. The line of the gestures is over its foot, and takes no
  // tap. Where they all are is asked of Android, and not of the page, which is what can be wrong.
  if (PART === 'bars' || PART === 'full') {
    const whole = PART === 'full'
    await discs(2)
    await Promise.all((await readdir(music, { recursive: true })).filter((name) => /\.(flac|wav)$/.test(name)).map((name) => writeFile(join(music, name.replace(/\w+$/, 'lrc')), wordsFile(true))))
    const read = join(music, 'Read')
    await mkdir(join(read, 'Comics'), { recursive: true }) // where nobody asks which way it is read
    await pdf(join(read, 'Made Up Papers.pdf'), 6, 60)
    await writeFile(join(read, 'Comics', 'Made Up Comic.cbz'), zipOf(await Promise.all(covers.slice(0, 6).map(async (name, i) => /** @type {[string, Buffer]} */ ([`00${i}.webp`, await readFile(join(drawn, name))])))))
    const entry = (/** @type {string} */ name, /** @type {string} */ body) => /** @type {[string, Buffer]} */ ([name, Buffer.from(body)])
    await writeFile(join(read, 'Made Up Words.epub'), bookOf([
      entry('book.opf', '<package><metadata><title>Made Up Words</title></metadata><manifest><item id="one" href="one.xhtml" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="one"/></spine></package>'),
      entry('one.xhtml', `<html><body><h1>One</h1>${'<p>Written for this, and long enough to go over the end of a line. It goes on a little more.</p>'.repeat(80)}</body></html>`)
    ]))
    await push(music, 'QA')
    await first()
    const books = await until(async () => { const c = await library('/api/comics'); return c.phase === 'ready' && c }, 'the books, read', 120000)
    assert.equal(books.volumes, 3, `a comic, a PDF and a book: ${JSON.stringify(books.folders)}`)
    await page(() => localStorage.setItem('tutorial', 'done'))
    /** The screen, upright, in its own pixels. */
    const [across, along] = (/** @type {RegExpMatchArray} */ ([...(await shell('wm size')).matchAll(/(\d+)x(\d+)/g)].at(-1))).slice(1).map(Number)

    /** Whether Android shows its bars now: the one of the hour, and the one of its buttons. */
    const bars = async () => [...(await shell('dumpsys window displays')).matchAll(/type=(?:ITYPE_STATUS_BAR|ITYPE_NAVIGATION_BAR|statusBars|navigationBars)\b[^\n]*?visible=(true|false)/g)].some((m) => m[1] === 'true')
    /** The hole of the camera with the telephone upright, in its own pixels. @type {number[]} */
    let hole = []
    /** A rectangle of the screen, in the page's pixels: the page begins where Android's black strips end. @param {number[]} rect */
    const onPage = async (rect) => {
      const [k, from] = [await page('devicePixelRatio'), await pageAt(shell)]
      return rect.map((n, i) => (n - (i % 2 ? from.y : from.x)) / k)
    }
    /** Where it is now. */
    const camera = async () => {
      const side = Number(await shell('settings get system user_rotation'))
      const [a, b, c, d] = hole
      return onPage(side === 1 ? [b, across - c, d, across - a] : side === 3 ? [along - d, a, along - b, c] : hole)
    }
    /** Whether what Android has at an edge takes the finger: the line of the gestures does not. */
    let takes = true
    /** Where Android's own are, in the page's pixels: its bar, or its camera in the whole screen. */
    const taken = async () => {
      if (whole) return camera()
      if (!takes) return [0, 0, 0, 0]
      const all = await shell('dumpsys window displays; dumpsys window windows')
      const found = [
        ...all.matchAll(/type=(?:ITYPE_NAVIGATION_BAR|navigationBars)\b[^\n]*?[fF]rame=\[(-?\d+),(-?\d+)\]\[(-?\d+),(-?\d+)\][^\n]*?visible=true/g),
        ...all.matchAll(/Window\{\S+ \S+ NavigationBar\d*\}:[\s\S]*?\b(?:mFrame|frame)=\[(-?\d+),(-?\d+)\]\[(-?\d+),(-?\d+)\]/g)
      ].map((m) => m.slice(1, 5).map(Number)).find(([a, b, c, d]) => c > a && d > b)
      assert.ok(found, 'Android says where its bar is')
      return onPage(found)
    }
    /** What there is to press in it that Android's own bar covers. @param {string} where @param {string} what */
    const clear = async (where, what) => {
      const bar = await taken()
      const { seen, under } = await page((/** @type {string} */ what, /** @type {number[]} */ [a, b, c, d]) => {
        const seen = []
        const under = []
        for (const e of document.querySelectorAll(what.split(', ').map((s) => `${s}:is(button, .box), ${s} :is(button, input, a[href], select)`).join(', '))) {
          if (!e.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue
          // What goes on under an edge can be brought up.
          e.scrollIntoView({ block: 'nearest' })
          const r = e.getBoundingClientRect()
          if (!r.width || !r.height) continue
          const name = (e.getAttribute('aria-label') || e.textContent?.trim() || e.id || e.tagName).slice(0, 24)
          seen.push(name)
          const over = [Math.min(r.right, c) - Math.max(r.left, a), Math.min(r.bottom, d) - Math.max(r.top, b)]
          if (over[0] > 1 && over[1] > 1) under.push(`${name} ${Math.round(Math.min(...over))} px`)
        }
        return { seen: seen.length, under }
      }, what, bar)
      holds(seen > 0 && !under.length, `${where}: ${seen ? `${seen} to press` : 'there is nothing to press'}${under.length ? `, and ${whole ? 'the camera' : "Android's bar"} is over ${under.join(', ')}` : ''}`)
    }
    const turn = async (/** @type {0 | 1 | 3} */ side) => {
      await shell(`settings put system user_rotation ${side}`)
      await until(async () => (await page('innerWidth > innerHeight')) === Boolean(side), 'it turned')
      await wait(2500)
    }
    /** The switch of Settings, as a finger finds it. @param {boolean} on */
    const wants = async (on) => {
      await page(() => /** @type {any} */ (window).cds.settings.open('appearance'))
      await page(() => document.querySelector('#settings [data-set=full]')?.scrollIntoView({ block: 'center' }))
      await wait(700)
      await tap(await middle('#settings [data-set=full]'))
      await until(async () => (await page('shelfworn.full.on')) === on && (await bars()) !== on, `the bars, ${on ? 'away' : 'back'}`, 15000)
        .then(() => holds(true, `the switch of Settings ${on ? 'takes the bars away' : 'brings them back'}`), async (error) => { await shot(`full-switch-${on}`); holds(false, `the switch of Settings: ${error}`) })
      await page(() => /** @type {any} */ (window).cds.settings.close())
      await wait(500)
    }
    /** How much of the page the keyboard leaves, with a box of ours: the app has none on a telephone. */
    const typed = async () => {
      await page(() => {
        const box = document.body.appendChild(document.createElement('input'))
        box.id = 'qa-box'
        box.style.cssText = 'position:fixed;left:10%;top:40%;width:60%;height:48px;z-index:99'
      })
      await tap(await middle('#qa-box'))
      const there = await until(async () => /mInputShown=true/.test(await shell('dumpsys input_method')), 'the keyboard', 15000).catch(() => false)
      await wait(1500)
      await shell('input text shelf')
      await wait(800)
      const got = await page(() => ({ left: Math.round(visualViewport?.height ?? 0), of: innerHeight, value: /** @type {HTMLInputElement} */ (document.getElementById('qa-box')).value }))
      // From where the page is seen to end to where the keyboard begins, in the screen's pixels.
      const keys = /type=(?:ITYPE_IME|ime)\b[^\n]*?[fF]rame=\[-?\d+,(\d+)\][^\n]*?visible=true/.exec(await shell('dumpsys window displays'))?.[1]
      const between = keys ? Math.round(Number(keys) - (await pageAt(shell)).y - got.left * (await page('devicePixelRatio'))) : null
      await shot(`${PART}-keyboard-${await page('shelfworn.full.on') ? 'whole' : 'bars'}`)
      await shell('input keyevent 4')
      await until(async () => !/mInputShown=true/.test(await shell('dumpsys input_method')), 'the keyboard, gone', 10000).catch(() => {})
      await page(() => document.getElementById('qa-box')?.remove())
      await wait(1000)
      return { there: Boolean(there), ...got, between }
    }
    /** The page ends where the keyboard begins, when it gives way to it at all. @param {{ there: boolean, left: number, of: number, between: number | null }} got */
    const givesWay = (got) => got.there && (got.left >= got.of || (got.between !== null && Math.abs(got.between) <= 4))
    /**
     * Where the page is, and whether what is on the shelf is 16 from each of its sides. @param {string} where
     */
    const margins = async (where) => {
      // At a first start the signature is still over the shelf: what is under it can be measured, and not seen.
      await until(async () => (await state()).shown, `${where}: the shelf in sight`, 90000)
      await page(() => { const { cds } = /** @type {any} */ (window); cds.showCollection('all'); cds.hud.come(4000) })
      await wait(2000)
      const on = await page(() => {
        const gaps = (/** @type {string} */ selector) => {
          const e = document.querySelector(selector)
          if (!e?.checkVisibility()) return null
          const r = e.getBoundingClientRect()
          return { left: Math.round(r.left), top: Math.round(r.top), right: Math.round(innerWidth - r.right), bottom: Math.round(innerHeight - r.bottom) }
        }
        const [media, more, views, die] = ['#media', '#more', '#views', '#surprise'].map(gaps)
        return { wide: innerWidth, high: innerHeight, k: devicePixelRatio, sides: [media?.left, media?.top, more?.right, more?.top, views?.left, views?.bottom, ...(die ? [die.right, die.bottom] : [views?.right])] }
      })
      const from = await pageAt(shell)
      const end = from.y + Math.round(on.high * on.k)
      say(`${where}: the page goes from ${from.y} to ${end} of ${along}, and on the shelf the sides keep ${on.sides.join(', ')}`)
      holds(on.sides.every((/** @type {number | undefined} */ side) => side !== undefined && Math.abs(side - 16) <= 1), `${where}: 16 on every side of the page`)
      await shot(`${PART}-${where.replaceAll(/[^a-z]+/g, '-')}-home`)
      return { top: from.y, end }
    }
    /** A tap on the lowest part of what is at the foot is the page's: Android does not take it for a gesture of its own. @param {string} where */
    const lowest = async (where) => {
      const all = await page(() => {
        const w = /** @type {any} */ (window)
        w.low = []
        w.cds.hud.come(8000)
        return [...document.querySelectorAll('#views button, #surprise')].filter((e) => e.checkVisibility()).map((e) => {
          const name = e.getAttribute('data-view') ?? e.id
          // It only says that it was pressed: the shelf stays as it is for the next one.
          e.addEventListener('click', (event) => { event.preventDefault(); event.stopImmediatePropagation(); w.low.push(name) }, { capture: true, once: true })
          const r = e.getBoundingClientRect()
          return { name, x: r.x + r.width / 2, y: r.bottom - 2, glass: Math.round(innerHeight - r.bottom + 2) }
        })
      })
      for (const one of all) { await tap(one); await wait(700) }
      const got = /** @type {string[]} */ (await page('window.low'))
      const front = new RegExp(`(topResumedActivity|mResumedActivity)\\b.*${APP}`).test(await shell('dumpsys activity activities'))
      holds(all.length > 0 && got.length === all.length && front, `${where}: a tap ${Math.max(...all.map((/** @type {{ glass: number }} */ one) => one.glass))} from the end of the page or nearer is taken by each of ${all.map((/** @type {{ name: string }} */ one) => one.name).join(', ')} (${got.join(', ')}), and the app stays in front (${front})`)
    }
    /** What Android does with it: the switch, a swipe, going back, the keyboard, another window and the next start. */
    async function fullScreen() {
      // A notch in the middle of the edge: what is over it is what comes nearest to a case. `hole` has it in a corner.
      const way = 'tall'
      await shell(`cmd overlay disable com.android.internal.systemui.navbar.threebutton; cmd overlay enable com.android.internal.systemui.navbar.gestural; cmd overlay enable com.android.internal.display.cutout.emulation.${way}; settings put secure show_ime_with_hard_keyboard 1; settings put secure immersive_mode_confirmations confirmed`)
      await wait(5000)
      await again()
      await page(() => /** @type {any} */ (window).cds.tutorial?.skip())
      const cut = [...(await shell('dumpsys window displays')).matchAll(/boundingRect=\{Bounds=\[([^\]]*)\]/g)].flatMap((m) => [...m[1].matchAll(/Rect\((-?\d+), (-?\d+) - (-?\d+), (-?\d+)\)/g)].map((r) => r.slice(1).map(Number))).find(([a, b, c, d]) => c > a && d > b)
      assert.ok(cut, 'the telephone has a camera in its screen')
      hole = cut
      say(`the camera is at ${hole.join(', ')} of ${across} by ${along}`)
      await wants(false)
      const before = await typed()
      await wants(true)
      const whole = await margins('whole screen')
      holds(Math.abs(whole.top - hole[3]) <= 1 && Math.abs(whole.end - along) <= 2, `the page has all the screen under the camera, from ${whole.top} to ${whole.end}`)
      const stands = async () => JSON.stringify([await pageAt(shell), await page('[innerWidth, innerHeight]')])
      const clear = await stands()
      await shell('input swipe 360 2 360 140 150')
      const came = await until(bars, 'the bars', 2500).catch(() => false)
      await shot('full-swipe')
      const moved = await stands()
      const went = await until(async () => !(await bars()), 'them gone', 9000).then(() => true, () => false)
      holds(came && went && moved === clear, `a swipe from the top shows the bars (${Boolean(came)}), over a page that does not move (${moved}), and they go by themselves (${went})`)
      await shell('cmd statusbar collapse')
      // One swipe goes back, as with the bars: from the disc to the shelf.
      await page(() => { const { cds } = /** @type {any} */ (window); cds.showCollection('music') })
      await until(async () => (await state()).collection === 'music' && (await state()).shown, 'the discs', 60000)
      await wait(2500)
      await page(() => { const { cds } = /** @type {any} */ (window); cds.choose(Math.round(cds.state.goal)) })
      await until(async () => (await state()).out, 'a disc out')
      await wait(1500)
      await shell('input swipe 1 900 420 900 180')
      holds(await until(async () => !(await state()).out, 'it back', 6000).catch(() => false), 'one swipe from the side goes back')
      const after = await typed()
      holds(before.there && after.there && after.value === 'shelf' && before.value === 'shelf', `the keyboard writes: ${JSON.stringify([before, after])}`)
      holds(givesWay(before) && givesWay(after), 'and a page that gives way to it ends where it begins, with the bars and without')
      await until(async () => !(await bars()), 'them gone after the keyboard', 9000).then(() => holds(true, 'after the keyboard there are no bars'), () => holds(false, 'the bars stay after the keyboard'))
      // Another window, and back.
      await shell('input keyevent 3')
      await wait(1500)
      await start()
      await wait(2500)
      holds(!(await bars()), 'back from the home screen it is as it was')
      await again()
      await wait(1500)
      holds(!(await bars()) && (await page('shelfworn.full.on')), 'and so is the next start')
      await wants(false)
      holds((await pageAt(shell)).y >= hole[3] - 1 && (await pageAt(shell)).y > 0, 'off, the page is under the bar of the hour again')
      await again()
      holds(await bars(), 'and off it stays')
      await wants(true)
    }
    const ways = /** @type {const} */ ([['threebutton', 'three buttons'], ['gestural', 'gestures']])
    holds(!(await bars()) && (await page('shelfworn.full.on')), 'a new installation has the whole screen')
    if (whole) await fullScreen()
    else {
      // Without a camera in the screen and with one, as this telephone is: the page from where it ends to the glass.
      const fresh = await margins('a new installation')
      holds(Math.abs(fresh.end - along) <= 2, `it goes to the glass: ${fresh.end} of ${along}`)
      await wants(false)
    }
    for (const [mode, name] of whole ? ways.slice(1) : ways) {
      await turn(0)
      for (const [other] of ways) await shell(`cmd overlay ${other === mode ? 'enable' : 'disable'} com.android.internal.systemui.navbar.${other}`)
      await wait(4000)
      await again()
      await page(() => /** @type {any} */ (window).cds.tutorial?.skip())
      takes = mode === 'threebutton'
      say(`${name}: Android's bar is at ${JSON.stringify(await taken())}, by ${await page("matchMedia('(pointer: coarse)').matches") ? 'a finger' : 'a mouse'}, in Chrome ${await page("/Chrome.(\\d+)/.exec(navigator.userAgent)?.[1]")}`)
      if (!whole) {
        const stands = await margins(name)
        holds(stands.top > 0, `${name}: the page is under the bar of the hour, from ${stands.top}`)
        if (mode === 'gestural') {
          holds(Math.abs(stands.end - along) <= 2, `${name}: and goes to the glass, to ${stands.end} of ${along}`)
          await lowest(name)
        } else holds(stands.end < along - 40 && Math.abs((await taken())[1] - (await page('innerHeight'))) <= 1, `${name}: and ends where the buttons begin, at ${stands.end} of ${along}`)
        const got = await typed()
        holds(got.value === 'shelf' && givesWay(got), `${name}: the keyboard writes, and a page that gives way to it ends where it begins: ${JSON.stringify(got)}`)
      } else {
        const stands = await margins(`whole screen, ${name}`)
        holds(Math.abs(stands.end - along) <= 2, `${name}, whole screen: it goes to the glass, to ${stands.end} of ${along}`)
        await lowest(`whole screen, ${name}`)
      }
      for (const side of /** @type {(0 | 1 | 3)[]} */ (whole ? [0, 1, 3] : [0, 1])) {
        const lies = ['upright', 'sideways', '', 'sideways, the other way'][side]
        const where = `${name}, ${lies}`
        const file = `${PART}-${mode}-${lies.replaceAll(/[^a-z]+/g, '-')}`
        await turn(side)
        await page(() => { const { cds } = /** @type {any} */ (window); cds.showCollection('music') })
        await until(async () => (await state()).collection === 'music' && (await state()).shown, 'the discs', 60000)
        await wait(2500)
        // They come with a finger at the lowest edge, as the hint says: the lowest that is not Android's.
        await page('cds.hud.come(1)')
        await until(async () => !(await page('cds.hud.shown()')), 'the shelf by itself')
        await tap(await page('({ x: innerWidth / 2, y: innerHeight - 6 })'))
        await wait(700)
        holds(await page('cds.hud.shown()'), `${where}, a finger at the lowest edge brings the buttons`)
        await page('cds.hud.come(9000)')
        await wait(500)
        await clear(`${where}, the shelf`, '#views, #media, #surprise, #more')
        await shot(`${file}-shelf`)
        await page(() => document.getElementById('more')?.click())
        await until(async () => (await state()).dialog === 'menu', 'the menu')
        await wait(1500)
        await clear(`${where}, the menu`, '#menu')
        await shot(`${file}-menu`)
        await shell('input keyevent 4')
        await until(async () => !(await state()).dialog, 'the menu, shut')
        for (const at of [undefined, 'appearance', 'reading']) {
          await page((/** @type {string | undefined} */ at) => /** @type {any} */ (window).cds.settings.open(at), at)
          await wait(700)
          await clear(`${where}, Settings${at ? `, ${at}` : ''}`, '#settings')
          await shot(`${file}-settings${at ? `-${at}` : ''}`)
          await page(() => /** @type {any} */ (window).cds.settings.close())
          await until(async () => !(await state()).dialog, 'Settings, shut')
        }
        for (const at of ['folders']) {
          await page((/** @type {string} */ at) => {
            /** @type {any} */ (window).cds.settings.open('general')
            const row = /** @type {HTMLElement | null} */ (document.querySelector(`#settings [data-set=${at}]`))
            row?.click()
          }, at)
          await until(async () => !['', 'settings'].includes((await state()).dialog), at)
          await wait(1200)
          await clear(`${where}, ${at}`, 'dialog[open]:not(:has(~ dialog[open]))')
          await shot(`${file}-${at}`)
          await until(async () => {
            if ((await state()).dialog) await shell('input keyevent 4')
            await wait(500)
            return !(await state()).dialog
          }, `${at}, shut`)
        }
        // The words of what sounds, with its disc in front.
        await page(() => {
          const { cds } = /** @type {any} */ (window)
          const front = Math.round(cds.state.goal)
          void cds.player.play(cds.rows.album(front).id)
          cds.choose(front)
        })
        await until(() => page('cds.now.playing'), 'the music')
        await page(() => { const { cds } = /** @type {any} */ (window); if (localStorage.getItem('lyrics') !== 'on') cds.toggleLyrics() })
        const words = await until(() => page("Boolean(document.querySelector('#lyrics.on'))"), 'the words', 30000).catch(() => false)
        await wait(2500)
        if (words) {
          const [a, b, c, d] = await taken()
          const low = await page(() => Math.max(...[...document.querySelectorAll('#lyrics p.seen, #lyrics.stacked')].map((e) => e.getBoundingClientRect().bottom)))
          holds(whole || !takes || c - a < d - b || low <= b + 1, `${where}, the lyrics end at ${Math.round(low)}`)
        } else say(`${where}: the lyrics did not come`)
        await page('cds.hud.come(9000)')
        await wait(500)
        await clear(`${where}, a disc in front`, '#close-up, #views, #media, #more')
        await shot(`${file}-lyrics`)
        if (whole) {
          await page(() => { const { cds } = /** @type {any} */ (window); if (localStorage.getItem('lyrics') === 'on') cds.toggleLyrics() })
          for (const open of [false, true]) {
            if (open) await page(() => /** @type {any} */ (window).cds.toggleLid())
            await wait(4000)
            const on = await page((/** @type {number[]} */ [a, b, c, d]) => {
              const { cds } = /** @type {any} */ (window)
              return [a, (a + c) / 2, c].some((x) => [b, (b + d) / 2, d].some((y) => cds.stage.pick(cds.placed().slice(0, 1), x, y) === 0))
            }, await camera())
            holds(!on, `${where}: the case, ${open ? 'open' : 'shut'}, is clear of the camera`)
            await shot(`${file}-case-${open ? 'open' : 'shut'}`)
          }
          holds(!(await bars()), `${where}: there are no bars`)
        }
        await page(() => { const { cds } = /** @type {any} */ (window); cds.player.pause(); cds.leave() })
        await until(async () => !(await state()).out, 'the disc, put back')

        for (const [kind, title] of [['comic', 'Comic'], ['pdf', 'Papers'], ['book', 'Words']]) {
          // One that does not open is said, and the others are still looked at.
          await (async () => {
            await page(() => { const { cds } = /** @type {any} */ (window); cds.showCollection('all') })
            await until(() => page((/** @type {string} */ title) => { const { cds } = /** @type {any} */ (window); const s = cds.comics?.state(); return cds.shown() && s?.ready && !s.coming && cds.comics.items.some((/** @type {any} */ i) => i.title.includes(title)) }, title), `the ${kind}`, 60000)
            await page((/** @type {string} */ title) => { const { comics } = /** @type {any} */ (window).cds; comics.take(comics.items.find((/** @type {any} */ i) => i.title.includes(title)), 0) }, title)
            await until(() => page("cds.comics.state().out?.phase === 'held'"), `the ${kind} in the hand`, 60000)
            await page(() => void /** @type {any} */ (window).cds.comics.open())
            await until(() => page("cds.comics.state().holds === 'reading' && cds.comics.state().reader?.ready !== false"), `the ${kind}, open`, 60000)
            await wait(3000)
            // The bar comes with a finger in the middle, and goes by itself.
            await until(async () => {
              if (!(await state()).comics.reader?.bar) await tap(await page('({ x: innerWidth / 2, y: innerHeight * 0.45 })'))
              await wait(700)
              return (await state()).comics.reader?.bar
            }, `the bar of the ${kind}`)
            await clear(`${where}, ${kind}`, '.reader-bar, .text-reader-bar')
            await shot(`${file}-${kind}`)
            await page(() => /** @type {any} */ (window).cds.comics.reader().close())
            await until(() => page("cds.comics.state().out?.phase === 'held'"), `the ${kind}, shut`, 30000)
            await page(() => /** @type {any} */ (window).cds.comics.back())
            await until(() => page('!cds.comics.state().holds && !cds.comics.state().going'), `the ${kind}, put back`, 30000)
          })().catch(async (error) => {
            await shot(`${file}-${kind}-failed`)
            holds(false, `${where}, ${kind}: ${String(error).slice(0, 200)}`)
            await again()
            await page(() => /** @type {any} */ (window).cds.tutorial?.skip())
          })
        }
      }
    }
    await turn(0)
  }

  if (PART === 'sound') {
    await discs(3)
    await push(music, 'QA')
    await first()
    const long = () => page(() => void /** @type {any} */ (window).cds.player.play(/** @type {any} */ (window).cds.albums.find((/** @type {any} */ a) => a.artist === '000 Device').id))
    await long()
    await until(async () => (await session()).playing, 'the music')
    await shell('am broadcast -a android.media.AUDIO_BECOMING_NOISY')
    holds(await until(async () => !(await session()).playing, 'silence', 5000).catch(() => false), 'it stops when the headphones are pulled out')
    await page('cds.player.resume()')
    await until(async () => (await session()).playing, 'the music again')
    await adb('emu', 'gsm', 'call', '5551234')
    holds(await until(async () => !(await session()).playing, 'silence', 10000).catch(() => false), 'it stops for a call')
    await adb('emu', 'gsm', 'accept', '5551234')
    await wait(3000)
    holds(!(await session()).playing, 'and says nothing during it')
    await adb('emu', 'gsm', 'cancel', '5551234')
    holds(await until(async () => (await session()).playing, 'music', 15000).catch(() => false), 'and goes on after it')
    // Paused by hand, a call does not start it.
    await page('cds.player.pause()')
    await wait(1000)
    await adb('emu', 'gsm', 'call', '5551234')
    await wait(4000)
    await adb('emu', 'gsm', 'cancel', '5551234')
    await wait(4000)
    holds(!(await session()).playing, 'paused by hand, it stays so after a call')
    await page('cds.player.resume()')
    await until(async () => (await session()).playing, 'the music once more')
    await shell('input keyevent 223')
    await wait(20000)
    holds((await session()).playing, 'with the screen off it goes on')
    await shell('dumpsys battery unplug; dumpsys deviceidle force-idle')
    await wait(25000)
    holds((await session()).playing, 'and with the telephone asleep for good')
    await shell('dumpsys deviceidle unforce; dumpsys battery reset; input keyevent 224; wm dismiss-keyguard')
    // Taken away from the recent ones: with music it goes on, and paused it leaves.
    await shell('input keyevent 3')
    await wait(1000)
    const task = /Task\{[^}]*#(\d+)[^}]*dev\.shelfworn\.app/.exec(await shell('dumpsys activity activities'))?.[1]
    if (task) {
      await shell(`am stack remove ${task} || cmd activity task remove ${task}`).catch(() => {})
      await wait(3000)
      say(`taken away from the recent ones while it plays: ${(await session()).playing ? 'the music goes on' : 'the music stops'}`)
    } else say('its task was not found')
  }
} catch (error) {
  await shot('99-failed').catch(() => {})
  wrong.push(String(error))
  console.error(error)
} finally {
  await writeFile(join(SHOTS, 'said.txt'), `${said.join('\n')}\n`)
  const log = String(await adb('logcat', '-d').catch(() => ''))
  await writeFile(join(SHOTS, 'logcat.txt'), log)
  if (new RegExp(`FATAL EXCEPTION[^]{0,400}${APP}|ANR in ${APP}`).test(log)) wrong.push('it broke: see the log')
  for (const l of new Set(log.split('\n').filter((l) => /chromium.*(Uncaught|ERROR:CONSOLE)/.test(l)).map((l) => l.slice(l.indexOf('chromium'))))) say(`the page complained: ${l.slice(0, 300)}`)
  close()
}
assert.deepEqual(wrong, [])
process.exit()
