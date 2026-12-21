import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createDirectionRepeater } from '../src/controller-input.js'

test('D-pad and left stick share a dead zone and controlled repeat without double steps', () => {
  const input = createDirectionRepeater()
  const buttons = Array(17).fill(false)
  assert.deepEqual(input.read(buttons, [0.3, 0], 0), [])
  assert.deepEqual(input.read(buttons, [0.8, 0], 1), [15])
  buttons[15] = true
  assert.deepEqual(input.read(buttons, [0.8, 0], 2), [])
  assert.deepEqual(input.read(buttons, [0.8, 0], 360), [])
  assert.deepEqual(input.read(buttons, [0.8, 0], 361), [15])
  assert.deepEqual(input.read(buttons, [0.8, 0], 480), [])
  assert.deepEqual(input.read(buttons, [0.8, 0], 481), [15])
  buttons[15] = false
  assert.deepEqual(input.read(buttons, [0, 0], 500), [])
  buttons[12] = true
  assert.deepEqual(input.read(buttons, [0, 0], 501), [12])
  input.reset()
  assert.deepEqual(input.read(buttons, [0, 0], 502), [12])
})
