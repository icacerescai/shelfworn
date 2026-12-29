// How things move, picture by picture: a hand takes a case out, changes its mind, throws the shelf, changes the view. The
// page's clock is this tool's, so each run draws the same pictures, sixty for each second, however slow the machine is.
//
//   node tools/motion.mjs                    the checks: an answer in the first picture, no jump, no dark, the exact place
//   node tools/motion.mjs --only take,back   some of the scenes
//   node tools/motion.mjs --film shots/new   a film of each scene too, with its pictures in a folder
//   node tools/motion.mjs --measure          only says what it finds: for another build of the page
//   node tools/motion.mjs --still            with less motion asked for: everything is there in the first picture
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdir, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import { openPage } from './browser.mjs'
import { pretendCollection } from './pretend.mjs'

const { values } = parseArgs({ options: { only: { type: 'string' }, film: { type: 'string' }, measure: { type: 'boolean' }, still: { type: 'boolean' } } })
/** Where the case that is followed is, in pixels, and how light the whole picture is, from 0 to 255. @typedef {{ x: number, y: number, size: number, light: number, scroll: number, goal: number, open: number, out: boolean }} Seen */
/** @typedef {{ frame: (n?: number) => Promise<void>, mouse: (what: 'down' | 'move' | 'up', x: number, y: number) => Promise<void>, key: (key: string) => Promise<void>, follow: (o: number) => Promise<void>, at: () => Promise<{ x: number, y: number }>, shows: () => Promise<{ x: number, y: number }>, seen: Seen[] }} Hand */

const round = (/** @type {number} */ v, digits = 1) => Number(v.toFixed(digits))
/** @param {Seen[]} seen */
const last = (seen) => seen[seen.length - 1]
/** In which picture after `from` something is seen to happen: 1 is the first there can be. @param {Seen[]} seen @param {number} from */
function answers(seen, from) {
  const was = seen[from - 1]
  const i = seen.slice(from).findIndex((s) => Math.hypot(s.x - was.x, s.y - was.y) + Math.abs(s.size - was.size) + Math.abs(s.light - was.light) > 0.02)
  return { answersIn: i < 0 ? 99 : i + 1 }
}
/** How much the case's way from one picture to the next differs from the one before, at most, in pixels: what is seen as a jump. One that is not there on the way is 999. @param {Seen[]} seen @param {number} from */
function smooth(seen, from) {
  let jump = 0
  for (let i = Math.max(2, from); i < seen.length; i++) {
    const [a, b, c] = [seen[i - 2], seen[i - 1], seen[i]]
    jump = Math.max(jump, !a.size || !b.size || !c.size ? 999 : Math.hypot(c.x - 2 * b.x + a.x, c.y - 2 * b.y + a.y, c.size - 2 * b.size + a.size))
  }
  return { jump: round(jump) }
}
/** How light the darkest picture on the way is, for each part of the darker of the two ends: 0 is a black screen. @param {Seen[]} seen @param {number} from */
const dark = (seen, from) => ({ darkest: round(Math.min(...seen.slice(from).map((s) => s.light)) / Math.max(0.1, Math.min(seen[from - 1].light, last(seen).light)), 2) })
/** Milliseconds until something is within one of where it ends. @param {Seen[]} seen @param {number} from @param {(s: Seen) => number} [what] */
function ends(seen, from, what = (s) => s.x + s.y + s.size) {
  const end = what(last(seen))
  return Math.round(((seen.slice(from).findLastIndex((s) => Math.abs(what(s) - end) > 1) + 2) * 1000) / 60)
}
/** Where the shelf comes to rest, how long that takes, and how far past it goes. @param {Seen[]} seen @param {number} from */
function rests(seen, from) {
  const end = last(seen).scroll
  const way = Math.sign(end - seen[from - 1].scroll) || 1
  return { rests: end, exact: Number.isInteger(end), past: round(Math.max(0, ...seen.slice(from).map((s) => (s.scroll - end) * way)), 2), took: ends(seen, from, (s) => s.scroll * 100) }
}

