// A case in the hand, as a person uses it: with more songs than its lid has room for, the list slides with a finger, the wheel, the
// keys and a controller, without turning the case nor playing a song; a tap plays; the song that sounds is in view as the lid
// opens; and the help and the menu leave while it is out, with the keys and the controller still opening them. And every letter reads,
// with the wear at its highest, and the song that plays is told from one that is paused. Made-up discs.
//
//   node tools/long-list.mjs [--only finger,small,large,side,tablet,still,reads,colours,bars,pc,guide] [--shots <folder>] [--card integrated | --gpu]
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import process from 'node:process'
import { parseArgs } from 'node:util'
import sharp from 'sharp'
import { openLibrary } from '../server/library/library.mjs'
import { openPage } from './browser.mjs'
import { flacFile } from './made.mjs'
import { openPhone } from './made-phone.mjs'
import { plugPad, pulsePad } from './pad.mjs'

const { values } = parseArgs({ options: { only: { type: 'string' }, shots: { type: 'string' }, card: { type: 'string' }, gpu: { type: 'boolean' }, theme: { type: 'string', default: 'dark' } } })
const gpu = values.card === 'integrated' ? 'integrated' : Boolean(values.gpu)
const wait = (/** @type {number} */ ms) => new Promise((resolve) => setTimeout(resolve, ms))
const shots = values.shots ? resolve(values.shots) : null
if (shots) await mkdir(shots, { recursive: true })

const SONGS = [
  'Turn On The Lights Before You Leave Tonight', 'Harbour', 'Nobody Told The Weather (Slow Version)', 'Seven Stairs', 'I Was Only Going Out For Bread', 'Paper Boats', 'What The Neighbours Heard Through The Wall',
  'Low Tide', 'Kilometre Nine', 'A Letter I Never Meant To Send You', 'Tin Roof', 'Everything Is Closed On Sundays (feat. Bea Marlow)', 'Marigold', 'The Last Bus Goes At Twenty Past Eleven', 'Slow Down', 'Orange Peel', 'Half Of The Moon Is Mine', 'Static'
]
/** By artist, which is their order on the shelf. */
const DISCS = [
  { artist: 'Ana Quill', title: 'The Long Bridge', songs: 45, colour: '#2b6a86', discs: 1 },
  { artist: 'Bea Marlow', title: 'Two Winters', songs: 24, colour: '#8a3b2a', discs: 2 },
  { artist: 'Cleo Reed', title: 'Short Story', songs: 5, colour: '#4d6b3a', discs: 1, own: '#8a2be2' },
  { artist: 'Dora Ash', title: 'Fourteen Rooms', songs: 14, colour: '#6b5a2e', discs: 1, wordy: true }
]
/** The twelfth song of the last one: longer than a line of any lettering. */
const WORDY = 'Everything Is Closed On Sundays And Nobody Remembers Who Decided That It Should Be So (feat. Bea Marlow)'
const [LONG, TWIN, SHORT, ROOMS] = [0, 1, 2, 3]
/** Records of one colour each, for its letters are of that colour too. In the order of the shelf. */
const COLOURS = { 'dark blue': '#0c184e', 'dark red': '#540a0e', yellow: '#fad61e', white: '#ffffff', black: '#000000', grey: '#808082', red: '#d62828', green: '#28783c', pink: '#fa82be', cyan: '#00e6f0' }
Object.entries(COLOURS).forEach(([title, colour], i) => DISCS.push({ artist: `Eve ${String.fromCharCode(65 + i)}`, title, songs: 5, colour, discs: 1 }))
const root = await mkdtemp(join(tmpdir(), 'shelfworn-long-'))
const music = join(root, 'Music')
for (const { artist, title, songs, colour, discs, wordy, own } of DISCS) {
  const dir = join(music, artist, title)
  await mkdir(dir, { recursive: true })
  await writeFile(join(dir, 'cover.png'), await sharp({ create: { width: 600, height: 600, channels: 3, background: colour } }).png().toBuffer())
  // One with a disc of its own, that is not of the colour of its cover: its sheet and its spine are of the cover's in both looks.
  if (own) await writeFile(join(dir, 'cdart.png'), await sharp({ create: { width: 600, height: 600, channels: 3, background: own } }).png().toBuffer())
  const each = songs / discs
  for (let n = 0; n < songs; n++) await writeFile(join(dir, `${String(n + 1).padStart(2, '0')}.flac`), flacFile({ artist, album: title, title: wordy && n === 11 ? WORDY : SONGS[n % SONGS.length], number: (n % each) + 1, year: 1990, ...(discs > 1 ? { disc: Math.floor(n / each) + 1 } : {}) }, { seconds: 180 }))
}

