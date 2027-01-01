// The disc that plays, turned by the mouse, in a hidden browser and with a made-up song: it goes where the hand takes it,
// one turn for 1.8 seconds, goes on by itself afterwards, and outside the disc the hand moves neither it nor the case.
//
//   node tools/scratch.mjs [--gpu]
import assert from 'node:assert/strict'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { SECONDS_PER_TURN, TURN } from '../src/dj-feel.js'
import { openPage } from './browser.mjs'
import { aroundDisc, discNow } from './hand.mjs'
import { wavFile } from './made.mjs'
import { cover } from './pretend.mjs'

const SECONDS = 90
const ok = (/** @type {string} */ text) => console.log(`ok  ${text}`)
const folder = await mkdtemp(join(tmpdir(), 'shelfworn-scratch-'))
const path = join(folder, 'song.wav')
const wav = wavFile(SECONDS, 220, 48000)
await writeFile(path, wav)
const collection = /** @type {any} */ ({
  albums: [{ id: 'made', title: 'Made up', artist: 'Nobody', year: 2026, tracks: 1, hasCover: true }],
  cover: async () => ({ type: 'image/png', bytes: cover(7) }),
  tracks: () => [{ id: 'a', title: 'Song', seconds: SECONDS }],
  audio: async () => ({ path, size: wav.length, missing: null })
})
const { page, close } = await openPage({ width: 800, height: 500, gpu: process.argv.includes('--gpu'), query: 'light&sharp=1', collection })
/** The picture that has what the mouse did. */
const drawn = () => page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))))
const now = () => discNow(page)
/** @param {(d: Awaited<ReturnType<typeof now>>) => boolean} good @param {string} what */
async function until(good, what) {
  for (const end = performance.now() + 15000; ; await wait(50)) {
    const d = await now()
    if (good(d)) return d
    assert.ok(performance.now() < end, `${what}: still ${JSON.stringify(d)}`)
  }
}
try {
  await page.waitForFunction(() => /** @type {any} */ (window).cds.ready(), { timeout: 60000 })
  await page.evaluate(async () => {
    const { cds } = /** @type {any} */ (window)
    await cds.bringClose(cds.albums[0], { open: 1, opening: true })
    cds.freeze(false)
    cds.wake()
    await cds.player.play(cds.albums[0].id)
  })
  await until((d) => d.at > 4, 'it plays')
  const { round, beside } = await aroundDisc(page)
  const go = async (/** @type {import('./hand.mjs').Point[]} */ points) => {
    for (const { x, y } of points) {
      await page.mouse.move(x, y)
      await drawn()
    }
  }
  const { yaw } = await now()

  await go([round[0]])
  await page.mouse.down()
  await until((d) => d.scratching && d.rate === 0, 'the disc is held')
  const held = await now()
  await wait(400)
  assert.ok(Math.abs((await now()).at - held.at) < 0.002, 'it goes on under a still hand')
  await go(round.slice(1))
  await wait(300)
  const on = await now()
  assert.ok(Math.abs(on.at - held.at - SECONDS_PER_TURN) < 0.04, `one turn took it from ${held.at} to ${on.at}`)
  assert.ok(Math.cos(on.spin - held.spin - ((on.at - held.at) / SECONDS_PER_TURN) * TURN) > 0.995, 'the picture is not where the music is')
  await go(round.toReversed().slice(1))
  await wait(300)
  const back = await now()
  assert.ok(Math.abs(back.at - held.at) < 0.04, `back from ${held.at} it is at ${back.at}`)
  await page.mouse.up()
  const free = await until((d) => !d.scratching && d.rate === 1, 'the disc goes on by itself')
  assert.ok(free.at > held.at && free.at < held.at + 6, `let go at ${held.at}, it went to ${free.at}`)
  assert.equal(free.yaw, yaw, 'the hand on the disc turned the case')
  ok(`a turn of the disc is ${(on.at - held.at).toFixed(3)} s of music, it comes back to ${Math.abs((back.at - held.at) * 1000).toFixed(0)} ms from where it was, and goes on by itself`)

  // The page says how fast the hand went, and not the disc, which is still here.
  const lifted = await page.evaluate(async () => {
    const { player, freeze } = /** @type {any} */ (window).cds
    freeze(true) // one picture can take longer than all of this
    player.grab()
    await new Promise((resolve) => setTimeout(resolve, 200))
    player.release(false, 3)
    let most = 0
    for (const end = performance.now() + 150; performance.now() < end; await new Promise((resolve) => setTimeout(resolve, 2))) most = Math.max(most, player.position().rate)
    freeze(false)
    return most
  })
  assert.ok(lifted > 2 && lifted < 3.1, `a hand that lifted at 3 times the speed left the disc at ${lifted}`)
  ok('let go, the disc goes on as fast as the hand went')

  // Thrown backwards, and paused before it has turned round: afterwards it goes on forwards at once.
  const paused = await page.evaluate(async () => {
    const { player, freeze } = /** @type {any} */ (window).cds
    const pause = (/** @type {number} */ ms) => new Promise((resolve) => setTimeout(resolve, ms))
    // Without pictures: here one takes longer than the hand waits between two moves.
    freeze(true)
    player.grab()
    for (let i = 0, by = performance.now(); i < 25; i++) {
      await pause(8)
      const now = performance.now()
      player.turn((-4 * (now - by)) / 1000, now)
      by = now
    }
    player.release()
    await pause(20)
    const thrown = player.position().rate
    await player.pause()
    await pause(300)
    const { at } = player.position()
    await player.resume()
    const rates = []
    for (let i = 0; i < 40; i++) {
      await pause(10)
      rates.push(player.position().rate)
    }
    freeze(false)
    return { thrown, went: player.position().at - at, least: Math.min(...rates) }
  })
  assert.ok(paused.thrown < 0, `it was not thrown: ${paused.thrown}`)
  assert.ok(paused.least === 1 && paused.went > 0.25, `after the pause it goes on as it was thrown: ${JSON.stringify(paused)}`)
  ok('a disc that was thrown and paused goes on as music')

  await go([beside])
  await page.mouse.down()
  await go(Array.from({ length: 8 }, (_, i) => ({ x: beside.x + (i + 1) * 8, y: beside.y })))
  const beyond = await now()
  await page.mouse.up()
  assert.equal(beyond.yaw, yaw, 'the hand beside the disc turned the open case')
  assert.equal(beyond.scratching, false, 'the case took the disc with it')
  ok('and beside the disc the hand moves nothing')

  // Made bigger, a drag beside it moves the picture; on it, it is still the disc that goes with the hand, and the picture stays.
  for (let i = 0; i < 3; i++) await page.keyboard.press('+')
  await wait(900)
  const framed = () => page.evaluate(() => { const { zoom } = /** @type {any} */ (window).cds; return { x: zoom.toX, y: zoom.toY, z: zoom.toZ } })
  const near = await page.evaluate(() => {
    const { stage, placed } = /** @type {any} */ (window).cds
    for (let y = innerHeight * 0.3; y < innerHeight * 0.7; y += 6) for (let x = innerWidth * 0.3; x < innerWidth * 0.8; x += 6) {
      const at = stage.roundDisc(placed()[0], x, y)
      if (at && at.radius > 0.6 && at.radius < 0.8) return { x, y }
    }
    throw new Error('no disc in sight')
  })
  const was = await framed()
  assert.ok(was.z > 1.2, `it is not bigger: ${was.z}`)
  await go([near])
  await page.mouse.down()
  await go(Array.from({ length: 5 }, (_, i) => ({ x: near.x + (i + 1) * 5, y: near.y })))
  const turning = await now()
  await page.mouse.up()
  assert.equal(turning.scratching, true, 'made bigger, the disc is not for the hand')
  assert.deepEqual(await framed(), was, 'the hand on the disc moved the picture')
  ok('made bigger, the disc still goes with the hand, and the picture stays')
} finally {
  await close()
  await rm(folder, { recursive: true, force: true })
}
process.exit()
