// Going on with the disc that was left halfway: what is kept of it, when it goes, and each player beginning at the second asked.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createForget } from '../src/forget.js'
import { directPlayer } from '../src/players/direct.js'
import { shuffledPlayer } from '../src/players/shuffled.js'
import { WORDS } from '../src/words.js'
import { createResume, PUTTING_ON, volumeToGoOn } from '../src/resume.js'

/** A device that keeps one record, with a clock moved by hand, and the app on it: `open` is a new start of it. */
function device() {
  const at = { record: /** @type {string | null} */ (null), now: 1000 }
  const open = () => {
    const it = createResume({ read: () => at.record, write: (record) => void (at.record = record), now: () => at.now })
    return { ...it, left: () => /** @type {import('../src/resume.js').LeftDisc | null} */ (it.left()), last: it.left }
  }
  return { at, open }
}
/** The third song of a disc, a minute in. @param {Partial<import('../src/resume.js').Place>} [other] */
const place = (other) => ({ album: 'a', track: 't3', at: 60, of: 200, playing: true, first: false, ...other })

test('where the music is is kept, and a new start finds it', () => {
  const { open } = device()
  open().hear(place())
  assert.deepEqual(open().left(), { album: 'a', track: 't3', at: 60, when: 1000 })
})

test('it is written every few seconds while it sounds, and at once on a pause, a hidden or closed page and another song', () => {
  const { at, open } = device()
  const it = open()
  const kept = () => [it.left()?.track, it.left()?.at]
  it.hear(place())
  at.now += 1000
  it.hear(place({ at: 61 }))
  assert.deepEqual(kept(), ['t3', 60], 'a second later, not yet')
  at.now += 4000
  it.hear(place({ at: 65 }))
  assert.deepEqual(kept(), ['t3', 65])
  at.now += 1000
  it.hear(place({ at: 66, playing: false }))
  assert.deepEqual(kept(), ['t3', 66], 'paused')
  it.hear(place({ at: 90, playing: false }), true)
  assert.deepEqual(kept(), ['t3', 90], 'the page goes')
  it.hear(place({ track: 't4', at: 0 }))
  assert.deepEqual(kept(), ['t4', 0], 'the next song')
})

test('the first seconds of the song a disc begins with are only putting it on', () => {
  const { open } = device()
  const it = open()
  it.hear(place())
  it.hear(place({ album: 'b', track: 'u1', at: PUTTING_ON - 1, first: true }), true)
  assert.equal(it.left()?.album, 'a', 'the disc before is still the one that was left')
  it.hear(place({ album: 'b', track: 'u1', at: PUTTING_ON, first: true }), true)
  assert.equal(it.left()?.album, 'b')
  it.hear(place({ album: 'c', track: 'v4', at: 1 }))
  assert.equal(it.left()?.album, 'c', 'a later song of a disc is already halfway')
})

test('a disc that ran out by itself is not left halfway, and a stop in the middle of a song is', () => {
  const { open } = device()
  const ran = open()
  ran.hear(place({ at: 100 }))
  ran.hear(place({ at: 198 }))
  ran.hear(null)
  assert.equal(ran.left(), null)

  // Android keeps the last song loaded, quiet at its end.
  const android = open()
  android.hear(place({ at: 100 }))
  android.hear(place({ at: 200, playing: false }))
  assert.equal(android.left(), null)

  const stopped = open()
  stopped.hear(place({ at: 100 }))
  stopped.hear(place({ at: 101 }))
  stopped.hear(null)
  assert.equal(stopped.left()?.at, 101, 'with the last place that was known')

  // A length that is not known says nothing of where the end is.
  const unknown = open()
  unknown.hear(place({ at: 100, of: 0 }))
  unknown.hear(null)
  assert.equal(unknown.left()?.at, 100)
})

test('nothing loaded at a new start leaves the record as it was', () => {
  const { open } = device()
  open().hear(place())
  const again = open()
  again.hear(null)
  again.hear(null, true)
  assert.equal(again.left()?.at, 60)
})

test('what is not a record is none', () => {
  const { at, open } = device()
  for (const record of ['', 'no', 'null', '[]', '{}', '{"album":"a","track":"t","at":-1,"when":1}', '{"album":1,"track":"t","at":1,"when":1}']) {
    at.record = record
    assert.equal(open().left(), null, record)
  }
})

test('forgotten, a paused song is not written again as the app closes, and counts again once it sounds', () => {
  const { at, open } = device()
  const it = open()
  it.hear(place({ playing: false }))
  assert.equal(it.forget(), 1)
  it.hear(place({ playing: false }), true)
  assert.equal(at.record, null)
  it.hear(null)
  assert.equal(at.record, null)
  it.hear(place({ at: 70 }))
  assert.equal(it.left()?.at, 70)
})