/** @param {{ phone?: boolean, width: number, height: number, scale?: number, mobile?: boolean, still?: boolean, guide?: boolean }} how */
async function open({ phone = false, width, height, scale = 1, mobile = false, still = false, guide = false }) {
  const app = phone
    ? await openPhone({ gpu, scale, songs: music })
    : await (async () => {
      const library = await openLibrary({ data: await mkdtemp(join(root, 'data')), before: '' })
      await library.setFolders([music])
      await library.refresh()
      return openPage({ width, height, scale, gpu, mobile, library, first: true, query: gpu ? '' : 'light' })
    })()
  const { page } = app
  // Said either way: some machines ask for less motion by themselves.
  await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: still ? 'reduce' : 'no-preference' }])
  if (phone) {
    await page.setViewport({ width, height, deviceScaleFactor: scale, isMobile: true, hasTouch: true })
    await page.goto(`http://127.0.0.1:${/** @type {any} */ (app).port}/`)
    await page.waitForFunction(() => /** @type {HTMLDialogElement} */ (document.getElementById('music')).open, { timeout: 15000 })
    await page.evaluate(async () => {
      const get = (/** @type {string} */ id) => /** @type {HTMLButtonElement} */ (document.getElementById(id))
      for (const id of ['choose', 'done']) {
        while (get(id).hidden || get(id).disabled) await new Promise((then) => setTimeout(then, 50))
        get(id).click()
      }
    })
  }
  await page.waitForFunction(() => { const { cds } = /** @type {any} */ (window); return cds?.begun && cds.shown() }, { timeout: 90000 })
  await page.evaluate((guide, theme) => {
    const { cds } = /** @type {any} */ (window)
    cds.freeze(false)
    cds.theme.set(theme)
    if (!guide) cds.tutorial.skip()
  }, guide, values.theme)
  const ev = /** @type {typeof page.evaluate} */ (page.evaluate.bind(page))
  const now = () => ev(() => {
    const { cds } = /** @type {any} */ (window)
    const c = cds.state.chosen
    const seen = (/** @type {string} */ id) => document.getElementById(id)?.checkVisibility({ opacityProperty: true, visibilityProperty: true }) ?? false
    const [p] = c ? cds.placed() : []
    const [x0, y0, x1, y1] = p ? cds.stage.extent([p]) : [0, 0, 0, 0]
    return {
      out: Boolean(c), opening: Boolean(c?.opening), yaw: c?.yaw ?? 0, pitch: c?.pitch ?? 0, at: c?.list?.slide.at ?? 0, goal: c?.list?.slide.goal ?? 0, most: c?.list?.slide.most ?? 0, over: c?.list?.over ?? -1, rows: c?.list?.layout.rows ?? [], heads: c?.list?.layout.heads.length ?? 0,
      sounds: cds.now.albumId === c?.album.id ? c?.list?.tracks.findIndex((/** @type {any} */ t) => t.id === cds.now.trackId) ?? -1 : -1, playing: cds.now.playing, volume: cds.sound.level,
      more: seen('more'), guide: seen('tutorial'), dialog: document.querySelector('dialog[open]')?.id ?? '',
      wide: ((x1 - x0) / 2) * innerWidth, high: ((y1 - y0) / 2) * innerHeight, top: ((1 - y1) / 2) * innerHeight, left: ((x0 + 1) / 2) * innerWidth
    }
  })
  /** @param {(s: Awaited<ReturnType<typeof now>>) => unknown} is @param {string} what */
  async function until(is, what, ms = 20000) {
    // As page.waitForFunction of these tools (browser.mjs): a machine that stops takes this process and the page with it,
    // and that is no time the page had. The pretend phone answers from this process.
    let [end, beat] = [performance.now() + ms, performance.now()]
    const left = () => {
      const at = performance.now()
      if (at - beat > 1000) end += at - beat
      beat = at
      return end - at
    }
    const beats = setInterval(left, 100)
    try {
      for (;;) {
        const s = await now()
        if (is(s)) return s
        // With what the telephone was last asked: it tells a press that was lost from one that was not answered.
        if (left() <= 0) assert.fail(`${what}: ${JSON.stringify({ ...s, rows: s.rows.length, asked: /** @type {any} */ (app).phone?.heard.slice(-8) })}`)
        await wait(60)
      }
    } finally { clearInterval(beats) }
  }
  /** Where a point of the lid is on the page. @param {number} x @param {number} y in centimetres of the lid */
  const onPage = (x, y) => ev((x, y) => {
    const { cds } = /** @type {any} */ (window)
    const [p] = cds.placed()
    /** @type {{ d: number, x: number, y: number }} */
    let best = { d: Infinity, x: 0, y: 0 }
    for (const step of [12, 2]) {
      const [cx, cy, reach] = step === 12 ? [innerWidth / 2, innerHeight / 2, Math.max(innerWidth, innerHeight) / 2] : [best.x, best.y, 14]
      for (let a = cx - reach; a <= cx + reach; a += step) for (let b = cy - reach; b <= cy + reach; b += step) {
        const at = cds.stage.onList(p, a, b)
        const d = at ? Math.hypot(at.x - x, at.y - y) : Infinity
        if (d < best.d) best = { d, x: a, y: b }
      }
    }
    return best
  }, x, y)
  /** One album out and open, once it is still. @param {number} which */
  async function take(which) {
    await ev((which) => /** @type {any} */ (window).cds.choose(which), which)
    await page.waitForFunction(() => { const { state } = /** @type {any} */ (window).cds; return state.chosen && state.near === 1 }, { timeout: 60000 })
    await awake()
    await ev(() => /** @type {any} */ (window).cds.toggleLid())
    await page.waitForFunction(() => { const { chosen } = /** @type {any} */ (window).cds.state; return chosen?.open === 1 && chosen.list }, { timeout: 60000 })
    await wait(300)
  }
  /** The buttons fade by themselves at rest: awake, one that is not seen is one that is not there. */
  const awake = async () => {
    await ev(() => /** @type {any} */ (window).cds.hud.come(120000))
    await wait(400)
  }
  async function back() {
    await ev(() => /** @type {any} */ (window).cds.leave())
    await page.waitForFunction(() => { const { state } = /** @type {any} */ (window).cds; return !state.chosen && state.near === 0 }, { timeout: 60000 })
    await awake()
  }
  const shoot = async (/** @type {string} */ name) => { if (shots) await writeFile(join(shots, `${name}.png`), await page.screenshot({ type: 'png' })) }
  return { app, page, ev, now, until, onPage, take, back, shoot, close: () => app.close() }
}
/** @typedef {Awaited<ReturnType<typeof open>>} At */
const rowIn = (/** @type {Awaited<ReturnType<At['now']>>} */ s, /** @type {number} */ row) => s.rows[row].y >= s.goal - 0.02 && s.rows[row].y + s.rows[row].height <= s.goal + 12.12

