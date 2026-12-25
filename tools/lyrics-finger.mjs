// The lyrics under a finger, in a hidden browser as a telephone, with words made up here: a finger scrolls them and
// nothing else, timed ones stop following the song meanwhile, and go back after a while, or at once with two taps.
//
//   node tools/lyrics-finger.mjs [--gpu] [--shots]
import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { parseArgs } from 'node:util'
import { openPage } from './browser.mjs'
import { pretendCollection } from './pretend.mjs'

const { values } = parseArgs({ options: { gpu: { type: 'boolean' }, shots: { type: 'boolean' } } })
const step = (/** @type {string} */ text) => console.log(`ok  ${text}`)
const wait = (/** @type {number} */ ms) => new Promise((resolve) => setTimeout(resolve, ms))
const LINES = Array.from({ length: 60 }, (_, i) => `A line made up for this, number ${i}`)
/** @type {Record<string, import('../server/library/lyrics.mjs').Lyrics | null>} */
const SONGS = { timed: { lines: LINES, times: LINES.map((_, i) => 2 + i * 3) }, plain: { lines: Array.from({ length: 2000 }, (_, i) => `Word upon word, line ${i}`), times: null }, none: null }
const PHONE = { width: 360, height: 800, deviceScaleFactor: 1, isMobile: true, hasTouch: true }

