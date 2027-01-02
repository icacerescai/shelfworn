// Uses the page the way a person does, mouse and keys, in a hidden browser with a pretend B-Side.
//
//   node tools/try.mjs [--gpu] [--shots]
//
// With --shots it leaves pictures of each step in shots/try-*.png. Nothing sounds. Without the card the picture is drawn
// small, and nothing is given a time: each step waits until what is seen stands still.
import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { parseArgs } from 'node:util'
import { openPage } from './browser.mjs'

const { values } = parseArgs({ options: { gpu: { type: 'boolean' }, shots: { type: 'boolean' } } })
const player = { state: 'stopped', albumId: /** @type {string | null} */ (null), trackId: /** @type {string | null} */ (null) }
/** @type {any[]} */
const calls = []
const ask = async (/** @type {any} */ { tool, args }) => {
  if (tool !== 'now_playing') calls.push({ tool, ...args })
  if (tool === 'play') Object.assign(player, { state: 'playing', albumId: args.albumId, trackId: args.trackId ?? null })
  if (tool === 'control') player.state = args.action === 'pause' ? 'paused' : 'playing'
  return { status: 200, body: { data: /** @type {any} */ ({ ...player }) } }
}
const [width, height] = [1302, 882]
await mkdir('shots', { recursive: true })
const { page, close } = await openPage({ width, height, gpu: Boolean(values.gpu), ask, output: 'aimp', query: values.gpu ? 'n=24' : 'n=24&sharp=0.15' })
const wait = (/** @type {number} */ ms) => new Promise((resolve) => setTimeout(resolve, ms))
const look = () => page.evaluate(() => {
  const { state, now, discOf } = /** @type {any} */ (window).cds
  const c = state.chosen
  return { view: state.view, goal: state.goal, scroll: state.scroll, now: { ...now }, chosen: c && { id: c.album.id, open: c.open, yaw: c.yaw, pitch: c.pitch, ...discOf(c.album.id) } }
})
const picture = async (/** @type {string} */ name) => void (values.shots && await page.screenshot({ path: `shots/try-${name}.png` }))
/** Asks until it is so, and gives the last answer. @template T @param {() => Promise<T>} what @param {(now: T) => unknown} good @param {string} name @returns {Promise<T>} */
async function until(what, good, name, ms = 40000) {
  for (const end = performance.now() + ms; ; await wait(40)) {
    const now = await what()
    if (good(now)) return now
    if (performance.now() > end) throw new Error(`${name}: still ${JSON.stringify(now)}`)
  }
}
/** Presses a view's button as a hand does: it goes to where the button is, which comes as it moves, and stays while the mouse is on it. @param {string} view */
async function choose(view) {
  const { x, y } = await page.evaluate((view) => {
    const box = /** @type {Element} */ (document.querySelector(`[data-view=${view}]`)).getBoundingClientRect()
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 }
  }, view)
  await until(async () => {
    await page.mouse.move(x, y - 60)
    await page.mouse.move(x, y, { steps: 3 })
    return page.evaluate((view, x, y) => document.querySelector(`[data-view=${view}]:hover`)?.contains(document.elementFromPoint(x, y)) ?? false, view, x, y)
  }, (on) => on, `the mouse does not get to the button of ${view}`)
  await page.mouse.down()
  await page.mouse.up()
}
/** Until nothing of what is seen moves, but for a disc that turns: two pictures alike, or none asked for. */
async function rest() {
  await wait(260) // the shelf settles 180 ms after the hand
  let [seen, drawn, since] = ['', 0, 0]
  await until(() => page.evaluate(() => {
    const { state, zoom, placed } = /** @type {any} */ (window).cds
    const c = state.chosen
    const there = state.scroll === state.goal && !state.side && !state.then && zoom.z === zoom.toZ && zoom.x === zoom.toX && zoom.y === zoom.toY && (!c || c.open === Number(c.opening))
    return { there, drawn: /** @type {any} */ (window).drawn, seen: JSON.stringify([state.view, state.scroll, zoom, c && [c.open, c.yaw, c.pitch], placed().map((/** @type {any} */ p) => [p.position, p.quaternion])]) }
  }), (now) => {
    if (!now.there || now.seen !== seen) [seen, drawn, since] = [now.seen, now.drawn, performance.now()]
    return now.there && (now.drawn >= drawn + 2 || performance.now() > since + 800)
  }, 'it does not come to rest')
}
const began = performance.now()
const step = (/** @type {string} */ text) => console.log(`ok  ${((performance.now() - began) / 1000).toFixed(0)} s  ${text}`)
try {
  await page.evaluate(() => {
    const { cds } = /** @type {any} */ (window)
    const { draw } = cds.stage
    Object.assign(window, { drawn: 0 })
    cds.stage.draw = (/** @type {any[]} */ ...args) => (/** @type {any} */ (window).drawn++, draw(...args))
    cds.freeze(false)
  })
  await page.waitForFunction(() => /** @type {any} */ (window).cds.ready(), { timeout: 30000 })
  await rest()

  for (const view of ['wave', 'shelf', 'crate', 'floor', 'skewed']) {
    await choose(view)
    await wait(260)
    await picture(`to-${view}`)
    await rest()
    assert.equal((await look()).view, view)
  }
  step('the buttons change the view')
  await page.keyboard.press('3')
  await wait(200)
  await page.keyboard.press('2')
  await wait(150)
  await page.keyboard.press('4')
  await rest()
  assert.equal((await look()).view, 'crate')
  step('a change of mind half way ends in the last view asked for')

  await page.mouse.move(width / 2, height / 2)
  await page.mouse.wheel({ deltaY: 100 })
  await rest()
  let s = await look()
  assert.equal(s.goal, 1)
  assert.equal(s.scroll, 1)
  await page.keyboard.press('ArrowLeft')
  await rest()
  assert.equal((await look()).scroll, 0)
  step('the wheel and the arrows move one case and settle on it')

  await page.mouse.click(width / 2, height / 2)
  await rest()
  s = await look()
  assert.ok(s.chosen, 'a click brings the case close')
  await page.mouse.click(width / 2, height / 2)
  await rest()
  s = await look()
  assert.equal(s.chosen.open, 1)
  step('a click brings a case close, another opens it')
  assert.equal(s.chosen.whirl, 0)

  await page.mouse.click(width * 0.665, height * 0.42) // the disc itself
  const starting = (await until(look, (s) => s.chosen.whirl > 0, 'it does not start')).chosen.whirl
  let fastest = 0
  const going = (await until(look, (s) => {
    const same = s.chosen.whirl > 1 && s.chosen.whirl === fastest
    fastest = s.chosen.whirl
    return same
  }, 'it does not come to its speed')).chosen
  assert.deepEqual(calls, [{ tool: 'play', albumId: going.id }])
  assert.ok(starting > 0 && starting < 0.9 * going.whirl, `it starts gently: ${starting} then ${going.whirl}`)
  assert.equal(await page.$eval('#play', (e) => e.getAttribute('aria-label')), 'Pause')
  await picture('playing')
  step('playing asks B-Side for that album and the disc gathers speed')

  // Where the third line of the list lies on the page, found the way a hand would: by what is under it.
  const third = await page.evaluate(() => {
    const { stage, state, placed } = /** @type {any} */ (window).cds
    const { rows } = state.chosen.list.layout
    for (let y = 200; y < 700; y += 3) for (let x = 250; x < 640; x += 5) {
      const at = stage.onList(placed()[0], x, y)
      if (at && Math.abs(at.x - rows[2].x - 0.9) < 0.15 && Math.abs(at.y - rows[2].y - rows[2].height / 2) < 0.12) return { x, y, id: state.chosen.list.tracks[2].id }
    }
    throw new Error('the list is nowhere')
  })
  await page.mouse.move(third.x, third.y)
  await until(() => page.evaluate(() => /** @type {any} */ (window).cds.state.chosen.list.over), (over) => over === 2, 'the third line is not under the mouse')
  await page.mouse.click(third.x, third.y)
  await rest()
  assert.deepEqual(calls.at(-1), { tool: 'play', albumId: going.id, trackId: third.id })
  await until(() => page.evaluate(() => ({ .../** @type {any} */ (window).cds.state.chosen.list.lit[0] })), (lit) => lit.row === 2 && lit.amount > 0.9, 'its line does not light up')
  assert.equal((await look()).chosen.open, 1)
  await picture('track')
  step('touching a track plays the album from it, lights its line and leaves the lid open')

  await page.mouse.move(width * 0.665, height * 0.42)
  await page.mouse.wheel({ deltaY: -100 })
  await page.mouse.wheel({ deltaY: -100 })
  await wait(300)
  assert.ok(!calls.some((c) => c.tool === 'set_volume'), 'the wheel changes the volume by itself')
  assert.equal((await look()).chosen.yaw, going.yaw)
  const loud = await page.$eval('#level', (e) => { const r = e.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 } })
  await page.mouse.move(loud.x, loud.y)
  await until(() => page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.id, loud), (id) => id === 'level', 'the volume of the bar is not under the mouse')
  await wait(300) // another turn of the wheel, and not the one over the disc
  await page.mouse.wheel({ deltaY: -100 })
  await until(async () => calls.at(-1)?.tool, (tool) => tool === 'set_volume', 'the wheel over the volume does not move it')
  await picture('volume')
  await page.mouse.move(width * 0.665, height * 0.42)
  step('with the lid open the wheel does nothing, and over the volume of the bar it moves it')

  player.state = 'paused' // paused from AIMP or B-Side, not from here
  const slowing = (await until(look, (s) => s.chosen.whirl < going.whirl, 'it does not brake')).chosen.whirl
  assert.ok(slowing > 0, 'it stops at once')
  await until(look, (s) => s.chosen.whirl === 0, 'it does not stop')
  await rest()
  const pictures = await page.evaluate(() => /** @type {any} */ (window).cds.frames.length)
  await wait(300)
  assert.equal(await page.evaluate(() => /** @type {any} */ (window).cds.frames.length), pictures)
  step('a pause made elsewhere brakes the disc, and a still picture is not redrawn')

  const buttons = () => page.evaluate(() => getComputedStyle(/** @type {Element} */ (document.getElementById('close-up'))).opacity)
  await wait(4500)
  assert.equal(await buttons(), '1', 'the buttons go with the lid open')
  await page.mouse.move(700, 400)
  step('with the lid open the buttons stay by a still hand')
  await page.mouse.down()
  await page.mouse.move(1000, 420, { steps: 12 })
  await page.mouse.up()
  await rest()
  const dragged = (await look()).chosen
  assert.deepEqual([dragged.yaw, dragged.pitch, dragged.open], [0, 0, 1])
  await page.keyboard.press('Escape')
  await rest()
  await page.mouse.down()
  await page.mouse.move(700, 400, { steps: 12 })
  await page.mouse.up()
  await rest()
  const turned = (await look()).chosen
  assert.ok(turned.yaw < -1, `a drag turns the case: ${turned.yaw}`)
  assert.equal(turned.open, 0)
  await until(buttons, (o) => o === '0', 'the buttons stay')
  await page.mouse.move(760, 420, { steps: 3 })
  await until(buttons, (o) => o === '1', 'the buttons do not come')
  step('with it shut they hide from a still hand and come back with it')
  await page.keyboard.press('Enter')
  await rest()
  const opened = (await look()).chosen
  assert.deepEqual([opened.yaw, opened.pitch, opened.open], [0, 0, 1])
  step('a drag leaves an open case as it is, turns a closed one without opening it, and opened from there it comes to its front')

  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')
  await rest()
  s = await look()
  assert.equal(s.chosen, null)
  assert.equal(s.view, 'crate')
  step('Escape goes back to the same view')

  player.state = 'playing'
  const disc = () => page.evaluate((id) => /** @type {any} */ (window).cds.discOf(id), going.id)
  const there = await until(disc, (d) => d.whirl > 1, 'it does not turn in the view')
  await until(disc, (d) => d.spin !== there.spin, 'it does not move')
  assert.equal(await page.evaluate(() => /** @type {any} */ (window).cds.albums.filter((/** @type {any} */ a) => /** @type {any} */ (window).cds.discOf(a.id).whirl).length), 1)
  step('the disc that sounds turns in the view too, and only that one')
  await page.mouse.move(width / 2, height / 2)
  await page.mouse.wheel({ deltaY: 900 })
  await rest()
  assert.notEqual((await look()).goal, 0)
  await page.keyboard.press('n')
  await rest()
  assert.equal((await look()).scroll, 0)
  step('N goes back to the album that sounds')
  await page.mouse.move(width / 2, height / 2)
  await page.mouse.wheel({ deltaY: 900 })
  await rest()
  assert.notEqual((await look()).goal, 0)
  await page.mouse.click(12, 12)
  await wait(700)
  assert.notEqual((await look()).goal, 0, 'one click on nothing does nothing')
  await page.mouse.click(12, 12, { count: 2 })
  await rest()
  assert.equal((await look()).scroll, 0)
  step('two clicks on nothing go there too')

  const zoomed = () => page.evaluate(() => ({ .../** @type {any} */ (window).cds.zoom, near: [.../** @type {any} */ (window).cds.near.values()].filter((n) => n.skin).length, ratio: devicePixelRatio }))
  // A spot of the case in front: where it is on the page before and after.
  const spot = { x: width * 0.62, y: height * 0.4 }
  const inCase = (/** @type {{ x: number, y: number }} */ at) => page.evaluate(({ x, y }) => {
    const { z, x: mx, y: my } = /** @type {any} */ (window).cds.zoom
    return [((x / innerWidth) * 2 - 1 - mx) / z, (1 - (y / innerHeight) * 2 - my) / z]
  }, at)
  const same = (/** @type {number[]} */ a, /** @type {number[]} */ b) => assert.ok(Math.hypot(a[0] - b[0], a[1] - b[1]) < 0.002, `${a} and ${b}`)
  const ctrlWheel = async (/** @type {number} */ by, times = 4) => {
    await page.keyboard.down('Control')
    for (let i = 0; i < times; i++) await page.mouse.wheel({ deltaY: by })
    await page.keyboard.up('Control')
  }
  const sized = async () => { const { z, toZ, x, y } = await zoomed(); return [z, toZ, x, y] }
  const shelf = await sized()
  await page.mouse.move(spot.x, spot.y)
  await ctrlWheel(-100)
  await ctrlWheel(100, 8)
  for (const key of /** @type {const} */ (['+', '+', '-', '0'])) await page.keyboard.press(key)
  await rest()
  assert.deepEqual(await sized(), shelf)
  assert.equal((await look()).scroll, 0)
  step('neither Ctrl and the wheel nor + and − change the size of the shelf')
  await until(disc, (d) => d.whirl > 1, 'it does not turn')
  await page.evaluate((id) => {
    const { cds } = /** @type {any} */ (window)
    const { draw } = cds.stage
    Object.assign(window, { slowest: Infinity })
    cds.stage.draw = (/** @type {any[]} */ ...args) => (/** @type {any} */ (window).slowest = Math.min(/** @type {any} */ (window).slowest, cds.discOf(id).whirl), draw(...args))
  }, going.id)
  await page.keyboard.press('Enter')
  await rest()
  assert.ok(await page.evaluate(() => /** @type {any} */ (window).slowest) > 1, 'coming close does not start the disc again')
  step('the disc goes on turning as the case comes close')

  // Open, a case stays in its place: nothing brings it closer, and no drag moves it.
  await page.keyboard.press('Enter')
  await rest()
  const both = () => page.evaluate(() => {
    const { zoom, state, sound, stage, placed } = /** @type {any} */ (window).cds
    const { yaw, pitch, dyaw, dpitch, open, opening } = state.chosen
    return { x: zoom.x, y: zoom.y, toX: zoom.toX, toY: zoom.toY, z: zoom.z, case: [yaw, pitch, dyaw, dpitch], open, opening, level: sound.level, extent: stage.extent(placed()), cursor: getComputedStyle(/** @type {Element} */ (document.getElementById('stage'))).cursor }
  })
  const centre = { x: width / 2, y: height / 2 }
  const lid = async () => { await page.evaluate(() => /** @type {any} */ (window).cds.toggleLid()); await rest() }
  const still = [1, 0, 0, 0, 0, 0, 0, 1]
  const isStill = async (/** @type {string} */ what) => { const b = await both(); assert.deepEqual([b.z, b.x, b.y, ...b.case, b.open], still, what) }
  await page.mouse.move(centre.x, centre.y)
  await ctrlWheel(-100)
  await page.keyboard.press('+')
  await rest()
  await isStill('the wheel or + brought an open case closer')
  await page.keyboard.down('Control')
  await page.mouse.down()
  await page.mouse.move(centre.x + 90, centre.y, { steps: 4 })
  await page.mouse.up()
  await page.keyboard.up('Control')
  for (let i = 0; i < 5; i++) await page.mouse.wheel({ deltaX: 3, deltaY: -14 })
  await rest()
  await isStill('a hand moved an open case')
  step('open, a case stays put: neither the wheel, the keys nor a drag moves it')

  // Shut, in the hand, it is looked at: closer, moved and turned.
  await lid()
  await page.mouse.move(spot.x, spot.y)
  const held = await inCase(spot)
  await page.keyboard.down('Control')
  for (let i = 0; i < 4; i++) await page.mouse.wheel({ deltaY: -100 })
  await page.keyboard.up('Control')
  await wait(120)
  same(await inCase(spot), held) // on the way too, not only at the end
  await rest()
  const closer = await until(zoomed, (z) => z.near > 0, 'no finer picture comes')
  assert.ok(closer.z > 1.5 && closer.near > 0 && closer.ratio === 1, JSON.stringify(closer))
  same(await inCase(spot), held)
  await picture('zoom')
  step('shut, Ctrl and the wheel zoom about the pointer, and bring finer pictures')
  await page.keyboard.press('0')
  await rest()
  const normal = await zoomed()
  assert.deepEqual([normal.z, normal.x, normal.y], [1, 0, 0])
  step('0 goes back to the normal size')
  await page.mouse.move(centre.x, centre.y)
  await page.keyboard.down('Control')
  await page.mouse.down()
  await page.mouse.move(centre.x + 90, centre.y, { steps: 4 })
  await page.mouse.up()
  let b = await both()
  assert.deepEqual([b.x, b.y, ...b.case], [0, 0, 0, 0, 0, 0], 'at the normal size there is nowhere to go')
  await page.mouse.move(centre.x, centre.y)
  for (let i = 0; i < 4; i++) await page.mouse.wheel({ deltaY: -100 })
  await rest()
  await page.mouse.move(centre.x + 8, centre.y) // the arrow goes away from a still hand
  await page.mouse.move(centre.x, centre.y)
  await page.evaluate(() => /** @type {any} */ (window).cds.hud.come(10000)) // they go 2.6 s after the mouse, and the arrow with them: a slow machine takes longer than that to get here
  const start = await both()
  assert.ok(start.z > 2 && start.open === 0)
  assert.equal(start.cursor, 'grab')
  await page.mouse.down()
  await page.mouse.move(centre.x + 100, centre.y + 40, { steps: 5 })
  b = await both()
  assert.equal(b.cursor, 'grabbing')
  const nearTo = (/** @type {number} */ p, /** @type {number} */ q, /** @type {string} */ what) => assert.ok(Math.abs(p - q) < 0.002, `${what}: ${p} and ${q}`)
  nearTo(b.x - start.x, 200 / width, 'under the hand, at once')
  nearTo(b.y - start.y, -80 / height, 'and down')
  await page.keyboard.up('Control')
  await page.mouse.move(centre.x + 60, centre.y + 40, { steps: 4 })
  b = await both()
  nearTo(b.x - start.x, 120 / width, 'letting go of Ctrl half way changes nothing')
  await page.mouse.up()
  await wait(300)
  const after2 = await both()
  assert.deepEqual([...after2.case, after2.opening], [0, 0, 0, 0, false], 'the case has not turned')
  nearTo(after2.x, b.x, 'and the picture stays')
  await page.keyboard.down('Control')
  await page.mouse.click(centre.x, centre.y)
  await page.keyboard.up('Control')
  await wait(200)
  assert.deepEqual([(await both()).opening, (await look()).now.playing], [false, true], 'Ctrl and a click do nothing')
  step('closer, Ctrl and drag move the picture under the hand, and the case neither turns nor opens')

  await page.mouse.move(centre.x, centre.y)
  await page.mouse.down({ button: 'middle' })
  for (let i = 0; i < 4; i++) await page.mouse.move(centre.x + (i % 2 ? 0 : 600), centre.y + (i % 2 ? 0 : 400))
  await page.mouse.move(centre.x + 640, centre.y + 430)
  await page.mouse.up({ button: 'middle' })
  for (const [key, axis] of /** @type {const} */ ([['ArrowLeft', 0], ['ArrowUp', 1], ['ArrowRight', 0], ['ArrowDown', 1]])) {
    await page.keyboard.down('Control')
    for (let i = 0; i < 30; i++) await page.keyboard.press(key)
    await page.keyboard.up('Control')
    await rest()
    b = await both()
    const middle = [-b.x / b.z, -b.y / b.z][axis]
    const [from, to] = [b.extent[axis], b.extent[axis + 2]]
    assert.ok(middle >= from - 0.01 && middle <= to + 0.01, `${key}: the middle, ${middle}, is off the case, ${from} to ${to}`)
    const end = axis ? (key === 'ArrowUp' ? to : from) : key === 'ArrowRight' ? to : from
    assert.ok(Math.abs(middle - end) < 0.02 || Math.abs(Math.abs(middle) - (1 - 1 / b.z)) < 0.02, `${key} goes to the end: ${middle} of ${end}`)
    if (key === 'ArrowLeft') await picture('moved')
  }
  assert.deepEqual(b.case, [0, 0, 0, 0])
  step('the middle button and Ctrl with the arrows move it too, and the disc is never lost')

  const rested = await both()
  for (let i = 0; i < 5; i++) await page.mouse.wheel({ deltaX: 3, deltaY: -14 })
  await wait(100)
  b = await both()
  assert.ok(b.y < rested.y - 0.1, 'up, where the fingers go')
  assert.equal(b.level, rested.level)
  step('two fingers move it, and the volume stays')
  await page.keyboard.press('0')
  await rest()
  const onDisc = { x: width * 0.72, y: height * 0.38 }
  await page.mouse.move(onDisc.x, onDisc.y)
  await ctrlWheel(-100)
  await rest()
  const looked = () => page.evaluate(() => /** @type {any} */ (window).cds.stage.lookedAt(/** @type {any} */ (window).cds.placed()[0]))
  const was = await looked()
  // By the case, away from the middle.
  const grip = await page.evaluate(() => {
    const { stage, placed } = /** @type {any} */ (window).cds
    for (let y = innerHeight * 0.4; y < innerHeight * 0.95; y += 10) for (let x = innerWidth * 0.1; x < innerWidth * 0.6; x += 10) {
      if (stage.pick(placed(), x, y) === 0) return { x, y }
    }
    throw new Error('there is no case there')
  })
  await page.mouse.move(grip.x, grip.y)
  await page.mouse.down()
  await page.mouse.move(grip.x + 200, grip.y + 10, { steps: 8 })
  await page.mouse.up()
  await rest()
  const is = await looked()
  b = await both()
  assert.ok(Math.abs(b.case[0]) > 0.3, 'it turned')
  assert.ok(Math.hypot(is[0] - was[0], is[1] - was[1]) < 0.4, `what was in the middle still is: ${was} and ${is}`)
  await lid()
  await isStill('opened closer, it comes to its front, at normal size')
  step('closer, a drag turns a shut case about what is being looked at, and opening it goes back to normal size')

  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')
  await wait(500)
  await page.keyboard.press('5')
  await rest()
  const { goal } = await look()
  await page.mouse.move(width / 2, height * 0.3)
  await page.mouse.down()
  await page.mouse.move(width / 2 + 360, height * 0.3 + 300, { steps: 12 })
  await page.mouse.up()
  await rest()
  s = await look()
  assert.deepEqual([s.goal - goal, s.scroll - goal, await page.evaluate(() => /** @type {any} */ (window).cds.state.side)], [-8, -8, 0], 'the row above, and one to the left')
  assert.ok(await page.evaluate(() => /** @type {any} */ (window).cds.stage.drawn()) < 24, 'the cases off the picture are not drawn')
  await picture('floor')
  step('in Floor a drag goes both ways, and settles on a case')
  await choose('floor')
  await wait(200)
  await picture('order')
  assert.deepEqual([await page.evaluate(() => /** @type {any} */ (window).cds.rows.by()), (await look()).view], ['album', 'floor'])
  step('a click on the view that is on changes the order')
  await rest()
  await page.keyboard.press('h')
  await choose('shelf')
  await rest()
  await page.waitForFunction(() => document.querySelectorAll('#guides .on').length > 1)
  const guide = await page.evaluate(() => {
    const { guides, state, rows } = /** @type {any} */ (window).cds
    const g = [...guides.shown.values()].filter((g) => g.e.classList.contains('on') && g.slot !== state.goal)[0]
    const { x, y, width, height } = g.e.getBoundingClientRect()
    return { slot: g.slot, says: g.e.textContent, title: rows.album(g.slot).title, at: [x + width / 2, y + height / 2] }
  })
  await page.mouse.click(guide.at[0], guide.at[1])
  await rest()
  assert.deepEqual([(await look()).scroll, (await look()).chosen], [guide.slot, null])
  await picture('guides')
  step('a click on a letter goes to its first disc')
} finally {
  await close()
}
process.exit()