test('deleting the history deletes it, also after an app closed before the browser wrote that', async () => {
  const { at, open } = device()
  const lasts = new Map()
  const keep = { get: async (/** @type {string} */ k) => lasts.get(k), put: async (/** @type {string} */ k, /** @type {unknown} */ v) => lasts.set(k, v), drop: async (/** @type {string} */ k) => lasts.delete(k) }
  const made = () => {
    const resume = open()
    return { resume, forgetting: createForget({ keep, forget: (until) => resume.forget(until), empty: () => !resume.left(), now: () => at.now }) }
  }
  const it = made()
  it.resume.hear(place())
  const old = at.record
  at.now = 2000
  assert.equal(await it.forgetting.all(), true)
  assert.equal(at.record, null)

  at.record = old
  at.now = 3000
  await made().forgetting.start()
  assert.equal(at.record, null)

  // What was left after that moment stays.
  const later = made()
  later.resume.hear(place({ at: 80 }))
  await made().forgetting.start()
  assert.equal(later.resume.left()?.at, 80)
})

test('the page’s player begins at the second asked, of the song asked', async () => {
  const saved = { Worker: globalThis.Worker, fetch: globalThis.fetch }
  /** @type {any[]} */
  const asked = []
  class FakeWorker extends EventTarget {
    postMessage(/** @type {any} */ message) { if (message.run) asked.push(message) }
  }
  try {
    const songs = [{ id: 't1', title: 'One', seconds: 200 }, { id: 't2', title: 'Two', seconds: 200 }, { id: 't3', title: 'Three', seconds: 200, trouble: 'format' }]
    Object.assign(globalThis, { Worker: FakeWorker, fetch: async () => new Response(JSON.stringify(songs)) })
    const player = directPlayer({ changed() {}, trouble() {} }, { doc: null })
    const run = async (/** @type {() => Promise<void>} */ play) => {
      await play()
      await new Promise((resolve) => setImmediate(resolve))
      const { first, at } = asked.at(-1)
      return { first, at, position: player.position()?.at }
    }
    assert.deepEqual(await run(() => player.play('a', 't2', undefined, 83)), { first: 1, at: 83, position: 83 })
    assert.deepEqual(await run(() => player.play('a', 't2')), { first: 1, at: 0, position: 0 })
    assert.deepEqual(await run(() => player.play('a', 'gone', undefined, 83)), { first: 0, at: 0, position: 0 }, 'the second is of that song and of no other')
  } finally {
    Object.assign(globalThis, saved)
  }
})

test('the second to begin at goes through shuffling, with the choice off and on', async () => {
  /** @type {unknown[][]} */
  const played = []
  const player = shuffledPlayer(() => /** @type {any} */ ({
    songs: async () => [], line: () => null, follow() {},
    play: async (/** @type {string} */ album, /** @type {string} */ track, /** @type {unknown} */ order, /** @type {number} */ at) => void played.push([album, track, Boolean(order), at])
  }), { changed() {}, trouble() {} }, { albums: () => ['a'] })
  await player.play('a', 't2', undefined, 83)
  await player.setShuffle('disc')
  await player.play('a', 't2', undefined, 84)
  assert.deepEqual(played, [['a', 't2', false, 83], ['a', 't2', true, 84]])
})

test('Android is told the second to begin at', async () => {
  const saved = { setInterval: globalThis.setInterval, BroadcastChannel: globalThis.BroadcastChannel, Worker: globalThis.Worker, document: globalThis.document, android: /** @type {any} */ (globalThis).android }
  /** @type {BroadcastChannel[]} */
  const channels = []
  /** @type {any[]} */
  const orders = []
  /** @type {any} */
  const android = {
    postMessage(/** @type {string} */ text) {
      const order = JSON.parse(text)
      orders.push(order)
      queueMicrotask(() => android.onmessage({ data: JSON.stringify({ id: order.id, ok: order.do === 'hello' ? { version: '0', android: '15', formats: [], volume: 1, insets: { top: 0, right: 0, bottom: 0, left: 0 }, now: { playing: false, loading: false, albumId: null, trackId: null, at: 0, of: 0 } } : {} }) }))
    }
  }
  Object.assign(globalThis, {
    android, Worker: class {}, document: { documentElement: { lang: 'en', style: { setProperty() {} } }, addEventListener() {} },
    // A cover still on its way when the channels close would be asked for ever, and the test would not end.
    setInterval: (/** @type {[() => void, number]} */ ...how) => saved.setInterval(...how).unref(),
    BroadcastChannel: class extends saved.BroadcastChannel { constructor(/** @type {string} */ name) { super(name); channels.push(this) } }
  })
  try {
    const calls = '../android/web/calls.js'
    const library = await import(`${calls}?resume-library`)
    const songs = ['t1', 't2'].map((id) => ({ id, title: id, path: `/made/${id}`, seconds: 200, albumId: 'a', album: 'Disc', artist: 'Somebody' }))
    library.serve(async (/** @type {{ url: string }} */ { url }) => (url.startsWith('/api/songs/') ? { body: JSON.stringify(songs) } : { status: 404, body: '{}' }))
    const { createPlayer } = await import('../android/web/player.js')
    const player = createPlayer('android', { changed() {}, trouble() {} })
    const told = async (/** @type {Promise<void>} */ play) => {
      await play
      const { index, at } = orders.findLast((o) => o.do === 'play')
      return { index, at }
    }
    assert.deepEqual(await told(player.play('a', 't2', undefined, 83)), { index: 1, at: 83 })
    assert.deepEqual(await told(player.play('a', 't2')), { index: 1, at: 0 })
    assert.deepEqual(await told(player.play('a', 'gone', undefined, 83)), { index: 0, at: 0 })
    await new Promise((resolve) => setTimeout(resolve, 100)) // the cover that was asked for comes
  } finally {
    for (const channel of channels) channel.close()
    Object.assign(globalThis, saved)
  }
})

