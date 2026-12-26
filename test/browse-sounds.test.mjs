import assert from 'node:assert/strict'
import test from 'node:test'
import { browseAction } from '../src/browse-sounds.js'
import { ACTIONS } from '../src/feedback.js'

test('the object in focus decides shelf sounds, including in a mixed row', () => {
  const disc = { id: 'imagined-disc', volume: undefined }
  const thin = { volume: { pages: 32 } }
  const thick = { volume: { pages: 600 } }
  for (const name of /** @type {const} */ (['next', 'view', 'order'])) {
    assert.equal(browseAction(disc, name, 0), ACTIONS[name])
    assert.match(browseAction(thin, name, 0).sound, /^shelf-crisp-/)
    assert.match(browseAction(thick, name, 0).sound, /^shelf-soft-/)
    assert.notEqual(browseAction(thin, name, 0).sound, browseAction(thin, name, 1).sound)
  }
  assert.equal(browseAction(thin, 'play', 0), ACTIONS.play)
  assert.equal(browseAction(null, 'next', 0), ACTIONS.next)
})

test('a mixed shelf sends each landed object to its own recording and keeps the gesture limit', async () => {
  let time = 1000
  /** @type {number[]} */
  const heard = []
  class Node {
    /** @param {unknown} _context @param {any} options */
    constructor(_context, options) { this.options = options; this.gain = { setTargetAtTime() {}, setValueAtTime() {}, linearRampToValueAtTime() {} } }
    /** @param {any} to */
    connect(to) { this.to = to; return to }
    start() { heard.push(this.options.buffer.value) }
    stop() {}
  }
  Object.assign(globalThis, { AudioBufferSourceNode: Node, GainNode: Node })
  const context = {
    state: 'running', currentTime: 0, sampleRate: 44100, destination: {},
    createBuffer: () => ({ value: 0, copyToChannel(/** @type {Float32Array} */ data) { this.value = data[0] } }),
    async resume() { this.state = 'running' }, async suspend() { this.state = 'suspended' }
  }
  const files = Object.fromEntries(Object.values(ACTIONS).map(({ sound }) => [sound, { data: new Float32Array([1]), gain: 1 }]))
  for (const size of ['crisp', 'soft']) for (const kind of ['next', 'view']) for (let i = 0; i < 4; i++) files[`shelf-${size}-${kind}-${i}`] = { data: new Float32Array([size === 'crisp' ? 2 : 3]), gain: 1 }
  const { createTouches } = await import('../src/touches.js')
  const touches = createTouches({ sound: { level: 1, muted: false }, now: { playing: false }, on: () => true, clock: () => time, rest: 1, open: async () => /** @type {any} */ ({ context, files }) })
  touches.prepare()
  await new Promise((resolve) => setTimeout(resolve, 0))
  touches.wake()
  await Promise.resolve()
  /** @param {number} goal @param {{ volume?: { pages?: number } } | null} thing */
  const see = (goal, thing) => touches.look({ id: null, opened: false, goal, busy: false, thing })
  see(0, null)
  time += 1000
  see(1, { volume: { pages: 32 } })
  time += 1000
  touches.did('view', { volume: { pages: 600 } })
  touches.did('button')
  time += 1000
  see(2, null)
  assert.deepEqual(heard, [2, 3, 1])
})
