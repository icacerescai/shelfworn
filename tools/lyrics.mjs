// The lyrics as somebody uses them with a mouse and keys, in a hidden browser that sounds nothing, with words made up here.
//
//   node tools/lyrics.mjs [--gpu] [--size 1366x768]
import assert from 'node:assert/strict'
import { parseArgs } from 'node:util'
import { openPage } from './browser.mjs'
import { pretendCollection } from './pretend.mjs'
import { WAIT } from '../src/verses.js'

const { values } = parseArgs({ options: { gpu: { type: 'boolean' }, size: { type: 'string', default: '1366x768' } } })
const [width, height] = values.size.split('x').map(Number)
const step = (/** @type {string} */ text) => console.log(`ok  ${text}`)
const wait = (/** @type {number} */ ms) => new Promise((resolve) => setTimeout(resolve, ms))
const NASTY = '<img src=x onerror="window.broken=1"><script>window.broken=1</script>'
const LINES = Array.from({ length: 60 }, (_, i) => (i % 5 === 4 ? '' : i === 2 ? NASTY : `A line made up for this, number ${i}`))
/** @type {Record<string, import('../server/library/lyrics.mjs').Lyrics | null>} */
const SONGS = { timed: { lines: LINES, times: LINES.map((_, i) => 2 + i * 3) }, plain: { lines: LINES, times: null }, none: null, huge: { lines: Array(2000).fill('word '.repeat(80).trim()), times: null } }