/** A finger from one point to another, and the touch screen. @param {At} at */
async function touching({ page }) {
  const cdp = await page.createCDPSession()
  const send = (/** @type {'touchStart' | 'touchMove' | 'touchEnd'} */ type, /** @type {number} */ timestamp, /** @type {number} */ x = 0, /** @type {number} */ y = 0) => cdp.send('Input.dispatchTouchEvent', { type, timestamp, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] })
  return {
    /** @param {{ x: number, y: number }} from @param {number} dx @param {number} dy @param {{ rests?: boolean }} [how] `rests`: it stops before it leaves */
    async drag(from, dx, dy, { rests = false } = {}) {
      // By its own clock: a page that takes long for each picture would be told of a finger that crawls.
      const start = Date.now() / 1000
      await Promise.all([
        send('touchStart', start, from.x, from.y),
        ...Array.from({ length: 12 }, (_, i) => send('touchMove', start + (i + 1) * 0.014, from.x + (dx * (i + 1)) / 12, from.y + (dy * (i + 1)) / 12)),
        send('touchEnd', start + 12 * 0.014 + (rests ? 0.2 : 0.002))
      ])
    },
    tap: (/** @type {{ x: number, y: number }} */ { x, y }) => page.touchscreen.tap(x, y)
  }
}

/** The list with a finger, on any screen that has one. @param {At} at @param {string} name */
async function withFinger(at, name) {
  const { now, until, onPage, take, back, shoot, ev } = at
  const finger = await touching(at)
  await take(LONG)
  let s = await now()
  assert.ok(s.most > 20, `${name}: 45 songs slide`)
  assert.ok(s.rows.length === 45 && s.rows.some((/** @type {any} */ r) => r.height > s.rows[1].height + 0.1), `${name}: a long title takes more lines`)
  assert.ok(!s.more, `${name}: the help and the menu leave with the case in the hand`)
  await shoot(`${name}-top`)
  const middle = await onPage(5, 8)
  assert.ok(middle.d < 0.5, `${name}: the list is not where a finger can be: ${JSON.stringify(middle)}`)
  // It goes with the finger, to the pixel, and stays where the finger rests.
  const up = await onPage(5, 3)
  await finger.drag(middle, 6, up.y - middle.y, { rests: true })
  s = await until((s) => s.at === s.goal, `${name}: it rests`)
  assert.ok(Math.abs(s.at - 5) < 1.2, `${name}: the finger went 5 cm of the list and the list ${s.at.toFixed(2)}`)
  assert.deepEqual([s.yaw, s.pitch, s.opening, s.playing], [0, 0, true, false], `${name}: sliding turned the case, shut it or played`)
  // Thrown, it goes on by itself; a touch stops it, and plays nothing.
  const before = s.at
  await finger.drag(middle, 0, up.y - middle.y)
  await until((s) => s.at > before + 5.5, `${name}: thrown, it goes on`)
  s = await until((s) => s.at === s.goal, `${name}: and comes to rest`)
  assert.ok(s.at > before + 6 && !s.playing && s.yaw === 0, `${name}: a throw is longer than the finger's way`)
  await shoot(`${name}-middle`)
  // Sideways on it, the case turns.
  await finger.drag(middle, 60, 4, { rests: true })
  const turned = await now()
  assert.ok(Math.abs(turned.yaw) + Math.abs(turned.pitch) > 0.1 && turned.at === s.at, `${name}: sideways the case turns and the list stays`)
  await ev(() => { const { cds } = /** @type {any} */ (window); Object.assign(cds.state.chosen, { yaw: 0, pitch: 0, dyaw: 0, dpitch: 0 }); cds.wake() })
  await wait(200)
  // A tap plays the song under it.
  s = await now()
  const row = s.rows.findIndex((/** @type {any} */ r) => r.y > s.at + 5)
  await finger.tap(await onPage(4, s.rows[row].y + s.rows[row].height / 2 - s.at))
  s = await until((s) => s.sounds >= 0, `${name}: a tap plays`)
  assert.equal(s.sounds, row, `${name}: and it is the song under the finger`)
  await shoot(`${name}-sounds`)
  // Shut, put away and opened again, the song that sounds is in view.
  await back()
  s = await until((s) => s.more, `${name}: the help and the menu come back`)
  await take(LONG)
  s = await now()
  assert.ok(s.goal > 0 && rowIn(s, row), `${name}: the song that sounds is in view as it opens`)
  await back()
  await take(TWIN)
  s = await now()
  assert.ok(s.most > 5 && s.heads === 2, `${name}: two discs slide, each under its name`)
  await shoot(`${name}-twin`)
  const [low, high] = [await onPage(5, 8), await onPage(5, 3)]
  await finger.drag(low, 0, high.y - low.y, { rests: true })
  s = await now()
  assert.ok(s.goal > 3 && s.yaw === 0, `${name}: and with a finger`)
  await back()
  await take(SHORT)
  s = await now()
  assert.equal(s.most, 0, `${name}: a few songs stay where they are`)
  await back()
}

