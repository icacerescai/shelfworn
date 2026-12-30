import assert from 'node:assert/strict'
import { afterEach, beforeEach, test } from 'node:test'
import { createWall, shareOut } from '../src/wall.js'

const real = { document: globalThis.document, createImageBitmap: globalThis.createImageBitmap }
beforeEach(() => {
  Object.assign(globalThis, {
    createImageBitmap: async (/** @type {any} */ blob) => ({ height: 180, of: blob.of, close() {} }),
    document: { createElement: () => ({ of: '', getContext() { return { drawImage: (/** @type {any} */ image) => void (this.of = image.of) } }, replaceWith(/** @type {any} */ e) { this.wall.splice(this.wall.indexOf(this), 1, e); e.wall = this.wall }, wall: /** @type {any[]} */ ([]) }) }
  })
})
afterEach(() => void Object.assign(globalThis, real))

/** A wall that says which covers are on it, in their order. @param {Set<string>} [unread] those that cannot be read @param {() => number} [random] */
function made(unread = new Set(), random = () => 0.5) {
  /** @type {any[]} */
  const tiles = []
  const e = /** @type {any} */ ({ append: (/** @type {any} */ tile) => { tile.wall = tiles; tiles.push(tile) } })
  const wall = createWall(e, async (url) => (unread.has(url) ? null : /** @type {any} */ ({ of: url })), undefined, random)
  const some = (/** @type {import('../src/wall.js').Kind} */ kind, /** @type {number} */ n, from = 0) => { for (let i = from; i < from + n; i++) wall.cover(`${kind}${i}`, `${kind} ${i}`, kind) }
  const rest = async () => { for (let i = 0; i < 60; i++) await new Promise((done) => setImmediate(done)) }
  const on = () => tiles.map((t) => t.of.split(' ')[0])
  const count = () => Object.fromEntries(['music', 'comics', 'books'].map((kind) => [kind, on().filter((k) => k === kind).length]))
  return { wall, some, rest, on, count }
}

test('the places are shared by the kinds there are, and those that one does not fill are for the rest', () => {
  assert.deepEqual(shareOut([300], 40), [40])
  assert.deepEqual(shareOut([300, 3, 2], 40), [35, 3, 2])
  assert.deepEqual(shareOut([5, 0, 300], 40), [5, 0, 35])
  assert.equal(shareOut([300, 300, 300], 40).reduce((a, b) => a + b), 40)
  assert.deepEqual(shareOut([2, 1, 1], 40), [2, 1, 1])
})

test('few comics and books among many discs are all hung, and spread among them', async () => {
  const { some, rest, on, count } = made()
  some('music', 300)
  some('comics', 3)
  some('books', 3)
  await rest()
  assert.deepEqual(count(), { music: 34, comics: 3, books: 3 })
  const at = on().flatMap((kind, i) => (kind === 'music' ? [] : [i]))
  assert.ok(at[0] < 15 && at[at.length - 1] > 25, `they are together: ${at}`)
})

test('with the wall already full of discs, those that come later take the place of some, here and there', async () => {
  const { some, rest, on, count } = made()
  some('music', 300)
  await rest()
  assert.deepEqual(count(), { music: 40, comics: 0, books: 0 })
  some('comics', 4)
  await rest()
  some('books', 2)
  await rest()
  assert.deepEqual(count(), { music: 34, comics: 4, books: 2 })
  const at = on().flatMap((kind, i) => (kind === 'music' ? [] : [i]))
  assert.ok(at[at.length - 1] - at[0] > 20, `they are together: ${at}`)
})

test('the kinds are mixed in another way each time, and each still has its places', async () => {
  const walls = await Promise.all([[0.1, 0.9, 0.4], [0.8, 0.2, 0.6, 0.3]].map(async (dice) => {
    let i = 0
    const { some, rest, on, count } = made(new Set(), () => dice[i++ % dice.length])
    for (const kind of /** @type {const} */ (['music', 'comics', 'books'])) some(kind, 60)
    await rest()
    assert.deepEqual(Object.values(count()).sort(), [13, 13, 14])
    return on().join()
  }))
  assert.notEqual(walls[0], walls[1])
})

test('the place of a cover that cannot be read is for another', async () => {
  const { some, rest, count } = made(new Set(['comics 0', 'comics 1']))
  some('music', 300)
  some('comics', 3)
  await rest()
  assert.deepEqual(count(), { music: 39, comics: 1, books: 0 })
})

test('each one is hung once, and nothing more once it is enough', async () => {
  const { wall, some, rest, count } = made()
  some('comics', 3)
  some('comics', 3)
  await rest()
  assert.deepEqual(count(), { music: 0, comics: 3, books: 0 })
  some('music', 300)
  wall.enough()
  await rest()
  assert.ok(count().music <= 3)
})
