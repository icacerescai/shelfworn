// The telephone's end of a shuffled line: Android holds the part of it around the music, is given more well before
// that ends, and each song says its own disc, for the notification.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { shuffledPlayer } from '../src/players/shuffled.js'

const settle = () => new Promise((resolve) => setTimeout(resolve, 60))

test('a long shuffled line is held a part at a time, with the disc of each song', async () => {
  const saved = { BroadcastChannel: globalThis.BroadcastChannel, Worker: globalThis.Worker, document: globalThis.document, android: /** @type {any} */ (globalThis).android }
  /** @type {BroadcastChannel[]} */
  const channels = []
  /** @type {any[]} */
  const asked = []
  /** Android refuses the next new order around the song: it had gone on to another one meanwhile. */
  let refuse = false
  /** @type {any} */
  const android = {
    postMessage(/** @type {string} */ text) {
      const order = JSON.parse(text)
      asked.push(order)
      // Android can say what sounds before it answers the order to play it.
      if (order.do === 'play') {
        const { id } = order.tracks[order.index]
        queueMicrotask(() => android.onmessage({ data: JSON.stringify({ event: 'now', playing: true, loading: false, albumId: id[0], trackId: id, at: 0, of: 60 }) }))
      }
      const ok = order.do === 'hello' ? { version: '0', android: '15', formats: [], volume: 1, insets: { top: 0, right: 0, bottom: 0, left: 0 }, now: { playing: false, loading: false, albumId: null, trackId: null, at: 0, of: 0 } } : {}
      const refused = order.do === 'line' && refuse
      if (refused) refuse = false
      queueMicrotask(() => android.onmessage({ data: JSON.stringify({ id: order.id, ...(refused ? { error: 'failed' } : { ok }) }) }))
    }
  }
  Object.assign(globalThis, {
    android,
    Worker: class {},
    document: { documentElement: { lang: 'en', style: { setProperty() {} } } },
    BroadcastChannel: class extends saved.BroadcastChannel {
      constructor(/** @type {string} */ name) {
        super(name)
        channels.push(this)
      }
    }
  })
  try {
    const paths = { calls: '../android/web/calls.js', player: '../android/web/player.js' }
    const discs = Object.fromEntries(['a', 'b', 'c'].map((album) => [album, Array.from({ length: 40 }, (_, i) => ({ id: `${album}${i}`, title: `${album} ${i}`, path: `/m/${album}/${i}`, seconds: 60, trouble: i === 7 ? 'file_gone' : null }))]))
    const library = await import(`${paths.calls}?library`)
    library.serve(async (/** @type {{ url: string }} */ { url }) => {
      const [, , what, id] = url.split('/')
      if (what === 'albums') return { body: JSON.stringify(Object.keys(discs).map((album) => ({ id: album, title: `Disc ${album}`, artist: `By ${album}` }))) }
      if (what === 'songs') return { body: JSON.stringify(discs[id]) }
      return { status: 404, body: '{}' }
    })
    const { createPlayer } = await import(paths.player)
    let seed = 9
    const player = shuffledPlayer((listener) => createPlayer('android', listener), { changed() {}, trouble() {} }, { mode: 'all', albums: () => Object.keys(discs), random: () => (seed = (seed * 16807) % 2147483647) / 2147483647 })
    await player.play('a')
    await settle()
    const order = asked.find((o) => o.do === 'play')
    assert.equal(order.tracks.length, 41, 'the one that sounds and forty more, not all of them')
    for (const t of order.tracks) assert.deepEqual([t.albumId, t.album, t.artist], [t.id[0], `Disc ${t.id[0]}`, `By ${t.id[0]}`])
    assert.ok(new Set(order.tracks.map((/** @type {any} */ t) => t.albumId)).size > 1)

    const says = async (/** @type {string} */ trackId) => {
      android.onmessage({ data: JSON.stringify({ event: 'now', playing: true, loading: false, albumId: trackId[0], trackId, at: 0, of: 60 }) })
      await settle()
    }
    const first = order.tracks[order.index].id
    const line = player.line?.()
    assert.equal(line?.songs.length, 117, 'the page keeps the whole of it: every song that can sound, once')
    assert.equal(new Set(line?.songs.map((s) => s.id)).size, 117)
    assert.ok(asked.some((o) => o.do === 'artwork' && o.albumId === 'a'))

    const second = line?.songs[1].id ?? ''
    await says(second)
    // Near the end of what Android holds, with the screen off or on: it is given more. Refused once, it is asked
    // again with the next song, and not left to run out.
    refuse = true
    await says(line?.songs[34].id ?? '')
    await says(line?.songs[35].id ?? '')
    const more = asked.findLast((o) => o.do === 'line')
    assert.equal(more.tracks[more.index].id, line?.songs[35].id, 'around the song that sounds')
    assert.equal(more.tracks.at(-1).id, line?.songs[75].id)
    assert.equal(more.index, 20, 'and some behind, to go back to')
    assert.equal(player.line?.()?.index, 35)

    // Another disc is put on: back goes through what sounded, from the first one of all.
    await player.play('c', 'c3')
    await settle()
    const again = asked.findLast((o) => o.do === 'play')
    assert.deepEqual(again.tracks.slice(0, again.index).map((/** @type {any} */ t) => t.id), [first, second, line?.songs[34].id, line?.songs[35].id])
  } finally {
    for (const one of channels) one.close()
    Object.assign(globalThis, saved)
  }
})
