// The page of the Android app in a hidden browser, as on a telephone, with a made-up Android half: the same bridge,
// over a made-up collection, and a player that only counts the time. It goes from the first folder to the Back button.
//
//   node tools/android.mjs [--gpu] [--shots] [--discs 40]
import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { parseArgs } from 'node:util'
import { UPRIGHT } from '../src/layouts.js'
import { WORDS } from '../src/words.js'
import { aroundDisc, discNow } from './hand.mjs'
import { startTurn } from './android-turn.mjs'
import { FOLDER, openPhone } from './made-phone.mjs'
import { SEE } from './folders.mjs'

const { values } = parseArgs({ options: { gpu: { type: 'boolean' }, shots: { type: 'boolean' }, discs: { type: 'string', default: '40' } } })
const wait = (/** @type {number} */ ms) => new Promise((resolve) => setTimeout(resolve, ms))
const ok = (/** @type {string} */ text) => console.log(`ok  ${text}`)
const { page, phone, port, lookups, wrong, tellPage, close } = await openPhone({ gpu: values.gpu, discs: Number(values.discs) })

const state = () => page.evaluate(() => {
  const { cds } = /** @type {any} */ (window)
  const c = cds?.state.chosen
  return { goal: cds?.state.goal, out: Boolean(c), opening: Boolean(c?.opening), open: c?.open ?? 0, list: c?.list?.tracks.length ?? 0, zoom: cds?.zoom.toZ, language: document.documentElement.lang, menu: Boolean(document.querySelector('dialog[open]')) }
})
/** @param {(s: Awaited<ReturnType<typeof state>>) => boolean} good @param {string} what */
async function until(good, what, ms = 20000) {
  for (const end = performance.now() + ms; ; await wait(60)) {
    const s = await state().catch(() => null)
    if (s && good(s)) return s
    if (performance.now() > end) throw new Error(`${what}: still ${JSON.stringify(s)}`)
  }
}
const shown = (ms = 60000) => page.waitForFunction(() => /** @type {any} */ (window).cds?.shown(), { timeout: ms })
async function shot(/** @type {string} */ name) {
  if (!values.shots) return
  await mkdir('shots', { recursive: true })
  await page.screenshot({ path: `shots/android-${name}.png` })
}
/** Where the disc in front is. */
const front = () => page.evaluate(() => {
  const { cds } = /** @type {any} */ (window)
  const { x, y } = cds.stage.discAt(cds.placed()[Math.max(0, cds.slots().indexOf(Math.round(cds.state.goal)))])
  return { x: ((x + 1) / 2) * innerWidth, y: ((1 - y) / 2) * innerHeight }
})
/** The words on the page: where they are, how large, how far they went, and how the case is turned. */
const words = () => page.evaluate(() => {
  const box = /** @type {HTMLElement | null} */ (document.querySelector('#lyrics.on'))
  if (!box) return null
  const { left, right, top, bottom } = box.getBoundingClientRect()
  const roll = /** @type {HTMLElement} */ (box.firstElementChild)
  const lines = /** @type {HTMLElement[]} */ ([...roll.children])
  const { cds } = /** @type {any} */ (window)
  const { yaw, pitch } = cds.state.chosen
  let caseEnds = 0
  for (let y = 0; y < innerHeight; y += 4) if (cds.stage.pick(cds.placed(), innerWidth / 2, y) >= 0) caseEnds = y
  return { whole: left >= 0 && right <= innerWidth && lines.every((l) => l.scrollWidth <= l.clientWidth + 1), under: top >= caseEnds && bottom < innerHeight, middle: { x: (left + right) / 2, y: (top + bottom) / 2 }, letters: parseFloat(getComputedStyle(box).fontSize), up: parseFloat(roll.style.translate.split(' ')[1] ?? '0'), seen: Number(getComputedStyle(box).opacity), timed: Boolean(lines[0]?.classList.contains('seek-line')), turned: [yaw, pitch].join() }
})
/**
 * The buttons hide by themselves: a finger brings them first. They are asked to stay a minute: a hidden browser that
 * draws with the processor can take longer to tap than they stay by themselves, and the finger, or its click, then
 * goes to what is under them.
 */
async function pressPlay() {
  await page.evaluate(() => /** @type {any} */ (window).cds.hud.come(60000))
  await page.waitForFunction(() => !document.body.matches('.quiet, .coming'))
  await page.tap('#play')
}
const pressBack = () => tellPage({ event: 'back' })

