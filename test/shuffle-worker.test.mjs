// The real worker that reads the songs ahead: the line past the one that sounds is changed under it, or, when it
// had read past it already, it asks to start again. The files are one silent song, and the reel is made up.
import assert from 'node:assert/strict'
import { test } from 'node:test'

/** Ten seconds of silence, longer than what is read at once. A WAV needs no decoder of the browser's. */
const song = Buffer.alloc(44 + 8000 * 10 * 2)
song.write('RIFF', 0)
song.writeUInt32LE(song.length - 8, 4)
song.write('WAVEfmt ', 8)
for (const [at, value] of [[16, 16], [24, 8000], [28, 16000], [40, song.length - 44]]) song.writeUInt32LE(value, at)
for (const [at, value] of [[20, 1], [22, 1], [32, 2], [34, 16]]) song.writeUInt16LE(value, at)
song.write('data', 36)
/** @type {(data: any) => void} */
let hear = () => {}
/** @type {any[]} */
const told = []
/** @type {string[]} */
const opened = []
const settle = () => new Promise((resolve) => setTimeout(resolve, 150))

test('a line changed past the song that sounds is what is read next', async () => {
  const saved = { fetch: globalThis.fetch }
  Object.assign(globalThis, {
    addEventListener: (/** @type {string} */ _type, /** @type {(e: { data: any }) => void} */ listener) => { hear = (data) => listener({ data }) },
    postMessage: (/** @type {any} */ data) => void told.push(data),
    fetch: async (/** @type {string} */ url, /** @type {{ headers: { range: string } }} */ { headers }) => {
      const id = url.split('/').at(-1) ?? ''
      if (!opened.includes(id)) opened.push(id)
      const [from, to] = headers.range.slice('bytes='.length).split('-').map(Number)
      return new Response(song.subarray(from, to + 1), { status: 206, headers: { 'content-range': `bytes ${from}-${to}/${song.length}` } })
    }
  })
  await import('../src/players/feeder.js')
  /** @type {{ postMessage: () => void, onmessage: ((e: { data: any }) => void) | null }} */
  const port = { postMessage() {}, onmessage: null }
  const line = (/** @type {string[]} */ ids) => ids.map((id) => ({ id }))
  const start = async (/** @type {number} */ run, /** @type {string[]} */ ids, /** @type {number} */ ahead) => {
    told.length = opened.length = 0
    hear({ run, tracks: line(ids), first: 0, at: 0, ahead })
    await settle()
    const rate = told.find((t) => t.rate)?.rate
    if (rate) hear({ reel: port, rate })
    await settle()
  }
  try {
    // Nothing kept ahead: it has read no further than the song that sounds.
    await start(1, ['a', 'b'], 0.05)
    assert.deepEqual(opened, ['a'])
    hear({ session: 1, follow: line(['a', 'c']), after: 0 })
    // The reel goes on to the end of the first: it has to read what follows.
    port.onmessage?.({ data: { session: 1, played: 79_999 } })
    await settle()
    assert.deepEqual(opened, ['a', 'c'])
    assert.ok(!told.some((t) => t.redo))

    // All of it is ahead at once: what follows was read before the change came.
    await start(2, ['a', 'b'], 30)
    assert.deepEqual(opened, ['a', 'b'])
    hear({ session: 2, follow: line(['a', 'c']), after: 0 })
    assert.ok(told.some((t) => t.redo && t.session === 2))
    // One for a run that is over is nobody's.
    told.length = 0
    hear({ session: 1, follow: line(['a', 'c']), after: 0 })
    assert.deepEqual(told, [])
  } finally {
    hear({ quit: true })
    Object.assign(globalThis, saved)
  }
})
