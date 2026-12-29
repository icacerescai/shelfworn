import assert from 'node:assert/strict'
import { test } from 'node:test'
import { pressSurely } from '../tools/android-press.mjs'

/** A made-up telephone: `loses` so many taps, and its button does something or not. @param {{ loses?: number, works?: boolean, moves?: number, behind?: number }} how */
function telephone({ loses = 0, works = true, moves = 0, behind = 0 }) {
  const phone = { taps: /** @type {number[]} */ ([]), pressed: false, y: 100 }
  return {
    phone,
    how: {
      every: 1, ms: 400, say: () => {},
      inFront: async () => behind-- <= 0,
      look: async () => {
        if (moves-- > 0) phone.y += 40
        return { at: phone.pressed && works ? null : { x: 50, y: phone.y }, pressed: phone.pressed, began: phone.pressed && works }
      },
      tap: async (/** @type {{ y: number }} */ { y }) => {
        phone.taps.push(y)
        if (loses-- <= 0) phone.pressed = true
      }
    }
  }
}

test('a tap that Android drops is given again, and one that was taken is not', async () => {
  const [lost, taken] = [telephone({ loses: 2 }), telephone({})]
  await pressSurely(lost.how)
  await pressSurely(taken.how)
  assert.deepEqual([lost.phone.taps.length, taken.phone.taps.length], [3, 1])
})

test('it waits for the app to be in front and for the button to be still', async () => {
  const { phone, how } = telephone({ moves: 5, behind: 3 })
  await pressSurely(how)
  assert.deepEqual(phone.taps, [300])
})

test('a button that does nothing, or that never takes a tap, is a failure', async () => {
  const [idle, deaf, away] = [telephone({ works: false }), telephone({ loses: 99 }), telephone({ behind: 1e6 })]
  await assert.rejects(pressSurely(idle.how), /nothing began/)
  assert.equal(idle.phone.taps.length, 1, 'it is not pressed again')
  await assert.rejects(pressSurely(deaf.how), /takes no tap/)
  await assert.rejects(pressSurely(away.how), /cannot be pressed/)
  assert.equal(away.phone.taps.length, 0)
})
