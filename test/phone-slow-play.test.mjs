import assert from 'node:assert/strict'
import { test } from 'node:test'
import { shuffledPlayer } from '../src/players/shuffled.js'

const settle = () => new Promise((resolve) => setTimeout(resolve, 30))
const until = async (/** @type {() => boolean} */ ready) => { for (let i = 0; i < 100 && !ready(); i++) await settle(); assert.ok(ready(), 'the native play arrived') }

test('a slow native play survives next and a shuffle change', async () => {
  const saved = { BroadcastChannel: globalThis.BroadcastChannel, Worker: globalThis.Worker, document: globalThis.document, android: /** @type {any} */ (globalThis).android }
  /** @type {BroadcastChannel[]} */ const channels = []
  /** @type {any[]} */ const orders = []
  /** @type {any[]} */ let queue = []
  let current = 0
  let playVersion = 0
  let slow = false
  /** @type {(() => void) | null} */ let finish = null
  /** @type {string[]} */ const trouble = []
  /** What is on its way, each time the page is told that it is another. @type {string[]} */ const shown = []
  /** @type {any} */ const android = {
    postMessage(/** @type {string} */ text) {
      const msg = JSON.parse(text)
      orders.push(msg)
      const reply = (/** @type {any} */ value = {}) => queueMicrotask(() => android.onmessage({ data: JSON.stringify({ id: msg.id, ok: value }) }))
      const failed = () => queueMicrotask(() => android.onmessage({ data: JSON.stringify({ id: msg.id, error: 'failed' }) }))
      const now = () => { const t = queue[current]; if (t) android.onmessage({ data: JSON.stringify({ event: 'now', trackId: t.id, albumId: t.albumId, playing: true, loading: false, at: 0, of: 60 }) }) }
      if (msg.do === 'play') {
        playVersion++
        const version = playVersion
        const apply = () => {
          if (version !== playVersion) return failed()
          queue = [...msg.tracks]; current = msg.index; queueMicrotask(now); reply()
        }
        if (slow) { finish = apply; return }
        apply(); return
      }
      if (msg.do === 'skip') { current = Math.min(current + 1, queue.length - 1); queueMicrotask(now) }
      if (msg.do === 'line') {
        if (queue[current]?.id !== msg.tracks[msg.index]?.id) return failed()
        queue = [...msg.tracks]; current = msg.index
      }
      if (msg.do === 'extend') {
        if (queue[msg.before ? 0 : queue.length - 1]?.id !== msg.edge) return failed()
        if (msg.before) { queue = [...msg.tracks, ...queue]; current += msg.tracks.length }
        else queue.push(...msg.tracks)
      }
      reply(msg.do === 'hello' ? { version: '0', android: '15', formats: [], volume: 1, insets: { top: 0, right: 0, bottom: 0, left: 0 }, now: { playing: false, loading: false, albumId: null, trackId: null, at: 0, of: 0 } } : {})
    }
  }
  Object.assign(globalThis, { android, Worker: class {}, document: { documentElement: { lang: 'en', style: { setProperty() {} } }, addEventListener() {} }, BroadcastChannel: class extends saved.BroadcastChannel { constructor(/** @type {string} */ name) { super(name); channels.push(this) } } })
  try {
    const calls = '../android/web/calls.js'
    const library = await import(`${calls}?slow-library`)
    const tracks = Array.from({ length: 12 }, (_, i) => ({ id: `a${i}`, title: `Track ${i}`, path: `/m/${i}`, seconds: 60, albumId: 'a', album: 'Disc', artist: 'Artist' }))
    library.serve(async (/** @type {{ url: string }} */ { url }) => url.startsWith('/api/songs/') ? { body: JSON.stringify(tracks) } : { status: 404, body: '{}' })
    const { createPlayer } = await import('../android/web/player.js')
    const player = shuffledPlayer((on) => createPlayer('android', on), { changed() {}, waits: () => shown.push(player.coming?.() ? (player.coming?.()?.held ? 'held' : 'coming') : 'nothing'), trouble: (what) => trouble.push(what) }, { albums: () => ['a'], random: () => 0 })
    await player.play('a'); await settle()
    assert.deepEqual(shown, ['coming', 'nothing'])
    slow = true
    shown.length = 0
    const held = player.play('a', 'a2')
    assert.deepEqual(shown, ['coming'], 'the page is told at once, before Android answers')
    await until(() => Boolean(finish))
    await player.pause(); await player.resume()
    assert.deepEqual(shown, ['coming', 'held', 'coming'])
    const come = /** @type {() => void} */ (/** @type {unknown} */ (finish)); finish = null; come()
    await held; await settle()
    assert.deepEqual(shown, ['coming', 'held', 'coming', 'nothing'])
    const first = player.play('a', 'a3')
    await until(() => Boolean(finish))
    const beforeSkip = orders.length
    await player.skip(1)
    const skipOrders = orders.slice(beforeSkip).map((o) => o.do)
    const done = /** @type {() => void} */ (/** @type {unknown} */ (finish)); finish = null; slow = false; done()
    await first; await settle()
    const afterSkip = queue[current]?.id
    const afterSkipTrouble = [...trouble]

    slow = true
    const second = player.play('a', 'a4')
    await until(() => Boolean(finish))
    const change = player.setShuffle('disc')
    const doneAgain = /** @type {() => void} */ (/** @type {unknown} */ (finish)); finish = null; slow = false; doneAgain()
    await Promise.all([second, change]); await settle()
    const afterShuffle = queue[current]?.id
    const shuffled = queue.map((t) => t.id).join(',') !== tracks.map((t) => t.id).join(',')

    slow = true
    const oldPlay = player.play('a', 'a5')
    await until(() => Boolean(finish))
    const oldDone = /** @type {() => void} */ (/** @type {unknown} */ (finish)); finish = null; slow = false
    await player.play('a', 'a6')
    oldDone()
    await oldPlay; await settle()
    assert.deepEqual({ skipOrders, afterSkip, afterSkipTrouble, afterShuffle, mode: player.shuffle(), shuffled, afterNewer: queue[current]?.id, trouble }, { skipOrders: ['skip'], afterSkip: 'a3', afterSkipTrouble: [], afterShuffle: 'a4', mode: 'disc', shuffled: true, afterNewer: 'a6', trouble: [] })
  } finally {
    for (const channel of channels) channel.close()
    Object.assign(globalThis, saved)
  }
})