const { page, close } = await openPage({ ...PHONE, gpu: Boolean(values.gpu), query: 'light&sharp=0.2', collection: /** @type {any} */ ({ ...pretendCollection(12), lyrics: async (/** @type {string} */ id) => SONGS[id] }) })
try {
  await page.setViewport(PHONE)
  // Said here: some machines that run this ask for less movement, and then nothing thrown glides.
  const motion = (/** @type {'reduce' | 'no-preference'} */ value) => page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value }])
  await motion('no-preference')
  await page.reload()
  await page.waitForFunction('window.cds?.shown()', { timeout: 60000 })
  const is = (/** @type {string} */ what, ms = 25000) => page.waitForFunction(what, { timeout: ms })
  await page.evaluate(() => {
    const w = /** @type {any} */ (window)
    w.at = 0
    w.sought = []
    w.cds.player.position = () => ({ at: w.at, of: 200 })
    w.cds.player.seek = async (/** @type {number} */ to) => void (w.sought.push(to), (w.at = to))
    w.cds.freeze(false)
    /** How far the words have gone up, and what else must not move under a finger on them. */
    w.read = () => {
      const box = /** @type {HTMLElement} */ (document.querySelector('#lyrics'))
      const c = w.cds.state.chosen
      const placed = w.cds.placed()[0]
      return {
        up: -parseFloat(/** @type {HTMLElement} */ (box.firstElementChild).style.translate.split(' ')[1] ?? '0'),
        on: box.classList.contains('on') && c?.words === 1,
        rest: JSON.stringify([w.cds.state.goal, c?.album.id, c?.opening, c?.yaw, c?.pitch, w.cds.now.trackId, placed && [...placed.position.toArray(), ...placed.quaternion.toArray()].map((n) => Math.round(n * 1e3))])
      }
    }
  })
  const read = () => page.evaluate(() => /** @type {any} */ (window).read())
  const sought = () => page.evaluate(() => /** @type {any} */ (window).sought)
  const at = (/** @type {number} */ s) => page.evaluate((s) => void (/** @type {any} */ (window).at = s, /** @type {any} */ (window).cds.wake()), s)
  /** A song begins, as far as the page knows. @param {string} name */
  const song = (name) => page.evaluate(async (name) => {
    const { cds } = /** @type {any} */ (window)
    Object.assign(cds.now, { playing: true, albumId: cds.albums[3].id, trackId: name })
    await cds.lyrics.follow(name)
    cds.wake()
  }, name)
  async function shot(/** @type {string} */ name) {
    if (!values.shots) return
    await mkdir('shots', { recursive: true })
    await page.screenshot({ path: `shots/lyrics-finger-${name}.png` })
  }
  /** Waits until the words stay where they are. */
  async function still() {
    let last = NaN
    for (const end = performance.now() + 25000; performance.now() < end; await wait(250)) {
      const { up } = await read()
      if (up === last) return read()
      last = up
    }
    throw new Error('the words never stay')
  }
  /** Where a finger finds them: in the middle of the lines that are seen. */
  const onWords = () => page.evaluate(() => {
    const seen = [.../** @type {NodeListOf<HTMLElement>} */ (document.querySelectorAll('#lyrics p'))].filter((p) => Number(p.style.opacity) > 0.3).map((p) => p.getBoundingClientRect()).filter((r) => r.top > 0 && r.bottom < innerHeight)
    const r = seen[seen.length >> 1]
    return { x: Math.round((r.left + r.right) / 2), y: Math.round((r.top + r.bottom) / 2) }
  })
  /** Moves them, and stays a moment before letting go, so that they are not thrown. @param {number} dy */
  async function drag(dy) {
    const from = await onWords()
    const finger = await page.touchscreen.touchStart(from.x, from.y)
    for (let i = 1; i <= 6; i++) await finger.move(from.x, from.y + (dy * i) / 6)
    await wait(300)
    await finger.move(from.x, from.y + dy + 1)
    await finger.end()
  }
  const near = (/** @type {number} */ a, /** @type {number} */ b) => Math.abs(a - b) < 3

  await song('timed')
  await at(32)
  await page.evaluate(() => void /** @type {any} */ (window).cds.choose(3))
  await is('window.cds.state.chosen?.list && window.cds.state.since > 2')
  await page.evaluate(() => void /** @type {any} */ (window).cds.toggleLyrics())
  await is('window.read().on')
  await wait(1200)
  const sung = await still()
  await shot('sung')

  await drag(-150)
  const moved = await read()
  assert.ok(moved.up > sung.up + 90, `a finger did not move timed words: ${sung.up} to ${moved.up}`)
  assert.equal(moved.rest, sung.rest, 'dragging the words moved something else')
  assert.deepEqual(await sought(), [], 'dragging the words changed the song')
  step('a finger scrolls timed words, and moves neither the case, the shelf nor the song')
  await shot('dragged')

  await at(38)
  await wait(1500)
  assert.ok(near((await read()).up, moved.up), 'they followed the song while being looked through')
  await is(`Math.abs(window.read().up - ${moved.up}) > 30`, 9000)
  const back = await still()
  assert.ok(back.up > sung.up && back.up < moved.up + 200, `back at ${back.up}`)
  step('they wait while looked through, and after a few seconds without a finger are with the song again')

  const cdp = await page.createCDPSession()
  /** Two taps, sent together: one after the other, a slow machine puts more between them than a person does. */
  async function twoTaps(/** @type {{ x: number, y: number }} */ { x, y }) {
    const says = (/** @type {'touchStart' | 'touchEnd'} */ type) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] })
    await Promise.all([says('touchStart'), says('touchEnd'), says('touchStart'), says('touchEnd')])
  }

  await drag(160)
  const away = await read()
  assert.ok(away.up < back.up - 90, `down: ${back.up} to ${away.up}`)
  const twice = await onWords()
  const began = performance.now()
  await twoTaps(twice)
  await is(`Math.abs(window.read().up - ${back.up}) < 3`, 2500)
  assert.ok(performance.now() - began < 3500, 'not at once')
  await wait(600)
  assert.deepEqual(await sought(), [], 'two taps changed the song')
  step('two taps go back to the sung line at once, and the song goes on where it was')

  await drag(-150)
  const line = await onWords()
  const meant = await page.evaluate(({ x, y }) => [...document.querySelectorAll('#lyrics p')].indexOf(/** @type {Element} */ (document.elementFromPoint(x, y))), line)
  await page.touchscreen.tap(line.x, line.y)
  await is('window.sought.length === 1')
  assert.deepEqual(await sought(), [2 + meant * 3])
  step('a tap on a line goes to that moment, as before')

  // A screen that takes a finger and a mouse: what the finger did last does not eat the mouse's click.
  await drag(-60)
  const clicked = await onWords()
  await page.mouse.click(clicked.x, clicked.y)
  await is('window.sought.length === 2')
  step('after a finger has dragged them, a click of the mouse goes to its line all the same')

  await page.setViewport({ ...PHONE, width: 800, height: 360 })
  await wait(1500)
  await is('window.read().on')
  const aside = await still()
  await shot('landscape')
  await drag(-80)
  const gone = await read()
  assert.ok(gone.up > aside.up + 30, `beside the case: ${aside.up} to ${gone.up}`)
  assert.equal(gone.rest, aside.rest, 'dragging the words beside the case moved something else')
  step('on its side, with the words beside the case, the same')

  await page.setViewport(PHONE)
  await song('plain')
  await is('window.read().on && !document.querySelector("#lyrics p.seek-line")')
  const top = await still()
  // Thrown: with the times of its movements said, or a busy machine makes a slow finger of a fast one.
  async function fling() {
    const from = await onWords()
    const start = Date.now() / 1000
    const says = (/** @type {'touchStart' | 'touchMove' | 'touchEnd'} */ type, /** @type {number} */ after, up = 0) =>
      cdp.send('Input.dispatchTouchEvent', { type, timestamp: start + after, touchPoints: type === 'touchEnd' ? [] : [{ x: from.x, y: from.y - up }] })
    await Promise.all([says('touchStart', 0), ...[1, 2, 3, 4, 5, 6].map((i) => says('touchMove', i * 0.016, i * 33)), says('touchEnd', 0.11)])
  }
  await motion('reduce')
  await fling()
  const put = await still()
  assert.ok(put.up > top.up + 150 && put.up < top.up + 230, `asked to move less, ${top.up} to ${put.up}`)
  step('where less movement is asked for, they stay where the finger left them')
  await motion('no-preference')
  await fling()
  const thrown = await still()
  assert.ok(thrown.up > put.up + 350, `thrown from ${put.up}, they stopped at ${thrown.up}`)
  assert.equal(thrown.rest, top.rest)
  await wait(4600)
  assert.ok(near((await read()).up, thrown.up), 'words without times went back by themselves')
  step('two thousand lines without times scroll with a finger, go on when thrown, and stay where they are left')
  await shot('plain')

  await song('none')
  await is('window.cds.state.chosen.reading === 0')
  assert.equal(await page.evaluate(() => document.elementFromPoint(180, 650)?.id), 'stage')
  step('a song with none leaves the screen to the case')
} finally {
  await close()
}
process.exit()
