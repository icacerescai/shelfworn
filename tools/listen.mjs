// Checks the page's own player without anybody hearing it: a hidden, muted browser plays a made-up
// album whose three tracks are one sound cut in pieces, and what comes out of the player is
// compared with the original, sample by sample.
//
//   node tools/listen.mjs      (needs ffmpeg)
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtemp, readFile, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { openPage } from './browser.mjs'

const RATE = 44100
const CUTS = [0, 70001, 143210, 220500] // not on a frame's edge, on purpose
const dir = await mkdtemp(join(tmpdir(), 'cds-3d-sound-'))
const ffmpeg = (/** @type {string[]} */ ...args) => execFileSync('ffmpeg', ['-v', 'error', '-y', ...args], { windowsHide: true })
const wait = (/** @type {number} */ ms) => new Promise((resolve) => setTimeout(resolve, ms))
ffmpeg('-f', 'lavfi', '-i', `aevalsrc=0.4*sin(2*PI*(200+90*t)*t)|0.3*sin(2*PI*317*t)+0.05*random(1):s=${RATE}:d=5`, '-sample_fmt', 's16', join(dir, 'all.wav'))
for (let i = 0; i < 3; i++) ffmpeg('-i', join(dir, 'all.wav'), '-af', `atrim=start_sample=${CUTS[i]}:end_sample=${CUTS[i + 1]}`, join(dir, `${i}.flac`))
ffmpeg('-i', join(dir, 'all.wav'), '-f', 'f32le', join(dir, 'all.pcm'))
ffmpeg('-i', join(dir, '1.flac'), '-ar', '48000', join(dir, 'mixed.flac'))
const pcm = await readFile(join(dir, 'all.pcm'))
const original = new Float32Array(pcm.buffer, pcm.byteOffset, pcm.length / 4)

