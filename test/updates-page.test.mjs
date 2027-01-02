import assert from 'node:assert/strict'
import { test } from 'node:test'
import { cardOf, rowOf, WORDS } from '../src/updates.js'

/** @type {import('../src/updates.js').State[]} */
const STATES = [
  { at: 'idle' }, { at: 'looking' }, { at: 'current' }, { at: 'installing' }, { at: 'found', version: '0.5.3', size: 110e6, ask: true }, { at: 'downloading', version: '0.5.3', got: 5, size: 10 },
  { at: 'ready', version: '0.5.3', ask: true }, { at: 'ready', version: '0.5.3', ask: false }, { at: 'allow', version: '0.5.3' },
  .../** @type {const} */ (['away', 'refused', 'older', 'broken', 'certificate', 'room', 'launcher', 'failed', 'unfinished']).map((what) => /** @type {const} */ ({ at: 'trouble', what }))
]

test('whatever goes on is said whole, in every language', () => {
  for (const words of Object.values(WORDS)) assert.deepEqual(Object.keys(words), Object.keys(WORDS.en))
  for (const language of /** @type {const} */ (['en', 'es', 'ja'])) for (const state of STATES) for (const phone of [false, true]) {
    const [row, card] = [rowOf(state, language), cardOf(state, language, phone)]
    for (const text of [row.title, row.sub, card?.title, card?.sub, card?.yes?.[0], card?.no?.[0]]) assert.doesNotMatch(text ?? '', /\{|undefined|NaN/, JSON.stringify(state))
    assert.ok(row.title)
  }
})

test('there is one question, with a yes that downloads it and a no', () => {
  const card = cardOf({ at: 'found', version: '0.5.3', size: 110e6, ask: true }, 'en')
  assert.equal(card?.title, 'Shelfworn 0.5.3 is ready.\nUpdate now?', 'each line is a whole sentence')
  assert.deepEqual([card?.yes, card?.no], [['Update', 'download'], ['Not now', 'skip']])
  assert.match(card?.sub ?? '', /110 MB/)
})
