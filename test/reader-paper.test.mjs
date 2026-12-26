import assert from 'node:assert/strict'
import { stat } from 'node:fs/promises'
import { test } from 'node:test'
import { createPaper, LOUD, piecesOf } from '../src/reader/paper.js'
import { TAKES } from '../src/reader/takes.js'

const RATE = 8000
const marks = Object.values(TAKES).flat()
const ends = Math.max(...marks.map(([from, long]) => from + long))
/** A file in which every take is loudest at a third of itself. */
const file = new Float32Array(Math.ceil((ends + 0.2) * RATE))
for (const [from, long] of marks) for (let i = 0; i < long * RATE; i++) file[Math.round(from * RATE) + i] = Math.abs(i / RATE - long / 3) < 0.01 ? 0.5 : 0.01

/** Sound that nobody hears, and that writes down what was asked of it. */
function ears() {
  /** @type {{ buffer: any, rate: number, from: number, at: number, loud: () => number }[]} */
  const heard = []
  const param = (value = 0) => ({ value, setTargetAtTime(/** @type {number} */ to) { this.value = to }, setValueAtTime(/** @type {number} */ to) { this.value = to }, linearRampToValueAtTime(/** @type {number} */ to) { this.value = to } })
  class Node {
    /** @type {any} */ to = null
    /** @param {any} _ @param {any} how */
    constructor(_, how = {}) { Object.assign(this, { buffer: how.buffer, loop: how.loop, gain: param(how.gain), frequency: param(how.frequency), playbackRate: param(how.playbackRate ?? 1) }) }
    connect(/** @type {any} */ to) { return this.to = to }
    start(at = 0, from = 0) {
      const own = /** @type {any} */ (this)
      if (!own.loop) heard.push({ buffer: own.buffer, rate: own.playbackRate.value, from, at, loud: () => own.to.gain.value })
    }
  }
  Object.assign(globalThis, { GainNode: Node, BiquadFilterNode: Node, AudioBufferSourceNode: Node })
  const context = /** @type {any} */ ({ currentTime: 0, state: 'running', destination: {}, createBuffer: (/** @type {number} */ _, /** @type {number} */ length, /** @type {number} */ rate) => ({ length, rate, copyToChannel() {} }) })
  return { heard, context }
}
const settled = () => new Promise((done) => setTimeout(done, 5))
/** @param {{ volume?: number, takes?: () => Promise<{ data: Float32Array, rate: number }> }} [how] */
async function paperWith({ volume = 0.6, takes = async () => ({ data: file, rate: RATE }) } = {}) {
  const { heard, context } = ears()
  const paper = createPaper({ context: () => context, volume: () => volume, takes, later: /** @type {any} */ (() => 1) })
  paper.ready()
  await settled()
  return { paper, heard }
}
const long = (/** @type {{ buffer: any }} */ { buffer }) => buffer.length / RATE
const isOne = (/** @type {{ buffer: any }} */ one, /** @type {keyof typeof TAKES} */ name) => TAKES[name].some(([, l]) => Math.abs(l - long(one)) < 0.001)

test('the takes lie one after another in the file, with silence between them, and the file is there', async () => {
  const all = [...marks].sort((a, b) => a[0] - b[0])
  for (let i = 1; i < all.length; i++) assert.ok(all[i][0] - (all[i - 1][0] + all[i - 1][1]) > 0.05, `${all[i]} is over the one before`)
  const { size } = await stat(new URL('../public/paper/pages.mp3', import.meta.url))
  assert.ok(size > 50_000 && size < 300_000, `${size} bytes`)
})

test('no two kinds of take are as long: that is how the checks tell what was heard', () => {
  /** @type {Map<number, string>} */
  const seen = new Map()
  for (const [name, some] of Object.entries(TAKES)) for (const [, own] of some) assert.equal(seen.set(own, seen.get(own) ?? name).get(own), name)
})

test('each one is cut whole, and it is known where it is loudest', () => {
  const pieces = piecesOf(file, RATE)
  for (const [name, some] of Object.entries(pieces)) {
    some.forEach(({ data, loudest }, i) => {
      const [, own] = TAKES[/** @type {keyof typeof TAKES} */ (name)][i]
      assert.ok(Math.abs(data.length / RATE - own) < 0.002)
      assert.ok(Math.abs(loudest - own / 3) < 0.03, `${name} ${i}: ${loudest} and not ${own / 3}`)
    })
  }
})

test('there are several takes of what is heard again and again, and none comes twice in a row', async () => {
  for (const name of /** @type {const} */ (['turns', 'quick', 'flicks'])) assert.ok(TAKES[name].length >= 4)
  const { paper, heard } = await paperWith()
  for (let i = 0; i < 9; i++) paper.turn()
  assert.equal(heard.length, 9)
  for (let i = 1; i < 9; i++) assert.notEqual(heard[i].buffer, heard[i - 1].buffer)
})

test('a quick turn and a slow one are not the same, and a page that is almost down only lies down', async () => {
  const { paper, heard } = await paperWith()
  paper.turn(12)
  paper.turn(1, 0.6)
  paper.turn(1, 0.1)
  assert.ok(isOne(heard[0], 'quick') && heard[0].from === 0)
  assert.ok(isOne(heard[1], 'turns'))
  assert.ok(heard[1].from > 0, 'it was let go of on its way: the lift is over')
  assert.ok(isOne(heard[2], 'flicks'))
  assert.ok(heard[0].loud() > heard[1].loud() && heard[1].loud() > heard[2].loud())
})

test('taken out, opened, shut and put back are each heard as what they are', async () => {
  const { paper, heard } = await paperWith()
  for (const what of /** @type {const} */ (['out', 'open', 'close', 'back'])) {
    paper[what]()
    assert.ok(isOne(/** @type {any} */ (heard.at(-1)), what), what)
  }
  paper.out(0)
  assert.equal(heard.length, 4, 'with the sounds of the shelf off it is heard')
})

test('with the sound off nothing is asked for', async () => {
  let asked = 0
  const { paper, heard } = await paperWith({ volume: 0, takes: async () => { asked++; return { data: file, rate: RATE } } })
  paper.turn()
  paper.out()
  assert.equal(asked + heard.length, 0)
})

test('recordings that do not come break nothing, and are asked for again', async () => {
  let asked = 0
  const { paper, heard } = await paperWith({ takes: async () => {
    if (!asked++) throw new Error('no')
    return { data: file, rate: RATE }
  } })
  paper.turn()
  await settled()
  assert.equal(asked, 2)
  assert.equal(heard.length, 1, 'the one that was asked for meanwhile, a moment ago, is heard')
})

test('it is quieter than music, which is at about -14 dB', () => {
  // The loudest stretch of a turn, at the loudest it is played and the volume it comes with. Every take is made as loud as 0.2.
  const most = 0.2 * 0.58 * LOUD * 0.6 ** 2
  assert.ok(20 * Math.log10(most) < -26, `${20 * Math.log10(most)} dB`)
})
