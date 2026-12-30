// On Android there is also its own way back, and on a television a remote.
import { GESTURES as FINGERS } from '../../src/gestures.js'

export { gestureList } from '../../src/gestures.js'

/** @type {typeof FINGERS} */
export const GESTURES = [...FINGERS.map((group) => (group.name === 'touch_buttons' ? { ...group, of: [...group.of, 'touch_back'] } : group)), { name: 'remote', of: ['remote_tracks', 'remote_menu'] }]