try {
  // Every movement of a finger waits for a picture, and without a card one took up to three seconds.
  await page.goto(`http://127.0.0.1:${port}/${values.gpu ? '' : '?sharp=0.3'}`)
  await page.waitForSelector('#music[open]')
  assert.equal(await page.$eval('#music-begin', (e) => e.textContent), 'Choose the folder. Shelfworn finds what is in it: music, comics and books.')
  assert.deepEqual(await page.$$eval('#path, #browse, #quit', (all) => all.map((e) => e.getClientRects().length)), [0, 0, 0])
  assert.equal(await page.$eval('#online', (e) => /** @type {HTMLInputElement} */ (e).checked), false, 'lookups are on')
  await shot('first')
  await pressBack()
  await page.waitForFunction(() => document.querySelector('#music[open]'))
  assert.equal(phone.heard.at(-1), 'leave')
  ok('the first time it asks for a folder, with lookups off, and Back leaves')

  await page.tap('#choose')
  await page.waitForSelector(SEE, { timeout: 90000 })
  await page.tap('#done')
  await shown()
  assert.deepEqual(phone.kept, [FOLDER])
  assert.equal(await page.evaluate(() => /** @type {any} */ (window).cds.albums.length), Number(values.discs))
  await wait(1200)
  await shot('shelf')
  // The app's page has nothing of Android's over it: what is pressed has only to be in it.
  const inWay = await page.evaluate(() => ['#views', '#surprise', '#more'].filter((id) => {
    const r = /** @type {Element} */ (document.querySelector(id)).getBoundingClientRect()
    return r.top < 0 || r.bottom > innerHeight || r.left < 0 || r.right > innerWidth
  }))
  assert.deepEqual(inWay, [], 'out of the screen')
  const menuBox = await page.$eval('#more', (e) => { const r = e.getBoundingClientRect(); return { width: r.width, height: r.height } })
  assert.ok(menuBox.width >= 48 && menuBox.height >= 48, `the button of the menu is at least 48dp on phone (${JSON.stringify(menuBox)})`)
  assert.equal(await page.$eval('#tutorial', (e) => /** @type {HTMLElement} */ (e).hidden), false, 'first-run tutorial appears once discs load')
  await page.tap('#tutorial .tut-skip')
  await page.waitForFunction(() => /** @type {HTMLElement} */ (document.getElementById('tutorial')).hidden)
  ok(`${values.discs} discs of a chosen folder are on the shelf, tutorial skips cleanly, and the controls are all on the screen`)

  /** What says how to bring the controls, and whether they are there. */
  const hint = () => page.evaluate(() => {
    const e = /** @type {HTMLElement} */ (document.getElementById('hint'))
    const r = e.getBoundingClientRect()
    return { says: e.hidden || Number(getComputedStyle(e).opacity) < 0.5 ? '' : e.textContent, low: innerHeight - r.bottom, inside: r.left >= 0 && r.right <= innerWidth, bar: !document.body.matches('.quiet') }
  })
  await page.waitForFunction(() => document.body.matches('.quiet'), { timeout: 20000 })
  await wait(700)
  // It comes little by little, and a machine that stops for a moment is late with it.
  for (let i = 0; i < 25 && !(await hint()).says; i++) await wait(200)
  const told = await hint()
  assert.match(told.says ?? '', /bottom edge/, 'the first time nothing says how to bring the controls')
  assert.ok(told.inside && told.low >= 0, 'the line is out of the screen')
  await shot('hint')
  // It lies over the covers: it has the ground of a notice, and all of it is in sight on the narrowest telephone, in the longer of its words.
  const screen = /** @type {import('puppeteer-core').Viewport} */ (page.viewport())
  await page.setViewport({ ...screen, width: 320 })
  await wait(700)
  const narrow = await page.evaluate((longer) => {
    const e = /** @type {HTMLElement} */ (document.getElementById('hint'))
    const was = e.textContent
    e.textContent = longer
    const { backgroundColor, opacity } = getComputedStyle(e)
    const r = e.getBoundingClientRect()
    e.textContent = was
    // A colour with no fourth number covers all that is under it.
    const covers = Number(backgroundColor.match(/[\d.]+/g)?.[3] ?? 1)
    return { covers, opacity: Number(opacity), whole: r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight }
  }, WORDS.es.bring_controls)
  assert.ok(narrow.covers >= 0.9 && narrow.opacity > 0.95, `the line has no ground to be read on: ${JSON.stringify(narrow)}`)
  assert.ok(narrow.whole, 'the line does not fit 320 pixels')
  await shot('hint-narrow')
  await page.setViewport(screen)
  await wait(700)
  // A case under the finger, as there may be.
  const low = await page.evaluate(() => {
    const { cds } = /** @type {any} */ (window)
    const y = /** @type {HTMLElement} */ (document.getElementById('views')).getBoundingClientRect().top + 14
    return { x: Array.from({ length: 40 }, (_, i) => i * 10).find((x) => cds.stage.pick(cds.placed(), x, y) >= 0) ?? -1, y }
  })
  assert.ok(low.x >= 0, 'no case comes down to the bottom edge')
  await page.touchscreen.tap(low.x, low.y)
  await wait(500)
  assert.deepEqual(await hint().then(({ says, bar }) => ({ says, bar })), { says: '', bar: true })
  assert.equal((await state()).out, false, 'a tap on the bottom edge took a disc out')
  await page.waitForFunction(() => document.body.matches('.quiet'), { timeout: 20000 })
  await wait(700)
  assert.equal((await hint()).says, '', 'the line comes back')
  ok('the first time a line says how to bring the controls, a tap on the bottom edge does, and the line is gone')

  const from = await until((s) => Number.isInteger(s.goal), 'the shelf rests')
  const finger = await page.touchscreen.touchStart(360, 420)
  for (let x = 360; x > 40; x -= 20) {
    await finger.move(x, 420)
    await wait(8)
  }
  await wait(400) // it rests there, and the shelf with it
  const held = await state()
  assert.ok(held.goal > from.goal + 0.8, `under the finger it went from ${from.goal} to ${held.goal}`)
  await finger.end()
  const slow = await until((s) => Number.isInteger(s.goal), 'the shelf comes to rest')
  assert.ok(Math.abs(slow.goal - held.goal) <= 0.5, 'let go slowly, it does not fly')
  const flick = await page.touchscreen.touchStart(360, 420)
  for (let x = 360; x > 100; x -= 60) await flick.move(x, 420)
  await flick.end()
  await wait(500)
  const flown = await until((s) => Number.isInteger(s.goal), 'the thrown shelf comes to rest')
  // Drawn by the processor there are six pictures a second, too few to tell a throw from a push.
  assert.ok(flown.goal >= slow.goal + (values.gpu ? 3 : 1), `thrown from ${slow.goal}, it stopped at ${flown.goal}`)
  await wait(900)
  const [a, b] = [await page.touchscreen.touchStart(170, 420), await page.touchscreen.touchStart(220, 420)]
  for (let i = 1; i <= 12; i++) {
    await a.move(170 - i * 6, 420)
    await b.move(220 + i * 6, 420)
    await wait(16)
  }
  await a.end()
  await b.end()
  const close = await until((s) => s.zoom > 1.3, 'two fingers bring it closer')
  assert.ok(close.zoom <= 3.5, 'the phone pinch went past its stop')
  assert.equal(close.out, false, 'two fingers took a disc out')
  await pressBack()
  await until((s) => s.zoom === UPRIGHT, 'Back leaves the zoom')
  await wait(900)
  ok('one finger goes along the shelf and throws it, two bring it closer, and Back undoes it')

  const at = await front()
  await page.touchscreen.tap(at.x, at.y)
  await until((s) => s.out && s.list === 9, 'a tap takes a disc out')
  await wait(1300)
  await shot('out')
  // The buttons themselves animate while they fade. Count only the case.
  const buttonsGone = () => page.waitForFunction(() => {
    const { cds } = /** @type {any} */ (window)
    return !cds.hud.shown() && !cds.glass.changing()
  })
  const drawn = () => page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))))
  const swipe = async (/** @type {number} */ left, /** @type {number} */ y) => {
    const finger = await page.touchscreen.touchStart(left, y)
    for (let x = left + 20; x <= left + 160; x += 20) {
      await finger.move(x, y)
      await drawn()
    }
    await finger.end()
  }
  // Shut, it goes round with the finger.
  const turnCase = async (left = 118, y = 400) => {
    await page.evaluate(startTurn)
    await swipe(left, y)
    const turn = await page.evaluate(() => /** @type {any} */ (window).finishTurn())
    assert.ok(turn.rotation > 1 && turn.poses >= 7, `the case stopped following the finger: ${JSON.stringify(turn)}`)
    await drawn()
    return turn
  }
  await buttonsGone()
  let turn = await turnCase()
  // The page looks for new discs now and then, and its buttons draw for a moment: a turn that was all under that says nothing.
  for (let n = 0; turn.own < 4 && n < 4; n++) turn = await turnCase()
  assert.ok(turn.own >= 4 && turn.again <= 2, `the held case kept drawing: ${JSON.stringify(turn)}`)
  await page.touchscreen.tap(196, 400)
  await until((s) => s.open === 1, 'another opens it')
  // With it open they stay, and are still once they have come.
  await page.waitForFunction(() => { const { cds } = /** @type {any} */ (window); return cds.hud.shown() && !cds.glass.changing() })
  // Open, a finger across its lid moves nothing, and does nothing else.
  const lies = () => page.evaluate(() => { const { yaw, pitch, opening } = /** @type {any} */ (window).cds.state.chosen; return { yaw, pitch, opening } })
  await swipe(118, 511)
  await wait(300)
  assert.deepEqual([await lies(), phone.playing], [{ yaw: 0, pitch: 0, opening: true }, false], 'a finger across the open case moved it, shut it or played')
  await pressPlay()
  await until(() => phone.playing && phone.artwork?.length > 100, 'it plays')
  if (phone.songs.length !== 9) {
    const listed = await page.evaluate(() => /** @type {any} */ (window).cds.state.chosen.list.tracks)
    console.error({ listed, sent: phone.songs.map((t) => t.title) })
  }
  assert.equal(phone.songs.length, 9)
  assert.equal(phone.songs[0].path.startsWith(FOLDER), true)
  await wait(1200)
  await shot('playing')
  assert.ok(await page.evaluate(() => document.querySelector('#play')?.getAttribute('aria-label') === 'Pause'))
  ok('a tap takes a disc out, another opens it, and it plays its nine songs with its cover')

  await pressPlay()
  await until(() => !phone.playing, 'it pauses')
  await pressPlay()
  await until(() => phone.playing, 'it goes on')
  phone.move({ index: 3, at: 0 })
  await page.waitForFunction(() => /** @type {any} */ (window).cds.state.chosen.list.lit[0].row === 3)
  ok('pause, go on, and the song Android went to by itself is the one marked')

  // The disc itself, which the finger that holds it turns. Each place is given the time to be drawn: the page hears of one for each picture.
  await until(() => phone.reached, 'the app knows that the disc can be reached')
  // Whatever the system this runs on asks for: with less motion there is no tick.
  await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'no-preference' }])
  await page.evaluate(() => {
    const w = /** @type {any} */ (window)
    w.ticks = []
    navigator.vibrate = (/** @type {any} */ ms) => Boolean(w.ticks.push(ms))
  })
  const { round, beside } = await aroundDisc(page)
  const before = await discNow(page)
  const sum = () => phone.turns.reduce((a, b) => a + b, 0)
  const dj = await page.touchscreen.touchStart(round[0].x, round[0].y)
  await until(() => phone.held, 'the finger holds the disc')
  for (const { x, y } of round.slice(1)) {
    await dj.move(x, y)
    await drawn()
  }
  await until(() => Math.abs(sum() - 1.8) < 0.04, 'one turn is 1.8 seconds')
  for (const { x, y } of round.slice(12, -1).toReversed()) {
    await dj.move(x, y)
    await drawn()
  }
  await until(() => Math.abs(sum() - 0.9) < 0.04, 'and half a turn back is half of it')
  assert.deepEqual(await page.evaluate(() => /** @type {any} */ (window).ticks), [8], 'the finger feels once that it turned back')
  const turned = await discNow(page)
  assert.ok(turned.scratching && turned.yaw === before.yaw, JSON.stringify(turned))
  assert.ok(Math.cos(turned.spin - before.spin) < -0.9 || Math.abs(turned.at - before.at) > 0.5, 'the picture does not follow')
  // Another finger comes: nobody holds the disc any more, and the two bring it all closer.
  const other = await page.touchscreen.touchStart(beside.x, beside.y)
  await until(() => !phone.held, 'two fingers let the disc go')
  const grabs = phone.heard.filter((o) => o === 'grab').length
  for (let i = 1; i <= 8; i++) {
    await other.move(beside.x, beside.y + (beside.y < round[12].y ? -6 : 6) * i)
    await drawn()
  }
  await other.end()
  await dj.end()
  await until((s) => s.zoom !== 1, 'two fingers zoom over the disc')
  assert.ok(phone.playing)
  // Bigger, one finger beside the disc moves the picture and not the case, nor the disc. At normal size it is in the middle again.
  await wait(600)
  const framed = () => page.evaluate(() => { const { zoom, state: { chosen: c } } = /** @type {any} */ (window).cds; return { x: zoom.toX, y: zoom.toY, case: [c.yaw, c.pitch, c.opening] } })
  const grip = await page.evaluate(() => {
    const { stage, placed } = /** @type {any} */ (window).cds
    for (let y = innerHeight * 0.2; y < innerHeight * 0.75; y += 8) for (let x = 60; x < innerWidth - 60; x += 8) if (stage.pick(placed(), x, y) === 0 && !stage.onDisc(placed()[0], x, y)) return { x, y }
    throw new Error('there is only disc')
  })
  const was = await framed()
  const [across, down] = [was.x > 0 ? -40 : 40, was.y > 0 ? 40 : -40] // towards the middle, where there is room
  const pan = await page.touchscreen.touchStart(grip.x, grip.y)
  for (let i = 1; i <= 8; i++) {
    await pan.move(grip.x + (across * i) / 8, grip.y + (down * i) / 8)
    await drawn()
  }
  await pan.end()
  const gone = await framed()
  assert.ok(Math.hypot(gone.x - was.x, gone.y - was.y) > 0.05, `the picture did not go with the finger: ${JSON.stringify([was, gone])}`)
  assert.deepEqual([gone.case, phone.heard.filter((o) => o === 'grab').length], [[0, 0, true], grabs])
  await pressBack()
  await until((s) => s.zoom === 1 && s.opening, 'Back leaves the zoom')
  assert.deepEqual(await framed(), { x: 0, y: 0, case: [0, 0, true] })
  await wait(900)
  const rests = await discNow(page)
  const aside2 = await page.touchscreen.touchStart(beside.x, beside.y)
  for (let i = 1; i <= 8; i++) {
    await aside2.move(beside.x + i * 8, beside.y)
    await drawn()
  }
  assert.equal((await discNow(page)).yaw, rests.yaw, 'a finger beside the disc turned the open case')
  await aside2.end()
  assert.equal(phone.heard.filter((o) => o === 'grab').length, grabs, 'the case took the disc with it')
  // It is close to the start of the song, and is turned back over it: the one before, under the same finger.
  await wait(900)
  const place = await aroundDisc(page)
  const song = phone.index
  const over = await page.touchscreen.touchStart(place.round[12].x, place.round[12].y)
  await until(() => phone.held, 'the finger holds it again')
  phone.at = 0.3
  const start = await discNow(page)
  for (const { x, y } of place.round.slice(4, 12).toReversed()) {
    await over.move(x, y)
    await drawn()
  }
  await until(() => phone.index === song - 1, 'the song before')
  await page.waitForFunction((id) => /** @type {any} */ (window).cds.now.trackId === id, {}, phone.songs[song - 1].id)
  await wait(300)
  const there = await discNow(page)
  assert.ok(phone.held && there.scratching && Math.abs(there.at - phone.at) < 0.05, `the page has it at ${there.at}, and it is at ${phone.at}`)
  assert.ok(Math.cos(there.spin - start.spin + (8 / 24) * 2 * Math.PI) > 0.98, `the picture jumped between songs, from ${start.spin} to ${there.spin}`)
  await over.end()
  await until(() => !phone.held, 'it is let go in the song before')
  phone.move({ index: song, at: 0 })
  await wait(900)
  await shot('turned')
  ok('a finger turns the disc that plays, 1.8 seconds each turn, over to the song before it, and feels it turn back; beside it the case turns, and two fingers zoom')

  // A tap as a thumb gives it: it rolls a little, and takes its time.
  const cdp = await page.createCDPSession()
  for (const plays of [false, true]) {
    const { round: on } = await aroundDisc(page)
    // With its own times: here a picture may take longer than all of it.
    const began = Date.now() / 1000
    const says = (/** @type {'touchStart' | 'touchMove' | 'touchEnd'} */ type, /** @type {number} */ after, by = 0) =>
      cdp.send('Input.dispatchTouchEvent', { type, timestamp: began + after, touchPoints: type === 'touchEnd' ? [] : [{ x: on[6].x + by, y: on[6].y + by }] })
    await Promise.all([says('touchStart', 0), says('touchMove', 0.09, 3), says('touchEnd', 0.18)])
    await until(() => phone.playing === plays, `a tap on the disc ${plays ? 'plays it again' : 'pauses it'}`)
    await page.waitForFunction((p) => /** @type {any} */ (window).cds.now.playing === p, {}, plays)
  }
  await wait(900)
  assert.equal(await page.$eval('#waits', (e) => e.classList.contains('on')), false, 'it sounds, and the page says that it is opening')
  ok('a tap on the disc pauses it, and another one plays it, and nothing says that it is on its way')

  // The place in the song is in the bar, and a finger takes it there.
  await page.touchscreen.tap(8, 700)
  await page.evaluate(() => /** @type {any} */ (window).cds.hud.come(20000))
  await wait(400)
  const line = await page.$eval('#place', (e) => { const r = e.getBoundingClientRect(); return { left: r.left + 12, width: r.width - 24, y: r.top + r.height / 2 } })
  const thumb = await page.touchscreen.touchStart(line.left + line.width * 0.2, line.y)
  for (let i = 1; i <= 8; i++) await thumb.move(line.left + line.width * (0.2 + (0.3 * i) / 8), line.y)
  await thumb.end()
  await until(() => phone.heard.includes('seek'), 'the bar takes the song')
  assert.ok(phone.place() > 75 && phone.place() < 105, `it went to ${phone.place()}`)
  assert.equal(await page.$eval('#loud', (e) => e.getClientRects().length), 0, 'the volume is for the buttons of the telephone, and not in the bar')
  ok(`the bar takes the song to ${Math.round(phone.place())} of 180 seconds`)

  phone.move({ index: 0, at: 9 })
  await pressBack()
  await until((s) => s.out && !s.opening && s.open < 0.02, 'the lid shuts')
  /**
   * The words of the song that sounds, with their times or without. They are read from its files a piece after another,
   * which on a runner short of processor has taken 19 s, and more than 34 s.
   * @param {boolean | null} [timed] null for either
   */
  const wordsCame = (timed = null) => page.waitForFunction((t) => {
    const came = /** @type {any} */ (window).cds.lyrics.now()
    return came && (t === null || Boolean(came.times) === t)
  }, { timeout: 60000 }, timed)
  const pressWords = async () => {
    // The menu shows the button when the words have come: before that a person has nothing to press.
    await wordsCame()
    await page.evaluate(() => /** @type {HTMLElement} */ ([...document.querySelectorAll('#menu .wide')].find((e) => e.textContent === 'Lyrics')).click())
  }
  await pressWords()
  /** @param {boolean} timed */
  const read = async (timed) => {
    for (const end = performance.now() + 15000; ; await wait(60)) {
      const w = await words()
      if (w && w.timed === timed && w.seen > 0.95) return w
      assert.ok(performance.now() < end, `the words are not there: ${JSON.stringify(w)}`)
    }
  }
  const sung = await read(true)
  await wait(700)
  await shot('words-timed')
  assert.ok(sung.whole && sung.under && sung.letters >= 17, JSON.stringify(sung))
  phone.move({ index: 1, at: 1 })
  await wordsCame(false)
  const still = await read(false)
  await wait(700)
  await shot('words')
  assert.ok(still.whole && still.under && still.letters >= 17, JSON.stringify(still))
  const reader = await page.touchscreen.touchStart(still.middle.x, still.middle.y + 90)
  for (let i = 1; i <= 8; i++) await reader.move(still.middle.x, still.middle.y + 90 - i * 25)
  await reader.end()
  await wait(500)
  const moved = await read(false)
  await shot('words-moved')
  assert.ok(moved.up < still.up - 120, `they went from ${still.up} to ${moved.up}`)
  assert.equal(moved.turned, still.turned, 'reading turned the case')
  await pressWords()
  ok('the words are under the case and read whole, those of the song by itself and the others with a finger, which does not turn it')

  const album = phone.albumId
  await page.reload()
  // Now a disc turns while the covers are made, and each goes to the card a part with each picture drawn: a hidden
  // browser that draws with the processor has three or four a second, and has been seen to take 76 s.
  await shown(180000)
  await page.waitForFunction((id) => /** @type {any} */ (window).cds.now?.albumId === id || document.title, {}, album)
  assert.ok(phone.playing)
  ok('the page starts again and the music goes on')

  await page.evaluate(() => /** @type {any} */ (window).cds.show('shelf'))
  await wait(900)
  const again = await front()
  await page.touchscreen.tap(again.x, again.y)
  await until((s) => s.out && s.list > 0, 'out again')
  await wait(1200)
  await page.evaluate(() => /** @type {any} */ (window).cds.toggleLid())
  await until((s) => s.open > 0.98, 'open again')
  await pressBack()
  await until((s) => s.out && !s.opening, 'Back shuts the lid')
  await pressBack()
  await until((s) => !s.out, 'Back puts it on the shelf')
  await wait(600)
  const orders = phone.heard.length
  await pressBack()
  await until(() => phone.heard.slice(orders).includes('leave'), 'Back leaves')
  ok('Back: shuts the lid, puts the disc back, and leaves')

  /** All five views at once on the narrowest telephone, and tall enough for a finger. */
  const viewsFit = () => page.evaluate(() => [.../** @type {NodeListOf<HTMLElement>} */ (document.querySelectorAll('#views button'))].map((b) => b.getBoundingClientRect()).every((r) => r.left >= 12 && r.right <= innerWidth - 12 && r.height >= 48 && r.width >= 44))
  await page.setViewport({ width: 360, height: 800, deviceScaleFactor: 2, isMobile: true, hasTouch: true })
  await wait(600)
  for (const language of ['es', 'en']) {
    await page.evaluate((key) => /** @type {HTMLElement} */ (document.querySelector(`#settings [data-set=language] [data-key="${key}"]`)).click(), language)
    await until((s) => s.language === language, language)
    await page.evaluate(() => /** @type {any} */ (window).cds.hud.come())
    await wait(500)
    await shot(`narrow-${language}`)
    assert.ok(await viewsFit(), `the five views do not fit in ${language}`)
    assert.doesNotMatch(await page.evaluate(() => [...document.querySelectorAll('dialog')].map((d) => d.textContent).join(' ')), /\b(this|your|the|esta|tu|la) PC\b/, 'it speaks of a PC')
  }
  ok('at 360 across the five views fit, in both languages, and nothing speaks of a PC')

  await page.setViewport({ width: 851, height: 393, deviceScaleFactor: values.gpu ? 2.75 : 1, isMobile: true, hasTouch: true })
  await wait(1500)
  await shown()
  await shot('landscape')
  const aside = await front()
  await page.touchscreen.tap(aside.x, aside.y)
  await until((s) => s.out && s.list > 0, 'out, on its side')
  await wait(1200)
  await shot('landscape-out')
  // On its side the controls can overlap the case even at rest. It is turned while they are visible.
  await page.evaluate(() => /** @type {any} */ (window).cds.hud.come(10000))
  await wait(600)
  await turnCase(345, 170)
  await page.evaluate(() => /** @type {any} */ (window).cds.toggleLid())
  await until((s) => s.open > 0.98, 'open, on its side')
  await wait(600)
  await shot('landscape-open')
  await pressWords()
  await wait(1600)
  await shot('landscape-words')
  await pressWords()
  // The words shut the lid: it is opened again for Back to shut it.
  await page.evaluate(() => /** @type {any} */ (window).cds.toggleLid())
  await until((s) => s.open > 0.98, 'open again, on its side')
  await pressBack()
  await until((s) => !s.opening, 'Back shuts it, on its side')
  await wait(600)
  assert.ok((await state()).out, 'one Back did more than shut it, on its side')
  await pressBack()
  await until((s) => !s.out, 'and puts it back')
  await wait(600)
  await page.evaluate(() => /** @type {any} */ (document.getElementById('more')).click())
  await until((s) => s.menu, 'the menu')
  await wait(400)
  await shot('menu')
  const mobileGlass = await page.$eval('#menu', (e) => getComputedStyle(e).backdropFilter)
  assert.equal(mobileGlass, 'none', 'Android menu uses flat smoked glass with no live blur')
  await page.tap('#menu .settings-row')
  await page.waitForSelector('#settings.listed[open]')
  await wait(400)
  await shot('settings')
  await page.tap('#settings [data-section=general]')
  await wait(300)
  await page.tap('#settings [data-set=language] [data-key="es"]')
  await until((s) => s.language === 'es', 'in Spanish')
  await pressBack()
  await page.waitForSelector('#settings.listed[open]')
  // The whole screen is asked of Android, which a WebView cannot do by itself.
  await page.tap('#settings [data-section=appearance]')
  await wait(300)
  await page.$eval('#settings [data-set=full]', (e) => e.scrollIntoView({ block: 'center' }))
  for (const on of [true, false]) {
    await page.tap('#settings [data-set=full]')
    await until(() => phone.full === on, `the whole screen, ${on ? 'asked for' : 'given back'}`)
    assert.equal(await page.$eval('#settings [data-set=full]', (e) => (e.matches('[aria-checked]') ? e : e.querySelector('[aria-checked]'))?.getAttribute('aria-checked')), String(on), 'the switch says how it is')
  }
  await pressBack()
  await page.waitForSelector('#settings.listed[open]')
  await page.tap('#settings [data-section=controls]')
  assert.match(await page.$eval('#settings .set-own.gestures', (e) => e.textContent ?? ''), /Dos dedos/)
  await pressBack()
  await page.tap('#settings [data-section=about]')
  await wait(300)
  await page.tap('#settings .licences')
  await page.waitForSelector('#licences[open]')
  await pressBack()
  await page.waitForFunction(() => !document.querySelector('#licences[open]') && document.querySelector('#settings[open]:not(.listed)'))
  await page.tap('#settings [data-set=github]')
  await until(() => phone.opened.length === 1, 'a page outside')
  await pressBack()
  await page.waitForSelector('#settings.listed[open]')
  await pressBack()
  await page.waitForFunction(() => !document.querySelector('dialog[open]'))
  // Check 320 px portrait width with long Spanish strings: zero horizontal overflow inside #menu.
  await page.setViewport({ width: 320, height: 640, deviceScaleFactor: 2, isMobile: true, hasTouch: true })
  await wait(300)
  await page.evaluate(() => /** @type {any} */ (document.getElementById('more')).click())
  await until((s) => s.menu, 'menu at 320px')
  const overflow = await page.$eval('#menu', (e) => {
    const box = e.getBoundingClientRect()
    const pages = /** @type {HTMLElement} */ (e.querySelector('.menu-pages'))
    return { panel: e.scrollWidth - e.clientWidth, pages: pages.scrollWidth - pages.clientWidth, right: box.right - innerWidth }
  })
  assert.ok(overflow.panel <= 1 && overflow.pages <= 1 && overflow.right <= 1, `320px overflow: ${JSON.stringify(overflow)}`)
  await pressBack()
  await until((s) => !s.menu, 'Back closes 320px menu')
  ok('on its side, at 320px in Spanish, the menu, both languages, and a page outside goes to the browser')

  assert.deepEqual(lookups, [], 'it looked something up')
  assert.deepEqual(wrong, [], 'the page complained')
  ok('nothing was looked up on the internet, and the page had nothing to complain of')

  // With lookups on and nobody to reach, it waits, and Android's word that there is a connection sets it going at once.
  await page.evaluate(() => {
    /** @type {HTMLElement} */ (document.querySelector('#settings [data-set=folders]')).click()
  })
  await page.waitForSelector('#music[open] #online')
  await page.evaluate(() => /** @type {HTMLElement} */ (document.getElementById('online')).click())
  await page.waitForFunction(() => document.getElementById('asking')?.textContent?.startsWith('Sin conexión'), { timeout: 15000 })
  // The library's clock is stopped, so no rest of its own ends: only Android's word can set it going, however slow the machine is.
  const keeper = page.workers().find((worker) => new URL(worker.url()).pathname === '/library.js')
  assert.ok(keeper, 'the library has no worker')
  await keeper.evaluate(() => {
    const now = Date.now()
    Date.now = () => now
  })
  const quiet = async () => {
    for (let last = -1; last !== lookups.length; await wait(3000)) last = lookups.length
    return lookups.length
  }
  const tries = await quiet()
  assert.ok(tries > 0, 'it did not try')
  await tellPage({ event: 'connected' })
  const saidAt = performance.now()
  while (lookups.length === tries && performance.now() - saidAt < 30000) await wait(20)
  assert.ok(lookups.length > tries, 'it kept resting with a connection')
  ok(`lookups wait for a connection (${tries} tries) and go on once Android says there is one, ${Math.round(performance.now() - saidAt)} ms later here`)
} catch (error) {
  await shot('failed')
  console.error({ wrong, last: phone.heard.slice(-8) })
  throw error
} finally {
  await close()
}
process.exit()
