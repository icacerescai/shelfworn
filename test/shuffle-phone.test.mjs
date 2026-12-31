// Android starts with a small line, then holds a disc whole or a bounded part of a shuffled collection.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { shuffledPlayer } from '../src/players/shuffled.js'

const settle = () => new Promise((resolve) => setTimeout(resolve, 60))
/** On a busy PC what is asked last comes long after that. @param {() => boolean} what */
const until = async (what) => { for (const end = Date.now() + 10000; !what() && Date.now() < end;) await settle() }

test('Android fills its line in pieces, and cancels obsolete pieces', async () => {
  const saved = { setInterval: globalThis.setInterval, BroadcastChannel: globalThis.BroadcastChannel, Worker: globalThis.Worker, document: globalThis.document, android: /** @type {any} */ (globalThis).android }
  /** @type {BroadcastChannel[]} */
  const channels = []
  /** @type {any[]} */
  const asked = []
  /** @type {any[]} */
  let queue = []
  let current = 0
  let version = 0
  let hold = false
  let refuse = false
  /** @type {(() => void) | null} */
  let release = null
  let albumRequests = 0
  /** @type {any} */
  const android = {
    postMessage(/** @type {string} */ text) {
      const order = JSON.parse(text)
      asked.push(order)
      const answer = (/** @type {any} */ ok = {}) => queueMicrotask(() => android.onmessage({ data: JSON.stringify({ id: order.id, ok }) }))
      const fail = () => queueMicrotask(() => android.onmessage({ data: JSON.stringify({ id: order.id, error: 'failed' }) }))
      const say = () => {
        const song = queue[current]
        android.onmessage({ data: JSON.stringify({ event: 'now', playing: true, loading: false, albumId: song.albumId, trackId: song.id, at: 0, of: 60 }) })
      }
      if (['play', 'line', 'cancelLine'].includes(order.do)) version++
      if (order.do === 'play') { queue = [...order.tracks]; current = order.index; queueMicrotask(say); answer(); return }
      if (order.do === 'line') {
        if (queue[current]?.id !== order.tracks[order.index]?.id) return fail()
        queue = [...order.tracks]; current = order.index; answer(); return
      }
      if (order.do === 'skip') { current = Math.min(queue.length - 1, current + 1); queueMicrotask(say); answer(); return }
      if (order.do === 'extend') {
        if (refuse) { refuse = false; return fail() }
        const old = version
        const apply = () => {
          if (old !== version || queue[order.before ? 0 : queue.length - 1]?.id !== order.edge) return fail()
          if (order.before) { queue = [...order.tracks, ...queue]; current += order.tracks.length }
          else queue.push(...order.tracks)
          answer()
        }
        if (hold) { release = apply; return }
        queueMicrotask(apply); return
      }
      answer(order.do === 'hello' ? { version: '0', android: '15', formats: [], volume: 1, insets: { top: 0, right: 0, bottom: 0, left: 0 }, now: { playing: false, loading: false, albumId: null, trackId: null, at: 0, of: 0 } } : {})
    }
  }
  Object.assign(globalThis, {
    android, Worker: class {}, document: { documentElement: { lang: 'en', style: { setProperty() {} } }, addEventListener() {} },
    // What was asked and never answered is asked for ever, which would keep a test that failed from ending.
    setInterval: (/** @type {[() => void, number]} */ ...how) => saved.setInterval(...how).unref(),
    BroadcastChannel: class extends saved.BroadcastChannel {
      constructor(/** @type {string} */ name) { super(name); channels.push(this) }
    }
  })
  try {
    const make = (/** @type {string} */ id, /** @type {number} */ n) => Array.from({ length: n }, (_, i) => ({ id: `${id}${i}`, title: `${id} ${i}`, path: `/m/${id}/${i}`, seconds: 60, albumId: id, album: `Disc ${id}`, artist: `By ${id}` }))
    const discs = { a: make('a', 99), b: make('b', 10000) }
    const calls = '../android/web/calls.js'
    const library = await import(`${calls}?library`)
    library.serve(async (/** @type {{ url: string }} */ { url }) => {
      const [, , what, id] = url.split('/')
      if (what === 'albums') { albumRequests++; return { body: '[]' } }
      if (what === 'songs') return { body: JSON.stringify(discs[/** @type {'a' | 'b'} */ (id)]) }
      return { status: 404, body: '{}' }
    })
    const { createPlayer } = await import('../android/web/player.js')
    const listener = { changed() {}, trouble() {} }
    const player = createPlayer('android', listener)
    await player.play('a')
    await settle()
    assert.equal(asked.find((o) => o.do === 'play').tracks.length, 41)
    assert.deepEqual(queue.map((t) => t.id), discs.a.map((t) => t.id), 'the disc is whole after pieces arrive')
    assert.ok(asked.filter((o) => o.do === 'extend').every((o) => o.tracks.length <= 40))
    const beforeRestart = asked.length
    createPlayer('android', listener)
    await settle()
    assert.equal(asked.length, beforeRestart, 'reopening the page changes nothing in Android')
    assert.equal(queue.length, 99)

    // What repeats is Android's to do, and it is told again with each order to play: its service may have started anew.
    player.loop?.('disc')
    await player.play('a')
    await settle()
    assert.deepEqual(asked.slice(beforeRestart).filter((o) => o.do === 'repeat').map((o) => o.mode), ['disc', 'disc'])
    player.loop?.('off')

    // A refused piece is retried after the next song.
    refuse = true
    await player.play('a')
    await settle()
    assert.equal(queue.length, 41)
    current = 1
    android.onmessage({ data: JSON.stringify({ event: 'now', playing: true, loading: false, albumId: 'a', trackId: 'a1', at: 0, of: 60 }) })
    await settle()
    assert.equal(queue.length, 99)

    // Starting in the middle also sends the earlier part, without moving the current song.
    await player.play('a', 'a75')
    await settle()
    assert.deepEqual(queue.map((t) => t.id), discs.a.map((t) => t.id))
    assert.equal(queue[current].id, 'a75')

    const shuffled = shuffledPlayer((on) => createPlayer('android', on), listener, { mode: 'all', albums: () => ['b'], random: () => 0.5 })
    await shuffled.play('b', 'b0')
    await settle()
    const big = asked.findLast((o) => o.do === 'play')
    assert.equal(big.tracks.length, 41, 'first sound does not wait for the whole collection')
    assert.equal(queue.length, 501, 'only 500 ahead are held')
    assert.equal(albumRequests, 0)
    for (const t of big.tracks) assert.deepEqual([t.albumId, t.album, t.artist], ['b', 'Disc b', 'By b'])
    assert.equal(shuffled.line?.()?.songs.length, 10000)
    assert.equal(new Set(shuffled.line?.()?.songs.map((s) => s.id)).size, 10000)
    const artwork = () => asked.some((o) => o.do === 'artwork' && o.albumId === 'b')
    await until(artwork)
    assert.ok(artwork())
    const oldLine = shuffled.line?.()
    current = 41
    const moved = queue[current]
    android.onmessage({ data: JSON.stringify({ event: 'now', playing: true, loading: false, albumId: moved.albumId, trackId: moved.id, at: 0, of: 60 }) })
    await settle()
    assert.equal(shuffled.line?.()?.index, 41)
    assert.ok(queue.length <= 521, 'the queue stays bounded as the collection advances')
    assert.equal(queue[current].id, oldLine?.songs[41].id, 'refilling does not change the current song')
    assert.ok(queue.some((t) => t.id === oldLine?.songs[541].id), 'the collection is refilled ahead')
    await shuffled.play('b', 'b3')
    await settle()
    const again = asked.findLast((o) => o.do === 'play')
    assert.deepEqual(again.tracks.slice(0, again.index).map((/** @type {any} */ t) => t.id), ['b0', oldLine?.songs[41].id], 'back follows what sounded')

    // The native side can still be resolving a piece when a skip is made.
    hold = true
    await player.play('a')
    await settle()
    assert.equal(queue.length, 41)
    assert.ok(release)
    const heldRelease = /** @type {() => void} */ (release)
    await player.skip(1)
    hold = false
    heldRelease()
    await settle()
    assert.deepEqual(queue.map((t) => t.id), discs.a.map((t) => t.id), 'the piece goes on after the skip')
    assert.equal(queue[current].id, 'a1')

    // A new order invalidates a piece already being resolved.
    hold = true
    await player.play('a')
    await settle()
    const obsolete = /** @type {() => void} */ (release)
    hold = false
    await player.play('a', 'a75')
    await settle()
    obsolete()
    await settle()
    assert.equal(queue[current].id, 'a75')
    assert.deepEqual(queue.map((t) => t.id), discs.a.map((t) => t.id))

    // Changing shuffle cancels the previous fill even while the new order is being made.
    const changing = shuffledPlayer((on) => createPlayer('android', on), listener, { mode: 'all', albums: () => ['a'], random: () => 0.5 })
    hold = true
    await changing.play('a', 'a0')
    await settle()
    const oldPiece = /** @type {() => void} */ (release)
    hold = false
    await changing.setShuffle('disc')
    await settle()
    oldPiece()
    await settle()
    assert.equal(queue.length, 99)
    assert.equal(new Set(queue.map((t) => t.id)).size, 99)
    assert.equal(queue[current].id, 'a0')
  } finally {
    for (const one of channels) one.close()
    Object.assign(globalThis, saved)
  }
})
