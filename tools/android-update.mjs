// Updating from inside the app on Android, on an emulator or a telephone with nothing of value on it. The older one is given
// a folder, looks for a newer one on this PC, and is updated with Android's own screens, as a person would.
//
//   node tools/android-update.mjs --prepare <folder>     a key of this run only, and what Gradle is to be told
//   node tools/android-update.mjs <folder>               with older.apk, newer.apk and other.apk in it, this one of another certificate
//
// The two are debug builds, which only look where this says. .github/workflows/android.yml says how they are made.
import './own-folder.mjs'
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { createPrivateKey, generateKeyPairSync } from 'node:crypto'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { parseArgs, promisify } from 'node:util'
import { NAMES } from '../desktop/update-list.mjs'
import { canSee, pageAt } from './android-press.mjs'
import { flacFile, JPEG, wavFile } from './made.mjs'
import { listOf, publicOf, sealed } from './sign-update.mjs'
import { isRead, openReading, places, shutReading, writeReading } from './update-reading.mjs'

const { values, positionals: [folder] } = parseArgs({ allowPositionals: true, options: { prepare: { type: 'string' } } })
const [PORT, DOOR] = [47891, 9334]
const [CODE, NEW] = [9999, '9.9.9']
const pair = () => generateKeyPairSync('ec', { namedCurve: 'P-256' }).privateKey
if (values.prepare) {
  const key = pair()
  await mkdir(values.prepare, { recursive: true })
  await writeFile(join(values.prepare, 'key.pem'), key.export({ format: 'pem', type: 'pkcs8' }))
  const at = `http://127.0.0.1:${PORT}`
  const says = [`-PupdatesLIST=${at}/latest`, `-PupdatesFILES=${at}/v{version}/{name}`, `-PupdatesKEYS=${publicOf(key)}`]
  await writeFile(join(values.prepare, 'older.txt'), says.join('\n'))
  await writeFile(join(values.prepare, 'newer.txt'), [...says, `-PtrialCode=${CODE}`, `-PtrialName=${NEW}`].join('\n'))
  process.exit(0)
}
if (!folder) throw new Error('which folder?')

const APP = 'dev.shelfworn.app.debug'
const SHOTS = 'shots/update'
const ADB = process.env.ANDROID_HOME ? join(process.env.ANDROID_HOME, 'platform-tools', 'adb') : 'adb'
const run = promisify(execFile)
const wait = (/** @type {number} */ ms) => new Promise((resolve) => setTimeout(resolve, ms))
const began = performance.now()
const ok = (/** @type {string} */ text) => console.log(`ok  ${((performance.now() - began) / 1000).toFixed(0)} s  ${text}`)
const adb = async (/** @type {string[]} */ ...how) => (await run(ADB, how, { timeout: 120000, maxBuffer: 1 << 26, encoding: 'buffer' })).stdout
const shell = async (/** @type {string} */ what) => String(await adb('shell', what))
const shot = async (/** @type {string} */ name) => writeFile(join(SHOTS, `${name}.png`), await adb('exec-out', 'screencap', '-p'))
/** @template T @param {() => Promise<T | false | null | undefined>} what @param {string} name @returns {Promise<T>} */
async function until(what, name, ms = 30000) {
  let last
  for (const end = performance.now() + ms; performance.now() < end; await wait(250)) {
    const is = await what().catch((error) => void (last = error))
    if (is) return is
  }
  throw new Error(`Waited ${ms / 1000} s for ${name}${last ? `: ${last}` : ''}`)
}

