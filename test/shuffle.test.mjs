// Shuffle and the pick without looking: what a person hears, in what order, and what back goes to. The player is the
// real one of the page, with its worker and its audio made up.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { directPlayer } from '../src/players/direct.js'
import { shuffledPlayer } from '../src/players/shuffled.js'
import { createBag, firstOf, lineUp, MODES, modeFrom, runTo, shuffled } from '../src/shuffle.js'

/** The same numbers each time. @param {number} seed */
const dice = (seed) => () => (seed = (seed * 16807) % 2147483647) / 2147483647
// Longer than the fade before a jump.
const settle = () => new Promise((resolve) => setTimeout(resolve, 70))

test('shuffled has the same songs, in another order, and leaves what it was given alone', () => {
  const given = Array.from({ length: 30 }, (_, i) => i)
  const out = shuffled(given, dice(3))
  assert.notDeepEqual(out, given)
  assert.deepEqual([...out].sort((a, b) => a - b), given)
  assert.equal(given[0] + given[29], 29)
  assert.deepEqual([shuffled([]), shuffled([1])], [[], [1]])
})

test('a line is what was heard, the next one, and what the round has not had', () => {
  const pool = ['a', 'b', 'c', 'd', 'e'].map((id) => ({ id }))
  const { songs, index } = lineUp(pool, [pool[1], pool[3]], pool[0], new Set(['b', 'd']), dice(7))
  assert.deepEqual(songs.slice(0, index + 1).map((s) => s.id), ['b', 'd', 'a'], 'back goes to what played')
  assert.deepEqual(songs.slice(index + 1).map((s) => s.id).sort(), ['c', 'e'])
  const again = lineUp(pool, [pool[1], pool[0]], pool[0], new Set(['a', 'b']), dice(7))
  assert.equal(again.songs.filter((s) => s.id === 'a').length, 1, 'the one that sounds is there once')
})

test('a disc asked for gives a song the round has not had, and a new round when it has had them all', () => {
  const songs = [{ id: 'a' }, { id: 'b' }]
  const done = new Set(['a', 'x'])
  assert.equal(firstOf(songs, done)?.id, 'b')
  done.add('b')
  assert.ok(firstOf(songs, done))
  assert.deepEqual([...done], ['x'], 'only that disc starts again')
  assert.equal(firstOf([], new Set()), undefined)
})

test('nothing is taken twice until everything was, and the one that is out waits', () => {
  const bag = createBag(dice(11))
  const ids = ['a', 'b', 'c', 'd', 'e', 'f']
  const first = Array.from({ length: 6 }, () => bag.draw(ids))
  assert.deepEqual([...first].sort(), ids)
  for (let i = 0; i < 40; i++) assert.notEqual(bag.draw(ids, 'c'), 'c')
  const one = createBag()
  assert.deepEqual([one.draw(['a']), one.draw(['a']), one.draw(['a'], 'a')], ['a', 'a', 'a'], 'of one, that one')
  assert.equal(createBag().draw([]), null)
})

test('the shelf is run along to the one taken, ends on it, and never goes far to get there', () => {
  for (const [from, to, around] of [[0, 3, 4], [0, 0, 1], [5, 900, 1000], [40, 2, 60], [2, 0, 3]]) {
    const { start, stops } = runTo(from, to, around)
    const last = stops.at(-1)?.slot ?? start
    assert.equal((((last - to) % around) + around) % around, 0, `${from} to ${to} of ${around}`)
    assert.ok(stops.length >= 6 && stops.length <= 16, `${stops.length} places from ${from} to ${to}`)
    let at = start
    for (const { slot, stays } of stops) {
      assert.equal(Math.abs(slot - at), 1, 'one by one, as a hand goes')
      assert.ok(stays > 0 && stays < 0.3)
      at = slot
    }
    assert.ok(stops.reduce((sum, s) => sum + s.stays, 0) < 2.5, 'in less than a few seconds')
  }
})

