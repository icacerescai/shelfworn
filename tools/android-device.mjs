// The Android app itself, on an emulator or a telephone with nothing of value on it: taps it as a hand would, through
// adb, and asks its page how things are. It puts a made-up collection in Music/Shelfworn of the device, and goes from
// the first folder to the screen off. What it leaves in shots/device/ is for a person to look at.
//
//   node tools/android-device.mjs <app.apk> [--discs 500]
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { cp, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs, promisify } from 'node:util'
import { soundingFlac, wavFile, wordsFile } from './made.mjs'

const { values, positionals: [apk] } = parseArgs({ allowPositionals: true, options: { discs: { type: 'string', default: '500' } } })
if (!apk) throw new Error('which APK?')
const APP = 'dev.shelfworn.app.debug'
const FOLDER = 'Music/Shelfworn'
const SHOTS = fileURLToPath(new URL('../shots/device/', import.meta.url))
const ADB = process.env.ANDROID_HOME ? join(process.env.ANDROID_HOME, 'platform-tools', 'adb') : 'adb'
const PORT = 9333
const run = promisify(execFile)
const wait = (/** @type {number} */ ms) => new Promise((resolve) => setTimeout(resolve, ms))
const began = performance.now()
const said = /** @type {string[]} */ ([])
const ok = (/** @type {string} */ text) => {
  said.push(text)
  console.log(`ok  ${((performance.now() - began) / 1000).toFixed(0)} s  ${text}`)
}
const adb = async (/** @type {string[]} */ ...how) => (await run(ADB, how, { timeout: 240000, maxBuffer: 1 << 26, encoding: 'buffer' })).stdout
const shell = async (/** @type {string} */ what) => String(await adb('shell', what))
/** @template T @param {() => Promise<T | false | null | undefined>} what @param {string} name @returns {Promise<T>} */
async function until(what, name, ms = 30000) {
  let last
  for (const end = performance.now() + ms; performance.now() < end; await wait(250)) {
    const is = await what().catch((error) => void (last = error))
    if (is) return is
  }
  throw new Error(`Waited ${ms / 1000} s for ${name}${last ? `: ${last}` : ''}`)
}
/** Films the screen by itself, for as long as Android lets one film be, which is three minutes. @param {string} name @param {number} seconds */
const film = (name, seconds) => void run(ADB, ['shell', `screenrecord --time-limit ${seconds} --bit-rate 3000000 /sdcard/${name}.mp4`]).catch(() => {})
const shot = async (/** @type {string} */ name) => writeFile(join(SHOTS, `${name}.png`), await adb('exec-out', 'screencap', '-p'))