const album = { id: 'a', title: 'Test', artist: 'Nobody', year: null, tracks: 3, hasCover: false }
const collection = {
  albums: [album, { ...album, id: 'gap', title: 'One missing' }, { ...album, id: 'mix', title: 'Two rates' }],
  cover: async () => null,
  lyrics: async (/** @type {string} */ id) => ({ lines: ['Song ' + id], times: [0] }),
  tracks: (/** @type {string} */ id) => ['0', id === 'gap' ? 'cloud' : id === 'mix' ? 'mixed' : '1', '2'].map((t, i) => ({ id: t, title: `Track ${t}`, seconds: t === 'cloud' ? 1 : (CUTS[i + 1] - CUTS[i]) / RATE })),
  audio: async (/** @type {string} */ id) => (id === 'cloud' ? { path: '', size: 0, missing: 'cloud_only' } : { path: join(dir, `${id}.flac`), size: (await stat(join(dir, `${id}.flac`))).size, missing: null })
}
const { page, close } = await openPage({ width: 500, height: 400, gpu: false, collection, open: true })
const step = (/** @type {string} */ text) => console.log(`ok  ${text}`)
const now = () => page.evaluate(() => ({ .../** @type {any} */ (window).cds.now, note: document.getElementById('note')?.textContent }))
/** Waits until the player says so. @param {boolean} playing */
const until = (playing, ms = 12000) => page.waitForFunction((p) => /** @type {any} */ (window).cds.now.playing === p, { timeout: ms, polling: 20 }, playing)
try {
  // Start cold on song three, pause after a seek, then pull through both preceding songs.
  await page.evaluate(() => /** @type {any} */ (window).cds.player.play('a', '2'))
  await until(true)
  const history = await page.evaluate(async () => {
    const { player, now, lyrics } = /** @type {any} */ (window).cds
    const report = () => [now.trackId, lyrics.now()?.lines[0], navigator.mediaSession.metadata?.title]
    // The worklet catches up to the hand first, then the page fetches the words.
    const settled = async (/** @type {() => boolean} */ ready) => {
      const end = performance.now() + 12000
      while (!ready() || lyrics.asking()) {
        if (performance.now() > end) throw new Error(`Player did not settle: ${JSON.stringify([player.position(), report()])}`)
        await new Promise((resolve) => setTimeout(resolve, 10))
      }
    }
    await player.pause()
    await player.seek(0.55)
    await player.resume()
    await settled(() => now.playing && player.position()?.tapeAt > 0.55)
    await player.pause()
    await player.resume()
    if (!player.grab()) throw new Error('Could not hold the disc after resuming')
    // A turn before the preceding songs have decoded stops at the buffer edge.
    const { node, context } = player.output()
    let oldest = Infinity
    const read = (/** @type {MessageEvent} */ { data }) => {
      if (data.session === player.position()?.session) oldest = data.oldest / context.sampleRate
    }
    node.port.addEventListener('message', read)
    await settled(() => oldest <= -2.4 && player.position()?.scratching && player.position().rate === 0)
    node.port.removeEventListener('message', read)
    const tracks = [report()]
    for (const target of [-0.4, -2.4, -0.6]) {
      player.turn(target - player.position().tapeAt, performance.now())
      await settled(() => {
        const p = player.position()
        return p?.scratching && p.rate === 0 && Math.abs(p.tapeAt - target) < 0.0001
      })
      tracks.push(report())
    }
    player.release()
    await settled(() => now.playing && player.position()?.tapeAt > -0.4)
    tracks.push(report())
    return tracks
  })
  assert.deepEqual(history, ['2', '1', '0', '1', '1'].map((id) => [id, 'Song ' + id, 'Track ' + id]))
  step('rewind past a pause and a seek, cross two songs, turn forward and release')

  // The recorder sits where the speakers' volume would be, after the reel.
  await page.evaluate(async () => {
    const { player } = /** @type {any} */ (window).cds
    await player.play('a')
    while (!player.output()) await new Promise((resolve) => setTimeout(resolve, 1))
    const { context, node } = player.output()
    const code = `registerProcessor('tap', class extends AudioWorkletProcessor { process([i]) { if (i[0]) this.port.postMessage(i.map((c) => c.slice())); return true } })`
    await context.audioWorklet.addModule(URL.createObjectURL(new Blob([code], { type: 'text/javascript' })))
    const tap = new AudioWorkletNode(context, 'tap', { numberOfOutputs: 1 })
    node.connect(tap).connect(context.destination)
    /** @type {Float32Array[][]} */
    const heard = []
    Object.assign(window, { heard })
    tap.port.onmessage = (e) => heard.push(e.data)
    await player.play('a') // again, now that it is recorded
  })
  await until(true)
  await until(false)
  assert.equal((await now()).albumId, null)
  /** @type {number[][]} */
  const heard = await page.evaluate(() => {
    const blocks = /** @type {any} */ (window).heard
    return [0, 1].map((c) => blocks.flatMap((/** @type {Float32Array[]} */ b) => [...b[c]]))
  })
  // The first recorded sound belongs to the play that was cut short; the last run is the whole album.
  const close16 = (/** @type {number} */ a, /** @type {number} */ b) => Math.abs(a - b) < 1 / 32768
  let start = -1
  for (let s = heard[0].length - original.length / 2; s >= 0 && start < 0; s--) {
    let same = true
    for (let k = 1; k < 400 && same; k++) same = close16(heard[0][s + k], original[2 * k])
    if (same) start = s
  }
  assert.ok(start >= 0, 'the album is in the recording')
  let wrong = 0
  for (let k = 0; k < original.length / 2; k++) if (!close16(heard[0][start + k], original[2 * k]) || !close16(heard[1][start + k], original[2 * k + 1])) wrong++
  assert.equal(wrong, 0, `${wrong} samples differ`)
  step(`three tracks sound as one: ${original.length / 2} samples, none missing, added or changed`)

  await page.evaluate(() => void /** @type {any} */ (window).cds.player.play('a'))
  await until(true)
  await wait(400)
  await page.evaluate(() => /** @type {any} */ (window).cds.player.pause())
  assert.equal((await now()).playing, false)
  const at = () => page.evaluate(() => /** @type {any} */ (window).cds.player.output().context.currentTime)
  const paused = await at()
  await wait(500)
  assert.equal(await at(), paused)
  await page.evaluate(() => /** @type {any} */ (window).cds.player.resume())
  await until(true, 2000)
  step('a pause stops the tape where it is, and it goes on from there')

  const left = async () => {
    const from = Date.now()
    await until(false)
    return (Date.now() - from) / 1000
  }
  await page.evaluate(() => /** @type {any} */ (window).cds.player.skip(1))
  await page.evaluate(() => /** @type {any} */ (window).cds.player.skip(1))
  await wait(300)
  const rest = await left()
  assert.ok(rest < 2.6, `the last track takes 1.8 s, not ${rest}`)
  step('next goes to the next track, and the state turns off when the album ends')

  await page.evaluate(() => void /** @type {any} */ (window).cds.player.play('a', '1'))
  await until(true)
  const seen = [(await now()).trackId]
  while ((await now()).playing) {
    const { trackId } = await now()
    if (trackId && trackId !== seen.at(-1)) seen.push(trackId)
    await wait(30)
  }
  assert.deepEqual(seen, ['1', '2'])
  step('from a chosen track it goes on to the end of the album, naming each one as it sounds')

  // A jump lands on the very sample: what is recorded from there is the original from there on.
  for (const [track, at] of [['1', 0.9], ['2', 1.2], ['0', 0.02]]) {
    await page.evaluate(async (track, at) => {
      const { player, now } = /** @type {any} */ (window).cds
      const pause = (/** @type {number} */ ms) => new Promise((resolve) => setTimeout(resolve, ms))
      await player.play('a', track)
      while (!now.playing || now.trackId !== track) await pause(5)
      await player.seek(at)
      ;/** @type {any} */ (window).heard.length = 0
      await pause(900)
      await player.pause()
    }, track, at)
    const left = await page.evaluate(() => /** @type {any} */ (window).heard.flatMap((/** @type {Float32Array[]} */ b) => [...b[0]]))
    const from = CUTS[Number(track)] + Math.round(Number(at) * RATE)
    // The last place it is at: what was sounding before the jump can go past there too.
    const begins = left.findLastIndex((/** @type {number} */ _, /** @type {number} */ s) => [...Array(300).keys()].every((k) => close16(left[s + k], original[2 * (from + k)])))
    assert.ok(begins >= 0, `track ${track} at ${at} s is in the recording`)
    const n = Math.min(12000, left.length - begins, original.length / 2 - from)
    for (let k = 0; k < n; k++) assert.ok(close16(left[begins + k], original[2 * (from + k)]), `sample ${k} after the jump`)
  }
  step('a jump inside a track lands on the sample asked for, and goes on without a fault')

  await page.evaluate(() => void /** @type {any} */ (window).cds.player.play('gap'))
  await until(true)
  await until(false)
  assert.match((await now()).note ?? '', /Track cloud: it is only in the cloud/)
  step('a track that is not on this PC is named, and the next one sounds')

  // Drive the actual disc after a skip. A changed song must not drop pointer
  // capture, reset the angle to the new track time or replace the worklet.
  const { x, y, radius } = await page.evaluate(async () => {
    const { cds } = /** @type {any} */ (window)
    await cds.bringClose(cds.albums.find((/** @type {{id:string}} */ a) => a.id === 'mix'), { open: 1, opening: true })
    cds.state.since = 99
    cds.render()
    const p = cds.stage.discAt(cds.placed()[0])
    const x = innerWidth * (1 + p.x) / 2
    const y = innerHeight * (1 - p.y) / 2
    let radius = 0
    while (radius < innerWidth && cds.stage.onDisc(cds.placed()[0], x + radius, y)) radius++
    await cds.player.play('mix', 'mixed')
    return { x, y, radius: radius * 0.7 }
  })
  await until(true)
  await page.evaluate(() => /** @type {any} */ (window).cds.player.skip(1))
  await page.waitForFunction(() => {
    const { cds } = /** @type {any} */ (window)
    return cds.now.trackId === '2' && cds.player.position().at > 0 && cds.now.playing
  })
  await page.mouse.move(x, y - radius)
  await page.mouse.down()
  await wait(200)
  const read = () => page.evaluate(() => {
    const { cds } = /** @type {any} */ (window)
    cds.turn(1 / 60)
    return { ...cds.player.position(), song: cds.now.trackId, angle: cds.discOf('mix').spin }
  })
  const origin = await read()
  assert.equal(origin.rate, 0)
  for (let i = 1; i <= 24; i++) {
    const a = -Math.PI * i / 16
    await page.mouse.move(x + radius * Math.sin(a), y - radius * Math.cos(a))
    if (i % 4 === 0) await read()
  }
  await wait(400)
  const crossed = await read()
  assert.equal(crossed.song, 'mixed')
  assert.equal(crossed.session, origin.session)
  assert.ok(Math.abs(origin.tapeAt - crossed.tapeAt - 1.35) < 0.03)
  assert.ok(Math.cos(crossed.angle - origin.angle + 1.5 * Math.PI) > 0.99)
  await page.mouse.up()
  await wait(750)
  const after = await read()
  assert.equal(after.song, 'mixed')
  assert.equal(after.rate, 1)
  step('a real pointer after skip crosses a sample-rate change, keeps its angle and releases on the previous song')
} finally {
  await close()
}
process.exit()
