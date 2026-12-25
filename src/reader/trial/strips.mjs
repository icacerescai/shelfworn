// node src/reader/trial/strips.mjs [phone|desk|video] [manga|comic]: frame strips of each gesture, as a phone of 1080x2400 and a PC show it,
// in dist/reader-strips. Time is held: each frame is what the page draws a set time after the one before.
import { Buffer } from 'node:buffer'
import { spawn } from 'node:child_process'
import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'
import { DESK, openTrial, PHONE, wait } from './browser.mjs'

const FOLDER = fileURLToPath(new URL('../../../dist/reader', import.meta.url))
const TO = fileURLToPath(new URL('../../../dist/reader-strips', import.meta.url))
await mkdir(TO, { recursive: true })

/** @param {Awaited<ReturnType<typeof openTrial>>} t @param {number} tall */
function camera(t, tall) {
  /** @type {Buffer[]} */
  let frames = []
  return {
    /** With a finger down, each screenshot makes Chrome send a touch at another place: the page is not told of it. */
    async snap() {
      await t.page.evaluate(() => { /** @type {any} */ (window).deaf = true })
      const shot = await t.page.screenshot({ optimizeForSpeed: true })
      await t.page.evaluate(() => new Promise((heard) => setTimeout(() => {
        /** @type {any} */ (window).deaf = false
        heard(null)
      }, 40)))
      frames.push(await sharp(shot).resize({ height: tall }).png().toBuffer())
    },
    async save(/** @type {string} */ name) {
      const sizes = await Promise.all(frames.map((f) => sharp(f).metadata()))
      const wide = Number(sizes[0].width) + 10
      const across = Math.min(frames.length, Math.max(1, Math.floor(3000 / wide)))
      const down = Math.ceil(frames.length / across)
      await sharp({ create: { width: across * wide - 10, height: down * (tall + 10) - 10, channels: 3, background: '#666' } })
        .composite(frames.map((input, i) => ({ input, left: (i % across) * wide, top: Math.floor(i / across) * (tall + 10) }))).jpeg({ quality: 86 }).toFile(join(TO, `${name}.jpg`))
      console.log(`${name}: ${frames.length} frames`)
      frames = []
    }
  }
}
/** The page's own clock, which goes on only when it is told. */
function heldClock() {
  addEventListener('pointermove', (e) => /** @type {any} */ (window).deaf && e.stopImmediatePropagation(), true)
  let now = performance.now()
  /** @type {Map<number, FrameRequestCallback>} */
  let waiting = new Map()
  let last = 0
  window.requestAnimationFrame = (act) => (waiting.set(++last, act), last)
  window.cancelAnimationFrame = (id) => void waiting.delete(id)
  Object.assign(window, { pass(/** @type {number} */ ms) {
    for (const end = now + ms; now < end;) {
      now = Math.min(end, now + 1000 / 60)
      const all = [...waiting.values()]
      waiting = new Map()
      all.forEach((act) => act(now))
    }
  } })
}

