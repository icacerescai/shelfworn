import assert from 'node:assert/strict'
import { test } from 'node:test'
import { COMIC_ORDERS, groups, orderFor, ordered, orderSays, ORDERS, placeOncePerGroup, sought } from '../src/order.js'
import { WORDS } from '../src/words.js'
import { createRows, ENDLESS } from '../src/rows.js'
import { VIEWS } from '../src/views/index.js'
import { reachOf } from '../src/views/pose.js'
import { FARTHEST } from '../src/zoom.js'

const disc = (/** @type {string} */ id, artist = 'x', title = 'x', /** @type {number | null} */ year = 2000) => ({ id, artist, title, year })
const ids = (/** @type {{ id: string }[]} */ list) => list.map((a) => a.id).join('')

test('articles, accents and signs do not change where a name is', () => {
  assert.deepEqual(['The Árbol', 'Los Nombres', 'Élan', '¿Qué?', 'A', 'L’Été', '...', 'Another', 'Lasting'].map(sought), ['Arbol', 'Nombres', 'Elan', 'Que?', 'A', 'Ete', '...', 'Another', 'Lasting'])
  assert.equal(ids(ordered([disc('c', 'The Cedar'), disc('b', 'Ébano'), disc('a', 'Álamo'), disc('d', 'El Duraznero')], 'artist')), 'acdb')
})

test('each order has its ties settled, whatever the order they come in', () => {
  const all = [disc('a', 'B', 'Two', 1990), disc('b', 'B', 'One', 1990), disc('c', 'A', 'Two', 1990), disc('d', 'A', 'Two', null), disc('e', 'A', 'Two', 1990), disc('f', 'A', 'Disc 10', 1980), disc('g', 'A', 'Disc 2', 1980)]
  const right = /** @type {Record<string, string>} */ ({ artist: 'gfcedba', album: 'gfbceda', year: 'gfcebad', recent: 'gfcedba', most: 'gfcedba' })
  for (const by of ORDERS) for (const list of [all, [...all].reverse()]) assert.equal(ids(ordered(list, by)), right[by], by)
})

test('the first disc of each group says its letter, its year or its decade', () => {
  const row = ordered([disc('1', '10 Trees'), disc('a', 'Ánima'), disc('b', 'The Ant'), disc('c', 'Cork'), disc('z', '森')], 'artist')
  assert.deepEqual(groups(row, 'artist'), [null, { letter: 'A' }, null, { letter: 'C' }, { letter: '#' }])
  const years = (/** @type {(number | null)[]} */ list) => groups(list.map((y, i) => disc(String(i), 'x', 'x', y)), 'year').map((g) => g && 'year' in g && g.year)
  assert.deepEqual(years([1990, 1990, 1994, null]), [1990, null, 1994, null])
  assert.deepEqual(years(Array.from({ length: 14 }, (_, i) => 1985 + i)).filter(Boolean), [1980, 1990])
  assert.deepEqual(groups([disc('a', 'A'), disc('b', 'A')], 'artist'), [{ letter: 'A' }, null])
})

test('Latin ligatures sort and group with their base letters instead of splitting groups with #', () => {
  const row = ordered([
    disc('1', 'Abba'), disc('2', 'Ænima'), disc('3', 'Aerosmith'),
    disc('4', 'Daft'), disc('5', 'Đorđe'), disc('6', 'Drake'),
    disc('7', 'Lana'), disc('8', 'Łódź'), disc('9', 'Lorde'),
    disc('10', 'Œuvre'), disc('11', 'Olsen'), disc('12', 'Øystein'), disc('13', 'Owen'),
    disc('14', 'Þórir'), disc('15', 'ß')
  ], 'artist')
  const letters = groups(row, 'artist').filter((g) => g && 'letter' in g).map((g) => /** @type {{ letter: string }} */ (g).letter)
  assert.deepEqual(letters, ['A', 'D', 'L', 'O', 'S', 'T'])
  assert.deepEqual(['Øystein', 'Ænima', 'Œuvre', 'Łódź', 'Đorđe', 'Þórir', 'ß', 'ıstanbul'].map(sought), ['Oystein', 'Aenima', 'Oeuvre', 'Lodz', 'Dorde', 'Thorir', 'ss', 'istanbul'])
})

test('a wrapped tiny or single-album collection places at most one visible guide per group', () => {
  const oneGroup = groups([disc('a', 'Somebody')], 'artist')
  /** @type {number[]} */
  const placed = []
  placeOncePerGroup([{ slot: 0 }, { slot: 1 }, { slot: -1 }, { slot: 2 }, { slot: -2 }], oneGroup, ({ slot }) => (placed.push(slot), true))
  assert.deepEqual(placed, [0], 'single album shows one guide on the nearest copy, not on every wrapped copy')

  // If the nearest copy is blocked/off-screen, the next visible copy gets the guide instead.
  /** @type {number[]} */
  const fallback = []
  placeOncePerGroup([{ slot: 0 }, { slot: 1 }, { slot: -1 }], oneGroup, ({ slot }) => {
    if (slot === 0) return false
    fallback.push(slot)
    return true
  })
  assert.deepEqual(fallback, [1])
})