test('the choice is one of three, and anything else is off', () => {
  assert.deepEqual(MODES.map(modeFrom), MODES)
  assert.deepEqual([modeFrom(null), modeFrom('yes')], ['off', 'off'])
})

/**
 * The page's own player with a made-up collection. `discs`: by disc, the names of its songs; one that starts with `!`
 * has a file that cannot be read.
 * @param {Record<string, string[]>} discs @param {import('../src/shuffle.js').Mode} mode @param {(disc: string) => Promise<void> | void} [slow] what the songs of a disc wait for
 * @param {import('../src/shuffle.js').Repeat} [repeat]
 */
async function harness(discs, mode, slow = () => {}, repeat = 'off') {
  const saved = { Worker: globalThis.Worker, AudioContext: globalThis.AudioContext, AudioWorkletNode: globalThis.AudioWorkletNode, GainNode: globalThis.GainNode, BiquadFilterNode: globalThis.BiquadFilterNode, AnalyserNode: globalThis.AnalyserNode, fetch: globalThis.fetch }
  /** @type {any[]} */
  const asked = []
  class FakeWorker extends EventTarget {
    postMessage(/** @type {any} */ m) {
      asked.push(m)
      if (!m.run) return
      // As the real one: it needs an output, and then the track it starts with is on the tape.
      queueMicrotask(() => {
        for (const data of [{ rate: 48000 }, { start: { at: 0, index: m.first, seconds: 60 } }, { begin: 0 }]) this.dispatchEvent(new MessageEvent('message', { data: { session: m.run, ...data } }))
      })
    }
  }
  class FakeNode {
    gain = { value: 1, cancelScheduledValues() {}, setTargetAtTime() {} }
    port = { onmessage: null, postMessage() {} }
    connect(/** @type {any} */ to) { return to }
    disconnect() {}
  }
  class FakeContext {
    sampleRate = 48000
    currentTime = 0
    state = 'running'
    destination = {}
    audioWorklet = { addModule: async () => {} }
    async resume() {}
    async suspend() {}
    async close() {}
  }
  Object.assign(globalThis, {
    Worker: FakeWorker, AudioContext: FakeContext, AudioWorkletNode: FakeNode, GainNode: FakeNode, BiquadFilterNode: FakeNode, AnalyserNode: FakeNode,
    fetch: async (/** @type {string} */ url) => (await slow(url.split('/').at(-1) ?? ''), Response.json((discs[url.split('/').at(-1) ?? ''] ?? []).map((name) => ({ id: name.replace('!', ''), title: name, seconds: 60, codec: 'FLAC', trouble: name.startsWith('!') ? 'unreadable' : null }))))
  })
  /** @type {string[]} */
  const troubles = []
  /** @type {{ playing: boolean, albumId: string | null, trackId: string | null }} */
  let now = { playing: false, albumId: null, trackId: null }
  const player = shuffledPlayer(
    (listener) => directPlayer(listener, { doc: null }),
    { changed: (to) => { now = to }, trouble: (what) => void troubles.push(what) },
    { mode, repeat, albums: () => Object.keys(discs), random: dice(5) }
  )
  const line = () => player.line?.() ?? null
  return {
    player, troubles, asked,
    now: () => now,
    ids: () => line()?.songs.map((s) => s.id) ?? [],
    async play(/** @type {string} */ albumId, /** @type {string | undefined} */ trackId = undefined) {
      await player.play(albumId, trackId)
      await settle()
    },
    async skip(/** @type {1 | -1} */ by) {
      await player.skip(by)
      await settle()
      return now.trackId
    },
    async set(/** @type {import('../src/shuffle.js').Mode} */ to) {
      await player.setShuffle(to)
      await settle()
    },
    async setRepeat(/** @type {import('../src/shuffle.js').Repeat} */ to) {
      await player.setRepeat(to)
      await settle()
    },
    /** Goes to the end, and says all that was heard. */
    async toEnd() {
      const heard = [now.trackId]
      for (let i = 0; i < 60; i++) {
        const before = now.trackId
        if (await this.skip(1) === before) break
        heard.push(now.trackId)
      }
      return heard
    },
    restore: () => Object.assign(globalThis, saved)
  }
}