/** How light a colour is, and how well two of them are told apart, as WCAG 2 counts it. @param {number[]} rgb */
const lightOf = (rgb) => rgb.reduce((sum, v, n) => sum + [0.2126, 0.7152, 0.0722][n] * ((v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4), 0)
const against = (/** @type {number} */ a, /** @type {number} */ b) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)
const part = (/** @type {number[]} */ list, /** @type {number} */ of) => [...list].sort((a, b) => a - b)[Math.floor((list.length - 1) * of)]
/** What a song's title has to have, and what is enough for its number and for the spine. */
const [SONG, ENOUGH] = [7, 4.5]

const seenOn = async (/** @type {At['page']} */ page) => sharp(await page.screenshot({ type: 'png' })).removeAlpha().raw().toBuffer({ resolveWithObject: true })
const drawnOn = (/** @type {At['ev']} */ ev) => ev(async () => { /** @type {any} */ (window).cds.wake(); await new Promise((then) => setTimeout(then, 600)) })
/** Whose line each point of the page is. @param {At} at */
async function linesOn({ ev }) {
  // Whose each point of the page is: twice its line, and one more for the title than for the number and the length, which have an ink of their own. What fades at the end says that it goes on, and is not to be read yet.
  const { whose, wide } = await ev(() => {
    const { cds } = /** @type {any} */ (window)
    const [p] = cds.placed()
    const { layout, told } = cds.state.chosen.list
    const whose = []
    for (let y = 0; y < innerHeight; y++) for (let x = 0; x < innerWidth; x++) {
      const on = cds.stage.onList(p, x + 0.5, y + 0.5)
      const row = on ? layout.rows.findIndex((/** @type {any} */ r) => on.y >= r.y && on.y < r.y + r.height && on.x >= r.x && on.x < r.x + r.width && r.y + r.height < 10.4) : -1
      const r = layout.rows[row]
      whose.push(row < 0 ? -1 : row * 2 + (on.x > r.x + (told?.x ?? 0.5) + layout.size * 0.6 && on.x < r.x + r.width - (layout.times?.[row] ?? 0) - layout.size * 0.3 ? 1 : 0))
    }
    return { whose, wide: innerWidth }
  })
  return { whose, wide }
}
/**
 * What each line has against what is behind it, from what is on the screen.
 * @param {Awaited<ReturnType<typeof seenOn>>} picture @param {Awaited<ReturnType<typeof linesOn>>} lines
 */
function ratiosOf({ data, info }, { whose, wide }) {
  const grey = (/** @type {number} */ i) => 0.3 * data[i * 3] + 0.59 * data[i * 3 + 1] + 0.11 * data[i * 3 + 2]
  /** @type {number[][]} */
  const points = []
  for (let i = info.width; i < info.width * (info.height - 1); i++) {
    const id = whose[Math.floor((Math.floor(i / info.width) * wide) / info.width) * wide + Math.floor(((i % info.width) * wide) / info.width)]
    if (id >= 0) (points[id] ??= []).push(i)
  }
  // Most of a line is what is behind it. Its ink is what is inside a stroke, with ink at its four sides, for at the edge of a letter the
  // screen mixes both; and of that the weakest tenth, so that a letter with holes does not pass by what is left of it.
  // Without a graphics card the canvas is drawn at half its size and stretched, and all of a stroke is mixed with what is behind it: there only its core says what its ink is.
  const ratio = (/** @type {number[]} */ all) => {
    const ground = part(all.map(grey), 0.5)
    const far = Math.max(...all.map((i) => Math.abs(grey(i) - ground)))
    const isInk = (/** @type {number} */ i) => Math.abs(grey(i) - ground) > far * 0.4
    const lightAt = (/** @type {number} */ i) => lightOf([data[i * 3], data[i * 3 + 1], data[i * 3 + 2]])
    const inside = all.filter((i) => [i, i - 1, i + 1, i - info.width, i + info.width].every(isInk))
    const behind = part(all.filter((i) => !isInk(i)).map(lightAt), 0.5)
    return part(inside.map((i) => against(lightAt(i), behind)), gpu ? 0.1 : 0.95)
  }
  /** @type {{ numbers: number[], songs: number[] }} */
  const found = { numbers: [], songs: [] }
  points.forEach((all, id) => {
    const r = ratio(all)
    if (r !== undefined) found[id & 1 ? 'songs' : 'numbers'].push(r)
  })
  return found
}

