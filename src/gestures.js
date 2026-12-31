// What the fingers do, as a list: where there is a touch screen it goes where the keys go on a PC.
import { told } from './keys.js'

/** What is touched, and what is done to it: names of words.js, each with another that ends in `_does`. @typedef {{ name: string, of: string[] }} Gestures */
/** @type {Gestures[]} */
export const GESTURES = [
  { name: 'touch_on_shelf', of: ['touch_drag', 'touch_tap', 'touch_pinch'] },
  { name: 'touch_in_hand', of: ['touch_turn', 'touch_track', 'touch_ring', 'touch_hold', 'touch_words'] },
  { name: 'touch_reading', of: ['touch_page', 'touch_middle', 'touch_near', 'touch_side'] },
  { name: 'touch_buttons', of: ['touch_edge', 'touch_empty', 'touch_twice'] }
]

/** @param {Gestures[]} gestures @param {Record<string, string>} words */
export const gestureList = (gestures, words) => gestures.map(({ name, of }) => told(words[name], of.map((id) => ({ is: [words[id]], does: words[`${id}_does`] }))))