const DISC = ['a1', 'a2', 'a3', 'a4', 'a5', 'a6', 'a7', 'a8']

test('shuffling a disc: every song once, its own disc only, and then it stops', async () => {
  const h = await harness({ a: DISC, b: ['b1'] }, 'disc')
  try {
    await h.play('a')
    const heard = await h.toEnd()
    assert.notDeepEqual(heard, DISC)
    assert.deepEqual([...heard].sort(), DISC)
    assert.equal(h.now().albumId, 'a')
  } finally { h.restore() }
})

test('back goes to what really played, and on goes the same way again', async () => {
  const h = await harness({ a: DISC }, 'disc')
  try {
    await h.play('a', 'a5')
    assert.equal(h.now().trackId, 'a5', 'the song that was named is the first')
    const [second, third] = [await h.skip(1), await h.skip(1)]
    assert.deepEqual([await h.skip(-1), await h.skip(-1)], [second, 'a5'])
    assert.deepEqual([await h.skip(1), await h.skip(1)], [second, third])
  } finally { h.restore() }
})

test('a song picked while shuffled plays, back returns to the one before it, and nothing heard comes again', async () => {
  const h = await harness({ a: DISC }, 'disc')
  try {
    await h.play('a', 'a1')
    const second = await h.skip(1)
    const picked = /** @type {string} */ (DISC.find((id) => id !== 'a1' && id !== second))
    await h.play('a', picked)
    assert.equal(h.now().trackId, picked)
    assert.equal(await h.skip(-1), second)
    await h.skip(1)
    const rest = await h.toEnd()
    assert.deepEqual([...rest, 'a1', second].sort(), DISC)
  } finally { h.restore() }
})

test('shuffling the collection: every song of every disc once, none that cannot be read, and the disc is said', async () => {
  const h = await harness({ a: ['a1', 'a2', '!a3'], b: ['b1', 'b2'], c: ['!c1'], d: ['d1'] }, 'all')
  try {
    await h.play('a')
    assert.equal(h.now().albumId, 'a', 'it starts with a song of the disc that was put on')
    /** @type {string[]} */
    const discs = []
    const heard = [h.now().trackId]
    for (let i = 0; i < 10; i++) {
      discs.push(/** @type {string} */ (h.now().albumId))
      const before = h.now().trackId
      if (await h.skip(1) === before) break
      heard.push(h.now().trackId)
    }
    assert.deepEqual([...heard].sort(), ['a1', 'a2', 'b1', 'b2', 'd1'])
    assert.deepEqual(discs, heard.map((id) => String(id)[0]), 'the disc said is the one of the song')
    assert.deepEqual(h.troubles, [])
    // Everything was heard: what is put on now begins another round.
    await h.play('b')
    assert.equal(h.ids().length - h.ids().indexOf(/** @type {string} */ (h.now().trackId)) - 1, 4, 'the other four are to come')
  } finally { h.restore() }
})

test('a disc whose songs could not be asked for the first time is in the round all the same', async () => {
  let asked = 0
  const h = await harness({ a: ['a1'], b: ['b1', 'b2'], c: ['c1'] }, 'all', (disc) => {
    if (disc === 'b' && ++asked === 1) throw new TypeError('Failed to fetch')
  })
  try {
    await h.play('a')
    assert.deepEqual((await h.toEnd()).sort(), ['a1', 'b1', 'b2', 'c1'])
  } finally { h.restore() }
})

