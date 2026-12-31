import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createStir } from '../src/stir.js'

function made() {
  let t = 0
  const stir = createStir(() => t)
  return { stir, pass: (/** @type {number} */ ms) => void (t += ms) }
}

test('a hand that moves the mouse is told from a table that shakes it', () => {
  const { stir, pass } = made()
  assert.equal(stir.moved(100, 100), false, 'where it is first seen is no movement')
  for (let i = 0; i < 60; i++) {
    pass(100)
    assert.equal(stir.moved(100 + (i % 2) * 5, 100), false, `shaken ${i}`)
  }
  assert.equal(stir.moved(109, 100), true)
})

test('a slow hand is one too, and one that rests begins again from there', () => {
  const { stir, pass } = made()
  stir.moved(0, 0)
  const slow = Array.from({ length: 9 }, (_, i) => (pass(100), stir.moved(i + 1, 0)))
  assert.equal(slow.filter(Boolean).length, 1)
  pass(5000)
  assert.equal(stir.moved(14, 0), false, 'five pixels from where it rested')
})

test('once what it brought is gone it has to move again', () => {
  const { stir } = made()
  stir.moved(0, 0)
  stir.moved(6, 0)
  stir.settle()
  assert.equal(stir.moved(10, 0), false)
  assert.equal(stir.moved(15, 0), true)
})