// --- The page, through the WebView's own door for developers, which only a debug build opens ---------------
let line = /** @type {WebSocket | null} */ (null)
let last = 0
/** @type {Map<number, (said: any) => void>} */
const waiting = new Map()
/** The page's workers. @type {string[]} */
const workers = []
const send = (/** @type {string} */ method, /** @type {object} */ params, /** @type {string} */ sessionId = '') => new Promise((resolve) => {
  waiting.set(++last, resolve)
  line?.send(JSON.stringify({ id: last, method, params, ...(sessionId ? { sessionId } : {}) }))
})
/** What the page's workers do for some seconds. */
async function profile(/** @type {number} */ seconds) {
  for (const id of workers) {
    await send('Profiler.enable', {}, id)
    await send('Profiler.start', {}, id)
  }
  await wait(seconds * 1000)
  for (const id of workers) {
    const { profile: p } = /** @type {any} */ (await send('Profiler.stop', {}, id))
    const self = new Map()
    p.samples.forEach((/** @type {number} */ node, /** @type {number} */ i) => self.set(node, (self.get(node) ?? 0) + p.timeDeltas[i] / 1000))
    const names = new Map()
    for (const { id: node, callFrame: f } of p.nodes) names.set(`${f.functionName}:${f.lineNumber}:${f.columnNumber}`, (names.get(`${f.functionName}:${f.lineNumber}:${f.columnNumber}`) ?? 0) + (self.get(node) ?? 0))
    console.log('    worker', id.slice(0, 6), [...names].sort((a, b) => b[1] - a[1]).slice(0, 14).map(([n, ms]) => `${n} ${Math.round(ms)}`).join(' | '))
    const { result } = /** @type {any} */ (await send('Runtime.evaluate', { returnByValue: true, expression: 'JSON.stringify(performance.getEntriesByType("resource").slice(-60).map((e) => [Math.round(e.startTime), Math.round(e.requestStart - e.startTime), Math.round(e.responseStart - e.startTime), Math.round(e.duration), e.name.slice(-14)]))' }, id))
    console.log('    asked', result?.value)
  }
}
async function connect() {
  line?.close()
  const pid = await until(async () => (await shell(`pidof ${APP}`)).trim(), 'the app')
  await adb('forward', `tcp:${PORT}`, `localabstract:webview_devtools_remote_${pid}`)
  const target = await until(async () => /** @type {any[]} */ (await (await fetch(`http://127.0.0.1:${PORT}/json`)).json()).find((t) => t.type === 'page'), 'its page')
  const socket = new WebSocket(target.webSocketDebuggerUrl)
  await new Promise((resolve, reject) => Object.assign(socket, { onopen: resolve, onerror: reject }))
  socket.onmessage = ({ data }) => {
    const { id, result, error, method, params } = JSON.parse(data)
    if (method === 'Target.attachedToTarget') workers.push(params.sessionId)
    waiting.get(id)?.(error ? { exceptionDetails: error } : result)
    waiting.delete(id)
  }
  line = socket
  workers.length = 0
  await send('Target.setAutoAttach', { autoAttach: true, waitForDebuggerOnStart: false, flatten: true })
}
/** Runs something in the page. @param {string | Function} what @param {...unknown} args @returns {Promise<any>} */
async function page(what, ...args) {
  const id = ++last
  const expression = typeof what === 'string' ? what : `(${what})(...${JSON.stringify(args)})`
  const result = await Promise.race([wait(20000).then(() => ({ exceptionDetails: 'no answer' })), new Promise((resolve) => {
    waiting.set(id, resolve)
    line?.send(JSON.stringify({ id, method: 'Runtime.evaluate', params: { expression, awaitPromise: true, returnByValue: true } }))
  })])
  if (result.exceptionDetails) throw new Error(JSON.stringify(result.exceptionDetails).slice(0, 600))
  return result.result.value
}
const state = () => page(() => {
  const { cds } = /** @type {any} */ (window)
  const c = cds?.state.chosen
  return { goal: cds?.state.goal, out: Boolean(c), opening: Boolean(c?.opening), open: c?.open ?? 0, list: c?.list?.tracks.length ?? 0, row: c?.list?.lit[0].row ?? -1, shown: Boolean(cds?.shown()), dialog: document.querySelector('dialog[open]')?.id ?? '', words: document.querySelector('#play span')?.textContent }
})
/** Where the page is on the screen, in pixels for each of its own. @type {number} */
let scale = 1
const tap = (/** @type {{ x: number, y: number }} */ { x, y }) => shell(`input tap ${Math.round(x * scale)} ${Math.round(y * scale)}`)
/** The middle of something of the page. @param {string} selector */
const middle = (selector) => until(() => page((/** @type {string} */ s) => {
  const r = document.querySelector(s)?.getBoundingClientRect()
  return r?.width ? { x: r.x + r.width / 2, y: r.y + r.height / 2 } : null
}, selector), selector)
async function press(/** @type {string} */ selector) {
  await page(() => /** @type {any} */ (window).cds?.hud.come())
  await wait(500)
  await tap(await middle(selector))
}
const front = () => page(() => {
  const { cds } = /** @type {any} */ (window)
  const { x, y } = cds.stage.discAt(cds.placed()[Math.max(0, cds.slots().indexOf(Math.round(cds.state.goal)))])
  return { x: ((x + 1) / 2) * innerWidth, y: ((1 - y) / 2) * innerHeight }
})