test('shuffling the collection, the first song does not wait for the songs of every other disc', async () => {
  const discs = { a: ['a1', 'a2', 'a3'], b: ['b1', 'b2'], c: ['c1'] }
  for (const meanwhile of /** @type {const} */ (['nothing', 'skip', 'disc', 'another'])) {
    let come = () => {}
    const others = /** @type {Promise<void>} */ (new Promise((resolve) => { come = resolve }))
    const h = await harness(discs, 'all', (disc) => (disc === 'a' ? undefined : others))
    try {
      await Promise.race([h.play('a', 'a2'), new Promise((resolve) => setTimeout(resolve, 200))])
      assert.equal(h.now().trackId, 'a2', 'it is silent until every disc has said its songs')
      if (meanwhile === 'skip') await h.skip(1)
      if (meanwhile === 'disc') await h.set('disc')
      if (meanwhile === 'another') await h.play('a', 'a3')
      const [sounds, runs] = [h.now().trackId, h.asked.filter((m) => m.run).length]
      come()
      await settle()
      assert.equal(h.now().trackId, sounds, 'what sounds goes on')
      assert.equal(h.asked.filter((m) => m.run).length, runs, 'without starting again')
      assert.deepEqual([...h.ids()].sort(), meanwhile === 'disc' ? discs.a : Object.values(discs).flat(), `${meanwhile}: every song is in the line, once`)
      if (meanwhile !== 'nothing') continue
      assert.deepEqual((await h.toEnd()).sort(), Object.values(discs).flat())
    } finally { h.restore() }
  }
})

test('a file that cannot be read is said when it is asked for by name, shuffled or not', async () => {
  for (const mode of MODES) {
    const h = await harness({ a: ['!a1', 'a2'], b: ['!b1'] }, mode)
    try {
      await h.play('a', 'a1')
      await h.play('b')
      assert.deepEqual(h.troubles, ['unreadable', 'unreadable'], mode)
      assert.equal(h.now().trackId, null)
    } finally { h.restore() }
  }
})

test('one disc of one song plays it once, and a collection of none does nothing', async () => {
  for (const mode of /** @type {const} */ (['disc', 'all'])) {
    const h = await harness({ a: ['a1'] }, mode)
    try {
      await h.play('a')
      assert.deepEqual([await h.skip(1), await h.skip(-1)], ['a1', 'a1'])
    } finally { h.restore() }
    const empty = await harness({}, mode)
    try {
      await empty.play('nothing')
      assert.deepEqual(empty.troubles, ['no_tracks'])
      assert.equal(empty.now().trackId, null)
      await empty.set('off')
      await empty.set('all')
    } finally { empty.restore() }
  }
})

test('turned on or off while a song sounds, that song goes on and what comes after follows the choice', async () => {
  const h = await harness({ a: DISC, b: ['b1', 'b2'] }, 'off')
  try {
    await h.play('a', 'a1')
    await h.skip(1)
    const runs = () => h.asked.filter((m) => m.run).length
    const before = runs()
    await h.set('all')
    assert.equal(h.now().trackId, 'a2')
    assert.equal(runs(), before, 'what was heard is what is behind: the worker goes on without starting again')
    assert.ok(h.asked.some((m) => m.follow), 'and is told what comes now')
    assert.deepEqual(h.ids().slice(0, 2), ['a1', 'a2'])
    assert.deepEqual([...h.ids()].sort(), [...DISC, 'b1', 'b2'].sort())
    await h.set('off')
    assert.equal(h.now().trackId, 'a2')
    assert.deepEqual(h.ids(), DISC, 'the disc in its own order again')
    assert.equal(await h.skip(1), 'a3')
  } finally { h.restore() }
})

test('turned on half way through a disc, back does not go to songs that never played', async () => {
  const h = await harness({ a: DISC }, 'off')
  try {
    await h.play('a', 'a5')
    await h.set('disc')
    assert.equal(h.now().trackId, 'a5')
    assert.equal(h.ids()[0], 'a5')
    assert.equal(await h.skip(-1), 'a5', 'it was the first: back starts it again')
  } finally { h.restore() }
})

