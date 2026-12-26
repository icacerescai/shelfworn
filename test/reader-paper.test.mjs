import assert from 'node:assert/strict'
import { stat } from 'node:fs/promises'
import { test } from 'node:test'
import { createPaper, LOUD, piecesOf } from '../src/reader/paper.js'
import { TAKES } from '../src/reader/takes.js'

const RATE = 8000
const SETS = /** @type {const} */ (['soft', 'crisp'])
/** @typedef {import('../src/reader/paper.js').Sound} Sound */
/** A file of a set in which every take is loudest at a third of itself. @param {Sound} set */
function fileOf(set) {
  const marks = Object.values(TAKES[set]).flat()
  const file = new Float32Array(Math.ceil((Math.max(...marks.map(([from, long]) => from + long)) + 0.2) * RATE))
  for (const [from, long] of marks) for (let i = 0; i < long * RATE; i++) file[Math.round(from * RATE) + i] = Math.abs(i / RATE - long / 3) < 0.01 ? 0.5 : 0.01
  return file
}
const files = { soft: fileOf('soft'), crisp: fileOf('crisp') }
const brought = async (/** @type {Sound} */ set) => ({ data: files[set], rate: RATE })

/** Sound that nobody hears, and that writes down what was asked of it. */
function ears() {
  /** @type {{ buffer: any, rate: number, from: number, at: number, loud: () => number }[]} */
  const heard = []
  /** The loops that are going round. @type {Set<any>} */
  const loops = new Set()
  const param = (value = 0) => ({ value, setTargetAtTime(/** @type {number} */ to) { this.value = to }, setValueAtTime(/** @type {number} */ to) { this.value = to }, linearRampToValueAtTime(/** @type {number} */ to) { this.value = to } })
  class Node {
    /** @type {any} */ to = null
    /** @param {any} _ @param {any} how */
    constructor(_, how = {}) { Object.assign(this, { buffer: how.buffer, loop: how.loop, gain: param(how.gain), frequency: param(how.frequency), playbackRate: param(how.playbackRate ?? 1) }) }
    connect(/** @type {any} */ to) { return this.to = to }
    start(at = 0, from = 0) {
      const own = /** @type {any} */ (this)
      if (own.loop) loops.add(own)
      else heard.push({ buffer: own.buffer, rate: own.playbackRate.value, from, at, loud: () => own.to.gain.value })
    }
    stop() { loops.delete(this) }
    disconnect() {}
  }
  Object.assign(globalThis, { GainNode: Node, BiquadFilterNode: Node, AudioBufferSourceNode: Node })
  const context = /** @type {any} */ ({ currentTime: 0, state: 'running', destination: {}, createBuffer: (/** @type {number} */ _, /** @type {number} */ length, /** @type {number} */ rate) => ({ length, rate, copyToChannel() {} }) })
  return { heard, loops, context }
}
const settled = () => new Promise((done) => setTimeout(done, 5))
/** @param {{ volume?: number, takes?: typeof brought }} [how] */
async function paperWith({ volume = 0.6, takes = brought } = {}) {
  const { heard, loops, context } = ears()
  const paper = createPaper({ context: () => context, volume: () => volume, takes, later: /** @type {any} */ (() => 1) })
  paper.ready()
  await settled()
  return { paper, heard, loops }
}
const long = (/** @type {{ buffer: any }} */ { buffer }) => buffer.length / RATE
const isOne = (/** @type {{ buffer: any }} */ one, /** @type {import('../src/reader/paper.js').Take} */ name, /** @type {Sound} */ set = 'crisp') => TAKES[set][name].some(([, l]) => Math.abs(l - long(one)) < 0.001)

test('the takes lie one after another in the file of each set, with silence between them, and the files are there', async () => {
  for (const set of SETS) {
    const all = Object.values(TAKES[set]).flat().sort((a, b) => a[0] - b[0])
    for (let i = 1; i < all.length; i++) assert.ok(all[i][0] - (all[i - 1][0] + all[i - 1][1]) > 0.05, `${set}: ${all[i]} is over the one before`)
    const { size } = await stat(new URL(`../public/paper/${set}.mp3`, import.meta.url))
    assert.ok(size > 50_000 && size < 300_000, `${set}: ${size} bytes`)
  }
})

test('no two takes of another kind or set are as long: that is how the checks tell what was heard', () => {
  /** @type {Map<number, string>} */
  const seen = new Map()
  for (const set of SETS) {
    for (const [name, some] of Object.entries(TAKES[set])) for (const [, own] of some) assert.equal(seen.set(own, seen.get(own) ?? `${set} ${name}`).get(own), `${set} ${name}`)
  }
})

