// What the fingers do, as a list: where there is a touch screen it goes where the keys go on a PC.

/** @typedef {[gesture: string, does: string]} Gesture two names of words.js */
/** @type {Gesture[]} */
export const GESTURES = ['drag', 'tap', 'track', 'ring', 'turn', 'read', 'pinch', 'edge', 'empty', 'twice', 'words'].map((id) => [`touch_${id}`, `touch_${id}_does`])

/** @param {Gesture[]} gestures @param {Record<string, string>} words */
export function gestureList(gestures, words) {
  const list = document.createElement('dl')
  list.append(...gestures.flatMap(([gesture, does]) => [['dt', gesture], ['dd', does]].map(([tag, word]) => Object.assign(document.createElement(tag), { textContent: words[word] }))))
  return list
}