const { page, close } = await openPage({ width, height, gpu: Boolean(values.gpu), query: `light&sharp=0.2`, collection: /** @type {any} */ ({ ...pretendCollection(12), lyrics: async (/** @type {string} */ id) => SONGS[id] }) })
try {
  const is = (/** @type {string} */ what) => page.waitForFunction(what, { timeout: 25000 })
  /** A song begins, as far as the page knows. @param {string} name */
  const song = (name) => page.evaluate(async (name) => {
    const { cds } = /** @type {any} */ (window)
    Object.assign(cds.now, { playing: true, albumId: cds.albums[3].id, trackId: name })
    if (cds.state.chosen?.list) cds.state.chosen.list.tracks[0].id = name
    await cds.lyrics.follow(name)
    cds.wake()
  }, name)
  const at = (/** @type {number} */ s) => page.evaluate((s) => void (/** @type {any} */ (window).at = s, /** @type {any} */ (window).cds.wake()), s)
  const entry = () => page.evaluate(async () => {
    /** @type {HTMLElement} */ (document.querySelector('#more')).click()
    const e = [.../** @type {NodeListOf<HTMLElement>} */ (document.querySelectorAll('#menu .wide'))].find((b) => b.textContent === 'Lyrics')
    const seen = !e || e.hidden ? null : e.getAttribute('aria-pressed')
    const menu = /** @type {HTMLDialogElement} */ (document.querySelector('#menu'))
    menu.close()
    return seen
  })
  const ready = () => page.evaluate(() => {
    const seen = /** @type {any} */ (window)
    seen.at ??= 0
    seen.cds.player.position = () => ({ at: seen.at, of: 200 })
    seen.cds.freeze(false)
    const box = /** @type {HTMLElement} */ (document.querySelector('#lyrics'))
    const roll = /** @type {HTMLElement} */ (box.firstElementChild)
    /** What is read now: the brightest line, how far they have gone, how much of them there is and how they stand. */
    seen.read = () => {
      const c = seen.cds.state.chosen
      if (!c || c.words < 1 || !box.classList.contains('on')) return null
      const bright = [.../** @type {HTMLCollectionOf<HTMLElement>} */ (roll.children)].filter((p) => Number(p.style.opacity) > 0.95)
      return { lit: bright.length === 1 ? bright[0].textContent : null, place: (parseFloat(roll.style.translate.split(' ')[1]) / box.offsetWidth).toFixed(2), much: Number(box.style.opacity), stands: box.style.transform }
    }
  })
  // Said here: some machines that run this ask for less movement, and then a case that is let go does not go on.
  await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'no-preference' }])
  await ready()
  await is('window.cds.shown()')

  await song('none')
  assert.equal(await entry(), null)
  await page.keyboard.press('l')
  await wait(400)
  assert.equal(await page.evaluate(() => /** @type {any} */ (window).cds.state.chosen), null)
  step('a song with none: no entry in the menu, and the key does nothing')

  await song('timed')
  assert.equal(await entry(), 'false')
  const pose = () => page.evaluate(() => {
    const { position, quaternion, pivot } = /** @type {any} */ (window).cds.placed()[0]
    return [...position.toArray(), ...quaternion.toArray(), pivot].map((n) => Math.round(n * 1e4) / 1e4)
  })
  await page.evaluate(() => void /** @type {any} */ (window).cds.choose(3))
  await is('window.cds.state.chosen?.list && window.cds.state.since > 2')
  const alone = await pose()
  await page.keyboard.press('l')
  await is('window.read()')
  await at(9)
  await is(`window.read()?.lit === ${JSON.stringify(NASTY)}`)
  const first = await page.evaluate(() => /** @type {any} */ (window).read())
  assert.equal(await page.evaluate(() => document.querySelectorAll('#lyrics :is(img, script)').length + (/** @type {any} */ (window).broken ?? 0)), 0)
  assert.equal(await entry(), 'true')
  step('the key shows them beside their case; what a file says is only text')

  await at(147)
  await is(`window.read()?.lit && window.read().place !== ${JSON.stringify(first.place)}`)
  await at(9.5)
  await is(`window.read()?.place === ${JSON.stringify(first.place)} && window.read().lit === ${JSON.stringify(first.lit)}`)
  step('they follow the song, forward and back')

  const over = () => page.evaluate(() => {
    const { cds } = /** @type {any} */ (window)
    const { x, y } = cds.stage.discAt(cds.placed()[0])
    const [cx, cy] = [((x + 1) / 2) * innerWidth, ((1 - y) / 2) * innerHeight]
    const menu = /** @type {HTMLElement} */ (document.querySelector('#more')).getBoundingClientRect()
    let reach = 0 // of the disc, to its left
    while (reach < innerWidth && cds.stage.onDisc(cds.placed()[0], cx - reach, cy)) reach++
    const lines = [.../** @type {NodeListOf<HTMLElement>} */ (document.querySelectorAll('#lyrics p'))].filter((p) => Number(p.style.opacity) > 0).map((p) => p.getBoundingClientRect())
    const under = (/** @type {number} */ px, /** @type {number} */ py) => lines.some((r) => px > r.left && px < r.right && py > r.top && py < r.bottom)
    return { disc: under(cx - reach, cy), menu: under(menu.left, menu.bottom), reach, left: Math.min(...lines.map((r) => r.left)), lines: lines.length }
  })
  const rest = await over()
  assert.ok(rest.reach > 60 && rest.lines > 5 && rest.left > 0, JSON.stringify(rest))
  assert.deepEqual([rest.disc, rest.menu], [false, false])
  step('they are not over the disc nor the menu')

  /** Where the mouse finds the words, and the case. */
  const WORDS = { x: width * 0.3, y: height / 2 }
  const CASE = await page.evaluate(() => {
    const { cds } = /** @type {any} */ (window)
    const { x, y } = cds.stage.discAt(cds.placed()[0])
    return { x: ((x + 1) / 2) * innerWidth, y: ((1 - y) / 2) * innerHeight }
  })
  /** @param {{ x: number, y: number }} from @param {number} dx @param {number} [dy] */
  const drag = async (from, dx, dy = 0) => {
    await page.mouse.move(from.x, from.y)
    await page.mouse.down()
    for (let i = 1; i <= 8; i++) await page.mouse.move(from.x + (dx * i) / 8, from.y + (dy * i) / 8)
    await wait(200) // it is let go still
    await page.mouse.up()
    await wait(300)
  }
  const read = () => page.evaluate(() => /** @type {any} */ (window).read())
  const turnTo = (/** @type {number} */ yaw) => page.evaluate((yaw) => {
    const { cds } = /** @type {any} */ (window)
    Object.assign(cds.state.chosen, { yaw, pitch: 0, dyaw: 0, dpitch: 0, kept: null }) // put there, and not turned by a hand that the buttons would stop
    cds.render()
  }, yaw)
  const yawNow = () => page.evaluate(() => /** @type {any} */ (window).cds.state.chosen.yaw)
  /** The words stand where they stood, whole. @param {string} when */
  const stay = async (when) => {
    const { stands, much, place } = await read()
    assert.deepEqual({ stands, much, place }, { stands: first.stands, much: 1, place: first.place }, when)
  }
  await drag(CASE, -120)
  assert.ok(Math.abs(await yawNow()) > 0.1, 'the case did not turn')
  await stay('dragged')
  const { disc } = await over()
  assert.equal(disc, false)
  const thrown = await page.evaluate(() => {
    const { cds } = /** @type {any} */ (window)
    cds.state.chosen.dyaw = 1.5
    cds.wake()
    return cds.state.chosen.yaw
  })
  await is(`Math.abs(window.cds.state.chosen.yaw - ${thrown}) > 0.2`)
  await stay('and as it goes on')
  for (const yaw of [-1.2, 0.5, 1.4, 2.5, Math.PI]) {
    await turnTo(yaw)
    await stay(`turned ${yaw}`)
  }
  await turnTo(0)
  step('a drag on the case turns it alone: they stay where they are, whole, whichever way it faces')

  await page.evaluate(() => {
    const w = /** @type {any} */ (window)
    w.sought = []
    w.cds.player.seek = async (/** @type {number} */ to) => void (w.sought.push(to), (w.at = to))
    /** How far they go up, in pixels, and what else there is that the mouse could have moved, chosen or framed. */
    w.look = () => {
      const c = w.cds.state.chosen
      return {
        up: -parseFloat(/** @type {HTMLElement} */ (document.querySelector('#lyrics > div')).style.translate.split(' ')[1] ?? '0'),
        rest: JSON.stringify([c.yaw, c.pitch, c.opening, w.cds.state.goal, w.cds.sound.level, w.sought.length]),
        letters: String(getSelection()).length,
        framed: [...document.querySelectorAll('#lyrics p')].filter((p) => getComputedStyle(p).outlineStyle !== 'none').length
      }
    }
  })
  const look = () => page.evaluate(() => /** @type {any} */ (window).look())
  // After WAIT the words go back to the song, also while a busy machine keeps this script from looking at where they were
  // left. So that wait begins only when it is what is looked at. How long it is, tools/lyrics-finger.mjs says.
  await page.evaluate((ms) => {
    const w = /** @type {any} */ (window)
    const { setTimeout: begin, clearTimeout: end } = w
    /** @type {(() => void) | null} */
    let kept = null
    let begun = 0
    let keeps = false
    w.setTimeout = (/** @type {() => void} */ f, /** @type {number} */ after, /** @type {any[]} */ ...rest) => {
      if (!keeps || after !== ms) return begin(f, after, ...rest)
      kept = f
      return -1
    }
    w.clearTimeout = (/** @type {number} */ id) => {
      if (id !== -1) return end(id)
      kept = null
      end(begun)
    }
    w.keepWaits = (/** @type {boolean} */ on) => {
      keeps = on
      if (!on && kept) begun = begin(kept, ms)
      kept = null
    }
  }, WAIT * 1000)
  const keepWaits = (/** @type {boolean} */ on) => page.evaluate((on) => void /** @type {any} */ (window).keepWaits(on), on)
  /** They have slid to their place: fingers take them from where they are seen. */
  const slid = () => is(`!document.querySelector('#lyrics > div').getAnimations().length`)
  /** What the mouse did on the words, and nothing else. @param {string} what @param {() => Promise<unknown>} act @param {(by: number) => boolean} right */
  async function moves(what, act, right) {
    const was = await look()
    await act()
    const now = await look()
    assert.ok(right(now.up - was.up), `${what}: they went ${now.up - was.up} pixels up`)
    assert.deepEqual({ ...now, up: 0 }, { up: 0, rest: was.rest, letters: 0, framed: 0 }, what)
  }
  const wheel = async (/** @type {number} */ deltaY, times = 1) => {
    await page.mouse.move(WORDS.x, WORDS.y)
    for (let i = 0; i < times; i++) await page.mouse.wheel({ deltaY })
    await wait(100)
  }
  /** The wheel goes to the end, and on: from there nothing moves, neither they nor what is behind. @param {string} what @param {number} way */
  async function toTheEnd(what, way) {
    await moves(what, () => wheel(way * 4000, 3), (by) => by * way > 0)
    await moves(`${what}, and on`, () => wheel(way * 240, 3), (by) => by === 0)
  }

  await keepWaits(true)
  await at(90)
  await is(`window.read()?.lit === ${JSON.stringify(LINES[29])}`)
  await slid()
  const sung = (await look()).up
  await moves('the wheel', () => wheel(120), (by) => by === 120)
  await slid()
  await moves('two fingers on a touchpad', () => wheel(7, 10), (by) => Math.abs(by - 70) <= 2)
  await moves('a drag', () => drag(WORDS, 20, 90), (by) => Math.abs(by + 90) <= 2)
  await at(99) // the song goes on, and they wait
  await wait(200)
  const waits = (await look()).up
  assert.ok(waits > sung + 80, `they did not stay where they were taken: ${sung}, ${waits}`)
  await keepWaits(false)
  await page.waitForFunction((up) => Math.abs(/** @type {any} */ (window).look().up - up) > 3, { timeout: (WAIT + 6) * 1000, polling: 50 }, waits)
  assert.equal((await read()).lit, LINES[32], 'they went back to another line')
  await keepWaits(true)
  await toTheEnd('up to the first line', -1)
  await toTheEnd('down to the last line', 1)
  await keepWaits(false)
  step('on them the wheel, a touchpad and a drag of the mouse move them and nothing else, also at their ends; they go back to the song by themselves')

  await page.keyboard.press('Escape') // nothing of them is chosen yet: it is the case that goes
  await is('!window.cds.state.chosen')
  await page.evaluate(() => void /** @type {any} */ (window).cds.choose(3))
  await is('window.read()?.lit')
  await page.keyboard.press('g')
  assert.equal((await look()).framed, 1, 'who goes by keys sees which line it is')
  // They slide to their place as the case comes out: the line is pressed once it is still, and is what is under the mouse.
  await page.waitForFunction(() => {
    const w = /** @type {any} */ (window)
    const p = [.../** @type {NodeListOf<HTMLElement>} */ (document.querySelectorAll('#lyrics p.seek-line'))].filter((p) => p.textContent && Number(p.style.opacity) > 0.3 && Number(p.style.opacity) < 0.95).at(-1)
    const r = /** @type {HTMLElement} */ (p).getBoundingClientRect()
    const [x, y] = [r.left + r.width / 2, r.top + r.height / 2]
    const was = w.line
    w.line = { x, y, says: p?.textContent }
    return JSON.stringify(was) === JSON.stringify(w.line) && p?.contains(document.elementFromPoint(x, y))
  }, { timeout: 25000, polling: 150 })
  const line = await page.evaluate(() => /** @type {any} */ (window).line)
  await page.mouse.click(line.x, line.y)
  await is('window.sought.length === 1')
  await is(`window.read()?.lit === ${JSON.stringify(line.says)}`)
  assert.deepEqual([(await look()).framed, (await look()).letters], [0, 0], 'a click leaves a frame, or letters chosen')
  step('a click plays from its line and leaves no frame; the frame is of the keys')

  await song('plain')
  await is(`window.read() && !window.read().lit`)
  const top = await page.evaluate(() => /** @type {any} */ (window).read().place)
  await wheel(240)
  await is(`window.read().place !== ${JSON.stringify(top)}`)
  await slid()
  await moves('a drag, without times', () => drag(WORDS, 20, 60), (by) => Math.abs(by + 60) <= 2)
  await page.keyboard.press('PageUp')
  await is(`window.read().place === ${JSON.stringify(top)}`)
  await toTheEnd('down to the last line, without times', 1)
  step('without times they are all read, and the wheel, the mouse and the keys move them')

  await turnTo(0)
  await song('none')
  await is('window.cds.state.chosen.reading === 0 && window.cds.state.chosen.words === 0')
  assert.deepEqual(await pose(), alone, 'without them the case is where it always was')
  assert.equal(await entry(), null)
  await song('timed')
  await is('window.read()')
  step('the next song has none: the case is as it always was; the one after has them: they are back')

  await page.keyboard.press('Enter') // the lid
  await is('window.cds.state.chosen.reading === 0 && window.cds.state.chosen.open === 1 && window.cds.state.chosen.words === 0')
  await page.keyboard.press('Enter')
  await is('window.read() && window.cds.state.chosen.open === 0')
  step('the lid opens where they were, and they are back when it shuts')

  await page.keyboard.press('Escape')
  await is('!window.cds.state.chosen && !document.querySelector("#lyrics").classList.contains("on")')
  await page.reload()
  await page.waitForFunction('window.cds?.shown()', { timeout: 60000 })
  await ready()
  await song('timed')
  await page.evaluate(() => void /** @type {any} */ (window).cds.choose(3))
  await is('window.read()')
  await page.keyboard.press('l')
  await is('window.cds.state.chosen.reading === 0 && window.cds.state.chosen.out === 1') // the words can be gone before the case has come all the way
  assert.deepEqual(await pose(), alone)
  assert.equal(await page.evaluate(() => localStorage.getItem('lyrics')), 'off')
  step('the choice is kept for another day, and hidden they leave the case as it was')

  await song('huge')
  const began = Date.now()
  await page.keyboard.press('l')
  await is('window.read()')
  step(`2000 lines of 400 letters are there ${Math.round((Date.now() - began) / 100) / 10} s later`)
} finally {
  await close()
}
process.exit()
