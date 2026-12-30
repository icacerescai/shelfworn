// The real player of the page and its real worker, over an output that is made up and slow to open. Songs of
// different rates need another output each, and whatever is asked for while one opens, the last thing asked for is what sounds.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { setTimeout as wait } from 'node:timers/promises'

const RATES = [8000, 16000, 11025, 8000, 12000, 16000]
/** @param {number} rate */
function wav(rate) {
  const song = Buffer.alloc(44 + rate * 20 * 2)
  song.write('RIFF', 0)
  song.writeUInt32LE(song.length - 8, 4)
  song.write('WAVEfmt ', 8)
  for (const [at, value] of [[16, 16], [24, rate], [28, rate * 2], [40, song.length - 44]]) song.writeUInt32LE(value, at)
  for (const [at, value] of [[20, 1], [22, 1], [32, 2], [34, 16]]) song.writeUInt16LE(value, at)
  song.write('data', 36)
  return song
}
/** @param {string} album */
const disc = (album) => RATES.map((_, i) => ({ id: `${album}${i}`, title: `${album}${i}`, seconds: 20 }))

/** How long an output takes to close, and to be ready. @type {() => number} */
let slow = () => 10
/** @type {Context[]} */
const contexts = []
class Context {
  state = 'running'
  currentTime = 0
  destination = {}
  audioWorklet = { addModule: async () => void await wait(slow()) }
  /** @type {Reel | null} */
  reel = null
  /** What fades the music in and out. @type {Node | null} */
  volume = null
  /** @param {{ sampleRate: number }} how */
  constructor({ sampleRate }) {
    this.sampleRate = sampleRate
    contexts.push(this)
  }
  // As the browser does: nothing can be asked of one that is closed.
  #open(/** @type {string} */ what) {
    if (this.state === 'closed') throw new DOMException(`Cannot ${what} a closed AudioContext.`, 'InvalidStateError')
  }
  async resume() { this.#open('resume'); this.state = 'running' }
  async suspend() { this.#open('suspend'); this.state = 'suspended' }
  async close() { this.#open('close'); this.state = 'closed'; await wait(slow()) }
}
class Node {
  gain = { to: 0, cancelScheduledValues() {}, setTargetAtTime(/** @type {number} */ to) { this.to = to } }
  connect(/** @type {any} */ to) { return to }
  disconnect() {}
}
class Gain extends Node {
  /** @param {Context} context */
  constructor(context) {
    super()
    context.volume ??= this
  }
}
/** The reel, as far as this goes: what run is on it, and what sound it was given. */
class Reel extends Node {
  session = 0
  given = 0
  gone = false
  /** @type {MessagePort | null} */
  feeder = null
  port = { onmessage: null, postMessage: (/** @type {any} */ data) => this.hear(data) }
  /** @param {Context} context */
  constructor(context) {
    super()
    this.context = context
    context.reel = this
  }
  hear(/** @type {any} */ data) {
    if (data.feeder) {
      this.feeder = data.feeder
      data.feeder.onmessage = (/** @type {MessageEvent} */ { data }) => this.hear(data)
    } else if (data.start !== undefined) Object.assign(this, { session: data.start, given: 0 })
    else if (data.sound && data.session === this.session) this.given += data.sound[0].length
  }
}

test('what was asked for last is what sounds, whatever was asked for while an output opened', async (t) => {
  const names = ['Worker', 'AudioContext', 'AudioWorkletNode', 'GainNode', 'BiquadFilterNode', 'AnalyserNode', 'fetch', 'addEventListener', 'postMessage']
  const saved = Object.fromEntries(names.map((name) => [name, /** @type {any} */ (globalThis)[name]]))
  /** @type {string[]} */
  const errors = []
  const failed = (/** @type {any} */ error) => void errors.push(error?.message)
  process.on('unhandledRejection', failed)
  /** @type {((data: any) => void)} */
  let toWorker = () => {}
  const page = new EventTarget()
  Object.assign(globalThis, {
    Worker: class { constructor() { return Object.assign(page, { postMessage: (/** @type {any} */ data) => setTimeout(() => toWorker(data)) }) } },
    AudioContext: Context, AudioWorkletNode: Reel, GainNode: Gain, BiquadFilterNode: Node, AnalyserNode: Node,
    addEventListener: (/** @type {string} */ _, /** @type {(e: { data: any }) => void} */ f) => { toWorker = (data) => f({ data }) },
    postMessage: (/** @type {any} */ data) => void setTimeout(() => page.dispatchEvent(new MessageEvent('message', { data }))),
    fetch: async (/** @type {string} */ url, /** @type {{ headers: { range: string } } | undefined} */ how) => {
      const id = url.split('/').at(-1) ?? ''
      if (url.startsWith('/api/tracks/')) return new Response(JSON.stringify(disc(id)))
      const song = wav(RATES[Number(id.at(-1))])
      const [from, to] = (how?.headers.range ?? '').slice('bytes='.length).split('-').map(Number)
      return new Response(song.subarray(from, to + 1), { status: 206, headers: { 'content-range': `bytes ${from}-${to}/${song.length}` } })
    }
  })
  const { directPlayer } = await import('../src/players/direct.js')
  await import('../src/players/feeder.js')
  /** @type {any} */
  let now = {}
  const player = directPlayer({ changed: (/** @type {any} */ n) => { now = n }, trouble: (/** @type {any} */ code) => void errors.push(code) }, { doc: null })

  /** What reaches the speakers: the rate of it, or why nothing does. */
  const sounds = () => {
    const open = contexts.filter((c) => c.state !== 'closed')
    if (open.length !== 1) return `${open.length} outputs`
    const [{ reel, state, sampleRate, volume }] = open
    if (state !== 'running') return state
    if (!reel?.given || reel.session !== player.position()?.session) return 'silence'
    return volume?.gain.to === 1 ? sampleRate : 'turned down'
  }
  /** Until it is so, and not for some milliseconds: on a busy machine each turn of all this takes what it takes. What never comes is said by whoever asks. @param {() => boolean} so */
  const until = async (so) => { for (const from = performance.now(); performance.now() - from < 5000 && !so();) await wait(10) }
  /** @param {string} id @param {string} [what] */
  const ends = async (id, what = 'what sounds') => {
    const expected = RATES[Number(id.at(-1))]
    await until(() => now.trackId === id && sounds() === expected)
    assert.deepEqual([now.trackId, sounds(), errors], [id, expected, []], what)
    // And it stays so: nothing that was left behind comes later.
    await wait(60)
    assert.deepEqual([now.trackId, sounds(), errors], [id, expected, []], `${what}, a moment later`)
  }
  const on = async (album = 'a', i = 0) => {
    errors.length = 0
    await player.play(album, `${album}${i}`)
    await ends(`${album}${i}`, 'it begins')
  }

  try {
    for (const gap of [5, 45, 70]) {
      const then = () => wait(gap)
      await t.test(`next twice, ${gap} ms apart`, async () => {
        await on()
        await player.skip(1); await then(); await player.skip(1)
        await ends('a2')
      })
      await t.test(`next four times, ${gap} ms apart`, async () => {
        await on()
        for (let i = 0; i < 4; i++) { await player.skip(1); await then() }
        await ends('a4')
      })
      await t.test(`back twice, ${gap} ms apart`, async () => {
        await on('a', 2)
        await player.skip(-1); await then(); await player.skip(-1)
        await ends('a0')
      })
      await t.test(`next and back to the rate that was on, ${gap} ms apart`, async () => {
        await on()
        await player.skip(1); await then(); await player.skip(-1)
        await ends('a0')
      })
      await t.test(`another disc ${gap} ms after next`, async () => {
        await on()
        await player.skip(1); await then(); await player.play('b', 'b4')
        await ends('b4')
      })
      await t.test(`paused ${gap} ms after next, and played`, async () => {
        await on()
        await player.skip(1); await then(); await player.pause()
        await until(() => sounds() === 'suspended')
        assert.equal(sounds(), 'suspended', 'nothing runs on unheard')
        await player.resume()
        await ends('a1')
      })
      await t.test(`next, pause, play and next, ${gap} ms apart`, async () => {
        await on()
        await player.skip(1); await then(); await player.pause(); await then(); await player.resume(); await then(); await player.skip(1)
        await ends('a2')
      })
      await t.test(`next, pause and next, ${gap} ms apart`, async () => {
        await on()
        await player.skip(1); await then(); await player.pause(); await then(); await player.skip(1)
        await ends('a2')
      })
    }

    // Anything, in any order, over outputs that take anything to open.
    let seed = 7
    const random = () => (seed = seed * 16807 % 2147483647) / 2147483647
    slow = () => random() * 40
    await t.test('anything, in any order, 12 times', async () => {
      for (let round = 0; round < 12; round++) {
        await on('a', Math.floor(random() * 6))
        let album = 'a', at = Number(now.trackId.at(-1)), paused = false
        const did = []
        for (let i = 0; i < 6; i++) {
          const what = Math.floor(random() * 5)
          did.push(['next', 'back', 'pause', 'play', 'disc'][what])
          if (what === 0 && at < 5) { at++; paused = false; await player.skip(1) }
          if (what === 1) { at = Math.max(0, at - 1); paused = false; await player.skip(-1) }
          if (what === 2) { paused = true; await player.pause() }
          if (what === 3) { paused = false; await player.resume() }
          if (what === 4) { album = album === 'a' ? 'b' : 'a'; at = Math.floor(random() * 6); paused = false; await player.play(album, `${album}${at}`) }
          await wait(random() * 90)
        }
        if (paused) await player.resume()
        await ends(`${album}${at}`, `round ${round}: ${did.join(', ')}`)
      }
    })
  } finally {
    toWorker({ quit: true })
    for (const { reel } of contexts) reel?.feeder?.close()
    process.off('unhandledRejection', failed)
    Object.assign(globalThis, saved)
  }
})
