// Even volume between songs: the real player of the page and its real worker, over an output that is made up, and
// what reaches the reel. Every sample of the made-up songs is the same, so what it was multiplied by is seen.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { setTimeout as wait } from 'node:timers/promises'

const RATE = 8000
const SAMPLE = 0.25
/** One second of one level, one channel. */
const wav = Buffer.alloc(44 + RATE * 2)
wav.write('RIFF', 0)
wav.writeUInt32LE(wav.length - 8, 4)
wav.write('WAVEfmt ', 8)
for (const [at, value] of [[16, 16], [24, RATE], [28, RATE * 2], [40, RATE * 2]]) wav.writeUInt32LE(value, at)
for (const [at, value] of [[20, 1], [22, 1], [32, 2], [34, 16]]) wav.writeUInt16LE(value, at)
wav.write('data', 36)
for (let i = 0; i < RATE; i++) wav.writeInt16LE(SAMPLE * 32768, 44 + i * 2)

const db = (/** @type {number} */ factor) => 20 * Math.log10(factor)
/** Each song's gains, and by what they multiply it on its own disc and among others. */
const DISCS = {
  a: [
    { id: 'a0', gain: { track: db(0.25), album: db(0.5), trackPeak: 0.3, albumPeak: 0.3 } },
    { id: 'a1', gain: { track: db(2), album: db(0.5), trackPeak: 0.3, albumPeak: 0.3 } }
  ],
  b: [{ id: 'b0', gain: { track: db(0.75), album: db(0.125) } }],
  // Asked to be four times as loud: with a peak of half it may be twice, and with no peak known not at all.
  loud: [{ id: 'loud0', gain: { track: db(4), trackPeak: 0.5 } }],
  blind: [{ id: 'blind0', gain: { album: db(4) } }],
  plain: [{ id: 'plain0' }]
}
const songs = (/** @type {keyof typeof DISCS} */ album) => DISCS[album].map((song) => ({ ...song, title: song.id, seconds: 1 }))

class Node {
  gain = { cancelScheduledValues() {}, setTargetAtTime() {} }
  connect(/** @type {any} */ to) { return to }
  disconnect() {}
}
/** What the reel was given in the last run: each piece, by the frame where it goes. @type {{ at: number, sound: Float32Array[] }[]} */
let given = []
class Reel extends Node {
  port = { onmessage: null, postMessage: (/** @type {any} */ data) => this.hear(data) }
  /** @type {MessagePort | null} */
  feeder = null
  session = 0
  hear(/** @type {any} */ data) {
    if (data.feeder) {
      this.feeder = data.feeder
      reels.push(this)
      data.feeder.onmessage = (/** @type {MessageEvent} */ { data }) => this.hear(data)
    } else if (data.start !== undefined) {
      this.session = data.start
      given = []
    } else if (data.sound && data.session === this.session) given.push(data)
  }
}
/** @type {Reel[]} */
const reels = []
class Context {
  state = 'running'
  currentTime = 0
  destination = {}
  audioWorklet = { addModule: async () => {} }
  constructor(/** @type {{ sampleRate: number }} */ { sampleRate }) { this.sampleRate = sampleRate }
  async resume() {}
  async suspend() {}
  async close() {}
}

/** The sample on the tape at this frame, once it is there. @param {number} frame */
async function heard(frame) {
  for (let tries = 0; tries < 500; tries++, await wait(10)) {
    const piece = given.find((p) => p.at <= frame && frame < p.at + p.sound[0].length)
    if (piece) return Math.round((piece.sound[0][frame - piece.at] / SAMPLE) * 1000) / 1000
  }
  throw new Error(`nothing came for frame ${frame}`)
}

test('what the reel is given is as loud as the files say', async (t) => {
  /** @type {((data: any) => void)} */
  let toWorker = () => {}
  const page = new EventTarget()
  Object.assign(globalThis, {
    Worker: class { constructor() { return Object.assign(page, { postMessage: (/** @type {any} */ data) => setTimeout(() => toWorker(data)) }) } },
    AudioContext: Context, AudioWorkletNode: Reel, GainNode: Node, BiquadFilterNode: Node, AnalyserNode: Node,
    addEventListener: (/** @type {string} */ _, /** @type {(e: { data: any }) => void} */ f) => { toWorker = (data) => f({ data }) },
    postMessage: (/** @type {any} */ data) => void setTimeout(() => page.dispatchEvent(new MessageEvent('message', { data }))),
    fetch: async (/** @type {string} */ url, /** @type {{ headers: { range: string } } | undefined} */ how) => {
      const id = url.split('/').at(-1) ?? ''
      if (url.startsWith('/api/tracks/')) return new Response(JSON.stringify(songs(/** @type {keyof typeof DISCS} */ (id))))
      const [from, to] = (how?.headers.range ?? '').slice('bytes='.length).split('-').map(Number)
      return new Response(wav.subarray(from, to + 1), { status: 206, headers: { 'content-range': `bytes ${from}-${to}/${wav.length}` } })
    }
  })
  const { directPlayer } = await import('../src/players/direct.js')
  await import('../src/players/feeder.js')
  const player = directPlayer({ changed() {}, trouble: (/** @type {string} */ what) => assert.fail(what) }, { doc: null })
  const run = async (/** @type {string} */ album, /** @type {import('../src/players/player.js').Order | undefined} */ order = undefined) => {
    given = []
    await player.play(album, undefined, order)
  }
  const of = (/** @type {keyof typeof DISCS} */ album, /** @type {number} */ n) => ({ ...songs(album)[n], albumId: album })

  try {
    await t.test('one disc keeps its own quiet and loud songs: the album’s gain for all of them', async () => {
      await run('a')
      assert.deepEqual([await heard(0), await heard(RATE - 1), await heard(RATE), await heard(2 * RATE - 1)], [0.5, 0.5, 0.5, 0.5])
    })
    await t.test('among other discs each has its own, and it changes on the first sample of the next', async () => {
      await run('a', () => ({ songs: [of('a', 0), of('b', 0), of('a', 1)], index: 0 }))
      assert.deepEqual([await heard(0), await heard(RATE - 1), await heard(RATE), await heard(2 * RATE - 1), await heard(2 * RATE)], [0.25, 0.25, 0.75, 0.75, 2])
    })
    await t.test('another disc that was heard before does not make this one mixed', async () => {
      await run('a', () => ({ songs: [of('b', 0), of('a', 0), of('a', 1)], index: 1 }))
      assert.equal(await heard(0), 0.5)
    })
    await t.test('never past the highest sample, and no louder when that is not known', async () => {
      await run('loud')
      assert.equal(await heard(0), 2)
      await run('blind')
      assert.equal(await heard(0), 1)
    })
    await t.test('a file that says nothing is left as it is', async () => {
      await run('plain')
      assert.equal(await heard(0), 1)
    })
    await t.test('turned off, and on again, while it sounds', async () => {
      await run('a')
      assert.equal(await heard(0), 0.5)
      given = []
      player.even?.(false)
      assert.equal(await heard(0), 1)
      given = []
      player.even?.(true)
      assert.equal(await heard(0), 0.5)
    })
  } finally {
    toWorker({ quit: true })
    for (const reel of reels) reel.feeder?.close()
  }
})