/** Every number, title and name of the open case against what is behind it, with the wear at its highest. @param {At} at @param {string} name */
async function reads(at, name) {
  const { ev, page, take, back, until, shoot } = at
  const drawn = () => drawnOn(ev)
  await ev(() => /** @type {any} */ (window).cds.wear.set(1))
  await take(LONG)
  const lines = await linesOn(at)
  const { whose, wide } = lines
  for (const theme of ['dark', 'light']) {
    await ev((theme) => /** @type {any} */ (window).cds.theme.set(theme), theme)
    await drawn()
    const picture = await seenOn(page)
    const { data, info } = picture
    await shoot(`${name}-reads-${theme}`)
    const { numbers, songs } = ratiosOf(picture, lines)
    assert.ok(numbers.length >= 6 && songs.length >= 6, `${name}, ${theme}: only ${numbers.length} numbers and ${songs.length} titles were seen`)
    // The spine: a window goes along it, and the names are where dark and light are farthest apart.
    const box = await ev(() => { const { cds } = /** @type {any} */ (window); const [x0, y0, x1, y1] = cds.stage.extent([cds.placed()[0]]); return { left: ((x0 + 1) / 2) * innerWidth, right: ((x1 + 1) / 2) * innerWidth, top: ((1 - y1) / 2) * innerHeight, bottom: ((1 - y0) / 2) * innerHeight } })
    const upright = box.bottom - box.top > box.right - box.left
    const k = info.width / wide
    const [long, across] = upright ? [box.right - box.left, box.bottom - box.top] : [box.bottom - box.top, box.right - box.left]
    /** @type {number[]} */
    const windows = []
    for (let from = 0.08; from < 0.9; from += 0.04) {
      const all = []
      for (let u = long * from; u < long * (from + 0.06); u += 1 / k) for (let v = across * 0.489; v < across * (upright ? 0.517 : 0.53); v += 1 / k) {
        const [x, y] = upright ? [box.left + u, box.top + v] : [box.left + v, box.top + u]
        const i = (Math.round(y * k) * info.width + Math.round(x * k)) * 3
        all.push(lightOf([data[i], data[i + 1], data[i + 2]]))
      }
      windows.push(against(part(all, 0.96), part(all, 0.12)))
    }
    const spine = part(windows, 0.7)
    console.log(`${name}, ${theme}: the songs from ${Math.min(...songs).toFixed(1)} to 1, the numbers from ${Math.min(...numbers).toFixed(1)}; the names on the spine ${spine.toFixed(1)}`)
    assert.ok(Math.min(...songs) >= SONG && Math.min(...numbers) >= ENOUGH, `${name}, ${theme}: a song has ${Math.min(...songs).toFixed(2)} to 1 against what is behind it, and a number ${Math.min(...numbers).toFixed(2)}`)
    if (gpu) assert.ok(spine >= ENOUGH, `${name}, ${theme}: the names on the spine have only ${spine.toFixed(2)} to 1`)
  }
  if (name === 'phone') {
    // Told apart with no colour: in greys, the line that plays, the same paused, and as it was before.
    const greys = async () => {
      const { data, info } = await sharp(await page.screenshot({ type: 'png' })).greyscale().raw().toBuffer({ resolveWithObject: true })
      const [number, title] = [/** @type {number[]} */ ([]), /** @type {number[]} */ ([])]
      whose.forEach((id, i) => { if (id >> 1 === 3) (id & 1 ? title : number).push(data[Math.floor(((Math.floor(i / wide) + 0.5) * info.width) / wide) * info.width + Math.floor((((i % wide) + 0.5) * info.width) / wide)]) })
      return { number, title }
    }
    const apart = (/** @type {number[]} */ a, /** @type {number[]} */ b) => a.reduce((sum, v, i) => sum + Math.abs(v - b[i]), 0) / a.length
    for (const theme of ['dark', 'light']) {
      await ev((theme) => /** @type {any} */ (window).cds.theme.set(theme), theme)
      await drawn()
      const none = await greys()
      for (let n = 0; n < 4; n++) await page.keyboard.press('Tab')
      await page.keyboard.press('Enter')
      await until((s) => s.playing && s.sounds === 3, 'the fourth plays')
      await ev(() => { /** @type {any} */ (window).cds.state.chosen.list.over = -1 })
      await wait(1500)
      const plays = await greys()
      await shoot(`${name}-plays-${theme}`)
      await page.keyboard.press('Space')
      await until((s) => !s.playing, 'and is paused')
      await wait(1500)
      const paused = await greys()
      await shoot(`${name}-paused-${theme}`)
      const found = { 'the line that plays': apart(plays.title, none.title), 'its mark': apart(plays.number, none.number), 'the mark of a pause': apart(paused.number, plays.number) }
      console.log(`${name}, ${theme}: in greys, of 255: ${Object.entries(found).map(([what, by]) => `${what} ${by.toFixed(0)}`).join(', ')}`)
      for (const [what, by] of Object.entries(found)) assert.ok(by >= 5, `${name}, ${theme}: ${what} is not told without its colour: ${by.toFixed(1)}`)
      await back()
      await ev(() => { const { cds } = /** @type {any} */ (window); cds.now.albumId = ''; cds.now.trackId = null })
      await take(LONG)
      await ev(() => { /** @type {any} */ (window).cds.state.chosen.list.slide.to(0, true) })
      await drawn()
    }
  }
}