test('what is said of deleting the history names the place where the music was left', () => {
  for (const [words, names] of /** @type {const} */ ([[WORDS.en, /where you left the music/], [WORDS.es, /dónde dejaste la música/]])) {
    assert.match(words.forget_uses_hint, names)
    assert.match(words.forget_uses_says, names)
  }
})

test('what is offered is what was used last: a page that is left takes the place of the disc, and a disc that of the page', () => {
  const { at, open } = device()
  const it = open()
  it.hear(place())
  it.hear(place({ playing: false }))
  at.now += 1000
  it.read('v1')
  assert.deepEqual(open().last(), { volume: 'v1', when: 2000 })
  it.hear(place({ playing: false }), true)
  it.hear(null)
  assert.deepEqual(it.last(), { volume: 'v1', when: 2000 }, 'a disc that is only loaded, or goes, was not used')
  const later = open()
  later.hear(place({ at: 70 }))
  assert.equal(later.left()?.at, 70, 'put on again, it is the last')
})

test('music that goes on behind what is read does not take its place, until a song begins with nothing open', () => {
  const { at, open } = device()
  const it = open()
  it.hear(place())
  it.read('v1')
  for (const [now, song] of /** @type {const} */ ([[10000, 't3'], [20000, 't4'], [30000, 't5']])) {
    at.now = now
    it.hear(place({ track: song, behind: true }))
    assert.deepEqual(it.last(), { volume: 'v1', when: 1000 }, `${song}, with the volume open`)
  }
  at.now = 40000
  it.hear(place({ track: 't5', at: 90 }), true)
  assert.deepEqual(it.last(), { volume: 'v1', when: 1000 }, 'the volume is shut and the app closed over the same song')
  it.hear(place({ track: 't6', at: 0 }))
  assert.equal(it.left()?.track, 't6', 'they stayed listening')
})

test('a disc put on for a moment, or that runs out behind a book, leaves the book', () => {
  const { open } = device()
  const it = open()
  it.read('v1')
  it.hear(place({ track: 't1', at: 3, first: true }))
  it.hear(place({ track: 't1', at: 4, first: true, playing: false }))
  assert.equal(it.last() && 'volume' in /** @type {object} */ (it.last()), true)
  it.read('v1')
  it.hear(place({ at: 199, behind: true }))
  it.hear(null)
  assert.equal(it.last() && 'volume' in /** @type {object} */ (it.last()), true)
})

test('what was read is forgotten as the music is, and the next page is kept again', () => {
  const { at, open } = device()
  const it = open()
  it.read('v1')
  assert.equal(it.forget(500), 0, 'it is newer than that')
  assert.equal(it.forget(), 1)
  assert.equal(at.record, null)
  it.read('v2')
  assert.deepEqual(it.last(), { volume: 'v2', when: 1000 })
})

test('the volume to go on with is the one read last, where it was left, or the next that was not finished', async () => {
  const series = ['a', 'b', 'c'].map((id) => ({ volume: { id, pages: 10 } }))
  /** @param {string} id @param {Record<string, number>} places */
  const found = async (id, places) => {
    const it = await volumeToGoOn(series, id, async (each) => places[each])
    return it && [it.item.volume.id, it.at]
  }
  assert.deepEqual(await found('b', { a: 9, b: 4, c: 7 }), ['b', 4])
  assert.deepEqual(await found('a', { a: 9 }), ['b', 0], 'the next, at its cover')
  assert.deepEqual(await found('a', { a: 9, b: 3 }), ['b', 3], 'the next, where it was left')
  assert.deepEqual(await found('a', { a: 9, b: 9 }), ['c', 0], 'one that was finished is not offered')
  assert.equal(await found('c', { a: 2, c: 9 }), null, 'there is no next one, and none before is offered')
  assert.equal(await found('gone', { gone: 3 }), null)
})