test('changing the order moves no disc at once, also half way and after scrolling', () => {
  const albums = Array.from({ length: 23 }, (_, i) => disc(String.fromCharCode(97 + i), `Artist ${(i * 7) % 11}`, `Title ${(i * 5) % 23}`, 1960 + ((i * 13) % 40)))
  const rows = createRows(albums, 'artist')
  let scroll = 0
  const offsets = () => rows.inReach(scroll, 60, 60).map(({ at }) => at.reduce((sum, l) => sum + l.o * l.share, 0)).filter((o) => Math.abs(o) < 20).sort((a, b) => a - b)
  let k = 0
  for (const slot of [0, 3, -5, 40, 2, 7]) {
    const held = rows.album(slot)
    const was = offsets()
    const moved = rows.change(ORDERS[++k % 3], slot)
    scroll += moved
    assert.equal(rows.album(slot + moved), held, 'the disc that stays')
    const now = offsets()
    assert.equal(now.length, was.length)
    now.forEach((o, i) => assert.ok(Math.abs(o - was[i]) < 1e-9, `${o} and ${was[i]}`))
    for (let f = 0; f < 1 + ((k * 5) % 9); f++) {
      rows.step(1 / 60)
      scroll += 0.05
      assert.ok(Math.abs(Object.values(rows.shares()).reduce((a, b) => a + b, 0) - 1) < 1e-9)
    }
  }
  while (rows.step(1 / 60));
  rows.settle()
  const rest = rows.inReach(scroll, 5, 5)
  assert.ok(rest.every(({ album, slot, at }) => at.length === 1 && Math.abs(at[0].o - (slot - scroll)) < 1e-9 && rows.album(slot) === album))
})

test('with each to be seen once, a short row has two ends, in every order and on the way between them', () => {
  for (const n of [1, 2, 3, 9, ENDLESS - 1]) {
    const all = Array.from({ length: n }, (_, i) => disc(String(i), `Artist ${(i * 7) % 11}`, `Title ${(i * 5) % 23}`, 1960 + ((i * 13) % 40)))
    const rows = createRows(all, 'artist', true)
    const names = () => rows.inReach(scroll, 90, 90).map(({ album }) => album.id).sort()
    const every = all.map((a) => a.id).sort()
    let scroll = 0
    assert.deepEqual([rows.ends, rows.hold(-4), rows.hold(n + 4), rows.hold(n + 4, 0.35)], [true, 0, n - 1, n - 1 + 0.35])
    for (const by of /** @type {const} */ (['album', 'year', 'artist'])) {
      const at = Math.min(n - 1, 2)
      const held = rows.album(at)
      scroll = at
      const moved = rows.change(by, at)
      scroll += moved
      assert.equal(rows.album(at + moved), held, 'the one that stays')
      assert.deepEqual(names(), every)
      rows.step(1 / 60)
      assert.deepEqual(names(), every)
    }
    while (rows.step(1 / 60));
    rows.settle()
    assert.deepEqual(names(), every)
    for (const { album, slot, at } of rows.inReach(scroll, 90, 90)) assert.deepEqual([rows.album(slot), at[0].o], [album, slot - scroll])
  }
})

test('a row goes round when it is of discs, or so long that no view shows one twice', () => {
  const some = (/** @type {number} */ n) => Array.from({ length: n }, (_, i) => disc(String(i), 'Somebody'))
  assert.equal(createRows(some(1), 'artist').ends, false)
  assert.equal(createRows(some(1), 'artist').inReach(0, 5, 5).length, 11)
  assert.equal(createRows(some(ENDLESS), 'artist', true).ends, false)
  const wider = 1 / FARTHEST
  for (const view of VIEWS) for (const light of [false, true]) {
    const [before, after] = reachOf(view, light, wider)
    assert.ok(before + after + 1 + (view.rows ?? 0) <= ENDLESS, view.id)
  }
})

test('with two ends the first one begins a group, whatever the last one is', () => {
  const row = [disc('a', 'Abba'), disc('b', 'Bach'), disc('c', '1')]
  row[2].artist = 'Aaa'
  assert.equal(groups(row, 'artist')[0], null)
  assert.deepEqual(groups(row, 'artist', true)[0], { letter: 'A' })
})

