import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createNotices } from '../src/notices.js'

/** Notices with a clock moved by hand, and what is in sight. */
function made() {
  let now = 0
  /** @type {Map<number, { at: number, act: () => void }>} */
  const timers = new Map()
  let last = 0
  let seen = ''
  let kind = ''
  const notices = createNotices((n) => {
    seen = n?.text() ?? ''
    kind = n?.kind ?? ''
  }, {
    later: (act, ms) => (timers.set(++last, { at: now + ms, act }), last),
    forget: (timer) => void timers.delete(timer)
  })
  return {
    notices,
    seen: () => seen,
    kind: () => kind,
    pass(/** @type {number} */ ms) {
      now += ms
      for (const [id, t] of timers) if (t.at <= now) (timers.delete(id), t.act())
    }
  }
}
const text = (/** @type {string} */ t) => () => t

test('a confirmation leaves by itself, and what is wrong does not', () => {
  const { notices, seen, kind, pass } = made()
  notices.say(text('Artist'), 1000)
  assert.equal(kind(), 'word')
  pass(1000)
  assert.equal(seen(), '')
  notices.say(text('Report opened'), 6000)
  assert.equal(kind(), 'done')
  pass(6000)
  assert.equal(seen(), '')
  notices.wrong('tracks', text('2 will not play'))
  pass(3600000)
  assert.equal(seen(), '2 will not play')
  assert.equal(kind(), 'wrong')
})

test('closing shows the one before, and only what is in sight is closed', () => {
  const { notices, seen, pass } = made()
  notices.wrong('folder', text('D: is gone'))
  notices.wrong('tracks', text('2 will not play'))
  notices.say(text('Year'), 1000)
  assert.equal(notices.close(), false, 'a word is in the way: nothing unseen is thrown away')
  pass(1000)
  assert.equal(seen(), '2 will not play')
  assert.equal(notices.close(), true)
  assert.equal(seen(), 'D: is gone')
  assert.equal(notices.close(), true)
  assert.equal(seen(), '')
  assert.equal(notices.close(), false)
})

test('one for each cause, and it goes with its cause', () => {
  const { notices, seen } = made()
  notices.wrong('player file_gone', text('Song 1: gone'))
  notices.wrong('player file_gone', text('Song 2: gone'))
  assert.equal(notices.close(), true)
  assert.equal(seen(), '', 'the same trouble said twice is closed once')
  notices.wrong('folder D:', text('D: is gone'))
  notices.wrong('folder E:', text('E: is gone'))
  notices.gone('folder E:')
  assert.equal(seen(), 'D: is gone')
  notices.gone('folder D:')
  notices.gone('folder D:')
  assert.equal(seen(), '')
})

test('what nothing but its cause takes away is over all else and is not closed', () => {
  const { notices, seen, kind } = made()
  notices.wrong('card', text('The graphics card does not answer'), { stays: true })
  notices.wrong('tracks', text('2 will not play'))
  notices.say(text('Artist'), 1000)
  assert.equal(seen(), 'The graphics card does not answer')
  assert.equal(kind(), 'stays')
  assert.equal(notices.close(), false)
  notices.gone('card')
  assert.equal(seen(), 'Artist')
})

test('it is drawn again in the language of now', () => {
  const { notices, seen } = made()
  let language = 'en'
  notices.wrong('folder', () => (language === 'en' ? 'gone' : 'no está'))
  language = 'es'
  notices.draw()
  assert.equal(seen(), 'no está')
})

test('an offer is under all else, and only its cross declines it', () => {
  const { notices, seen, kind, pass } = made()
  let declined = 0
  const offer = () => notices.offer(text('Song · Somebody'), { says: text('Continue'), act() {} }, () => void declined++)
  notices.wrong('folder', text('D: is gone'))
  offer()
  assert.equal(seen(), 'D: is gone', 'what is wrong comes first')
  notices.close(true)
  assert.deepEqual([seen(), kind(), declined], ['Song · Somebody', 'offer', 0])
  notices.say(text('Artist'), 1000)
  assert.equal(seen(), 'Artist')
  pass(1000)
  assert.equal(notices.close(), true, 'stepping back takes it out of sight')
  assert.deepEqual([seen(), declined], ['', 0])
  offer()
  assert.equal(notices.close(true), true)
  assert.deepEqual([seen(), declined], ['', 1])
  offer()
  notices.withdraw()
  assert.deepEqual([seen(), declined], ['', 1])
})
