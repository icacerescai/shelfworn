import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createTitles } from '../src/titles.js'

const turn = () => new Promise((resolve) => setTimeout(resolve, 0))
const asked = (/** @type {string[]} */ ...ids) => ids.map((id) => ({ id, of: `${id} here` }))
/** One whose drawing waits until it is told to end. @param {Partial<{ few: number, lanes: number, most: number }>} [how] */
function slow({ few = 2, lanes = 1, most = 100 } = {}) {
  /** @type {{ ids: string[], end: () => void, fail: () => void }[]} */
  const drawing = []
  /** @type {string[]} */
  const freed = []
  let came = 0
  const titles = createTitles({
    few, lanes, most, came: () => came++, wear: (drawn) => drawn, free: (worn) => freed.push(worn.of),
    draw: (some) => new Promise((resolve, reject) => drawing.push({ ids: some.map(({ id }) => id), end: () => resolve(some.map(({ of }) => ({ of }))), fail: () => reject(new Error('no')) }))
  })
  return { titles, drawing, freed, came: () => came }
}

test('the first ones asked for are drawn first, a few at a time', async () => {
  const { titles, drawing, came } = slow()
  titles.want(asked('a', 'b', 'c'))
  assert.deepEqual(drawing.map((d) => d.ids), [['a', 'b']])
  assert.equal(titles.of('a'), null)
  drawing[0].end()
  await turn()
  assert.deepEqual(titles.of('a'), { of: 'a here' })
  assert.deepEqual(drawing[1].ids, ['c'])
  assert.equal(came(), 1)
})

test('what was left behind is not drawn: each few are chosen from what is asked for by then', async () => {
  const { titles, drawing } = slow()
  titles.want(asked('a', 'b', 'c', 'd', 'e', 'f'))
  titles.want(asked('x', 'y'))
  drawing[0].end()
  await turn()
  assert.deepEqual(drawing.map((d) => d.ids), [['a', 'b'], ['x', 'y']])
})

test('nothing is drawn twice, unless its names change', async () => {
  const { titles, drawing, freed } = slow({ lanes: 3 })
  titles.want(asked('a', 'b'))
  titles.want(asked('a', 'b'))
  assert.equal(drawing.length, 1)
  drawing[0].end()
  await turn()
  titles.want([{ id: 'a', of: 'another name' }])
  assert.deepEqual(titles.of('a'), { of: 'a here' }, 'the old one stays until the new one comes')
  drawing[1].end()
  await turn()
  assert.deepEqual([titles.of('a'), freed], [{ of: 'another name' }, ['a here']])
})

test('one that cannot be drawn is not asked for again and again, and the others go on', async () => {
  const { titles, drawing } = slow()
  titles.want(asked('a', 'b', 'c'))
  drawing[0].fail()
  await turn()
  drawing[1].end()
  await turn()
  titles.want(asked('a', 'b', 'c'))
  assert.equal(drawing.length, 2)
  assert.deepEqual([titles.of('a'), titles.of('c')], [null, { of: 'c here' }])
})

test('those asked for longest ago go, and never the ones of now', async () => {
  const { titles, drawing, freed } = slow({ few: 10, most: 10 })
  for (const at of [0, 10]) {
    titles.want(asked(...Array.from({ length: 10 }, (_, i) => String(at + i))))
    drawing[drawing.length - 1].end()
    await turn()
  }
  assert.equal(freed.length, 10)
  assert.ok(titles.of('19') && !titles.of('3'))
})

test('once they are dropped, what was on its way does not come back', async () => {
  const { titles, drawing } = slow()
  titles.want(asked('a'))
  titles.drop()
  drawing[0].end()
  await turn()
  assert.equal(titles.of('a'), null)
  titles.want(asked('a'))
  assert.equal(drawing.length, 2, 'and it can be asked for again')
})
