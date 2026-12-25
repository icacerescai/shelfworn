import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createGlimpses, madeOf, MOST_MADE, ON_CARD } from '../src/glimpses.js'

const rest = () => new Promise((resolve) => setImmediate(resolve))
/** @param {number} n @param {{ kept?: Map<string, string>, keeps?: boolean }} [how] */
function shelf(n, { kept = new Map(), keeps = true } = {}) {
  const albums = Array.from({ length: n }, (_, i) => ({ id: `a${i}`, title: `Title ${i}`, artist: 'Someone', year: null, tracks: 1, hasCover: true }))
  const seen = { look: /** @type {'translucent' | 'classic'} */ ('translucent'), made: /** @type {string[]} */ ([]), read: /** @type {string[]} */ ([]), freed: 0, blind: new Set(), goal: 0 }
  const picture = { data: new Uint8ClampedArray(4), width: 1, height: 1 }
  const glimpses = createGlimpses({
    albums,
    at: (slot) => albums[((slot % n) + n) % n],
    look: () => seen.look,
    list: async () => [...kept.keys()],
    async read(wanted, look, give) {
      for (const { id, of } of wanted) {
        seen.read.push(id)
        if (kept.get(id) === of) give(id, { cover: picture, spine: picture })
      }
    },
    async make(album) {
      if (seen.blind.has(album.id)) return null
      seen.made.push(album.id)
      if (keeps) kept.set(album.id, madeOf(album))
      return { cover: picture, spine: picture }
    },
    wear: async (_glimpse, look) => ({ look }),
    free: () => void seen.freed++,
    changed: () => {}
  })
  /** Until there is nothing left to do, or for that many turns. */
  const settle = async (most = 20000, quiet = true) => {
    for (let k = 0; k < most; k++) {
      glimpses.tend(seen.goal, quiet)
      await rest()
      if (glimpses.state(seen.goal).done) return
    }
  }
  return { albums, glimpses, seen, kept, settle }
}

test('every album of a small collection gets its glimpse, the nearest first, and stays on the card', async () => {
  const { glimpses, seen, settle } = shelf(45)
  await settle()
  assert.deepEqual(glimpses.state(0), { onCard: 45, made: 45, done: true })
  assert.deepEqual(seen.made.slice(0, 5), ['a0', 'a1', 'a44', 'a2', 'a43'])
  assert.ok(glimpses.of('a30'))
})

test('nothing is made while something else is going on', async () => {
  const { seen, settle } = shelf(10)
  await settle(30, false)
  assert.deepEqual(seen.made, [])
})

test('the next day they are read and not made', async () => {
  const day = shelf(20)
  await day.settle()
  const next = shelf(20, { kept: day.kept })
  await next.settle()
  assert.deepEqual(next.seen.made, [])
  assert.equal(next.glimpses.state(0).onCard, 20)
})

test('of thousands, those near are on the card and never more than its share, and what is kept has an end', async () => {
  const kept = new Map(shelf(5000).albums.slice(0, MOST_MADE).map((a) => [a.id, madeOf(a)]))
  const { glimpses, seen, settle } = shelf(5000, { kept })
  await settle()
  for (seen.goal = 0; seen.goal <= 400; seen.goal += 40) {
    await settle()
    assert.ok(glimpses.state(seen.goal).onCard <= ON_CARD)
  }
  assert.ok(glimpses.of('a400') && glimpses.of('a440') && !glimpses.of('a0'))
  assert.deepEqual(seen.made, [])
  assert.equal(glimpses.wants(/** @type {any} */ ({ id: 'a4000' })), false)
})

test('another name or cover is made again, and the old one is worn until then', async () => {
  const { albums, glimpses, seen, settle } = shelf(5)
  await settle()
  const old = glimpses.of('a2')
  albums[2].title = 'Another'
  glimpses.again()
  assert.equal(glimpses.of('a2'), old)
  assert.equal(glimpses.wants(albums[2]), true)
  await settle()
  assert.deepEqual(seen.made.slice(5), ['a2'])
  assert.notEqual(glimpses.of('a2'), old)
})

test('another look brings the other covers without making any', async () => {
  const { glimpses, seen, settle } = shelf(12)
  await settle()
  seen.look = 'classic'
  glimpses.again()
  assert.equal(/** @type {any} */ (glimpses.of('a3')).look, 'translucent')
  await settle()
  assert.equal(/** @type {any} */ (glimpses.of('a3')).look, 'classic')
  assert.equal(seen.made.length, 12)
  assert.equal(seen.freed, 12)
})

test('a cover that cannot be read, or a browser that keeps nothing, does not make it go on for ever', async () => {
  const one = shelf(8)
  one.seen.blind.add('a4')
  await one.settle(200)
  assert.equal(one.glimpses.state(0).done, true)
  assert.equal(one.glimpses.of('a4'), null)
  const two = shelf(300, { keeps: false })
  await two.settle(3000)
  for (two.seen.goal = 0; two.seen.goal < 300; two.seen.goal += 30) await two.settle(200)
  assert.ok(two.seen.made.length <= 300, `${two.seen.made.length} were made`)
})

test('taken off the card, they come back when asked for', async () => {
  const { glimpses, seen, settle } = shelf(30)
  await settle()
  glimpses.drop()
  assert.equal(glimpses.of('a1'), null)
  assert.equal(seen.freed, 30)
  await settle()
  assert.equal(glimpses.state(0).onCard, 30)
  assert.equal(seen.made.length, 30)
})