/** @type {Record<string, { does: (hand: Hand) => Promise<Record<string, any>>, right: (r: any) => boolean }>} */
const SCENES = {
  // The case in front is pressed and let go of.
  take: {
    async does(h) {
      const { x, y } = await h.at()
      await h.mouse('down', x, y)
      await h.frame(4)
      const from = h.seen.length
      await h.mouse('up', x, y)
      await h.frame(75)
      return { ...answers(h.seen, from), ...smooth(h.seen, from), ...dark(h.seen, from), took: ends(h.seen, from) }
    },
    right: (r) => r.answersIn === 1 && r.jump < 4 && r.darkest > 0.6 && r.took < 900
  },
  // And goes back to where it was.
  back: {
    async does(h) {
      await h.frame(1)
      const home = h.seen[0]
      await h.key('Enter')
      await h.frame(90)
      const from = h.seen.length
      await h.key('Escape')
      await h.frame(100)
      return { ...answers(h.seen, from), ...smooth(h.seen, from), ...dark(h.seen, from), took: ends(h.seen, from), fromHome: round(Math.hypot(last(h.seen).x - home.x, last(h.seen).y - home.y)) }
    },
    right: (r) => r.answersIn === 1 && r.jump < 4 && r.darkest > 0.6 && r.took < 900 && r.fromHome < 0.5
  },
  // Taken out, sent back half way, and taken again before it is there.
  turnround: {
    async does(h) {
      await h.frame(1)
      await h.key('Enter')
      await h.frame(12)
      const from = h.seen.length
      await h.key('Escape')
      await h.frame(12)
      await h.key('Enter')
      await h.frame(75)
      return { ...answers(h.seen, from), ...smooth(h.seen, from), ...dark(h.seen, from), out: last(h.seen).out }
    },
    right: (r) => r.answersIn === 1 && r.jump < 4 && r.darkest > 0.6 && r.out
  },
  // One at the side is taken out, by the part of it that shows.
  side: {
    async does(h) {
      await h.follow(-1)
      const { x, y } = await h.shows()
      await h.mouse('down', x, y)
      await h.frame(3)
      const from = h.seen.length
      await h.mouse('up', x, y)
      await h.frame(75)
      return { ...answers(h.seen, from), ...smooth(h.seen, from), ...dark(h.seen, from), out: last(h.seen).out }
    },
    right: (r) => r.answersIn === 1 && r.jump < 12 && r.darkest > 0.6 && r.out
  },
  // With one out, the next.
  next: {
    async does(h) {
      await h.follow(1)
      await h.key('Enter')
      await h.frame(80)
      const from = h.seen.length
      await h.key('ArrowRight')
      await h.frame(80)
      return { ...dark(h.seen, from), out: last(h.seen).size > 0 }
    },
    right: (r) => r.darkest > 0.5 && r.out
  },
  // The hand takes the shelf along, stops, and lets go.
  drag: {
    async does(h) {
      const { x, y } = await h.at()
      await h.mouse('down', x, y)
      await h.frame(2)
      const from = h.seen.length
      for (let i = 1; i <= 24; i++) {
        await h.mouse('move', x - i * 9, y)
        await h.frame(1)
      }
      const behind = round(Math.max(...h.seen.slice(from).map((s) => Math.abs(s.scroll - s.goal))), 2)
      await h.frame(10)
      const stopped = h.seen.length
      await h.mouse('up', x - 216, y)
      await h.frame(80)
      return { ...answers(h.seen, from), behind, ...rests(h.seen, stopped) }
    },
    right: (r) => r.answersIn === 1 && r.behind < 0.01 && r.exact && r.past < 0.05
  },
  // Thrown: it goes on as fast as the hand left it.
  flick: {
    async does(h) {
      const { x, y } = await h.at()
      await h.mouse('down', x, y)
      await h.frame(1)
      for (let i = 1; i <= 8; i++) {
        await h.mouse('move', x - i * 28, y)
        await h.frame(1)
      }
      const left = h.seen.length
      await h.mouse('up', x - 224, y)
      await h.frame(150)
      const speed = (/** @type {number} */ i) => Math.abs(h.seen[i].scroll - h.seen[i - 1].scroll)
      const hand = (28 * Math.abs(h.seen[left - 1].goal - h.seen[left - 2].goal)) / 28
      return { hand: round(hand, 3), after: round(speed(left), 3), went: round(last(h.seen).scroll - h.seen[left - 1].scroll), ...rests(h.seen, left) }
    },
    right: (r) => r.after > r.hand * 0.75 && r.after < r.hand * 1.25 && r.exact && r.past < 0.1 && r.went > 0.9
  },
  // Thrown twice, one right after the other: the second goes on from where the first was going to.
  again: {
    async does(h) {
      const { x, y } = await h.at()
      const from = last(h.seen)?.scroll ?? 4
      for (let n = 0; n < 2; n++) {
        await h.mouse('down', x, y)
        for (let i = 1; i <= 5; i++) {
          await h.mouse('move', x - i * 40, y)
          await h.frame(1)
        }
        await h.mouse('up', x - 200, y)
        await h.frame(n ? 150 : 4)
      }
      return { went: round(last(h.seen).scroll - from), ...rests(h.seen, 10) }
    },
    right: (r) => r.went >= 4 && r.exact && r.past < 0.1
  },
  // An arrow, and two more before it is there.
  arrows: {
    async does(h) {
      await h.frame(1)
      const from = h.seen.length
      for (const n of [8, 8, 70]) {
        await h.key('ArrowRight')
        await h.frame(n)
      }
      return { ...answers(h.seen, from), ...smooth(h.seen, from), ...rests(h.seen, from) }
    },
    right: (r) => r.answersIn === 1 && r.exact && r.past < 0.02 && r.took < 1000
  },
  // Another view, and another before it has come.
  views: {
    async does(h) {
      await h.frame(1)
      const from = h.seen.length
      await h.key('3')
      await h.frame(20)
      await h.key('2')
      await h.frame(110)
      return { ...answers(h.seen, from), ...smooth(h.seen, from), ...dark(h.seen, from), took: ends(h.seen, from + 20) }
    },
    right: (r) => r.answersIn === 1 && r.jump < 40 && r.darkest > 0.6
  },
  // The lid, turned round half way, twice.
  lid: {
    async does(h) {
      await h.key('Enter')
      await h.frame(80)
      const from = h.seen.length
      for (const n of [14, 10, 90]) {
        await h.key('Enter')
        await h.frame(n)
      }
      const open = h.seen.slice(from - 1).map((s) => s.open)
      const speeds = open.slice(1).map((v, i) => v - open[i])
      return { answersIn: open.findIndex((v) => v !== open[0]), jerk: round(Math.max(...speeds.slice(1).map((v, i) => Math.abs(v - speeds[i]))), 3), end: open[open.length - 1] }
    },
    right: (r) => r.answersIn === 1 && r.jerk < 0.05 && r.end === 1
  }
}