test('opened in any order, the disc in focus is the one in focus', () => {
  const albums = ['C', 'A', 'D', 'B', 'E', 'F', 'G'].map((name, i) => ({ id: name, artist: name, title: String.fromCharCode(90 - i), year: 1990 + ((i * 3) % 7) }))
  for (const by of ORDERS) {
    const rows = createRows(albums, by)
    for (const scroll of [0, 3, -5]) {
      for (const { album, slot, at } of rows.inReach(scroll, 2, 2)) {
        assert.equal(rows.album(slot), album)
        assert.equal(at[0].o, slot - scroll, by)
        assert.ok(Math.abs(at[0].o) <= 2, `${by}: ${at[0].o}`)
      }
    }
  }
})

test('by when they were used the latest goes first, and what never was follows in the first order', () => {
  const all = [disc('a', 'D', 'One'), disc('b', 'C', 'One'), disc('c', 'B', 'One'), disc('d', 'A', 'One')]
  const used = /** @type {Record<string, number>} */ ({ a: 5, c: 9 })
  assert.equal(ids(ordered(all, 'recent', (id) => used[id] ?? 0)), 'cadb')
  assert.equal(ids(ordered(all, 'artist', (id) => used[id] ?? 0)), 'dcba', 'the other orders do not ask')
  assert.deepEqual(groups(ordered(all, 'recent'), 'recent'), [null, null, null, null])
})

test('by how much they were used the most goes first, and with no history it is the first order', () => {
  const all = [disc('a', 'D', 'One'), disc('b', 'C', 'One'), disc('c', 'B', 'One'), disc('d', 'A', 'One')]
  const used = /** @type {Record<string, { recent: number, most: number }>} */ ({ a: { recent: 5, most: 90 }, c: { recent: 9, most: 20 } })
  const worth = (/** @type {string} */ id, /** @type {import('../src/order.js').Order} */ by) => used[id]?.[by === 'most' ? 'most' : 'recent'] ?? 0
  assert.equal(ids(ordered(all, 'most', worth)), 'acdb')
  assert.equal(ids(ordered(all, 'recent', worth)), 'cadb')
  assert.equal(ids(ordered(all, 'most')), ids(ordered(all, 'artist')))
  assert.deepEqual(groups(ordered(all, 'most'), 'most'), [null, null, null, null])
})

test('volumes go by series, by author with the unsigned last, and by the year they say', () => {
  const volume = (/** @type {string} */ id, /** @type {string} */ series, /** @type {string} */ author, /** @type {number | null} */ year, n = 1) => ({ id, title: `${series} ${n}`, artist: series, year: null, volume: { author, year } })
  const all = [volume('a', 'Zed', 'Ana', 2001), volume('b', 'Yet', '', 1990, 10), volume('c', 'Yet', '', null, 2), volume('d', 'Xat', 'Bo', 1999)]
  assert.equal(ids(ordered(all, 'artist')), 'dcba')
  assert.equal(ids(ordered(all, 'author')), 'adcb')
  assert.equal(ids(ordered(all, 'year')), 'bdac')
  assert.deepEqual(groups(ordered(all, 'author'), 'author').map((g) => g && 'letter' in g && g.letter), ['A', 'B', '#', null])
  assert.deepEqual(groups(ordered(all, 'year'), 'year').map((g) => g && 'year' in g && g.year), [1990, 1999, 2001, null])
})

test('each medium has its orders, each of them said in both languages, and an order it has not gives its first', () => {
  assert.equal(orderFor('author'), 'artist')
  assert.equal(orderFor('author', COMIC_ORDERS), 'author')
  assert.equal(orderFor('album', COMIC_ORDERS), 'artist')
  assert.equal(orderFor(null), 'artist')
  for (const [medium, orders] of /** @type {const} */ ([['music', ORDERS], ['comics', COMIC_ORDERS], ['all', ORDERS]])) {
    for (const by of orders) for (const words of Object.values(WORDS)) assert.ok(/** @type {Record<string, string>} */ (words)[orderSays(by, medium)], `${medium} ${by}`)
  }
})

test('a row by use stays as it is until it is put in order again', () => {
  const all = [disc('a', 'A', 'One'), disc('b', 'B', 'One'), disc('c', 'C', 'One')]
  const used = /** @type {Record<string, number>} */ ({})
  const rows = createRows(all, 'recent', true, (id) => used[id] ?? 0)
  assert.equal(rows.outdated(), false)
  used.c = 1
  assert.equal(ids(rows.row()), 'abc', 'nothing moves under the hand')
  assert.equal(rows.outdated(), true)
  const moved = rows.change('recent', 1)
  assert.equal(rows.album(1 + moved).id, 'b', 'the one in front stays')
  assert.equal(ids(rows.row()), 'cab')
  assert.equal(rows.outdated(), false)
})

