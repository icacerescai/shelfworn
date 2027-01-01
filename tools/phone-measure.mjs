// What the app costs on a real telephone, in a few minutes: how long from opening it, and from changing view, until it
// stands and is sharp; how many pictures a second while the shelf moves and while a disc turns; and how warm the phone
// gets with one turning. It asks from outside, through adb, so it measures whatever is installed, also the one people
// have, whose page nobody can look into. It installs nothing and changes no setting. It closes the app and opens it
// again, moves its shelf and plays a disc, aloud. Ask the owner of the phone first.
//
//   node tools/phone-measure.mjs [--serial <phone>] [--app <package>] [--minutes 3] [--playing]
//   node tools/phone-measure.mjs --read <recording.mp4>      only what a recording says
//
// `--playing`: a disc is open and playing already, and only its part is done. Only numbers are kept, in
// shots/phone-measure.json: a recording shows somebody's collection, and it is erased as soon as it is read.
import './own-folder.mjs'
import { execFile, execFileSync, spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { parseArgs, promisify } from 'node:util'

const { values } = parseArgs({ options: { serial: { type: 'string' }, app: { type: 'string', default: 'dev.shelfworn.app' }, minutes: { type: 'string', default: '3' }, playing: { type: 'boolean' }, read: { type: 'string' } } })
const wait = (/** @type {number} */ ms) => new Promise((resolve) => setTimeout(resolve, ms))

const RATE = 20 // pictures a second that a recording is looked at with
const WIDE = 360 // and their width
const MOVES = 0.5 // grey levels of 255, on average: more than this from one picture to the next is movement

/**
 * What a recording says of what came after the first thing that moved: when the picture last changed, and when it got as
 * sharp as it ends.
 * Seconds from that first movement. @param {string} file
 */
async function readRecording(file) {
  const probe = execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', file], { encoding: 'utf8' })
  const [width, height] = probe.trim().split(',').map(Number)
  const high = Math.round((height * WIDE) / width / 2) * 2
  // A phone records a picture only when one changes: the last is held, to have something to compare the sharpness with.
  const { stdout } = await promisify(execFile)('ffmpeg', ['-v', 'error', '-i', file, '-vf', `fps=${RATE},scale=${WIDE}:${high},format=gray,tpad=stop_mode=clone:stop_duration=1`, '-f', 'rawvideo', '-'], { encoding: 'buffer', maxBuffer: 2 ** 30 })
  const size = WIDE * high
  const count = Math.floor(stdout.length / size)
  let first = 0, last = 0
  /** @type {number[]} */
  const edges = []
  for (let n = 0; n < count; n++) {
    const at = n * size
    let moved = 0, sharp = 0
    for (let i = 0; i < size; i++) {
      if (n) moved += Math.abs(stdout[at + i] - stdout[at + i - size])
      if (i % WIDE && i >= WIDE) sharp += Math.abs(2 * stdout[at + i] - stdout[at + i - 1] - stdout[at + i - WIDE])
    }
    edges.push(sharp / size)
    if (moved / size > MOVES) {
      first ||= n
      last = n
    }
  }
  const end = edges.at(-1) ?? 0
  let sharpAt = count - 1
  while (sharpAt > first && Math.abs(edges[sharpAt - 1] - end) < end * 0.02) sharpAt--
  const seconds = (/** @type {number} */ n) => +((n - first) / RATE).toFixed(2)
  return { lastChange: seconds(last), sharp: seconds(sharpAt) }
}

if (values.read) {
  console.log(await readRecording(values.read))
  process.exit()
}

const sdk = [process.env.ANDROID_HOME, join(process.env.LOCALAPPDATA ?? '', 'Android', 'Sdk')].find((at) => at && existsSync(join(at, 'platform-tools')))
const ADB = sdk ? join(sdk, 'platform-tools', 'adb') : 'adb'
const of = values.serial ? ['-s', values.serial] : []
const adb = (/** @type {string[]} */ ...how) => execFileSync(ADB, [...of, ...how], { encoding: 'utf8', maxBuffer: 2 ** 26 })
const shell = (/** @type {string} */ command) => adb('shell', command)
const app = values.app

const work = await mkdtemp(join(tmpdir(), 'shelfworn-measure-'))
const ON_PHONE = '/sdcard/shelfworn-measure'

/** Records the screen while something is done, reads it, and erases it from both. @param {number} seconds @param {() => unknown} what */
async function filmed(seconds, what) {
  const recording = spawn(ADB, [...of, 'shell', `screenrecord --time-limit ${seconds} --bit-rate 8000000 ${ON_PHONE}.mp4`])
  const ended = new Promise((resolve) => recording.on('close', resolve))
  await wait(1200)
  await what()
  await ended
  const local = join(work, 'screen.mp4')
  try {
    adb('pull', `${ON_PHONE}.mp4`, local)
    return await readRecording(local)
  } finally {
    shell(`rm -f ${ON_PHONE}.mp4`)
    await rm(local, { force: true })
  }
}

/** Where what says one of these is, in the middle of it, or null. @param {RegExp} says */
function find(says) {
  shell(`uiautomator dump ${ON_PHONE}.xml >/dev/null 2>&1 || true`)
  const page = shell(`cat ${ON_PHONE}.xml 2>/dev/null; rm -f ${ON_PHONE}.xml`)
  for (const [node] of page.matchAll(/<node [^>]*>/g)) {
    const named = [...node.matchAll(/(?:text|content-desc)="([^"]*)"/g)].some(([, text]) => says.test(text))
    const box = /bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/.exec(node)
    if (named && box) return [(Number(box[1]) + Number(box[3])) / 2, (Number(box[2]) + Number(box[4])) / 2]
  }
  return null
}
const tap = (/** @type {number[]} */ [x, y]) => shell(`input tap ${Math.round(x)} ${Math.round(y)}`)

/** Pictures the app put on the screen while something is done, as Android counts them. @param {number} seconds @param {() => unknown} [what] */
async function pictures(seconds, what) {
  shell(`dumpsys gfxinfo ${app} reset`)
  const began = Date.now()
  while (Date.now() - began < seconds * 1000) await (what ? what() : wait(500))
  const took = (Date.now() - began) / 1000
  const said = shell(`dumpsys gfxinfo ${app}`)
  const number = (/** @type {RegExp} */ which) => Number(which.exec(said)?.[1] ?? NaN)
  return {
    aSecond: +(number(/Total frames rendered: (\d+)/) / took).toFixed(1),
    late: number(/Janky frames: \d+ \(([\d.]+)%\)/),
    half: number(/50th percentile: (\d+)ms/),
    nineInTen: number(/90th percentile: (\d+)ms/)
  }
}

/** Degrees of the battery, and of the skin of the phone where it says. */
function warmth() {
  const battery = Number(/temperature: (\d+)/.exec(shell('dumpsys battery'))?.[1] ?? NaN) / 10
  const thermal = shell('dumpsys thermalservice')
  const skin = /mValue=([\d.]+), mType=3,/.exec(thermal)?.[1]
  return { battery, skin: skin ? Number(skin) : null, status: Number(/Thermal Status: (\d+)/.exec(thermal)?.[1] ?? NaN) }
}

const playing = () => /state=PlaybackState \{state=(3|PLAYING)/.test(shell('dumpsys media_session'))

/** @type {Record<string, unknown>} */
const found = {}
const say = (/** @type {string} */ name, /** @type {unknown} */ what) => {
  found[name] = what
  console.log(`${name}: ${JSON.stringify(what)}`)
}
try {
  const version = /versionName=(\S+)/.exec(shell(`dumpsys package ${app}`))?.[1]
  if (!version) throw new Error(`${app} is not installed on the phone`)
  say('phone', { model: shell('getprop ro.product.model').trim(), android: shell('getprop ro.build.version.release').trim(), memoryMB: Math.round(Number(/MemTotal:\s+(\d+)/.exec(shell('cat /proc/meminfo'))?.[1]) / 1024), app: version })
  shell('input keyevent KEYCODE_WAKEUP; wm dismiss-keyguard')
  await wait(1000)
  const [width, height] = /(\d+)x(\d+)\s*$/.exec(shell('wm size').trim())?.slice(1).map(Number) ?? [1080, 2400]
  const middle = [width / 2, height / 2]
  const swipe = async (/** @type {number} */ way) => void shell(`input swipe ${Math.round(width * (0.5 + 0.3 * way))} ${Math.round(height * 0.5)} ${Math.round(width * (0.5 - 0.3 * way))} ${Math.round(height * 0.5)} 250`)

  if (!values.playing) {
    shell(`am force-stop ${app}`)
    await wait(1500)
    const start = shell(`cmd package resolve-activity --brief ${app}`).trim().split('\n').at(-1)?.trim()
    say('opening, seconds', await filmed(25, () => shell(`am start -n ${start}`)))
    await wait(2000)

    const other = find(/^(Wave|Ola)$/)
    const back = find(/^(Cascade|Cascada)$/)
    if (other && back) {
      say('to Wave, seconds', await filmed(8, () => tap(other)))
      say('to Cascade, seconds', await filmed(8, () => tap(back)))
    } else console.log('no names of views on the screen: changing view is not measured')

    let way = 1
    say('pictures, shelf moving', await pictures(15, async () => { await swipe(way); way = -way; await wait(150) }))
    await wait(3000)
    // The one in the middle is taken out, then opened, and its disc is played.
    tap(middle)
    await wait(3000)
    tap(middle)
    await wait(3000)
    const play = find(/^(Play|Reproducir)\b/i)
    if (play) tap(play)
    await wait(4000)
  }

  if (!playing()) console.log('no disc is playing: open one on the phone, play it, and run again with --playing')
  else {
    say('pictures, disc turning', await pictures(15))
    const before = warmth()
    say('warmth before', before)
    const turning = await pictures(Number(values.minutes) * 60)
    say(`pictures over ${values.minutes} minutes`, turning)
    say('warmth after', warmth())
    console.log('a phone on its cable warms from charging too: compare two builds in the same state')
    shell('input keyevent KEYCODE_MEDIA_PAUSE')
  }
} finally {
  await rm(work, { recursive: true, force: true })
  await mkdir('shots', { recursive: true })
  await writeFile('shots/phone-measure.json', `${JSON.stringify(found, null, 2)}\n`)
}