test('a player without a line of its own, as AIMP, is not shuffled and says so', async () => {
  /** @type {any[]} */
  const played = []
  const player = shuffledPlayer(() => /** @type {any} */ ({ play: (/** @type {any[]} */ ...what) => void played.push(what), skip: () => {} }), { changed() {}, trouble() {} }, { mode: 'all', albums: () => ['a'] })
  assert.equal(player.shuffles, false)
  assert.equal(player.shuffle(), 'off')
  assert.deepEqual([player.repeats, player.repeat()], [false, 'off'], 'and does not repeat either')
  await player.setRepeat('song')
  assert.equal(player.repeat(), 'off')
  await player.play('a', 't')
  await player.setShuffle('disc')
  assert.deepEqual(played, [['a', 't']])
})

test('a disc that repeats has no ends: on from the last song is the first, and back from the first is the last', async () => {
  const h = await harness({ a: ['a1', 'a2', 'a3'] }, 'off')
  try {
    await h.play('a', 'a3')
    assert.equal(await h.skip(1), 'a3', 'not repeating, the last is the end')
    await h.setRepeat('disc')
    assert.deepEqual([await h.skip(1), await h.skip(-1), await h.skip(-1)], ['a1', 'a3', 'a2'])
    assert.ok(h.asked.filter((m) => m.run).every((m) => m.repeat === (m === h.asked.find((o) => o.run) ? 'off' : 'disc')), 'the worker is told with each start')
  } finally { h.restore() }
})

test('a song that repeats does not hold on and back, which go by one', async () => {
  const h = await harness({ a: ['a1', 'a2', 'a3'] }, 'off', undefined, 'song')
  try {
    await h.play('a', 'a2')
    assert.deepEqual([await h.skip(1), await h.skip(1), await h.skip(-1)], ['a3', 'a3', 'a2'])
    assert.ok(h.asked.filter((m) => m.run).every((m) => m.repeat === 'song'), 'what was kept is there from the first song')
  } finally { h.restore() }
})

test('repeating the disc and shuffling the whole collection leave one another', async () => {
  const h = await harness({ a: DISC, b: ['b1', 'b2'] }, 'all')
  try {
    await h.play('a', 'a1')
    await h.skip(1)
    const sounds = h.now().trackId
    const disc = String(sounds)[0] === 'a' ? DISC : ['b1', 'b2']
    await h.setRepeat('disc')
    assert.deepEqual([h.player.shuffle(), h.player.repeat()], ['disc', 'disc'])
    assert.equal(h.now().trackId, sounds, 'what sounds goes on')
    assert.deepEqual([...h.ids()].sort(), disc, 'the line is that disc, and nothing heard before it')
    const round = [sounds]
    for (let i = 1; i < disc.length; i++) round.push(await h.skip(1))
    assert.equal(await h.skip(1), sounds, 'and round again')
    assert.deepEqual([...round].sort(), disc)
    await h.set('all')
    assert.deepEqual([h.player.shuffle(), h.player.repeat()], ['all', 'off'])
    await h.setRepeat('song')
    assert.deepEqual([h.player.shuffle(), h.player.repeat()], ['all', 'song'], 'one song repeats with any shuffle')
  } finally { h.restore() }
})

test('shuffled, a disc put on while it repeats has no other disc in front of it', async () => {
  const h = await harness({ a: DISC, b: ['b1', 'b2', 'b3'] }, 'disc', undefined, 'disc')
  try {
    await h.play('a')
    await h.skip(1)
    await h.play('b', 'b2')
    assert.equal(h.ids()[0], 'b2')
    assert.deepEqual([...h.ids()].sort(), ['b1', 'b2', 'b3'])
    assert.ok(String(await h.skip(-1)).startsWith('b'), 'back from the first goes round the same disc')
  } finally { h.restore() }
})

test('a disc shuffled from its start goes on round without starting again', async () => {
  const h = await harness({ a: DISC }, 'disc')
  try {
    await h.play('a', 'a1')
    await h.skip(1)
    const [ids, runs] = [h.ids(), h.asked.filter((m) => m.run).length]
    await h.setRepeat('disc')
    assert.deepEqual(h.ids(), ids)
    assert.equal(h.asked.filter((m) => m.run).length, runs)
  } finally { h.restore() }
})