/** @type {Record<string, () => Promise<void>>} */
const CHECKS = {
  async finger() {
    const at = await open({ phone: true, width: 393, height: 873, scale: 2.29 })
    try { await withFinger(at, 'phone') } finally { await at.close() }
  },
  async small() {
    const at = await open({ phone: true, width: 320, height: 568, scale: 2 })
    try { await withFinger(at, 'small') } finally { await at.close() }
  },
  async large() {
    const at = await open({ phone: true, width: 430, height: 932, scale: 2 })
    try { await withFinger(at, 'large') } finally { await at.close() }
  },
  async side() {
    const at = await open({ phone: true, width: 851, height: 393, scale: 2 })
    try { await withFinger(at, 'side') } finally { await at.close() }
  },
  async tablet() {
    const at = await open({ phone: true, width: 800, height: 1280, scale: 1.5 })
    try { await withFinger(at, 'tablet') } finally { await at.close() }
  },
  /** With less motion nothing goes by itself. */
  async still() {
    const at = await open({ phone: true, width: 393, height: 873, still: true })
    try {
      await at.take(LONG)
      const finger = await touching(at)
      const [low, high] = [await at.onPage(5, 8), await at.onPage(5, 3)]
      await finger.drag(low, 0, high.y - low.y)
      const s = await at.now()
      await wait(400)
      assert.equal((await at.now()).at, s.at, 'it goes on after the finger')
      assert.ok(s.at > 3 && s.at < 6.5, `the finger went 5 cm and the list ${s.at}`)
    } finally { await at.close() }
  },
  async reads() {
    for (const [name, size] of Object.entries({ phone: { phone: true, width: 393, height: 873, scale: 2 }, pc: { width: 1440, height: 810, scale: 2 } })) {
      const at = await open(size)
      try { await reads(at, name) } finally { await at.close() }
    }
  },
  /** The letters are of the colour of the record, and read whatever it is. */
  async colours() {
    const at = await open({ phone: true, width: 393, height: 873, scale: 2.5 })
    try {
      const failed = []
      for (const [i, name] of Object.keys(COLOURS).entries()) {
        await at.take(4 + i)
        const lines = await linesOn(at)
        await drawnOn(at.ev)
        const { songs, numbers } = ratiosOf(await seenOn(at.page), lines)
        await at.shoot(`colours-${name.replace(' ', '-')}`)
        console.log(`${name}: the songs from ${Math.min(...songs).toFixed(1)} to 1, the numbers from ${Math.min(...numbers).toFixed(1)}`)
        if (songs.length < 4 || numbers.length < 4 || Math.min(...songs) < SONG || Math.min(...numbers) < ENOUGH) failed.push(name)
        await at.back()
      }
      assert.deepEqual(failed, [], 'records whose list does not read')
    } finally { await at.close() }
  },
  /**
   * The bars by the song that plays: they go with what the page hears where it can, move by themselves where it cannot, as on a
   * telephone, and stand for who asks for less motion. And the next song comes into view, unless the person is sliding the list.
   */
  async bars() {
    for (const [name, size] of Object.entries({ pc: { width: 1440, height: 810 }, phone: { phone: true, width: 393, height: 873 }, still: { phone: true, width: 393, height: 873, still: true } })) {
      const at = await open(size)
      const { ev, take, now, until } = at
      try {
        // What the page hears is made up here, and so is what plays: these songs have no sound in them.
        await ev((hears) => {
          const w = /** @type {any} */ (window)
          w.stopped = 0
          w.loud = [-12, -80, -80]
          if (hears) w.cds.player.ear = () => ({ n: 3, over: () => false, hear: () => w.loud, stop: () => w.stopped++ })
        }, name === 'pc')
        await take(LONG)
        const play = (/** @type {number} */ row) => ev((row) => { const { cds } = /** @type {any} */ (window); const c = cds.state.chosen; Object.assign(cds.now, { playing: true, albumId: c.album.id, trackId: c.list.tracks[row].id }); cds.wake() }, row)
        const bars = async () => {
          /** @type {number[][]} */
          const seen = []
          for (let n = 0; n < 12; n++) {
            await wait(110)
            seen.push(await ev(() => [.../** @type {any} */ (window).cds.state.chosen.list.bars.high]))
          }
          return seen
        }
        await play(2)
        await wait(400)
        const swing = (/** @type {number[][]} */ seen, /** @type {number} */ i) => Math.max(...seen.map((h) => h[i])) - Math.min(...seen.map((h) => h[i]))
        if (name === 'pc') {
          const low = (await bars()).at(-1) ?? []
          await ev(() => { /** @type {any} */ (window).loud = [-80, -80, -30] })
          await wait(400)
          const high = (await bars()).at(-1) ?? []
          assert.ok(low[0] > 0.8 && low[2] < 0.2 && high[0] < 0.2 && high[2] > 0.6, `the bars do not go with what sounds: ${low.map((v) => v.toFixed(2))} with a low note, ${high.map((v) => v.toFixed(2))} with a high one`)
        } else {
          const seen = await bars()
          for (const i of [0, 1, 2]) assert.ok(name === 'still' ? swing(seen, i) === 0 : swing(seen, i) > 0.15, `${name}: bar ${i} moved ${swing(seen, i).toFixed(2)}`)
        }
        // The next song that is out of view comes into it; but not from under who has just slid the list.
        await play(30)
        let s = await until((s) => s.at > 5 && s.at === s.goal, `${name}: the song that plays comes into view`)
        assert.ok(rowIn(s, 30), `${name}: it is not in view`)
        // As one who has not stopped sliding it: it is theirs for 8 s, and a runner has stood still for longer than that.
        await ev(() => { const { cds } = /** @type {any} */ (window); const { list } = cds.state.chosen; list.slid = performance.now() + 60_000; list.slide.to(0, true) })
        await play(31)
        await at.page.waitForFunction(() => /** @type {any} */ (window).cds.state.chosen.list.lit[0].row === 31)
        await wait(700)
        s = await now()
        assert.equal(s.at, 0, `${name}: the list was taken from who was sliding it`)
        if (name === 'pc') {
          assert.equal(await ev(() => /** @type {any} */ (window).stopped), 0)
          await ev(() => /** @type {any} */ (window).cds.leave())
          await wait(900)
          assert.equal(await ev(() => /** @type {any} */ (window).stopped), 1, 'with the case put away the page still listens')
        }
      } finally { await at.close() }
    }
  },
  async pc() {
    const at = await open({ width: 1440, height: 810 })
    const { page, now, until, onPage, take, back, shoot } = at
    try {
      await take(LONG)
      let s = await now()
      assert.ok(s.most > 10 && !s.more, 'with 45 songs it slides, and the buttons are away')
      await shoot('pc-top')
      const over = await onPage(2.4, 6) // where even the shortest title has letters: past them it is bare plastic
      await page.mouse.move(over.x, over.y)
      const { volume } = s
      await page.mouse.wheel({ deltaY: 200 })
      s = await until((s) => s.goal > 2 && s.at === s.goal, 'the wheel slides it')
      assert.equal(s.volume, volume, 'over the list the wheel is not the volume')
      assert.ok(s.over >= 0 && s.rows[s.over].y <= s.at + 6.2 && s.rows[s.over].y + s.rows[s.over].height >= s.at + 5.8, `the line under the mouse is the one that is lit: ${s.over}, with the list at ${s.at.toFixed(2)} and the mouse ${over.d.toFixed(2)} from its place`)
      const table = await page.evaluate(() => ({ x: 20, y: innerHeight / 2 }))
      await page.mouse.move(table.x, table.y)
      await page.mouse.wheel({ deltaY: 200 })
      await wait(300)
      const { goal, yaw } = s
      s = await now()
      assert.deepEqual([s.volume, s.goal, s.yaw], [volume, goal, yaw], 'beside it the wheel does nothing')
      await page.keyboard.press('End')
      s = await until((s) => s.at === s.most, 'End')
      await page.keyboard.press('Home')
      s = await until((s) => s.at === 0, 'Home')
      await page.keyboard.press('PageDown')
      s = await until((s) => s.at > 8 && s.at === s.goal, 'a page down')
      await page.keyboard.press('Home')
      await until((s) => s.at === 0, 'and to the top')
      // Dragged with the mouse it goes with it, and sideways the case turns.
      const drag = async (/** @type {number} */ dx, /** @type {number} */ dy) => {
        const { x, y } = await onPage(5, 9)
        await page.mouse.move(x, y)
        await page.mouse.down()
        for (let n = 1; n <= 10; n++) await page.mouse.move(x + (dx * n) / 10, y + (dy * n) / 10)
        await wait(150)
        await page.mouse.up()
      }
      await drag(8, -160)
      s = await until((s) => s.at > 2 && s.at === s.goal, 'dragged up, the list goes on')
      assert.deepEqual([s.yaw, s.pitch, s.opening, s.playing], [0, 0, true, false], 'dragging the list turned the case, shut it or played')
      const { at: there } = s
      await drag(120, 6)
      s = await now()
      assert.ok(Math.abs(s.yaw) > 0.1 && s.at === there, 'sideways the case turns and the list stays')
      await page.evaluate(() => { const { cds } = /** @type {any} */ (window); Object.assign(cds.state.chosen, { yaw: 0, pitch: 0, dyaw: 0, dpitch: 0 }); cds.wake() })
      await page.mouse.move(table.x, table.y)
      await page.keyboard.press('Home')
      await until((s) => s.at === 0, 'and to the top once more')
      // The arrows go along the songs, and the volume is left as it was.
      const { volume: was } = await now()
      for (let n = 0; n < 16; n++) await page.keyboard.press('ArrowDown')
      s = await until((s) => s.over >= 15 && s.at > 0 && s.at === s.goal, 'the arrows go along the songs, and the list follows')
      assert.ok(rowIn(s, s.over) && s.volume === was, 'the arrow is on a song that is not in view, or moved the volume')
      const { over: down } = s
      await page.keyboard.press('ArrowUp')
      s = await until((s) => s.over === down - 1, 'and back')
      await page.mouse.move(table.x, table.y + 5)
      await page.keyboard.press('Home')
      await until((s) => s.at === 0 && s.over === -1, 'the mouse takes the mark away')
      for (let n = 0; n < 20; n++) await page.keyboard.press('Tab')
      s = await until((s) => s.at > 0 && s.at === s.goal, 'the list follows the line of the keys')
      assert.ok(s.over >= 18 && rowIn(s, s.over), `the line of the keys, ${s.over}, is in view`)
      const { over: row } = s
      // The first that is asked for: these songs have no sound in them, so each one ends at once and the next one comes.
      const [asked] = await Promise.all([page.waitForRequest((r) => r.url().includes('/api/audio/')), page.keyboard.press('Enter')])
      const ids = await page.evaluate(() => /** @type {any} */ (window).cds.state.chosen.list.tracks.map((/** @type {any} */ t) => t.id))
      assert.equal(ids.indexOf(new URL(asked.url()).pathname.split('/').at(-1)), row, 'Enter plays another song than its line')
      await shoot('pc-keys')
      // The help and the menu, by their keys, though their buttons are away.
      await page.keyboard.press('o')
      await until((s) => s.dialog === 'menu', 'O opens the menu')
      await page.keyboard.press('Escape')
      await until((s) => s.dialog === '' && s.out, 'and Escape shuts it and not the case')
      await page.keyboard.type('?')
      await until((s) => s.dialog === 'help' || s.dialog === 'settings', '? opens the help')
      await page.keyboard.press('Escape')
      await until((s) => s.dialog === '' && s.out, 'and Escape shuts it')
      // A controller: down goes along the songs, and its own button opens the menu.
      await plugPad(page, 'Vendor: 054c')
      const from = (await now()).over
      for (let n = 0; n < 8; n++) await pulsePad(page, 'button', 13)
      s = await until((s) => s.over !== from && s.at === s.goal, 'the controller goes along the songs')
      assert.ok(rowIn(s, s.over), 'and the list follows')
      await pulsePad(page, 'button', 9)
      await until((s) => s.dialog === 'menu', 'and opens the menu')
      await pulsePad(page, 'button', 1)
      await until((s) => s.dialog === '', 'and shuts it')
      await back()
      // No title is cut: of a list that has room, one that is too long for its line takes two.
      await take(ROOMS)
      s = await now()
      const [one, two] = [s.rows[10].height, s.rows[11].height]
      assert.ok(s.rows.length === 14 && two > one * 1.5, `a title longer than its line does not take two: ${two.toFixed(2)} cm, and the one before it ${one.toFixed(2)}`)
      await shoot('pc-wordy')
      await back()
      // How long each song is, at the right of its first line: no title comes under it, and where nobody knows there is nothing.
      const column = await page.evaluate(async (wordy) => {
        const { trackList } = await import(/** @type {any} */ ('/src/art.js'))
        const titles = [wordy, 'Harbour', 'Turn On The Lights Before You Leave Tonight', 'Low Tide'], times = ['1:02:33', '3:45', '', '12:00']
        return [[1408, false], [1024, true]].map(([wide, touch]) => {
          const { list, layout, lengths, folds } = trackList({ title: 'Rooms', artist: 'Dora Ash' }, titles, wide, [], [4], touch, times)
          if (folds.n > 1) throw new Error('these are to be painted in one strip')
          const cm = list.width / 12.46, { data } = list.getContext('2d').getImageData(0, 0, list.width, list.height)
          return layout.rows.map((/** @type {any} */ r, /** @type {number} */ i) => {
            const ink = { words: 0, first: 0, under: 0 }
            for (let y = Math.floor(r.y * cm); y < Math.min(list.height, (r.y + r.height) * cm); y++) for (let x = Math.floor((r.x + r.width - Math.max(...layout.times)) * cm); x < list.width; x++) {
              const k = (y * list.width + x) * 4
              if (data[k] > 90 && data[k + 2] < data[k] / 2) ink.words++
              else if (data[k + 2] > 90) ink[y < (r.y + layout.first) * cm ? 'first' : 'under']++
            }
            return { ...ink, tall: Math.round((r.height - layout.first) / layout.more) + 1, free: r.width - Math.max(...layout.times) - lengths[i] }
          })
        })
      }, WORDY)
      for (const rows of column) {
        assert.ok(rows.every((/** @type {any} */ r) => r.words === 0 && r.under === 0 && r.free > 0.2), `a title comes under the lengths, or one is not by its first line: ${JSON.stringify(rows)}`)
        assert.deepEqual(rows.map((/** @type {any} */ r) => r.first > 0), [true, true, false, true], 'the length of a song nobody knows is empty, and the others are there')
        assert.ok(rows[0].tall > 2 && rows[2].tall > 1, 'no title is cut for them')
      }
      // The sheet is of the colour of the cover, as the spine beside it, also in the look that shows a disc of another colour.
      const strongest = async (/** @type {string} */ skin) => {
        await page.evaluate((skin) => /** @type {any} */ (window).cds.skin.set(skin), skin)
        await take(SHORT)
        const ink = await page.evaluate(() => /** @type {number[]} */ (/** @type {any} */ (window).cds.state.chosen.list.inks.ink))
        await back()
        return ink.indexOf(Math.max(...ink))
      }
      assert.deepEqual([await strongest('translucent'), await strongest('classic')], [1, 1], 'green as the cover in both looks, though the disc is violet')
      await until((s) => s.more, 'the buttons come back')
    } finally { await at.close() }
  },
  /** The first-time guide ends with where the menu is. */
  async guide() {
    const at = await open({ phone: true, width: 393, height: 873, guide: true })
    const { ev, until, take, back } = at
    try {
      await ev(() => /** @type {any} */ (window).cds.tutorial.start({ manual: true, hasDiscs: true, blocked: false }))
      await ev(() => { const { tutorial } = /** @type {any} */ (window).cds; tutorial.done('browse') })
      await take(LONG)
      await until((s) => s.guide, 'it says how to play')
      await ev(() => /** @type {any} */ (window).cds.tutorial.done('play'))
      await until((s) => !s.guide && !s.more, 'it does not say where the menu is while the menu is away')
      await back()
      await until((s) => s.guide && s.more, 'and says it once the case is put away')
    } finally { await at.close() }
  }
}

try {
  for (const name of values.only?.split(',') ?? Object.keys(CHECKS)) {
    if (!CHECKS[name]) throw new Error(`there is no '${name}': there are ${Object.keys(CHECKS).join(', ')}`)
    const from = performance.now()
    await CHECKS[name]()
    console.log(`ok: ${name}, ${((performance.now() - from) / 1000).toFixed(0)} s`)
  }
} finally {
  await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(() => {})
}
process.exit()
