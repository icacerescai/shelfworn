// The Android app itself, on an emulator or a telephone with nothing of value on it: taps it as a hand would, through
// adb, and asks its page how things are. It puts a made-up collection in Music/Shelfworn of the device, and goes from
// the first folder to the screen off. What it leaves in shots/device/ is for a person to look at.
//
//   node tools/android-device.mjs <app.apk> [--discs 500] [--part shelf | music]
//   node tools/android-device.mjs <app.apk> --part update --over <older.apk>
//   node tools/android-device.mjs <app.apk> --part folder --over <older.apk> [--other <another app.apk>] [--losing update | moves | again | kept-first | lost-first]
//
// `shelf` is what many discs and a hand on the shelf do; `music` all that is heard, for which a few discs are enough.
// `update` starts with the older one, puts the app over it as a person would, and looks at what it still knows.
// `folder` goes through what can take the permission of the folder away, and says what Android keeps after each.
import './own-folder.mjs'
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { cp, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs, promisify } from 'node:util'
import sharp from 'sharp'
import { aroundDisc, discNow } from './hand.mjs'
import { JPEG, soundingFlac, wavFile, wordsFile } from './made.mjs'
import { ADB, adbWithin, canSee, centreOf, doorTo, lookAt, nodesOf, pageAt, pressSurely, until, wait } from './android-press.mjs'
import { startTurn } from './android-turn.mjs'
import { opensWhereLeft, readSome, writeReading } from './update-reading.mjs'

const { values, positionals: [apk] } = parseArgs({ allowPositionals: true, options: { discs: { type: 'string', default: '500' }, app: { type: 'string', default: 'dev.shelfworn.app.debug' }, part: { type: 'string', default: 'all' }, over: { type: 'string' }, other: { type: 'string' }, losing: { type: 'string', default: 'all' } } })
if (!apk) throw new Error('which APK?')
if (!['all', 'shelf', 'music', 'update', 'folder'].includes(values.part)) throw new Error('which part?')
if (['update', 'folder'].includes(values.part) !== Boolean(values.over)) throw new Error('--part update or folder and --over go together')
const SHELF = ['all', 'shelf'].includes(values.part)
const MUSIC = ['all', 'music'].includes(values.part)
const UPDATE = values.part === 'update'
const PERMISSION = values.part === 'folder'
const APP = values.app
const FOLDER = 'Music/Shelfworn'
const SHOTS = fileURLToPath(new URL('../shots/device/', import.meta.url))
const run = promisify(execFile)
const began = performance.now()
const said = /** @type {string[]} */ ([])
const ok = (/** @type {string} */ text) => {
  said.push(text)
  console.log(`ok  ${((performance.now() - began) / 1000).toFixed(0)} s  ${text}`)
}
const { adb, shell } = adbWithin(240000)
// The emulator that android/telephone.sh turned on may end by itself. It does not come back, and what was asked of it
// is never answered: it is looked at from beside every wait.
const machine = Number(await readFile(new URL('../shots/emulator.pid', import.meta.url), 'utf8').catch(() => 0))
if (machine) setInterval(() => {
  try {
    process.kill(machine, 0)
  } catch {
    console.error('The emulator ended by itself')
    process.exit(1)
  }
}, 1000).unref()
/** Films the screen by itself, for as long as Android lets one film be, which is three minutes. @param {string} name @param {number} seconds */
const film = (name, seconds) => void run(ADB, ['shell', `screenrecord --time-limit ${seconds} --bit-rate 3000000 /sdcard/${name}.mp4`]).catch(() => {})
const shot = async (/** @type {string} */ name) => writeFile(join(SHOTS, `${name}.png`), await adb('exec-out', 'screencap', '-p'))

