// The shelves there are to choose from, and the cover of a book that has none.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { DESIGNS, fitTitle, lookOf, wrapped } from '../src/book-cover.js'
import { inMedium, media, mediumFor, shelfOf } from '../src/media.js'
import { bindingOf, TEXT_BOOK_PAGES, thicknessOf } from '../src/volume/metrics.js'
import { BOOK_ORDERS, orderFor, ordersFor, orderSays } from '../src/order.js'

const [comic, book] = [{ kind: 'comic' }, { kind: 'book' }]

test('a medium with nothing in it is not offered, and everything together only for two or more', () => {
  assert.deepEqual(media(0, []), [])
  assert.deepEqual(media(3, []), ['music'])
  assert.deepEqual(media(0, [book]), ['books'])
  assert.deepEqual(media(3, [comic]), ['all', 'music', 'comics'])
  assert.deepEqual(media(3, [book, comic]), ['all', 'music', 'comics', 'books'])
})

test('one that was chosen and has nothing gives way to the first that has, never to everything', () => {
  assert.equal(mediumFor('books', media(3, [comic])), 'music')
  assert.equal(mediumFor('music', media(0, [comic, book])), 'comics')
  assert.equal(mediumFor('all', media(3, [comic])), 'all')
  assert.equal(mediumFor(null, []), 'music')
})

test('a volume is on the shelf of its kind, and what the person said of it wins over what its file is', () => {
  assert.equal(shelfOf({ book: true }), 'books')
  assert.equal(shelfOf({ kind: 'comic', book: true }), 'comics')
  assert.equal(shelfOf({}), 'comics')
  const volumes = [{ volume: comic }, { volume: book }]
  assert.deepEqual(inMedium('music', ['disc'], volumes), ['disc'])
  assert.deepEqual(inMedium('books', ['disc'], volumes), [volumes[1]])
  assert.deepEqual(inMedium('all', ['disc'], volumes), ['disc', ...volumes])
})

test('books are ordered by who wrote them, or by title, and each order has its name', () => {
  assert.equal(ordersFor('books'), BOOK_ORDERS)
  assert.equal(orderFor('artist', BOOK_ORDERS), 'author')
  assert.deepEqual(BOOK_ORDERS.map((by) => orderSays(by, 'books')), ['order_author', 'order_title', 'year', 'order_read', 'order_most_read'])
})

test('a text book is bound and as thick as a novel, however few its chapters', () => {
  const short = { kind: /** @type {const} */ ('book'), pages: 16 }
  assert.equal(bindingOf(short), 'stapled')
  assert.equal(bindingOf({ ...short, mode: 'text' }), 'glued')
  assert.equal(thicknessOf({ ...short, mode: 'text' }), thicknessOf({ kind: 'book', pages: TEXT_BOOK_PAGES }))
})

const letters = (/** @type {number} */ each) => (/** @type {string} */ line) => [...line].length * each

test('a title is wrapped, cut where it has no spaces, made smaller, and at last ends in dots', () => {
  assert.deepEqual(wrapped('one two three', letters(10), 70), ['one two', 'three'])
  assert.deepEqual(wrapped('abcdefghij', letters(10), 40), ['abcd', 'efgh', 'ij'])
  const fit = fitTitle('aaaa bbbb cccc', (size) => letters(size), { room: 100, most: 2, size: 20, least: 10 })
  assert.ok(fit.size < 20 && fit.lines.length <= 2)
  assert.equal(fitTitle('a b c d e f g h', (size) => letters(size), { room: 10, most: 3, size: 10, least: 10 }).lines.at(-1), 'c…')
})

test('a book keeps its cover, and books differ in design and colour', () => {
  const titles = Array.from({ length: 40 }, (_, i) => `Book number ${i}`)
  const looks = titles.map((title) => lookOf(title, 'A. Writer'))
  assert.deepEqual(titles.map((title) => lookOf(title, 'A. Writer').design), looks.map((l) => l.design))
  assert.equal(new Set(looks.map((l) => l.design)).size, DESIGNS.length)
  assert.ok(new Set(looks.map((l) => l.colours[0])).size >= 10)
})
