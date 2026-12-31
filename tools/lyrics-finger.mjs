// The lyrics under a finger, in a hidden browser as a telephone, with words made up here: a finger scrolls them and
// nothing else, timed ones stop following the song meanwhile, and go back after a while, or at once with two taps.
//
//   node tools/lyrics-finger.mjs [--gpu] [--shots] [--late 4600]
//
// With --late, so many milliseconds go by between a finger's leaving and the next look from here, as on a machine that stalls.
// It has to pass with 4600: the words go back after 4 s, so what must be tapped before that is sent with the finger's leaving.
import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { parseArgs } from 'node:util'
import { openPage } from './browser.mjs'
import { pretendCollection } from './pretend.mjs'
import { WAIT } from '../src/verses.js'

const { values } = parseArgs({ options: { gpu: { type: 'boolean' }, shots: { type: 'boolean' }, late: { type: 'string', default: '0' } } })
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
    // What a finger leaves is read as it leaves, and followed from here: a machine that stalls looks after the words went back.
    w.lifts = []
    /** Stops the page as it hears the next click. Its end is written down: that time is this tool's, and not the page's. */
    w.stopAtClick = () => addEventListener('click', () => {
      for (const until = performance.now() + 2000; performance.now() < until;);
      w.free = performance.now()
    }, { once: true })
    addEventListener('pointerup', (e) => {
      const from = performance.now()
      clearInterval(w.following)
      if (typeof w.next === 'number') w.at = w.next
      w.next = null
      const under = document.elementFromPoint(e.clientX, e.clientY)
      const lift = { ...w.read(), leaves: 0, line: under ? [...document.querySelectorAll('#lyrics p')].indexOf(under) : -1 }
      w.lifts.push(lift)
      w.cds.wake()
      w.following = setInterval(() => {
        if (Math.abs(w.read().up - lift.up) < 3) return
        lift.leaves = performance.now() - Math.max(from, w.free ?? 0)
        clearInterval(w.following)
      }, 20)
    }, true) // before the page does anything of it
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
    return { x: Math.round((r.left + r.right) / 2), y: Math.round((r.top + r.bottom) / 2), apart: r.top - seen[(seen.length >> 1) - 1].top }
  })
  const cdp = await page.createCDPSession()
  const lifts = () => page.evaluate(() => /** @type {any} */ (window).lifts)
  /**
   * Taps a point, each tap so many seconds after `start`. Press and release are sent together and say when they were given:
   * sent one after the other, a machine that stalls between them makes a long press of a tap, or the second tap another's.
   * @param {{ x: number, y: number }} point @param {number[]} afters @param {number} [start]
   */
  const tap = ({ x, y }, afters = [0], start = Date.now() / 1000) => Promise.all(afters.flatMap((after) => [
    cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', timestamp: start + after, touchPoints: [{ x, y }] }),
    cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', timestamp: start + after, touchPoints: [] })
  ]))
  /**
   * Moves them, and stays a moment before letting go, so that they are not thrown. What it left, as it left.
   * @param {number} dy @param {{ then?: number, taps?: number[] }} [how] `then`: where the song is from that moment on;
   * `taps`: taps that come with its end, each so many seconds after it. Sent apart, a machine that stalls would give them
   * once the words had gone back.
   */
  async function drag(dy, { then, taps = [] } = {}) {
    await page.evaluate((then) => void Object.assign(window, { next: then, lifts: [] }), then)
    const { x, y, apart } = await onWords()
    const finger = await page.touchscreen.touchStart(x, y)
    for (let i = 1; i <= 6; i++) await finger.move(x, y + (dy * i) / 6)
    await wait(300)
    await finger.move(x, y + dy + 1)
    // Lines are evenly apart: near where the finger began there is one again.
    const there = { x, y: y + ((dy + 1) % apart) }
    await Promise.all([finger.end(), tap(there, taps)])
    await wait(Number(values.late))
    return (await lifts())[0]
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

  // A button that makes room for the words leaves whole: its glass is drawn apart, and it must not stay behind, nor take a tap.
  const glassOf = () => page.evaluate(() => {
    const { cds } = /** @type {any} */ (window)
    const all = [.../** @type {NodeListOf<HTMLElement>} */ (document.querySelectorAll('#views, #media, #close-up, #fresh, #more, #surprise, #close-up:not(.of-left) > :is(#back, #row-menu)'))]
    const seen = all.filter((e) => e.getClientRects().length && Number(getComputedStyle(e).opacity) * Number(getComputedStyle(/** @type {Element} */ (e.parentElement)).opacity) > 0.004)
    return { drawn: cds.glass.draw(), seen: seen.length, dice: seen.some((e) => e.id === 'surprise'), taps: getComputedStyle(/** @type {Element} */ (document.getElementById('surprise'))).pointerEvents }
  })
  // It fades as it goes: looked at until it has left, however long this machine takes with that.
  const left = (/** @type {Awaited<ReturnType<typeof glassOf>>} */ g) => g.drawn === g.seen && !g.dice && g.taps === 'none'
  let glass = await glassOf()
  for (const end = performance.now() + 25000; !left(glass) && performance.now() < end; glass = await glassOf()) await wait(100)
  assert.deepEqual(glass, { drawn: glass.seen, seen: glass.seen, dice: false, taps: 'none' }, 'a button left its glass behind')
  step('the button that makes room for the words leaves with its glass, and takes no tap')

  // The song goes on to another line as the finger leaves.
  const moved = await drag(-150, { then: 38 })
  assert.ok(moved.up > sung.up + 90, `a finger did not move timed words: ${sung.up} to ${moved.up}`)
  assert.equal(moved.rest, sung.rest, 'dragging the words moved something else')
  assert.deepEqual(await sought(), [], 'dragging the words changed the song')
  step('a finger scrolls timed words, and moves neither the case, the shelf nor the song')
  await shot('dragged')

  await is('window.lifts[0].leaves > 0') // how long is by the page's own clock, below: a machine that stalls takes more
  const { leaves } = (await lifts())[0]
  assert.ok(leaves > WAIT * 1000 - 100, `they followed the song while being looked through, ${Math.round(leaves)} ms after the finger left`)
  const back = await still()
  assert.ok(back.up > sung.up && back.up < moved.up + 200, `back at ${back.up}`)
  step('they wait while looked through, and after a few seconds without a finger are with the song again')

  // The page stops once it has heard the first, for longer than there may be between two, and the second is given meanwhile.
  // On a slow machine both are given before it has heard the first click, and the second click comes after that stop.
  await page.evaluate(() => /** @type {any} */ (window).stopAtClick())
  const away = await drag(160, { taps: [0, 0.15] })
  assert.ok(away.up < back.up - 90, `down: ${back.up} to ${away.up}`)
  await is(`window.lifts.length === 3 && window.lifts[2].leaves > 0 && Math.abs(window.read().up - ${back.up}) < 3`) // how soon is measured below, by the page's own clock
  const tapped = (await lifts())[2]
  assert.ok(near(tapped.up, away.up), `they went back before the second tap: ${away.up} to ${tapped.up}`)
  assert.ok(tapped.leaves > 0 && tapped.leaves < WAIT * 500, `not at once: ${Math.round(tapped.leaves)} ms after the second tap`)
  await wait(600)
  assert.deepEqual(await sought(), [], 'two taps changed the song')
  step('two taps go back to the sung line at once, and the song goes on where it was')

  // The second was given in time, and the page that was busy hears it 200 ms after it is free: Android can be that late with it.
  await page.evaluate(() => {
    const w = /** @type {any} */ (window)
    w.stopAtClick()
    addEventListener('click', (e) => setTimeout(() => {
      for (const [what, after] of /** @type {const} */ ([['pointerdown', 150], ['pointerup', 200]])) {
        const second = new PointerEvent(what, { bubbles: true, pointerId: 98, pointerType: 'touch', clientX: e.clientX, clientY: e.clientY })
        Object.defineProperty(second, 'timeStamp', { value: e.timeStamp + after })
        e.target?.dispatchEvent(second)
      }
    }, 200), { once: true })
  })
  await drag(160, { taps: [0] })
  await is('window.lifts.length === 3')
  await wait(1000)
  assert.deepEqual(await sought(), [], 'a second tap that a busy page heard late was not waited for')
  step('a page that was busy waits for the second tap that is on its way')

  // Two taps that are not the two of one, given while the page is busy with the first: the second is a tap of its own.
  await page.evaluate(() => /** @type {any} */ (window).stopAtClick())
  await drag(-150, { taps: [0, 0.4] })
  await is('window.sought.length >= 1')
  const theirs = 2 + (await lifts())[1].line * 3
  assert.deepEqual(await sought(), [theirs], 'two taps far apart were taken for two of one')
  step('two taps given far apart are each their own, however late a busy page hears them')
  await page.evaluate(() => void (/** @type {any} */ (window).sought.length = 0))

  // As soon as the first is heard a second finger comes and Android takes it away: the tap after that is not the second of two.
  await page.evaluate(() => addEventListener('click', (e) => {
    for (const what of ['pointerdown', 'pointercancel']) {
      const second = new PointerEvent(what, { bubbles: true, pointerId: 99, pointerType: 'touch', clientX: e.clientX, clientY: e.clientY })
      // It says when it was given, as a real one does: a machine that stalls hears the first late, and this would seem another tap's.
      Object.defineProperty(second, 'timeStamp', { value: e.timeStamp + 50 })
      e.target?.dispatchEvent(second)
    }
  }, { once: true }))
  await drag(-150, { taps: [0, 0.4] })
  await is('window.sought.length === 1')
  assert.deepEqual(await sought(), [2 + (await lifts())[1].line * 3])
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
  const gone = await drag(-80)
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

  // Asked for in the menu, which held upright is a sheet over them, they are seen: the sheet goes.
  const inMenu = async () => {
    await page.evaluate(() => document.getElementById('more')?.click())
    await is('document.querySelector("#menu").open')
    await page.evaluate(() => /** @type {HTMLElement} */ (document.querySelector('#menu [data-act="lyrics"]')).click())
  }
  await inMenu()
  await is('window.cds.state.chosen.words === 0')
  assert.ok(await page.$('#menu[open]'), 'the menu went as the words were put away')
  await page.evaluate(() => /** @type {HTMLDialogElement} */ (document.getElementById('menu')).close())
  await inMenu()
  await is('window.read().on')
  assert.equal(await page.$('#menu[open]'), null, 'the menu stays over the words that were asked for in it')
  step('asked for in the menu of a phone held upright, the menu makes room for them')

  await song('none')
  await is('window.cds.state.chosen.reading === 0')
  assert.equal(await page.evaluate(() => document.elementFromPoint(180, 650)?.id), 'stage')
  step('a song with none leaves the screen to the case')
} finally {
  await close()
}
process.exit()
