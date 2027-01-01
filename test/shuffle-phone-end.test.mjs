// "All music" chosen on Android as the last song ends. Android keeps that song as the current one once its queue has run out,
// and what is only added after it there does not sound by itself (DeviceTest.kt): the next one has to be played.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { shuffledPlayer } from '../src/players/shuffled.js'

const settle = () => new Promise((resolve) => setTimeout(resolve, 60))

test('the choice made as the last song ends: Android is told to play what it has next', async () => {
  const saved = { setInterval: globalThis.setInterval, BroadcastChannel: globalThis.BroadcastChannel, Worker: globalThis.Worker, document: globalThis.document, android: /** @type {any} */ (globalThis).android }
  /** @type {BroadcastChannel[]} */
  const channels = []
  /** @type {any[]} */
  const asked = []
  /** @type {any[]} */
  let queue = []
  let current = 0
  const say = (/** @type {boolean} */ ended) => {
    const song = queue[current]
    android.onmessage({ data: JSON.stringify({ event: 'now', playing: !ended, loading: false, ended, albumId: song.albumId, trackId: song.id, at: ended ? 60 : 0, of: 60 }) })
  }
  /** @type {any} */
  const android = {
    postMessage(/** @type {string} */ text) {
      const order = JSON.parse(text)
      asked.push(order)
      if (order.do === 'play') { queue = [...order.tracks]; current = order.index; queueMicrotask(() => say(false)) }
      // As the phone does it: the song that is current stays so, ended or not.
      if (order.do === 'line') { queue = [...order.tracks]; current = order.index }
      queueMicrotask(() => android.onmessage({ data: JSON.stringify({ id: order.id, ok: order.do === 'hello' ? { version: '0', android: '15', formats: [], volume: 1, insets: { top: 0, right: 0, bottom: 0, left: 0 }, now: { playing: false, loading: false, albumId: null, trackId: null, at: 0, of: 0 } } : {} }) }))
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
    const disc = (/** @type {string} */ id) => [{ id: `${id}0`, title: id, path: `/m/${id}`, seconds: 60, albumId: id, album: `Disc ${id}`, artist: `By ${id}` }]
    let come = () => {}
    const others = /** @type {Promise<void>} */ (new Promise((resolve) => { come = resolve }))
    const calls = '../android/web/calls.js'
    const library = await import(`${calls}?library`)
    library.serve(async (/** @type {{ url: string }} */ { url }) => {
      const [, , what, id] = url.split('/')
      if (what !== 'songs') return { status: 404, body: '{}' }
      if (id === 'b') await others
      return { body: JSON.stringify(disc(id)) }
    })
    const { createPlayer } = await import('../android/web/player.js')
    const player = shuffledPlayer((on) => createPlayer('android', on), { changed() {}, trouble() {} }, { albums: () => ['a', 'b'] })
    await player.play('a', 'a0')
    await settle()
    const chosen = player.setShuffle('all')
    await settle()
    say(true)
    await settle()
    come()
    await chosen
    await settle()
    const plays = asked.filter((o) => o.do === 'play')
    assert.equal(plays.length, 2, `nothing was told to sound: ${asked.map((o) => o.do)}`)
    assert.equal(plays[1].tracks[plays[1].index].id, 'b0')
    assert.equal(plays[1].paused, false)
  } finally {
    for (const channel of channels) channel.close()
    Object.assign(globalThis, saved)
  }
})
