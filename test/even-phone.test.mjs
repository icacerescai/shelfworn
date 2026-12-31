// Even volume on a telephone: the page tells Android how loud each song of its line is to be, and whether to.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { setTimeout as wait } from 'node:timers/promises'

test('each song goes to Android with its level, never above what the telephone can do', async () => {
  const half = 20 * Math.log10(0.5)
  const songs = [
    { id: 'quiet', gain: { album: 6, albumPeak: 0.1 } },
    { id: 'loud', gain: { album: half } },
    { id: 'plain' }
  ].map((song) => ({ ...song, title: song.id, path: song.id, seconds: 100, albumId: 'disc', album: 'Disc', artist: 'Ana' }))
  /** @type {any[]} */
  const asked = []
  /** @type {any} */
  const android = { postMessage(/** @type {string} */ text) {
    const order = JSON.parse(text)
    asked.push(order)
    setTimeout(() => android.onmessage({ data: JSON.stringify({ id: order.id, ok: order.do === 'hello' ? { version: '0', android: '15', formats: [], now: { playing: false, loading: false, trackId: null, albumId: null, at: 0, of: 0 }, volume: 1, insets: {} } : {} }) }))
  } }
  Object.assign(globalThis, {
    android, Worker: class {}, BroadcastChannel: class { postMessage() {} addEventListener() {} },
    document: { addEventListener() {}, documentElement: { style: { setProperty() {} }, dataset: {}, classList: { toggle() {} } }, querySelector: () => null },
    matchMedia: () => ({ matches: false, addEventListener() {} })
  })
  const { createPlayer } = await import('../android/web/player.js')
  const player = createPlayer('', { changed() {}, trouble: (/** @type {string} */ what) => assert.fail(what) })
  player.follow?.(songs, 0)
  await wait(20)
  const { tracks } = asked.find((order) => order.do === 'line')
  assert.deepEqual(tracks.map((/** @type {any} */ t) => Math.round(t.level * 1000) / 1000), [1.995, 0.5, 1], 'the service keeps it to 1')
  player.even?.(false)
  await wait(5)
  assert.deepEqual(asked.filter((order) => order.do === 'even').map((order) => order.on), [false])
})