// --- The page ----------------------------------------------------------------------------------------------
const { connect, page, send, close } = doorTo({ adb, shell, app: APP, port: 9333 })
/** The window that has the screen: that of the notifications is the lock screen's too. */
const inFront = () => shell('dumpsys window | grep mCurrentFocus')
// `shown`: and the signature has left, which takes every press while it is over the shelf.
const state = () => page(() => {
  const { cds } = /** @type {any} */ (window)
  const c = cds?.state.chosen
  return { goal: cds?.state.goal, out: Boolean(c), opening: Boolean(c?.opening), open: c?.open ?? 0, list: c?.list?.tracks.length ?? 0, row: c?.list?.lit[0].row ?? -1, shown: Boolean(cds?.shown()) && !document.getElementById('signature'), dialog: document.querySelector('dialog[open]')?.id ?? '', words: document.querySelector('#play span')?.textContent }
})
/** The screen's pixels for each of the page's. @type {number} */
let scale = 1
/** Where on the screen something of the page is, when the page begins at `from`. */
const onScreenAt = (/** @type {{ x: number, y: number }} */ { x, y }, /** @type {{ x: number, y: number }} */ from) => ({ x: Math.round(from.x + x * scale), y: Math.round(from.y + y * scale) })
const tap = async (/** @type {{ x: number, y: number }} */ point) => {
  const { x, y } = onScreenAt(point, await pageAt(shell))
  await shell(`input tap ${x} ${y}`)
}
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
  return centreOf(nodesOf(await shell('cat /sdcard/ui.xml')), text)
}
async function tapOn(/** @type {RegExp} */ text, ms = 20000) {
  const { x, y } = await until(() => onScreen(text), `${text} on the screen`, ms)
  await shell(`input tap ${x} ${y}`)
  await wait(900)
}
/** With no Music on the telephone, and into Download, which Android refuses: back from there the page says what to do. */
async function refused() {
  const says = () => page(() => document.getElementById('music-says')?.textContent)
  const use = async () => /enabled="true"/.test(nodesOf(await shell('cat /sdcard/ui.xml')).find((node) => /text="use this folder"/i.test(node)) ?? '')
  const back = async () => {
    for (let i = 0; i < 6 && !(await inFront()).includes(`${APP}/`); i++) {
      await shell('input keyevent 4')
      await wait(1200)
    }
  }
  assert.equal(await says(), '', 'it says something before anything happened')
  await shell('mkdir -p /sdcard/Download/Inside; mv /sdcard/Music /sdcard/Elsewhere')
  try {
    await tap(await middle('#choose'))
    await wait(2500)
    await shot('02a-picker-without-music')
    // Where it opens then is Android's to say: the list of places leads to the telephone's own from any.
    if (!(await onScreen(/^Download$/))) {
      await tapOn(/^Show roots$/)
      await tapOn(/^(sdk_|Android SDK|Pixel)/)
    }
    await tapOn(/^Download$/)
    await until(() => onScreen(/protect your privacy/i), 'Android to refuse Download')
    await shot('02b-download-refused')
    assert.equal(await use(), false, 'Download can be used')
    await tapOn(/^Inside$/)
    await until(async () => !(await onScreen(/protect your privacy/i)) && use(), 'a folder inside Download to be one that can be used')
    await back()
    assert.match(await until(says, 'what to do, back from the picker', 5000), /Download/)
    await shot('02c-says-what-to-do')
    // In the other languages the folder has the same name in Android's window as in what the page says.
    const files = /\S+(?=\/)/.exec(await shell('cmd package resolve-activity --brief -a android.intent.action.OPEN_DOCUMENT_TREE | tail -n 1'))?.[0]
    const speak = (/** @type {string} */ lang) => page((/** @type {string} */ to) => /** @type {HTMLElement} */ (document.querySelector(`#first-languages [lang=${to}]`)).click(), lang)
    for (const [lang, line, button] of /** @type {const} */ ([['es', /^Android no permite elegir Download\./, /^Usar esta carpeta$/i], ['ja', /「Download」/, /^このフォルダを使用$/]])) {
      await speak(lang)
      assert.match(await says(), line)
      await shot(`02d-says-it-${lang}`)
      await shell(`cmd locale set-app-locales ${files} --locales ${lang}`)
      await tap(await middle('#choose'))
      await until(() => onScreen(button), `the picker in ${lang}`)
      await tapOn(/^Download$/)
      await shot(`02e-download-${lang}`)
      await back()
    }
    await shell(`cmd locale set-app-locales ${files}`)
    await speak('en')
  } finally { await shell('mv /sdcard/Elsewhere /sdcard/Music') }
  ok('with no Music the picker opens all the same; Android refuses Download, and back from there the page says what to do')
}
/** Whose the telephone's own files are: it gives the permission of a folder. */
const PROVIDER = 'com.android.externalstorage'
/** What Android holds for the app: `kept` stays when the app ends, and one that is not kept goes with it. */
const grants = async () => (await shell('dumpsys activity permissions')).split('UriPermission{').slice(1)
  .filter((one) => new RegExp(`targetPkg=${APP.replaceAll('.', '\\.')}\\s`).test(one))
  .map((one) => ({ uri: /content:\/\/\S+/.exec(one)?.[0] ?? '', kept: /persisted=0x[1-9a-f]/.test(one) }))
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
/** From one song to the next Android may say for a moment that it waits: music that stopped does not come back by itself. */
const goesOn = (/** @type {string} */ name) => until(async () => (await session()).playing && await audible(), name, 3000)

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

