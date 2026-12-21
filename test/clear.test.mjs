import assert from 'node:assert/strict'
import { test } from 'node:test'
import { AIR, mayStay } from '../src/clear.js'

test('a case stays while it is above the buttons, and may not go lower behind them', () => {
  assert.equal(mayStay({ low: 600, was: null, top: 700 }), true)
  assert.equal(mayStay({ low: 700 - AIR, was: 650, top: 700 }), true)
  assert.equal(mayStay({ low: 700 - AIR + 1, was: 650, top: 700 }), false, 'it goes down behind them')
  assert.equal(mayStay({ low: 760, was: null, top: 700 }), false)
})

test('a case already behind the buttons can still be turned up, and is not held where it is', () => {
  assert.equal(mayStay({ low: 740, was: 740, top: 700 }), true)
  assert.equal(mayStay({ low: 720, was: 740, top: 700 }), true)
  assert.equal(mayStay({ low: 740.4, was: 740, top: 700 }), true, 'a hair of rounding is no movement')
  assert.equal(mayStay({ low: 760, was: 740, top: 700 }), false)
})
