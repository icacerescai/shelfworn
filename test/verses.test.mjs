import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Euler, Vector3 } from 'three'
import { createLyrics, lineAt, lineTime } from '../src/lyrics.js'

test('only timed lines have a seek position', () => {
  assert.equal(lineTime({ lines: ['one', 'two'], times: [0, 12.5] }, 1), 12.5)
  assert.equal(lineTime({ lines: ['one'], times: [0] }, 0), 0)
  assert.equal(lineTime({ lines: ['one'], times: null }, 0), null)
  assert.equal(lineTime(null, 0), null)
  assert.equal(lineTime({ lines: ['one'], times: [0] }, -1), null)
  assert.equal(lineTime({ lines: ['one'], times: [0] }, 1), null)
})
import { seenAt, seenIn } from '../src/verses.js'

test('the line of a moment is the last that began', () => {
  const times = [2, 5, 5, 9]
  assert.deepEqual([0, 2, 4.9, 5, 8, 9, 1000].map((t) => lineAt(times, t)), [-1, 0, 0, 2, 2, 3, 3])
  assert.equal(lineAt([], 3), -1)
})

test('the words are those of the last song asked for, also when an earlier one answers later', async () => {
  /** @type {Record<string, (words: any) => void>} */
  const answers = {}
  let seconds = 0
  let came = 0
  const lyrics = createLyrics({ ask: (track) => new Promise((resolve) => (answers[track] = resolve)), at: () => seconds, came: () => came++ })
  const one = lyrics.follow('one')
  const two = lyrics.follow('two')
  assert.ok(lyrics.asking())
  answers.two({ lines: ['a', 'b'], times: [1, 4] })
  await two
  answers.one({ lines: ['late'], times: null })
  await one
  assert.deepEqual(lyrics.now()?.lines, ['a', 'b'])
  assert.deepEqual([lyrics.asking(), lyrics.line()], [false, -1])
  seconds = 4
  assert.equal(lyrics.line(), 1)
  const none = lyrics.follow(null)
  assert.deepEqual([lyrics.now(), lyrics.asking()], [null, false])
  await none
  assert.equal(came, 3)
})

test('the line that is sung is whole, the others faint, and they go out towards the edges', () => {
  const rows = Array.from({ length: 2000 }, (_, i) => ({ top: i * 10, tall: 10 }))
  const all = seenIn(rows, 100, 1000, 104)
  const of = (/** @type {number} */ line) => all.find((r) => r.line === line)?.seen ?? 0
  assert.equal(of(104), 1)
  assert.ok(of(105) < 0.5 && of(105) > 0.3)
  assert.ok(of(100) < of(101) && of(101) < of(102) && of(109) < of(108) && of(108) < of(107))
  assert.ok(all.length <= 10 && all.every(({ line }) => line >= 100 && line < 110), 'only the ones near are touched')
  assert.equal(seenIn(rows, 100, 1000, -2).find((r) => r.line === 105)?.seen, 1, 'without times they are all read')
  assert.deepEqual(seenIn([], 100, 0, -1), [])
  assert.deepEqual(seenIn(rows, 100, 50000, 3), [])
})

test('turned, they are whole while they read well, and gone before they are edge on or seen from behind', () => {
  const at = (/** @type {number} */ degrees) => seenAt(new Vector3(0, 0, -30), new Vector3(0, 0, 1).applyEuler(new Euler(0, (degrees * Math.PI) / 180, 0)))
  for (const ok of [0, 17, -40, 55, -59]) assert.equal(at(ok), 1, `${ok}`)
  for (const gone of [76, -80, 90, 120, 180, -150]) assert.equal(at(gone), 0, `${gone}`)
  let last = 1
  for (let d = 0; d <= 180; d += 3) {
    assert.ok(at(d) <= last)
    last = at(d)
  }
})