// --- The page, through the WebView's own door for developers ----------------------------------------------------------------
let line = /** @type {WebSocket | null} */ (null)
let last = 0
/** @type {Map<number, (said: any) => void>} */
const waiting = new Map()
async function connect() {
  line?.close()
  const pid = await until(async () => (await shell(`pidof ${APP}`)).trim(), 'the app')
  await adb('forward', `tcp:${DOOR}`, `localabstract:webview_devtools_remote_${pid}`)
  const target = await until(async () => /** @type {any[]} */ (await (await fetch(`http://127.0.0.1:${DOOR}/json`)).json()).find((t) => t.type === 'page'), 'its page')
  const socket = new WebSocket(target.webSocketDebuggerUrl)
  await new Promise((resolve, reject) => Object.assign(socket, { onopen: resolve, onerror: reject }))
  socket.onmessage = ({ data }) => {
    const { id, result, error } = JSON.parse(data)
    waiting.get(id)?.(error ? { exceptionDetails: error } : result)
    waiting.delete(id)
  }
  line = socket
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
/**
 * A finger on something of the page, and again if it was not a click. Android lifts it once the page took that it is down, and
 * here a picture can take over half a second: then it is a long press, and only marks the word.
 * @param {string} selector
 */
async function touch(selector) {
  for (let taps = 1; ; taps++) {
    const { x, y } = await until(() => page((/** @type {string} */ s) => {
      const w = /** @type {any} */ (window)
      const e = document.querySelector(s)
      const r = e?.getBoundingClientRect()
      if (!e || !r?.width) return null
      w.clicked = false
      e.addEventListener('click', () => { w.clicked = true }, { once: true, capture: true })
      getSelection()?.removeAllRanges()
      return { x: (r.x + r.width / 2) * devicePixelRatio, y: (r.y + r.height / 2) * devicePixelRatio }
    }, selector), selector)
    const from = await pageAt(shell)
    await shell(`input tap ${Math.round(from.x + x)} ${Math.round(from.y + y)}`)
    if (await until(() => page('window.clicked'), 'the click', 5000).catch(() => false)) return
    console.log(`tap ${taps} on ${selector} was no click`)
    assert.ok(taps < 3, `${selector} takes no tap`)
  }
}
const press = (/** @type {string} */ selector) => page((/** @type {string} */ s) => /** @type {HTMLElement} */ (document.querySelector(s)).click(), selector)
/** All that is on the screen, as Android tells it. */
const nodes = async () => {
  await shell('rm -f /sdcard/ui.xml; uiautomator dump /sdcard/ui.xml') // or, where it cannot, the last one would be read again
  return [...(await shell('cat /sdcard/ui.xml')).matchAll(/<node [^>]*>/g)].map(([node]) => node)
}
/** Something of Android's own screens, by what it says. @param {RegExp} text */
const onScreen = async (text) => {
  for (const node of await nodes()) {
    const [, name, about] = /\btext="([^"]*)".*?content-desc="([^"]*)"/.exec(node) ?? []
    if (!text.test(name) && !text.test(about)) continue
    const [a, b, c, d] = (/bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/.exec(node) ?? []).slice(1).map(Number)
    return { x: (a + c) / 2, y: (b + d) / 2 }
  }
  return null
}
/**
 * A tap on something of Android's, and again if it was lost, as happens now and then to one on a window that has just come.
 * @param {RegExp} text @param {number} [ms] to wait for it @param {() => Promise<boolean>} [taken] what shows that it was: it is gone, unless said
 */
async function tapOn(text, ms = 30000, taken = async () => !(await onScreen(text))) {
  for (let taps = 1; ; taps++) {
    const { x, y } = await until(() => onScreen(text), `${text} on the screen`, ms)
    await shell(`input tap ${x} ${y}`)
    await wait(900)
    if (await until(taken, 'the tap', 5000).catch(() => false)) return
    console.log(`tap ${taps} on ${text} was lost`)
    assert.ok(taps < 3, `${text} takes no tap`)
  }
}

// --- What this PC has for whoever asks ------------------------------------------------------------------------------------
const ours = createPrivateKey(await readFile(join(folder, 'key.pem')))
const [older, newer, other] = ['older.apk', 'newer.apk', 'other.apk'].map((name) => join(folder, name))
const root = await mkdtemp(join(tmpdir(), 'shelfworn-android-update-'))
/** The list of one APK. @param {string} apk */
const listFor = async (apk) => {
  await writeFile(join(root, NAMES.android), await readFile(apk))
  return listOf(root, NEW, CODE)
}
const [list, stranger] = [await listFor(newer), await listFor(other)]
const feed = { list: '', file: await readFile(newer), /** Half of the file waits for it. @type {Promise<unknown>} */ rest: Promise.resolve() }
/** @type {string[]} */
const asked = []
const server = createServer(({ url = '', headers }, answer) => {
  asked.push(`${url} ${headers['user-agent']} ${headers.cookie ?? ''}`.trim())
  if (url === '/latest') return void answer.end(feed.list)
  const { file, rest } = feed
  answer.write(file.subarray(0, file.length >> 1))
  void rest.then(() => answer.end(file.subarray(file.length >> 1)))
})

const [ROW, YES, NO] = ['.update-btn', '.update-card .main', '.update-card button:not(.main)']
const card = () => page(() => { const e = /** @type {HTMLDialogElement | null} */ (document.querySelector('.update-card')); return e?.open ? e.innerText : '' })
const row = () => page((/** @type {string} */ s) => document.querySelector(s)?.textContent, ROW)
const says = (/** @type {() => Promise<string>} */ from, /** @type {RegExp} */ text, ms = 30000) => until(async () => text.test(await from()), String(text), ms).catch(async (error) => { throw new Error(`${error.message}. It says: ${await from()}`) })
const quiet = async (/** @type {string} */ why) => {
  await wait(9000)
  assert.equal(await card(), '', why)
}
const shelf = () => until(() => page(() => { const { cds } = /** @type {any} */ (window); return cds?.shown() && cds.albums.length === 4 && !document.getElementById('signature') }), 'the shelf', 90000)
const start = async () => {
  await shell(`am start -W -n $(cmd package resolve-activity --brief ${APP} | tail -n 1)`)
  await connect()
}
/** Closed and opened again, another day unless it says so. */
const again = async (sameDay = false) => {
  await shell('input keyevent 3')
  await wait(3000)
  await shell(`am force-stop ${APP}`)
  if (!sameDay) await shell(`run-as ${APP} sed -i 's/name="day">[^<]*/name="day">another/' shared_prefs/updates.xml`)
  asked.length = 0
  await start()
  await shelf()
}

await rm(SHOTS, { recursive: true, force: true })
await mkdir(SHOTS, { recursive: true })
try {
  const music = join(root, 'Shelfworn')
  for (let i = 1; i <= 3; i++) {
    await mkdir(join(music, `Disc ${i}`), { recursive: true })
    await writeFile(join(music, `Disc ${i}`, '1.flac'), flacFile({ artist: 'Nobody', album: `Disc ${i}`, title: 'Song', number: 1, year: 1980 + i, picture: JPEG }))
  }
  await mkdir(join(music, 'Heard'))
  await writeFile(join(music, 'Heard', '01 Long.wav'), wavFile(600, 220)) // it goes on for all that is looked at meanwhile
  await writeReading(join(music, 'To read'))
  await shell('rm -rf /sdcard/Music/Shelfworn; mkdir -p /sdcard/Music')
  await adb('push', '-q', music, '/sdcard/Music/')
  await shell(`pm uninstall ${APP}`).catch(() => {})
  await adb('install', '-r', older)
  await adb('reverse', `tcp:${PORT}`, `tcp:${PORT}`)
  await shell('locksettings set-disabled false; settings put system accelerometer_rotation 0; settings put system user_rotation 0; svc power stayon true; input keyevent 224; wm dismiss-keyguard; cmd media_session volume --stream 3 --set 3; logcat -c')

  await start()
  await until(() => page("document.getElementById('music')?.open"), 'the panel of the folders', 60000)
  await page(() => { localStorage.setItem('language', 'en'); localStorage.setItem('tutorial', 'skipped'); sessionStorage.setItem('signed', '1') })
  await wait(700)
  await touch('#choose')
  await wait(1500)
  // The name of a folder can stay over what is in it: whether the tap was taken is not seen there.
  const inside = async () => true
  if (!(await onScreen(/^Shelfworn$/))) await tapOn(/^Music$/, 30000, inside)
  await tapOn(/^Shelfworn$/, 30000, inside)
  await tapOn(/^use this folder$/i)
  await tapOn(/^allow$/i)
  await until(() => page(() => document.querySelectorAll('#folders input').length === 1), 'the folder in the list')
  await until(() => page(canSee), 'what the folder has', 120000)
  await press('#done')
  await wait(2500)
  await connect()
  await shelf()
  // What a page keeps: a choice, how worn things are, and where a book was left.
  await page(() => new Promise((done, failed) => {
    localStorage.setItem('touch-volume', '0.21')
    localStorage.setItem('worn', '{"on":true,"level":1}')
    const asked = indexedDB.open('shelfworn-reader', 1)
    asked.onupgradeneeded = () => ['kept', 'smalls'].map((n) => asked.result.createObjectStore(n))
    asked.onsuccess = () => {
      const change = asked.result.transaction('kept', 'readwrite')
      change.objectStore('kept').put({ page: 77 }, 'place:made-up')
      change.oncomplete = () => done(null)
      change.onerror = failed
    }
  }))
  const knows = () => page(async () => {
    const place = await new Promise((done, failed) => {
      const asked = indexedDB.open('shelfworn-reader', 1)
      asked.onerror = failed
      asked.onsuccess = () => { const read = asked.result.transaction('kept').objectStore('kept').get('place:made-up'); read.onsuccess = () => done(read.result?.page) }
    })
    const read = await fetch(`/native/list?path=${encodeURIComponent('/Internal storage/Music/Shelfworn')}`)
    return { discs: /** @type {any} */ (window).cds.albums.map((/** @type {any} */ a) => [a.id, a.hasCover]).sort(), volume: localStorage.getItem('touch-volume'), worn: localStorage.getItem('worn'), place, folder: [read.status, (await read.json()).entries?.length] }
  })
  const known = await knows()
  assert.deepEqual([known.folder, known.place, known.discs.length], [[200, 5], 77, 4])
  await again(true)
  await quiet('with nobody to answer it said something')
  ok('without an answer it opens as always and says nothing')

  await new Promise((resolve) => server.listen(PORT, '127.0.0.1', () => resolve(undefined)))
  feed.list = sealed(list, ours)
  await again(true)
  await quiet('it asked twice the same day')
  assert.deepEqual(asked, [])
  ok('opened again the same day it does not look')

  await again()
  await says(card, /Shelfworn 9\.9\.9 is ready\.\s+Update now\?/)
  assert.deepEqual(asked, ['/latest Shelfworn'], 'who asks says only its name, and nothing is downloaded yet')
  await wait(1000)
  await shot('01-question')
  await touch(NO)
  await until(async () => (await card()) === '', 'the question gone')
  ok('another day it looks once, and asks one question')

  await again()
  await quiet('it asked again about a version that was not wanted')
  assert.equal(asked.length, 1)
  assert.match(await row(), /Update to Shelfworn 9\.9\.9/)
  await press('.update-daily')
  await until(() => page("document.querySelector('.update-daily').getAttribute('aria-checked') === 'false'"), 'the switch off')
  await again()
  await quiet('turned off, it asked')
  assert.deepEqual(asked, [], 'turned off, it looked')
  await press('.update-daily')
  ok('"Not now" is a no for that version, and turned off it asks nobody anything')

  feed.list = sealed(list, pair())
  await press(ROW)
  await says(row, /not signed by whoever makes Shelfworn/)
  const { android } = list.files
  assert.ok(android)
  feed.list = sealed({ ...list, files: { android: { ...android, code: 1 } } }, ours)
  await press(ROW)
  await says(row, /is an old one/) // the newer one was seen before
  const whole = feed.file
  const changed = Buffer.from(whole)
  changed[changed.length >> 1] ^= 1
  for (const [file, sealedList, text] of /** @type {[Buffer, string, RegExp][]} */ ([
    [changed, sealed(list, ours), /not the one that was published/],
    [whole.subarray(0, whole.length >> 1), sealed(list, ours), /not the one that was published/],
    [await readFile(other), sealed(stranger, ours), /The file is not signed by whoever makes Shelfworn/]
  ])) {
    Object.assign(feed, { file, list: sealedList })
    await press(ROW)
    await says(card, /Update now/)
    await press(YES)
    await says(card, text, 60000)
    await press(NO)
    assert.equal((await shell(`run-as ${APP} ls files/update 2>/dev/null || true`)).trim(), '', 'something of it is still there')
  }
  ok('another key, an older one, one bit changed, half a file and another certificate are not taken')

  // A slow one: meanwhile somebody puts a disc on.
  let arrive = () => {}
  Object.assign(feed, { file: whole, list: sealed(list, ours), rest: new Promise((resolve) => { arrive = () => resolve(undefined) }) })
  await openReading(page, 'comics')
  await page("void window.shelfworn.updates.ask('look')")
  await says(row, /Update to Shelfworn/)
  await quiet('it asked over an open comic')
  await shutReading(page)
  await says(card, /Update now/)
  ok('with a comic open it does not ask, and once it is shut it does')
  await press(YES)
  await says(card, /: [1-5]\d%/)
  await shot('02-downloading')
  await press(NO)
  await page(() => { const { cds } = /** @type {any} */ (window); void cds.player.play(cds.albums.find((/** @type {any} */ a) => a.title === 'Heard').id) })
  await until(() => page('cds.now.playing'), 'the music')
  arrive()
  await says(row, /is downloaded/, 60000)
  await quiet('it asked with music playing')
  assert.ok(await page('cds.now.playing'), 'the music did not go on')
  assert.match(await shell('dumpsys window | grep mCurrentFocus'), new RegExp(APP), 'it left the app')
  ok('with music playing it goes on downloading, and does not leave')

  // The music lasts until each is open: what stops the update then is only that.
  for (const shelf of /** @type {const} */ (['comics', 'books'])) {
    if (shelf === 'books') {
      await press('#menu .main-play')
      await until(() => page('cds.now.playing'), 'the music again')
      await shutReading(page)
    }
    await openReading(page, shelf)
    await press('#menu .main-play')
    await until(() => page('!cds.now.playing'), 'the music to stop')
    await quiet(`it asked with ${shelf} open`)
    assert.ok(await isRead(page), `${shelf}: it is no longer open`)
    assert.match(await row(), /is downloaded/)
  }
  const left = await places(page)
  ok('with a comic or a book open, and no music, it does not leave')
  await shutReading(page)
  await says(card, /Android has to let Shelfworn install it/)
  await wait(1000)
  await shot('03-allow')
  await touch(YES)
  // Back with the switch off is a no: then the app asks again, as it should.
  await tapOn(/allow from this source/i, 30000, async () => (await nodes()).some((node) => /checkable="true".*checked="true"/.test(node)))
  await shot('04-switch')
  await shell('input keyevent 4')
  await until(() => onScreen(/^update$/i), "Android's own question", 60000)
  await shot('05-android')
  ok('Android is asked once to let it, and the rest goes on by itself')
  await tapOn(/^cancel$/i)
  await until(async () => (await shell('dumpsys window | grep mCurrentFocus')).includes(`${APP}/`), 'the app again')
  await says(row, /Update to Shelfworn 9\.9\.9/)
  await quiet('it asked again after a no to Android')
  ok("a no to Android's question is a no")

  await press(ROW)
  await says(card, /Update now/)
  await touch(YES)
  await tapOn(/^update$/i, 90000)
  await until(() => onScreen(/^open$/i), 'that it is installed', 120000)
  await shot('06-installed')
  await tapOn(/^open$/i)
  await connect()
  await shelf()
  assert.match(await shell(`dumpsys package ${APP}`), new RegExp(`versionCode=${CODE}[^]*versionName=${NEW.replaceAll('.', '\\.')}`))
  assert.deepEqual(await knows(), known)
  assert.deepEqual(await places(page), left, 'where the comic and the book were left')
  assert.equal(await page("document.querySelector('dialog[open]')?.id ?? ''"), '', 'it asks for something again')
  assert.equal((await shell(`run-as ${APP} ls files/update 2>/dev/null || true`)).trim(), '', 'what was downloaded is still there')
  await press(ROW)
  await says(row, /latest version/)
  await wait(2000)
  await shot('07-updated')
  ok(`it is ${NEW}, with the same folder and its permission, discs, covers, wear, choices and places, and it is the latest`)
} catch (error) {
  await shot('failed').catch(() => {})
  await writeFile(join(SHOTS, 'logcat.txt'), await adb('logcat', '-d', '-t', '3000')).catch(() => {})
  throw error
} finally {
  line?.close()
  server.closeAllConnections()
  server.close()
  await rm(root, { recursive: true, force: true })
}
process.exit(0)
