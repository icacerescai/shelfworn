// Where the PC's page lists its keys, a telephone lists what the fingers do.

/** @type {[string, string][]} */
const GESTURES = [
  ['touch_drag', 'touch_drag_does'], ['touch_tap', 'touch_tap_does'], ['touch_track', 'touch_track_does'], ['touch_ring', 'touch_ring_does'],
  ['touch_turn', 'touch_turn_does'], ['touch_read', 'touch_read_does'],
  ['touch_pinch', 'touch_pinch_does'], ['touch_edge', 'touch_edge_does'], ['touch_empty', 'touch_empty_does'], ['touch_twice', 'touch_twice_does'], ['touch_words', 'touch_words_does'], ['touch_back', 'touch_back_does'],
  ['remote_tracks', 'remote_tracks_does'], ['remote_menu', 'remote_menu_does']
]
/** @param {unknown} _keys @param {Record<string, string>} words */
export function keyGroups(_keys, words) {
  const list = document.createElement('dl')
  list.append(...GESTURES.flatMap(([gesture, does]) => [['dt', gesture], ['dd', does]].map(([tag, word]) => Object.assign(document.createElement(tag), { textContent: words[word] }))))
  const section = document.createElement('section')
  section.append(list)
  return [section]
}
