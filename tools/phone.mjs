// Shelfworn on a telephone, away from the PC: a hidden browser that says it is one, with a finger,
// comes by the one name allowed outside. Muted: nobody hears it. Counts what it costs to carry.
//
//   node tools/phone.mjs [--gpu] [--shots]
import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { parseArgs } from 'node:util'
import { openPage } from './browser.mjs'

const { values } = parseArgs({ options: { gpu: { type: 'boolean' }, shots: { type: 'boolean' } } })
const NAME = 'the-pc.example.ts.net'
const MOST = 3 // MB to open 78 discs, with covers of more than one each: they have to come small
const wait = (/** @type {number} */ ms) => new Promise((resolve) => setTimeout(resolve, ms))
const began = Date.now()
const { page, close, way } = await openPage({ width: 393, height: 780, scale: values.gpu || values.shots ? 2.75 : 1, gpu: Boolean(values.gpu), query: 'n=all', outside: NAME })
const ok = (/** @type {string} */ text) => console.log(`ok  ${text}`)
const { carried, refused, lose } = /** @type {import('./https.mjs').Way} */ (way)
const shot = async (/** @type {string} */ name) => {
  if (!values.shots) return
  await mkdir('shots', { recursive: true })
  await page.screenshot({ path: `shots/phone-${name}.png` })
}
try {
  const bytes = (/** @type {string[]} */ ...only) => [...carried].reduce((sum, [kind, n]) => sum + (!only.length || only.includes(kind) ? n : 0), 0) / 1e6
  await page.evaluate(() => /** @type {any} */ (window).cds.freeze(false))
  await page.waitForFunction(() => /** @type {any} */ (window).cds?.shown(), { timeout: 60000 })
  const seen = Date.now() - began
  await page.waitForFunction(() => /** @type {any} */ (window).cds.ready(), { timeout: 60000 })
  await wait(800)
  const page1 = bytes()
  ok(`the collection is on screen after ${seen} ms; ${(await page.evaluate(() => /** @type {any} */ (window).cds.albums.length))} discs: ${page1.toFixed(2)} MB carried (${[...carried].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([k, n]) => `${k} ${(n / 1e6).toFixed(2)}`).join(', ')})`)
  assert.ok(page1 < MOST, `to open, ${page1.toFixed(2)} MB were carried, and ${MOST} is the most`)
  carried.clear()
  // How many seconds of music the page has ahead, as the one that sounds them says it; and what it said before, for when it stops.
  await page.evaluateOnNewDocument(() => {
    const Node = window.AudioWorkletNode
    window.AudioWorkletNode = class extends Node {
      /** @param {BaseAudioContext} context @param {string} name @param {AudioWorkletNodeOptions} [how] */
      constructor(context, name, how) {
        super(context, name, how)
        const now = () => Math.round(performance.now())
        /** @type {(string | number | boolean)[][]} */
        const heard = (/** @type {any} */ (window).heard ??= [])
        const output = /** @type {AudioContext} */ (context)
        heard.push([now(), 'an output is made', output.state])
        for (const what of ['statechange', 'error']) output.addEventListener(what, () => heard.push([now(), what, output.state]))
        let last = 0
        let starved = false
        let session = -1
        this.port.addEventListener('message', ({ data }) => {
          if (data?.written === undefined) return
          const ahead = { session: data.session, seconds: (data.written - data.played) / context.sampleRate, played: data.played / context.sampleRate, starved: data.starved }
          Object.assign(window, { ahead })
          ;/** @type {any} */ (window).hears?.(ahead)
          if (now() - last < 500 && data.starved === starved && data.session === session) return
          ;[last, starved, session] = [now(), data.starved, data.session]
          heard.push([last, `session ${session}`, `played ${(data.played / context.sampleRate).toFixed(2)}`, `written ${(data.written / context.sampleRate).toFixed(2)}`, starved ? 'starved' : 'fed', output.state, `its clock ${output.currentTime.toFixed(2)}`])
        })
      }
    }
  })
  await page.reload()
  await page.waitForFunction(() => /** @type {any} */ (window).cds?.ready(), { timeout: 60000 })
  await wait(800)
  ok(`opened again, ${bytes().toFixed(2)} MB`)
  for (const view of await page.$$eval('#views button', (all) => all.map((b) => /** @type {HTMLElement} */ (b).dataset.view ?? ''))) {
    if (!values.shots) break
    await page.evaluate((v) => /** @type {any} */ (window).cds.show(v), view)
    await wait(1800)
    await shot(view)
  }
  await page.evaluate(() => /** @type {any} */ (window).cds.show('skewed'))
  await wait(1500)

  const state = () => page.evaluate(() => {
    const { cds } = /** @type {any} */ (window)
    return { goal: cds.state.goal, out: Boolean(cds.state.chosen), open: cds.state.chosen?.open ?? 0, playing: cds.now.playing, track: cds.now.trackId, title: navigator.mediaSession.metadata?.title ?? '', says: navigator.mediaSession.playbackState }
  })
  const until = (/** @type {(s: Awaited<ReturnType<typeof state>>) => boolean} */ good, ms = 15000) => (async () => {
    for (const end = Date.now() + ms; ; await wait(60)) {
      const s = await state()
      if (good(s)) return s
      if (Date.now() > end) throw new Error(`Still ${JSON.stringify({ ...s, title: s.title.length, track: Boolean(s.track) })}`)
    }
  })()
  /** What the player was doing since a moment of the page: what sounded, what was asked for and how it ended. @param {number} since */
  const story = async (since) => {
    const { heard, now } = await page.evaluate(() => ({ heard: /** @type {any} */ (window).heard, now: { at: Math.round(performance.now()), ahead: /** @type {any} */ (window).ahead, position: /** @type {any} */ (window).cds.player.position() } }))
    const began = await page.evaluate(() => performance.timeOrigin)
    const asked = await Promise.all(page.workers().filter((w) => w.url().includes('feeder')).map((w) => w.evaluate((began) => performance.getEntriesByType('resource').filter((e) => e.name.includes('/api/')).map((e) => {
      const { startTime, duration, responseStatus, transferSize } = /** @type {PerformanceResourceTiming} */ (e)
      return [Math.round(startTime + performance.timeOrigin - began), `asked for a piece: ${responseStatus || 'FAILED'}, ${Math.round(duration)} ms, ${transferSize} bytes`]
    }), began)))
    const lines = [...heard, ...asked.flat()].filter(([at]) => at > since - 3000).sort((a, b) => a[0] - b[0])
    return `now ${JSON.stringify(now)}\n${lines.map((line) => line.join('  ')).join('\n')}`
  }
  const was = await state()
  const finger = await page.touchscreen.touchStart(300, 400)
  for (let x = 300; x > 120; x -= 12) {
    await finger.move(x, 400)
    await wait(16)
  }
  await finger.end()
  await until((s) => Math.abs(s.goal - was.goal) >= 1 && Number.isInteger(s.goal))
  ok('a finger goes through the row')
  const at = await page.evaluate(() => {
    const { cds } = /** @type {any} */ (window)
    const i = cds.slots().indexOf(Math.round(cds.state.goal))
    const { x, y } = cds.stage.discAt(cds.placed()[i])
    return { x: ((x + 1) / 2) * innerWidth, y: ((1 - y) / 2) * innerHeight }
  })
  await page.touchscreen.tap(at.x, at.y)
  await until((s) => s.out)
  await wait(1300)
  await shot('out')
  ok('a tap takes a disc out')
  await page.touchscreen.tap(innerX(0.5), innerX(0.5) + 190)
  await until((s) => s.open > 0.95)
  await wait(900)
  await shot('open')
  ok('another opens its lid')
  const before = bytes('api/audio')
  await page.tap('#play')
  await until((s) => s.playing && s.says === 'playing' && s.title !== '')
  ok('and the button plays it (muted), with its name for the telephone')
  await wait(6000)
  ok(`after six seconds of music, ${(bytes('api/audio') - before).toFixed(1)} MB of it are here: what comes is a little ahead, not the disc`)
  const third = await page.evaluate(() => {
    const { cds } = /** @type {any} */ (window)
    const { list } = cds.state.chosen
    const row = list.layout.rows[2]
    // Where its words are on the screen, found as a finger would: by trying.
    /** @type {number[][]} */
    const on = []
    for (let y = 0; y < innerHeight; y += 3) for (let x = 0; x < innerWidth; x += 6) {
      const at = cds.stage.onList(cds.placed()[0], x, y)
      if (at && at.x > row.x && at.x < row.x + list.lengths[2] && at.y > row.y && at.y < row.y + row.height) on.push([x, y])
    }
    const [xs, ys] = [0, 1].map((k) => on.map((p) => p[k]))
    const x = (Math.min(...xs) + Math.max(...xs)) / 2
    // How high it is under the finger, by quarters of a pixel. A grid of pixels says more or less according to where the case
    // happens to stand: of a line of 19 it has said 21 and 18.
    let high = 0
    for (let y = 0; y < innerHeight; y += 0.25) {
      const at = cds.stage.onList(cds.placed()[0], x, y)
      if (at && at.y > row.y && at.y < row.y + row.height) high += 0.25
    }
    return { id: list.tracks[2].id, x, y: (Math.min(...ys) + Math.max(...ys)) / 2, high }
  })
  assert.ok(third.high >= 19, `a line of the list is ${third.high} pixels high: too small for a finger`)
  await page.touchscreen.tap(third.x, third.y)
  await until((s) => s.playing && s.track === third.id)
  await wait(700)
  await shot('playing')
  ok(`a line of the list is ${third.high} pixels high, and a tap on it plays that track`)
  await page.evaluate(() => /** @type {any} */ (window).cds.buttons.on.previoustrack())
  await wait(900)
  const press = (/** @type {string} */ what) => page.evaluate((w) => /** @type {any} */ (window).cds.buttons.on[w](), what)
  await press('pause')
  const paused = await until((s) => !s.playing && s.says === 'paused')
  await press('play')
  await until((s) => s.playing)
  await press('nexttrack')
  await until((s) => s.playing && s.track !== paused.track && s.title !== paused.title)
  ok('the headset’s buttons: pause, play and next')
  // In one album it is said to play from the moment of the jump, before any of the next track is here: it is cut once there is more than what is asked for.
  const next = await page.evaluate(() => performance.now())
  /** @type {'went on' | 'stopped' | 'late'} */
  let went = 'late'
  for (let tries = 0; went === 'late'; tries++) {
    assert.ok(tries < 5, `this machine is too slow to cut it in time\n${await story(next)}`)
    await page.waitForFunction(() => {
      const { cds, ahead } = /** @type {any} */ (window)
      return ahead?.session === cds.player.position()?.session && ahead.seconds > 6
    }, { timeout: 30000 }).catch(async (error) => { throw new Error(await story(next), { cause: error }) })
    lose(true)
    // Three seconds of the music, and not of the clock: a machine with too much to do looks much later than it meant to, when all there was has sounded.
    went = await page.evaluate(() => new Promise((resolve) => {
      const w = /** @type {any} */ (window)
      const from = w.ahead
      if (from.seconds < 3.5) return resolve('late') // it sounded before the cut
      setTimeout(() => resolve('stopped'), 30000) // nothing is heard from it at all
      w.hears = (/** @type {typeof from} */ to) => {
        if (to.starved || to.session !== from.session) resolve('stopped')
        else if (to.played - from.played >= 3) resolve(w.cds.now.playing ? 'went on' : 'stopped')
      }
    }))
    if (went === 'late') lose(false)
  }
  if (went !== 'went on') assert.fail(`it did not go on without a connection\n${await story(next)}`)
  await press('nexttrack')
  await wait(1500)
  const lost = await state()
  lose(false)
  const back = await until((s) => s.playing)
  assert.equal(back.track, lost.track, 'no track was left out')
  ok('without a connection it goes on with what it has, waits for the rest, and leaves no track out')
  // Away, the page keeps to what is its own.
  assert.deepEqual(refused, [], 'it asked for what is not for it')
  const closed = await page.evaluate(() => Promise.all([['/api/card'], ['/api/alive'], ['/api/dj/now', { method: 'POST' }]].map(async ([url, how]) => (await fetch(/** @type {string} */ (url), /** @type {RequestInit} */ (how))).status)))
  assert.deepEqual(closed, [403, 403, 403])
  assert.equal(refused.length, 3, refused.join(', '))
  ok('it never asks for AIMP, the PC’s card or its window, and they are closed to it')
} finally {
  await close()
}
function innerX(/** @type {number} */ part) {
  return 393 * part
}
process.exit()
