// Repeat, as it is heard: the real worker that reads the songs ahead, and what it puts on the tape after each one.
// The files are a second of silence each, and the reel is made up.
import assert from 'node:assert/strict'
import { test } from 'node:test'

const RATE = 8000
const song = Buffer.alloc(44 + RATE * 2)
song.write('RIFF', 0)
song.writeUInt32LE(song.length - 8, 4)
song.write('WAVEfmt ', 8)
for (const [at, value] of [[16, 16], [24, RATE], [28, RATE * 2], [40, song.length - 44]]) song.writeUInt32LE(value, at)
for (const [at, value] of [[20, 1], [22, 1], [32, 2], [34, 16]]) song.writeUInt16LE(value, at)
song.write('data', 36)

/** @type {(data: any) => void} */
let hear = () => {}
/** @type {any[]} */
const told = []
let ended = false
/** @type {{ postMessage: (data: any) => void, onmessage: ((e: { data: any }) => void) | null }} */
const port = { postMessage(data) { ended ||= Boolean(data.end) }, onmessage: null }
const settle = () => new Promise((resolve) => setTimeout(resolve, 100))
const line = (/** @type {string} */ ids) => [...ids].map((id) => ({ id }))

Object.assign(globalThis, {
  addEventListener: (/** @type {string} */ _type, /** @type {(e: { data: any }) => void} */ listener) => { hear = (data) => listener({ data }) },
  postMessage: (/** @type {any} */ data) => void told.push(data),
  // A song named `x` cannot be read.
  fetch: async (/** @type {string} */ url, /** @type {{ headers: { range: string } }} */ { headers }) => {
    const [from, to] = headers.range.slice('bytes='.length).split('-').map(Number)
    const file = url.endsWith('/x') ? Buffer.from('not music') : song
    return new Response(file.subarray(from, to + 1), { status: 206, headers: { 'content-range': `bytes ${from}-${to}/${file.length}` } })
  }
})
await import('../src/players/feeder.js')

let runs = 0
/** @param {string} ids @param {string} repeat @param {number} [first] @param {number} [ahead] seconds read before they are heard */
async function start(ids, repeat, first = 0, ahead = 3.5) {
  const run = ++runs
  told.length = 0
  ended = false
  hear({ run, tracks: line(ids), first, at: 0, ahead, repeat })
  await settle()
  const rate = told.find((t) => t.rate)?.rate
  if (rate) hear({ reel: port, rate })
  await settle()
  return run
}
/** The songs on the tape from the one asked for on, in the order they will sound. @param {string} ids */
const next = (ids) => told.filter((t) => t.start && t.start.at >= 0).map((t) => t.start).sort((a, b) => a.at - b.at).map((s) => ids[s.index]).join('')
/** The reel goes on to here, in seconds. */
const reach = async (/** @type {number} */ run, /** @type {number} */ seconds) => {
  port.onmessage?.({ data: { session: run, played: seconds * RATE } })
  await settle()
}

test('after a song comes the next one, the same one, or past the last one the first', async () => {
  await start('ab', 'off')
  assert.deepEqual([next('ab'), ended], ['ab', true])
  await start('ab', 'song')
  assert.deepEqual([next('ab'), ended], ['aaaa', false], 'it comes round with no gap, and has no end')
  await start('ab', 'disc', 1)
  assert.deepEqual([next('ab'), ended], ['baba', false])
  await start('a', 'disc')
  assert.equal(next('a'), 'aaaa')
  hear({ quit: true })
})

test('a song that cannot be read is left out of what comes round, and a line of them ends', async () => {
  const run = await start('axb', 'disc')
  await reach(run, 2)
  assert.equal(next('axb'), 'ababab'.slice(0, next('axb').length))
  assert.ok(next('axb').length >= 5)
  assert.equal(told.filter((t) => t.broken).length, 1, 'it is said once, not each time round')
  await start('xab', 'song')
  assert.equal(next('xab'), 'aaaa', 'asked to repeat one that cannot be read: the one after it')
  for (const repeat of ['off', 'disc', 'song']) {
    await start('xx', repeat)
    assert.ok(told.some((t) => t.over), repeat)
  }
  hear({ quit: true })
})

test('repeat chosen while a song sounds is what comes after it', async () => {
  // Nothing but the song that sounds is on the tape: it goes on, and the next one is another.
  let run = await start('ab', 'off', 0, 0.05)
  hear({ session: run, repeat: 'song' })
  await reach(run, 0.99)
  assert.equal(next('ab'), 'aa')
  assert.ok(!told.some((t) => t.redo))
  // What comes after it was read already: it asks to start again.
  run = await start('ab', 'off')
  hear({ session: run, repeat: 'disc' })
  assert.ok(told.some((t) => t.redo && t.session === run))
  run = await start('ab', 'song')
  hear({ session: run, repeat: 'off' })
  assert.ok(told.some((t) => t.redo && t.session === run))
  hear({ quit: true })
})

test('a line changed under a disc that has come round asks to start again', async () => {
  const run = await start('ab', 'disc', 1)
  // The first of the line is on the tape after its last: it cannot be another without reading again.
  hear({ session: run, follow: line('cb'), after: 1 })
  assert.ok(told.some((t) => t.redo && t.session === run))
  hear({ quit: true })
})