/** With a disc out and the buttons gone, a finger at the bottom brings them. It is a real touch: `input tap` can reach the page as no kind of pointer. */
async function buttonsCome() {
  const buttons = () => page(() => ({ shown: /** @type {any} */ (window).cds.hud.shown(), opacity: Number(getComputedStyle(/** @type {HTMLElement} */ (document.getElementById('close-up'))).opacity), x: innerWidth / 2, y: innerHeight - 12 }))
  const { x, y } = await until(async () => { const b = await buttons(); return !b.shown && b.opacity === 0 && b }, 'the buttons to leave')
  await page(() => addEventListener('pointerdown', (e) => { /** @type {any} */ (window).finger = e.pointerType }, { capture: true, once: true }))
  for (const type of ['touchStart', 'touchEnd']) send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] })
  await wait(1200)
  const { shown, opacity } = await buttons()
  assert.equal(await page('window.finger'), 'touch', 'what the page got was no touch')
  assert.ok(shown && opacity === 1, 'a tap at the bottom did not bring the buttons')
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
  if (UPDATE) {
    // In the same folder: Android's own panel is gone through once.
    const paper = await sharp({ create: { width: 400, height: 600, channels: 3, background: '#c8b89a' } }).jpeg().toBuffer()
    await mkdir(join(music, '002 Covered'))
    await writeFile(join(music, '002 Covered', '01.flac'), soundingFlac(tone, { title: 'Covered', artist: '002 Covered', album: 'Covered', number: 1, year: 2003, picture: paper }))
    await writeReading(join(music, 'Comics'))
  }
  if (!values.over) {
    // A telephone's own sounds, and what an app hides: none of it is a disc, so they are not in the count. The older versions take them for discs.
    for (const dir of ['Ringtones', 'Notifications', 'WhatsApp Voice Notes', 'Hidden/Sounds']) {
      await mkdir(join(music, dir), { recursive: true })
      await writeFile(join(music, dir, 'Ping.flac'), soundingFlac(tone, { title: 'Ping', artist: dir, album: dir, number: 1 }))
    }
    await writeFile(join(music, 'Hidden', '.nomedia'), '')
    // And its photos, which are no comics.
    for (const dir of ['DCIM/Camera', 'WhatsApp Images/Private']) {
      await mkdir(join(music, dir), { recursive: true })
      await writeFile(join(music, dir, 'Photo.jpg'), JPEG)
    }
  }
  await shell(`rm -rf /sdcard/${FOLDER}; mkdir -p /sdcard/Music`)
  await adb('push', '-q', music, '/sdcard/Music/')
  const songs = discs * 8 + 4 + Math.max(1, made.length) + (UPDATE ? 1 : 0)
  const all = discs + (UPDATE ? 3 : 2)
  ok(`${all} discs, ${songs} songs on the device (${made.join(', ') || 'no ffmpeg'})`)

  // Android looks through a new file when it is first opened, over the same storage. A person's music it already knows.
  await shell('nohup content call --uri content://media --method scan_volume --arg external_primary >/dev/null 2>&1 &')
  await wait(3000)
  const looked = performance.now()
  await until(async () => {
    await shell('logcat -c')
    await wait(5000)
    return !(await shell("logcat -d -s 'ModernMediaScanner:*'")).includes('ModernMediaScanner')
  }, 'Android has looked through the new files', 300000)
  ok(`Android looked through them by itself for ${Math.round((performance.now() - looked) / 1000)} s`)

  // --- The first time --------------------------------------------------------------------------------------
  await shell(`pm uninstall ${APP}`).catch(() => {})
  await adb('install', '-r', values.over ?? apk)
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

  if (SHELF) await refused()
  await tap(await middle('#choose'))
  await wait(1500)
  await shot('02-picker')
  if (SHELF) {
    await until(() => onScreen(/^Shelfworn$/), 'what is in Music, with nothing touched')
    ok('the first time the picker opens in Music')
  } else if (!(await onScreen(/^Shelfworn$/))) await tapOn(/^Music$/)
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
  if (SHELF) console.log('    milliseconds each, before:', JSON.stringify(await page(times, ...sample(0))))
  const reading = performance.now()
  let listing = 0
  const listed = async () => {
    const said = await page(() => document.getElementById('music')?.textContent ?? '').catch(() => '')
    if (!listing && /Reading \d+ of/.test(said)) listing = performance.now() - reading
  }
  await until(async () => { await listed(); return page(canSee) }, 'what the folder has', 420000)
  await pressSurely({
    look: () => page(lookAt, '#done'), inFront: async () => (await inFront()).includes(`${APP}/`),
    tap: async (at) => { await page(() => getSelection()?.removeAllRanges()); await tap(at) }
  })
  await wait(1500)
  await shot('03-reading')
  await until(async () => {
    await listed()
    return (await state()).shown
  }, 'the shelf', 420000)
  const count = await page('cds.albums.length')
  assert.equal(count, all)
  const stop = Number(await page(() => sessionStorage.getItem('stop')))
  const took = (performance.now() - reading) / 1000
  ok(`${count} discs on the shelf ${took.toFixed(1)} s after the folder was chosen: ${(listing / 1000).toFixed(1)} s to list it, and ${((took * 1000 - listing) / songs).toFixed(1)} ms for each of its ${songs} songs; the page never stopped for more than ${stop} ms`)
  console.log('    songs Android looked through meanwhile:', (await shell("logcat -d -s 'ModernMediaScanner:*'")).split('without millis').length - 1)
  assert.ok(stop < 2500, `it froze for ${stop} ms`)
  await wait(3000)
  await shot('04-shelf')
  if (SHELF) console.log('    milliseconds each, afterwards:', JSON.stringify(await page(times, ...sample(30))))

  /** As the app asks for it: the page's own `fetch` does not get to the library, see android/web/calls.js. @param {string} url @param {object} [how] @returns {Promise<{ status: number, text: string }>} */
  const toLibrary = (url, how) => page((/** @type {string} */ url, /** @type {string} */ body) => new Promise((done) => {
    // The answer goes to whoever asked, and to nobody else. As the page does, each question has a name of its own, and it
    // is said that the answer came: the library keeps it until then, for the same name asked again.
    const [api, answers] = [new BroadcastChannel('api'), new BroadcastChannel('api check')]
    const ask = `check ${Math.random()}`
    answers.onmessage = ({ data }) => {
      if (data.answer !== ask) return
      api.postMessage({ came: ask })
      api.close()
      answers.close()
      done({ status: data.status, text: typeof data.body === 'string' ? data.body : '' })
    }
    api.postMessage({ ask, url, method: body ? 'POST' : 'GET', body })
  }), url, how ? JSON.stringify(how) : '')
  const asked = async (/** @type {string} */ url, /** @type {object} */ how) => {
    const { status, text } = await toLibrary(url, how)
    assert.equal(status, 200, url)
    return JSON.parse(text)
  }
  if (!values.over) {
    const { volumes } = await until(async () => { const comics = await asked('/api/comics', {}); return comics.phase === 'ready' && comics }, 'the comics to be read', 120000)
    assert.equal(volumes, 0, 'the photos of the telephone are comics')
  }

  // --- A newer one over it -----------------------------------------------------------------------------------
  if (UPDATE) {
    /** Which one is installed, as Android says. */
    const installed = async () => {
      const is = await shell(`dumpsys package ${APP}`)
      return { code: Number(/versionCode=(\d+)/.exec(is)?.[1]), name: /versionName=(\S+)/.exec(is)?.[1] }
    }
    const comicsRead = () => until(async () => {
      const { phase, folders, shelf = [] } = await asked('/api/comics', {})
      return phase === 'ready' && {
        folders: folders.map((/** @type {any} */ f) => f.path),
        volumes: shelf.map((/** @type {any} */ v) => ({ id: v.id, series: v.series, number: v.number, pages: v.pages })),
        worn: await page(() => localStorage.getItem('worn'))
      }
    }, 'the comics to be read', 120000)
    const knows = () => page(() => ({ discs: /** @type {any} */ (window).cds.albums.map((/** @type {any} */ a) => a.id), language: localStorage.getItem('language'), touches: localStorage.getItem('touch-volume'), order: /** @type {any} */ (window).cds.rows.by(), listened: /** @type {any} */ (window).cds.uses?.of(/** @type {any} */ (window).cds.albums.find((/** @type {any} */ a) => a.title === 'Covered').id) ?? null }))
    await page(() => { localStorage.setItem('language', 'es'); localStorage.setItem('touch-volume', '0.25'); localStorage.setItem('order', 'year') })
    // What lookups had saved for a disc without a cover, without asking anybody.
    const looked = await page(async (/** @type {number[]} */ jpeg) => {
      const { id } = /** @type {any} */ (window).cds.albums.find((/** @type {any} */ a) => !a.hasCover)
      const found = { discs: { [id]: { asked: Date.now(), about: '', cover: true, mediumChecked: true, medium: false, found: { artist: '', title: '', year: 2002, group: 'legacy', release: null, art: [], tracks: {} } } } }
      await new Promise((/** @type {(is?: any) => void} */ done, failed) => {
        const asked = indexedDB.open('shelfworn', 1)
        asked.onerror = () => failed(asked.error)
        asked.onsuccess = () => {
          const change = asked.result.transaction('files', 'readwrite')
          change.objectStore('files').put(JSON.stringify(found), '/data/found.json')
          change.objectStore('files').put(new Uint8Array(jpeg), `/data/covers/${id}`)
          change.oncomplete = done
          change.onerror = change.onabort = () => failed(change.error)
        }
      })
      return id
    }, [...JPEG])
    const older = await installed()
    // 0.5 is the first of them with comics: their folder, how worn things look, and what was listened to. And from 0.5.1 on there are books.
    const withComics = older.name?.startsWith('0.5.')
    const withBooks = withComics && older.name !== '0.5.0'
    if (withComics) {
      if (!withBooks) await shell(`rm /sdcard/${FOLDER}/Comics/Written.epub`)
      await page(() => localStorage.setItem('worn', '{"on":true,"level":1}'))
      const { folders } = await asked('/api/library', {})
      assert.equal((await asked('/api/comics/folders', { folders: folders.map((/** @type {any} */ f) => f.path) })).folders.length, 1)
    }
    // The one whose cover is inside its song, and not beside it.
    const cover = () => page(() => { const { id, hasCover } = /** @type {any} */ (window).cds.albums.find((/** @type {any} */ a) => a.title === 'Covered'); return { id, hasCover } })
    const covered = await cover()
    assert.equal(covered.hasCover, true, 'the cover inside the song is not seen by the older one')
    const comics = withComics ? await comicsRead() : null
    if (comics) {
      assert.equal(comics.volumes.length, withBooks ? 2 : 1)
      await page((/** @type {string} */ id) => /** @type {any} */ (window).cds.uses.listened(id, 77), covered.id)
      assert.equal((await knows()).listened?.seconds, 77)
    }
    const left = withBooks ? await readSome(page) : null
    const known = { ...await knows(), order: 'year' }
    await shell('input keyevent 3')
    await wait(8000) // Chromium writes down what a page keeps every few seconds
    await shell('logcat -c')
    await adb('install', '-r', apk)
    const newer = await installed()
    assert.equal(newer.name, JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8')).version)
    assert.ok(newer.code > older.code, `${newer.code} does not come after ${older.code}`)
    await start()
    await connect()
    await until(async () => (await state()).shown, 'the shelf, after the update', 60000)
    assert.deepEqual(await knows(), known)
    assert.deepEqual(await cover(), covered, 'the cover inside the song is not as it was')
    assert.equal((await toLibrary(`/api/cover/${covered.id}`)).status, 200, 'the cover inside the song is gone')
    if (comics) assert.deepEqual(await comicsRead(), comics, 'the comics, their folder or the wear are not as they were')
    if (left) {
      await opensWhereLeft(page, left)
      ok('the comic and the book open where they were left')
    }
    assert.equal(await page((/** @type {string} */ id) => /** @type {any} */ (window).cds.albums.find((/** @type {any} */ a) => a.id === id)?.hasCover, looked), true, 'what was looked up is forgotten')
    assert.equal((await toLibrary(`/api/cover/${looked}`)).status, 200, 'the cover that was looked up is gone')
    assert.equal((await state()).dialog, '', 'it asks for something again')
    assert.equal(await page(() => Boolean(document.getElementById('tutorial')?.hidden)), true, 'existing users are not forced into the tutorial on update')
    assert.equal(await page(() => Boolean(document.querySelector('#menu [data-act=help]'))), true, 'existing users still have the controls in the menu')
    assert.equal(await page('document.documentElement.lang'), 'es')
    if (comics) {
      // Android forgets the permission, as when Files renames the folder: nothing of what the app knows is lost, it says what
      // happened, and one button and Android's own two put it right for good.
      await shell(`pm clear ${PROVIDER}`)
      const again = async () => {
        await shell(`am force-stop ${APP}`)
        await wait(1000)
        await start()
        await connect()
        await until(async () => (await state()).shown, 'the shelf', 60000)
      }
      await again()
      assert.deepEqual(await grants(), [])
      const note = () => page(() => { const on = document.getElementById('note')?.classList.contains('on'); const act = document.getElementById('note-act'); return on && !act?.hidden && { says: document.getElementById('note-says')?.textContent, act: act?.textContent } })
      const said = await until(note, 'what happened to the folder, and the button')
      assert.match(said.says, /Android ya no deja leer .*Shelfworn/)
      assert.equal(said.act, 'Elegirla otra vez')
      await shot('04b-no-permission')
      const troubles = async () => [...(await asked('/api/library', {})).folders, ...(await asked('/api/comics', {})).folders].map((f) => f.trouble)
      await until(async () => (await troubles()).every((trouble) => trouble === 'closed'), 'both to say it')
      assert.deepEqual([await knows(), await comicsRead()], [known, comics], 'without the permission it forgot something')
      await page(() => { const w = /** @type {any} */ (window); void w.cds.player.play(w.cds.albums.find((/** @type {any} */ a) => a.artist === '000 Device').id) })
      await until(async () => /Android ya no deja leer su carpeta/.test((await note()).says ?? ''), 'why the song does not sound')
      await shot('04c-no-permission-song')
      await tap(await middle('#note-act'))
      await tapOn(/^use this folder$/i) // it opened at the folder itself
      await tapOn(/^allow$/i)
      await until(async () => (await troubles()).every((trouble) => trouble === null), 'the folder, read again')
      assert.ok((await grants()).every(({ kept }) => kept), 'the permission goes when the app ends')
      await again()
      assert.equal((await grants()).length, 1, 'the permission went when the app ended')
      assert.deepEqual([await troubles(), await knows(), await comicsRead()], [[null, null], known, comics])
      ok('without the permission of its folder it says so and keeps everything, and one button has it chosen again for good')
    }
    await wait(3000)
    await shot('04-updated')
    // By artist again, for what follows: the disc to listen to comes first there.
    await page("void (() => { for (let i = 0; i < 5 && cds.rows.by() !== 'artist'; i++) cds.nextOrder() })()")
    await until(async () => (await page('cds.rows.by()')) === 'artist' && (await state()).shown, 'the shelf by artist', 60000)
    ok(`${newer.name} (${newer.code}) over ${older.name} (${older.code}) keeps the folder, its ${known.discs.length} discs, the settings and what was looked up${comics ? ', and the comics with their folder and what was listened to' : ''}`)
  }

  // --- The permission of the folder, and what can take it away -------------------------------------------------
  if (PERMISSION) {
    const said = async (/** @type {string} */ when) => {
      const all = await grants()
      console.log(`    ${when}: ${all.map(({ uri, kept }) => `${decodeURIComponent(uri)} ${kept ? 'kept' : 'for now'}`).join(', ') || 'no permission at all'}`)
      return all
    }
    /** Plays the first song, and gives what the page says when it does not sound. */
    const tries = async (/** @type {string} */ when) => {
      await until(async () => (await state()).shown, `the shelf, ${when}`, 90000)
      await page(() => { const w = /** @type {any} */ (window); document.getElementById('note-close')?.click(); return void w.cds.player.play(w.cds.albums.find((/** @type {any} */ a) => a.artist === '000 Device').id) })
      const says = await until(async () => (await session()).playing ? 'it plays' : page(() => { const note = document.getElementById('note'); return note?.classList.contains('wrong') && document.getElementById('note-says')?.textContent }), `a sound or a word, ${when}`, 20000)
      console.log(`    ${when}: ${says}`)
      if (says === 'it plays') await shell('cmd media_session dispatch pause')
      return says
    }
    const again = async () => {
      await shell(`am force-stop ${APP}`)
      await wait(1000)
      await start()
      await connect()
    }
    const reboot = async () => {
      close()
      await adb('reboot')
      await adb('wait-for-device')
      await until(async () => (await shell('getprop sys.boot_completed')).trim() === '1', 'Android, on again', 240000)
      await wait(20000)
      await shell('settings put global hide_error_dialogs 1; svc power stayon true; input keyevent 224; wm dismiss-keyguard')
      await start()
      await connect()
    }
    /** The same folder is chosen again, as somebody would in the panel. */
    const chosenAgain = async (/** @type {string} */ when) => {
      await until(async () => (await state()).shown, `the shelf, ${when}`, 90000)
      // The published versions before 0.5.3 have it as a button of their menu.
      await page(() => (/** @type {HTMLElement | null | undefined} */ (document.querySelector('#settings [data-set=folders]') ?? document.querySelector('#to-music')))?.click())
      await until(async () => (await state()).dialog === 'music', 'the panel of the folders')
      await wait(1500)
      await shot('25-panel')
      // From 0.5.3 one that is lost has its own button for it.
      const lost = '#folders li > button:not([hidden])'
      await tap(await middle(await page((/** @type {string} */ lost) => Boolean(document.querySelector(lost)), lost) ? lost : '#choose'))
      await wait(2500)
      await shot('26-picker')
      if (await onScreen(/^use this folder$/i) === null || !(await onScreen(/^(Shelfworn|000 Device)$/))) await tapOn(/^Music$/)
      if (await onScreen(/^Shelfworn$/) && !(await onScreen(/^000 Device$/))) await tapOn(/^Shelfworn$/)
      await tapOn(/^use this folder$/i)
      await tapOn(/^allow$/i)
      await wait(2000)
      await said(when)
      await page(() => /** @type {HTMLElement} */ (document.getElementById('done')).click())
      await wait(5000)
      await tries(when)
    }
    /** Each can go by itself, and at the same time as the others on another telephone. */
    const goes = (/** @type {string} */ what) => ['all', what].includes(values.losing)
    await said('after choosing it')
    await tries('after choosing it')
    await wait(12000) // Android writes them down ten seconds after
    // In the older one, before the update: with its permission kept, and with it lost already.
    if (values.losing === 'lost-first') {
      await shell(`pm clear ${PROVIDER}`)
      await wait(2000)
      await said('with the permission taken away, before the update')
      await again()
    }
    if (['kept-first', 'lost-first'].includes(values.losing)) {
      await chosenAgain('chosen again, before the update')
      await wait(12000)
    }

    await adb('install', '-r', apk)
    await said('after the update')
    await start()
    await connect()
    await tries('after the update')
    if (goes('update')) {
    await again()
    await said('closed and opened')
    await tries('closed and opened')
    await reboot()
    await said('after turning the telephone off and on')
    await tries('after turning the telephone off and on')

    if (values.other) {
      await adb('install', '-r', values.other)
      const other = (await shell('pm list packages dev.shelfworn')).split('\n').map((l) => l.replace('package:', '').trim()).find((name) => name && name !== APP)
      await shell(`pm uninstall ${other}`)
      await said(`after ${other} came and went`)
    }
    await adb('root').catch(() => {})
    await wait(3000)
    await adb('wait-for-device')
    await shell('settings put global auto_time 0; date 010112002020')
    console.log('    the clock says', (await shell('date')).trim())
    await reboot()
    await said('with the clock years behind, off and on')
    await tries('with the clock years behind')
    await shell(`date ${new Date().toISOString().replace(/^(\d+)-(\d+)-(\d+)T(\d+):(\d+).*/, '$2$3$4$5$1')}; settings put global auto_time 1`)
    await said('with the clock right again')
    }
    if (goes('moves')) {

    await shell(`cd /sdcard/${FOLDER} && cp -r '001 Formats' '003 Copied' && mv '003 Copied' '000 Device/Moved' && mv '000 Device/Moved' '004 Moved'`)
    await said('after albums were copied and moved inside it')
    await shell(`mv /sdcard/${FOLDER} /sdcard/${FOLDER}2`)
    await said('with the folder renamed by a path')
    await again()
    await tries('with the folder renamed by a path')
    await shell(`mv /sdcard/${FOLDER}2 /sdcard/${FOLDER}`)
    await again()
    await said('with its name back')
    await tries('with its name back')

    // Android's own Files app tells its storage to rename it, and that one takes the permissions of the old name away.
    try {
      await shell(`am start -a android.intent.action.VIEW -d 'content://${PROVIDER}.documents/document/primary%3AMusic' -t vnd.android.document/directory`)
      await wait(4000)
      await shot('20-files')
      const { x, y } = await until(() => onScreen(/^Shelfworn$/), 'the folder in Files')
      await shell(`input swipe ${x} ${y} ${x} ${y} 1200`)
      await wait(1500)
      await shot('21-files-held')
      if (!(await onScreen(/^Rename$/))) await tapOn(/^More options$/)
      await tapOn(/^Rename$/)
      await shell('input keyevent 123; input text 9')
      await wait(3000) // the keyboard comes, and moves what is there
      await shot('22-files-rename')
      await tapOn(/^OK$/i)
      await wait(2000)
      console.log('    the folders now:', (await shell('ls /sdcard/Music')).trim().split('\n').join(', '))
      await said('with the folder renamed in Files')
      await shell(`mv /sdcard/${FOLDER}9 /sdcard/${FOLDER}`)
    } catch (error) {
      console.log('    Files did not rename it:', String(error))
      await shot('23-files-failed')
    }
    await again()
    await tries('after Files renamed it, with its name back')

    }
    if (goes('again')) {
    // The same loss, sure to happen: the permissions its storage gave are forgotten.
    await shell(`pm clear ${PROVIDER}`)
    await wait(2000)
    await said('with the permission taken away')
    await again()
    await tries('with the permission taken away')
    await shot('24-no-permission')
    const status = () => page(() => new Promise((done) => {
      const [api, answers] = [new BroadcastChannel('api'), new BroadcastChannel('api check')]
      const ask = `check ${Math.random()}`
      answers.onmessage = ({ data }) => { if (data.answer !== ask) return; api.postMessage({ came: ask }); api.close(); answers.close(); done(JSON.parse(data.body)) }
      api.postMessage({ ask, url: '/api/library', method: 'POST', body: '{}' })
    }))
    console.log('    the library says:', JSON.stringify((await status()).folders))

    await chosenAgain('with the same folder chosen again')
    await again()
    await said('chosen again, then closed and opened')
    await tries('chosen again, then closed and opened')
    }
  }

  if (!PERMISSION) {
  // --- The hand --------------------------------------------------------------------------------------------
  film('film-2-disc', 170)
  const { wide, high } = await page(() => ({ wide: innerWidth * devicePixelRatio, high: innerHeight * devicePixelRatio }))
  if (SHELF) {
    const from = (await state()).goal
    await shell(`input swipe ${wide * 0.9} ${high * 0.5} ${wide * 0.2} ${high * 0.5} 250`)
    await until(async () => (await state()).goal !== from && Number.isInteger((await state()).goal), 'the shelf goes along')
    ok('a finger goes along the shelf')
    // Faster than their prints can be made: cases are there all the same.
    await page(() => {
      const w = /** @type {any} */ (window)
      const { stage } = w.cds
      const { draw } = stage
      w.pictures = []
      stage.draw = (/** @type {any[]} */ ...how) => {
        draw(...how)
        w.pictures.push({ t: performance.now(), cases: how[0].length, own: w.cds.shown() })
      }
      /** How each finger left: its moves, and how far from where it came. */
      w.fingers = []
      let finger = { x: 0, moves: 0 }
      const over = new AbortController()
      for (const what of ['pointerdown', 'pointermove', 'pointerup', 'pointercancel']) {
        document.getElementById('stage')?.addEventListener(what, (e) => {
          const { clientX: x } = /** @type {PointerEvent} */ (e)
          if (what === 'pointerdown') finger = { x, moves: 0 }
          else if (what === 'pointermove') finger.moves++
          else w.fingers.push({ how: what, moves: finger.moves, far: Math.round(Math.abs(x - finger.x)) })
        }, { capture: true, signal: over.signal })
      }
      w.endSwipes = () => {
        stage.draw = draw
        over.abort()
        return w.pictures
      }
    })
    const before = (await state()).goal
    // Through the page's door: `input swipe` this short comes with no moves here, which is a tap.
    const middleOfIt = high / 2 / scale
    const touch = (/** @type {string} */ type, /** @type {number[]} */ ...xs) => send('Input.dispatchTouchEvent', { type, touchPoints: xs.map((x) => ({ x: (x * wide) / scale, y: middleOfIt })) })
    for (let i = 0; i < 16; i++) {
      touch('touchStart', 0.9)
      for (let k = 1; k <= 6; k++) {
        touch('touchMove', 0.9 - k * 0.13)
        await wait(8)
      }
      touch('touchEnd')
      await wait(110)
    }
    await shot('04-swiped')
    const left = await page('performance.now()')
    await until(async () => (await state()).shown, 'the prints of where it came to', 60000)
    await wait(500)
    const pictures = /** @type {{ t: number, cases: number, own: boolean }[]} */ (await page('endSwipes()'))
    const lasts = pictures.map(({ t }, i) => Math.min(1000, (pictures[i + 1]?.t ?? t) - t))
    const empty = pictures.filter(({ cases }) => cases === 0).length
    const inOrder = [...lasts].sort((a, b) => a - b)
    const { goal: came, out } = await state()
    const passed = came - before
    const fingers = /** @type {{ how: string, moves: number, far: number }[]} */ (await page('fingers'))
    const unmoved = fingers.filter(({ moves }) => !moves)
    console.log(`    ${fingers.length} fingers left, ${fingers.filter(({ how }) => how === 'pointercancel').length} of them taken away, ${unmoved.length} with no move before, ${unmoved.map(({ far }) => far).join(' ')} from where they came`)
    const swiped = `${passed} discs went by in ${pictures.length} pictures, ${empty} of them with none, for ${pictures.reduce((sum, { cases }, i) => sum + (cases ? 0 : lasts[i]), 0).toFixed(0)} ms; a picture ${inOrder[inOrder.length >> 1]?.toFixed(0)} ms, 95% under ${inOrder[Math.floor(inOrder.length * 0.95)]?.toFixed(0)}; own prints ${((pictures.find(({ t, own }) => own && t > left)?.t ?? left) - left).toFixed(0)} ms after`
    assert.ok(!out, `a swipe took a case out: ${swiped}`)
    assert.ok(passed > 20, `it did not go far: ${swiped}`)
    assert.equal(empty, 0, `the shelf went black under fast swipes: ${swiped}`)
    ok(`under fast swipes, ${swiped}`)
    await page(() => /** @type {any} */ (window).cds.show('shelf'))
  }
  await page(() => Object.assign(/** @type {any} */ (window).cds.state, { goal: 0 }))
  await page('cds.wake()')
  // It is touched where it is once it is there: a slow machine is still bringing the view after the seconds that it takes on others.
  await until(() => page(() => {
    const { state, mixAt } = /** @type {any} */ (window).cds
    return Math.abs(state.scroll - state.goal) < 0.001 && mixAt(Math.round(state.scroll))[state.view] > 0.999
  }), 'the shelf at rest, before a disc is touched')
  await wait(1000)
  await tap(await front())
  await until(async () => { const s = await state(); return s.out && s.list === 4 }, 'a tap takes a disc out')
  await wait(2500)
  await shot('05-out')
  await buttonsCome()
  ok('with a disc out, a tap brings back the buttons that had left')
  if (SHELF) {
    await page(startTurn)
    const y = Math.round(high * 0.6)
    await shell(`input swipe ${Math.round(wide * 0.3)} ${y} ${Math.round(wide * 0.7)} ${y} 2500`)
    const result = await page('finishTurn()')
    console.log('    turning', JSON.stringify(result))
    await wait(1000)
  }
  await tap(await front())
  await until(async () => (await state()).open > 0.98, 'another opens it')
  await wait(1500)
  await shot('06-open')
  ok('a tap takes a disc out, and another opens it')
  if (MUSIC || UPDATE) {
    await press('#play')
    await plays(true, 'the music')
    await until(audible, 'a sound that Android hears')
    assert.match((await session()).about, /Note 1/)
    await wait(1500)
    await shot('07-playing')
    ok('it plays: Android knows the song by its name')
  }
  if (MUSIC) {
    // --- The disc under a finger -------------------------------------------------------------------------------
    // From near the start of the second song: half a turn on, and then back until it is in the first.
    await shell('cmd media_session dispatch next')
    await until(async () => /Note 2/.test((await session()).about), 'the second song')
    const asked = { evaluate: page }
    const { round, beside } = await aroundDisc(asked, 8)
    const from = await pageAt(shell)
    const finger = (/** @type {string} */ what, /** @type {{ x: number, y: number }} */ point) => {
      const { x, y } = onScreenAt(point, from)
      return shell(`input motionevent ${what} ${x} ${y}`)
    }
    const heardAt = async () => { const { trackId } = await page('({ trackId: cds.now.trackId })'); return { trackId, ...await discNow(asked) } }
    await page('cds.player.seek(1)')
    await until(async () => { const { at } = await heardAt(); return at > 1 && at < 6 }, 'the start of the song')
    await finger('DOWN', round[0])
    const grabbed = await until(async () => { const d = await heardAt(); return d.scratching && d.rate === 0 && Number.isFinite(d.tapeAt) && d }, 'the disc under the finger, as Android says')
    await wait(1500)
    const resting = await heardAt()
    assert.ok(Math.abs(resting.at - grabbed.at) < 0.02, `it goes on under a still finger: from ${JSON.stringify(grabbed)} to ${JSON.stringify(resting)}`)
    // Each place is given the time to be seen: of several in one picture the page only hears of the last.
    const goes = async (/** @type {{ x: number, y: number }[]} */ points) => {
      for (const point of points) {
        await finger('MOVE', point)
        await page('new Promise((seen) => requestAnimationFrame(() => requestAnimationFrame(() => seen(1))))')
      }
    }
    await goes(round.slice(1, 5))
    const on = await until(async () => { const d = await heardAt(); return Math.abs(d.at - grabbed.at - 0.9) < 0.05 && d }, 'half a turn on')
    await goes(round.slice(0, 4).toReversed())
    for (let left = grabbed.at + 0.5; left > 0; left -= 1.8) await goes(round.slice(0, 8).toReversed())
    const back = await until(async () => { const d = await heardAt(); return d.trackId !== on.trackId && d }, 'the song before, back over the start')
    await until(async () => /Note 1/.test((await session()).about), 'and Android says so')
    await shot('07b-scratch')
    await finger('UP', round[0])
    await until(async () => { const d = await heardAt(); return !d.scratching && d.rate === 1 && d }, 'the music as before', 60000)
    await goesOn('the music, once the finger is lifted')
    assert.equal((await heardAt()).yaw, grabbed.yaw, 'the finger on the disc turned the case')
    const [one, other] = [onScreenAt(beside, from), onScreenAt({ x: beside.x + 60, y: beside.y }, from)]
    await shell(`input swipe ${one.x} ${one.y} ${other.x} ${other.y} 400`)
    await wait(1000)
    assert.equal((await heardAt()).yaw, grabbed.yaw, 'the finger beside the disc turned the open case')
    ok(`a finger turns the disc that plays: half a turn is ${(on.at - grabbed.at).toFixed(2)} s, and back over the start it is at ${back.at.toFixed(1)} s of the song before, as Android says too; beside it nothing moves`)
    await until(async () => { await shell('cmd media_session dispatch previous'); await wait(1500); return /Note 1/.test((await session()).about) }, 'the first song again')

    // --- What a telephone has and a PC has not -----------------------------------------------------------------
    // What is on the screen cannot be asked for while something moves in it, and the notification has a wave.
    await until(async () => /android\.title=String \(Note 1\)/.test(await shell('dumpsys notification --noredact')), 'the song in the notification')
    await until(async () => { await shell('cmd statusbar expand-notifications'); await wait(1500); return (await inFront()).includes('NotificationShade') }, 'the notifications in front')
    await wait(3000)
    await shot('08-notification')
    await shell('cmd statusbar collapse')
    ok('the notification has the song')
    const dark = await session()
    await shell('input keyevent 223')
    await wait(8000)
    assert.match(await shell('dumpsys power | grep mWakefulness='), /Asleep|Dozing/)
    await goesOn('the music with the screen off')
    await shell('cmd media_session dispatch next')
    await until(async () => /Note 2/.test((await session()).about), 'the next song, from a headset')
    await shell('cmd media_session dispatch pause')
    await plays(false, 'a pause from a headset')
    await shell('cmd media_session dispatch play')
    await plays(true, 'going on from a headset')
    // The song ends by itself, forty seconds long, and nobody is looking.
    await until(async () => /Note 3/.test((await session()).about), 'the song after, by itself', 60000)
    await until(async () => /android\.largeIcon=Icon/.test((await shell('dumpsys notification --noredact')).split('NotificationRecord(').find((one) => /android\.title=String \(Note 3\)/.test(one)) ?? ''), 'its cover in the notification')
    await shot('09-dark').catch(() => {})
    await shell('input keyevent 224')
    await until(async () => (await inFront()).includes('NotificationShade'), 'the lock screen in front')
    await wait(3000)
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
    const [down, up] = [onScreenAt({ x: still.x, y: still.y + still.tall * 0.3 }, from), onScreenAt({ x: still.x, y: still.y - still.tall * 0.4 }, from)]
    await shell(`input swipe ${down.x} ${down.y} ${up.x} ${up.y} 500`)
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
    // If the first-run tutorial pill is still waiting on step 4 (open menu), Back dismisses it before leaving.
    if (await page(() => Boolean(/** @type {any} */ (window).cds?.tutorial?.active()))) {
      await shell(BACK)
      await until(async () => !(await page(() => Boolean(/** @type {any} */ (window).cds?.tutorial?.active()))), 'Back skips the tutorial')
      await wait(400)
    }
    const top = () => shell('dumpsys activity activities | grep -m1 -E "topResumedActivity|mResumedActivity"')
    await shell(BACK)
    await until(async () => !(await top()).includes(APP), 'Back leaves')
    await wait(1500)
    await goesOn('the music, once the app is left')
    ok('Back shuts the lid, puts the disc back, and leaves with the music on')

    // And back in it.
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
  }
  }
  // --- Another day -----------------------------------------------------------------------------------------
  if (SHELF) {
    await shell(`am force-stop ${APP}`)
    await until(async () => !(await shell(`pidof ${APP}`).catch(() => '')).trim(), 'it closes')
    const opened = performance.now()
    await start()
    await connect()
    await until(async () => (await state()).shown, 'the shelf, another day', 60000)
    assert.equal(await page('cds.albums.length'), all)
    ok(`opened again it remembers the folder: the shelf is there in ${((performance.now() - opened) / 1000).toFixed(1)} s, signature and all`)
  }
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
  close()
}
process.exit()