const { page, close } = await openPage({
  width: 1280, height: 720, gpu: true, query: 'n=30&sharp=1', collection: pretendCollection(30, { doubleEvery: 4, art: true }),
  async before(page) {
    await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: values.still ? 'reduce' : 'no-preference' }])
    await page.evaluateOnNewDocument(() => {
      for (const [key, value] of [['tutorial', 'done'], ['touches', 'off'], ['seen', '1']]) try { localStorage.setItem(key, value) } catch { /* the blank page keeps nothing */ }
    })
  }
})
const drawn = () => page.waitForFunction(() => {
  const { cds } = /** @type {any} */ (window)
  cds.render()
  return cds.ready()
}, { timeout: 60000 })
/** @type {string[]} */
const bad = []
try {
  await drawn()
  await page.evaluate(() => {
    const { cds } = /** @type {any} */ (window)
    const canvas = /** @type {HTMLCanvasElement} */ (document.getElementById('stage'))
    // From here on the clock is the tool's, and so is what waits for it.
    let now = performance.now()
    let made = 1e6
    /** @type {Map<number, { at: number, act: () => void }>} */
    const timers = new Map()
    const forget = window.clearTimeout.bind(window)
    performance.now = () => now
    Object.assign(window, {
      setTimeout: (/** @type {any} */ act, ms = 0, /** @type {any[]} */ ...more) => (timers.set(++made, { at: now + ms, act: () => act(...more) }), made),
      clearTimeout: (/** @type {number} */ id) => void (timers.delete(id) || forget(id))
    })
    canvas.setPointerCapture = () => {} // a made-up hand cannot be held
    const small = Object.assign(document.createElement('canvas'), { width: 64, height: 36 })
    const g = /** @type {CanvasRenderingContext2D} */ (small.getContext('2d', { willReadFrequently: true }))
    const light = () => {
      g.drawImage(canvas, 0, 0, 64, 36)
      const { data } = g.getImageData(0, 0, 64, 36)
      let sum = 0
      for (let i = 0; i < data.length; i += 4) sum += 0.3 * data[i] + 0.59 * data[i + 1] + 0.11 * data[i + 2]
      return sum / (data.length / 4)
    }
    const give = (/** @type {EventTarget} */ to, /** @type {Event} */ e) => void to.dispatchEvent(Object.defineProperty(e, 'timeStamp', { value: now }))
    let id = ''
    const where = () => {
      const p = cds.placed().find((/** @type {any} */ p) => p.album === id)
      if (!p) return { x: 0, y: 0, size: 0 }
      const { x, y, size } = cds.stage.discAt(p)
      return { x: ((x + 1) / 2) * innerWidth, y: ((1 - y) / 2) * innerHeight, size }
    }
    const step = () => {
      now += 1000 / 60
      for (const [k, t] of [...timers].sort((a, b) => a[1].at - b[1].at)) if (t.at <= now) {
        timers.delete(k)
        t.act()
      }
      cds.advance(1 / 60)
    }
    const tick = () => {
      step()
      return { ...where(), light: light(), scroll: cds.state.scroll, goal: cds.state.goal, open: cds.state.chosen?.open ?? 0, out: Boolean(cds.state.chosen) }
    }
    Object.assign(window, { film: {
      where, tick,
      /** The middle of what no other covers of the one that is followed. */
      shows() {
        const at = []
        for (let y = 4; y < innerHeight; y += 12) for (let x = 4; x < innerWidth; x += 12) if (cds.placed()[cds.stage.pick(cds.placed(), x, y)]?.album === id) at.push({ x, y })
        return at[at.length >> 1]
      },
      ticks: (/** @type {number} */ n) => Array.from({ length: n }, tick),
      follow: (/** @type {number} */ o) => { id = cds.rows.album(Math.round(cds.state.goal) + o).id },
      mouse: (/** @type {string} */ what, /** @type {number} */ x, /** @type {number} */ y) => give(canvas, new PointerEvent(`pointer${what}`, { clientX: x, clientY: y, pointerId: 1, isPrimary: true, pointerType: 'mouse', button: what === 'move' ? -1 : 0, buttons: what === 'up' ? 0 : 1, bubbles: true, cancelable: true })),
      key: (/** @type {string} */ key) => {
        for (const what of ['keydown', 'keyup']) give(document.body, new KeyboardEvent(what, { key, bubbles: true, cancelable: true }))
      },
      reset() {
        for (let i = 0; i < 3; i++) cds.stepBack()
        for (let i = 0; i < 150; i++) step()
        cds.still({ view: 'skewed', since: 99, scroll: 4, goal: 4 })
        for (let i = 0; i < 20; i++) step()
      }
    } })
  })
  const film = /** @type {(what: string, ...a: any[]) => Promise<any>} */ ((what, ...a) => page.evaluate((what, a) => /** @type {any} */ (window).film[what](...a), what, a))
  for (const name of values.only?.split(',') ?? Object.keys(SCENES)) {
    await film('reset')
    await drawn()
    await film('follow', 0)
    const dir = values.film && join(values.film, name)
    if (dir) {
      await rm(dir, { recursive: true, force: true })
      await mkdir(dir, { recursive: true })
    }
    /** @type {Seen[]} */
    const seen = []
    const says = await SCENES[name].does({
      seen,
      async frame(n = 1) {
        if (!dir) return void seen.push(...await film('ticks', n))
        for (let i = 0; i < n; i++) {
          seen.push(await film('tick'))
          await writeFile(join(dir, `${String(seen.length - 1).padStart(4, '0')}.jpg`), await page.screenshot({ type: 'jpeg', quality: 82 }))
        }
      },
      mouse: (...a) => film('mouse', ...a), key: (key) => film('key', key), follow: (o) => film('follow', o), at: () => film('where'), shows: () => film('shows')
    })
    if (dir) {
      await writeFile(join(dir, 'seen.json'), JSON.stringify(seen))
      execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-framerate', '60', '-i', join(dir, '%04d.jpg'), '-an', '-c:v', 'libx264', '-crf', '20', '-pix_fmt', 'yuv420p', `${dir}.mp4`])
    }
    // With less motion nothing is on its way: it answers in the first picture, and that is all of it.
    const atOnce = (says.answersIn ?? 1) === 1 && says.exact !== false && (!['take', 'back', 'views'].includes(name) || says.took <= 17)
    const right = values.measure || (values.still ? atOnce : SCENES[name].right(says))
    if (!right) bad.push(name)
    console.log(`${values.measure ? '   ' : right ? 'ok ' : 'BAD'} ${name}: ${Object.entries(says).map(([k, v]) => `${k} ${v}`).join(', ')}`)
  }
  assert.deepEqual(bad, [], 'these do not move as they should')
} finally {
  await close()
}
process.exit()