test('each one is cut whole, and it is known where it is loudest', () => {
  for (const set of SETS) {
    for (const [name, some] of Object.entries(piecesOf(files[set], RATE, set))) {
      some.forEach(({ data, loudest }, i) => {
        const [, own] = TAKES[set][/** @type {import('../src/reader/paper.js').Take} */ (name)][i]
        assert.ok(Math.abs(data.length / RATE - own) < 0.002)
        assert.ok(Math.abs(loudest - own / 3) < 0.03, `${set} ${name} ${i}: ${loudest} and not ${own / 3}`)
      })
    }
  }
})

test('there are several takes of what is heard again and again, and none comes twice in a row', async () => {
  for (const set of SETS) for (const name of /** @type {const} */ (['turns', 'quick', 'flicks'])) assert.ok(TAKES[set][name].length >= 4)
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

test('both sizes are ready before the first volume is taken out', async () => {
  const { heard, context } = ears()
  const asked = /** @type {Sound[]} */ ([])
  const paper = createPaper({ context: () => context, volume: () => 0.6, takes: (set) => { asked.push(set); return brought(set) }, later: /** @type {any} */ (() => 1) })
  paper.prepare()
  await settled()
  assert.deepEqual(asked.sort(), ['crisp', 'soft'])
  paper.holds({ pages: 450 })
  paper.out()
  assert.ok(heard.length === 1 && isOne(heard[0], 'out', 'soft'), 'the large volume sounds on the tap')
})

test('a volume is heard with the set of its size, and only that one is brought and kept', async () => {
  /** @type {Sound[]} */
  const asked = []
  const { paper, heard, loops } = await paperWith({ takes: (set) => { asked.push(set); return brought(set) } })
  const turned = async (/** @type {number} */ pages) => {
    paper.holds({ pages })
    paper.out()
    await settled()
    paper.turn()
    return heard.splice(0)
  }
  for (const [pages, set] of /** @type {const} */ ([[200, 'crisp'], [400, 'soft'], [640, 'soft'], [32, 'crisp']])) {
    const [out, page] = await turned(pages)
    assert.ok(isOne(out, 'out', set) && isOne(page, 'quick', set), `${pages}: ${long(out)}, ${long(page)}`)
    assert.equal(loops.size, 1)
    assert.equal(long([...loops][0]), TAKES[set].rustle[0][1])
  }
  assert.deepEqual(asked, ['crisp', 'soft', 'crisp'])
})

test('a volume of the other size, taken before the first set came, is not heard with it', async () => {
  /** @type {(() => void)[]} */
  const come = []
  const { paper, heard, loops } = await paperWith({ takes: (set) => new Promise((done) => come.push(() => done(brought(set)))) })
  paper.holds({ pages: 500 })
  paper.out()
  for (const one of come.reverse()) one() // the first one asked for is the last to come
  await settled()
  assert.ok(heard.length === 1 && isOne(heard[0], 'out', 'soft'))
  assert.equal(loops.size, 1)
})

test('a set that is slow to come is still heard as the volume comes out, and not as anything else', async () => {
  for (const [what, many] of /** @type {const} */ ([['out', 1], ['open', 0]])) {
    const { paper, heard } = await paperWith({ takes: (set) => new Promise((done) => setTimeout(() => done(brought(set)), 500)) })
    paper[what]()
    await new Promise((done) => setTimeout(done, 600))
    assert.equal(heard.length, many, what)
  }
})

test('with the sound off nothing is asked for', async () => {
  let asked = 0
  const { paper, heard } = await paperWith({ volume: 0, takes: (set) => { asked++; return brought(set) } })
  paper.holds({ pages: 500 })
  paper.turn()
  paper.out()
  assert.equal(asked + heard.length, 0)
})

test('recordings that do not come break nothing, and are asked for again', async () => {
  let asked = 0
  const { paper, heard } = await paperWith({ takes: async (set) => {
    if (!asked++) throw new Error('no')
    return brought(set)
  } })
  paper.turn()
  await settled()
  assert.equal(asked, 2)
  assert.equal(heard.length, 1, 'the one that was asked for meanwhile, a moment ago, is heard')
})

test('it is quieter than music, which is at about -14 dB', () => {
  // The loudest stretch of a turn, at the loudest it is played and the volume it comes with. A soft take is made as loud as 0.2, and a
  // crisp one as loud as that to the ear.
  const most = 0.2 * 0.58 * LOUD * 0.6 ** 2
  assert.ok(20 * Math.log10(most) < -26, `${20 * Math.log10(most)} dB`)
})