/** @param {string} id @param {boolean} phone */
async function film(id, phone) {
  const screen = phone ? { ...PHONE, deviceScaleFactor: 2.75 } : DESK
  const t = await openTrial(FOLDER, { screen })
  const { snap, save } = camera(t, phone ? 560 : 420)
  const rtl = id === 'manga'
  const name = (/** @type {string} */ what) => `${phone ? 'phone' : 'pc'}-${id}-${what}`
  try {
    await t.open(id)
    await t.page.evaluate((n) => /** @type {any} */ (window).trial.reader().goTo(n), rtl ? 40 : 6)
    await wait(100)
    await t.rest()
    await wait(rtl ? 3500 : 900) // its small pages
    await t.page.evaluate(heldClock)
    const pass = (/** @type {number} */ ms) => t.page.evaluate((ms) => /** @type {any} */ (window).pass(ms), ms)
    const { bounds } = await t.state()
    const [left, right] = [bounds.left, bounds.right].map((v) => v / (phone ? 2.75 : 1))
    /** `part`: from 0, the edge of the page still to be read, to 1, the other end. */
    const at = (/** @type {number} */ part, /** @type {number} */ y) => /** @type {[number, number]} */ ([rtl ? left + 4 + part * (right - left - 8) : right - 4 - part * (right - left - 8), y * screen.height])
    const move = async (/** @type {[number, number]} */ p, ms = 16) => {
      await t.touch.move(p)
      await pass(ms)
    }

    await t.touch.down(at(0, 0.62))
    for (let i = 1; i <= 7; i++) {
      for (let k = 1; k <= 4; k++) await move(at(((i - 1 + k / 4) / 7) * 0.72, 0.62 - ((i - 1 + k / 4) / 7) * 0.09))
      await snap()
    }
    await t.touch.up()
    for (let i = 0; i < 3; i++) {
      await pass(50)
      await snap()
    }
    await save(name('turn'))
    await pass(600)

    await t.touch.down(at(0, 0.4))
    for (let k = 1; k <= 12; k++) await move(at((k / 12) * 0.32, 0.4 + k * 0.004))
    await pass(150)
    await snap()
    await wait(120)
    await t.touch.up()
    for (let i = 0; i < 4; i++) {
      await pass(45)
      await snap()
    }
    await save(name('fall-back'))
    await pass(600)

    await t.touch.tap(...at(0.03, 0.5))
    for (let i = 0; i < 5; i++) {
      await pass(34)
      await snap()
    }
    await save(name('tap'))
    await pass(600)

    const from = 0.25
    await t.touch.down(at(0.01, from))
    for (let i = 0; i < 10; i++) {
      for (let k = 1; k <= 3; k++) {
        // It starts slowly, goes fast, and slows down to a stop.
        const u = (i * 3 + k) / 30
        await wait(12)
        await move(at(0.01, from + 0.5 * u * u * (3 - 2 * u)))
      }
      await snap()
    }
    await pass(500)
    await snap()
    await t.touch.up()
    await save(name('fan'))
    await pass(600)
    if (phone) {
      await snap()
      for (let i = 1; i <= 4; i++) {
        await t.touch.down([170, 380], [230, 380])
        await t.touch.move([170 - i * 9, 380], [230 + i * 9, 380])
        await pass(16)
        await t.touch.up()
        await pass(300)
        await snap()
      }
      await t.touch.slide([300, 500], [120, 300], 120, { lift: false })
      await pass(50)
      await snap()
      await t.touch.up()
      await save(name('closer'))
    }
    if (t.wrong.length) throw new Error(t.wrong.join('; '))
  } finally {
    await t.close()
  }
}
/** A film in real time, sixty pictures a second, of a page turned slowly, one that falls back, taps, and the fan both ways. @param {string} id */
async function video(id) {
  const t = await openTrial(FOLDER, { screen: { ...PHONE, deviceScaleFactor: 1.5 } })
  const rtl = id === 'manga'
  const X = (/** @type {number} */ x) => (rtl ? 393 - x : x)
  const { stdin, done } = encoder(join(TO, `phone-${id}.mp4`))
  try {
    await t.open(id)
    await t.page.evaluate((n) => /** @type {any} */ (window).trial.reader().goTo(n), rtl ? 60 : 5)
    await wait(100)
    await t.rest()
    await wait(rtl ? 3500 : 900)
    await t.page.evaluate(heldClock)
    const frame = async () => {
      const url = await t.page.evaluate(() => {
        const w = /** @type {any} */ (window)
        w.trial.reader().wake()
        w.pass(1000 / 60)
        return document.querySelector('canvas')?.toDataURL('image/jpeg', 0.85)
      })
      stdin.write(Buffer.from(String(url).split(',')[1], 'base64'))
    }
    const frames = async (/** @type {number} */ n) => { for (let i = 0; i < n; i++) await frame() }
    /** @param {[number, number][]} way through these places @param {number} n in so many pictures @param {number} [rests] and then still for so many */
    const drag = async (way, n, rests = 0) => {
      await t.touch.down([X(way[0][0]), way[0][1]])
      for (let i = 1; i <= n; i++) {
        const u = (i / n) * (way.length - 1)
        const k = Math.min(way.length - 2, Math.floor(u))
        const f = (u - k) ** 2 * (3 - 2 * (u - k))
        await t.touch.move([X(way[k][0] + (way[k + 1][0] - way[k][0]) * f), way[k][1] + (way[k + 1][1] - way[k][1]) * f])
        await frame()
      }
      await frames(rests)
      if (rests) await wait(100)
      await t.touch.up()
    }
    await frames(12)
    await drag([[384, 620], [70, 540]], 55)
    await frames(24)
    await drag([[384, 330], [250, 380], [300, 370]], 40, 8)
    await frames(24)
    for (let i = 0; i < 3; i++) {
      await t.touch.tap(X(370), 430)
      await frames(16)
    }
    await drag([[386, 260], [386, 330], [386, 760], [386, 430]], 150, 26)
    await frames(14)
  } finally {
    stdin.end()
    await done
    await t.close()
  }
  console.log(`phone-${id}.mp4`)
}
/** @param {string} file */
function encoder(file) {
  const made = spawn('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'image2pipe', '-framerate', '60', '-c:v', 'mjpeg', '-i', '-', '-vf', 'pad=ceil(iw/2)*2:ceil(ih/2)*2', '-c:v', 'libx264', '-crf', '20', '-pix_fmt', 'yuv420p', '-threads', '4', file], { stdio: ['pipe', 'inherit', 'inherit'] })
  return { stdin: made.stdin, done: new Promise((resolve) => made.on('close', resolve)) }
}
const [which, id] = process.argv.slice(2)
if (which === 'video') {
  await video(id ?? 'manga')
  process.exit()
}
for (const phone of [true, false]) for (const book of ['manga', 'comic']) if ((!which || which === (phone ? 'phone' : 'desk')) && (!id || id === book)) await film(book, phone)
process.exit()