// --- What Android says -------------------------------------------------------------------------------------
/** Something of the system's own screens, by what it says. @param {RegExp} text */
const onScreen = async (text) => {
  await shell('uiautomator dump /sdcard/ui.xml')
  const xml = await shell('cat /sdcard/ui.xml')
  for (const [node] of xml.matchAll(/<node [^>]*>/g)) {
    const [, name, about] = /\btext="([^"]*)".*?content-desc="([^"]*)"/.exec(node) ?? []
    if (!text.test(name) && !text.test(about)) continue
    const [a, b, c, d] = (/bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/.exec(node) ?? []).slice(1).map(Number)
    return { x: (a + c) / 2, y: (b + d) / 2 }
  }
  return null
}
async function tapOn(/** @type {RegExp} */ text, ms = 20000) {
  const { x, y } = await until(() => onScreen(text), `${text} on the screen`, ms)
  await shell(`input tap ${x} ${y}`)
  await wait(900)
}
/** What Android itself knows of the music: what its lock screen and a headset go by. */
async function session() {
  const all = await shell('dumpsys media_session')
  const mine = all.slice(all.indexOf(`package=${APP}`))
  const [, playing, at] = /state=PlaybackState \{state=(?:\w+\()?(\d+)\)?, position=(\d+)/.exec(mine) ?? []
  return { there: all.includes(`package=${APP}`), playing: playing === '3', at: Number(at), about: /description=([^\n]*)/.exec(mine)?.[1]?.trim() ?? '' }
}
const plays = (/** @type {boolean} */ is, /** @type {string} */ name, ms = 15000) => until(async () => (await session()).playing === is, name, ms)
/** Whether the audio system has a sound of the app going on. */
const audible = async () => {
  const uid = /userId=(\d+)|uid=(\d+)/.exec(await shell(`dumpsys package ${APP} | grep -m1 -E "userId=|uid="`))?.slice(1).find(Boolean)
  return (await shell('dumpsys audio')).split('\n').some((l) => l.includes('AudioPlaybackConfiguration') && l.includes(`:${uid}/`) && l.includes('state:started'))
}

/** Runs in the page: what each thing asked of Android takes, which says where the time of a reading goes. @param {string[]} folders @param {string[]} songs each asked for once */
const times = async (folders, songs) => {
  const ask = async (/** @type {string} */ what, /** @type {string} */ path) => (await fetch(`/native/${what}?path=${encodeURIComponent(`/Internal storage/Music/Shelfworn/${path}`)}&from=0&length=65536`)).arrayBuffer()
  const each = async (/** @type {string} */ what, /** @type {string[]} */ paths, /** @type {number} */ atOnce) => {
    const began = performance.now()
    for (let i = 0; i < paths.length; i += atOnce) await Promise.all(paths.slice(i, i + atOnce).map((path) => ask(what, path)))
    return Number(((performance.now() - began) / paths.length).toFixed(1))
  }
  const half = songs.length / 2
  return { folder: await each('list', folders, 1), song: await each('file', songs.slice(0, half), 1), 'song, of six at once': await each('file', songs.slice(half), 6), 'the same again': await each('file', songs.slice(half), 6) }
}
/** Thirty discs, from one of them on, and two songs of each. @param {number} from @returns {[string[], string[]]} */
const sample = (from) => {
  const folders = Array.from({ length: 30 }, (_, n) => n + from).map((i) => `Artist ${String(i % 97).padStart(2, '0')}/${1960 + (i % 60)} - Album ${i}`)
  return [folders, folders.flatMap((f) => [`${f}/01.flac`, `${f}/02.flac`])]
}

await rm(SHOTS, { recursive: true, force: true })
await mkdir(SHOTS, { recursive: true })
const root = await mkdtemp(join(tmpdir(), 'shelfworn-device-'))
try {
  // --- A collection: one disc long enough to listen to, one of each format, and many short ones ---------------
  const music = join(root, 'Shelfworn')
  const drawn = fileURLToPath(new URL('../web/discs/covers/', import.meta.url))
  const covers = await readdir(drawn)
  const tone = await readFile(new URL('../test/tone.flac', import.meta.url))
  const long = join(music, '000 Device', '2001 - Long')
  await mkdir(long, { recursive: true })
  await cp(join(drawn, covers[0]), join(long, 'cover.webp'))
  for (let n = 1; n <= 4; n++) await writeFile(join(long, `0${n} - Note ${n}.wav`), wavFile(40, 180 + n * 40))
  await writeFile(join(long, '02 - Note 2.lrc'), wordsFile(false))
  await writeFile(join(long, '03 - Note 3.lrc'), wordsFile(true))
  const formats = join(music, '001 Formats', '2002 - Formats')
  await mkdir(formats, { recursive: true })
  const source = join(root, 'note.wav')
  await writeFile(source, wavFile(6, 330, 44100))
  const made = []
  for (const [n, [end, ...how]] of /** @type {string[][]} */ ([['mp3', '-c:a', 'libmp3lame'], ['m4a', '-c:a', 'aac'], ['ogg', '-c:a', 'libvorbis'], ['opus', '-c:a', 'libopus'], ['flac', '-c:a', 'flac']]).entries()) {
    const done = await run('ffmpeg', ['-v', 'error', '-y', '-i', source, ...how, '-metadata', `title=As ${end}`, '-metadata', 'artist=001 Formats', '-metadata', 'album=Formats', '-metadata', `track=${n + 1}`, join(formats, `0${n + 1}.${end}`)]).then(() => true, () => false)
    if (done) made.push(end)
  }
  if (!made.length) await writeFile(join(formats, '01.flac'), soundingFlac(tone, { title: 'As flac', artist: '001 Formats', album: 'Formats', number: 1 }))
  const discs = Number(values.discs)
  for (let i = 0; i < discs; i++) {
    const dir = join(music, `Artist ${String(i % 97).padStart(2, '0')}`, `${1960 + (i % 60)} - Album ${i}`)
    await mkdir(dir, { recursive: true })
    await cp(join(drawn, covers[i % covers.length]), join(dir, 'cover.webp'))
    await Promise.all(Array.from({ length: 8 }, (_, n) => writeFile(join(dir, `0${n + 1}.flac`), soundingFlac(tone, { artist: `Artist ${i % 97}`, album: `Album ${i}`, title: `Song ${n + 1}`, number: n + 1, year: 1960 + (i % 60) }))))
  }
  await shell(`rm -rf /sdcard/${FOLDER}; mkdir -p /sdcard/Music`)
  await adb('push', '-q', music, '/sdcard/Music/')
  ok(`${discs + 2} discs, ${discs * 8 + 4 + Math.max(1, made.length)} songs on the device (${made.join(', ') || 'no ffmpeg'})`)

  // --- The first time --------------------------------------------------------------------------------------
  await shell(`pm uninstall ${APP}`).catch(() => {})
  await adb('install', '-r', apk)
  const asks = await shell(`dumpsys package ${APP}`)
  for (const permission of ['MANAGE_EXTERNAL_STORAGE', 'READ_EXTERNAL_STORAGE', 'READ_MEDIA_AUDIO', 'WRITE_EXTERNAL_STORAGE']) assert.ok(!asks.includes(`android.permission.${permission}`), `it asks for ${permission}`)
  await shell('locksettings set-disabled false; settings put system accelerometer_rotation 0; settings put system user_rotation 0; svc power stayon true; input keyevent 224; wm dismiss-keyguard; cmd media_session volume --stream 3 --set 3; logcat -c')
  film('film-1-first', 60)
  const start = () => shell(`am start -W -n $(cmd package resolve-activity --brief ${APP} | tail -n 1)`)
  await start()
  await connect()
  await until(async () => (await state()).dialog === 'music', 'the panel of the folders', 60000)
  await page('void document.documentElement')
  scale = await page('devicePixelRatio')
  await page(() => sessionStorage.setItem('signed', '1')) // the page that comes after the folder starts at once
  await wait(700)
  await shot('01-first')
  assert.equal(await page(() => /** @type {any} */ (document.getElementById('online')).checked), false, 'lookups are on')
  ok('it opens, asks for no storage permission, and has lookups off')

  await tap(await middle('#choose'))
  await wait(1500)
  await shot('02-picker')
  if (!(await onScreen(/^Shelfworn$/))) await tapOn(/^Music$/)
  await tapOn(/^Shelfworn$/)
  await tapOn(/^use this folder$/i)
  await tapOn(/^allow$/i)
  await until(() => page(() => document.querySelectorAll('#folders input').length === 1), 'the folder in the list')
  await page(() => {
    const w = /** @type {any} */ (window)
    w.gaps = []
    let before = performance.now()
    const turn = (/** @type {number} */ t) => {
      w.gaps.push(t - before)
      before = t
      requestAnimationFrame(turn)
    }
    requestAnimationFrame(turn)
    // It starts again by itself when it has read all: until then its longest stop is kept where that does not reach.
    setInterval(() => sessionStorage.setItem('stop', String(Math.round(Math.max(...w.gaps)))), 200)
  })
  console.log('    milliseconds each, before:', JSON.stringify(await page(times, ...sample(0))))
  const reading = performance.now()
  await tap(await middle('#done'))
  await wait(2500)
  await shot('03-reading')
  await wait(5000)
  await profile(8)
  let listing = 0
  await until(async () => {
    const said = await page(() => document.getElementById('music')?.textContent ?? '').catch(() => '')
    if (!listing && /Reading \d+ of/.test(said)) listing = performance.now() - reading
    return (await state()).shown
  }, 'the shelf', 420000)
  const count = await page('cds.albums.length')
  assert.equal(count, discs + 2)
  const stop = Number(await page(() => sessionStorage.getItem('stop')))
  ok(`${count} discs on the shelf ${((performance.now() - reading) / 1000).toFixed(1)} s after the folder was chosen (${(listing / 1000).toFixed(1)} s to list it); the page never stopped for more than ${stop} ms`)
  assert.ok(stop < 2500, `it froze for ${stop} ms`)
  await wait(3000)
  await shot('04-shelf')
  console.log('    milliseconds each, afterwards:', JSON.stringify(await page(times, ...sample(30))))

  // --- The hand --------------------------------------------------------------------------------------------
  film('film-2-disc', 170)
  const from = (await state()).goal
  const { wide, high } = await page(() => ({ wide: innerWidth * devicePixelRatio, high: innerHeight * devicePixelRatio }))
  await shell(`input swipe ${wide * 0.9} ${high * 0.5} ${wide * 0.2} ${high * 0.5} 250`)
  await until(async () => (await state()).goal !== from && Number.isInteger((await state()).goal), 'the shelf goes along')
  ok('a finger goes along the shelf')
  await page(() => /** @type {any} */ (window).cds.show('shelf'))
  await page(() => Object.assign(/** @type {any} */ (window).cds.state, { goal: 0 }))
  await page('cds.wake()')
  await wait(2500)
  await tap(await front())
  await until(async () => { const s = await state(); return s.out && s.list === 4 }, 'a tap takes a disc out')
  await wait(2500)
  await shot('05-out')
  await tap(await front())
  await until(async () => (await state()).open > 0.98, 'another opens it')
  await wait(1500)
  await shot('06-open')
  await press('#play')
  await plays(true, 'the music')
  await until(audible, 'a sound that Android hears')
  assert.match((await session()).about, /Note 1/)
  await wait(1500)
  await shot('07-playing')
  ok('a tap takes a disc out, another opens it, and it plays: Android knows the song by its name')

  // --- What a telephone has and a PC has not -----------------------------------------------------------------
  await shell('cmd statusbar expand-notifications')
  // What is on the screen cannot be asked for while something moves in it, and the notification has a wave.
  await until(async () => /android\.title=String \(Note 1\)/.test(await shell('dumpsys notification --noredact')), 'the song in the notification')
  await wait(6000)
  await shot('08-notification')
  await shell('cmd statusbar collapse')
  ok('the notification has the song')
  const dark = await session()
  await shell('input keyevent 223')
  await wait(8000)
  assert.match(await shell('dumpsys power | grep mWakefulness='), /Asleep|Dozing/)
  assert.ok(await audible(), 'it stopped with the screen off')
  assert.ok((await session()).playing)
  await shell('cmd media_session dispatch next')
  await until(async () => /Note 2/.test((await session()).about), 'the next song, from a headset')
  await shell('cmd media_session dispatch pause')
  await plays(false, 'a pause from a headset')
  await shell('cmd media_session dispatch play')
  await plays(true, 'going on from a headset')
  // The song ends by itself, forty seconds long, and nobody is looking.
  await until(async () => /Note 3/.test((await session()).about), 'the song after, by itself', 60000)
  await shot('09-dark').catch(() => {})
  await shell('input keyevent 224')
  await wait(4000)
  await shot('10-lock')
  await shell('wm dismiss-keyguard')
  assert.ok(dark.playing)
  ok('with the screen off it plays on for over a minute, obeys a headset, and goes to the next song by itself')
  await until(async () => (await state()).row === 2, 'the page learns the song')
  ok('and the page, awake again, marks the song that sounds')

  const emulator = (await shell('getprop ro.kernel.qemu; getprop ro.boot.qemu')).includes('1')
  if (emulator) {
    await adb('emu', 'gsm', 'call', '5551234')
    await plays(false, 'a pause for a call')
    await shot('11-call')
    await adb('emu', 'gsm', 'cancel', '5551234')
    await plays(true, 'going on after the call')
    ok('it pauses for a call and goes on after it')
  }

  // --- The words, upright: the third song has them with their moments, the second without -----------------------
  const words = () => page(() => {
    const box = document.querySelector('#lyrics.on')
    if (!box) return null
    const { left, right, top, bottom } = box.getBoundingClientRect()
    const roll = /** @type {HTMLElement} */ (box.firstElementChild)
    const { yaw, pitch } = /** @type {any} */ (window).cds.state.chosen
    return { fits: left >= 0 && right <= innerWidth && bottom < innerHeight, x: (left + right) / 2, y: (top + bottom) / 2, tall: bottom - top, letters: parseFloat(getComputedStyle(box).fontSize), up: parseFloat(roll.style.translate.split(' ')[1] ?? '0'), seen: Number(getComputedStyle(box).opacity), timed: roll.children[0]?.classList.contains('seek-line') === true, turned: `${yaw} ${pitch}` }
  })
  const read = (/** @type {boolean} */ timed) => until(async () => { const w = await words(); return w?.timed === timed && w.seen > 0.95 && w }, timed ? 'the words of the song' : 'the words without moments')
  const pressWords = () => page(() => /** @type {HTMLElement} */ ([...document.querySelectorAll('#menu .wide')].find((e) => e.textContent === 'Lyrics')).click())
  await shell('input keyevent 4')
  await until(async () => (await state()).open < 0.02, 'the lid shut')
  await shell('cmd media_session dispatch previous') // to its start: there is time to look at it
  await until(async () => /Note 3/.test((await session()).about), 'the third song')
  await pressWords()
  const sung = await read(true)
  await wait(1500)
  await shot('10b-words-timed')
  assert.ok(sung.fits && sung.letters >= 17, JSON.stringify(sung))
  await shell('cmd media_session dispatch previous') // the first goes to its start, if it is past it
  await wait(1200)
  if (!/Note 2/.test((await session()).about)) await shell('cmd media_session dispatch previous')
  const still = await read(false)
  await wait(1500)
  await shot('10c-words')
  await shell(`input swipe ${still.x * scale} ${(still.y + still.tall * 0.3) * scale} ${still.x * scale} ${(still.y - still.tall * 0.4) * scale} 500`)
  await wait(1200)
  const moved = await read(false)
  await shot('10d-words-moved')
  assert.ok(moved.up < still.up - 60, `the words went from ${still.up} to ${moved.up}`)
  assert.equal(moved.turned, still.turned, 'reading turned the case')
  await pressWords()
  ok('the words read whole under the case, by themselves and with a finger, which does not turn it')
  await wait(1200)
  await tap(await front())
  await until(async () => (await state()).open > 0.98, 'open again')

  await page(() => /** @type {any} */ (window).kept = 'here')
  await shell('settings put system user_rotation 1')
  await until(() => page('innerWidth > innerHeight'), 'the page on its side')
  await wait(2500)
  await shot('12-landscape')
  assert.equal(await page('window.kept'), 'here', 'turning it started the page again')
  assert.ok((await session()).playing)
  await shell('settings put system user_rotation 0')
  await until(() => page('innerWidth < innerHeight'), 'the page upright')
  await wait(1500)
  ok('it turns with the telephone, and nothing starts again')

  const BACK = 'input keyevent 4'
  assert.ok((await state()).opening)
  await shell(BACK)
  await until(async () => { const s = await state(); return s.out && !s.opening }, 'Back shuts the lid')
  await shell(BACK)
  await until(async () => !(await state()).out, 'Back puts the disc on the shelf')
  await wait(1200)
  const top = () => shell('dumpsys activity activities | grep -m1 -E "topResumedActivity|mResumedActivity"')
  await shell(BACK)
  await until(async () => !(await top()).includes(APP), 'Back leaves')
  await wait(1500)
  assert.ok((await session()).playing, 'leaving stopped the music')
  ok('Back shuts the lid, puts the disc back, and leaves with the music on')

  // --- Another day -----------------------------------------------------------------------------------------
  await start()
  await until(async () => (await state()).shown, 'the shelf again')
  if (made.length) {
    await page(() => Object.assign(/** @type {any} */ (window).cds.state, { goal: 1 }))
    await page('cds.wake()')
    await wait(2000)
    await tap(await front())
    await until(async () => (await state()).list === made.length, 'the disc of the formats')
    await wait(2000)
    await tap(await front())
    await until(async () => (await state()).open > 0.98, 'it opens')
    await press('#play')
    /** @type {Set<string>} */
    const heard = new Set()
    await until(async () => {
      const { about, playing } = await session()
      if (playing) for (const [, end] of about.matchAll(/As (\w+)/g)) heard.add(end)
      return heard.size === made.length
    }, `each format (${made})`, 60000)
    ok(`it plays ${[...heard].join(', ')}, one after another`)
  }
  await shell(`am force-stop ${APP}`)
  await until(async () => !(await shell(`pidof ${APP}`).catch(() => '')).trim(), 'it closes')
  const opened = performance.now()
  await start()
  await connect()
  await until(async () => (await state()).shown, 'the shelf, another day', 60000)
  assert.equal(await page('cds.albums.length'), discs + 2)
  ok(`opened again it remembers the folder: the shelf is there in ${((performance.now() - opened) / 1000).toFixed(1)} s, signature and all`)

  const log = await shell('logcat -d -v brief')
  assert.ok(!new RegExp(`FATAL EXCEPTION[^]{0,400}${APP}|ANR in ${APP}`).test(log), 'it broke: see the log')
  const complaints = log.split('\n').filter((l) => /chromium.*(Uncaught|Refused to|ERROR:CONSOLE)/.test(l))
  assert.deepEqual(complaints, [], 'the page complained')
  ok('nothing broke, and the page had nothing to complain of')
} catch (error) {
  await shot('99-failed').catch(() => {})
  console.error(await state().catch(() => 'the page does not answer'), await session().catch(() => null))
  throw error
} finally {
  await writeFile(join(SHOTS, 'tried.txt'), `${said.join('\n')}\n`)
  await shell('pkill -INT screenrecord').catch(() => {})
  await wait(2000)
  for (const name of ['film-1-first', 'film-2-disc']) await adb('pull', `/sdcard/${name}.mp4`, join(SHOTS, `${name}.mp4`)).catch(() => {})
  await writeFile(join(SHOTS, 'logcat.txt'), await adb('logcat', '-d').catch(() => ''))
  line?.close()
  await rm(root, { recursive: true, force: true }).catch(() => {})
}
process.exit()
